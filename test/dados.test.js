const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../lib/dados.js');

test('CSV: aspas, vírgula e quebra de linha dentro do campo, aspas escapadas', () => {
  const m = D.parseCSV('a,b,c\n"x,1","y""z","l1\nl2"\n');
  assert.deepEqual(m, [['a', 'b', 'c'], ['x,1', 'y"z', 'l1\nl2']]);
});

test('CSV: CRLF, BOM, linha em branco e última linha sem quebra', () => {
  assert.deepEqual(D.parseCSV('﻿a,b\r\n1,2\r\n\r\n3,4'), [['a', 'b'], ['1', '2'], ['3', '4']]);
});

test('CSV: aspas no meio de um campo sem aspas são texto (5" pipe)', () => {
  assert.deepEqual(D.parseCSV('5" pipe,3\n'), [['5" pipe', '3']]);
});

test('CSV: campo final vazio e entrada vazia', () => {
  assert.deepEqual(D.parseCSV('a,b,\n'), [['a', 'b', '']]);
  assert.deepEqual(D.parseCSV(''), []);
  assert.deepEqual(D.parseCSV(undefined), []);
});

test('csvParaObjetos: cabeçalho repetido vale o primeiro; coluna sem nome some', () => {
  const o = D.csvParaObjetos('Item,Valor,Valor,\nWheat,1,2,x\n');
  assert.deepEqual(o, [{ Item: 'Wheat', Valor: '1' }]);
});

test('assinatura: muda com o conteúdo e é estável', () => {
  assert.equal(D.assinatura('abc'), D.assinatura('abc'));
  assert.notEqual(D.assinatura('abc'), D.assinatura('abd'));
  assert.notEqual(D.assinatura(''), D.assinatura(' '));
});

test('normalizarChave: acento, caixa e espaços', () => {
  assert.equal(D.normalizarChave(' Ação '), 'acao');
  assert.equal(D.normalizarChave('ROI PREV %'), 'roi_prev_%');
  assert.equal(D.normalizarChave('ROI_Prev_%'), 'roi_prev_%');
});

test('normalizarRegistro: apelidos das duas planilhas e campo ausente = undefined', () => {
  const hoje = D.normalizarRegistro({ Item: 'Wheat', 'ROI_Prev_%': '5,5', 'Ação': 'COMPRAR', Alvo_Entrada: '0,1', 'Alvo_Saída': '0,2', Origem: 'Revenda' });
  assert.equal(hoje.item, 'Wheat');
  assert.equal(hoje.roi, '5,5');
  assert.equal(hoje.acaoTexto, 'COMPRAR');
  assert.equal(hoje.entrada, '0,1');
  assert.equal(hoje.preco, undefined);
  assert.equal(hoje.stok, undefined);
  const ia = D.normalizarRegistro({ ITEM: 'Corn', 'ROI PREV %': '1', 'DECISÃO': 'VENDER', 'PREÇO': '3', 'ENTRADA': '4', 'SAÍDA': '5', STOK: '', ALOC: '2' });
  assert.equal(ia.item, 'Corn');
  assert.equal(ia.preco, '3');
  assert.equal(ia.stok, ''); // existe e está em branco
  assert.equal(ia.aloc, '2');
});

test('normalizarRegistro: colunas extras por nome normalizado', () => {
  const r = D.normalizarRegistro({ Item: 'x', 'ALOCAÇÃO': '7' }, [{ coluna: 'alocacao' }, { coluna: 'nao existe' }]);
  assert.equal(r.extras.alocacao, '7');
  assert.equal(r.extras['nao existe'], undefined);
});

test('mesclarFontes: principal manda, secundário completa, itens de um lado só entram', () => {
  const p = [{ item: 'Wheat', roi: '5', acaoTexto: 'COMPRAR', stok: '', extras: { a: '1' } }, { item: 'So P', roi: '1', acaoTexto: '', extras: {} }];
  const s = [{ item: 'wheat', roi: '99', acaoTexto: 'VENDER', stok: '10', extras: { a: '2', b: '3' } }, { item: 'So S', roi: '2', acaoTexto: '', extras: {} }];
  const m = D.mesclarFontes(p, s);
  const w = m.find((x) => x.item === 'Wheat');
  assert.equal(w.roi, '5');            // principal manda
  assert.equal(w.acaoTexto, 'COMPRAR');
  assert.equal(w.stok, '10');          // principal em branco: secundário completa
  assert.deepEqual(w.extras, { a: '1', b: '3' });
  assert.equal(m.length, 3);
});

test('mesclarFontes: duplicata na mesma fonte mantém a primeira', () => {
  const m = D.mesclarFontes([{ item: 'A', roi: '1', extras: {} }, { item: 'a', roi: '2', extras: {} }], []);
  assert.equal(m.length, 1);
  assert.equal(m[0].roi, '1');
});

test('limparNumero: pt-BR, en-US, milhar, expoente, moeda, lixo', () => {
  const casos = [
    ['0,0001', 0.0001], ['1.234,56', 1234.56], ['1,234.56', 1234.56], ['1.234.567', 1234567],
    ['1,234,567', 1234567], ['-3,5', -3.5], ['22,5%', 22.5], ['R$ 1,5', 1.5], ['1E-07', 1e-7],
    ['1,5E-07', 1.5e-7], ['', 0], [null, 0], [undefined, 0], ['abc', 0], ['Wheat5', 0], ['5', 5], ['1.5', 1.5],
  ];
  for (const [entrada, esperado] of casos) assert.equal(D.limparNumero(entrada), esperado, String(entrada));
});

test('ehNumerico: números sim; datas, versões e texto não', () => {
  for (const s of ['1', '-3,5', '22,5%', '1.234,56', '1,234.56', '0,0001', '.5', '1E-07', '+4']) assert.equal(D.ehNumerico(s), true, s);
  for (const s of ['', '-', ',', 'EVITAR', '14.11.2026', '1.2.3', '2026-11-14', '12/05', 'R$ 1', undefined, null]) assert.equal(D.ehNumerico(s), false, String(s));
});

test('casasDoTexto: casas da própria planilha', () => {
  const casos = [['0,0001', 4], ['120', 0], ['1.234,56', 2], ['1,234.56', 2], ['1.234.567', 0], ['1E-07', 7], ['12,5%', 1]];
  for (const [t, n] of casos) assert.equal(D.casasDoTexto(t), n, t);
});

test('formatação: fmtNumero, fmtAuto, fmtPct', () => {
  assert.equal(D.fmtNumero(1234.5, 2), '1.234,50');
  assert.equal(D.fmtNumero(1, 99), D.fmtNumero(1, 20)); // casas fora do limite não lançam
  assert.equal(D.fmtAuto('0,0003', 2), '0,0003');
  assert.equal(D.fmtAuto('120', 2), '120,00');
  assert.equal(D.fmtPct(3.25), '+3,3%');
  assert.equal(D.fmtPct(-2), '-2,0%');
  assert.equal(D.fmtPct(-0.04), '0,0%'); // sem "-0,0%"
});

test('casasDaColuna: padrão 4, auto e inválidos', () => {
  assert.equal(D.casasDaColuna(undefined), 4);
  assert.equal(D.casasDaColuna({}), 4);
  assert.equal(D.casasDaColuna({ casas: 'auto' }), 'auto');
  assert.equal(D.casasDaColuna({ casas: 2 }), 2);
  assert.equal(D.casasDaColuna({ casas: 99 }), 4);
});

test('numeroDe/fmtCelula (mosaico): "1.200" é mil e duzentos', () => {
  assert.equal(D.numeroDe('1.200'), 1200);
  assert.equal(D.numeroDe('0,5'), 0.5);
  assert.equal(D.numeroDe('0.010'), 0.01);   // zero à esquerda: decimal, não milhar
  assert.equal(D.casasDoBruto('0.010'), 3);
  assert.equal(D.fmtCelula('1.200', 'auto'), '1.200');
  assert.equal(D.fmtCelula('0,5', 'auto'), '0,5');
  assert.equal(D.fmtCelula('1200', 2, true), '1.200');     // inteiro continua inteiro
  assert.equal(D.fmtCelula('1200', 2, false), '1.200,00');
  assert.equal(D.fmtCelula('12,5%', 'auto'), '12,5%');
  assert.equal(D.fmtCelula('EVITAR', 2), 'EVITAR');
  assert.equal(D.fmtCelula('14.11.2026', 2), '14.11.2026'); // data não vira número
});

test('classificarAcao: nomenclatura do bot', () => {
  assert.deepEqual(D.classificarAcao('COMPRAR'), { tipo: 'buy', alerta: null });
  assert.equal(D.classificarAcao('COMPRAR (QUEDA 24h)').alerta, 'queda 24h');
  assert.equal(D.classificarAcao('VENDER - Stop Loss').alerta, 'stop loss');
  assert.equal(D.classificarAcao('VENDER - Lucro Disponível').alerta, 'lucro disponível');
  assert.equal(D.classificarAcao('VENDER - Lucro Disponivel').alerta, 'lucro disponível'); // sem acento também
  assert.equal(D.classificarAcao('VETADA').rotulo, 'vetado');
  assert.equal(D.classificarAcao('PERTO DA SAÍDA').rotulo, 'perto da saída');
  assert.equal(D.classificarAcao('PERTO DA SAIDA').rotulo, 'perto da saída');
  assert.equal(D.classificarAcao('Prejuízo').rotulo, 'em prejuízo');
  assert.equal(D.classificarAcao('').rotulo, 'sem dado');
  assert.equal(D.classificarAcao('AGUARDAR').rotulo, 'aguardando');
});

test('classificarAcao: "evitar comprar" em minúscula NÃO vira sinal de compra', () => {
  assert.equal(D.classificarAcao('evitar comprar').tipo, 'other');
});

test('filtrarEOrdenarSinais: compras por ROI maior, vendas por ROI mais negativo, resto por último', () => {
  const mk = (item, roi, acao) => ({ registro: { item, roi, acaoTexto: acao }, cls: D.classificarAcao(acao) });
  const lista = [mk('c1', '2', 'COMPRAR'), mk('v1', '-1', 'VENDER'), mk('c2', '9', 'COMPRAR'), mk('v2', '-8', 'VENDER'), mk('o', '50', 'AGUARDAR')];
  assert.deepEqual(D.filtrarEOrdenarSinais(lista, false).map((x) => x.registro.item), ['c2', 'c1', 'v2', 'v1']);
  assert.deepEqual(D.filtrarEOrdenarSinais(lista, true).map((x) => x.registro.item), ['c2', 'c1', 'v2', 'v1', 'o']);
  assert.deepEqual(lista.map((x) => x.registro.item), ['c1', 'v1', 'c2', 'v2', 'o']); // não altera a entrada
});

test('novosSinais / estadoDosItens: só o que MUDOU para comprar/vender', () => {
  const mk = (item, acao) => ({ registro: { item, acaoTexto: acao }, cls: D.classificarAcao(acao) });
  const antes = D.estadoDosItens([mk('A', 'COMPRAR'), mk('B', 'AGUARDAR'), mk('C', 'VENDER')]);
  const agora = [mk('A', 'COMPRAR'), mk('B', 'COMPRAR'), mk('C', 'COMPRAR'), mk('D', 'VENDER'), mk('E', 'AGUARDAR')];
  assert.deepEqual(D.novosSinais(agora, antes).map((x) => x.registro.item), ['B', 'C', 'D']);
});

test('descreverSinais: até 3 separadas, mais que isso vira um resumo', () => {
  const mk = (item, acao, roi) => ({ registro: { item, roi, entrada: '0,5', saida: '0,6' }, cls: D.classificarAcao(acao) });
  const um = D.descreverSinais([mk('Wheat', 'COMPRAR (QUEDA 24h)', '8')]);
  assert.equal(um.length, 1);
  assert.equal(um[0].titulo, '🟢 COMPRAR — Wheat');
  assert.equal(um[0].corpo, 'ROI +8,0% · Entrada 0,5000 · queda 24h');
  assert.equal(um[0].tag, 'sfl-wheat-buy');
  assert.equal(D.descreverSinais([mk('Corn', 'VENDER', '-2')])[0].corpo, 'ROI -2,0% · Saída 0,6000');
  const muitos = D.descreverSinais(['A', 'B', 'C', 'D', 'E', 'F'].map((n) => mk(n, 'COMPRAR', '1')));
  assert.equal(muitos.length, 1);
  assert.equal(muitos[0].titulo, '🔔 6 novos sinais');
  assert.match(muitos[0].corpo, /…$/);
  assert.deepEqual(D.descreverSinais([]), []);
});
