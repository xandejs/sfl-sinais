const test = require('node:test');
const assert = require('node:assert/strict');
const { criarVigia, tarefasDaConfig, minutosDosSinais } = require('../lib/vigia.js');

const SINAIS = (linhas) => 'Item,ROI_Prev_%,Ação,Alvo_Entrada,Alvo_Saída\n' + linhas.join('\n') + '\n';
const URL1 = 'https://exemplo.com/a.csv';
const URL2 = 'https://exemplo.com/b.csv';

// vigia com relógio e rede falsos
function montar(cfg, respostas) {
  const estado = { cfg, respostas, buscas: [], avisos: [], ciclos: [], t: 1_000_000 };
  const vigia = criarVigia({
    buscarTexto: async (url) => {
      estado.buscas.push(url);
      const r = estado.respostas[url];
      if (r instanceof Error) throw r;
      return r;
    },
    obterConfig: () => estado.cfg,
    notificar: (lista) => estado.avisos.push(lista.map((x) => x.registro.item + ':' + x.cls.tipo)),
    aoCiclo: (r) => estado.ciclos.push(r),
    agora: () => estado.t,
    agendar: () => 1, cancelar: () => {},
  });
  return { estado, vigia };
}

test('modo clássico: 1 tarefa com os dois links; sem link = nenhuma tarefa', () => {
  const t = tarefasDaConfig({ sheetUrl: URL1, sheetUrl2: ' ' + URL2 + ' ', refreshMinutes: 5, colunasExtras: [] });
  assert.equal(t.length, 1);
  assert.deepEqual(t[0].fontes.map((f) => f.url), [URL1, URL2]);
  assert.deepEqual(tarefasDaConfig({ sheetUrl: '', sheetUrl2: '' }), []);
});

test('modo mosaico: uma tarefa por lista de sinais com notificação; resolve link, aba e intervalo', () => {
  const cfg = {
    modoMosaico: true, refreshMinutes: 5, refreshSinaisMin: 2,
    planilhas: [{ id: 'p1', url: 'https://docs.google.com/spreadsheets/d/ABC/edit' }],
    mosaico: { widgets: [
      { id: 'a', tipo: 'sinais', planilha: 'p1', aba: '7', intervalo: 'A1:F50', notificar: true },
      { id: 'b', tipo: 'sinais', planilha: 'p1', aba: '8', notificar: false },     // desligado
      { id: 'c', tipo: 'tabela', planilha: 'p1', aba: '1' },                        // não é sinais
      { id: 'd', tipo: 'sinais', planilha: 'sumiu', aba: '1' },                     // planilha removida
    ] },
  };
  const t = tarefasDaConfig(cfg);
  assert.equal(t.length, 1);
  assert.equal(t[0].id, 'a');
  assert.equal(t[0].minutos, 2);
  assert.equal(t[0].fontes[0].url, 'https://docs.google.com/spreadsheets/d/ABC/export?format=csv&gid=7');
  assert.equal(t[0].fontes[0].intervalo, 'A1:F50');
});

test('minutos: sinais > geral > 5; mínimo 0,5', () => {
  assert.equal(minutosDosSinais({ refreshSinaisMin: 2, refreshMinutes: 9 }), 2);
  assert.equal(minutosDosSinais({ refreshSinaisMin: '', refreshMinutes: 9 }), 9);
  assert.equal(minutosDosSinais({}), 5);
  assert.equal(minutosDosSinais({ refreshSinaisMin: 0.1 }), 0.5);
});

test('1ª leitura é só linha de base; só avisa o que MUDA depois', async () => {
  const { estado, vigia } = montar({ sheetUrl: URL1, refreshMinutes: 5 }, {
    [URL1]: SINAIS(['Wheat,5,COMPRAR,1,2', 'Corn,1,AGUARDAR,1,2']),
  });
  await vigia._ciclo(true);
  assert.deepEqual(estado.avisos, []);                       // Wheat já era sinal: não avisa
  estado.respostas[URL1] = SINAIS(['Wheat,5,COMPRAR,1,2', 'Corn,1,VENDER - Stop Loss,1,2', 'Rice,3,COMPRAR,1,2']);
  await vigia._ciclo(true);
  assert.deepEqual(estado.avisos, [['Corn:sell', 'Rice:buy']]);
  await vigia._ciclo(true);                                  // mesmo estado: silêncio
  assert.equal(estado.avisos.length, 1);
});

test('fonte que cai e volta NÃO gera aviso falso', async () => {
  const { estado, vigia } = montar({ sheetUrl: URL1, sheetUrl2: URL2 }, {
    [URL1]: SINAIS(['Wheat,5,COMPRAR,1,2']),
    [URL2]: 'Item,STOK\nWheat,10\n',
  });
  await vigia._ciclo(true);
  estado.respostas[URL1] = new Error('HTTP 500');            // a que traz a Ação cai
  await vigia._ciclo(true);
  assert.equal(estado.ciclos.at(-1).ok, false);
  estado.respostas[URL1] = SINAIS(['Wheat,5,COMPRAR,1,2']);  // volta igual
  await vigia._ciclo(true);
  assert.deepEqual(estado.avisos, []);
});

test('página de login do Google e CSV sem linhas contam como falha', async () => {
  const { estado, vigia } = montar({ sheetUrl: URL1 }, { [URL1]: '<!DOCTYPE html><html>' });
  await vigia._ciclo(true);
  assert.equal(estado.ciclos.at(-1).ok, false);
  estado.respostas[URL1] = 'Item,Ação\n';
  await vigia._ciclo(true);
  assert.equal(estado.ciclos.at(-1).ok, false);
});

test('respeita o intervalo de cada tarefa; falha tenta de novo em ~1 min', async () => {
  const { estado, vigia } = montar({ sheetUrl: URL1, refreshMinutes: 5 }, { [URL1]: SINAIS(['Wheat,5,COMPRAR,1,2']) });
  await vigia._ciclo(false);
  assert.equal(estado.buscas.length, 1);
  estado.t += 60_000;
  await vigia._ciclo(false);
  assert.equal(estado.buscas.length, 1);                     // ainda não venceu (5 min)
  estado.t += 4 * 60_000;
  await vigia._ciclo(false);
  assert.equal(estado.buscas.length, 2);

  estado.respostas[URL1] = new Error('rede');
  estado.t += 5 * 60_000;
  await vigia._ciclo(false);                                 // falha
  assert.equal(estado.buscas.length, 3);
  estado.t += 61_000;
  await vigia._ciclo(false);                                 // repete em ~1 min, não em 5
  assert.equal(estado.buscas.length, 4);
});

test('notificações desligadas: não avisa, mas mantém a linha de base', async () => {
  const cfg = { sheetUrl: URL1, notifyEnabled: false };
  const { estado, vigia } = montar(cfg, { [URL1]: SINAIS(['Wheat,5,AGUARDAR,1,2']) });
  await vigia._ciclo(true);
  estado.respostas[URL1] = SINAIS(['Wheat,5,COMPRAR,1,2']);
  await vigia._ciclo(true);
  assert.deepEqual(estado.avisos, []);
  estado.cfg = { ...cfg, notifyEnabled: true };              // religou: o Wheat já estava na base
  await vigia._ciclo(true);
  assert.deepEqual(estado.avisos, []);
});

test('mosaico: duas listas na mesma planilha = 1 busca, 1 aviso por item', async () => {
  const cfg = {
    modoMosaico: true, planilhas: [{ id: 'p1', url: URL1 }],
    mosaico: { widgets: [{ id: 'a', tipo: 'sinais', planilha: 'p1', aba: '' }, { id: 'b', tipo: 'sinais', planilha: 'p1', aba: '' }] },
  };
  const { estado, vigia } = montar(cfg, { [URL1]: SINAIS(['Wheat,5,AGUARDAR,1,2']) });
  await vigia._ciclo(true);
  assert.equal(estado.buscas.length, 1);
  estado.respostas[URL1] = SINAIS(['Wheat,5,COMPRAR,1,2']);
  await vigia._ciclo(true);
  assert.deepEqual(estado.avisos, [['Wheat:buy']]);
});

test('iniciar() recomeça a linha de base; parar() desliga', async () => {
  const { estado, vigia } = montar({ sheetUrl: URL1 }, { [URL1]: SINAIS(['Wheat,5,COMPRAR,1,2']) });
  assert.equal(vigia.ativo, false);
  vigia.iniciar();
  assert.equal(vigia.ativo, true);
  await vigia._ciclo(true);
  vigia.parar();
  assert.equal(vigia.ativo, false);
  vigia.iniciar();                                           // nova vigília: Wheat vira base de novo
  await vigia._ciclo(true);
  assert.deepEqual(estado.avisos, []);
});

test('erro dentro do notificar não derruba o vigia', async () => {
  const estado = { cfg: { sheetUrl: URL1 }, csv: SINAIS(['Wheat,5,AGUARDAR,1,2']) };
  const vigia = criarVigia({
    buscarTexto: async () => estado.csv, obterConfig: () => estado.cfg,
    notificar: () => { throw new Error('sem suporte'); }, agendar: () => 1, cancelar: () => {},
  });
  await vigia._ciclo(true);
  estado.csv = SINAIS(['Wheat,5,COMPRAR,1,2']);
  await assert.doesNotReject(vigia._ciclo(true));
});
