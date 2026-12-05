// Teste cruzado: o núcleo Java do Android (mobile/android/.../nucleo) tem que
// avisar EXATAMENTE o mesmo que lib/vigia.js (a versão testada do desktop).
// Gera cenários (fixos + sorteados com semente), roda nos dois e compara
// URLs buscadas, notificações (título, corpo, tag) e o resumo de cada ciclo.
// Precisa de javac/java no PATH; sem JDK o teste é pulado.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { criarVigia } = require('../../lib/vigia.js');
const Dados = require('../../lib/dados.js');

const RAIZ_JAVA = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'java');
const temJdk = spawnSync('javac', ['-version'], { encoding: 'utf8' }).status === 0;

// ---------- gerador de cenários ----------
function prng(semente) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ROI = ['12,5%', '12.5', '-3,2', '0,04%', '-0,05', '1.234,56', '1,234.56', 'R$ 1,5', 'abc', '', '1E-07', '5%', '+7,3%', '0.049', '0,05', '-0', '1e999', '  8,25 % ', '1.234.567', '99,95', '0,005', '1.005', '-0,049', '100%', '0,0'];
const PRECO = ['0,0001', '1,005', '2.50', '1.234,5678', '0,00005', '100', '', '-0,00001', '1.234.567', '3,14159265', 'R$ 12,3456', '$ 0.1', '7,00005', '0.00015', '1e-5', '12345678,9'];
const ACAO = ['COMPRAR', 'COMPRAR (QUEDA 24h)', 'VENDER', 'VENDER Stop Loss', 'VENDER Lucro Disponível', 'VENDER Lucro Disponivel', 'evitar comprar', 'comprar', 'VETADA', 'PERTO DA ENTRADA', 'Prejuízo', '', 'aguardando', 'COMPRAR ✔', 'VENDER — Stop Loss', ' COMPRAR ', 'COMPRAR / VENDER', 'VETO'];
const ITENS = ['Sunflower', 'Cabbage', 'Ação Çá', 'item com espaço', 'ÁRVORE', 'x', 'Gold', 'Iron', 'Wood', 'Stone', 'Crimstone', 'Oil', 'Ca  bbage', 'wood'];

function csvDe(registros, estilo, bom, crlf) {
  const q = (v) => (/[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  const cab = estilo === 'bot'
    ? ['Item', 'ROI_Prev_%', 'Ação', 'Alvo_Entrada', 'Alvo_Saída', 'Origem', 'Atualizado']
    : estilo === 'ia' ? ['ITEM', 'ROI PREV %', 'DECISÃO', 'PREÇO', 'ENTRADA', 'SAÍDA', 'STOK']
      : ['item', 'roi', 'acao', 'ENTRADA', 'SAIDA'];
  const linhas = [cab.join(',')];
  registros.forEach((r) => {
    const base = estilo === 'bot' ? [r.item, r.roi, r.acao, r.entrada, r.saida, 'bot', 'agora']
      : estilo === 'ia' ? [r.item, r.roi, r.acao, '1', r.entrada, r.saida, '3']
        : [r.item, r.roi, r.acao, r.entrada, r.saida];
    linhas.push(base.map((v) => q(String(v))).join(','));
  });
  return (bom ? '\uFEFF' : '') + linhas.join(crlf ? '\r\n' : '\n') + '\n';
}

function cenarioSorteado(sem) {
  const R = prng(sem);
  const esc = (arr) => arr[Math.floor(R() * arr.length)];
  const nFontes = R() < 0.4 ? 2 : 1;
  const mosaico = R() < 0.5;
  const estilos = [esc(['bot', 'ia', 'min']), esc(['bot', 'ia', 'min'])];
  const urlsPlanilha = [
    'https://docs.google.com/spreadsheets/d/AAA/edit#gid=0',
    'https://docs.google.com/spreadsheets/u/1/d/BBB/edit?gid=123#gid=123',
    'https://docs.google.com/spreadsheets/d/e/2PACX-CCC/pubhtml',
    'https://docs.google.com/spreadsheets/d/e/2PACX-DDD/pub?gid=5&single=true&output=csv',
    'https://exemplo.com/dados.csv',
    'https://docs.google.com/spreadsheets/d/EEE',
  ];
  let cfg;
  let fontesUrl = []; // urls efetivamente buscadas (como o JS resolve) — descobertas no 1º passo
  if (!mosaico) {
    cfg = { modoMosaico: false, sheetUrl: 'https://exemplo.com/a.csv', sheetUrl2: nFontes === 2 ? 'https://exemplo.com/b.csv' : '', refreshMinutes: esc([1, 2, 5, '3', '', 0.5]), notifyEnabled: R() < 0.9 };
    fontesUrl = ['https://exemplo.com/a.csv'].concat(nFontes === 2 ? ['https://exemplo.com/b.csv'] : []);
  } else {
    const planilhas = urlsPlanilha.map((u, i) => ({ id: 'p' + i, url: u }));
    const widgets = [];
    const nw = 1 + Math.floor(R() * 3);
    for (let i = 0; i < nw; i++) {
      const w = { id: 'w' + i, tipo: R() < 0.85 ? 'sinais' : 'tabela', planilha: 'p' + Math.floor(R() * 6), aba: esc(['', 'Sinais', 'Sinais_Hoje ação', '7', '']), intervalo: esc(['', '', 'A1:G50', 'B2:F', 'A:E', 'zz', '2:9']) };
      if (R() < 0.3) { w.planilha2 = 'p' + Math.floor(R() * 6); w.aba2 = esc(['', 'IA', '9']); w.intervalo2 = esc(['', 'A1:G50']); }
      if (R() < 0.15) w.notificar = false;
      if (R() < 0.1) w.planilha = 'p_inexistente';
      widgets.push(w);
    }
    cfg = { modoMosaico: true, planilhas, mosaico: { widgets }, refreshSinaisMin: esc(['', 1, 2, '4', 0.5]), refreshMinutes: esc([5, 3]), notifyEnabled: true };
  }
  // 1º passo: descobre as URLs que o JS vai pedir, com um vigia de teste
  const pedidas = new Set();
  const tarefas = require('../../lib/vigia.js').tarefasDaConfig(cfg);
  tarefas.forEach((t) => t.fontes.forEach((f) => pedidas.add(f.url)));
  const urls = [...pedidas];

  const estado = {}; // url -> registros
  urls.forEach((u, i) => {
    estado[u] = ITENS.slice(0, 4 + Math.floor(R() * 8)).map((item) => ({ item: R() < 0.1 ? item.toUpperCase() : item, roi: esc(ROI), acao: esc(ACAO), entrada: esc(PRECO), saida: esc(PRECO) }));
    estado[u].estilo = estilos[i % 2];
  });
  const passos = [];
  const nPassos = 6 + Math.floor(R() * 6);
  for (let p = 0; p < nPassos; p++) {
    const csv = {};
    urls.forEach((u) => {
      const regs = estado[u];
      regs.forEach((r) => {
        if (R() < 0.35) r.acao = esc(ACAO);
        if (R() < 0.25) r.roi = esc(ROI);
        if (R() < 0.2) r.entrada = esc(PRECO);
        if (R() < 0.2) r.saida = esc(PRECO);
      });
      if (R() < 0.15 && regs.length > 2) regs.splice(Math.floor(R() * regs.length), 1);
      if (R() < 0.15 && regs.length < 10) regs.push({ item: esc(ITENS), roi: esc(ROI), acao: esc(ACAO), entrada: esc(PRECO), saida: esc(PRECO) });
      const sorte = R();
      if (sorte < 0.08) csv[u] = { erro: 'falha de rede' };
      else if (sorte < 0.11) csv[u] = '<!DOCTYPE html><html><body>login</body></html>';
      else csv[u] = csvDe(regs, regs.estilo, R() < 0.2, R() < 0.3);
    });
    passos.push({ avancarMs: Math.floor(R() * 7 * 60000), forcar: p === 0 || R() < 0.15, csv });
  }
  return { nome: 'sorteado-' + sem, cfg, passos };
}

const FIXOS = (() => {
  const A = 'https://exemplo.com/a.csv';
  const B = 'https://exemplo.com/b.csv';
  const bot = (linhas) => 'Item,ROI_Prev_%,Ação,Alvo_Entrada,Alvo_Saída,Origem,Atualizado\n' + linhas.join('\n') + '\n';
  const cl = { modoMosaico: false, sheetUrl: A, sheetUrl2: '', refreshMinutes: 5 };
  return [
    { nome: 'basico: base, sinal novo, some, volta', cfg: cl, passos: [
      { avancarMs: 0, forcar: true, csv: { [A]: bot(['Sunflower,"12,5%",COMPRAR,"0,0001",,x,y', 'Gold,3,aguardando,,,x,y']) } },
      { avancarMs: 5 * 60000, csv: { [A]: bot(['Sunflower,"12,5%",COMPRAR,"0,0001",,x,y', 'Gold,"4,2%",COMPRAR (QUEDA 24h),"1.234,5",,x,y']) } },
      { avancarMs: 5 * 60000, csv: { [A]: bot(['Sunflower,1,aguardando,,,x,y', 'Gold,"4,2%",COMPRAR,,,x,y']) } },
      { avancarMs: 5 * 60000, csv: { [A]: bot(['Sunflower,"-7,25%","VENDER Stop Loss",,"0,05",x,y', 'Gold,"4,2%",COMPRAR,,,x,y']) } },
    ] },
    { nome: 'mais de 3 novos viram resumo', cfg: cl, passos: [
      { avancarMs: 0, forcar: true, csv: { [A]: bot(['a,1,x', 'b,1,x', 'c,1,x', 'd,1,x', 'e,1,x', 'f,1,x', 'g,1,x']) } },
      { avancarMs: 300000, csv: { [A]: bot(['a,1,COMPRAR', 'b,1,VENDER', 'c,1,COMPRAR', 'd,1,VENDER', 'e,1,COMPRAR', 'f,1,COMPRAR', 'g,1,VENDER']) } },
    ] },
    { nome: 'duas fontes: principal manda, secundária completa', cfg: { ...cl, sheetUrl2: B }, passos: [
      { avancarMs: 0, forcar: true, csv: { [A]: bot(['X,,,,,,']), [B]: 'ITEM,ROI PREV %,DECISÃO,PREÇO,ENTRADA,SAÍDA\nx,"9,9",aguardando,1,2,3\n' } },
      { avancarMs: 300000, csv: { [A]: bot(['X,,,,,,']), [B]: 'ITEM,ROI PREV %,DECISÃO,PREÇO,ENTRADA,SAÍDA\nx,"9,9",COMPRAR,1,"2,5",3\n' } },
      { avancarMs: 300000, csv: { [A]: { erro: 'queda' }, [B]: 'ITEM,ROI PREV %,DECISÃO,PREÇO,ENTRADA,SAÍDA\nx,"9,9",VENDER,1,"2,5","7,5"\n' } },
      { avancarMs: 70000, csv: { [A]: bot(['X,,,,,,']), [B]: 'ITEM,ROI PREV %,DECISÃO,PREÇO,ENTRADA,SAÍDA\nx,"9,9",VENDER,1,"2,5","7,5"\n' } },
    ] },
    { nome: 'html no lugar do csv e notificações desligadas', cfg: { ...cl, notifyEnabled: false }, passos: [
      { avancarMs: 0, forcar: true, csv: { [A]: '<html><body>login</body></html>' } },
      { avancarMs: 300000, csv: { [A]: bot(['a,1,aguardando']) } },
      { avancarMs: 300000, csv: { [A]: bot(['a,1,COMPRAR']) } },
    ] },
  ];
})();

function rodarJs(cenarios) {
  return Promise.all(cenarios.map(async (c) => {
    let relogio = 1000000;
    let csvAtual;
    const urls = [];
    let avisos = [];
    let ciclo = null;
    const v = criarVigia({
      buscarTexto: async (url) => {
        urls.push(url);
        const r = csvAtual[url];
        if (r === undefined) throw new Error('sem dados');
        if (typeof r === 'object') throw new Error(r.erro);
        return r;
      },
      obterConfig: () => c.cfg,
      notificar: (lista) => { avisos = avisos.concat(Dados.descreverSinais(lista)); },
      aoCiclo: (e) => { ciclo = { ok: e.ok, erro: e.erro, tarefas: e.tarefas }; },
      agora: () => relogio,
    });
    const saida = [];
    for (const p of c.passos) {
      relogio += p.avancarMs;
      csvAtual = p.csv;
      urls.length = 0; avisos = []; ciclo = null;
      await v._ciclo(!!p.forcar);
      saida.push({ urls: urls.slice(), avisos: avisos.map((a) => ({ titulo: a.titulo, corpo: a.corpo, tag: a.tag })), ciclo });
    }
    return saida;
  }));
}

test('núcleo Java == vigia JS (cenários fixos + 400 sorteados)', { skip: !temJdk && 'sem JDK' }, async () => {
  const cenarios = FIXOS.slice();
  for (let s = 1; s <= 400; s++) cenarios.push(cenarioSorteado(s));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cruzado-'));
  const saidaClasses = path.join(tmp, 'classes');
  fs.mkdirSync(saidaClasses);
  const fontes = fs.readdirSync(path.join(RAIZ_JAVA, 'com/sflbot/sinais/nucleo')).filter((f) => f.endsWith('.java')).map((f) => path.join(RAIZ_JAVA, 'com/sflbot/sinais/nucleo', f));
  const comp = spawnSync('javac', ['-encoding', 'UTF-8', '-d', saidaClasses, ...fontes, path.join(__dirname, 'java', 'Cruzado.java')], { encoding: 'utf8' });
  assert.strictEqual(comp.status, 0, 'javac falhou:\n' + comp.stderr);

  const arqIn = path.join(tmp, 'in.json');
  const arqOut = path.join(tmp, 'out.json');
  fs.writeFileSync(arqIn, JSON.stringify(cenarios));
  const exec = spawnSync('java', ['-Dfile.encoding=UTF-8', '-cp', saidaClasses, 'Cruzado', arqIn, arqOut], { encoding: 'utf8' });
  assert.strictEqual(exec.status, 0, 'java falhou:\n' + exec.stderr);

  const java = JSON.parse(fs.readFileSync(arqOut, 'utf8'));
  const js = await rodarJs(cenarios);
  assert.strictEqual(java.length, js.length);

  let totalAvisos = 0;
  for (let i = 0; i < js.length; i++) {
    js[i].forEach((p) => { totalAvisos += p.avisos.length; });
    assert.deepStrictEqual(java[i], js[i], 'cenário "' + cenarios[i].nome + '" diverge');
  }
  // sanidade: os cenários realmente exercitam notificações
  assert.ok(totalAvisos > 100, 'poucos avisos gerados (' + totalAvisos + ') — o teste não prova nada');
  console.log('# cenários: ' + js.length + ', avisos comparados: ' + totalAvisos);
});
