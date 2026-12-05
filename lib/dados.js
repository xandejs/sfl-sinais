// lib/dados.js — lógica pura de dados (sem DOM, sem rede): leitura de CSV,
// normalização de colunas, mescla de fontes, números/formatação e
// classificação do sinal. Roda na janela (expõe `Dados`) e no Node (os testes
// usam o mesmo arquivo). O renderer.js e o mosaico.js só desenham em cima disto.
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Dados = fabrica();
})(this, function () {
  'use strict';

  // --------------------------------------------------------------------------
  // CSV — sem dependência externa. Campos entre aspas (com vírgula/quebra de
  // linha dentro) e aspas duplicadas escapadas (""). Aspas no MEIO de um campo
  // sem aspas (ex.: 5" pipe) são texto comum, como manda a RFC 4180.
  // --------------------------------------------------------------------------
  function parseCSV(texto) {
    const linhas = [];
    let campo = '';
    let linha = [];
    let dentroDeAspas = false;
    const s = String(texto === undefined || texto === null ? '' : texto)
      .replace(/^﻿/, '')
      .replace(/\r\n?/g, '\n');

    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (dentroDeAspas) {
        if (c === '"') {
          if (s[i + 1] === '"') { campo += '"'; i++; }
          else { dentroDeAspas = false; }
        } else {
          campo += c;
        }
      } else if (c === '"' && campo === '') {
        dentroDeAspas = true;
      } else if (c === ',') {
        linha.push(campo); campo = '';
      } else if (c === '\n') {
        linha.push(campo); linhas.push(linha); linha = []; campo = '';
      } else {
        campo += c;
      }
    }
    if (campo.length > 0 || linha.length > 0) { linha.push(campo); linhas.push(linha); }

    return linhas.filter((l) => !(l.length === 1 && l[0].trim() === ''));
  }

  // Cabeçalho + linhas -> objetos. Cabeçalho repetido: vale a 1ª coluna;
  // coluna sem nome é ignorada.
  function matrizParaObjetos(matriz) {
    const linhas = matriz.filter((l) => l.some((c) => String(c).trim() !== ''));
    if (linhas.length < 2) return [];
    const cab = linhas[0].map((h) => String(h).trim());
    return linhas.slice(1).map((l) => {
      const o = {};
      cab.forEach((h, i) => {
        if (h === '' || Object.prototype.hasOwnProperty.call(o, h)) return;
        o[h] = (l[i] !== undefined ? String(l[i]) : '').trim();
      });
      return o;
    });
  }

  function csvParaObjetos(texto) {
    return matrizParaObjetos(parseCSV(texto));
  }

  // Assinatura barata (FNV-1a + tamanho) para saber se um CSV mudou sem
  // guardar o texto inteiro.
  function assinatura(texto) {
    const s = String(texto || '');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36) + ':' + s.length;
  }

  // --------------------------------------------------------------------------
  // Normalização de chave — compara nomes de coluna ignorando maiúscula,
  // acento e espaçamento ("Ação" vs "ACAO", "ROI PREV %" vs "ROI_Prev_%").
  // --------------------------------------------------------------------------
  function semAcento(s) {
    return String(s === undefined || s === null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  function normalizarChave(s) {
    return semAcento(String(s === undefined || s === null ? '' : s).trim().toLowerCase()).replace(/\s+/g, '_');
  }

  // --------------------------------------------------------------------------
  // Normalização de registro — desacopla o app do nome exato das colunas.
  //   Sinais_Hoje (bot):   Item, ROI_Prev_%, Ação, Alvo_Entrada, Alvo_Saída, Origem, Atualizado
  //   Sinais_IA (painel):  ITEM, ROI PREV %, DECISÃO, PREÇO, ENTRADA, SAÍDA, STOK, ALOC, ORIGEM
  //   Outras planilhas:    colunas extras configuráveis.
  // Campo que não existe na fonte fica undefined (≠ existe e está em branco).
  // --------------------------------------------------------------------------
  function normalizarRegistro(bruto, colunasExtras) {
    const mapa = {};
    Object.keys(bruto).forEach((k) => {
      const nk = normalizarChave(k);
      if (!Object.prototype.hasOwnProperty.call(mapa, nk)) mapa[nk] = bruto[k];
    });

    const pegar = (...alias) => {
      for (const a of alias) {
        const chave = normalizarChave(a);
        if (Object.prototype.hasOwnProperty.call(mapa, chave)) return mapa[chave];
      }
      return undefined;
    };

    const registro = {
      item: String(pegar('Item') || '').trim(),
      roi: pegar('ROI_Prev_%', 'ROI PREV %', 'ROI'),
      acaoTexto: pegar('Ação', 'Acao', 'DECISÃO', 'DECISAO') || '',
      preco: pegar('PREÇO', 'PRECO', 'Preco', 'Price'),
      entrada: pegar('Alvo_Entrada', 'ENTRADA'),
      saida: pegar('Alvo_Saída', 'Alvo_Saida', 'SAÍDA', 'SAIDA'),
      stok: pegar('STOK', 'Estoque', 'STOCK'),
      aloc: pegar('ALOC', 'Alocacao', 'Alocação'),
      origem: String(pegar('Origem') || '').trim(),
      atualizado: String(pegar('Atualizado') || '').trim(),
      extras: {},
    };

    (colunasExtras || []).forEach((def) => {
      if (!def || !def.coluna) return;
      registro.extras[def.coluna] = pegar(def.coluna);
    });

    return registro;
  }

  // --------------------------------------------------------------------------
  // Mescla de duas fontes, item por item. O principal manda; o secundário só
  // preenche o que faltar. Extras são mesclados chave por chave.
  // --------------------------------------------------------------------------
  function valorPreenchido(v) {
    return v !== undefined && v !== null && String(v).trim() !== '';
  }

  const CAMPOS_REGISTRO = ['item', 'roi', 'acaoTexto', 'preco', 'entrada', 'saida', 'stok', 'aloc', 'origem', 'atualizado'];

  function mesclarPar(principal, secundario) {
    const out = {};
    CAMPOS_REGISTRO.forEach((c) => {
      out[c] = valorPreenchido(principal[c]) ? principal[c] : secundario[c];
    });
    out.extras = {};
    const chavesExtras = new Set([...Object.keys(principal.extras || {}), ...Object.keys(secundario.extras || {})]);
    chavesExtras.forEach((k) => {
      const vp = (principal.extras || {})[k];
      const vs = (secundario.extras || {})[k];
      out.extras[k] = valorPreenchido(vp) ? vp : vs;
    });
    return out;
  }

  function paraMapaPorItem(registros) {
    const mapa = new Map();
    registros.forEach((r) => {
      if (!r.item) return;
      const chave = r.item.trim().toLowerCase();
      if (!mapa.has(chave)) mapa.set(chave, r); // duplicata na mesma fonte: mantém a primeira
    });
    return mapa;
  }

  function mesclarFontes(registrosPrincipal, registrosSecundario) {
    const mapaP = paraMapaPorItem(registrosPrincipal);
    const mapaS = paraMapaPorItem(registrosSecundario);
    const chaves = new Set([...mapaP.keys(), ...mapaS.keys()]);
    const mesclados = [];
    chaves.forEach((chave) => {
      const p = mapaP.get(chave);
      const s = mapaS.get(chave);
      mesclados.push(p && s ? mesclarPar(p, s) : (p || s));
    });
    return mesclados;
  }

  // --------------------------------------------------------------------------
  // Números
  // --------------------------------------------------------------------------
  // Formatos aceitos como número (depois de tirar o %): "1.234,56" (pt-BR),
  // "1,234.56" (en-US), "0,0001", "-3.5", "1E-07". Datas ("14.11.2026"),
  // versões ("1.2.3") e códigos NÃO são números.
  const RE_NUM_PT = /^[+-]?(\d{1,3}(\.\d{3})+|\d+)?(,\d+)?([eE][+-]?\d+)?$/;
  const RE_NUM_EN = /^[+-]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?([eE][+-]?\d+)?$/;

  function ehNumerico(texto) {
    if (texto === undefined || texto === null) return false;
    let s = String(texto).trim();
    if (s.endsWith('%')) s = s.slice(0, -1).trim();
    if (s === '' || !/\d/.test(s)) return false;
    return RE_NUM_PT.test(s) || RE_NUM_EN.test(s);
  }

  // Lê um número escrito em qualquer um dos dois estilos. Com os dois
  // separadores presentes, o ÚLTIMO é o decimal ("1.234,56" e "1,234.56" dão
  // 1234,56). Separador repetido ("1.234.567") é milhar. Um separador só
  // ("0,5" / "1.5") é decimal. Texto sem número vira 0.
  function limparNumero(texto) {
    if (texto === undefined || texto === null) return 0;
    let s = String(texto).trim().replace('%', '').trim();
    s = s.replace(/^(R\$|US\$|\$|€|£)\s*/i, ''); // "R$ 1,5" -> "1,5"
    if (s === '') return 0;
    let exp = '';
    const mExp = /[eE]([+-]?\d+)$/.exec(s);
    if (mExp) { exp = 'e' + mExp[1]; s = s.slice(0, mExp.index); }
    const ultV = s.lastIndexOf(',');
    const ultP = s.lastIndexOf('.');
    if (ultV >= 0 && ultP >= 0) {
      s = ultV > ultP ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (ultV >= 0) {
      s = s.indexOf(',') !== ultV ? s.replace(/,/g, '') : s.replace(',', '.');
    } else if (ultP >= 0 && s.indexOf('.') !== ultP) {
      s = s.replace(/\./g, '');
    }
    const n = parseFloat(s + exp);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtNumero(n, casas) {
    if (casas === undefined) casas = 4;
    casas = Math.min(20, Math.max(0, Math.round(Number(casas) || 0)));
    return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  }

  // Casas decimais de uma coluna extra: 0 a 8 ou 'auto'. Sem valor salvo
  // (configuração antiga) usa 4.
  const CASAS_PADRAO = 4;
  function casasDaColuna(def) {
    const c = def ? def.casas : undefined;
    if (c === 'auto') return 'auto';
    if (c === undefined || c === null || c === '') return CASAS_PADRAO;
    const n = Number(c);
    return Number.isInteger(n) && n >= 0 && n <= 8 ? n : CASAS_PADRAO;
  }

  // Quantas casas o valor tem na própria planilha (até 8): "0,0001" -> 4.
  // Separador repetido ("1.234.567") é milhar, então 0 casas.
  function casasDoTexto(bruto) {
    let s = String(bruto).trim().replace('%', '');
    let exp = 0;
    const mExp = /[eE]([+-]?\d+)$/.exec(s);
    if (mExp) { exp = parseInt(mExp[1], 10); s = s.slice(0, mExp.index); }
    const ultV = s.lastIndexOf(',');
    const ultP = s.lastIndexOf('.');
    const i = Math.max(ultV, ultP);
    if (i < 0) return Math.min(8, Math.max(0, -exp));
    const mesmo = ultV > ultP ? ',' : '.';
    const outro = mesmo === ',' ? '.' : ',';
    if (s.indexOf(mesmo) !== i && s.indexOf(outro) < 0) return 0; // só milhares
    return Math.min(8, Math.max(0, s.length - i - 1 - exp));
  }

  // Modo automático: todas as casas que a planilha trouxe (mínimo `minimo`),
  // então 0,0001 não vira 0,00 e 120 não ganha zeros à toa.
  function fmtAuto(bruto, minimo) {
    return fmtNumero(limparNumero(bruto), Math.max(minimo || 0, casasDoTexto(bruto)));
  }

  function fmtPct(n) {
    const v = Math.abs(n) < 0.05 ? 0 : n; // evita "-0,0%"
    return (v > 0 ? '+' : '') + v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
  }

  // Mosaico: "1.200" numa planilha em português é mil e duzentos (separador
  // de milhar), não 1,2 — o limparNumero() (modo clássico, herdado do bot) lê 1,2.
  // O 1º grupo nunca começa com 0: "0.010" é um centésimo, não dez.
  const MILHAR = /^-?[1-9]\d{0,2}(\.\d{3})+$/;
  function numeroDe(bruto) {
    const s = String(bruto).trim().replace('%', '');
    return MILHAR.test(s) ? parseFloat(s.replace(/\./g, '')) : limparNumero(s);
  }
  function casasDoBruto(bruto) {
    const s = String(bruto).trim().replace('%', '');
    return MILHAR.test(s) ? 0 : casasDoTexto(s);
  }

  // Formata uma célula numérica. `soInteiros`: inteiros na planilha ficam
  // inteiros mesmo com casas fixas (coluna "Volume" não vira 1.200,0000).
  function fmtCelula(bruto, casas, soInteiros) {
    const s = String(bruto).trim();
    if (!ehNumerico(s)) return s;
    const n = numeroDe(s);
    const doTexto = casasDoBruto(s);
    const auto = casas === 'auto' || casas === undefined || casas === null;
    const usar = auto || (soInteiros && doTexto === 0) ? doTexto : Number(casas);
    return fmtNumero(n, usar) + (s.endsWith('%') ? '%' : '');
  }

  // --------------------------------------------------------------------------
  // Classificação da coluna "Ação"/"Decisão" — nomenclatura do bot (bot_v2.py).
  // Ignora acento ("Lucro Disponivel" = "Lucro Disponível"); as palavras de
  // sinal (COMPRAR/VENDER) continuam exigindo maiúsculas, de propósito, para
  // "evitar comprar" não virar sinal de compra.
  // --------------------------------------------------------------------------
  function classificarAcao(acaoBruta) {
    const acao = semAcento((acaoBruta || '').trim());
    if (!acao) return { tipo: 'other', rotulo: 'sem dado' };

    if (acao.includes('COMPRAR')) {
      return { tipo: 'buy', alerta: acao.includes('QUEDA') ? 'queda 24h' : null };
    }
    if (acao.includes('VENDER')) {
      let alerta = null;
      if (acao.includes('Stop Loss')) alerta = 'stop loss';
      else if (acao.includes('Lucro Disponivel')) alerta = 'lucro disponível';
      return { tipo: 'sell', alerta };
    }
    if (acao.includes('VETADA') || acao.includes('VETO')) return { tipo: 'other', rotulo: 'vetado' };
    if (acao.includes('PERTO DA ENTRADA')) return { tipo: 'other', rotulo: 'perto da entrada' };
    if (acao.includes('PERTO DA SAIDA')) return { tipo: 'other', rotulo: 'perto da saída' };
    if (acao.includes('Prejuizo')) return { tipo: 'other', rotulo: 'em prejuízo' };
    return { tipo: 'other', rotulo: 'aguardando' };
  }

  function classificarRegistros(registros) {
    return registros.map((registro) => ({ registro, cls: classificarAcao(registro.acaoTexto) }));
  }

  // Filtra (só COMPRAR/VENDER, ou tudo) e ordena: compras por ROI maior,
  // vendas por ROI mais negativo, depois o resto.
  function filtrarEOrdenarSinais(classificados, mostrarTudo) {
    const ordemTipo = { buy: 0, sell: 1, other: 2 };
    return classificados
      .filter((x) => mostrarTudo || x.cls.tipo === 'buy' || x.cls.tipo === 'sell')
      .map((x) => ({ x, roi: limparNumero(x.registro.roi) }))
      .sort((a, b) => {
        const d = ordemTipo[a.x.cls.tipo] - ordemTipo[b.x.cls.tipo];
        if (d !== 0) return d;
        return a.x.cls.tipo === 'sell' ? a.roi - b.roi : b.roi - a.roi;
      })
      .map((e) => e.x);
  }

  // --------------------------------------------------------------------------
  // Detecção e texto de sinais novos — compartilhado pela janela (renderer) e
  // pelo modo bandeja (main), para os dois avisarem exatamente a mesma coisa.
  // --------------------------------------------------------------------------
  // item -> 'buy' | 'sell' | 'other' de uma leitura
  function estadoDosItens(classificados) {
    const mapa = new Map();
    classificados.forEach((x) => { if (x.registro.item) mapa.set(x.registro.item, x.cls.tipo); });
    return mapa;
  }

  // Itens que MUDARAM para comprar/vender em relação à leitura anterior `antes`.
  function novosSinais(classificados, antes) {
    return classificados.filter((x) => {
      const nome = x.registro.item;
      if (!nome || (x.cls.tipo !== 'buy' && x.cls.tipo !== 'sell')) return false;
      return antes.get(nome) !== x.cls.tipo;
    });
  }

  const MAX_NOTIFICACOES_SEPARADAS = 3;

  function descreverSinal(registro, cls) {
    const nome = registro.item || 'Item';
    const partes = [];
    if (registro.roi !== undefined) partes.push('ROI ' + fmtPct(limparNumero(registro.roi)));
    if (cls.tipo === 'buy' && valorPreenchido(registro.entrada)) partes.push('Entrada ' + fmtNumero(limparNumero(registro.entrada)));
    if (cls.tipo === 'sell' && valorPreenchido(registro.saida)) partes.push('Saída ' + fmtNumero(limparNumero(registro.saida)));
    if (cls.alerta) partes.push(cls.alerta);
    return {
      titulo: (cls.tipo === 'buy' ? '🟢 COMPRAR — ' : '🔴 VENDER — ') + nome,
      corpo: partes.join(' · '),
      tag: 'sfl-' + normalizarChave(nome) + '-' + cls.tipo,
    };
  }

  // Lista de { registro, cls } -> notificações a mostrar: até 3 separadas;
  // mais que isso vira UMA de resumo (não enche a tela de avisos).
  function descreverSinais(lista) {
    if (!lista.length) return [];
    if (lista.length <= MAX_NOTIFICACOES_SEPARADAS) return lista.map((x) => descreverSinal(x.registro, x.cls));
    const nomes = lista.slice(0, 5).map((x) => (x.cls.tipo === 'buy' ? '🟢 ' : '🔴 ') + (x.registro.item || '?'));
    return [{ titulo: '🔔 ' + lista.length + ' novos sinais', corpo: nomes.join(' · ') + (lista.length > 5 ? ' …' : ''), tag: 'sfl-resumo' }];
  }

  return {
    estadoDosItens, novosSinais, descreverSinal, descreverSinais,
    parseCSV, matrizParaObjetos, csvParaObjetos, assinatura,
    semAcento, normalizarChave, normalizarRegistro,
    valorPreenchido, mesclarPar, mesclarFontes,
    ehNumerico, limparNumero, fmtNumero, casasDaColuna, casasDoTexto, fmtAuto, fmtPct,
    numeroDe, casasDoBruto, fmtCelula, CASAS_PADRAO,
    classificarAcao, classificarRegistros, filtrarEOrdenarSinais,
  };
});
