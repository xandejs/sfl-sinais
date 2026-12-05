// lib/vigia.js — o "vigia": busca as planilhas e dispara as notificações SEM
// a janela (modo bandeja). Roda no processo principal do Electron, então a
// interface (renderer, GPU) pode ser fechada e a memória volta quase toda.
//
// Faz o mesmo caminho que a janela: link -> CSV -> recorte do intervalo ->
// registros -> mescla das 2 fontes -> classificação -> "o que virou
// COMPRAR/VENDER desde a leitura anterior". Tudo vem de lib/dados.js e
// lib/planilha.js, então os dois modos concordam.
//
// Sem dependência do Electron: `buscarTexto`, `notificar` e `obterConfig` são
// injetados (é isso que permite testar no Node).
'use strict';

const Dados = require('./dados.js');
const Planilha = require('./planilha.js');

const TICK_MS = 15000; // de quanto em quanto tempo confere se alguma tarefa venceu

// Minutos entre leituras dos sinais (mesma regra do modo clássico e do mosaico).
function minutosDosSinais(cfg) {
  const v = Number(cfg.refreshSinaisMin) || Number(cfg.refreshMinutes) || 5;
  return Math.max(0.5, v);
}

// Configuração -> lista de tarefas de vigia. Cada tarefa é uma lista de sinais
// que a janela mostraria e que tem as próprias notificações:
//   modo clássico -> 1 tarefa (link 1 [+ link 2])
//   modo mosaico  -> 1 tarefa por widget "Lista de sinais" com notificação ligada
function tarefasDaConfig(cfg) {
  const extras = Array.isArray(cfg.colunasExtras) ? cfg.colunasExtras : [];
  const minutos = minutosDosSinais(cfg);

  if (!cfg.modoMosaico) {
    const urls = [cfg.sheetUrl, cfg.sheetUrl2].map((u) => String(u || '').trim()).filter(Boolean);
    if (urls.length === 0) return [];
    return [{ id: 'classico', minutos, extras, fontes: urls.map((url) => ({ url, intervalo: '', direto: true })) }];
  }

  const planilhas = Array.isArray(cfg.planilhas) ? cfg.planilhas : [];
  const widgets = cfg.mosaico && Array.isArray(cfg.mosaico.widgets) ? cfg.mosaico.widgets : [];
  const tarefas = [];
  widgets.forEach((w) => {
    if (!w || w.tipo !== 'sinais' || !w.id || w.notificar === false) return;
    const brutas = [{ p: w.planilha, a: w.aba, i: w.intervalo }];
    if (w.planilha2) brutas.push({ p: w.planilha2, a: w.aba2, i: w.intervalo2 });
    const fontes = brutas.map((f) => {
      const pl = planilhas.find((x) => x && x.id === f.p);
      const r = pl ? Planilha.resolverUrl(pl.url, f.a) : { ok: false };
      return r.ok ? { url: r.url, intervalo: f.i || '' } : null;
    });
    if (fontes.some((f) => !f)) return; // planilha removida/sem link: a janela mostra o erro, aqui só pula
    tarefas.push({ id: w.id, minutos, extras, fontes });
  });
  return tarefas;
}

function criarVigia(opcoes) {
  const { buscarTexto, obterConfig, notificar, aoCiclo } = opcoes;
  const agora = opcoes.agora || Date.now;
  const agendar = opcoes.agendar || setInterval;
  const cancelar = opcoes.cancelar || clearInterval;

  let relogio = null;
  let rodando = false;
  const leituraAnterior = new Map(); // id da tarefa -> Map(item -> tipo)
  const ultimaTentativa = new Map(); // id da tarefa -> timestamp

  async function buscarFonte(fonte, cacheDoCiclo) {
    let promessa = cacheDoCiclo.get(fonte.url);
    if (!promessa) {
      promessa = Promise.resolve()
        .then(() => buscarTexto(fonte.url))
        .then((csv) => ({ ok: true, csv }), (e) => ({ ok: false, erro: (e && e.message) || 'falha ao buscar' }));
      cacheDoCiclo.set(fonte.url, promessa); // duas tarefas na mesma planilha = uma busca só
    }
    const r = await promessa;
    if (r.ok && Planilha.pareceHtml(r.csv)) return { ok: false, erro: 'o Google devolveu uma página em vez de dados' };
    return r;
  }

  function registrosDaFonte(csv, fonte, extras) {
    let brutos;
    if (fonte.direto) {
      brutos = Dados.csvParaObjetos(csv);
    } else {
      const intervalo = Planilha.parseIntervalo(fonte.intervalo);
      if (!intervalo.ok) return null;
      brutos = Dados.matrizParaObjetos(Planilha.fatiar(Dados.parseCSV(csv), intervalo));
    }
    return brutos.map((b) => Dados.normalizarRegistro(b, extras));
  }

  async function rodarTarefa(tarefa, cacheDoCiclo) {
    const respostas = await Promise.all(tarefa.fontes.map((f) => buscarFonte(f, cacheDoCiclo)));
    const falha = respostas.find((r) => !r.ok);
    if (falha) return { ok: false, erro: falha.erro };

    const listas = respostas.map((r, i) => registrosDaFonte(r.csv, tarefa.fontes[i], tarefa.extras));
    if (listas.some((l) => !l || l.length === 0)) return { ok: false, erro: 'nenhuma linha de dados' };

    const mesclados = listas.length > 1 ? Dados.mesclarFontes(listas[0], listas[1]) : listas[0];
    const classificados = Dados.classificarRegistros(mesclados);

    // 1ª leitura = só linha de base (não avisa o que já estava ativo). Só entra
    // aqui com TODAS as fontes respondendo, então uma fonte que cai e volta
    // nunca parece "sinal novo".
    const antes = leituraAnterior.get(tarefa.id);
    const novos = antes ? Dados.novosSinais(classificados, antes) : [];
    leituraAnterior.set(tarefa.id, Dados.estadoDosItens(classificados));
    return { ok: true, novos };
  }

  // forcar=true ignora o tempo de espera de cada tarefa.
  async function ciclo(forcar) {
    if (rodando) return;
    rodando = true;
    try {
      const cfg = obterConfig();
      const tarefas = tarefasDaConfig(cfg);

      // tarefa que deixou de existir (widget removido / link trocado): esquece
      const ids = new Set(tarefas.map((t) => t.id));
      [...leituraAnterior.keys()].forEach((k) => { if (!ids.has(k)) leituraAnterior.delete(k); });
      [...ultimaTentativa.keys()].forEach((k) => { if (!ids.has(k)) ultimaTentativa.delete(k); });

      const t0 = agora();
      const devidas = tarefas.filter((t) => forcar || !ultimaTentativa.has(t.id) || t0 - ultimaTentativa.get(t.id) >= t.minutos * 60000 - 2000);
      if (devidas.length === 0) return;

      const cacheDoCiclo = new Map();
      const novos = [];
      const erros = [];
      for (const t of devidas) {
        let r;
        try {
          r = await rodarTarefa(t, cacheDoCiclo);
        } catch (e) {
          r = { ok: false, erro: (e && e.message) || 'erro inesperado' };
        }
        // falhou: tenta de novo em ~1 min em vez de esperar o intervalo inteiro
        ultimaTentativa.set(t.id, r.ok ? t0 : t0 - Math.max(0, t.minutos * 60000 - 60000));
        if (r.ok) novos.push(...r.novos); else erros.push(r.erro);
      }

      if (novos.length > 0 && cfg.notifyEnabled !== false) {
        const vistos = new Set();
        const unicos = novos.filter((x) => {
          const k = x.registro.item + '|' + x.cls.tipo; // o mesmo item em 2 widgets avisa uma vez
          if (vistos.has(k)) return false;
          vistos.add(k);
          return true;
        });
        try { notificar(unicos); } catch (e) { /* uma notificação que falha não derruba o vigia */ }
      }
      if (aoCiclo) aoCiclo({ quando: agora(), ok: erros.length === 0, erro: erros[0] || '', tarefas: tarefas.length });
    } finally {
      rodando = false;
    }
  }

  return {
    // Começa uma vigília nova: a 1ª leitura vira linha de base (a janela, se
    // estava aberta, já cuidou do que veio antes).
    iniciar() {
      if (relogio) return;
      leituraAnterior.clear();
      ultimaTentativa.clear();
      ciclo(true);
      relogio = agendar(() => ciclo(false), TICK_MS);
    },
    parar() {
      if (relogio) cancelar(relogio);
      relogio = null;
    },
    atualizarAgora() { return ciclo(true); },
    get ativo() { return relogio !== null; },
    _ciclo: ciclo, // testes
  };
}

module.exports = { criarVigia, tarefasDaConfig, minutosDosSinais, TICK_MS };
