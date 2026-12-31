// lib/meta.js — conta do widget "Meta" (barra de progresso): quanto do alvo
// já foi alcançado. Sem DOM, roda no navegador e no Node.
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Meta = fabrica();
})(this, function () {
  'use strict';

  const finito = (n) => typeof n === 'number' && Number.isFinite(n);

  // saldo = quanto a pessoa tem; meta = quanto precisa chegar a ter.
  //   pct    : percentual de verdade (pode passar de 100)
  //   barra  : percentual da barra, preso entre 0 e 100
  //   faltam : o que falta (0 se já alcançou)   sobra : o que passou da meta
  function progresso(saldo, meta) {
    if (!finito(saldo)) return { ok: false, erro: 'O saldo não é um número.' };
    if (!finito(meta)) return { ok: false, erro: 'A meta não é um número.' };
    if (meta <= 0) return { ok: false, erro: 'A meta precisa ser maior que zero.' };
    const pct = (saldo / meta) * 100;
    return {
      ok: true,
      saldo, meta, pct,
      barra: Math.max(0, Math.min(100, pct)),
      faltam: Math.max(0, meta - saldo),
      sobra: Math.max(0, saldo - meta),
      alcancou: saldo >= meta,
    };
  }

  // Casas decimais para mostrar saldo, meta e "faltam" juntos: as da planilha
  // quando 'auto' (a maior entre os números), senão as escolhidas (0 a 8).
  function casasParaMostrar(escolha, doSaldo, daMeta) {
    if (escolha === 'auto' || escolha === undefined || escolha === null || escolha === '') {
      return Math.max(0, Math.min(8, Math.max(Number(doSaldo) || 0, Number(daMeta) || 0)));
    }
    const n = Number(escolha);
    return Number.isInteger(n) ? Math.max(0, Math.min(8, n)) : 0;
  }

  // Nomes distintos (sem repetir, na ordem da lista) de uma coluna — para
  // sugerir os itens ao escolher "o NFT da lista".
  function nomesDistintos(valores) {
    const vistos = new Set();
    const saida = [];
    valores.forEach((v) => {
      const t = String(v === undefined || v === null ? '' : v).trim();
      const chave = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (t === '' || vistos.has(chave)) return;
      vistos.add(chave);
      saida.push(t);
    });
    return saida;
  }

  return { progresso, casasParaMostrar, nomesDistintos };
});
