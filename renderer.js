// renderer.js — roda dentro da janela (contexto isolado, sem Node direto;
// tudo que precisa do processo principal passa por window.api, exposto
// no preload.js).

'use strict';

// --------------------------------------------------------------------------
// Ícones por item — sprites reais do jogo (pasta icons/, arquivo por item,
// nome normalizado em minúsculo/underscore). Item fora dessa lista (ex.:
// algo novo adicionado ao jogo antes do pacote de ícones ser atualizado, ou
// de uma planilha totalmente diferente) cai no emoji padrão — nunca quebra
// a linha, só fica menos bonito.
//
// Pra adicionar/trocar um ícone: solte o arquivo em icons/ com o nome em
// minúsculo e espaços trocados por "_" (ex.: "Merino Wool" ->
// merino_wool.png) e inclua a entrada correspondente aqui embaixo.
// --------------------------------------------------------------------------
// Mapa chave -> arquivo, montado em tempo de execução a partir do que
// existe na pasta icons/ (ver listarIcones no main.js). Basta soltar
// "copper.png" lá e reabrir o app. Chave = nome do arquivo sem extensão.
let ICONES_ARQUIVO = {};
const ICONE_PADRAO = '🌱';

function chaveIcone(nome) {
  return String(nome || '').trim().toLowerCase().replace(/\s+/g, '_');
}

function caminhoIconeItem(nome) {
  return ICONES_ARQUIVO[chaveIcone(nome)] || null; // data URL montada em listarIcones
}

// --------------------------------------------------------------------------
// Lógica pura (CSV, números, mescla de fontes, classificação do sinal) mora
// em lib/dados.js, que também roda no Node (ver test/). Aqui entram como
// globais para o mosaico.js usar as mesmas funções.
// --------------------------------------------------------------------------
const {
  parseCSV, csvParaObjetos, normalizarRegistro, mesclarFontes, valorPreenchido,
  ehNumerico, limparNumero, fmtNumero, fmtAuto, fmtPct, casasDaColuna, CASAS_PADRAO,
  numeroDe, casasDoBruto, fmtCelula, classificarRegistros, filtrarEOrdenarSinais,
  novosSinais, estadoDosItens, descreverSinais,
} = Dados;

// --------------------------------------------------------------------------
// Estado da aplicação
// --------------------------------------------------------------------------
let configuracoes = null;
let intervaloId = null;
let ultimosClassificados = [];
let primeiraCarga = true;
// Estado do ciclo anterior, por item ("buy"/"sell"/"other") — usado só pra
// detectar TRANSIÇÕES (ex.: item virou COMPRAR agora) e não notificar de
// novo a cada atualização enquanto o sinal continuar o mesmo. Começa null
// de propósito: a primeira leitura vira a "linha de base" sem notificar
// nada (senão todo sinal já ativo na hora de abrir o app dispararia uma
// notificação de uma vez).
let estadoAnteriorItens = null;
// Lista de trabalho das colunas extras dentro do painel de configurações —
// espelha o DOM enquanto a pessoa edita, só vira configuracoes.colunasExtras
// de fato quando ela clica em "Salvar e atualizar".
let colunasExtrasEmEdicao = [];

// --------------------------------------------------------------------------
// Referências de elementos
// --------------------------------------------------------------------------
const el = {
  dot: document.getElementById('dot'),
  lista: document.getElementById('lista'),
  statusContagem: document.getElementById('status-contagem'),
  statusAtualizado: document.getElementById('status-atualizado'),
  bannerErro: document.getElementById('banner-erro'),
  bannerErroTexto: document.getElementById('banner-erro-texto'),
  btnTentarNovamente: document.getElementById('btn-tentar-novamente'),
  estadoVazio: document.getElementById('estado-vazio'),
  estadoSemSinais: document.getElementById('estado-sem-sinais'),
  estadoCarregando: document.getElementById('estado-carregando'),
  painelConfig: document.getElementById('painel-config'),
  inputUrl: document.getElementById('input-url'),
  inputUrl2: document.getElementById('input-url-2'),
  inputIntervalo: document.getElementById('input-intervalo'),
  inputIntervaloSinais: document.getElementById('input-intervalo-sinais'),
  inputIntervaloGraficos: document.getElementById('input-intervalo-graficos'),
  inputSempreVisivel: document.getElementById('input-sempre-visivel'),
  inputMostrarTudo: document.getElementById('input-mostrar-tudo'),
  inputNotificar: document.getElementById('input-notificar'),
  inputBandeja: document.getElementById('input-bandeja'),
  inputIniciarSistema: document.getElementById('input-iniciar-sistema'),
  listaColunasExtras: document.getElementById('lista-colunas-extras'),
  btnAddColuna: document.getElementById('btn-add-coluna'),
  btnAtualizar: document.getElementById('btn-atualizar'),
  btnConfig: document.getElementById('btn-config'),
  btnPerfis: document.getElementById('btn-perfis'),
  painelPerfis: document.getElementById('painel-perfis'),
  listaPerfis: document.getElementById('lista-perfis'),
  inputNovoPerfil: document.getElementById('input-novo-perfil'),
  btnCriarPerfil: document.getElementById('btn-criar-perfil'),
  btnPastaIconesGeral: document.getElementById('btn-pasta-icones-geral'),
  btnFecharPerfis: document.getElementById('btn-fechar-perfis'),
  perfisMsg: document.getElementById('perfis-msg'),
  btnConfigVazio: document.getElementById('btn-config-vazio'),
  btnMinimizar: document.getElementById('btn-minimizar'),
  btnFechar: document.getElementById('btn-fechar'),
  btnSalvarConfig: document.getElementById('btn-salvar-config'),
  btnCancelarConfig: document.getElementById('btn-cancelar-config'),
};

// --------------------------------------------------------------------------
// Helpers de visibilidade dos estados (só um por vez)
// --------------------------------------------------------------------------
function mostrarApenas(idParaMostrar) {
  const grupos = ['estadoVazio', 'estadoSemSinais', 'estadoCarregando'];
  grupos.forEach((chave) => {
    el[chave].hidden = chave !== idParaMostrar;
  });
  el.lista.hidden = idParaMostrar !== null;
}

function togglePainelConfig(forcar) {
  const abrir = forcar !== undefined ? forcar : !el.painelConfig.classList.contains('aberto');
  if (abrir) fecharPainelPerfis();
  el.painelConfig.classList.toggle('aberto', abrir);
  el.painelConfig.setAttribute('aria-hidden', String(!abrir));
  if (abrir) el.inputUrl.focus();
}

// --------------------------------------------------------------------------
// Perfis — painel de gerenciamento
// --------------------------------------------------------------------------
let perfisEstado = { perfis: [], atalhoDisponivel: false };
let perfilRenomeando = null; // nome do perfil em edição de nome
let perfilExcluindo = null;  // nome do perfil aguardando segundo clique de confirmação

function msgPerfis(texto, erro) {
  el.perfisMsg.textContent = texto || '';
  el.perfisMsg.style.color = erro ? 'var(--sell)' : '';
}

function fecharPainelPerfis() {
  el.painelPerfis.classList.remove('aberto');
  el.painelPerfis.setAttribute('aria-hidden', 'true');
}

function togglePainelPerfis(forcar) {
  const abrir = forcar !== undefined ? forcar : !el.painelPerfis.classList.contains('aberto');
  if (!abrir) { fecharPainelPerfis(); return; }
  el.painelConfig.classList.remove('aberto');
  el.painelConfig.setAttribute('aria-hidden', 'true');
  el.painelPerfis.classList.add('aberto');
  el.painelPerfis.setAttribute('aria-hidden', 'false');
  perfilRenomeando = null;
  perfilExcluindo = null;
  msgPerfis('');
  recarregarPerfis();
}

async function recarregarPerfis() {
  try {
    perfisEstado = await window.api.perfisListar();
  } catch (e) {
    msgPerfis('Não consegui listar os perfis.', true);
  }
  renderizarPerfis();
}

function botaoPerfil(texto, titulo, aoClicar, classeExtra) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'botao-pequeno' + (classeExtra ? ' ' + classeExtra : '');
  b.textContent = texto;
  b.title = titulo;
  b.addEventListener('click', aoClicar);
  return b;
}

function badgePerfil(texto, classeExtra) {
  const s = document.createElement('span');
  s.className = 'badge-perfil' + (classeExtra ? ' ' + classeExtra : '');
  s.textContent = texto;
  return s;
}

async function executarAcaoPerfil(promessa, mensagemOk) {
  const res = await promessa;
  if (res && res.ok) {
    msgPerfis(mensagemOk || '');
  } else {
    msgPerfis((res && res.error) || 'Não deu certo.', true);
  }
  return res;
}

function renderizarPerfis() {
  el.listaPerfis.innerHTML = '';
  perfisEstado.perfis.forEach((p) => {
    const linha = document.createElement('div');
    linha.className = 'linha-perfil' + (p.atual ? ' linha-perfil--atual' : '');

    const info = document.createElement('div');
    info.className = 'linha-perfil__info';
    const acoes = document.createElement('div');
    acoes.className = 'linha-perfil__acoes';

    if (perfilRenomeando === p.nome && !p.padrao) {
      const campo = document.createElement('input');
      campo.type = 'text';
      campo.value = p.nome;
      campo.maxLength = 30;
      campo.spellcheck = false;
      info.appendChild(campo);
      acoes.appendChild(botaoPerfil('Salvar', 'Salvar o novo nome', async () => {
        const res = await executarAcaoPerfil(window.api.perfisRenomear(p.nome, campo.value), 'Perfil renomeado.');
        if (res && res.ok) perfilRenomeando = null;
        recarregarPerfis();
      }));
      acoes.appendChild(botaoPerfil('Cancelar', 'Cancelar', () => { perfilRenomeando = null; renderizarPerfis(); }));
      linha.appendChild(info);
      linha.appendChild(acoes);
      el.listaPerfis.appendChild(linha);
      setTimeout(() => campo.focus(), 0);
      return;
    }

    const nome = document.createElement('span');
    nome.className = 'linha-perfil__nome';
    nome.textContent = p.padrao ? 'Padrão' : p.nome;
    info.appendChild(nome);
    if (p.atual) info.appendChild(badgePerfil('aberto aqui', 'badge-perfil--atual'));
    if (!p.temLink) info.appendChild(badgePerfil('sem planilha'));

    if (!p.atual) {
      acoes.appendChild(botaoPerfil('Abrir', 'Abrir este perfil em uma nova janela', () => {
        perfilExcluindo = null;
        executarAcaoPerfil(window.api.perfisAbrir(p.nome), 'Abrindo "' + (p.padrao ? 'Padrão' : p.nome) + '"…');
      }));
    }
    if (perfisEstado.atalhoDisponivel) {
      acoes.appendChild(botaoPerfil('Atalho', 'Criar atalho na área de trabalho', () => {
        executarAcaoPerfil(window.api.perfisAtalho(p.nome), 'Atalho criado na área de trabalho.');
      }));
    }
    if (!p.padrao) {
      acoes.appendChild(botaoPerfil('Ícones', 'Abrir a pasta de ícones só deste perfil', () => {
        executarAcaoPerfil(window.api.perfisPastaIcones(p.nome), 'Pasta de ícones aberta. Reabra o perfil depois de adicionar arquivos.');
      }));
    }
    if (!p.padrao && !p.atual) {
      acoes.appendChild(botaoPerfil('Renomear', 'Renomear este perfil', () => {
        perfilExcluindo = null;
        perfilRenomeando = p.nome;
        renderizarPerfis();
      }));
      const confirmando = perfilExcluindo === p.nome;
      acoes.appendChild(botaoPerfil(confirmando ? 'Confirmar?' : 'Excluir', confirmando ? 'Clique de novo para apagar o perfil e sua configuração' : 'Excluir este perfil', async () => {
        if (!confirmando) { perfilExcluindo = p.nome; renderizarPerfis(); return; }
        perfilExcluindo = null;
        await executarAcaoPerfil(window.api.perfisExcluir(p.nome), 'Perfil excluído.');
        recarregarPerfis();
      }, 'botao-pequeno--perigo'));
    }

    linha.appendChild(info);
    linha.appendChild(acoes);
    el.listaPerfis.appendChild(linha);
  });
}

async function criarPerfil() {
  const res = await executarAcaoPerfil(window.api.perfisCriar(el.inputNovoPerfil.value), '');
  if (res && res.ok) {
    el.inputNovoPerfil.value = '';
    msgPerfis('Perfil "' + res.nome + '" criado. Clique em Abrir e cole o link da planilha em ⚙.');
    recarregarPerfis();
  }
}

// --------------------------------------------------------------------------
// Colunas extras — edição dentro do painel de configurações
// --------------------------------------------------------------------------
function renderizarColunasExtras() {
  el.listaColunasExtras.innerHTML = '';

  if (colunasExtrasEmEdicao.length === 0) {
    const vazio = document.createElement('p');
    vazio.className = 'colunas-extras-vazio';
    vazio.textContent = 'Nenhuma coluna extra cadastrada ainda.';
    el.listaColunasExtras.appendChild(vazio);
    return;
  }

  colunasExtrasEmEdicao.forEach((def, indice) => {
    const linha = document.createElement('div');
    linha.className = 'linha-coluna-extra';

    const inputColuna = document.createElement('input');
    inputColuna.type = 'text';
    inputColuna.className = 'coluna-extra__nome';
    inputColuna.placeholder = 'Coluna no CSV (ex.: ALOCAÇÃO)';
    inputColuna.value = def.coluna || '';
    inputColuna.spellcheck = false;
    inputColuna.addEventListener('input', (ev) => { colunasExtrasEmEdicao[indice].coluna = ev.target.value; });

    const inputRotulo = document.createElement('input');
    inputRotulo.type = 'text';
    inputRotulo.className = 'coluna-extra__rotulo';
    inputRotulo.placeholder = 'Rótulo (opcional)';
    inputRotulo.value = def.rotulo || '';
    inputRotulo.spellcheck = false;
    inputRotulo.addEventListener('input', (ev) => { colunasExtrasEmEdicao[indice].rotulo = ev.target.value; });

    const selectCasas = document.createElement('select');
    selectCasas.className = 'coluna-extra__casas';
    selectCasas.title = 'Casas decimais mostradas (Auto = as que a planilha trouxer)';
    selectCasas.setAttribute('aria-label', 'Casas decimais');
    [['auto', 'Auto'], ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => [String(n), n + ' casas'])].forEach(([valor, texto]) => {
      const opcao = document.createElement('option');
      opcao.value = valor;
      opcao.textContent = valor === 'auto' ? texto : (valor === '1' ? '1 casa' : texto);
      selectCasas.appendChild(opcao);
    });
    selectCasas.value = String(casasDaColuna(def));
    selectCasas.addEventListener('change', (ev) => {
      colunasExtrasEmEdicao[indice].casas = ev.target.value === 'auto' ? 'auto' : Number(ev.target.value);
    });

    const labelPositivo = document.createElement('label');
    labelPositivo.className = 'linha-coluna-extra__positivo';
    labelPositivo.title = 'Mostrar só quando o valor for maior que zero';
    const checkPositivo = document.createElement('input');
    checkPositivo.type = 'checkbox';
    checkPositivo.checked = !!def.somentePositivo;
    checkPositivo.addEventListener('change', (ev) => { colunasExtrasEmEdicao[indice].somentePositivo = ev.target.checked; });
    labelPositivo.appendChild(checkPositivo);
    labelPositivo.appendChild(document.createTextNode(' só > 0'));

    const btnRemover = document.createElement('button');
    btnRemover.type = 'button';
    btnRemover.className = 'linha-coluna-extra__remover';
    btnRemover.title = 'Remover esta coluna';
    btnRemover.setAttribute('aria-label', 'Remover esta coluna');
    btnRemover.textContent = '×';
    btnRemover.addEventListener('click', () => {
      colunasExtrasEmEdicao.splice(indice, 1);
      renderizarColunasExtras();
    });

    linha.appendChild(inputColuna);
    linha.appendChild(inputRotulo);
    linha.appendChild(selectCasas);
    linha.appendChild(labelPositivo);
    linha.appendChild(btnRemover);
    el.listaColunasExtras.appendChild(linha);
  });
}

function adicionarColunaExtra() {
  colunasExtrasEmEdicao.push({ coluna: '', rotulo: '', somentePositivo: false, casas: CASAS_PADRAO });
  renderizarColunasExtras();
  // foca o campo "coluna" recém-criado, pra já poder digitar
  const campos = el.listaColunasExtras.querySelectorAll('.coluna-extra__nome');
  const ultimo = campos[campos.length - 1];
  if (ultimo) ultimo.focus();
}

function preencherPainelConfig() {
  el.inputUrl.value = configuracoes.sheetUrl || '';
  el.inputUrl2.value = configuracoes.sheetUrl2 || '';
  el.inputIntervalo.value = configuracoes.refreshMinutes || 5;
  el.inputIntervaloSinais.value = configuracoes.refreshSinaisMin || '';
  el.inputIntervaloGraficos.value = configuracoes.refreshGraficosSinaisMin || '';
  el.inputSempreVisivel.checked = !!configuracoes.alwaysOnTop;
  el.inputMostrarTudo.checked = !!configuracoes.showAll;
  el.inputNotificar.checked = configuracoes.notifyEnabled !== false;
  el.inputBandeja.checked = configuracoes.fecharParaBandeja !== false;
  el.inputIniciarSistema.checked = !!configuracoes.iniciarComSistema;
  // cópia profunda rasa — não deve mexer no array salvo até confirmar
  colunasExtrasEmEdicao = (configuracoes.colunasExtras || []).map((d) => ({ coluna: d.coluna || '', rotulo: d.rotulo || '', somentePositivo: !!d.somentePositivo, casas: casasDaColuna(d) }));
  renderizarColunasExtras();
}

function setDot(estado, titulo) {
  el.dot.className = 'dot dot--' + estado;
  if (titulo) el.dot.title = titulo;
}

function mostrarErro(mensagem) {
  el.bannerErroTexto.textContent = mensagem;
  el.bannerErro.hidden = false;
}
function esconderErro() {
  el.bannerErro.hidden = true;
}

// --------------------------------------------------------------------------
// Renderização de uma linha
// --------------------------------------------------------------------------
function montarLinha(x, desatualizado) {
  const { registro, cls } = x;
  const nome = registro.item || '?';
  const roi = limparNumero(registro.roi);
  const entrada = limparNumero(registro.entrada);
  const saida = limparNumero(registro.saida);

  const linha = document.createElement('div');
  linha.className = 'linha' + (desatualizado ? ' linha--desatualizada' : '');
  if (registro.atualizado) linha.title = 'Gerado pelo bot às ' + registro.atualizado;

  const icone = document.createElement('div');
  icone.className = 'linha__icone';
  icone.setAttribute('aria-hidden', 'true');
  const caminhoIcone = caminhoIconeItem(nome);
  if (caminhoIcone) {
    const img = document.createElement('img');
    img.src = caminhoIcone;
    img.alt = '';
    img.className = 'linha__icone-img';
    // Se o arquivo não carregar por algum motivo (ícone ausente/corrompido
    // depois de empacotar), cai pro emoji padrão em vez de deixar um
    // ícone de imagem quebrada.
    img.onerror = () => {
      icone.innerHTML = '';
      icone.textContent = ICONE_PADRAO;
    };
    icone.appendChild(img);
  } else {
    icone.textContent = ICONE_PADRAO;
  }
  linha.appendChild(icone);

  const corpo = document.createElement('div');
  corpo.className = 'linha__corpo';

  // --- linha de topo: nome + origem + pill ---
  const topo = document.createElement('div');
  topo.className = 'linha__topo';

  const nomeGrupo = document.createElement('div');
  nomeGrupo.className = 'linha__nome-grupo';

  const nomeEl = document.createElement('span');
  nomeEl.className = 'linha__nome';
  nomeEl.textContent = nome;
  nomeGrupo.appendChild(nomeEl);

  if (registro.origem) {
    const origemEl = document.createElement('span');
    origemEl.className = 'linha__origem';
    origemEl.textContent = registro.origem === 'Revenda' ? '🔁 revenda' : '🌾 colheita';
    nomeGrupo.appendChild(origemEl);
  }
  topo.appendChild(nomeGrupo);

  const pillGrupo = document.createElement('div');
  pillGrupo.className = 'linha__pill-grupo';

  if (cls.alerta) {
    const alertaEl = document.createElement('span');
    alertaEl.className = 'linha__alerta';
    alertaEl.textContent = cls.alerta;
    pillGrupo.appendChild(alertaEl);
  }

  const pill = document.createElement('span');
  pill.className = 'pill pill--' + cls.tipo;
  pill.textContent = cls.tipo === 'buy' ? 'comprar' : cls.tipo === 'sell' ? 'vender' : (cls.rotulo || 'aguardando');
  pillGrupo.appendChild(pill);

  topo.appendChild(pillGrupo);
  corpo.appendChild(topo);

  // --- linha de dados: preço/ROI/entrada/saída + estoque/alocação (quando a fonte tiver) + extras configuráveis ---
  const dados = document.createElement('div');
  dados.className = 'linha__dados';

  // Texto vindo da planilha (rótulos, valores de colunas extras) entra sempre
  // como textContent — nunca como HTML.
  const addStat = (rotulo, valorTexto, classeExtra) => {
    const span = document.createElement('span');
    const b = document.createElement('b');
    b.textContent = rotulo;
    const v = document.createElement('span');
    v.className = 'valor' + (classeExtra ? ' ' + classeExtra : '');
    v.textContent = valorTexto;
    span.append(b, v);
    dados.appendChild(span);
  };

  // undefined = a planilha não tem essa coluna (não mostra); em branco = tem,
  // mas sem valor naquele item (mostra 0, como sempre fez).
  const valorRoiClasse = cls.tipo === 'buy' ? 'valor--buy' : cls.tipo === 'sell' ? 'valor--sell' : '';
  if (registro.roi !== undefined) addStat('roi', fmtPct(roi), valorRoiClasse);
  if (registro.preco !== undefined) addStat('preço', fmtNumero(limparNumero(registro.preco)));
  if (registro.entrada !== undefined) addStat('entrada', fmtNumero(entrada));
  if (registro.saida !== undefined) addStat('saída', fmtNumero(saida));

  // STOK/ALOC só existem quando a fonte tem essas colunas — o "!== undefined"
  // distingue "coluna não existe nessa planilha" de "existe e está em
  // branco" (planilha pode gravar ALOC em branco de propósito quando o gap
  // é zero).
  if (registro.stok !== undefined) {
    addStat('estoque', fmtAuto(registro.stok, 2));
  }
  // Alocação só aparece quando é positiva (falta comprar pra bater a meta).
  // Zero, negativa (já acima da meta) ou em branco ficam escondidas.
  if (registro.aloc !== undefined && ehNumerico(registro.aloc)) {
    const alocNum = limparNumero(registro.aloc);
    if (alocNum > 0) addStat('alocação', '+' + fmtAuto(registro.aloc, 2), 'valor--buy');
  }

  // Colunas extras configuradas pelo usuário em ⚙ Configurações. Mostradas
  // só quando o valor existe nesse registro (o próprio pegar() já devolve
  // undefined se a coluna não existir na planilha configurada). Valores
  // puramente numéricos (como "-20,3" ou "4,7%") são formatados como
  // número; o resto é mostrado como texto puro, pra não estragar rótulos
  // como "EVITAR" ou "NEUTRO" que vêm da planilha de alocação.
  (configuracoes.colunasExtras || []).forEach((def) => {
    if (!def || !def.coluna) return;
    const bruto = registro.extras ? registro.extras[def.coluna] : undefined;
    if (!valorPreenchido(bruto)) return;
    // "só se positivo": esconde valores zero, negativos ou não numéricos
    if (def.somentePositivo && !(ehNumerico(bruto) && limparNumero(bruto) > 0)) return;
    const rotulo = (def.rotulo && def.rotulo.trim()) || def.coluna;
    if (ehNumerico(bruto)) {
      const casas = casasDaColuna(def);
      addStat(rotulo, casas === 'auto' ? fmtAuto(bruto) : fmtNumero(limparNumero(bruto), casas));
    } else {
      addStat(rotulo, String(bruto));
    }
  });

  corpo.appendChild(dados);
  linha.appendChild(corpo);

  return linha;
}

// --------------------------------------------------------------------------
// Renderização da lista completa
// --------------------------------------------------------------------------
function renderizarLista(classificados, opcoes) {
  opcoes = opcoes || {};
  const desatualizado = !!opcoes.desatualizado;

  const filtrados = filtrarEOrdenarSinais(classificados, configuracoes.showAll);

  const nCompra = classificados.filter((x) => x.cls.tipo === 'buy').length;
  const nVenda = classificados.filter((x) => x.cls.tipo === 'sell').length;
  el.statusContagem.textContent = nCompra + ' para comprar · ' + nVenda + ' para vender';

  if (filtrados.length === 0) {
    el.lista.textContent = '';
    mostrarApenas('estadoSemSinais');
    return;
  }

  // refazer a lista zera a rolagem; guarda e devolve para não "pular" para o
  // topo a cada atualização
  const rolagem = el.lista.scrollTop;
  mostrarApenas(null);
  el.lista.textContent = '';
  const fragmento = document.createDocumentFragment();
  filtrados.forEach((x) => fragmento.appendChild(montarLinha(x, desatualizado)));
  el.lista.appendChild(fragmento);
  el.lista.scrollTop = rolagem;
}

function atualizarRodapeHorario() {
  const agora = new Date();
  el.statusAtualizado.textContent = 'atualizado às ' + agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// --------------------------------------------------------------------------
// Notificações de desktop — notificação nativa do sistema quando um item
// TRANSICIONA para COMPRAR/VENDER (compara o ciclo atual com o anterior; ver
// estadoAnteriorItens). Vários sinais de uma vez viram uma notificação só, e
// a mesma tag evita duplicata quando dois widgets mostram o mesmo item.
// --------------------------------------------------------------------------
function mostrarNotificacao(titulo, corpo, tag) {
  try {
    const notificacao = new Notification(titulo, { body: corpo, tag, silent: false });
    notificacao.onclick = () => window.api.focarJanela();
  } catch (e) {
    console.warn('Falha ao criar notificação nativa:', e);
  }
}

// `lista` = [{ registro, cls }] dos itens que acabaram de virar sinal. O texto
// (e o agrupamento em resumo) vem de lib/dados.js, igual ao modo bandeja.
function anunciarSinais(lista) {
  if (!lista.length) return;
  descreverSinais(lista).forEach((n) => mostrarNotificacao(n.titulo, n.corpo, n.tag));
  if (document.hasFocus && !document.hasFocus()) window.api.piscarJanela();
}

function processarNotificacoes(classificados) {
  // Só notifica a partir da SEGUNDA leitura em diante — a primeira vira a
  // linha de base (senão todo sinal já ativo ao abrir o app dispararia aviso).
  if (estadoAnteriorItens && configuracoes.notifyEnabled) {
    anunciarSinais(novosSinais(classificados, estadoAnteriorItens));
  }
  estadoAnteriorItens = estadoDosItens(classificados);
}

// --------------------------------------------------------------------------
// Ciclo de atualização (modo clássico)
// --------------------------------------------------------------------------
// Busca uma fonte (link do painel de config) e devolve os registros já
// normalizados. url vazia = fonte não configurada, não é erro.
async function buscarFonteNormalizada(url) {
  if (!url) return { ok: true, registros: [] };
  let resultado;
  try {
    resultado = await window.api.fetchSinais(url);
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'Falha ao buscar os dados.' };
  }
  if (!resultado.ok) return { ok: false, error: resultado.error };
  if (Planilha.pareceHtml(resultado.csv)) {
    return { ok: false, error: 'o Google devolveu uma página de login em vez de dados — publique a aba como CSV (ou compartilhe como "Qualquer pessoa com o link")' };
  }
  const brutos = csvParaObjetos(resultado.csv);
  if (brutos.length === 0) return { ok: false, error: 'CSV vazio' };
  return { ok: true, registros: brutos.map((b) => normalizarRegistro(b, configuracoes.colunasExtras)) };
}

// Último dado bom de cada fonte: se uma cair, a lista continua com o que
// ela trouxe da última vez (esmaecida) em vez de perder as colunas dela —
// e, principalmente, sem transformar todo item em "sem dado" quando é a
// fonte que traz a decisão que fica fora do ar.
const cacheFontes = { principal: null, secundaria: null };

function resolverFonte(nome, url, res) {
  if (!url) return { registros: [], falhou: false, antigo: false };
  if (res.ok) {
    cacheFontes[nome] = { url, registros: res.registros };
    return { registros: res.registros, falhou: false, antigo: false };
  }
  const c = cacheFontes[nome];
  const aproveita = !!(c && c.url === url);
  return { registros: aproveita ? c.registros : null, falhou: true, antigo: aproveita, erro: res.error };
}

let atualizando = false;
let refazerDepois = false;
let geracao = 0; // sobe quando a configuração muda: respostas de buscas antigas são descartadas

// forcar=false (batida do relógio no mosaico): só busca o que já venceu pelo tempo de cada categoria.
async function atualizarAgora(forcar) {
  // Modo mosaico: quem busca e desenha é o mosaico.js.
  if (window.Mosaico && window.Mosaico.ativo) return window.Mosaico.atualizar(forcar !== false);

  // uma busca por vez; um pedido durante a busca (ex.: clique em ⟳) roda logo em seguida
  if (atualizando) { refazerDepois = true; return; }
  atualizando = true;
  try {
    await atualizarClassico();
  } finally {
    atualizando = false;
    if (refazerDepois) { refazerDepois = false; atualizarAgora(); }
  }
}

async function atualizarClassico() {
  const minhaGeracao = geracao;
  const urlPrincipal = (configuracoes.sheetUrl || '').trim();
  const urlSecundaria = (configuracoes.sheetUrl2 || '').trim();

  if (!urlPrincipal && !urlSecundaria) {
    mostrarApenas('estadoVazio');
    setDot('parado', 'Nenhuma planilha configurada.');
    return;
  }

  if (primeiraCarga) mostrarApenas('estadoCarregando');

  const [resPrincipal, resSecundaria] = await Promise.all([
    buscarFonteNormalizada(urlPrincipal),
    buscarFonteNormalizada(urlSecundaria),
  ]);
  if (minhaGeracao !== geracao) return; // trocaram o link no meio da busca

  const fP = resolverFonte('principal', urlPrincipal, resPrincipal);
  const fS = resolverFonte('secundaria', urlSecundaria, resSecundaria);
  const falhas = [];
  if (fP.falhou) falhas.push('principal (' + fP.erro + ')');
  if (fS.falhou) falhas.push('secundário (' + fS.erro + ')');
  const totalConfiguradas = (urlPrincipal ? 1 : 0) + (urlSecundaria ? 1 : 0);
  const todasFalharam = falhas.length === totalConfiguradas;
  const antigo = fP.antigo || fS.antigo;

  // Todas falharam e não há nenhum dado bom guardado: só o erro.
  if (todasFalharam && !antigo) {
    mostrarErro('Não foi possível carregar os sinais agora. Verifique o(s) link(s) publicado(s) ou sua conexão. (' + falhas.join('; ') + ')');
    setDot('erro', 'Falha na última atualização.');
    if (primeiraCarga) mostrarApenas('estadoVazio');
    primeiraCarga = false;
    return;
  }

  try {
    const mesclados = mesclarFontes(fP.registros || [], fS.registros || []);
    if (mesclados.length === 0) throw new Error('Nenhum item encontrado nas fontes configuradas');

    const classificados = classificarRegistros(mesclados);
    // Só notifica com TODAS as fontes respondendo: com uma fora do ar a
    // classificação pode estar incompleta e a volta dela pareceria "sinal novo".
    if (falhas.length === 0) processarNotificacoes(classificados);
    ultimosClassificados = classificados;

    if (todasFalharam) {
      mostrarErro('Não foi possível carregar os sinais agora. Mostrando o último dado bom. (' + falhas.join('; ') + ')');
    } else if (falhas.length > 0) {
      mostrarErro('Uma das fontes não respondeu (' + falhas.join('; ') + '). ' + (antigo ? 'Mostrando o último dado bom dela.' : 'Mostrando o que consegui carregar da outra.'));
    } else {
      esconderErro();
    }

    renderizarLista(classificados, { desatualizado: antigo });
    if (!todasFalharam) atualizarRodapeHorario();
    setDot(
      todasFalharam ? 'erro' : falhas.length > 0 ? 'parado' : 'ok',
      todasFalharam ? 'Falha na última atualização.' : falhas.length > 0 ? 'Uma das fontes falhou nesta atualização.' : 'Conectado — última atualização agora.'
    );
  } catch (e) {
    mostrarErro('Recebi uma resposta, mas não consegui interpretar como uma tabela de sinais. Confira se o(s) link(s) são o CSV publicado da aba certa.');
    setDot('erro', 'Falha ao interpretar os dados.');
  }

  primeiraCarga = false;
}

function reiniciarCicloAtualizacao() {
  if (intervaloId) clearInterval(intervaloId);
  geracao++;
  estadoAnteriorItens = null; // troca de link/reconfig = nova linha de base, sem notificar de uma vez
  atualizarAgora();
  if (window.Mosaico && window.Mosaico.ativo) {
    // cada categoria (sinais / gráficos dos sinais / demais) tem o seu tempo: o relógio bate
    // com frequência e o mosaico só busca o que venceu
    intervaloId = setInterval(() => atualizarAgora(false), 15000);
  } else {
    const min = Number(configuracoes.refreshSinaisMin) || Number(configuracoes.refreshMinutes) || 5;
    intervaloId = setInterval(() => atualizarAgora(true), Math.max(0.5, min) * 60000);
  }
}

// --------------------------------------------------------------------------
// Configurações — salvar / cancelar
// --------------------------------------------------------------------------
async function salvarConfig() {
  const novaUrl = el.inputUrl.value.trim();
  const novaUrl2 = el.inputUrl2.value.trim();
  const novoIntervalo = Math.min(60, Math.max(1, parseInt(el.inputIntervalo.value, 10) || 5));
  const minOpcional = (campo) => { const n = parseFloat(String(campo.value).replace(',', '.')); return n > 0 ? Math.min(1440, Math.max(0.5, n)) : ''; };
  const novoMostrarTudo = el.inputMostrarTudo.checked;
  const novoNotificar = el.inputNotificar.checked;
  // só mantém colunas com nome preenchido — uma linha deixada em branco
  // (ex.: clicou em "+ adicionar" e desistiu) não vira coluna fantasma
  const novasColunasExtras = colunasExtrasEmEdicao
    .map((d) => ({ coluna: (d.coluna || '').trim(), rotulo: (d.rotulo || '').trim(), somentePositivo: !!d.somentePositivo, casas: casasDaColuna(d) }))
    .filter((d) => d.coluna);

  configuracoes = await window.api.setSettings({
    sheetUrl: novaUrl,
    sheetUrl2: novaUrl2,
    refreshMinutes: novoIntervalo,
    refreshSinaisMin: minOpcional(el.inputIntervaloSinais),
    refreshGraficosSinaisMin: minOpcional(el.inputIntervaloGraficos),
    showAll: novoMostrarTudo,
    notifyEnabled: novoNotificar,
    fecharParaBandeja: el.inputBandeja.checked,
    iniciarComSistema: el.inputIniciarSistema.checked,
    colunasExtras: novasColunasExtras,
  });

  togglePainelConfig(false);
  reiniciarCicloAtualizacao();
}

// --------------------------------------------------------------------------
// Inicialização
// --------------------------------------------------------------------------
async function iniciar() {
  configuracoes = await window.api.getSettings();
  try {
    const perfil = await window.api.getPerfil();
    if (perfil) {
      const t = document.querySelector('.titlebar__titulo');
      if (t) t.textContent = 'SFL Sinais · ' + perfil;
      document.title = 'SFL Sinais — ' + perfil;
    }
  } catch (e) { /* título padrão */ }
  try {
    const arquivos = await window.api.listarIcones();
    arquivos.forEach(({ chave, src }) => { ICONES_ARQUIVO[chave] = src; });
  } catch (e) {
    console.warn('Não consegui listar a pasta icons/:', e);
  }
  preencherPainelConfig();

  if (configuracoes.modoMosaico && window.Mosaico) {
    window.Mosaico.iniciarJaAtivo();
    reiniciarCicloAtualizacao();
  } else if (!configuracoes.sheetUrl && !configuracoes.sheetUrl2) {
    mostrarApenas('estadoVazio');
    togglePainelConfig(true);
  } else {
    reiniciarCicloAtualizacao();
  }

  // --- eventos: titlebar ---
  el.btnAtualizar.addEventListener('click', () => atualizarAgora());
  el.btnConfig.addEventListener('click', () => togglePainelConfig());
  document.getElementById('btn-mosaico').addEventListener('click', async () => {
    if (!window.Mosaico) {
      mostrarErro('O mosaico não carregou: faltam o arquivo mosaico.js e a pasta lib/ ao lado do index.html. Copie a pasta inteira do zip (sobrescrevendo) e reabra o app.');
      return;
    }
    try {
      await window.Mosaico.alternar();
    } catch (e) {
      console.error(e);
      mostrarErro('Falha ao alternar o mosaico: ' + ((e && e.message) || e));
    }
  });
  // voltou a internet: atualiza na hora em vez de esperar o próximo ciclo
  window.addEventListener('online', () => atualizarAgora(true));
  el.btnMinimizar.addEventListener('click', () => window.api.minimize());
  el.btnFechar.addEventListener('click', () => window.api.close());

  // --- eventos: painel de configurações ---
  el.btnSalvarConfig.addEventListener('click', salvarConfig);
  el.btnCancelarConfig.addEventListener('click', () => {
    preencherPainelConfig();
    togglePainelConfig(false);
  });
  el.btnConfigVazio.addEventListener('click', () => togglePainelConfig(true));
  el.btnAddColuna.addEventListener('click', adicionarColunaExtra);

  // --- eventos: painel de perfis ---
  el.btnPerfis.addEventListener('click', () => togglePainelPerfis());
  el.btnFecharPerfis.addEventListener('click', () => togglePainelPerfis(false));
  el.btnCriarPerfil.addEventListener('click', criarPerfil);
  el.inputNovoPerfil.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') criarPerfil(); });
  el.btnPastaIconesGeral.addEventListener('click', () => {
    executarAcaoPerfil(window.api.perfisPastaIcones(''), 'Pasta de ícones aberta. Reabra o app depois de adicionar arquivos.');
  });

  el.inputSempreVisivel.addEventListener('change', async (ev) => {
    const flag = ev.target.checked;
    await window.api.setAlwaysOnTop(flag);
    configuracoes.alwaysOnTop = flag;
  });

  el.btnTentarNovamente.addEventListener('click', () => atualizarAgora());

  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (el.painelConfig.classList.contains('aberto')) togglePainelConfig(false);
    else if (el.painelPerfis.classList.contains('aberto')) togglePainelPerfis(false);
  });
}

// Erros inesperados aparecem no banner (em vez de passar em silêncio). O aviso
// "ResizeObserver loop…" é inofensivo e muito comum: não vale banner.
window.addEventListener('error', (ev) => {
  if (/ResizeObserver loop/i.test(ev.message || '')) return;
  mostrarErro('Erro inesperado: ' + ev.message);
});
window.addEventListener('unhandledrejection', (ev) => {
  mostrarErro('Erro inesperado: ' + ((ev.reason && ev.reason.message) || ev.reason));
});

document.addEventListener('DOMContentLoaded', iniciar);
