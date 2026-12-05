// main.js — processo principal do Electron.
//
// Responsabilidades:
//   1. Criar a janela (frameless, compacta, sempre-visível opcional).
//   2. Persistir configurações do usuário (link(s) da planilha, intervalo
//      de atualização, colunas extras personalizadas, etc.) num JSON
//      simples em disco — sem dependências extras.
//   3. Buscar o CSV publicado via net.request do próprio Electron. Isso
//      roda no processo principal de propósito: um fetch() feito no
//      renderer (janela) esbarraria nas mesmas regras de CORS de um
//      navegador comum, e o endpoint de export do Google Sheets não libera
//      CORS para origens arbitrárias. O processo principal não tem essa
//      restrição.

const { app, BrowserWindow, ipcMain, net, shell, screen, Tray, Menu, Notification, nativeImage, powerMonitor } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const Dados = require('./lib/dados.js');
const { criarVigia } = require('./lib/vigia.js');

// Perfis: permite abrir várias instâncias ao mesmo tempo, cada uma com a sua
// própria planilha/configuração/posição de janela. Uso:
//   npm start -- --perfil=casa      |      "SFL Sinais.exe" --perfil=casa
// Sem o parâmetro, usa o perfil padrão (comportamento de sempre). Cada perfil
// tem a sua própria pasta de dados, então um não sobrescreve o outro.
const PERFIL = (() => {
  const arg = process.argv.find((a) => a.startsWith('--perfil='));
  return arg ? arg.slice('--perfil='.length).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 30) : '';
})();
// Sem isto, no Windows a notificação aparece com o nome genérico do Electron.
app.setAppUserModelId('com.sflbot.sinaiswidget');
const USERDATA_BASE = app.getPath('userData');
if (PERFIL) app.setPath('userData', USERDATA_BASE + '-' + PERFIL);

// Uma janela por perfil: a trava é por pasta de dados, então perfis diferentes
// abrem juntos, mas abrir o MESMO perfil de novo só traz a janela existente
// pra frente (evita duas janelas gravando no mesmo arquivo de configuração).
const TEM_TRAVA = app.requestSingleInstanceLock();
if (!TEM_TRAVA) app.quit();
app.on('second-instance', () => {
  app.whenReady().then(abrirJanela);
});

const CAMINHO_CONFIG = path.join(app.getPath('userData'), 'configuracoes.json');

const CONFIG_PADRAO = {
  sheetUrl: '',
  sheetUrl2: '',
  refreshMinutes: 5,           // demais widgets (e padrão das outras categorias)
  refreshSinaisMin: '',        // vazio = usa refreshMinutes
  refreshGraficosSinaisMin: '', // gráficos que abrem ao clicar no sinal; vazio = usa refreshMinutes
  alwaysOnTop: false,
  showAll: false,
  notifyEnabled: true,
  fecharParaBandeja: true,     // fechar a janela = continua na bandeja só com as notificações
  iniciarComSistema: false,    // abre com o sistema, já na bandeja (só no app instalado)
  // Colunas extras personalizadas, além das fixas (Item/ROI/Decisão/Preço/
  // Entrada/Saída). Cada entrada: { coluna: "nome exato no CSV", rotulo:
  // "texto mostrado na linha" }. Começa vazio — é o usuário quem cadastra,
  // via tela de Configurações, pra se adaptar a qualquer planilha nova sem
  // precisar editar código.
  colunasExtras: [],
  windowBounds: { width: 380, height: 620 },
};

// Cache em memória: o arquivo é lido uma vez; cada gravação atualiza o cache e
// escreve em disco (arquivo temporário + rename, então uma queda de energia no
// meio da gravação não deixa o JSON pela metade).
let configEmMemoria = null;

function lerDoDisco() {
  let bruto;
  try {
    bruto = fs.readFileSync(CAMINHO_CONFIG, 'utf8');
  } catch (e) {
    return { ...CONFIG_PADRAO }; // primeira execução
  }
  try {
    const salvo = JSON.parse(bruto);
    if (!salvo || typeof salvo !== 'object' || Array.isArray(salvo)) throw new Error('formato inesperado');
    return { ...CONFIG_PADRAO, ...salvo, colunasExtras: Array.isArray(salvo.colunasExtras) ? salvo.colunasExtras : [] };
  } catch (e) {
    // JSON quebrado: guarda uma cópia antes de cair no padrão, para a pessoa
    // não perder planilhas/mosaico de vez na próxima gravação.
    try { fs.copyFileSync(CAMINHO_CONFIG, CAMINHO_CONFIG.replace(/\.json$/, '.corrompido.json')); } catch (e2) { /* sem backup */ }
    return { ...CONFIG_PADRAO };
  }
}

function carregarConfiguracoes() {
  if (!configEmMemoria) configEmMemoria = lerDoDisco();
  return configEmMemoria;
}

function salvarConfiguracoes(config) {
  configEmMemoria = config;
  fs.mkdirSync(path.dirname(CAMINHO_CONFIG), { recursive: true });
  const tmp = CAMINHO_CONFIG + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2), 'utf8');
  fs.renameSync(tmp, CAMINHO_CONFIG);
}

let janelaPrincipal = null;

// A posição salva só vale se a janela ainda ficar (pelo menos em parte) visível
// em algum monitor — senão (monitor desligado, resolução trocada) ela abriria
// fora da tela e a pessoa não conseguiria nem arrastá-la de volta.
function boundsVisiveis(b) {
  if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return false;
  const larg = Number(b.width) || 380;
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    const visL = Math.min(b.x + larg, a.x + a.width) - Math.max(b.x, a.x);
    const visA = Math.min(b.y + 60, a.y + a.height) - Math.max(b.y, a.y);
    return visL >= 80 && visA >= 30; // sobra espaço para pegar a barra de título
  });
}

function criarJanela() {
  const config = carregarConfiguracoes();
  const bounds = config.windowBounds || CONFIG_PADRAO.windowBounds;
  const posicao = boundsVisiveis(bounds) ? { x: bounds.x, y: bounds.y } : {};

  janelaPrincipal = new BrowserWindow({
    width: Math.max(320, Number(bounds.width) || 380),
    height: Math.max(400, Number(bounds.height) || 620),
    minWidth: 320,
    minHeight: 400,
    ...posicao,
    frame: false,
    resizable: true,
    backgroundColor: '#14201A',
    title: PERFIL ? 'SFL Sinais — ' + PERFIL : 'SFL Sinais',
    alwaysOnTop: !!config.alwaysOnTop,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // O widget fica atrás de outras janelas/minimizado e mesmo assim precisa
      // atualizar e notificar no horário: sem isto o Chromium segura os timers.
      backgroundThrottling: false,
    },
  });

  // O app só mostra o próprio index.html: nenhum link abre janela nova nem
  // navega para fora (links externos, se um dia existirem, abrem no navegador).
  janelaPrincipal.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  janelaPrincipal.webContents.on('will-navigate', (evento) => evento.preventDefault());

  janelaPrincipal.loadFile('index.html');

  // F12 ou Ctrl+Shift+I abre as ferramentas de desenvolvedor (a janela não
  // tem menu): útil pra ver o erro quando algo não responde.
  if (janelaPrincipal.webContents && janelaPrincipal.webContents.on) {
    janelaPrincipal.webContents.on('before-input-event', (evento, entrada) => {
      const atalho = entrada.key === 'F12' || (entrada.control && entrada.shift && String(entrada.key).toLowerCase() === 'i');
      if (entrada.type === 'keyDown' && atalho) janelaPrincipal.webContents.toggleDevTools();
    });
  }

  // Salva posição/tamanho ao mover/redimensionar, para reabrir do mesmo jeito.
  // Esses eventos disparam dezenas de vezes por segundo durante o arraste, então
  // a gravação espera a janela parar (debounce) — e não grava minimizada ou
  // maximizada (no Windows minimizada reporta coordenadas como -32000).
  let temporizadorBounds = null;
  const salvarBounds = () => {
    clearTimeout(temporizadorBounds);
    temporizadorBounds = setTimeout(() => {
      const j = janelaPrincipal;
      if (!j || j.isDestroyed() || j.isMinimized() || j.isMaximized() || j.isFullScreen()) return;
      try {
        salvarConfiguracoes({ ...carregarConfiguracoes(), windowBounds: j.getBounds() });
      } catch (e) { /* disco cheio/sem permissão: tenta de novo no próximo movimento */ }
    }, 400);
  };
  janelaPrincipal.on('resize', salvarBounds);
  janelaPrincipal.on('move', salvarBounds);

  // Para de piscar o ícone na barra de tarefas assim que a pessoa volta
  // a atenção pra janela (ver ipcMain 'window:flash' abaixo).
  janelaPrincipal.on('focus', () => {
    if (janelaPrincipal) janelaPrincipal.flashFrame(false);
  });

  janelaPrincipal.on('close', () => {
    // fechar logo depois de mexer: grava já, sem esperar o debounce
    clearTimeout(temporizadorBounds);
    const j = janelaPrincipal;
    if (j && !j.isMinimized() && !j.isMaximized() && !j.isFullScreen()) {
      try { salvarConfiguracoes({ ...carregarConfiguracoes(), windowBounds: j.getBounds() }); } catch (e) { /* ok */ }
    }
  });

  janelaPrincipal.on('closed', () => {
    janelaPrincipal = null;
    // janela destruída: o vigia assume as notificações
    if (!saindo && bandejaAtiva() && tray) { vigia.iniciar(); atualizarBandeja(); }
  });
}

// ------------------------------------------------------------------
// Bandeja do sistema + vigia
//
// A memória de um app Electron está quase toda na JANELA (processo do renderer
// + GPU). Com "continuar na bandeja", fechar a janela a DESTRÓI de verdade e o
// "vigia" (lib/vigia.js) passa a buscar as planilhas e avisar pelo processo
// principal, sem interface. Clicar no ícone da bandeja recria a janela.
// ------------------------------------------------------------------
let tray = null;
let saindo = false;
let ultimaChecagem = null; // { quando, ok, erro }
const notificacoesVivas = new Set(); // referência até o clique (senão o sistema pode coletar a notificação)

const bandejaAtiva = () => carregarConfiguracoes().fecharParaBandeja !== false;
const rotuloPerfil = () => (PERFIL ? ' (' + PERFIL + ')' : '');

function notificarDoVigia(lista) {
  if (!Notification.isSupported()) return;
  Dados.descreverSinais(lista).forEach((n) => {
    const notificacao = new Notification({ title: n.titulo, body: n.corpo, silent: false });
    const soltar = () => notificacoesVivas.delete(notificacao);
    notificacao.on('click', () => { soltar(); abrirJanela(); });
    notificacao.on('close', soltar);
    if (notificacoesVivas.size > 50) notificacoesVivas.clear();
    notificacoesVivas.add(notificacao);
    notificacao.show();
  });
}

const vigia = criarVigia({
  buscarTexto: (url) => buscarComRetentativa(url),
  obterConfig: carregarConfiguracoes,
  notificar: notificarDoVigia,
  aoCiclo: (resultado) => { ultimaChecagem = resultado; atualizarBandeja(); },
});

function iconeDaBandeja() {
  const arquivo = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  if (!arquivo.isEmpty()) return arquivo;
  return nativeImage.createFromPath(path.join(__dirname, 'icons', 'sunflower.png')).resize({ width: 16, height: 16 });
}

function atualizarBandeja() {
  if (!tray) return;
  const hora = ultimaChecagem ? new Date(ultimaChecagem.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : null;
  const estado = !vigia.ativo
    ? 'janela aberta'
    : !ultimaChecagem ? 'iniciando…' : ultimaChecagem.ok ? 'última checagem ' + hora : 'falha às ' + hora + (ultimaChecagem.erro ? ' — ' + ultimaChecagem.erro : '');
  tray.setToolTip('SFL Sinais' + rotuloPerfil() + ' — ' + estado);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir SFL Sinais' + rotuloPerfil(), click: abrirJanela },
    { type: 'separator' },
    { label: estado.charAt(0).toUpperCase() + estado.slice(1), enabled: false },
    { label: 'Atualizar agora', click: () => vigia.atualizarAgora(), enabled: vigia.ativo },
    {
      label: 'Notificar novos sinais',
      type: 'checkbox',
      checked: carregarConfiguracoes().notifyEnabled !== false,
      click: (item) => {
        try { salvarConfiguracoes({ ...carregarConfiguracoes(), notifyEnabled: item.checked }); } catch (e) { /* mantém */ }
      },
    },
    { type: 'separator' },
    { label: 'Sair', click: () => { saindo = true; app.quit(); } },
  ]));
}

// Cria/remove o ícone conforme a opção "continuar na bandeja".
function aplicarBandeja() {
  if (bandejaAtiva()) {
    if (!tray) {
      try {
        tray = new Tray(iconeDaBandeja());
        tray.on('click', abrirJanela);
      } catch (e) {
        tray = null; // sistema sem bandeja: fechar a janela volta a encerrar o app
      }
    }
    atualizarBandeja();
  } else if (tray) {
    tray.destroy();
    tray = null;
    vigia.parar();
  }
}

// Iniciar com o sistema só no app instalado (em desenvolvimento registraria o
// executável do Electron, não o app).
function aplicarInicioComSistema() {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: !!carregarConfiguracoes().iniciarComSistema,
      args: ['--oculto'].concat(PERFIL ? ['--perfil=' + PERFIL] : []),
    });
  } catch (e) { /* plataforma sem suporte */ }
}

function abrirJanela() {
  const j = janelaPrincipal;
  if (j && !j.isDestroyed()) {
    if (j.isMinimized()) j.restore();
    j.show();
    j.focus();
    return;
  }
  vigia.parar(); // com a janela aberta quem notifica é ela
  criarJanela();
  atualizarBandeja();
}

app.whenReady().then(() => {
  if (!TEM_TRAVA) return;
  aplicarBandeja();
  aplicarInicioComSistema();

  if (process.argv.includes('--oculto') && tray) {
    vigia.iniciar(); // começou com o sistema: direto na bandeja, sem janela
  } else {
    criarJanela();
  }

  // Notebook voltou do sono: confere na hora em vez de esperar o próximo ciclo.
  powerMonitor.on('resume', () => { if (vigia.ativo) vigia.atualizarAgora(); });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) abrirJanela();
  });
});

app.on('before-quit', () => {
  saindo = true;
  vigia.parar();
});

app.on('window-all-closed', () => {
  if (saindo) return;
  // Com a bandeja ligada o app continua vivo (só o vigia); sem ela, fechar a janela encerra.
  if (!(bandejaAtiva() && tray) && process.platform !== 'darwin') app.quit();
});

// ------------------------------------------------------------------
// Busca o CSV publicado. Segue redirecionamentos (o link de "Publicar
// na Web" do Google às vezes redireciona antes de servir o CSV final).
// ------------------------------------------------------------------
const TEMPO_LIMITE_MS = 20000;          // sem resposta em 20 s = erro (antes ficava esperando para sempre)
const TAMANHO_MAXIMO = 15 * 1024 * 1024; // um CSV de planilha nunca precisa disso

function buscarTexto(url) {
  return new Promise((resolve, reject) => {
    let alvo;
    try {
      alvo = new URL(url);
    } catch (e) {
      reject(new Error('URL inválida.'));
      return;
    }
    if (alvo.protocol !== 'https:' && alvo.protocol !== 'http:') {
      reject(new Error('O link precisa começar com https://'));
      return;
    }

    let requisicao;
    try {
      requisicao = net.request({ method: 'GET', url: alvo.href, redirect: 'follow' });
    } catch (e) {
      reject(new Error('URL inválida.'));
      return;
    }

    requisicao.setHeader('User-Agent', 'SFL-Sinais-Widget/1.1');
    requisicao.setHeader('Accept', 'text/csv,text/plain,*/*');
    requisicao.setHeader('Cache-Control', 'no-cache');

    let terminou = false;
    const pedacos = [];
    let total = 0;
    const encerrar = (fn, valor) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(relogio);
      fn(valor);
    };
    const relogio = setTimeout(() => {
      encerrar(reject, new Error('A planilha demorou demais para responder (mais de ' + TEMPO_LIMITE_MS / 1000 + ' s).'));
      try { requisicao.abort(); } catch (e) { /* já encerrada */ }
    }, TEMPO_LIMITE_MS);

    requisicao.on('response', (resposta) => {
      if (resposta.statusCode < 200 || resposta.statusCode >= 400) {
        encerrar(reject, new Error(`A planilha respondeu com o código HTTP ${resposta.statusCode}.`));
        resposta.on('data', () => {}); // drena o corpo para liberar a conexão
        resposta.on('end', () => {});
        return;
      }
      resposta.on('data', (chunk) => {
        total += chunk.length;
        if (total > TAMANHO_MAXIMO) {
          encerrar(reject, new Error('A resposta é grande demais para ser uma planilha.'));
          try { requisicao.abort(); } catch (e) { /* já encerrada */ }
          return;
        }
        pedacos.push(chunk);
      });
      resposta.on('end', () => {
        encerrar(resolve, Buffer.concat(pedacos).toString('utf8').replace(/^\uFEFF/, ''));
      });
      resposta.on('error', (err) => encerrar(reject, err));
    });

    requisicao.on('error', (err) => encerrar(reject, err));
    requisicao.end();
  });
}

// Uma tentativa extra só para falha de REDE (queda momentânea, DNS): erro HTTP
// e timeout não repetem, porque não adianta e só atrasa a resposta.
async function buscarComRetentativa(url) {
  try {
    return await buscarTexto(url);
  } catch (e) {
    if (/^net::ERR_(CONNECTION|NETWORK|INTERNET|NAME|TIMED)/.test(String(e && e.message))) {
      await new Promise((r) => setTimeout(r, 1200));
      return buscarTexto(url);
    }
    throw e;
  }
}

// ------------------------------------------------------------------
// IPC: configurações
// ------------------------------------------------------------------
ipcMain.handle('settings:get', () => carregarConfiguracoes());
ipcMain.handle('perfil:get', () => PERFIL);

ipcMain.handle('settings:set', (evento, parcial) => {
  if (!parcial || typeof parcial !== 'object' || Array.isArray(parcial)) return carregarConfiguracoes();
  const atual = carregarConfiguracoes();
  const novo = { ...atual, ...parcial };
  const mudouBandeja = novo.fecharParaBandeja !== atual.fecharParaBandeja;
  const mudouInicio = novo.iniciarComSistema !== atual.iniciarComSistema;
  salvarConfiguracoes(novo);
  if (mudouBandeja) aplicarBandeja();
  if (mudouInicio) aplicarInicioComSistema();
  atualizarBandeja(); // o menu da bandeja reflete o 'notificar' atual
  return novo;
});

// ------------------------------------------------------------------
// IPC: lista os arquivos de ícone da pasta icons/ (png/webp/jpg/gif/svg)
// ------------------------------------------------------------------
// Lê as imagens de uma pasta e devolve { chave, src } com src em data URL.
// Data URL evita depender de caminho de arquivo (dentro do app instalado a
// pasta icons/ fica empacotada e não dá pra apontar um <img> pra pastas do
// usuário), e funciona com a política de segurança da janela.
const MIME_ICONE = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml' };
function lerIconesDe(dir) {
  const saida = [];
  let nomes = [];
  try { nomes = fs.readdirSync(dir); } catch (e) { return saida; }
  nomes.forEach((f) => {
    const mt = /^(.+)\.(png|webp|jpe?g|gif|svg)$/i.exec(f);
    if (!mt) return;
    try {
      const dados = fs.readFileSync(path.join(dir, f));
      saida.push({ chave: mt[1].toLowerCase(), src: 'data:' + MIME_ICONE[mt[2].toLowerCase()] + ';base64,' + dados.toString('base64') });
    } catch (e) { /* arquivo ilegível: ignora */ }
  });
  return saida;
}

// Ordem de prioridade (o último vence): ícones do app, ícones do app só para
// este perfil, pasta do usuário compartilhada entre perfis, pasta do usuário
// só deste perfil. As duas pastas do usuário são graváveis mesmo com o app
// instalado, então dá pra adicionar ícones sem gerar o instalador de novo.
ipcMain.handle('icons:list', () => {
  const base = path.join(__dirname, 'icons');
  const pastas = [base];
  if (PERFIL) pastas.push(path.join(base, PERFIL));
  pastas.push(path.join(USERDATA_BASE, 'icons'));
  if (PERFIL) pastas.push(path.join(app.getPath('userData'), 'icons'));
  return pastas.flatMap(lerIconesDe);
});

// ------------------------------------------------------------------
// Perfis — gerenciados pela própria interface
// ------------------------------------------------------------------
const NOME_PASTA_BASE = path.basename(USERDATA_BASE);
const DIR_PAI_BASE = path.dirname(USERDATA_BASE);
const REGEX_PERFIL = /^[a-zA-Z0-9_-]{1,30}$/;

function pastaDoPerfil(nome) {
  return nome ? USERDATA_BASE + '-' + nome : USERDATA_BASE;
}

function resumoDoPerfil(nome) {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(pastaDoPerfil(nome), 'configuracoes.json'), 'utf8')); } catch (e) { /* perfil novo */ }
  return { nome, padrao: !nome, atual: nome === PERFIL, temLink: !!(cfg.sheetUrl || cfg.sheetUrl2) };
}

function nomesDePerfisExistentes() {
  const nomes = [];
  try {
    fs.readdirSync(DIR_PAI_BASE, { withFileTypes: true }).forEach((e) => {
      if (!e.isDirectory() || !e.name.startsWith(NOME_PASTA_BASE + '-')) return;
      const nome = e.name.slice(NOME_PASTA_BASE.length + 1);
      if (REGEX_PERFIL.test(nome)) nomes.push(nome);
    });
  } catch (e) { /* sem perfis */ }
  return nomes.sort((a, b) => a.localeCompare(b));
}

function validarNovoNome(nome) {
  const limpo = String(nome || '').trim();
  if (!REGEX_PERFIL.test(limpo)) return { ok: false, error: 'Use de 1 a 30 caracteres: letras sem acento, números, - e _.' };
  const jaExiste = nomesDePerfisExistentes().some((n) => n.toLowerCase() === limpo.toLowerCase());
  if (jaExiste) return { ok: false, error: 'Já existe um perfil com esse nome.' };
  return { ok: true, nome: limpo };
}

ipcMain.handle('perfis:listar', () => ({
  perfis: [resumoDoPerfil('')].concat(nomesDePerfisExistentes().map(resumoDoPerfil)),
  atalhoDisponivel: process.platform === 'win32',
}));

ipcMain.handle('perfis:criar', (evento, nome) => {
  const v = validarNovoNome(nome);
  if (!v.ok) return v;
  try {
    fs.mkdirSync(pastaDoPerfil(v.nome), { recursive: true });
    fs.writeFileSync(path.join(pastaDoPerfil(v.nome), 'configuracoes.json'), JSON.stringify(CONFIG_PADRAO, null, 2), 'utf8');
    return { ok: true, nome: v.nome };
  } catch (e) {
    return { ok: false, error: 'Não consegui criar o perfil: ' + e.message };
  }
});

ipcMain.handle('perfis:abrir', (evento, nome) => {
  if (nome && !REGEX_PERFIL.test(nome)) return { ok: false, error: 'Nome de perfil inválido.' };
  try {
    // em desenvolvimento (electron .) o caminho do app precisa ir como argumento
    const args = app.isPackaged ? [] : [app.getAppPath()];
    if (nome) args.push('--perfil=' + nome);
    const filho = spawn(process.execPath, args, { detached: true, stdio: 'ignore' });
    filho.on('error', () => {});
    filho.unref();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'Não consegui abrir: ' + e.message };
  }
});

ipcMain.handle('perfis:renomear', (evento, antigo, novo) => {
  if (!antigo || !REGEX_PERFIL.test(antigo)) return { ok: false, error: 'O perfil padrão não pode ser renomeado.' };
  if (antigo === PERFIL) return { ok: false, error: 'Este perfil está aberto nesta janela. Abra outro perfil para renomeá-lo.' };
  const v = validarNovoNome(novo);
  if (!v.ok) return v;
  try {
    fs.renameSync(pastaDoPerfil(antigo), pastaDoPerfil(v.nome));
    return { ok: true, nome: v.nome };
  } catch (e) {
    return { ok: false, error: 'Não consegui renomear. Se o perfil estiver aberto em outra janela, feche-a antes. (' + e.code + ')' };
  }
});

ipcMain.handle('perfis:excluir', (evento, nome) => {
  if (!nome || !REGEX_PERFIL.test(nome)) return { ok: false, error: 'O perfil padrão não pode ser excluído.' };
  if (nome === PERFIL) return { ok: false, error: 'Este perfil está aberto nesta janela. Abra outro perfil para excluí-lo.' };
  try {
    fs.rmSync(pastaDoPerfil(nome), { recursive: true, force: true });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'Não consegui excluir. Se o perfil estiver aberto em outra janela, feche-a antes. (' + e.code + ')' };
  }
});

ipcMain.handle('perfis:atalho', (evento, nome) => {
  if (process.platform !== 'win32') return { ok: false, error: 'Atalho automático só no Windows.' };
  if (nome && !REGEX_PERFIL.test(nome)) return { ok: false, error: 'Nome de perfil inválido.' };
  try {
    const arquivo = path.join(app.getPath('desktop'), 'SFL Sinais' + (nome ? ' - ' + nome : '') + '.lnk');
    const args = ((app.isPackaged ? '' : '"' + app.getAppPath() + '" ') + (nome ? '--perfil=' + nome : '')).trim();
    const criado = shell.writeShortcutLink(arquivo, 'create', {
      target: process.execPath,
      args,
      cwd: path.dirname(process.execPath),
      icon: process.execPath,
      iconIndex: 0,
      description: 'SFL Sinais' + (nome ? ' (' + nome + ')' : ''),
    });
    return criado ? { ok: true, caminho: arquivo } : { ok: false, error: 'O Windows não permitiu criar o atalho.' };
  } catch (e) {
    return { ok: false, error: 'Não consegui criar o atalho: ' + e.message };
  }
});

// nome vazio = pasta de ícones compartilhada por todos os perfis
ipcMain.handle('perfis:pasta-icones', async (evento, nome) => {
  if (nome && !REGEX_PERFIL.test(nome)) return { ok: false, error: 'Nome de perfil inválido.' };
  try {
    const dir = path.join(pastaDoPerfil(nome), 'icons');
    fs.mkdirSync(dir, { recursive: true });
    const erro = await shell.openPath(dir);
    return erro ? { ok: false, error: erro } : { ok: true, caminho: dir };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ------------------------------------------------------------------
// IPC: busca de dados
// ------------------------------------------------------------------
ipcMain.handle('sinais:fetch', async (evento, url) => {
  if (!url || !String(url).trim()) {
    return { ok: false, error: 'Nenhum link de planilha configurado.' };
  }
  try {
    const csv = await buscarComRetentativa(String(url).trim());
    return { ok: true, csv };
  } catch (err) {
    return { ok: false, error: err.message || 'Falha desconhecida ao buscar os dados.' };
  }
});

// ------------------------------------------------------------------
// IPC: controles de janela (a barra de título é customizada, sem chrome
// nativo do SO, então os botões precisam falar com o processo principal)
// ------------------------------------------------------------------
ipcMain.on('window:minimize', () => {
  if (janelaPrincipal) janelaPrincipal.minimize();
});

ipcMain.on('window:close', () => {
  if (janelaPrincipal) janelaPrincipal.close();
});

// O mosaico precisa de mais espaço que a lista clássica: aumenta a janela
// (nunca diminui) se ela for menor que isto. window.resizeTo() da página não é
// confiável numa janela criada pelo Electron, então o pedido vem para cá.
ipcMain.handle('window:garantir-tamanho', (evento, largura, altura) => {
  const j = janelaPrincipal;
  if (!j || j.isMaximized() || j.isFullScreen()) return false;
  const [l, a] = j.getSize();
  const nl = Math.max(l, Math.min(Number(largura) || 0, 4000));
  const na = Math.max(a, Math.min(Number(altura) || 0, 4000));
  if (nl !== l || na !== a) j.setSize(nl, na);
  return true;
});

ipcMain.handle('window:set-always-on-top', (evento, flag) => {
  if (janelaPrincipal) janelaPrincipal.setAlwaysOnTop(!!flag);
  const atual = carregarConfiguracoes();
  salvarConfiguracoes({ ...atual, alwaysOnTop: !!flag });
  return !!flag;
});

// Chamado quando a pessoa clica numa notificação de novo sinal: restaura,
// mostra e traz a janela pra frente — a notificação nativa já "aparece por
// cima" sozinha (é o próprio SO que garante isso); isso aqui é só o passo
// seguinte, de levar a pessoa direto pra janela ao clicar nela.
ipcMain.on('window:focus', () => {
  if (!janelaPrincipal) return;
  if (janelaPrincipal.isMinimized()) janelaPrincipal.restore();
  janelaPrincipal.show();
  janelaPrincipal.focus();
});

// Pisca o ícone na barra de tarefas (Windows/Linux) quando um novo sinal
// chega e a janela não está em foco — reforço visual além da notificação
// do SO, sem roubar o foco de outra janela que a pessoa esteja usando.
ipcMain.on('window:flash', () => {
  if (janelaPrincipal && !janelaPrincipal.isFocused()) janelaPrincipal.flashFrame(true);
});
