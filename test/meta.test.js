'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Meta = require('../lib/meta.js');

test('progresso: meio caminho, completo e passou da meta', () => {
  const a = Meta.progresso(250, 1000);
  assert.strictEqual(a.ok, true);
  assert.strictEqual(a.pct, 25);
  assert.strictEqual(a.barra, 25);
  assert.strictEqual(a.faltam, 750);
  assert.strictEqual(a.alcancou, false);

  const b = Meta.progresso(1000, 1000);
  assert.strictEqual(b.alcancou, true);
  assert.strictEqual(b.faltam, 0);

  const c = Meta.progresso(1500, 1000);
  assert.strictEqual(c.pct, 150);
  assert.strictEqual(c.barra, 100);      // a barra não passa do fim
  assert.strictEqual(c.sobra, 500);
  assert.strictEqual(c.faltam, 0);
});

test('progresso: saldo zero ou negativo não quebra a barra', () => {
  assert.strictEqual(Meta.progresso(0, 10).barra, 0);
  const n = Meta.progresso(-5, 10);
  assert.strictEqual(n.barra, 0);
  assert.strictEqual(n.pct, -50);
  assert.strictEqual(n.faltam, 15);
});

test('progresso: entradas inválidas viram mensagem, não NaN na tela', () => {
  assert.strictEqual(Meta.progresso(NaN, 10).ok, false);
  assert.strictEqual(Meta.progresso(5, NaN).ok, false);
  assert.strictEqual(Meta.progresso('5', 10).ok, false);
  assert.strictEqual(Meta.progresso(5, 0).ok, false);
  assert.match(Meta.progresso(5, -3).erro, /maior que zero/);
  assert.strictEqual(Meta.progresso(Infinity, 10).ok, false);
});

test('casasParaMostrar: auto usa a maior das casas da planilha; fixo é limitado a 0..8', () => {
  assert.strictEqual(Meta.casasParaMostrar('auto', 0, 2), 2);
  assert.strictEqual(Meta.casasParaMostrar('auto', 4, 1), 4);
  assert.strictEqual(Meta.casasParaMostrar(undefined, 3, 0), 3);
  assert.strictEqual(Meta.casasParaMostrar('2', 0, 5), 2);
  assert.strictEqual(Meta.casasParaMostrar(0, 5, 5), 0);
  assert.strictEqual(Meta.casasParaMostrar(99, 0, 0), 8);
  assert.strictEqual(Meta.casasParaMostrar('abc', 0, 0), 0);
});

test('nomesDistintos: tira vazios e repetidos (sem acento/maiúscula), mantém a ordem', () => {
  assert.deepStrictEqual(
    Meta.nomesDistintos(['Sunflower', ' ', 'sunflower', 'Ação', 'ACAO', 'Gold', null, undefined, 'Gold ']),
    ['Sunflower', 'Ação', 'Gold']);
});
