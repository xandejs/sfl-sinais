// mosaico.js — modo "mosaico": uma grade de widgets (lista de sinais,
// tabela, valor único, gráfico) alimentados por várias planilhas, cada
// widget apontando para uma aba e um intervalo/célula. Carregado depois do
// renderer.js e usa as funções dele (formatação, sinais, notificações).

'use strict';

window.Mosaico = (function () {
  const LINHA = 48;          // altura de uma linha da grade (px)
  const VAO = 8;             // espaço entre widgets (px)
  const PASSO = LINHA + VAO;

  const TIPOS = {
    sinais:  { nome: 'Lista de sinais', w: 6, h: 8 },
    tabela:  { nome: 'Tabela de um intervalo', w: 6, h: 5 },
    valor:   { nome: 'Valor único (célula)', w: 3, h: 2 },
    grafico: { nome: 'Gráfico', w: 6, h: 5 },
    cartoes: { nome: 'Cartões (painel)', w: 12, h: 4 },
    meta:    { nome: 'Meta (barra de progresso)', w: 6, h: 3 },
  };

  const M = {
    ativo: false,
    editando: false,
    planilhas: [],
    widgets: [],
    dados: new Map(),    // "idPlanilha||aba" -> { ok, matriz, erro, em }
    notif: new Map(),    // idWidget -> Map(item -> tipo), pra notificar só transições
    corpos: new Map(),   // idWidget -> elemento do corpo
    abertos: new Map(),  // idWidget -> Set(nome normalizado) dos sinais com gráfico expandido
    buscando: false,
    ro: null,
  };

  const $ = (id) => document.getElementById(id);
  const clonar = (o) => JSON.parse(JSON.stringify(o));

  // ------------------------------------------------------------------
  // Configuração: ler, semear a partir do modo clássico, salvar
  // ------------------------------------------------------------------
  // Copia as posições calculadas pela grade para os widgets EXISTENTES, sem
  // trocar os objetos: os botões do cabeçalho e as tabelas guardam o `w` que
  // receberam ao montar, e substituir o objeto os deixava com a posição velha.
  function aplicarPosicoes(layout) {
    const porId = new Map(layout.map((l) => [l.id, l]));
    M.widgets.forEach((w) => {
      const l = porId.get(w.id);
      if (l) { w.x = l.x; w.y = l.y; w.w = l.w; w.h = l.h; }
    });
  }

  function reposicionar(fixoId) {
    aplicarPosicoes(Grade.ajustar(M.widgets, fixoId || null));
  }

  // Lê a configuração salva e descarta/corrige o que estiver quebrado (tipo
  // desconhecido, id repetido, coordenada inválida), para um JSON editado à
  // mão ou de versão antiga não derrubar o mosaico inteiro.
  function lerConfig() {
    const planilhas = Array.isArray(configuracoes.planilhas) ? configuracoes.planilhas : [];
    M.planilhas = clonar(planilhas).filter((p) => p && p.id && typeof p.url === 'string');
    const brutos = configuracoes.mosaico && Array.isArray(configuracoes.mosaico.widgets) ? configuracoes.mosaico.widgets : [];
    const vistos = new Set();
    const num = (v, padrao) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : padrao);
    M.widgets = clonar(brutos)
      .filter((w) => w && TIPOS[w.tipo] && w.id && !vistos.has(w.id) && vistos.add(w.id))
      .map((w) => ({ ...w, x: num(w.x, 0), y: num(w.y, 0), w: num(w.w, TIPOS[w.tipo].w), h: num(w.h, TIPOS[w.tipo].h) }));
    if (M.widgets.length) reposicionar(null);
  }

  function novoId(prefixo, existentes) {
    let n = existentes.length + 1;
    while (existentes.some((x) => x.id === prefixo + n)) n++;
    return prefixo + n;
  }

  // Primeira vez no mosaico: aproveita os links que já estavam no modo
  // clássico e monta um mosaico de partida com a lista de sinais.
  function semear() {
    if (M.planilhas.length === 0) {
      const a = (configuracoes.sheetUrl || '').trim();
      const b = (configuracoes.sheetUrl2 || '').trim();
      if (a) M.planilhas.push({ id: 'p1', nome: 'Planilha 1', url: a });
      if (b) M.planilhas.push({ id: novoId('p', M.planilhas), nome: 'Planilha 2', url: b });
    }
    if (M.widgets.length === 0 && M.planilhas.length > 0) {
      M.widgets.push({
        id: 'w1', tipo: 'sinais', x: 0, y: 0, w: 12, h: 9, titulo: 'Sinais',
        planilha: M.planilhas[0].id, aba: '', intervalo: '',
        planilha2: M.planilhas[1] ? M.planilhas[1].id : '', aba2: '', intervalo2: '',
        mostrarTudo: !!configuracoes.showAll, notificar: true,
      });
    }
  }

  async function salvar(extra) {
    configuracoes = await window.api.setSettings({
      planilhas: M.planilhas,
      mosaico: { widgets: M.widgets },
      ...(extra || {}),
    });
  }

  // ------------------------------------------------------------------
  // Entrar / sair do modo
  // ------------------------------------------------------------------
  function entrarVisual() {
    M.ativo = true;
    el.lista.hidden = true;
    ['estadoVazio', 'estadoSemSinais', 'estadoCarregando'].forEach((k) => { el[k].hidden = true; });
    $('barra-mosaico').hidden = false;
    $('mosaico-area').hidden = false;
    el.painelConfig.classList.add('painel-config--mosaico');
    $('btn-mosaico').classList.add('botao-icone--ativo');
    $('btn-mosaico').title = 'Voltar à lista clássica';
    if (!M.ro && typeof ResizeObserver !== 'undefined') {
      M.ro = new ResizeObserver(() => aplicarLayoutNoQuadro(null));
      M.ro.observe($('mosaico-area'));
    }
    montarTudo();
  }

  async function entrar() {
    lerConfig();
    semear();
    configuracoes.modoMosaico = true;
    await salvar({ modoMosaico: true });
    try {
      if (window.innerWidth < 700) {
        if (window.api.garantirTamanho) await window.api.garantirTamanho(760, 640);
        else window.resizeTo(Math.max(window.outerWidth, 760), Math.max(window.outerHeight, 640));
      }
    } catch (e) { /* sem redimensionar */ }
    entrarVisual();
    reiniciarCicloAtualizacao();
    if (M.planilhas.length === 0) abrirPlanilhas();
  }

  async function sair() {
    if (M.editando) alternarEdicao(false);
    M.ativo = false;
    $('barra-mosaico').hidden = true;
    $('mosaico-area').hidden = true;
    el.painelConfig.classList.remove('painel-config--mosaico');
    $('btn-mosaico').classList.remove('botao-icone--ativo');
    $('btn-mosaico').title = 'Mosaico de widgets';
    el.lista.hidden = false;
    configuracoes = await window.api.setSettings({ modoMosaico: false });
    reiniciarCicloAtualizacao();
  }

  function alternar() { return M.ativo ? sair() : entrar(); }

  function iniciarJaAtivo() {
    lerConfig();
    semear();
    entrarVisual();
  }

  // ------------------------------------------------------------------
  // Grade: posicionar, montar widgets
  // ------------------------------------------------------------------
  function larguraColuna() {
    const area = $('mosaico');
    const larg = area.clientWidth || 720;
    return (larg + VAO) / Grade.COLUNAS;
  }

  function posicionar(w, elemento) {
    const col = larguraColuna();
    elemento.style.left = Math.round(w.x * col) + 'px';
    elemento.style.top = w.y * PASSO + 'px';
    elemento.style.width = Math.round(w.w * col - VAO) + 'px';
    elemento.style.height = w.h * PASSO - VAO + 'px';
  }

  function aplicarLayout(layout) {
    const area = $('mosaico');
    if (!area) return;
    const lista = layout || M.widgets;
    area.style.setProperty('--col-w', larguraColuna() + 'px');
    area.style.setProperty('--lin-h', PASSO + 'px');
    area.style.height = Math.max(1, Grade.alturaTotal(lista)) * PASSO + (M.editando ? 140 : 0) + 'px';
    lista.forEach((w) => {
      const e = area.querySelector('[data-id="' + w.id + '"]');
      if (e) posicionar(w, e);
    });
    // gráficos/cartões dependem do tamanho real: só redesenha quem mudou de tamanho
    M.corpos.forEach(redesenharSeMudou);
    area.querySelectorAll('.linha__grafico:not([hidden])').forEach(redesenharSeMudou);
  }

  function redesenharSeMudou(corpo) {
    if (!corpo || !corpo._redesenhar) return;
    const tam = corpo.clientWidth + 'x' + corpo.clientHeight;
    if (corpo._tam === tam) return;
    corpo._tam = tam;
    corpo._redesenhar();
  }

  // Durante o arraste o layout é pedido a cada movimento do mouse; aqui vira no
  // máximo um por quadro de animação.
  let layoutPendente = null;
  let quadroLayout = 0;
  function aplicarLayoutNoQuadro(layout) {
    layoutPendente = layout || null;
    if (quadroLayout) return;
    quadroLayout = requestAnimationFrame(() => {
      quadroLayout = 0;
      const l = layoutPendente;
      layoutPendente = null;
      aplicarLayout(l || undefined);
    });
  }
  function cancelarLayoutPendente() {
    if (quadroLayout) cancelAnimationFrame(quadroLayout);
    quadroLayout = 0;
    layoutPendente = null;
  }

  function montarTudo() {
    const area = $('mosaico');
    area.textContent = '';
    M.corpos.clear();
    area.classList.toggle('mosaico--editando', M.editando);

    if (M.widgets.length === 0) {
      const vazio = document.createElement('div');
      vazio.className = 'mosaico__vazio';
      const t = document.createElement('p');
      t.className = 'estado-vazio__titulo';
      t.textContent = M.planilhas.length === 0 ? 'Nenhuma planilha ainda' : 'Mosaico vazio';
      const d = document.createElement('p');
      d.className = 'estado-vazio__texto';
      d.textContent = M.planilhas.length === 0
        ? 'Comece adicionando o link de uma planilha do Google Sheets.'
        : 'Clique em Editar mosaico e depois em + Widget para montar seu painel.';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'botao botao--principal';
      b.textContent = M.planilhas.length === 0 ? 'Adicionar planilha' : 'Editar mosaico';
      b.addEventListener('click', () => (M.planilhas.length === 0 ? abrirPlanilhas() : alternarEdicao(true)));
      vazio.append(t, d, b);
      area.appendChild(vazio);
      area.style.height = '';
    } else {
      M.widgets.forEach((w) => area.appendChild(montarWidget(w)));
      aplicarLayout();
      renderizarCorpos();
    }
    atualizarBarra();
  }

  function botaoWidget(texto, titulo, aoClicar) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'widget__botao';
    b.textContent = texto;
    b.title = titulo;
    b.setAttribute('aria-label', titulo);
    b.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    b.addEventListener('click', (ev) => { ev.stopPropagation(); aoClicar(b); });
    return b;
  }

  function montarWidget(w) {
    const sec = document.createElement('section');
    sec.className = 'widget widget--' + w.tipo;
    sec.dataset.id = w.id;

    const cabeca = document.createElement('header');
    cabeca.className = 'widget__cabeca';
    const titulo = document.createElement('span');
    titulo.className = 'widget__titulo';
    titulo.textContent = w.titulo || (w.tipo === 'grafico' && w.fonte === 'item' && w.item ? w.item : w.tipo === 'meta' ? 'Meta' : (TIPOS[w.tipo] || {}).nome || w.tipo);
    const resumo = document.createElement('span');
    resumo.className = 'widget__resumo';
    const acoes = document.createElement('span');
    acoes.className = 'widget__acoes';
    const atual = () => M.widgets.find((x) => x.id === w.id) || w;
    acoes.appendChild(botaoWidget('⧉', 'Duplicar este widget', () => duplicar(atual())));
    acoes.appendChild(botaoWidget('⚙', 'Configurar este widget', () => abrirConfigWidget(atual(), false)));
    acoes.appendChild(botaoWidget('×', 'Remover este widget', (b) => {
      if (b.dataset.confirmar) { remover(w.id); return; }
      b.dataset.confirmar = '1';
      b.textContent = '?';
      b.title = 'Clique de novo para remover';
      setTimeout(() => { b.dataset.confirmar = ''; b.textContent = '×'; b.title = 'Remover este widget'; }, 3000);
    }));
    cabeca.append(titulo, resumo, acoes);

    const corpo = document.createElement('div');
    corpo.className = 'widget__corpo';
    M.corpos.set(w.id, corpo);

    const capa = document.createElement('div');   // só no modo edição: arrasta de qualquer ponto
    capa.className = 'widget__capa';
    capa.addEventListener('pointerdown', (ev) => iniciarArraste(ev, w, 'mover'));
    const alca = document.createElement('div');
    alca.className = 'widget__alca';
    alca.title = 'Arraste para redimensionar';
    alca.addEventListener('pointerdown', (ev) => iniciarArraste(ev, w, 'esticar'));

    // o widget anima largura/altura: quando termina, o gráfico/cartões redesenham no tamanho final
    sec.addEventListener('transitionend', (ev) => {
      if (ev.target === sec && (ev.propertyName === 'width' || ev.propertyName === 'height')) redesenharSeMudou(corpo);
    });

    sec.append(cabeca, corpo, capa, alca);
    return sec;
  }

  function remover(id) {
    M.widgets = M.widgets.filter((w) => w.id !== id);
    M.notif.delete(id);
    M.abertos.delete(id);
    reposicionar(null);
    salvar();
    montarTudo();
  }

  // ------------------------------------------------------------------
  // Arrastar e redimensionar
  // ------------------------------------------------------------------
  function iniciarArraste(ev, w, modo) {
    if (!M.editando || ev.button > 0) return;
    ev.preventDefault();
    const area = $('mosaico');
    const elemento = area.querySelector('[data-id="' + w.id + '"]');
    const col = larguraColuna();
    const original = M.widgets.map((i) => ({ id: i.id, x: i.x, y: i.y, w: i.w, h: i.h }));
    const o = original.find((i) => i.id === w.id);
    const x0 = ev.clientX, y0 = ev.clientY;
    let ultimo = original;
    elemento.classList.add('widget--arrastando');

    function mover(e) {
      const dx = Math.round((e.clientX - x0) / col);
      const dy = Math.round((e.clientY - y0) / PASSO);
      const novo = modo === 'mover' ? { ...o, x: o.x + dx, y: o.y + dy } : { ...o, w: o.w + dx, h: o.h + dy };
      ultimo = Grade.ajustar(original.map((i) => (i.id === o.id ? novo : i)), o.id);
      aplicarLayoutNoQuadro(ultimo);
    }
    function soltar() {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', soltar);
      window.removeEventListener('pointercancel', soltar);
      cancelarLayoutPendente();
      elemento.classList.remove('widget--arrastando');
      aplicarPosicoes(ultimo);
      aplicarLayout();
      salvar();
    }
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', soltar);
    window.addEventListener('pointercancel', soltar);
  }

  // ------------------------------------------------------------------
  // Barra do mosaico (Editar / + Widget / Planilhas / Concluir)
  // ------------------------------------------------------------------
  function botaoBarra(texto, aoClicar, classe) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'botao-pequeno ' + (classe || '');
    b.textContent = texto;
    b.addEventListener('click', aoClicar);
    return b;
  }

  function atualizarBarra() {
    const barra = $('barra-mosaico');
    barra.textContent = '';
    if (M.editando) {
      const mais = botaoBarra('+ Widget', () => alternarMenuTipos(mais));
      barra.append(mais, botaoBarra('Planilhas', abrirPlanilhas), botaoBarra('Concluir', () => alternarEdicao(false), 'botao-pequeno--destaque'));
    } else {
      barra.append(botaoBarra('Editar mosaico', () => alternarEdicao(true)), botaoBarra('Planilhas', abrirPlanilhas));
    }
    const n = M.widgets.length;
    el.statusContagem.textContent = n + (n === 1 ? ' widget' : ' widgets');
  }

  function alternarEdicao(flag) {
    M.editando = flag !== undefined ? flag : !M.editando;
    $('mosaico').classList.toggle('mosaico--editando', M.editando);
    fecharMenuTipos();
    atualizarBarra();
    aplicarLayout();
  }

  function fecharMenuTipos() {
    const m = document.querySelector('.menu-tipos');
    if (m) m.remove();
  }

  function alternarMenuTipos(ancora) {
    if (document.querySelector('.menu-tipos')) { fecharMenuTipos(); return; }
    const menu = document.createElement('div');
    menu.className = 'menu-tipos';
    Object.keys(TIPOS).forEach((tipo) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = TIPOS[tipo].nome;
      b.addEventListener('click', () => { fecharMenuTipos(); adicionarWidget(tipo); });
      menu.appendChild(b);
    });
    const r = ancora.getBoundingClientRect();
    menu.style.left = Math.max(8, r.left) + 'px';
    menu.style.top = r.bottom + 4 + 'px';
    document.body.appendChild(menu);
  }

  // Preenche só o que falta no widget com os valores padrão do tipo.
  function aplicarPadroes(w, tipo) {
    const p = {};
    if (tipo === 'sinais') Object.assign(p, { planilha2: '', aba2: '', intervalo2: '', mostrarTudo: false, notificar: true });
    if (tipo === 'sinais' && !w.graf) w.graf = grafPadrao(w.planilha);
    if (tipo === 'tabela') Object.assign(p, { cabecalho: true, casas: 'auto' });
    if (tipo === 'cartoes') Object.assign(p, { estrutura: 'tvf', casas: 'auto', cor: 'neutro' });
    if (tipo === 'meta') Object.assign(p, { metaModo: 'item', metaItem: '', colItem: 'A', colValor: '', cabecalho: true, metaManual: '', metaCelula: '', saldoModo: 'manual', saldoManual: '', saldoPlanilha: '', saldoAba: '', saldoCelula: '', unidade: 'FLOWER', casas: 'auto', cor: 'auto' });
    if (tipo === 'valor') Object.assign(p, { prefixo: '', sufixo: '', casas: 'auto', cor: 'auto' });
    if (tipo === 'grafico') Object.assign(p, { tipoGrafico: 'linha', cabecalho: true, rotulosNaPrimeiraColuna: true, suavizacao: 'leve', corSerie: 'dourado', iconeTitulo: true, corWidget: 'padrao', fonte: 'intervalo', item: '', colItem: 'A', colValores: '', colRotulo: '', ultimos: '', refMinModo: 'nenhum', refMinValor: '', refMaxModo: 'nenhum', refMaxValor: '', refCentro: 'nenhum' });
    Object.keys(p).forEach((k) => { if (w[k] === undefined) w[k] = p[k]; });
  }

  // Gráfico que abre ao clicar num sinal (widget "Lista de sinais").
  // Mesmos campos do widget Gráfico no modo "Um item"; o item é o da linha clicada.
  function grafPadrao(planilha) {
    return {
      ativo: false, planilha: planilha || '', aba: '', intervalo: '', cabecalho: true,
      colItem: 'A', colValores: '', colRotulo: '', ultimos: '',
      tipoGrafico: 'linha', suavizacao: 'leve', corSerie: 'dourado', altura: 180,
      refMinModo: 'nenhum', refMinValor: '', refMaxModo: 'nenhum', refMaxValor: '', refCentro: 'nenhum',
    };
  }

  function duplicar(w) {
    const t = TIPOS[w.tipo];
    const copia = clonar(w);
    copia.id = novoId('w', M.widgets);
    copia.titulo = (w.titulo || t.nome) + ' (cópia)';
    const lugar = Grade.proximoLugar(M.widgets, w.w, w.h);
    copia.x = lugar.x;
    copia.y = lugar.y;
    M.widgets.push(copia);
    reposicionar(copia.id);
    salvar();
    montarTudo();
  }

  function adicionarWidget(tipo) {
    if (M.planilhas.length === 0) { abrirPlanilhas(); return; }
    const t = TIPOS[tipo];
    const lugar = Grade.proximoLugar(M.widgets, t.w, t.h);
    const w = {
      id: novoId('w', M.widgets), tipo, x: lugar.x, y: lugar.y, w: t.w, h: t.h, titulo: '',
      planilha: M.planilhas[0].id, aba: '', intervalo: '',
    };
    aplicarPadroes(w, tipo);
    if (tipo === 'cartoes') w.intervalo = 'A1:D3';
    abrirConfigWidget(w, true);
  }

  // ------------------------------------------------------------------
  // Busca de dados (uma vez por planilha+aba em cada ciclo)
  // ------------------------------------------------------------------
  function dicaErro(erro, aba) {
    let msg = erro || 'Falha ao buscar a planilha.';
    if (/HTTP 40[0-4]/.test(msg)) {
      msg += /^\d+$/.test(aba || '') || !aba
        ? ' Confira se a planilha está compartilhada como "Qualquer pessoa com o link".'
        : ' Confira o nome da aba e se a planilha está compartilhada como "Qualquer pessoa com o link".';
    }
    return msg;
  }

  async function buscarMatriz(idPlanilha, aba) {
    const p = M.planilhas.find((x) => x.id === idPlanilha);
    if (!p) return { ok: false, erro: 'Planilha não encontrada (foi removida?). Escolha outra na configuração do widget.' };
    const r = Planilha.resolverUrl(p.url, aba);
    if (!r.ok) return { ok: false, erro: r.erro };
    let resp;
    try {
      resp = await window.api.fetchSinais(r.url);
    } catch (e) {
      return { ok: false, erro: (e && e.message) || 'Falha ao buscar a planilha.' };
    }
    if (!resp.ok) return { ok: false, erro: dicaErro(resp.error, aba) };
    if (Planilha.pareceHtml(resp.csv)) {
      return { ok: false, erro: 'O Google devolveu uma página em vez de dados. Compartilhe a planilha como "Qualquer pessoa com o link" e confira a aba.' };
    }
    return { ok: true, matriz: parseCSV(resp.csv), assinatura: Dados.assinatura(resp.csv) };
  }

  const chaveDados = (idPlanilha, aba) => idPlanilha + '||' + String(aba || '').trim().toLowerCase();

  function fontesDe(w) {
    const lista = [{ planilha: w.planilha, aba: w.aba }];
    if (w.tipo === 'meta') return fontesMeta(w);
    if (w.tipo === 'sinais' && w.planilha2) lista.push({ planilha: w.planilha2, aba: w.aba2 });
    if (w.tipo === 'sinais' && w.graf && w.graf.ativo && w.graf.planilha) lista.push({ planilha: w.graf.planilha, aba: w.graf.aba });
    return lista;
  }

  // Widget Meta: a planilha da meta só é lida se a meta vem do item da lista ou
  // de uma célula; a do saldo só se o saldo vem de uma célula.
  function fontesMeta(w) {
    const l = [];
    if (w.metaModo !== 'manual') l.push({ planilha: w.planilha, aba: w.aba });
    if (w.saldoModo === 'celula') l.push({ planilha: w.saldoPlanilha || w.planilha, aba: w.saldoAba });
    return l;
  }

  async function guardar(f) {
    const k = chaveDados(f.planilha, f.aba);
    const r = await buscarMatriz(f.planilha, f.aba);
    const antes = M.dados.get(k);
    const nova = r.ok
      ? { ok: true, matriz: r.matriz, assinatura: r.assinatura, em: Date.now(), tentou: Date.now() }
      : { ok: false, erro: r.erro, matriz: antes && antes.matriz, assinatura: antes && antes.assinatura, em: antes && antes.em, tentou: Date.now() };
    // `mudou`: o que se vê na tela depende só do conteúdo e de ok/erro — se nada
    // disso mudou, o widget nem precisa ser redesenhado (some o "piscar" e a rolagem fica quieta)
    nova.mudou = !antes || antes.ok !== nova.ok || antes.assinatura !== nova.assinatura || antes.erro !== nova.erro;
    M.dados.set(k, nova);
    return nova;
  }

  // Cada fonte pertence a uma categoria, com tempo próprio (config.):
  //   sinais          -> refreshSinaisMin
  //   graficosSinais  -> refreshGraficosSinaisMin
  //   demais          -> refreshMinutes
  // Vazio = usa refreshMinutes. Fonte usada por mais de uma categoria segue a de menor tempo.
  function minutosDe(cat) {
    const base = Number(configuracoes.refreshMinutes) || 5;
    const v = Number({ sinais: configuracoes.refreshSinaisMin, graficosSinais: configuracoes.refreshGraficosSinaisMin, demais: configuracoes.refreshMinutes }[cat]);
    return v > 0 ? v : base;
  }

  function categoriasDe(w) {
    if (w.tipo === 'meta') return fontesMeta(w).map((f) => ({ ...f, cat: 'demais' }));
    if (w.tipo !== 'sinais') return [{ planilha: w.planilha, aba: w.aba, cat: 'demais' }];
    const l = [{ planilha: w.planilha, aba: w.aba, cat: 'sinais' }];
    if (w.planilha2) l.push({ planilha: w.planilha2, aba: w.aba2, cat: 'sinais' });
    if (w.graf && w.graf.ativo && w.graf.planilha) l.push({ planilha: w.graf.planilha, aba: w.graf.aba, cat: 'graficosSinais' });
    return l;
  }

  async function atualizar(forcar) {
    if (!M.ativo) return;
    if (M.widgets.length === 0) { setDot('parado', 'Mosaico vazio.'); return; }
    if (M.buscando) {
      if (forcar) M.pendente = true;   // ⟳ no meio de uma busca: roda de novo logo depois
      return;
    }
    M.buscando = true;
    try {
      const jobs = new Map();   // chave -> { f, min }
      M.widgets.forEach((w) => categoriasDe(w).forEach((f) => {
        const k = chaveDados(f.planilha, f.aba);
        const min = minutosDe(f.cat);
        const j = jobs.get(k);
        if (!j) jobs.set(k, { f, min, cats: new Set([f.cat]) }); else { j.min = Math.min(j.min, min); j.cats.add(f.cat); }
      }));
      const agora = Date.now();
      const vencidos = [...jobs.entries()].filter(([k, j]) => {
        const d = M.dados.get(k);
        return forcar || !d || !d.tentou || agora - d.tentou >= j.min * 60000 - 2000;
      });
      if (vencidos.length === 0) return;
      await Promise.all(vencidos.map(([, j]) => guardar(j.f)));
      const buscadas = new Map(vencidos);
      M.widgets.forEach((w) => {
        const corpo = M.corpos.get(w.id);
        if (!corpo) return;
        const cats = categoriasDe(w).filter((f) => {
          const k = chaveDados(f.planilha, f.aba);
          return buscadas.has(k) && (M.dados.get(k) || {}).mudou;
        });
        if (cats.length === 0) return;
        if (w.tipo === 'sinais' && cats.every((f) => f.cat === 'graficosSinais')) {
          // só o histórico mudou: refaz os gráficos abertos, sem mexer na lista
          corpo.querySelectorAll('.linha__grafico:not([hidden])').forEach((c) => { if (c._refazer) c._refazer(); });
        } else {
          renderizarCorpo(w, corpo);
        }
      });
      resumoDeStatus();
    } finally {
      M.buscando = false;
      if (M.pendente) { M.pendente = false; atualizar(true); }
    }
  }

  function resumoDeStatus() {
    // só conta falhas de dados ainda usados
    const usados = new Set();
    M.widgets.forEach((w) => fontesDe(w).forEach((f) => usados.add(chaveDados(f.planilha, f.aba))));
    const atuais = [];
    M.dados.forEach((d, k) => { if (usados.has(k) && !d.ok) atuais.push(d.erro); });
    if (atuais.length > 0) {
      mostrarErro('Alguns dados não carregaram: ' + atuais[0] + (atuais.length > 1 ? ' (+' + (atuais.length - 1) + ')' : ''));
      setDot('erro', 'Falha em parte das planilhas.');
    } else {
      esconderErro();
      setDot('ok', 'Conectado — última atualização agora.');
    }
    atualizarRodapeHorario();
  }

  // ------------------------------------------------------------------
  // Renderização do corpo de cada widget
  // ------------------------------------------------------------------
  function mensagem(corpo, texto, classe) {
    corpo.textContent = '';
    const p = document.createElement('div');
    p.className = 'widget__msg' + (classe ? ' ' + classe : '');
    p.textContent = texto;
    corpo.appendChild(p);
  }

  // Dados recortados (ou mensagem de erro) de uma fonte do widget.
  function recorte(entrada, intervaloTxt) {
    if (!entrada) return { carregando: true };
    if (!entrada.matriz) return { erro: entrada.erro || 'Sem dados.' };
    const intervalo = Planilha.parseIntervalo(intervaloTxt);
    if (!intervalo.ok) return { erro: intervalo.erro };
    const m = Planilha.fatiar(entrada.matriz, intervalo);
    if (m.length === 0 || m.every((l) => l.every((c) => String(c).trim() === ''))) {
      return { erro: 'O intervalo ' + (intervalo.tudo ? '' : Planilha.descreverIntervalo(intervalo) + ' ') + 'está vazio nesta aba.' };
    }
    return { matriz: m, velho: !entrada.ok, aviso: entrada.ok ? '' : entrada.erro };
  }

  function renderizarCorpos() {
    M.widgets.forEach((w) => {
      const corpo = M.corpos.get(w.id);
      if (corpo) renderizarCorpo(w, corpo);
    });
  }

  function renderizarCorpo(w, corpo) {
    corpo._redesenhar = null;
    const sec = corpo.parentElement;
    const resumo = sec && sec.querySelector('.widget__resumo');
    if (resumo) resumo.textContent = '';
    const render = { sinais: corpoSinais, tabela: corpoTabela, valor: corpoValor, grafico: corpoGrafico, cartoes: corpoCartoes, meta: corpoMeta }[w.tipo];
    const topo = corpo.scrollTop, esq = corpo.scrollLeft;   // refazer o corpo zeraria a rolagem
    try {
      render(w, corpo, resumo);
    } catch (e) {
      mensagem(corpo, 'Não consegui desenhar este widget: ' + e.message, 'widget__msg--erro');
    }
    if (topo) corpo.scrollTop = topo;
    if (esq) corpo.scrollLeft = esq;
    corpo._tam = corpo.clientWidth + 'x' + corpo.clientHeight;
  }

  function dadosDe(planilha, aba) { return M.dados.get(chaveDados(planilha, aba)); }

  function avisoVelho(corpo, r) {
    corpo.classList.toggle('widget__corpo--velho', !!r.velho);
    corpo.title = r.velho ? 'Mostrando o último dado bom — ' + r.aviso : '';
  }

  const LARG_MIN_COL = 32;

  // Largura (px) padrão de cada coluna no modo manual: pelo maior texto dela.
  function largurasAutomaticas(linhas, n) {
    return Array.from({ length: n }, (_, c) => {
      const maior = linhas.reduce((m, l) => Math.max(m, String(l[c] === undefined ? '' : l[c]).length), 0);
      return Math.min(240, Math.max(64, maior * 8 + 22));
    });
  }

  // Tabela que acompanha o tamanho do widget:
  //  - "Ajustar" (padrão): ocupa exatamente a largura do widget; as colunas
  //    dividem o espaço e o texto encolhe/ganha "…" em vez de abrir rolagem.
  //  - "Manual": cada coluna tem largura fixa em px (a soma pode passar do
  //    widget e aí tem rolagem, de propósito).
  // Nos dois modos dá pra arrastar a divisa entre os títulos; duplo clique
  // na divisa restaura a largura dela.
  function corpoTabela(w, corpo) {
    const r = recorte(dadosDe(w.planilha, w.aba), w.intervalo);
    if (r.carregando) return mensagem(corpo, 'Carregando…');
    if (r.erro) return mensagem(corpo, r.erro, 'widget__msg--erro');
    avisoVelho(corpo, r);
    corpo.textContent = '';
    const manual = w.larguraColunas === 'manual';
    const n = r.matriz[0].length;
    const comCab = w.cabecalho !== false && r.matriz.length > 1;
    const linhas = r.matriz.slice(comCab ? 1 : 0, (comCab ? 1 : 0) + 500);

    const tabela = document.createElement('table');
    tabela.className = 'tabela ' + (manual ? 'tabela--manual' : 'tabela--ajustada');
    tabela.style.setProperty('--n', String(n));

    // larguras iniciais
    let pesos;   // ajustar: pesos relativos; manual: px
    if (manual) {
      const auto = largurasAutomaticas(r.matriz, n);
      pesos = auto.map((a, c) => (w.largurasPx && w.largurasPx[c] > 0 ? w.largurasPx[c] : a));
    } else {
      const auto = largurasAutomaticas(r.matriz, n);   // colunas com mais texto ganham mais espaço
      pesos = auto.map((a, c) => (w.pesos && w.pesos.length === n && w.pesos[c] > 0 ? w.pesos[c] : a));
    }
    const grupo = document.createElement('colgroup');
    const cols = pesos.map(() => { const c = document.createElement('col'); grupo.appendChild(c); return c; });
    tabela.appendChild(grupo);
    function aplicarLarguras() {
      if (manual) {
        cols.forEach((c, i) => { c.style.width = pesos[i] + 'px'; });
        tabela.style.width = pesos.reduce((a, b) => a + b, 0) + 'px';
      } else {
        const soma = pesos.reduce((a, b) => a + b, 0);
        cols.forEach((c, i) => { c.style.width = (pesos[i] / soma) * 100 + '%'; });
        tabela.style.width = '100%';
      }
    }
    aplicarLarguras();

    // coluna é "numérica" se a maioria das células preenchidas é número
    const numerica = Array.from({ length: n }, (_, c) => {
      const cheias = linhas.map((l) => String(l[c]).trim()).filter((t) => t !== '');
      return cheias.length > 0 && cheias.filter(ehNumerico).length * 2 > cheias.length;
    });

    function divisa(celula, c) {
      if (c >= n - (manual ? 0 : 1)) return;   // no modo ajustar a última coluna não tem divisa
      const d = document.createElement('span');
      d.className = 'tabela__divisa';
      d.title = 'Arraste para mudar a largura · duplo clique restaura';
      d.addEventListener('pointerdown', (ev) => arrastarDivisa(ev, c));
      d.addEventListener('dblclick', () => restaurar(c));
      celula.appendChild(d);
    }

    function guardarLarguras() {
      if (!M.widgets.includes(w)) return;   // prévia do diálogo: não grava
      if (manual) w.largurasPx = pesos.slice(); else w.pesos = pesos.slice();
      salvar();
    }

    function restaurar(c) {
      if (manual) pesos[c] = largurasAutomaticas(r.matriz, n)[c];
      else pesos = largurasAutomaticas(r.matriz, n);
      aplicarLarguras();
      guardarLarguras();
    }

    function arrastarDivisa(ev, c) {
      ev.preventDefault();
      ev.stopPropagation();
      const px = cols.map((col) => col.getBoundingClientRect().width);
      const x0 = ev.clientX;
      const base = manual ? pesos.slice() : px.slice();
      tabela.classList.add('tabela--arrastando');
      function mover(e) {
        const dx = e.clientX - x0;
        if (manual) {
          pesos = base.slice();
          pesos[c] = Math.max(LARG_MIN_COL, base[c] + dx);
        } else {
          // passa espaço entre a coluna e a vizinha; o total não muda
          const d = Math.min(Math.max(dx, LARG_MIN_COL - base[c]), base[c + 1] - LARG_MIN_COL);
          pesos = base.slice();
          pesos[c] = base[c] + d;
          pesos[c + 1] = base[c + 1] - d;
        }
        aplicarLarguras();
      }
      function soltar() {
        window.removeEventListener('pointermove', mover);
        window.removeEventListener('pointerup', soltar);
        window.removeEventListener('pointercancel', soltar);
        tabela.classList.remove('tabela--arrastando');
        guardarLarguras();
      }
      window.addEventListener('pointermove', mover);
      window.addEventListener('pointerup', soltar);
      window.addEventListener('pointercancel', soltar);
    }

    if (comCab) {
      const tr = document.createElement('tr');
      r.matriz[0].forEach((c, i) => {
        const th = document.createElement('th');
        const t = String(c).trim();
        th.textContent = t;
        th.title = t;
        if (numerica[i]) th.className = 'num';
        divisa(th, i);
        tr.appendChild(th);
      });
      const thead = document.createElement('thead');
      thead.appendChild(tr);
      tabela.appendChild(thead);
    }
    const tbody = document.createElement('tbody');
    linhas.forEach((linha, li) => {
      const tr = document.createElement('tr');
      linha.forEach((c, i) => {
        const td = document.createElement('td');
        const t = String(c).trim();
        if (ehNumerico(t)) td.className = 'num';
        const texto = fmtCelula(t, w.casas, true);
        td.textContent = texto;
        td.title = texto;
        if (!comCab && li === 0) divisa(td, i);   // sem cabeçalho: as alças ficam na 1ª linha
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    tabela.appendChild(tbody);
    corpo.appendChild(tabela);
  }

  // Painel de cartões: cada coluna do intervalo vira um cartão. Linhas do
  // intervalo: 1ª = título, 2ª = valor grande, 3ª = frase (conforme a estrutura).
  // Os cartões PREENCHEM o widget: o número de colunas/linhas da grade e o
  // tamanho das letras são recalculados sempre que o widget muda de tamanho.
  function corpoCartoes(w, corpo) {
    const r = recorte(dadosDe(w.planilha, w.aba), w.intervalo);
    if (r.carregando) return mensagem(corpo, 'Carregando…');
    if (r.erro) return mensagem(corpo, r.erro, 'widget__msg--erro');
    avisoVelho(corpo, r);
    const est = w.estrutura || 'tvf';
    const m = r.matriz;
    const precisa = est === 'tvf' ? 3 : est === 'tv' ? 2 : 1;
    if (m.length < precisa) {
      return mensagem(corpo, 'Este formato precisa de ' + precisa + (precisa === 1 ? ' linha' : ' linhas') + ' no intervalo (ex.: A1:D' + precisa + ').', 'widget__msg--erro');
    }
    let i = 0;
    const titulos = est !== 'v' ? m[i++] : null;
    const valores = m[i++];
    const frases = est === 'tvf' ? m[i++] : null;
    corpo.textContent = '';
    const grade = document.createElement('div');
    grade.className = 'cartoes';
    const cartoes = [];
    for (let c = 0; c < valores.length; c++) {
      const t = titulos ? String(titulos[c]).trim() : '';
      const v = String(valores[c]).trim();
      const f = frases ? String(frases[c]).trim() : '';
      if (!t && !v && !f) continue;
      const cartao = document.createElement('div');
      cartao.className = 'cartao';
      const partes = { cartao, texto: fmtCelula(v, w.casas), frase: f, temTitulo: !!t };
      if (t) { const e = document.createElement('div'); e.className = 'cartao__titulo'; e.textContent = t; e.title = t; cartao.appendChild(e); partes.tituloEl = e; }
      const num = document.createElement('div');
      num.className = 'cartao__valor';
      num.textContent = partes.texto;
      num.title = partes.texto;
      let cor = w.cor || 'neutro';
      if (cor === 'auto') cor = !ehNumerico(v) ? 'neutro' : numeroDe(v) > 0 ? 'verde' : numeroDe(v) < 0 ? 'vermelho' : 'neutro';
      num.classList.add('valor--' + cor);
      cartao.appendChild(num);
      partes.valorEl = num;
      if (f) { const e = document.createElement('div'); e.className = 'cartao__frase'; e.textContent = f; cartao.appendChild(e); partes.fraseEl = e; }
      cartoes.push(partes);
      grade.appendChild(cartao);
    }
    corpo.appendChild(grade);

    // Estimativa de quantas linhas um texto ocupa numa largura (letra ~0,55em).
    const linhasDe = (texto, larg, fs) => {
      const porLinha = Math.max(4, Math.floor(larg / (fs * 0.55)));
      return String(texto).split('\n').reduce((t, par) => t + Math.max(1, Math.ceil(par.length / porLinha)), 0);
    };
    const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

    function ajustar() {
      const W = corpo.clientWidth, H = corpo.clientHeight;
      const k = cartoes.length;
      if (!W || !H || k === 0) return;
      const pad = 8, vao = 8;
      let melhor = null;
      for (let cols = 1; cols <= k; cols++) {
        const rows = Math.ceil(k / cols);
        const cw = (W - 2 * pad - vao * (cols - 1)) / cols;
        const ch = (H - 2 * pad - vao * (rows - 1)) / rows;
        if (cw < 60 || ch < 50) continue;
        const frac = est === 'tvf' ? 0.3 : est === 'tv' ? 0.42 : 0.55;
        const fv = Math.min(...cartoes.map((c) => Math.min((cw - 18) / (Math.max(3, c.texto.length) * 0.62), ch * frac)));
        // empate: prefere cartões mais "quadrados" (menos achatados)
        const pontos = fv - Math.abs(Math.log(cw / ch)) * 1.5;
        if (!melhor || pontos > melhor.pontos) melhor = { cols, rows, cw, ch, pontos };
      }
      if (!melhor) {
        const cols = clamp(Math.floor(W / 130), 1, k), rows = Math.ceil(k / cols);
        melhor = { cols, rows, cw: (W - 2 * pad) / cols, ch: Math.max(50, (H - 2 * pad) / rows) };
      }
      const { cols, rows, cw, ch } = melhor;
      grade.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
      grade.style.gridTemplateRows = 'repeat(' + rows + ', minmax(0, 1fr))';
      const frac = est === 'tvf' ? 0.3 : est === 'tv' ? 0.42 : 0.55;
      cartoes.forEach((c) => {
        const fv = clamp(Math.min((cw - 18) / (Math.max(3, c.texto.length) * 0.62), ch * frac), 12, 64);
        c.valorEl.style.fontSize = fv + 'px';
        const ft = clamp(ch * 0.085, 9, 13);
        if (c.tituloEl) c.tituloEl.style.fontSize = ft + 'px';
        if (c.fraseEl) {
          // maior letra (14 -> 9px) em que a frase ainda cabe no que sobra do cartão
          const livre = ch - 20 - fv * 1.15 - (c.temTitulo ? ft * 1.6 + 6 : 0) - 6;
          let fs = 14;
          while (fs > 9 && linhasDe(c.frase, cw - 18, fs) * fs * 1.35 > livre) fs -= 0.5;   // até 9px; depois corta com …
          c.fraseEl.style.fontSize = fs + 'px';
          // sem espaço nem pra letra mínima: esconde a frase (fica no balão do cartão)
          // se ainda não cabe inteira, mostra quantas linhas couberem, terminando em "…"
          const maxLinhas = Math.floor((livre + 2) / (fs * 1.35));
          const precisa = linhasDe(c.frase, cw - 18, fs);
          if (maxLinhas < 1) {
            c.fraseEl.style.display = 'none';
          } else {
            c.fraseEl.style.display = precisa > maxLinhas ? '-webkit-box' : '';
            c.fraseEl.style.webkitLineClamp = precisa > maxLinhas ? String(maxLinhas) : '';
            c.fraseEl.style.webkitBoxOrient = 'vertical';
            c.fraseEl.style.overflow = precisa > maxLinhas ? 'hidden' : '';
          }
          c.cartao.title = precisa > maxLinhas ? c.frase : '';
        }
      });
    }
    corpo._redesenhar = ajustar;
    ajustar();
  }

  function corpoValor(w, corpo) {
    const r = recorte(dadosDe(w.planilha, w.aba), w.intervalo || 'A1');
    if (r.carregando) return mensagem(corpo, 'Carregando…');
    if (r.erro) return mensagem(corpo, r.erro, 'widget__msg--erro');
    avisoVelho(corpo, r);
    const bruto = String(r.matriz[0][0]).trim();
    corpo.textContent = '';
    const num = document.createElement('div');
    num.className = 'valor__numero';
    const numerico = ehNumerico(bruto);
    const texto = (w.prefixo || '') + fmtCelula(bruto, w.casas) + (w.sufixo || '');
    num.textContent = texto;
    num.title = texto;
    // texto longo (ex.: "EVITAR — aguardar") quebra em linhas com letra menor,
    // em vez de ficar cortado
    if (!numerico || texto.length > 12) num.classList.add('valor__numero--texto');
    let cor = w.cor || 'auto';
    if (cor === 'auto') cor = !numerico ? 'neutro' : numeroDe(bruto) > 0 ? 'verde' : numeroDe(bruto) < 0 ? 'vermelho' : 'neutro';
    num.classList.add('valor--' + cor);
    corpo.appendChild(num);
  }

  // ---- widget Meta (barra de progresso) -----------------------------------
  // Devolve { n, casas, nome } (a meta) ou { erro } / { carregando }.
  function metaDaMeta(w) {
    if (w.metaModo === 'manual') {
      const t = String(w.metaManual || '').trim();
      if (!ehNumerico(t)) return { erro: 'Digite o valor da meta (ex.: 1500).' };
      return { n: numeroDe(t), casas: casasDoBruto(t), nome: '' };
    }
    const entrada = dadosDe(w.planilha, w.aba);
    if (w.metaModo === 'celula') {
      const r = recorte(entrada, w.metaCelula || 'A1');
      if (r.carregando || r.erro) return r;
      const t = String(r.matriz[0][0]).trim();
      if (!ehNumerico(t)) return { erro: 'A célula da meta não tem um número (veio "' + t + '").' };
      return { n: numeroDe(t), casas: casasDoBruto(t), nome: '', velho: r.velho, aviso: r.aviso };
    }
    // modo "item da lista"
    const r = recorte(entrada, w.intervalo);
    if (r.carregando || r.erro) return r;
    const m = r.matriz;
    if (!normTxt(w.metaItem)) return { erro: 'Escolha o NFT/item da lista.' };
    const comCab = w.cabecalho !== false && m.length > 1;
    const cab = comCab ? m[0] : null;
    const linhas = comCab ? m.slice(1) : m;
    const intervalo = Planilha.parseIntervalo(w.intervalo);
    const desloc = (intervalo.ok && intervalo.c1) || 0;
    const iNome = resolverColuna(w.colItem || 'A', cab, desloc, m[0].length);
    if (iNome < 0) return { erro: 'Não achei a coluna dos nomes ("' + (w.colItem || 'A') + '") dentro do intervalo.' };
    const iVal = resolverColuna(w.colValor, cab, desloc, m[0].length);
    if (iVal < 0) return { erro: 'Informe a coluna do preço/valor (letra ou nome do cabeçalho) dentro do intervalo.' };
    const alvo = normTxt(w.metaItem);
    const linha = linhas.find((l) => normTxt(l[iNome]) === alvo);
    if (!linha) return { erro: 'Item "' + w.metaItem + '" não encontrado na coluna dos nomes.' };
    const t = String(linha[iVal]).trim();
    if (!ehNumerico(t)) return { erro: 'O valor de "' + w.metaItem + '" não é um número (veio "' + t + '").' };
    return { n: numeroDe(t), casas: casasDoBruto(t), nome: String(linha[iNome]).trim(), velho: r.velho, aviso: r.aviso };
  }

  function metaDoSaldo(w) {
    if (w.saldoModo !== 'celula') {
      const t = String(w.saldoManual || '').trim();
      if (t === '') return { n: 0, casas: 0 };   // ainda não informou: zero
      if (!ehNumerico(t)) return { erro: 'O saldo digitado não é um número.' };
      return { n: numeroDe(t), casas: casasDoBruto(t) };
    }
    const r = recorte(dadosDe(w.saldoPlanilha || w.planilha, w.saldoAba), w.saldoCelula || 'A1');
    if (r.carregando || r.erro) return r;
    const t = String(r.matriz[0][0]).trim();
    if (!ehNumerico(t)) return { erro: 'A célula do saldo não tem um número (veio "' + t + '").' };
    return { n: numeroDe(t), casas: casasDoBruto(t), velho: r.velho, aviso: r.aviso };
  }

  function corpoMeta(w, corpo, resumo) {
    const meta = metaDaMeta(w);
    if (meta.carregando) return mensagem(corpo, 'Carregando…');
    if (meta.erro) return mensagem(corpo, meta.erro, 'widget__msg--erro');
    const saldo = metaDoSaldo(w);
    if (saldo.carregando) return mensagem(corpo, 'Carregando…');
    if (saldo.erro) return mensagem(corpo, saldo.erro, 'widget__msg--erro');
    const p = Meta.progresso(saldo.n, meta.n);
    if (!p.ok) return mensagem(corpo, p.erro, 'widget__msg--erro');
    avisoVelho(corpo, { velho: meta.velho || saldo.velho, aviso: meta.aviso || saldo.aviso });

    const casas = Meta.casasParaMostrar(w.casas, saldo.casas, meta.casas);
    const un = w.unidade ? ' ' + w.unidade : '';
    let cor = w.cor || 'auto';
    if (cor === 'auto') cor = p.alcancou ? 'verde' : 'ouro';

    corpo.textContent = '';
    const caixa = document.createElement('div');
    caixa.className = 'meta meta--' + cor;
    const topo = document.createElement('div');
    topo.className = 'meta__topo';
    const icone = w.metaModo === 'item' && typeof caminhoIconeItem === 'function' ? caminhoIconeItem(meta.nome || w.metaItem) : null;
    if (icone) {
      const img = document.createElement('img');
      img.className = 'meta__icone';
      img.src = icone;
      img.alt = '';
      topo.appendChild(img);
    }
    const nome = document.createElement('span');
    nome.className = 'meta__nome';
    nome.textContent = w.metaModo === 'item' ? (meta.nome || w.metaItem) : 'Meta';
    const pct = document.createElement('span');
    pct.className = 'meta__pct';
    pct.textContent = fmtNumero(p.pct, p.pct >= 100 || p.pct === 0 ? 0 : 1) + '%';
    topo.append(nome, pct);

    const barra = document.createElement('div');
    barra.className = 'meta__barra';
    barra.setAttribute('role', 'progressbar');
    barra.setAttribute('aria-valuemin', '0');
    barra.setAttribute('aria-valuemax', '100');
    barra.setAttribute('aria-valuenow', String(Math.round(p.barra)));
    const cheio = document.createElement('div');
    cheio.className = 'meta__preenchido';
    cheio.style.width = p.barra + '%';
    barra.appendChild(cheio);

    const linhaValores = document.createElement('div');
    linhaValores.className = 'meta__valores';
    const vs = document.createElement('span');
    vs.textContent = fmtNumero(p.saldo, casas) + ' / ' + fmtNumero(p.meta, casas) + un;
    linhaValores.appendChild(vs);
    if (w.saldoModo !== 'celula') {
      const ed = document.createElement('button');
      ed.type = 'button';
      ed.className = 'meta__editar';
      ed.textContent = '✎';
      ed.title = 'Alterar quanto eu tenho';
      ed.addEventListener('click', () => editarSaldoNoLugar(w, corpo));
      linhaValores.appendChild(ed);
    }
    const falta = document.createElement('div');
    falta.className = 'meta__falta';
    falta.textContent = p.alcancou
      ? '✔ Meta alcançada' + (p.sobra > 0 ? ' (+' + fmtNumero(p.sobra, casas) + un + ')' : '')
      : 'Faltam ' + fmtNumero(p.faltam, casas) + un;
    caixa.append(topo, barra, linhaValores, falta);
    corpo.appendChild(caixa);
  }

  // ✎ no widget: troca o saldo digitado sem abrir a configuração.
  function editarSaldoNoLugar(w, corpo) {
    const vivo = M.widgets.find((x) => x.id === w.id);
    if (!vivo) return;
    const ent = document.createElement('input');
    ent.type = 'text';
    ent.className = 'meta__entrada';
    ent.value = String(vivo.saldoManual || '');
    ent.placeholder = 'quanto eu tenho';
    ent.inputMode = 'decimal';
    const area = corpo.querySelector('.meta__valores');
    if (!area) return;
    area.textContent = '';
    area.appendChild(ent);
    ent.focus();
    ent.select();
    let feito = false;
    const fechar = async (grava) => {
      if (feito) return;
      feito = true;
      if (grava) {
        const t = ent.value.trim();
        if (t === '' || ehNumerico(t)) { vivo.saldoManual = t; await salvar(); }
      }
      renderizarCorpo(vivo, corpo);
    };
    ent.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); fechar(true); }
      else if (ev.key === 'Escape') { ev.stopPropagation(); fechar(false); }
    });
    ent.addEventListener('blur', () => fechar(true));
  }

  const normTxt = (t) => String(t === undefined || t === null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  // "Item" (cabeçalho, sem acento/maiúscula) ou letra da coluna (A, AA…).
  // A letra vale para a PLANILHA; é convertida para a posição dentro do intervalo.
  function resolverColuna(spec, cab, desloc, largura) {
    const t = String(spec || '').trim();
    if (!t) return -1;
    if (cab) {
      const i = cab.findIndex((h) => normTxt(h) === normTxt(t));
      if (i >= 0) return i;
    }
    if (/^[A-Za-z]{1,3}$/.test(t)) {
      const i = Planilha.colParaIndice(t) - desloc;
      return i >= 0 && i < largura ? i : -1;
    }
    return -1;
  }

  // "AA:AAU" (faixa) ou uma coluna só -> { i1, i2 }
  function resolverFaixa(spec, cab, desloc, largura) {
    const t = String(spec || '').trim();
    if (!t) return null;
    const inteira = resolverColuna(t, cab, desloc, largura);
    if (inteira >= 0) return { i1: inteira, i2: inteira };
    const partes = t.split(':');
    if (partes.length !== 2) return null;
    const a = resolverColuna(partes[0], cab, desloc, largura), b = resolverColuna(partes[1], cab, desloc, largura);
    if (a < 0 || b < 0) return null;
    return { i1: Math.min(a, b), i2: Math.max(a, b) };
  }

  // Modo "um item": acha o item pelo nome numa coluna e monta a série.
  //  - 1 linha com o item (ex.: ResourceStats, valores em AA:AAU): cada coluna da faixa vira um ponto.
  //  - várias linhas com o item (ex.: RecLog): cada linha vira um ponto, valor = coluna de valores.
  function serieDoItem(w, m) {
    const comCab = w.cabecalho !== false && m.length > 1;
    const cab = comCab ? m[0] : null;
    const linhas = comCab ? m.slice(1) : m;
    const larg = m[0].length;
    const intervalo = Planilha.parseIntervalo(w.intervalo);
    const desloc = (intervalo.ok && intervalo.c1) || 0;

    if (!normTxt(w.item)) return { erro: 'Digite o nome do item (ex.: Wheat).' };
    const iNome = resolverColuna(w.colItem || 'A', cab, desloc, larg);
    if (iNome < 0) return { erro: 'Não achei a coluna dos nomes ("' + (w.colItem || 'A') + '") dentro do intervalo.' };
    const faixa = resolverFaixa(w.colValores, cab, desloc, larg);
    if (!faixa) return { erro: 'Informe a(s) coluna(s) de valores: uma coluna (C), uma faixa (AA:AAU) ou o nome do cabeçalho — dentro do intervalo.' };

    const alvo = normTxt(w.item);
    const achadas = linhas.filter((l) => normTxt(l[iNome]) === alvo);
    if (!achadas.length) return { erro: 'Item "' + w.item + '" não encontrado na coluna dos nomes.' };

    let rotulos, valores;
    if (achadas.length === 1) {
      const l = achadas[0];
      const idx = [];
      for (let c = faixa.i1; c <= faixa.i2; c++) idx.push(c);
      valores = idx.map((c) => (ehNumerico(l[c]) ? numeroDe(l[c]) : null));
      rotulos = idx.map((c, k) => (cab && String(cab[c]).trim() !== '' ? String(cab[c]).trim() : String(k + 1)));
      while (valores.length > 1 && valores[valores.length - 1] === null) { valores.pop(); rotulos.pop(); }   // folga em branco no fim
    } else {
      const iRot = resolverColuna(w.colRotulo, cab, desloc, larg);
      valores = achadas.map((l) => (ehNumerico(l[faixa.i1]) ? numeroDe(l[faixa.i1]) : null));
      rotulos = achadas.map((l, k) => (iRot >= 0 && String(l[iRot]).trim() !== '' ? String(l[iRot]).trim() : String(k + 1)));
    }
    const n = Math.floor(Number(String(w.ultimos || '').replace(',', '.')));
    if (n > 0 && valores.length > n) { valores = valores.slice(-n); rotulos = rotulos.slice(-n); }
    return { rotulos, series: [{ nome: String(achadas[0][iNome]).trim(), valores }], pontos: achadas.length === 1 ? 'largo' : 'longo' };
  }

  // Linhas de referência (mín, máx, média/mediana) sobre os valores da 1ª série.
  function linhasDeReferencia(w, valores) {
    const num = (v) => (ehNumerico(String(v)) ? numeroDe(String(v)) : NaN);
    const out = [];
    const limite = (modo, bruto, nome, cor) => {
      if (modo !== 'fixo' && modo !== 'percentil') return;
      const n = num(bruto);
      if (!isFinite(n)) return;
      if (modo === 'fixo') out.push({ valor: n, rotulo: nome, cor });
      else {
        const v = Graficos.percentil(valores, n);
        if (v !== null) out.push({ valor: v, rotulo: nome + ' P' + Math.min(100, Math.max(0, n)).toLocaleString('pt-BR'), cor });
      }
    };
    limite(w.refMinModo, w.refMinValor, 'Mín', 'var(--buy)');
    limite(w.refMaxModo, w.refMaxValor, 'Máx', 'var(--sell)');
    if (w.refCentro === 'media') { const v = Graficos.media(valores); if (v !== null) out.push({ valor: v, rotulo: 'Média', cor: 'var(--text)' }); }
    if (w.refCentro === 'mediana') { const v = Graficos.mediana(valores); if (v !== null) out.push({ valor: v, rotulo: 'Mediana', cor: 'var(--text)' }); }
    return out;
  }

  // Suavização: média móvel centrada; a janela é uma fração do nº de pontos
  // (séries curtas não mudam). As linhas de mín/máx/média usam os valores REAIS.
  const FRACAO_SUAVE = { leve: 0.02, media: 0.05, forte: 0.10 };
  function suavizar(valores, fracao) {
    const n = valores.length;
    let k = Math.round(n * fracao);
    if (!(k >= 3)) return null;
    if (k % 2 === 0) k++;
    const r = (k - 1) / 2;
    return valores.map((v, i) => {
      if (v === null || v === undefined) return null;
      let soma = 0, c = 0;
      for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) {
        if (valores[j] !== null && valores[j] !== undefined) { soma += valores[j]; c++; }
      }
      return c ? soma / c : null;
    });
  }

  // Cor do ícone do item, clareada para contrastar com o fundo escuro.
  // Os ícones chegam como data URL, então o canvas não fica "contaminado".
  const CORES_ICONE = new Map();   // chave -> 'hsl(...)' | null (carregando ou sem cor)
  function corDoIcone(nome, pronto) {
    const k = normTxt(nome);
    if (CORES_ICONE.has(k)) return CORES_ICONE.get(k);
    CORES_ICONE.set(k, null);
    const src = typeof caminhoIconeItem === 'function' ? caminhoIconeItem(nome) : null;
    if (!src) return null;
    const img = new Image();
    img.onload = () => {
      try {
        const T = 24, cv = document.createElement('canvas');
        cv.width = cv.height = T;
        const cx = cv.getContext('2d', { willReadFrequently: true });
        cx.drawImage(img, 0, 0, T, T);
        const d = cx.getImageData(0, 0, T, T).data;
        let R = 0, G = 0, B = 0, W = 0;
        for (let i = 0; i < d.length; i += 4) {
          const a = d[i + 3] / 255;
          if (a < 0.5) continue;
          const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const sat = mx ? (mx - mn) / mx : 0;
          const peso = a * (sat * 0.9 + 0.03) * (mx / 255 + 0.2);   // cores vivas pesam mais que contorno/cinza
          R += d[i] * peso; G += d[i + 1] * peso; B += d[i + 2] * peso; W += peso;
        }
        if (W < 0.5) return;
        const r = R / W / 255, g = G / W / 255, b = B / W / 255;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        let h = 0, sa = 0, l = (mx + mn) / 2;
        if (mx !== mn) {
          const dd = mx - mn;
          sa = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
          h = mx === r ? (g - b) / dd + (g < b ? 6 : 0) : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
          h *= 60;
        }
        sa = Math.min(0.95, Math.max(0.5, sa));
        l = Math.min(0.74, Math.max(0.62, l + 0.2));
        CORES_ICONE.set(k, 'hsl(' + Math.round(h) + ',' + Math.round(sa * 100) + '%,' + Math.round(l * 100) + '%)');
        pronto();
      } catch (e) { /* fica na dourada */ }
    };
    img.src = src;
    return null;
  }

  const CORES_SERIE = { dourado: 'var(--gold)', azul: '#6fb3e8', verde: 'var(--buy)', lilas: '#b48ee0' };

  // Gráfico de um item: ícone do item ao lado do título e (opcional) widget
  // com título/borda na cor do ícone. O ícone é achado pelo nome do item.
  function decorarGrafico(w, corpo) {
    const sec = corpo.parentElement;
    if (!sec || !sec.classList.contains('widget')) return;
    const cabeca = sec.querySelector('.widget__cabeca');
    if (!cabeca) return;
    const item = w.fonte === 'item' && w.item ? w.item : '';
    const src = item && w.iconeTitulo !== false && typeof caminhoIconeItem === 'function' ? caminhoIconeItem(item) : null;
    let img = cabeca.querySelector('.widget__icone');
    if (!src) { if (img) img.remove(); }
    else {
      if (!img) {
        img = new Image();
        img.className = 'widget__icone';
        img.alt = '';
        img.setAttribute('aria-hidden', 'true');
        cabeca.insertBefore(img, cabeca.firstChild);
      }
      if (img.getAttribute('src') !== src) img.src = src;
    }
    const cor = w.corWidget === 'icone' && item ? corDoIcone(item, () => { if (corpo.isConnected) renderizarCorpo(w, corpo); }) : null;
    sec.classList.toggle('widget--destacado', !!cor);
    if (cor) sec.style.setProperty('--destaque', cor); else sec.style.removeProperty('--destaque');
  }

  function corpoGrafico(w, corpo) {
    decorarGrafico(w, corpo);
    const r = recorte(dadosDe(w.planilha, w.aba), w.intervalo);
    if (r.carregando) return mensagem(corpo, 'Carregando…');
    if (r.erro) return mensagem(corpo, r.erro, 'widget__msg--erro');
    avisoVelho(corpo, r);
    const m = r.matriz;
    let rotulos, series;
    if (w.fonte === 'item') {
      const it = serieDoItem(w, m);
      if (it.erro) return mensagem(corpo, it.erro, 'widget__msg--erro');
      rotulos = it.rotulos; series = it.series;
    } else {
      const comCab = w.cabecalho !== false && m.length > 1;
      const linhas = comCab ? m.slice(1) : m;
      const cab = comCab ? m[0] : [];
      const col0 = w.rotulosNaPrimeiraColuna !== false && m[0].length > 1;
      const ini = col0 ? 1 : 0;
      rotulos = linhas.map((l, i) => (col0 ? String(l[0]).trim() : String(i + 1)));
      series = [];
      for (let c = ini; c < m[0].length; c++) {
        series.push({
          nome: String(cab[c] || '').trim(),
          valores: linhas.map((l) => (ehNumerico(l[c]) ? numeroDe(l[c]) : null)),
        });
      }
    }
    const linhasRef = series.length ? linhasDeReferencia(w, series[0].valores) : [];   // sobre os valores reais

    const fracao = FRACAO_SUAVE[w.suavizacao === undefined ? 'leve' : w.suavizacao] || 0;
    if (fracao && w.tipoGrafico !== 'barras') {
      series = series.map((sr) => {
        const suave = suavizar(sr.valores, fracao);
        return suave ? { ...sr, valores: suave, fundo: sr.valores } : sr;
      });
    }

    let cor = CORES_SERIE[w.corSerie] || null;   // vazio/dourado = a dourada clássica
    if (w.corSerie === 'icone') {
      const nomeIcone = w.fonte === 'item' ? w.item : (series[0] && series[0].nome);
      cor = nomeIcone ? corDoIcone(nomeIcone, () => { if (corpo.isConnected) renderizarCorpo(w, corpo); }) : null;
    }
    const desenhar = () => Graficos.desenhar(corpo, { rotulos, series }, { tipo: w.tipoGrafico, casas: 'auto', linhas: linhasRef, cor: cor });
    corpo._redesenhar = desenhar;
    desenhar();
  }

  function corpoSinais(w, corpo, resumo) {
    const fontes = [{ p: w.planilha, a: w.aba, i: w.intervalo }];
    if (w.planilha2) fontes.push({ p: w.planilha2, a: w.aba2, i: w.intervalo2 });
    const rs = fontes.map((f) => recorte(dadosDe(f.p, f.a), f.i));
    if (rs.every((r) => r.carregando)) return mensagem(corpo, 'Carregando…');
    const boas = rs.filter((r) => r.matriz);
    if (boas.length === 0) return mensagem(corpo, (rs.find((r) => r.erro) || {}).erro || 'Sem dados.', 'widget__msg--erro');
    const registros = boas.map((r) => Dados.matrizParaObjetos(r.matriz).map((b) => normalizarRegistro(b, configuracoes.colunasExtras)));
    if (registros.every((l) => l.length === 0)) {
      return mensagem(corpo, 'Não encontrei linhas com dados. Confira se o intervalo começa na linha do cabeçalho (Item, Ação, ROI…).', 'widget__msg--erro');
    }
    const mesclados = registros.length > 1 ? mesclarFontes(registros[0], registros[1]) : registros[0];
    const classificados = classificarRegistros(mesclados);
    // Só vale como "leitura" com TODAS as fontes no ar (senão a classificação vem
    // incompleta e a volta de uma fonte pareceria sinal novo). A prévia do
    // diálogo de configuração nunca notifica.
    if (!w._previa && boas.length === fontes.length) notificar(w, classificados);

    const velho = boas.some((r) => r.velho);
    corpo.classList.toggle('widget__corpo--velho', velho);
    const nCompra = classificados.filter((x) => x.cls.tipo === 'buy').length;
    const nVenda = classificados.filter((x) => x.cls.tipo === 'sell').length;
    if (resumo) resumo.textContent = nCompra + ' comprar · ' + nVenda + ' vender';

    const visiveis = filtrarEOrdenarSinais(classificados, !!w.mostrarTudo);
    corpo.textContent = '';
    if (visiveis.length === 0) return mensagem(corpo, 'Nenhum sinal de compra ou venda agora.');
    const lista = document.createElement('div');
    lista.className = 'widget__lista';
    const g = w.graf && w.graf.ativo && w.graf.planilha ? w.graf : null;
    visiveis.forEach((x) => lista.appendChild(g ? linhaExpansivel(w, x, velho) : montarLinha(x, velho)));
    corpo.appendChild(lista);
  }

  // ------------------------------------------------------------------
  // Sinal clicável: abre/fecha o gráfico do item logo abaixo da linha
  // ------------------------------------------------------------------
  function pseudoGrafico(w, nome) {
    return { ...w.graf, id: w.id + '#grafico', tipo: 'grafico', fonte: 'item', item: nome, titulo: '', corWidget: 'padrao', iconeTitulo: false, planilha: w.graf.planilha, aba: w.graf.aba, intervalo: w.graf.intervalo };
  }

  function desenharGraficoDaLinha(w, nome, caixa) {
    caixa._redesenhar = null;
    caixa._refazer = () => desenharGraficoDaLinha(w, nome, caixa);
    try {
      corpoGrafico(pseudoGrafico(w, nome), caixa);
    } catch (e) {
      mensagem(caixa, 'Não consegui desenhar o gráfico: ' + e.message, 'widget__msg--erro');
    }
  }

  function linhaExpansivel(w, x, velho) {
    const nome = x.registro.item || '';
    const chave = normTxt(nome);
    const linha = montarLinha(x, velho);
    const raiz = document.createElement('div');
    raiz.className = 'linha-wrap';
    const caixa = document.createElement('div');
    caixa.className = 'linha__grafico';
    caixa.style.height = Math.max(100, Math.min(600, Number(w.graf.altura) || 180)) + 'px';
    caixa.hidden = true;

    const seta = document.createElement('span');
    seta.className = 'linha__seta';
    seta.setAttribute('aria-hidden', 'true');
    seta.textContent = '▾';
    const grupo = linha.querySelector('.linha__pill-grupo');
    if (grupo) grupo.appendChild(seta);

    linha.classList.add('linha--clicavel');
    linha.tabIndex = 0;
    linha.setAttribute('role', 'button');
    linha.title = (linha.title ? linha.title + ' · ' : '') + 'Clique para ver o gráfico';

    const abrir = (flag) => {
      raiz.classList.toggle('linha-wrap--aberta', flag);
      linha.setAttribute('aria-expanded', flag ? 'true' : 'false');
      caixa.hidden = !flag;
      let set = M.abertos.get(w.id);
      if (!set) { set = new Set(); M.abertos.set(w.id, set); }
      if (flag) { set.add(chave); desenharGraficoDaLinha(w, nome, caixa); } else { set.delete(chave); caixa._redesenhar = null; }
    };
    const alternar = () => abrir(caixa.hidden);
    linha.addEventListener('click', alternar);
    linha.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); alternar(); }
    });
    raiz.append(linha, caixa);
    // a lista é refeita a cada atualização: reabre o que estava aberto
    const set = M.abertos.get(w.id);
    if (set && set.has(chave)) {
      linha.setAttribute('aria-expanded', 'true');
      raiz.classList.add('linha-wrap--aberta');
      caixa.hidden = false;
      requestAnimationFrame(() => { if (caixa.isConnected && !caixa.hidden) desenharGraficoDaLinha(w, nome, caixa); });
    } else {
      linha.setAttribute('aria-expanded', 'false');
    }
    return raiz;
  }

  // Notifica só as TRANSIÇÕES para COMPRAR/VENDER (como no modo clássico).
  function notificar(w, classificados) {
    const antes = M.notif.get(w.id);
    if (antes && configuracoes.notifyEnabled && w.notificar !== false) {
      anunciarSinais(novosSinais(classificados, antes));
    }
    M.notif.set(w.id, estadoDosItens(classificados));
  }

  // ------------------------------------------------------------------
  // Janelinhas (modal) e formulários
  // ------------------------------------------------------------------
  let modalAberto = null;
  let focoAntesDoModal = null;

  function modal(titulo, montarCorpo, botoes) {
    fecharModal();
    const fundo = document.createElement('div');
    fundo.className = 'modal';
    const caixa = document.createElement('div');
    caixa.className = 'modal__caixa';
    caixa.setAttribute('role', 'dialog');
    caixa.setAttribute('aria-label', titulo);
    const h = document.createElement('h2');
    h.className = 'modal__titulo';
    h.textContent = titulo;
    const corpo = document.createElement('div');
    corpo.className = 'modal__corpo';
    const rodape = document.createElement('div');
    rodape.className = 'painel-config__botoes';
    botoes.forEach((b) => {
      const bt = document.createElement('button');
      bt.type = 'button';
      bt.className = 'botao ' + (b.principal ? 'botao--principal' : 'botao--fantasma');
      bt.textContent = b.texto;
      bt.addEventListener('click', () => b.aoClicar());
      rodape.appendChild(bt);
    });
    caixa.append(h, corpo, rodape);
    fundo.appendChild(caixa);
    // clicar fora fecha, MAS só se nada foi editado (um clique perdido não apaga o formulário)
    let editado = false;
    corpo.addEventListener('input', () => { editado = true; });
    corpo.addEventListener('change', () => { editado = true; });
    fundo.addEventListener('pointerdown', (ev) => { if (ev.target === fundo && !editado) fecharModal(); });
    focoAntesDoModal = document.activeElement;
    document.body.appendChild(fundo);
    modalAberto = fundo;
    montarCorpo(corpo);
    const primeiro = corpo.querySelector('input[type="text"]') || corpo.querySelector('select, button');
    if (primeiro) primeiro.focus();
    return corpo;
  }

  function fecharModal() {
    if (!modalAberto) return;
    modalAberto.remove();
    modalAberto = null;
    if (focoAntesDoModal && focoAntesDoModal.isConnected && focoAntesDoModal.focus) focoAntesDoModal.focus();
    focoAntesDoModal = null;
  }

  function campo(rotulo, controle, ajuda) {
    const d = document.createElement('div');
    d.className = 'painel-config__campo';
    const l = document.createElement('label');
    l.textContent = rotulo;
    d.append(l, controle);
    if (ajuda) {
      const p = document.createElement('p');
      p.className = 'painel-config__ajuda';
      p.textContent = ajuda;
      d.appendChild(p);
    }
    return d;
  }

  function entradaTexto(valor, placeholder) {
    const i = document.createElement('input');
    i.type = 'text';
    i.value = valor || '';
    i.placeholder = placeholder || '';
    i.spellcheck = false;
    i.autocomplete = 'off';
    return i;
  }

  function seletor(opcoes, valor) {
    const s = document.createElement('select');
    s.className = 'modal__select';
    opcoes.forEach(([v, t]) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      s.appendChild(o);
    });
    s.value = String(valor);
    return s;
  }

  function caixaMarcar(texto, marcado) {
    const l = document.createElement('label');
    l.className = 'painel-config__checkbox';
    const i = document.createElement('input');
    i.type = 'checkbox';
    i.checked = !!marcado;
    const s = document.createElement('span');
    s.textContent = texto;
    l.append(i, s);
    return { raiz: l, entrada: i };
  }

  const OPCOES_CASAS = [['auto', 'Automático (as da planilha)'], ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => [String(n), n + (n === 1 ? ' casa' : ' casas')])];
  const casasDe = (v) => (v === 'auto' ? 'auto' : Number(v));

  // --- planilhas ------------------------------------------------------
  function abrirPlanilhas() {
    const rascunho = clonar(M.planilhas);
    let listaEl;

    function desenhar() {
      listaEl.textContent = '';
      if (rascunho.length === 0) {
        const p = document.createElement('p');
        p.className = 'painel-config__ajuda';
        p.textContent = 'Nenhuma planilha. Clique em + adicionar.';
        listaEl.appendChild(p);
      }
      rascunho.forEach((p, idx) => {
        const linha = document.createElement('div');
        linha.className = 'planilha-linha';
        const nome = entradaTexto(p.nome, 'Nome (ex.: Preços)');
        nome.className = 'planilha-linha__nome';
        nome.addEventListener('input', () => { p.nome = nome.value; });
        const url = entradaTexto(p.url, 'Link da planilha do Google Sheets');
        url.className = 'planilha-linha__url';
        url.addEventListener('input', () => { p.url = url.value.trim(); });
        const status = document.createElement('div');
        status.className = 'planilha-linha__status painel-config__ajuda';
        const testar = botaoBarra('Testar', async () => {
          status.textContent = 'Testando…';
          status.className = 'planilha-linha__status painel-config__ajuda';
          const r = Planilha.resolverUrl(p.url, '');
          if (!r.ok) { status.textContent = r.erro; status.classList.add('erro'); return; }
          const resp = await window.api.fetchSinais(r.url);
          if (!resp.ok) { status.textContent = dicaErro(resp.error, ''); status.classList.add('erro'); return; }
          if (Planilha.pareceHtml(resp.csv)) { status.textContent = 'O Google pediu login: compartilhe como "Qualquer pessoa com o link".'; status.classList.add('erro'); return; }
          const m = parseCSV(resp.csv);
          status.textContent = 'OK — primeira aba: ' + m.length + ' linhas × ' + Math.max(0, ...m.map((l) => l.length)) + ' colunas.';
          status.classList.add('ok');
        });
        const apagar = botaoBarra('×', () => { rascunho.splice(idx, 1); desenhar(); }, 'botao-pequeno--perigo');
        apagar.title = 'Remover planilha';
        const topo = document.createElement('div');
        topo.className = 'planilha-linha__topo';
        topo.append(nome, testar, apagar);
        linha.append(topo, url, status);
        listaEl.appendChild(linha);
      });
    }

    modal('Planilhas', (corpo) => {
      const ajuda = document.createElement('p');
      ajuda.className = 'painel-config__ajuda';
      ajuda.textContent = 'Cole o link normal da planilha (o da barra de endereço) e compartilhe como "Qualquer pessoa com o link". Cada widget depois escolhe a aba (de preferência pelo número, o gid) e o intervalo. Dica: se colar o link da própria aba (com gid= no fim), o widget com a aba em branco usa essa aba. Links de "Publicar na Web" também funcionam (aí a aba é pelo número, o gid).';
      listaEl = document.createElement('div');
      listaEl.className = 'planilha-lista';
      const add = botaoBarra('+ adicionar', () => {
        // evita reaproveitar o id de uma planilha removida que algum widget ainda usa
        const usados = new Set([...M.planilhas, ...rascunho].map((p) => p.id));
        M.widgets.forEach((x) => [x.planilha, x.planilha2, x.graf && x.graf.planilha].forEach((id) => { if (id) usados.add(id); }));
        let n = rascunho.length + 1;
        while (usados.has('p' + n)) n++;
        rascunho.push({ id: 'p' + n, nome: 'Planilha ' + (rascunho.length + 1), url: '' });
        desenhar();
      });
      corpo.append(ajuda, listaEl, add);
      desenhar();
    }, [
      { texto: 'Cancelar', aoClicar: fecharModal },
      {
        texto: 'Salvar', principal: true, aoClicar: async () => {
          M.planilhas = rascunho.filter((p) => p.url.trim() !== '').map((p) => ({ id: p.id, nome: (p.nome || '').trim() || p.id, url: p.url.trim() }));
          M.dados.clear();
          await salvar();
          fecharModal();
          montarTudo();
          atualizar();
        },
      },
    ]);
  }

  // --- configuração de um widget -------------------------------------
  function abrirConfigWidget(original, nova) {
    const w = clonar(original);
    const opPlanilhas = M.planilhas.map((p) => [p.id, p.nome || p.id]);
    if (!opPlanilhas.some(([id]) => id === w.planilha)) opPlanilhas.unshift([w.planilha || '', '(planilha removida)']);
    const ajudaAba = 'Número da aba (gid) — recomendado — ou o nome dela. Vazio = a primeira aba (ou a aba do link da planilha).';
    const ajudaInt = { sinais: 'Vazio = aba inteira. Se usar, comece na linha do cabeçalho (ex.: A1:K80).', tabela: 'Ex.: B2:F20 · B:D (colunas inteiras) · 2:10 (linhas). Vazio = tudo.', valor: 'Uma célula (ex.: C5). Vazio = A1.', cartoes: 'Ex.: A1:D3 — cada coluna vira um cartão: linha 1 = título, linha 2 = valor grande, linha 3 = frase.', grafico: 'Ex.: A1:C13 — a primeira coluna vira o eixo X e as outras viram séries.', meta: 'Só no modo "NFT da lista": a região com os nomes e os preços (ex.: A1:F200). Vazio = aba inteira.' }[w.tipo];

    let campos;
    modal((nova ? 'Novo widget — ' : 'Configurar — ') + TIPOS[w.tipo].nome, (corpo) => {
      const tipoSel = seletor(Object.keys(TIPOS).map((k) => [k, TIPOS[k].nome]), w.tipo);
      tipoSel.addEventListener('change', () => {
        const mudado = coletar();           // guarda o que já foi digitado
        mudado.tipo = tipoSel.value;
        aplicarPadroes(mudado, mudado.tipo);
        if (mudado.tipo === 'cartoes' && !mudado.intervalo) mudado.intervalo = 'A1:D3';
        abrirConfigWidget(mudado, nova);    // reabre o formulário do novo tipo
      });
      const titulo = entradaTexto(w.titulo, TIPOS[w.tipo].nome);
      const planilha = seletor(opPlanilhas, w.planilha);
      const aba = entradaTexto(w.aba, 'vazio = primeira aba');
      const intervalo = entradaTexto(w.intervalo, w.tipo === 'valor' ? 'C5' : 'B2:F20');
      campos = { titulo, planilha, aba, intervalo };
      const campoAba = campo('Aba', aba, ajudaAba);
      const avisoNome = document.createElement('p');
      avisoNome.className = 'painel-config__ajuda aviso-aba';
      avisoNome.textContent = 'Atenção: pelo NOME da aba o Google pode apagar textos em colunas que têm números (títulos, frases) e deslocar as linhas. Use o número (gid): abra a aba na planilha e copie o número depois de "gid=" no endereço.';
      const mostrarAviso = () => { avisoNome.hidden = aba.value.trim() === '' || /^\d+$/.test(aba.value.trim()); };
      aba.addEventListener('input', mostrarAviso);
      mostrarAviso();
      campoAba.appendChild(avisoNome);
      corpo.append(campo('Tipo de widget', tipoSel, nova ? '' : 'Trocar o tipo mantém a posição, o tamanho, a planilha, a aba e o intervalo.'),
        campo('Título', titulo), campo('Planilha', planilha), campoAba,
        campo(w.tipo === 'valor' ? 'Célula' : 'Intervalo', intervalo, ajudaInt));

    const refModo = (modo, valor, tipoItem) => {
      const sel = seletor([['nenhum', 'Sem linha'], ['fixo', 'Valor fixo (absoluto)'], ['percentil', 'Percentil dos dados']], modo || 'nenhum');
      const ent = entradaTexto(valor, '');
      const linha = document.createElement('div');
      linha.style.cssText = 'display:flex;gap:6px;align-items:center;';
      ent.style.maxWidth = '110px';
      const ajustar = () => {
        ent.disabled = sel.value === 'nenhum';
        ent.placeholder = sel.value === 'percentil' ? (tipoItem === 'min' ? 'ex.: 5' : 'ex.: 95') : sel.value === 'fixo' ? 'ex.: 0,05' : '';
      };
      sel.addEventListener('change', ajustar);
      ajustar();
      linha.append(sel, ent);
      return { raiz: linha, sel, ent };
    };

      if (w.tipo === 'sinais') {
        const op2 = [['', '— nenhuma —'], ...opPlanilhas];
        campos.planilha2 = seletor(op2, w.planilha2 || '');
        campos.aba2 = entradaTexto(w.aba2, 'vazio = primeira aba');
        campos.intervalo2 = entradaTexto(w.intervalo2, 'vazio = aba inteira');
        campos.mostrarTudo = caixaMarcar('Mostrar também itens sem sinal', w.mostrarTudo);
        campos.notificar = caixaMarcar('Notificar quando um novo sinal aparecer', w.notificar !== false);
        corpo.append(
          campo('Segunda planilha (opcional — mescla por item; a primeira manda)', campos.planilha2),
          campo('Aba da segunda', campos.aba2), campo('Intervalo da segunda', campos.intervalo2),
          campos.mostrarTudo.raiz, campos.notificar.raiz);

        // --- gráfico que abre ao clicar no sinal ---
        const g = { ...grafPadrao(w.planilha), ...(w.graf || {}) };
        const G = {};
        campos.graf = G;
        G.ativo = caixaMarcar('Abrir o gráfico do item ao clicar no sinal', !!g.ativo);
        G.planilha = seletor(opPlanilhas, g.planilha || w.planilha);
        G.aba = entradaTexto(g.aba, 'número da aba (gid)');
        G.intervalo = entradaTexto(g.intervalo, 'vazio = aba inteira');
        G.cabecalho = caixaMarcar('A primeira linha do intervalo é o cabeçalho', g.cabecalho !== false);
        G.colItem = entradaTexto(g.colItem || 'A', 'A ou o nome do cabeçalho');
        G.colValores = entradaTexto(g.colValores, 'ex.: AA:AAU (linha) ou C (coluna)');
        G.colRotulo = entradaTexto(g.colRotulo, 'opcional, ex.: A (datas)');
        G.ultimos = entradaTexto(g.ultimos, 'vazio = todos');
        G.altura = entradaTexto(String(g.altura || 180), '180');
        G.altura.style.maxWidth = '90px';
        G.tipoGrafico = seletor([['linha', 'Linha'], ['barras', 'Barras']], g.tipoGrafico || 'linha');
        G.suavizacao = seletor([['nenhuma', 'Nenhuma'], ['leve', 'Leve'], ['media', 'Média'], ['forte', 'Forte']], g.suavizacao || 'leve');
        G.corSerie = seletor([['dourado', 'Dourada (clássica)'], ['icone', 'Cor do ícone do item (clareada)'], ['azul', 'Azul'], ['verde', 'Verde'], ['lilas', 'Lilás']], g.corSerie || 'dourado');
        G.refMin = refModo(g.refMinModo, g.refMinValor, 'min');
        G.refMax = refModo(g.refMaxModo, g.refMaxValor, 'max');
        G.refCentro = seletor([['nenhum', 'Sem linha'], ['media', 'Média'], ['mediana', 'Mediana']], g.refCentro || 'nenhum');
        const caixaGraf = document.createElement('div');
        caixaGraf.className = 'grafico-item-campos';
        caixaGraf.append(
          campo('Planilha do histórico', G.planilha, 'Onde estão os valores ao longo do tempo (ex.: a aba ResourceStats ou RecLog). Pode ser outra planilha que não a dos sinais.'),
          campo('Aba do histórico', G.aba, ajudaAba),
          campo('Intervalo', G.intervalo, 'Vazio = aba inteira. Se usar, comece na linha do cabeçalho.'),
          G.cabecalho.raiz,
          campo('Coluna dos nomes', G.colItem, 'Letra da coluna na planilha (A) ou o nome do cabeçalho (Item). O nome do sinal clicado é procurado aqui.'),
          campo('Coluna(s) dos valores', G.colValores, 'Se o item aparece em UMA linha (ex.: ResourceStats), use a faixa dos valores nessa linha: AA:AAU. Se o item se repete em VÁRIAS linhas (ex.: RecLog), use a coluna do valor: C.'),
          campo('Coluna dos rótulos do eixo X', G.colRotulo, 'Só para item em várias linhas (ex.: a coluna da data). Vazio = 1, 2, 3…'),
          campo('Mostrar só os últimos N pontos', G.ultimos),
          campo('Tipo de gráfico', G.tipoGrafico),
          campo('Suavização (média móvel)', G.suavizacao),
          campo('Cor da linha / barras', G.corSerie),
          campo('Linha de mínimo', G.refMin.raiz, 'Percentil 0 = o menor valor real da série; percentil 5 ignora os 5% mais baixos.'),
          campo('Linha de máximo', G.refMax.raiz, 'Percentil 100 = o maior valor real; percentil 95 ignora os 5% mais altos.'),
          campo('Linha central', G.refCentro),
          campo('Altura do gráfico (px)', G.altura));
        const alternarGraf = () => { caixaGraf.hidden = !G.ativo.entrada.checked; };
        G.ativo.entrada.addEventListener('change', alternarGraf);
        alternarGraf();
        corpo.append(G.ativo.raiz, caixaGraf);
      }
      if (w.tipo === 'tabela') {
        campos.cabecalho = caixaMarcar('A primeira linha do intervalo é o cabeçalho', w.cabecalho !== false);
        campos.casas = seletor(OPCOES_CASAS, w.casas === undefined ? 'auto' : w.casas);
        campos.largura = seletor([['ajustar', 'Ajustar ao tamanho do widget'], ['manual', 'Manual (largura fixa; rola se passar)']], w.larguraColunas === 'manual' ? 'manual' : 'ajustar');
        corpo.append(campos.cabecalho.raiz, campo('Casas decimais dos números', campos.casas),
          campo('Largura das colunas', campos.largura, 'Fora do modo de edição, arraste a divisa entre os títulos para mudar a largura de uma coluna; duplo clique na divisa restaura.'));
      }
      if (w.tipo === 'cartoes') {
        campos.estrutura = seletor([['tvf', 'Título + valor + frase (3 linhas)'], ['tv', 'Título + valor (2 linhas)'], ['v', 'Só o valor (1 linha)']], w.estrutura || 'tvf');
        campos.casas = seletor(OPCOES_CASAS, w.casas === undefined ? 'auto' : w.casas);
        campos.cor = seletor([['neutro', 'Neutra'], ['auto', 'Automática (verde se positivo, vermelho se negativo)'], ['ouro', 'Dourada'], ['verde', 'Verde'], ['vermelho', 'Vermelha']], w.cor || 'neutro');
        corpo.append(campo('Linhas do intervalo', campos.estrutura), campo('Casas decimais dos números', campos.casas), campo('Cor dos valores', campos.cor));
      }
      if (w.tipo === 'meta') {
        const C = campos;
        C.metaModo = seletor([['item', 'Preço de um NFT/item da lista'], ['manual', 'Valor digitado'], ['celula', 'Valor de uma célula']], w.metaModo || 'item');
        C.metaItem = seletor(w.metaItem ? [[w.metaItem, w.metaItem]] : [['', '— carregue a lista —']], w.metaItem || '');
        C.metaItem.size = 6;   // vira caixa de lista (mostra vários nomes de uma vez)
        const busca = entradaTexto('', '🔍 Buscar NFT…');
        let todos = w.metaItem ? [w.metaItem] : [];
        const estadoLista = document.createElement('p');
        estadoLista.className = 'painel-config__ajuda';
        C.colItem = entradaTexto(w.colItem || 'A', 'A ou o nome do cabeçalho');
        C.colValor = entradaTexto(w.colValor, 'ex.: F ou Preço');
        C.cabecalho = caixaMarcar('A primeira linha do intervalo é o cabeçalho', w.cabecalho !== false);
        C.metaManual = entradaTexto(w.metaManual, 'ex.: 1500');
        C.metaCelula = entradaTexto(w.metaCelula, 'ex.: C5');
        C.saldoModo = seletor([['manual', 'Digitar manualmente'], ['celula', 'Ler de uma célula']], w.saldoModo === 'celula' ? 'celula' : 'manual');
        C.saldoManual = entradaTexto(w.saldoManual, 'ex.: 320,5');
        C.saldoPlanilha = seletor(opPlanilhas, w.saldoPlanilha || w.planilha);
        C.saldoAba = entradaTexto(w.saldoAba, 'vazio = primeira aba');
        C.saldoCelula = entradaTexto(w.saldoCelula, 'ex.: B2');
        C.unidade = entradaTexto(w.unidade, 'ex.: FLOWER');
        C.casas = seletor(OPCOES_CASAS, w.casas === undefined ? 'auto' : w.casas);
        C.cor = seletor([['auto', 'Automática (dourada, verde ao alcançar)'], ['ouro', 'Dourada'], ['verde', 'Verde'], ['neutro', 'Neutra']], w.cor || 'auto');

        const gItem = document.createElement('div');
        gItem.className = 'grafico-item-campos';
        const botaoLista = botaoBarra('Carregar lista de NFTs', () => preencherNomes());
        gItem.append(
          campo('Coluna dos nomes', C.colItem, 'Letra da coluna (A) ou o nome do cabeçalho.'),
          campo('Coluna do preço (a meta)', C.colValor, 'Letra da coluna (F) ou o nome do cabeçalho. Vale a letra da planilha, não a do intervalo.'),
          C.cabecalho.raiz, botaoLista, estadoLista,
          campo('NFT / item', (() => { const d = document.createElement('div'); d.append(busca, C.metaItem); return d; })(), 'Digite na busca para filtrar (Enter escolhe o primeiro). A lista vem da coluna dos nomes, dentro do intervalo acima.'));
        const gManual = document.createElement('div');
        gManual.className = 'grafico-item-campos';
        gManual.append(campo('Valor da meta', C.metaManual, 'Quanto precisa juntar (na mesma unidade do saldo).'));
        const gCel = document.createElement('div');
        gCel.className = 'grafico-item-campos';
        gCel.append(campo('Célula da meta', C.metaCelula, 'Na planilha e aba escolhidas acima. Ex.: C5.'));
        const gSaldoMan = campo('Quanto eu tenho', C.saldoManual, 'Também dá para mudar direto no widget, clicando no ✎.');
        const gSaldoCel = document.createElement('div');
        gSaldoCel.className = 'grafico-item-campos';
        gSaldoCel.append(campo('Planilha do saldo', C.saldoPlanilha), campo('Aba do saldo', C.saldoAba, ajudaAba), campo('Célula do saldo', C.saldoCelula, 'Onde está quanto você tem (ex.: B2).'));

        const mostrarNomes = (escolhido) => {
          const q = normTxt(busca.value);
          const lista = todos.filter((n) => !q || normTxt(n).includes(q));
          const manter = escolhido !== undefined ? escolhido : C.metaItem.value;
          C.metaItem.textContent = '';
          lista.forEach((n) => { const o = document.createElement('option'); o.value = n; o.textContent = n; C.metaItem.appendChild(o); });
          if (lista.includes(manter)) C.metaItem.value = manter;
          else if (q && lista.length) C.metaItem.value = lista[0];
          else C.metaItem.selectedIndex = -1;
          if (!lista.length) { const o = document.createElement('option'); o.disabled = true; o.textContent = todos.length ? 'Nenhum NFT com esse nome' : '— carregue a lista —'; C.metaItem.appendChild(o); }
        };
        busca.addEventListener('input', () => mostrarNomes(C.metaItem.value));
        busca.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); } });
        const preencherNomes = async () => {
          if (C.metaModo.value !== 'item') return;
          const atual = C.metaItem.value;
          estadoLista.textContent = 'Carregando a lista…';
          try {
            const e = await guardar({ planilha: planilha.value, aba: aba.value.trim() });
            const rr = recorte(e, intervalo.value.trim());
            if (!rr.matriz) { estadoLista.textContent = 'Não consegui carregar: ' + (rr.erro || 'sem dados') ; return; }
            const cab = C.cabecalho.entrada.checked && rr.matriz.length > 1 ? rr.matriz[0] : null;
            const lin = cab ? rr.matriz.slice(1) : rr.matriz;
            const iv = Planilha.parseIntervalo(intervalo.value.trim());
            const i = resolverColuna(C.colItem.value.trim() || 'A', cab, (iv.ok && iv.c1) || 0, rr.matriz[0].length);
            if (i < 0) { estadoLista.textContent = 'Não achei a coluna dos nomes dentro do intervalo.'; return; }
            const nomes = Meta.nomesDistintos(lin.map((l) => l[i])).slice(0, 3000);
            todos = nomes.slice();
            if (atual && !nomes.some((n) => normTxt(n) === normTxt(atual))) todos.unshift(atual);
            mostrarNomes(nomes.find((n) => normTxt(n) === normTxt(atual)) || atual);
            estadoLista.textContent = nomes.length + ' itens carregados.';
          } catch (err) { estadoLista.textContent = 'Não consegui carregar a lista: ' + err.message; }
        };
        const alternar = () => {
          gItem.hidden = C.metaModo.value !== 'item';
          gManual.hidden = C.metaModo.value !== 'manual';
          gCel.hidden = C.metaModo.value !== 'celula';
          gSaldoMan.hidden = C.saldoModo.value === 'celula';
          gSaldoCel.hidden = C.saldoModo.value !== 'celula';
          intervalo.closest('.painel-config__campo').hidden = C.metaModo.value !== 'item';
          planilha.closest('.painel-config__campo').hidden = C.metaModo.value === 'manual';
          campoAba.hidden = C.metaModo.value === 'manual';
        };
        C.metaModo.addEventListener('change', () => { alternar(); preencherNomes(); });
        C.saldoModo.addEventListener('change', alternar);
        [planilha, aba, intervalo, C.colItem].forEach((x) => { x.addEventListener('change', preencherNomes); if (x.tagName === 'INPUT') x.addEventListener('input', () => { clearTimeout(x._t); x._t = setTimeout(preencherNomes, 700); }); });
        C.cabecalho.entrada.addEventListener('change', preencherNomes);
        alternar();
        preencherNomes();
        corpo.append(campo('De onde vem a meta', C.metaModo), gItem, gManual, gCel,
          campo('De onde vem quanto eu tenho', C.saldoModo), gSaldoMan, gSaldoCel,
          campo('Unidade', C.unidade, 'Aparece depois dos números (ex.: FLOWER). Vazio = sem unidade.'),
          campo('Casas decimais', C.casas), campo('Cor da barra', C.cor));
      }
      if (w.tipo === 'valor') {
        campos.prefixo = entradaTexto(w.prefixo, 'ex.: R$ ');
        campos.sufixo = entradaTexto(w.sufixo, 'ex.:  SFL');
        campos.casas = seletor(OPCOES_CASAS, w.casas === undefined ? 'auto' : w.casas);
        campos.cor = seletor([['auto', 'Automática (verde se positivo, vermelho se negativo)'], ['neutro', 'Neutra'], ['ouro', 'Dourada'], ['verde', 'Verde'], ['vermelho', 'Vermelha']], w.cor || 'auto');
        corpo.append(campo('Antes do valor', campos.prefixo), campo('Depois do valor', campos.sufixo),
          campo('Casas decimais', campos.casas), campo('Cor', campos.cor));
      }
      if (w.tipo === 'grafico') {
        campos.tipoGrafico = seletor([['linha', 'Linha'], ['barras', 'Barras']], w.tipoGrafico || 'linha');
        campos.cabecalho = caixaMarcar('A primeira linha são os nomes das séries', w.cabecalho !== false);
        campos.rotulos = caixaMarcar('A primeira coluna são os rótulos do eixo X', w.rotulosNaPrimeiraColuna !== false);
        campos.fonte = seletor([['intervalo', 'Intervalo: 1ª coluna = eixo X, demais = séries'], ['item', 'Um item: procura o nome e usa os valores dele']], w.fonte === 'item' ? 'item' : 'intervalo');
        campos.item = entradaTexto(w.item, 'ex.: Wheat');
        campos.colItem = entradaTexto(w.colItem || 'A', 'A ou o nome do cabeçalho');
        campos.colValores = entradaTexto(w.colValores, 'ex.: AA:AAU (linha) ou C (coluna)');
        campos.colRotulo = entradaTexto(w.colRotulo, 'opcional, ex.: A (datas)');
        campos.ultimos = entradaTexto(w.ultimos, 'vazio = todos');
        const caixaItem = document.createElement('div');
        caixaItem.className = 'grafico-item-campos';
        caixaItem.append(
          campo('Item', campos.item, 'Nome do item, sem diferenciar maiúscula/acento.'),
          campo('Coluna dos nomes', campos.colItem, 'Letra da coluna na planilha (A) ou o nome do cabeçalho (Item).'),
          campo('Coluna(s) dos valores', campos.colValores, 'Se o item aparece em UMA linha (ex.: ResourceStats), use a faixa dos valores nessa linha: AA:AAU. Se o item se repete em VÁRIAS linhas (ex.: RecLog), use a coluna do valor: C.'),
          campo('Coluna dos rótulos do eixo X', campos.colRotulo, 'Só para item em várias linhas (ex.: a coluna da data). Vazio = 1, 2, 3…'),
          campo('Mostrar só os últimos N pontos', campos.ultimos));

        campos.refMin = refModo(w.refMinModo, w.refMinValor, 'min');
        campos.refMax = refModo(w.refMaxModo, w.refMaxValor, 'max');
        campos.refCentro = seletor([['nenhum', 'Sem linha'], ['media', 'Média'], ['mediana', 'Mediana']], w.refCentro || 'nenhum');

        const alternarFonte = () => { caixaItem.hidden = campos.fonte.value !== 'item'; };
        campos.fonte.addEventListener('change', alternarFonte);
        alternarFonte();

        campos.suavizacao = seletor([['nenhuma', 'Nenhuma'], ['leve', 'Leve'], ['media', 'Média'], ['forte', 'Forte']], w.suavizacao || 'leve');
        campos.iconeTitulo = caixaMarcar('Mostrar o ícone do item ao lado do título (modo "Um item")', w.iconeTitulo !== false);
        campos.corWidget = seletor([['padrao', 'Padrão'], ['icone', 'Cor do ícone (título e borda)']], w.corWidget || 'padrao');
        campos.corSerie = seletor([['dourado', 'Dourada (clássica)'], ['icone', 'Cor do ícone do item (clareada)'], ['azul', 'Azul'], ['verde', 'Verde'], ['lilas', 'Lilás']], w.corSerie || 'dourado');

        corpo.append(campo('Tipo de gráfico', campos.tipoGrafico), campo('De onde vêm os dados', campos.fonte), caixaItem,
          campo('Suavização (média móvel)', campos.suavizacao, 'A janela é uma fração do nº de pontos; a série original aparece apagada por trás. Mín/máx/média continuam calculados sobre os valores reais. Não afeta barras.'),
          campos.iconeTitulo.raiz,
          campo('Cor do widget', campos.corWidget, 'Pinta o título e a borda do widget com a cor do ícone do item. Independe da cor da linha: dá para usar uma, a outra ou as duas.'),
          campo('Cor da linha / barras', campos.corSerie, 'No modo "ícone" o widget tira a cor dominante do ícone do item e clareia para dar contraste. Sem ícone, usa a dourada.'),
          campos.cabecalho.raiz, campos.rotulos.raiz,
          campo('Linha de mínimo', campos.refMin.raiz, 'Percentil 0 = o menor valor real da série; percentil 5 ignora os 5% mais baixos.'),
          campo('Linha de máximo', campos.refMax.raiz, 'Percentil 100 = o maior valor real; percentil 95 ignora os 5% mais altos.'),
          campo('Linha central', campos.refCentro, 'As linhas valem para a 1ª série do gráfico (no modo "Um item", a única).'));
      }

      const previa = document.createElement('div');
      previa.className = 'modal__previa';
      const botaoPrevia = botaoBarra('Testar e pré-visualizar', async () => {
        const tmp = coletar();
        tmp._previa = true;   // a prévia não conta como leitura de notificação
        mensagem(previa, 'Buscando…');
        await Promise.all(fontesDe(tmp).map(guardar));
        const fake = document.createElement('div');
        fake.className = 'widget__corpo';
        previa.textContent = '';
        previa.appendChild(fake);
        renderizarCorpo(tmp, fake);
      });
      corpo.append(botaoPrevia, previa);
    }, [
      { texto: 'Cancelar', aoClicar: fecharModal },
      {
        texto: nova ? 'Adicionar' : 'Salvar', principal: true, aoClicar: () => {
          const novo = coletar();
          if (nova) M.widgets.push(novo);
          else M.widgets = M.widgets.map((x) => (x.id === novo.id ? novo : x));
          M.notif.delete(novo.id);
          reposicionar(novo.id);
          fecharModal();
          salvar();
          montarTudo();
          atualizar();
        },
      },
    ]);

    function coletar() {
      const r = { ...w };
      r.titulo = campos.titulo.value.trim();
      r.planilha = campos.planilha.value;
      r.aba = campos.aba.value.trim();
      r.intervalo = campos.intervalo.value.trim();
      if (w.tipo === 'sinais') {
        r.planilha2 = campos.planilha2.value;
        r.aba2 = campos.aba2.value.trim();
        r.intervalo2 = campos.intervalo2.value.trim();
        r.mostrarTudo = campos.mostrarTudo.entrada.checked;
        r.notificar = campos.notificar.entrada.checked;
        const G = campos.graf;
        r.graf = {
          ativo: G.ativo.entrada.checked, planilha: G.planilha.value, aba: G.aba.value.trim(), intervalo: G.intervalo.value.trim(),
          cabecalho: G.cabecalho.entrada.checked, colItem: G.colItem.value.trim(), colValores: G.colValores.value.trim(),
          colRotulo: G.colRotulo.value.trim(), ultimos: G.ultimos.value.trim(),
          altura: Math.max(100, Math.min(600, parseInt(G.altura.value, 10) || 180)),
          tipoGrafico: G.tipoGrafico.value, suavizacao: G.suavizacao.value, corSerie: G.corSerie.value,
          refMinModo: G.refMin.sel.value, refMinValor: G.refMin.ent.value.trim(),
          refMaxModo: G.refMax.sel.value, refMaxValor: G.refMax.ent.value.trim(), refCentro: G.refCentro.value,
        };
        M.abertos.delete(w.id);
      }
      if (w.tipo === 'tabela') {
        r.cabecalho = campos.cabecalho.entrada.checked;
        r.casas = casasDe(campos.casas.value);
        r.larguraColunas = campos.largura.value;
        // mudou o intervalo: as larguras antigas não valem mais
        if (r.intervalo !== w.intervalo || r.aba !== w.aba) { delete r.pesos; delete r.largurasPx; }
      }
      if (w.tipo === 'cartoes') {
        r.estrutura = campos.estrutura.value; r.casas = casasDe(campos.casas.value); r.cor = campos.cor.value;
      }
      if (w.tipo === 'meta') {
        const C = campos;
        r.metaModo = C.metaModo.value; r.metaItem = C.metaItem.value.trim();
        r.colItem = C.colItem.value.trim(); r.colValor = C.colValor.value.trim();
        r.cabecalho = C.cabecalho.entrada.checked;
        r.metaManual = C.metaManual.value.trim(); r.metaCelula = C.metaCelula.value.trim();
        r.saldoModo = C.saldoModo.value; r.saldoManual = C.saldoManual.value.trim();
        r.saldoPlanilha = C.saldoPlanilha.value; r.saldoAba = C.saldoAba.value.trim(); r.saldoCelula = C.saldoCelula.value.trim();
        r.unidade = C.unidade.value.trim(); r.casas = casasDe(C.casas.value); r.cor = C.cor.value;
      }
      if (w.tipo === 'valor') {
        r.prefixo = campos.prefixo.value; r.sufixo = campos.sufixo.value;
        r.casas = casasDe(campos.casas.value); r.cor = campos.cor.value;
      }
      if (w.tipo === 'grafico') {
        r.tipoGrafico = campos.tipoGrafico.value;
        r.cabecalho = campos.cabecalho.entrada.checked;
        r.rotulosNaPrimeiraColuna = campos.rotulos.entrada.checked;
        r.suavizacao = campos.suavizacao.value;
        r.corSerie = campos.corSerie.value;
        r.iconeTitulo = campos.iconeTitulo.entrada.checked;
        r.corWidget = campos.corWidget.value;
        r.fonte = campos.fonte.value;
        r.item = campos.item.value.trim();
        r.colItem = campos.colItem.value.trim();
        r.colValores = campos.colValores.value.trim();
        r.colRotulo = campos.colRotulo.value.trim();
        r.ultimos = campos.ultimos.value.trim();
        r.refMinModo = campos.refMin.sel.value; r.refMinValor = campos.refMin.ent.value.trim();
        r.refMaxModo = campos.refMax.sel.value; r.refMaxValor = campos.refMax.ent.value.trim();
        r.refCentro = campos.refCentro.value;
      }
      return r;
    }
  }

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && modalAberto) { ev.stopPropagation(); fecharModal(); }
  }, true);
  document.addEventListener('pointerdown', (ev) => {
    const m = document.querySelector('.menu-tipos');
    if (m && !m.contains(ev.target) && !(ev.target.textContent || '').startsWith('+ Widget')) m.remove();
  });

  return {
    entrar, sair, alternar, atualizar, iniciarJaAtivo,
    get ativo() { return M.ativo; },
    _estado: M,   // só pra testes
  };
})();
