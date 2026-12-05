const test = require('node:test');
const assert = require('node:assert/strict');
const Gr = require('../lib/graficos.js');

test('percentil: mesma conta do Google Sheets (interpolação linear)', () => {
  const v = [1, 2, 3, 4, 5];
  assert.equal(Gr.percentil(v, 0), 1);
  assert.equal(Gr.percentil(v, 100), 5);
  assert.equal(Gr.percentil(v, 50), 3);
  assert.equal(Gr.percentil(v, 25), 2);
  assert.equal(Gr.percentil([10, 20], 50), 15);
  assert.equal(Gr.percentil([], 50), null);
});

test('estatísticas ignoram null, NaN e texto (inclusive "" que isFinite aceitaria)', () => {
  assert.equal(Gr.media([2, null, 4, NaN, '', 'abc']), 3);
  assert.equal(Gr.mediana([1, null, 100, 3]), 3);
  assert.equal(Gr.media([null, undefined]), null);
});

test('escala: marcas redondas que cobrem min e max', () => {
  const e = Gr.escala(0, 97);
  assert.ok(e.min <= 0 && e.max >= 97);
  assert.ok(e.marcas.length >= 3 && e.marcas.length <= 9);
  assert.equal(e.marcas[0], e.min);
  assert.equal(e.marcas[e.marcas.length - 1], e.max);
});

test('escala: valores iguais, infinitos e faixa minúscula não quebram', () => {
  for (const [a, b] of [[5, 5], [0, 0], [-Infinity, Infinity], [NaN, 1], [1, 1 + 1e-12]]) {
    const e = Gr.escala(a, b);
    assert.ok(Number.isFinite(e.min) && Number.isFinite(e.max) && e.max > e.min, `${a},${b}`);
    assert.ok(e.marcas.length > 1 && e.marcas.length < 50, `${a},${b}`);
  }
});

test('fmtEixo: abreviações e sem "-0"', () => {
  assert.equal(Gr.fmtEixo(1500000), '1,5 mi');
  assert.equal(Gr.fmtEixo(25000), '25 mil');
  assert.equal(Gr.fmtEixo(0.5), '0,5');
  assert.equal(Gr.fmtEixo(-0), '0');
});

test('rotulosCurtos: período decide o formato', () => {
  assert.deepEqual(Gr.rotulosCurtos(['14/07/2026 09:30', '14/07/2026 11:00']), ['09:30', '11:00']);
  assert.deepEqual(Gr.rotulosCurtos(['2026-07-14', '2026-07-20']), ['14/07', '20/07']);
  assert.deepEqual(Gr.rotulosCurtos(['01/01/2024', '01/01/2026']), ['01/24', '01/26']);
  assert.equal(Gr.rotulosCurtos(['Wheat', 'Corn']), null);
  assert.equal(Gr.rotulosCurtos(['13/25/2026']), null); // mês inválido não é data
});
