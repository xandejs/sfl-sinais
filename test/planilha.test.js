const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/planilha.js');

test('colunas: letra <-> índice', () => {
  assert.equal(P.colParaIndice('A'), 0);
  assert.equal(P.colParaIndice('z'), 25);
  assert.equal(P.colParaIndice('AA'), 26);
  assert.equal(P.indiceParaCol(0), 'A');
  assert.equal(P.indiceParaCol(26), 'AA');
  assert.equal(P.indiceParaCol(P.colParaIndice('AAU')), 'AAU');
});

test('intervalos: formas aceitas', () => {
  assert.deepEqual(P.parseIntervalo('').tudo, true);
  const a = P.parseIntervalo('B2:F20');
  assert.deepEqual([a.c1, a.r1, a.c2, a.r2], [1, 1, 5, 19]);
  const c = P.parseIntervalo('C5');
  assert.deepEqual([c.c1, c.r1, c.c2, c.r2], [2, 4, 2, 4]);
  const col = P.parseIntervalo('B:D');
  assert.deepEqual([col.c1, col.r1, col.c2, col.r2], [1, null, 3, null]);
  const lin = P.parseIntervalo('2:10');
  assert.deepEqual([lin.c1, lin.r1, lin.c2, lin.r2], [null, 1, null, 9]);
  const aberto = P.parseIntervalo('A2:F');
  assert.deepEqual([aberto.c2, aberto.r2], [5, null]);
  const inv = P.parseIntervalo('F20:B2');
  assert.deepEqual([inv.c1, inv.r1, inv.c2, inv.r2], [1, 1, 5, 19]);
});

test('intervalos: inválidos', () => {
  assert.equal(P.parseIntervalo('A1:B2:C3').ok, false);
  assert.equal(P.parseIntervalo('B0').ok, false);
  assert.equal(P.parseIntervalo('1A').ok, false);
  assert.equal(P.parseIntervalo('$B$2:$F$20').ok, true); // $ é ignorado
});

test('fatiar: recorta e completa linhas curtas', () => {
  const m = [['a', 'b', 'c'], ['d'], ['e', 'f', 'g']];
  assert.deepEqual(P.fatiar(m, P.parseIntervalo('B1:C2')), [['b', 'c'], ['', '']]);
  assert.deepEqual(P.fatiar(m, P.parseIntervalo('')), [['a', 'b', 'c'], ['d', '', ''], ['e', 'f', 'g']]);
  assert.deepEqual(P.fatiar(m, P.parseIntervalo('A9:B10')), []);
  assert.deepEqual(P.fatiar(m, P.parseIntervalo('A2:A')), [['d'], ['e']]);
});

test('descreverIntervalo', () => {
  assert.equal(P.descreverIntervalo(P.parseIntervalo('b2:f20')), 'B2:F20');
  assert.equal(P.descreverIntervalo(P.parseIntervalo('c5')), 'C5');
  assert.equal(P.descreverIntervalo(P.parseIntervalo('')), 'tudo');
});

test('pareceHtml', () => {
  assert.equal(P.pareceHtml('<!DOCTYPE html><html>'), true);
  assert.equal(P.pareceHtml('  <html lang="pt">'), true);
  assert.equal(P.pareceHtml('Item,ROI\nWheat,1'), false);
});

test('resolverUrl: link de edição por gid, por nome e sem aba', () => {
  const base = 'https://docs.google.com/spreadsheets/d/ABC123/edit#gid=77';
  assert.equal(P.resolverUrl(base, '').url, 'https://docs.google.com/spreadsheets/d/ABC123/export?format=csv&gid=77');
  assert.equal(P.resolverUrl(base, '5').url, 'https://docs.google.com/spreadsheets/d/ABC123/export?format=csv&gid=5');
  assert.equal(P.resolverUrl(base, 'Sinais IA').url, 'https://docs.google.com/spreadsheets/d/ABC123/gviz/tq?tqx=out:csv&sheet=Sinais%20IA');
  assert.equal(P.resolverUrl('https://docs.google.com/spreadsheets/d/ABC123/edit?gid=9', '').url, 'https://docs.google.com/spreadsheets/d/ABC123/export?format=csv&gid=9');
});

test('resolverUrl: link sem /edit no fim também é planilha', () => {
  assert.equal(P.resolverUrl('https://docs.google.com/spreadsheets/d/ABC123', '').url, 'https://docs.google.com/spreadsheets/d/ABC123/export?format=csv');
  assert.equal(P.resolverUrl('https://docs.google.com/spreadsheets/d/ABC123/', '').url, 'https://docs.google.com/spreadsheets/d/ABC123/export?format=csv');
});

test('resolverUrl: link com várias contas (/u/1/) é entendido', () => {
  const r = P.resolverUrl('https://docs.google.com/spreadsheets/u/1/d/ABC123/edit#gid=3', '');
  assert.equal(r.url, 'https://docs.google.com/spreadsheets/d/ABC123/export?format=csv&gid=3');
});

test('resolverUrl: "Publicar na Web" só aceita aba numérica', () => {
  const pub = 'https://docs.google.com/spreadsheets/d/e/2PACX-xyz/pub?output=csv';
  assert.equal(P.resolverUrl(pub, '12').url, 'https://docs.google.com/spreadsheets/d/e/2PACX-xyz/pub?gid=12&single=true&output=csv');
  assert.equal(P.resolverUrl(pub, '').url, 'https://docs.google.com/spreadsheets/d/e/2PACX-xyz/pub?output=csv');
  assert.equal(P.resolverUrl(pub, 'Sinais').ok, false);
});

test('resolverUrl: vazios, inválidos e links que não são do Google', () => {
  assert.equal(P.resolverUrl('', '').ok, false);
  assert.equal(P.resolverUrl('isto não é link', '').ok, false);
  assert.equal(P.resolverUrl('https://exemplo.com/dados.csv', '3').url, 'https://exemplo.com/dados.csv');
  assert.equal(P.resolverUrl('https://docs.google.com/spreadsheets/d/ABC/export?format=csv&gid=4', '').url, 'https://docs.google.com/spreadsheets/d/ABC/export?format=csv&gid=4');
});

test('chaveBusca: mesma planilha+aba = mesma chave', () => {
  assert.equal(P.chaveBusca(' x ', ' Sinais '), P.chaveBusca('x', 'sinais'));
});
