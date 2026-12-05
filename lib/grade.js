// lib/grade.js — motor da grade do mosaico (sem DOM). Colunas fixas; as
// linhas crescem pra baixo. Cada item: { id, x, y, w, h } em células.
// Mover/esticar um widget empurra os que estiverem no caminho pra baixo, e
// no fim tudo "sobe" para tapar buracos (como num quadro de avisos).
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Grade = fabrica();
})(this, function () {
  'use strict';

  const COLUNAS = 12;
  const LARG_MIN = 2;
  const ALT_MIN = 1;

  function colide(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }

  // número finito ou o padrão (um NaN/undefined num layout salvo contaminaria
  // todas as contas seguintes e o widget sumiria da tela)
  const fin = (v, padrao) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : padrao);

  function limitar(item) {
    const w = Math.min(COLUNAS, Math.max(LARG_MIN, Math.round(fin(item.w, LARG_MIN))));
    const h = Math.max(ALT_MIN, Math.round(fin(item.h, ALT_MIN)));
    const x = Math.min(COLUNAS - w, Math.max(0, Math.round(fin(item.x, 0))));
    const y = Math.max(0, Math.round(fin(item.y, 0)));
    return { ...item, x, y, w, h };
  }

  function ordenar(lista) {
    return lista.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  }

  // Resolve colisões e compacta. `fixoId` = o item que a pessoa está
  // mexendo: ele manda (os outros se ajeitam em volta). Sem fixoId só compacta.
  function ajustar(layout, fixoId) {
    const itens = layout.map((i) => limitar(i));
    const colocados = [];
    const fixo = itens.find((i) => i.id === fixoId);
    if (fixo) colocados.push(fixo);

    ordenar(itens.filter((i) => i.id !== fixoId)).forEach((item) => {
      let atual = { ...item };
      let bateu = colocados.find((c) => colide(atual, c));
      while (bateu) {
        atual.y = bateu.y + bateu.h;
        bateu = colocados.find((c) => colide(atual, c));
      }
      colocados.push(atual);
    });

    // gravidade: sobe cada item enquanto couber (o fixo também)
    const finais = [];
    ordenar(colocados).forEach((item) => {
      let atual = { ...item };
      while (atual.y > 0 && !finais.some((c) => colide({ ...atual, y: atual.y - 1 }, c))) atual.y -= 1;
      finais.push(atual);
    });

    // devolve na mesma ordem de entrada
    const porId = new Map(finais.map((f) => [f.id, f]));
    return layout.map((orig) => porId.get(orig.id));
  }

  // Primeiro lugar livre (varrendo de cima pra baixo) para um item w x h.
  function proximoLugar(layout, w, h) {
    w = Math.min(COLUNAS, Math.max(LARG_MIN, fin(w, LARG_MIN)));
    h = Math.max(ALT_MIN, fin(h, ALT_MIN));
    for (let y = 0; y < 1000; y++) {
      for (let x = 0; x + w <= COLUNAS; x++) {
        const cand = { x, y, w, h };
        if (!layout.some((i) => colide(cand, i))) return { x, y };
      }
    }
    return { x: 0, y: layout.reduce((m, i) => Math.max(m, i.y + i.h), 0) };
  }

  function alturaTotal(layout) {
    return layout.reduce((m, i) => Math.max(m, i.y + i.h), 0);
  }

  return { COLUNAS, LARG_MIN, ALT_MIN, colide, limitar, ajustar, proximoLugar, alturaTotal };
});
