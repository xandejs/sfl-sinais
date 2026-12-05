// lib/graficos.js — gráficos de linha e de barras em SVG puro (sem
// biblioteca, funciona offline). Dados: { rotulos: [...], series: [{ nome,
// valores: [numero|null] }] }. Desenha dentro de `alvo`, no tamanho dele.
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Graficos = fabrica();
})(this, function () {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const CORES = ['var(--gold)', 'var(--buy)', '#6fb3e8', 'var(--sell)', '#b48ee0', '#e0a36f', '#7fd6c8', '#d98fbf'];

  function svg(nome, atributos, filhos) {
    const e = document.createElementNS(NS, nome);
    Object.keys(atributos || {}).forEach((k) => e.setAttribute(k, atributos[k]));
    (filhos || []).forEach((f) => e.appendChild(typeof f === 'string' ? document.createTextNode(f) : f));
    return e;
  }

  // Números "bonitos" para os eixos: 1.234.567 -> 1,23 mi; 0,00012 mantém.
  function fmtEixo(v) {
    v = v + 0; // -0 -> 0 (senão o eixo mostrava "-0")
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' bi';
    if (a >= 1e6) return (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' mi';
    if (a >= 1e4) return (v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil';
    const casas = a === 0 ? 0 : a >= 100 ? 0 : a >= 1 ? 2 : Math.min(8, Math.max(2, 2 - Math.floor(Math.log10(a))));
    return v.toLocaleString('pt-BR', { maximumFractionDigits: casas });
  }

  function fmtValor(v, casas) {
    if (casas === 'auto' || casas === undefined || casas === null) {
      return v.toLocaleString('pt-BR', { maximumFractionDigits: 8 });
    }
    return v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  }

  // Escala "redonda": 4-5 marcas entre min e max.
  function escala(min, max) {
    if (!isFinite(min) || !isFinite(max)) return { min: 0, max: 1, passo: 0.25, marcas: [0, 0.25, 0.5, 0.75, 1] };
    if (min === max) { const d = Math.abs(min) || 1; min -= d / 2; max += d / 2; }
    const bruto = (max - min) / 4;
    if (!(bruto > 0)) return { min: 0, max: 1, passo: 0.25, marcas: [0, 0.25, 0.5, 0.75, 1] };
    const exp = Math.floor(Math.log10(bruto));
    const base = bruto / Math.pow(10, exp);
    const passo = (base <= 1 ? 1 : base <= 2 ? 2 : base <= 2.5 ? 2.5 : base <= 5 ? 5 : 10) * Math.pow(10, exp);
    const lo = Math.floor(min / passo) * passo;
    const hi = Math.ceil(max / passo) * passo;
    const marcas = [];
    for (let v = lo; v <= hi + passo * 1e-9; v += passo) marcas.push(Number(v.toPrecision(12)));
    return { min: lo, max: hi, passo, marcas };
  }

  // Rótulos de data longos ("14/07/2026 11:00:00", "2026-07-14") viram curtos
  // conforme o período do gráfico: só hora (<= 2 dias), dd/mm (até ~13 meses)
  // ou mm/aa. Se algum rótulo não for data, devolve null (usa o texto como veio).
  function lerData(t) {
    t = String(t).trim();
    let m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2}))?/.exec(t);
    let d, mo, a, h, mi;
    if (m) { d = +m[1]; mo = +m[2]; a = +m[3]; h = m[4]; mi = m[5]; }
    else {
      m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(t);
      if (!m) return null;
      a = +m[1]; mo = +m[2]; d = +m[3]; h = m[4]; mi = m[5];
    }
    if (a < 100) a += 2000;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null; // "13/25/2026" não é data
    return { d, mo, a, h: h === undefined ? null : +h, mi: mi === undefined ? null : +mi, ts: Date.UTC(a, mo - 1, d, h ? +h : 0, mi ? +mi : 0) };
  }
  const dois = (n) => (n < 10 ? '0' : '') + n;
  function rotulosCurtos(rotulos) {
    const ds = rotulos.map(lerData);
    if (!ds.length || ds.some((x) => x === null)) return null;
    const ts = ds.map((x) => x.ts);
    const span = ts.reduce((m, v) => Math.max(m, v), -Infinity) - ts.reduce((m, v) => Math.min(m, v), Infinity);
    const temHora = ds.some((x) => x.h !== null);
    return ds.map((x) => {
      if (temHora && span <= 2 * 86400000) return dois(x.h || 0) + ':' + dois(x.mi || 0);
      if (span <= 400 * 86400000) return dois(x.d) + '/' + dois(x.mo);
      return dois(x.mo) + '/' + String(x.a).slice(-2);
    });
  }

  // Estatísticas (mesmas definições do Google Sheets: percentil por
  // interpolação linear). Ignoram null/undefined/NaN.
  // Só números de verdade: '' (que isFinite aceita como 0) e texto ficam de fora.
  function limpar(valores) {
    return (valores || []).filter((v) => typeof v === 'number' && Number.isFinite(v));
  }
  function percentil(valores, p) {
    const s = limpar(valores).sort((a, b) => a - b);
    if (!s.length) return null;
    const r = Math.min(100, Math.max(0, p)) / 100 * (s.length - 1);
    const lo = Math.floor(r), hi = Math.ceil(r);
    return s[lo] + (s[hi] - s[lo]) * (r - lo);
  }
  function media(valores) {
    const s = limpar(valores);
    return s.length ? s.reduce((t, v) => t + v, 0) / s.length : null;
  }
  function mediana(valores) { return percentil(valores, 50); }

  // opcoes.linhas = [{ valor, rotulo, cor }] -> linhas horizontais tracejadas
  // (mínimo, máximo, média...), com o valor escrito na ponta direita.
  function desenhar(alvo, dados, opcoes) {
    opcoes = opcoes || {};
    const tipo = opcoes.tipo === 'barras' ? 'barras' : 'linha';
    alvo.textContent = '';
    const L = Math.max(160, alvo.clientWidth || 300);
    const A = Math.max(90, alvo.clientHeight || 160);
    const series = (dados.series || []).filter((s) => s.valores.some((v) => v !== null && v !== undefined));
    const n = (dados.rotulos || []).length;
    if (series.length === 0 || n === 0) {
      const vazio = document.createElement('div');
      vazio.className = 'grafico__vazio';
      vazio.textContent = 'Sem números para desenhar neste intervalo.';
      alvo.appendChild(vazio);
      return null;
    }

    const legenda = series.length > 1 ? 18 : 0;
    const mEsq = 46, mDir = 10, mTop = 8 + legenda, mBase = 22;
    const w = L - mEsq - mDir, h = A - mTop - mBase;

    // (loop em vez de Math.min(...lista): o spread estoura a pilha com dezenas de milhares de pontos)
    let min = Infinity, max = -Infinity;
    series.forEach((s) => (s.fundo || s.valores).forEach((v) => {
      if (v === null || v === undefined) return;
      if (v < min) min = v;
      if (v > max) max = v;
    }));
    const linhasRef = ((opcoes.linhas) || []).filter((l) => l && l.valor !== null && l.valor !== undefined && isFinite(l.valor));
    linhasRef.forEach((l) => { min = Math.min(min, l.valor); max = Math.max(max, l.valor); });
    if (tipo === 'barras') { min = Math.min(0, min); max = Math.max(0, max); }
    const esc = escala(min, max);
    const y = (v) => mTop + h - ((v - esc.min) / (esc.max - esc.min)) * h;
    const passoX = tipo === 'barras' ? w / n : (n > 1 ? w / (n - 1) : 0);
    const x = (i) => (tipo === 'barras' ? mEsq + passoX * i + passoX / 2 : mEsq + (n > 1 ? passoX * i : w / 2));

    const corDe = (si) => (si === 0 && opcoes.cor ? opcoes.cor : CORES[si % CORES.length]);
    const nomes = series.map((s) => s.nome).filter(Boolean).join(', ');
    const raiz = svg('svg', { class: 'grafico', viewBox: '0 0 ' + L + ' ' + A, width: L, height: A, role: 'img', 'aria-label': 'Gráfico de ' + (tipo === 'barras' ? 'barras' : 'linha') + (nomes ? ': ' + nomes : '') });

    // grade + eixo Y
    esc.marcas.forEach((m) => {
      const yy = y(m);
      raiz.appendChild(svg('line', { x1: mEsq, x2: L - mDir, y1: yy, y2: yy, class: m === 0 ? 'grafico__zero' : 'grafico__grade' }));
      raiz.appendChild(svg('text', { x: mEsq - 6, y: yy + 3, class: 'grafico__eixo', 'text-anchor': 'end' }, [fmtEixo(m)]));
    });

    // eixo X: datas viram curtas; espaçamento pelo tamanho do texto
    const curtos = rotulosCurtos(dados.rotulos);
    const textos = curtos || dados.rotulos.map((r) => { const t = String(r); return t.length > 9 ? t.slice(0, 8) + '…' : t; });
    const larTxt = textos.reduce((m, t) => Math.max(m, t.length), 0) * 5.8 + 16;
    const cada = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / larTxt))));
    textos.forEach((t, i) => {
      if (i % cada !== 0 && i !== n - 1) return;
      if (i === n - 1 && i % cada !== 0 && (n - 1) - (Math.floor((n - 1) / cada) * cada) < cada / 2) return;
      const xx = x(i);
      const ancora = xx > L - mDir - larTxt / 2 + 4 ? 'end' : 'middle';
      const el = svg('text', { x: ancora === 'end' ? L - mDir : xx, y: A - 6, class: 'grafico__eixo', 'text-anchor': ancora }, [t]);
      el.appendChild(svg('title', {}, [String(dados.rotulos[i])]));
      raiz.appendChild(el);
    });

    // dados
    series.forEach((s, si) => {
      const cor = corDe(si);
      if (tipo === 'barras') {
        const larg = Math.max(2, (passoX * 0.74) / series.length);
        s.valores.forEach((v, i) => {
          if (v === null || v === undefined) return;
          const x0 = x(i) - (passoX * 0.74) / 2 + larg * si;
          const topo = Math.min(y(v), y(0));
          const alt = Math.max(1, Math.abs(y(v) - y(0)));
          const barra = svg('rect', { x: x0, y: topo, width: Math.max(1, larg - 1), height: alt, rx: 2, style: 'fill:' + cor, class: 'grafico__barra' });
          barra.appendChild(svg('title', {}, [(s.nome ? s.nome + ' · ' : '') + dados.rotulos[i] + ': ' + fmtValor(v, opcoes.casas)]));
          raiz.appendChild(barra);
        });
      } else {
        const caminho = (vals) => {
          let d = '';
          let aberto = false;
          vals.forEach((v, i) => {
            if (v === null || v === undefined) { aberto = false; return; }
            d += (aberto ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1);
            aberto = true;
          });
          return d;
        };
        // série original, apagada, por trás da suavizada
        if (s.fundo) raiz.appendChild(svg('path', { d: caminho(s.fundo), fill: 'none', style: 'stroke:' + cor, 'stroke-width': 1, 'stroke-opacity': 0.28, 'stroke-linejoin': 'round', class: 'grafico__fundo' }));
        raiz.appendChild(svg('path', { d: caminho(s.valores), fill: 'none', style: 'stroke:' + cor, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', class: 'grafico__linha' }));
        // muitos pontos: só a linha; os pontos ficam invisíveis (mantêm o balão e acendem ao passar o mouse)
        const denso = n > 60;
        s.valores.forEach((v, i) => {
          if (v === null || v === undefined) return;
          const p = svg('circle', denso
            ? { cx: x(i), cy: y(v), r: 3, style: 'fill:transparent;--c:' + cor, class: 'grafico__ponto grafico__ponto--fino' }
            : { cx: x(i), cy: y(v), r: 3, style: 'fill:' + cor, class: 'grafico__ponto' });
          p.appendChild(svg('title', {}, [(s.nome ? s.nome + ' · ' : '') + dados.rotulos[i] + ': ' + fmtValor(v, opcoes.casas)]));
          raiz.appendChild(p);
        });
      }
    });

    // linhas de referência (mín / máx / média / mediana)
    let ultimoY = -99;
    linhasRef.slice().sort((a, b) => y(a.valor) - y(b.valor)).forEach((l) => {
      const yy = y(l.valor);
      const cor = l.cor || 'var(--text-muted)';
      const txt = (l.rotulo ? l.rotulo + ' · ' : '') + fmtValor(l.valor, opcoes.casas);
      const linha = svg('line', { x1: mEsq, x2: L - mDir, y1: yy, y2: yy, class: 'grafico__ref', style: 'stroke:' + cor });
      linha.appendChild(svg('title', {}, [txt]));
      raiz.appendChild(linha);
      // se o rótulo anterior está colado, este vai para baixo da linha
      const abaixo = Math.abs(yy - ultimoY) < 11;
      raiz.appendChild(svg('text', { x: L - mDir - 3, y: abaixo ? yy + 10 : yy - 3, class: 'grafico__refrot', 'text-anchor': 'end', style: 'fill:' + cor }, [txt]));
      ultimoY = abaixo ? yy + 10 : yy;
    });

    // legenda
    if (legenda) {
      let lx = mEsq;
      series.forEach((s, si) => {
        raiz.appendChild(svg('rect', { x: lx, y: 4, width: 9, height: 9, rx: 2, style: 'fill:' + corDe(si) }));
        const nome = String(s.nome || 'série ' + (si + 1));
        raiz.appendChild(svg('text', { x: lx + 13, y: 12, class: 'grafico__legenda' }, [nome.length > 14 ? nome.slice(0, 13) + '…' : nome]));
        lx += 13 + Math.min(nome.length, 14) * 6 + 12;
      });
    }

    alvo.appendChild(raiz);
    return raiz;
  }

  return { desenhar, escala, fmtEixo, rotulosCurtos, percentil, media, mediana, CORES };
});
