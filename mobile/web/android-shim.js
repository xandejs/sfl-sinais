// android-shim.js — faz a interface do desktop (renderer.js / mosaico.js)
// funcionar dentro do app Android sem mudar nenhuma linha dela: implementa
// `window.api` (o que no desktop é o preload.js + main.js) em cima do plugin
// nativo "SflNative" (SflNativePlugin.java) e troca a Notification do
// navegador (que o WebView não tem) por notificações nativas.
(function () {
  'use strict';
  const cap = window.Capacitor;
  // O Capacitor injeta nativePromise(plugin, método, argumentos) no WebView; é a
  // chamada mais direta para um plugin próprio (registerPlugin só existe no
  // pacote JS do core, que esta página não carrega).
  let nativo = null;
  if (cap && typeof cap.nativePromise === 'function') {
    nativo = new Proxy({}, { get: (_, metodo) => (args) => cap.nativePromise('SflNative', String(metodo), args || {}) });
  } else if (cap && typeof cap.registerPlugin === 'function') {
    nativo = cap.registerPlugin('SflNative');
  }
  if (!nativo) return; // aberto num navegador comum: não faz nada

  document.documentElement.classList.add('android');

  const PADRAO = {
    sheetUrl: '', sheetUrl2: '',
    refreshMinutes: 5, refreshSinaisMin: '', refreshGraficosSinaisMin: '',
    alwaysOnTop: false, showAll: false, notifyEnabled: true,
    fecharParaBandeja: true,   // no Android: "continuar vigiando com o app fechado"
    iniciarComSistema: false,  // no Android: "iniciar ao ligar o celular"
    colunasExtras: [],
  };

  let config = null;
  let estado = { rodando: false, notificacoes: false, bateriaLivre: true };
  let tentouLigar = false;

  const copia = (o) => JSON.parse(JSON.stringify(o));

  async function carregar() {
    if (config) return config;
    let salvo = {};
    try {
      const r = await nativo.getConfig();
      if (r && r.json) {
        const o = JSON.parse(r.json);
        if (o && typeof o === 'object' && !Array.isArray(o)) salvo = o;
      }
    } catch (e) { /* primeira execução ou JSON ruim: começa do padrão */ }
    config = Object.assign({}, PADRAO, salvo);
    if (!Array.isArray(config.colunasExtras)) config.colunasExtras = [];
    try { estado = await nativo.estado(); } catch (e) { /* sem estado */ }
    return config;
  }

  const temAlgoParaVigiar = (c) => !!(c.modoMosaico || c.sheetUrl || c.sheetUrl2);
  const querVigia = (c) => !!c.fecharParaBandeja && c.notifyEnabled !== false && temAlgoParaVigiar(c);

  // Liga/desliga o serviço de segundo plano conforme a configuração. Pergunta a
  // permissão de notificação no máximo uma vez por abertura do app (a menos que
  // a pessoa tenha acabado de marcar a opção).
  async function sincronizarVigia(c, aoMarcar) {
    try {
      if (querVigia(c)) {
        if (!estado.rodando && (aoMarcar || !tentouLigar)) {
          tentouLigar = true;
          estado = await nativo.vigiaLigar();
        }
      } else if (estado.rodando) {
        estado = await nativo.vigiaDesligar();
      } else if (c.notifyEnabled !== false && !estado.notificacoes && !tentouLigar) {
        tentouLigar = true; // avisos só com o app aberto: ainda precisa da permissão
        estado = await nativo.pedirPermissao();
      }
    } catch (e) { console.warn('Vigia em segundo plano indisponível:', e); }
    window.dispatchEvent(new CustomEvent('sfl-estado', { detail: estado }));
  }

  const nega = async () => ({ ok: false, error: 'Perfis só existem no app de computador.' });

  window.api = {
    getPerfil: async () => '',
    getSettings: async () => {
      const c = await carregar();
      sincronizarVigia(c, false); // sem esperar: não atrasa a abertura
      return copia(c);
    },
    setSettings: async (parcial) => {
      const atual = await carregar();
      if (!parcial || typeof parcial !== 'object' || Array.isArray(parcial)) return copia(atual);
      const marcou = !!parcial.fecharParaBandeja && !atual.fecharParaBandeja;
      config = Object.assign({}, atual, parcial);
      await nativo.setConfig({ json: JSON.stringify(config) });
      await sincronizarVigia(config, marcou);
      return copia(config);
    },
    perfisListar: async () => {
      const c = await carregar();
      return { perfis: [{ nome: '', padrao: true, atual: true, temLink: !!(c.sheetUrl || c.sheetUrl2) }], atalhoDisponivel: false };
    },
    perfisCriar: nega, perfisAbrir: nega, perfisRenomear: nega, perfisExcluir: nega, perfisAtalho: nega, perfisPastaIcones: nega,
    listarIcones: async () => (Array.isArray(window.__ICONES__) ? window.__ICONES__ : []),
    fetchSinais: async (url) => {
      const u = String(url || '').trim();
      if (!u) return { ok: false, error: 'Nenhum link de planilha configurado.' };
      try {
        return await nativo.fetchText({ url: u });
      } catch (e) {
        return { ok: false, error: (e && e.message) || 'Falha ao buscar os dados.' };
      }
    },
    setAlwaysOnTop: async (flag) => !!flag,
    garantirTamanho: async () => true,
    minimize: () => { nativo.minimizar().catch(() => {}); },
    close: () => { nativo.minimizar().catch(() => {}); },
    focarJanela: () => {},
    piscarJanela: () => {},
  };

  // Notificações feitas pela própria interface (o serviço nativo é quem avisa
  // quando está rodando; senão haveria aviso em dobro).
  function NotificacaoAndroid(titulo, opcoes) {
    const o = opcoes || {};
    if (!estado.rodando) {
      nativo.notificar({ titulo: String(titulo || ''), corpo: String(o.body || ''), tag: String(o.tag || '') }).catch(() => {});
    }
    this.onclick = null;
    this.close = function () {};
  }
  NotificacaoAndroid.permission = 'granted';
  NotificacaoAndroid.requestPermission = () => Promise.resolve('granted');
  window.Notification = NotificacaoAndroid;

  // Botão "voltar" do Android (chamado pelo MainActivity): fecha o que estiver
  // aberto; devolve false quando não há nada a fechar (aí o app vai para o fundo).
  window.__sflVoltar = function () {
    const modal = document.querySelector('.modal');
    if (modal) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }
    const menu = document.querySelector('.menu-tipos');
    if (menu) { menu.remove(); return true; }
    const aberto = document.querySelector('#painel-config.aberto, #painel-perfis.aberto');
    if (aberto) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }
    return false;
  };

  // Linha de ajuda sobre o modo segundo plano (bateria) dentro das configurações.
  window.addEventListener('DOMContentLoaded', () => {
    const rotulo = (id, texto) => {
      const span = document.querySelector('#' + id + ' + span');
      if (span) span.textContent = texto;
    };
    rotulo('input-bandeja', 'Continuar vigiando com o app fechado (aviso de novo sinal mesmo com a tela apagada)');
    rotulo('input-iniciar-sistema', 'Religar o vigia quando o celular ligar');

    const alvo = document.querySelector('#input-iniciar-sistema');
    const bloco = alvo && alvo.closest('label');
    if (!bloco) return;
    const ajuda = document.createElement('div');
    ajuda.className = 'android-bateria';
    const texto = document.createElement('p');
    texto.className = 'painel-config__ajuda';
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'botao-pequeno';
    botao.textContent = 'Liberar uso de bateria';
    botao.addEventListener('click', () => { nativo.abrirConfigBateria().catch(() => {}); });
    ajuda.append(texto, botao);
    bloco.after(ajuda);
    const atualizar = () => {
      if (!estado.notificacoes) {
        texto.textContent = 'As notificações estão bloqueadas para este app. Ative em Configurações do Android → Apps → SFL Sinais → Notificações.';
      } else if (!estado.bateriaLivre) {
        texto.textContent = 'Para o vigia não ser pausado com a tela apagada, libere o app da economia de bateria.';
      } else {
        texto.textContent = 'Vigia em segundo plano liberado.';
      }
      botao.hidden = !!estado.bateriaLivre;
    };
    window.addEventListener('sfl-estado', atualizar);
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState !== 'visible') return;
      try { estado = await nativo.estado(); } catch (e) { /* mantém */ }
      atualizar();
    });
    atualizar();
  });
})();
