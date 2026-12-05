const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../lib/grade.js');

const sobrepoe = (l) => l.some((a, i) => l.some((b, j) => i < j && G.colide(a, b)));

test('limitar: mantém dentro das 12 colunas e com tamanho mínimo', () => {
  assert.deepEqual(G.limitar({ id: 'a', x: 11, y: -3, w: 6, h: 0 }), { id: 'a', x: 6, y: 0, w: 6, h: 1 });
  assert.equal(G.limitar({ id: 'a', x: 0, y: 0, w: 99, h: 2 }).w, 12);
  assert.equal(G.limitar({ id: 'a', x: 0, y: 0, w: 1, h: 2 }).w, 2);
});

test('limitar: NaN/undefined/vazio viram valores válidos (widget não some)', () => {
  const r = G.limitar({ id: 'a', x: NaN, y: undefined, w: 'x', h: null });
  assert.ok([r.x, r.y, r.w, r.h].every(Number.isFinite));
  assert.ok(r.w >= G.LARG_MIN && r.h >= G.ALT_MIN);
});

test('ajustar: empurra quem está no caminho e nunca sobrepõe', () => {
  const layout = [
    { id: 'a', x: 0, y: 0, w: 6, h: 4 },
    { id: 'b', x: 6, y: 0, w: 6, h: 4 },
    { id: 'c', x: 0, y: 4, w: 12, h: 2 },
  ];
  const mexido = layout.map((i) => (i.id === 'a' ? { ...i, x: 3, w: 8 } : i));
  const r = G.ajustar(mexido, 'a');
  assert.ok(!sobrepoe(r));
  assert.deepEqual(r.map((i) => i.id), ['a', 'b', 'c']); // mesma ordem de entrada
  const a = r.find((i) => i.id === 'a');
  assert.equal(a.y, 0); // o que está sendo mexido manda
});

test('ajustar: gravidade tapa os buracos', () => {
  const r = G.ajustar([{ id: 'a', x: 0, y: 5, w: 4, h: 2 }, { id: 'b', x: 0, y: 20, w: 4, h: 2 }], null);
  assert.equal(r[0].y, 0);
  assert.equal(r[1].y, 2);
});

test('ajustar: layout vazio e item único', () => {
  assert.deepEqual(G.ajustar([], null), []);
  assert.equal(G.ajustar([{ id: 'a', x: 0, y: 9, w: 3, h: 3 }], 'a')[0].y, 0);
});

test('proximoLugar: primeiro espaço livre', () => {
  const layout = [{ id: 'a', x: 0, y: 0, w: 6, h: 4 }];
  assert.deepEqual(G.proximoLugar(layout, 6, 4), { x: 6, y: 0 });
  assert.deepEqual(G.proximoLugar(layout, 12, 2), { x: 0, y: 4 });
  assert.deepEqual(G.proximoLugar([], 6, 4), { x: 0, y: 0 });
});

test('alturaTotal', () => {
  assert.equal(G.alturaTotal([]), 0);
  assert.equal(G.alturaTotal([{ y: 2, h: 3 }, { y: 0, h: 1 }]), 5);
});
