// lib/planilha.js — lógica pura (sem DOM, sem rede) para falar com o Google
// Sheets: montar o link de CSV de uma aba, entender intervalos ("B2:F20",
// "C5", "B:D", "2:10") e recortar uma tabela. Roda na janela e no Node
// (os testes usam o mesmo arquivo).
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Planilha = fabrica();
})(this, function () {
  'use strict';

  // "A" -> 0, "Z" -> 25, "AA" -> 26
  function colParaIndice(letras) {
    let n = 0;
    for (const ch of String(letras).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  function indiceParaCol(indice) {
    let n = indice + 1;
    let s = '';
    while (n > 0) {
      const resto = (n - 1) % 26;
      s = String.fromCharCode(65 + resto) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  // Uma ponta do intervalo: "B2" | "B" | "2" | "" -> { c, r } (null = aberto).
  function parseCanto(txt) {
    const m = /^([A-Za-z]{1,3})?(\d{1,7})?$/.exec(txt);
    if (!m || (m[1] === undefined && m[2] === undefined)) return null;
    return {
      c: m[1] !== undefined ? colParaIndice(m[1]) : null,
      r: m[2] !== undefined ? parseInt(m[2], 10) - 1 : null,
    };
  }

  // "" (tudo) | "C5" | "B2:F20" | "B:D" | "2:10" | "B2:F" (até o fim)
  function parseIntervalo(texto) {
    const t = String(texto || '').replace(/[\s$]/g, '');
    if (t === '') return { ok: true, c1: null, r1: null, c2: null, r2: null, tudo: true };
    const partes = t.split(':');
    if (partes.length > 2) return { ok: false, erro: 'Intervalo inválido. Exemplos: B2:F20, C5, B:D.' };
    const a = parseCanto(partes[0]);
    const b = partes.length === 2 ? parseCanto(partes[1]) : a;
    if (!a || !b) return { ok: false, erro: 'Intervalo inválido. Exemplos: B2:F20, C5, B:D.' };
    if (a.r !== null && a.r < 0) return { ok: false, erro: 'As linhas começam em 1.' };
    if (b.r !== null && b.r < 0) return { ok: false, erro: 'As linhas começam em 1.' };
    const r = {
      ok: true,
      c1: a.c, r1: a.r,
      c2: partes.length === 2 ? b.c : a.c,
      r2: partes.length === 2 ? b.r : a.r,
      tudo: false,
    };
    // "B2:F" -> coluna final sem linha = até o fim; "B:D" -> colunas inteiras
    // normaliza ordem invertida ("F20:B2")
    if (r.c1 !== null && r.c2 !== null && r.c1 > r.c2) [r.c1, r.c2] = [r.c2, r.c1];
    if (r.r1 !== null && r.r2 !== null && r.r1 > r.r2) [r.r1, r.r2] = [r.r2, r.r1];
    return r;
  }

  function larguraDe(matriz) {
    return matriz.reduce((m, l) => Math.max(m, l.length), 0);
  }

  // Recorta a matriz (linhas x colunas de texto). Linhas curtas são
  // completadas com '' pra ficarem retangulares.
  function fatiar(matriz, intervalo) {
    const larg = larguraDe(matriz);
    if (!intervalo || intervalo.tudo) {
      return matriz.map((l) => Array.from({ length: larg }, (_, i) => (l[i] !== undefined ? l[i] : '')));
    }
    const c1 = intervalo.c1 === null ? 0 : intervalo.c1;
    const c2 = intervalo.c2 === null ? larg - 1 : intervalo.c2;
    const r1 = intervalo.r1 === null ? 0 : intervalo.r1;
    const r2 = intervalo.r2 === null ? matriz.length - 1 : Math.min(intervalo.r2, matriz.length - 1);
    const saida = [];
    for (let r = r1; r <= r2; r++) {
      const l = matriz[r] || [];
      const nova = [];
      for (let c = c1; c <= c2; c++) nova.push(l[c] !== undefined ? l[c] : '');
      saida.push(nova);
    }
    return saida;
  }

  // Descreve o intervalo de volta, pra mostrar na tela ("B2:F20").
  function descreverIntervalo(i) {
    if (!i || i.tudo) return 'tudo';
    const canto = (c, r) => (c === null ? '' : indiceParaCol(c)) + (r === null ? '' : String(r + 1));
    const a = canto(i.c1, i.r1);
    const b = canto(i.c2, i.r2);
    return a === b ? a : a + ':' + b;
  }

  // O Google devolve uma página de login em HTML (status 200!) quando a
  // planilha não está compartilhada — isso não é CSV.
  function pareceHtml(texto) {
    return /^\s*(<!doctype html|<html|<head|<body)/i.test(String(texto || '').slice(0, 200));
  }

  // Monta o link do CSV de uma aba a partir do link que a pessoa colou.
  //   - link normal de compartilhamento (.../d/ID/edit): usa export (número
  //     da aba = gid) ou gviz (nome da aba).
  //   - link "Publicar na Web" (.../d/e/ID/pub...): só aceita o número da aba.
  //   - qualquer outro link (não Google): usado como veio.
  function resolverUrl(link, aba) {
    link = String(link || '').trim();
    aba = String(aba || '').trim();
    if (!link) return { ok: false, erro: 'Planilha sem link.' };
    let u;
    try { u = new URL(link); } catch (e) { return { ok: false, erro: 'Link inválido.' }; }
    if (!/(^|\.)google\.com$/.test(u.hostname) || !u.pathname.startsWith('/spreadsheets/')) {
      return { ok: true, url: link };
    }
    // Link copiado com várias contas Google logadas traz /u/0/ ou /u/1/:
    // "/spreadsheets/u/1/d/ID/edit" é o mesmo que "/spreadsheets/d/ID/edit".
    const caminho = u.pathname.replace(/^\/spreadsheets\/u\/\d+\//, '/spreadsheets/');
    const hashGid = /[#&?]gid=(\d+)/.exec(u.hash);
    const gidLink = u.searchParams.get('gid') || (hashGid ? hashGid[1] : '');
    const numerica = /^\d+$/.test(aba);

    const pub = /^\/spreadsheets\/d\/e\/([^/]+)/.exec(caminho);
    const pubAntigo = /^\/spreadsheets\/d\/([^/]+)\/pub\/?$/.exec(caminho);
    if (pub || pubAntigo) {
      const base = pub
        ? 'https://docs.google.com/spreadsheets/d/e/' + pub[1] + '/pub'
        : 'https://docs.google.com/spreadsheets/d/' + pubAntigo[1] + '/pub';
      if (aba && !numerica) {
        return { ok: false, erro: 'Link publicado só aceita a aba pelo número (gid, o número depois de "gid=" na barra de endereço). Ou cole o link normal da planilha para usar o nome da aba.' };
      }
      const gid = aba || u.searchParams.get('gid') || '';
      return { ok: true, url: base + '?' + (gid ? 'gid=' + gid + '&single=true&' : '') + 'output=csv' };
    }

    const d = /^\/spreadsheets\/d\/([^/]+)/.exec(caminho);
    // aceita o link com ou sem "/edit" no fim (".../d/ID" também é link de planilha)
    if (d && /^(\/(edit|view|preview|htmlview|copy)?\/?)?$/.test(caminho.slice(('/spreadsheets/d/' + d[1]).length))) {
      const base = 'https://docs.google.com/spreadsheets/d/' + d[1];
      if (aba && !numerica) {
        return { ok: true, url: base + '/gviz/tq?tqx=out:csv&sheet=' + encodeURIComponent(aba) };
      }
      const gid = aba || gidLink;
      return { ok: true, url: base + '/export?format=csv' + (gid ? '&gid=' + gid : '') };
    }
    return { ok: true, url: link }; // já é um link de export/gviz/etc.
  }

  // Chave de cache: mesma planilha + mesma aba = uma busca só por ciclo.
  function chaveBusca(link, aba) {
    return String(link || '').trim() + '||' + String(aba || '').trim().toLowerCase();
  }

  return { colParaIndice, indiceParaCol, parseIntervalo, fatiar, descreverIntervalo, pareceHtml, resolverUrl, chaveBusca };
});
