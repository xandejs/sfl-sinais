package com.sflbot.sinais.nucleo;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * O vigia do Android: busca as planilhas e decide o que avisar, sem depender
 * de interface. Porte de lib/vigia.js — mesma lógica (primeira leitura = linha
 * de base, só avisa com todas as fontes OK, tarefa que falha tenta de novo em
 * ~1 min, o mesmo item em 2 widgets avisa uma vez). Sem classes do Android:
 * rede, relógio, configuração e avisos entram por interfaces.
 */
public final class Vigia {

  public interface Rede { String buscar(String url) throws Exception; }
  public interface Configuracao { Map<String, Object> obter(); }
  public interface Avisos { void notificar(List<Dados.Aviso> avisos); }
  public interface Relogio { long agora(); }
  public interface AoCiclo { void concluido(Estado e); }

  /** Resumo do último ciclo (para o texto da notificação fixa). */
  public static final class Estado {
    public long quando;
    public boolean ok;
    public String erro = "";
    public int tarefas;
  }

  static final class Fonte {
    String url;
    String intervalo = "";
    boolean direto;
  }

  static final class Tarefa {
    String id;
    double minutos;
    List<Fonte> fontes = new ArrayList<Fonte>();

    /** Muda se o link/intervalo muda: a nova planilha ganha linha de base própria. */
    String assinatura() {
      StringBuilder sb = new StringBuilder();
      for (Fonte f : fontes) sb.append(f.url).append('|').append(f.intervalo).append(f.direto ? "|d" : "|i").append(';');
      return sb.toString();
    }
  }

  private static final class Resposta {
    boolean ok;
    String csv;
    String erro;
  }

  private static final class Resultado {
    boolean ok;
    String erro;
    List<Dados.Classificado> novos = new ArrayList<Dados.Classificado>();
  }

  // ------------------------------------------------------------ configuração
  /** Minutos entre leituras: refreshSinaisMin > refreshMinutes > 5 (mín. 0,5). */
  public static double minutosDosSinais(Map<String, Object> cfg) {
    double v = Json.numero(cfg.get("refreshSinaisMin"));
    if (v == 0) v = Json.numero(cfg.get("refreshMinutes"));
    if (v == 0) v = 5;
    return Math.max(0.5, v);
  }

  @SuppressWarnings("unchecked")
  static List<Tarefa> tarefasDaConfig(Map<String, Object> cfg) {
    List<Tarefa> tarefas = new ArrayList<Tarefa>();
    double minutos = minutosDosSinais(cfg);

    if (!Json.verdadeiro(cfg.get("modoMosaico"))) {
      Tarefa t = new Tarefa();
      t.id = "classico";
      t.minutos = minutos;
      for (String chave : new String[] {"sheetUrl", "sheetUrl2"}) {
        String u = Texto.trim(Json.texto(cfg.get(chave)));
        if (u.isEmpty()) continue;
        Fonte f = new Fonte();
        f.url = u;
        f.direto = true;
        t.fontes.add(f);
      }
      if (!t.fontes.isEmpty()) tarefas.add(t);
      return tarefas;
    }

    Object po = cfg.get("planilhas");
    List<Object> planilhas = po instanceof List ? (List<Object>) po : new ArrayList<Object>();
    Object mo = cfg.get("mosaico");
    Object wo = mo instanceof Map ? ((Map<String, Object>) mo).get("widgets") : null;
    List<Object> widgets = wo instanceof List ? (List<Object>) wo : new ArrayList<Object>();

    for (Object wObj : widgets) {
      if (!(wObj instanceof Map)) continue;
      Map<String, Object> w = (Map<String, Object>) wObj;
      if (!"sinais".equals(w.get("tipo")) || !Json.verdadeiro(w.get("id"))) continue;
      if (Boolean.FALSE.equals(w.get("notificar"))) continue;

      List<Object[]> brutas = new ArrayList<Object[]>();
      brutas.add(new Object[] {w.get("planilha"), w.get("aba"), w.get("intervalo")});
      if (Json.verdadeiro(w.get("planilha2"))) brutas.add(new Object[] {w.get("planilha2"), w.get("aba2"), w.get("intervalo2")});

      Tarefa t = new Tarefa();
      t.id = Json.texto(w.get("id"));
      t.minutos = minutos;
      boolean completa = true;
      for (Object[] b : brutas) {
        Map<String, Object> pl = null;
        for (Object x : planilhas) {
          if (x instanceof Map && java.util.Objects.equals(((Map<String, Object>) x).get("id"), b[0])) { pl = (Map<String, Object>) x; break; }
        }
        Planilha.Url r = pl == null ? null : Planilha.resolverUrl(Json.texto(pl.get("url")), Json.texto(b[1]));
        if (r == null || !r.ok) { completa = false; break; }
        Fonte f = new Fonte();
        f.url = r.url;
        f.intervalo = Json.texto(b[2]);
        t.fontes.add(f);
      }
      if (completa) tarefas.add(t); // planilha removida/sem link: a interface mostra o erro, aqui só pula
    }
    return tarefas;
  }

  // ------------------------------------------------------------------ estado
  private final Rede rede;
  private final Configuracao configuracao;
  private final Avisos avisos;
  private final Relogio relogio;
  private final AoCiclo aoCiclo;

  private boolean rodando = false;
  private final Map<String, Map<String, String>> leituraAnterior = new HashMap<String, Map<String, String>>();
  private final Map<String, String> assinaturas = new HashMap<String, String>();
  private final Map<String, Long> ultimaTentativa = new HashMap<String, Long>();

  public Vigia(Rede rede, Configuracao configuracao, Avisos avisos, Relogio relogio, AoCiclo aoCiclo) {
    this.rede = rede;
    this.configuracao = configuracao;
    this.avisos = avisos;
    this.relogio = relogio;
    this.aoCiclo = aoCiclo;
  }

  /** Nova vigília: a próxima leitura vira linha de base (não avisa o que já estava ativo). */
  public synchronized void reiniciar() {
    leituraAnterior.clear();
    assinaturas.clear();
    ultimaTentativa.clear();
  }

  private Resposta buscarFonte(Fonte fonte, Map<String, Resposta> cacheDoCiclo) {
    Resposta r = cacheDoCiclo.get(fonte.url);
    if (r == null) {
      r = new Resposta();
      try {
        r.csv = rede.buscar(fonte.url);
        r.ok = true;
      } catch (Exception e) {
        r.ok = false;
        r.erro = e.getMessage() != null ? e.getMessage() : "falha ao buscar";
      }
      cacheDoCiclo.put(fonte.url, r); // duas tarefas na mesma planilha = uma busca só
    }
    if (r.ok && Planilha.pareceHtml(r.csv)) {
      Resposta h = new Resposta();
      h.ok = false;
      h.erro = "o Google devolveu uma página em vez de dados";
      return h;
    }
    return r;
  }

  private List<Dados.Registro> registrosDaFonte(String csv, Fonte fonte) {
    List<Map<String, String>> brutos;
    if (fonte.direto) {
      brutos = Dados.csvParaObjetos(csv);
    } else {
      Planilha.Intervalo iv = Planilha.parseIntervalo(fonte.intervalo);
      if (!iv.ok) return null;
      brutos = Dados.matrizParaObjetos(Planilha.fatiar(Planilha.parseCsv(csv), iv));
    }
    return Dados.normalizarTodos(brutos);
  }

  private Resultado rodarTarefa(Tarefa t, Map<String, Resposta> cacheDoCiclo) {
    Resultado res = new Resultado();
    List<Resposta> respostas = new ArrayList<Resposta>();
    for (Fonte f : t.fontes) respostas.add(buscarFonte(f, cacheDoCiclo));
    for (Resposta r : respostas) {
      if (!r.ok) { res.ok = false; res.erro = r.erro; return res; }
    }
    List<List<Dados.Registro>> listas = new ArrayList<List<Dados.Registro>>();
    for (int i = 0; i < respostas.size(); i++) {
      List<Dados.Registro> l = registrosDaFonte(respostas.get(i).csv, t.fontes.get(i));
      if (l == null || l.isEmpty()) { res.ok = false; res.erro = "nenhuma linha de dados"; return res; }
      listas.add(l);
    }
    List<Dados.Registro> mesclados = listas.size() > 1 ? Dados.mesclarFontes(listas.get(0), listas.get(1)) : listas.get(0);
    List<Dados.Classificado> classificados = Dados.classificar(mesclados);

    // 1ª leitura = só linha de base. Só chega aqui com TODAS as fontes
    // respondendo, então uma fonte que cai e volta nunca parece "sinal novo".
    Map<String, String> antes = leituraAnterior.get(t.id);
    if (antes != null) res.novos = Dados.novosSinais(classificados, antes);
    leituraAnterior.put(t.id, Dados.estadoDosItens(classificados));
    res.ok = true;
    return res;
  }

  /** forcar = ignora o tempo de espera de cada tarefa. */
  public void ciclo(boolean forcar) {
    synchronized (this) {
      if (rodando) return;
      rodando = true;
    }
    try {
      Map<String, Object> cfg = configuracao.obter();
      List<Tarefa> tarefas = tarefasDaConfig(cfg);

      Set<String> ids = new HashSet<String>();
      for (Tarefa t : tarefas) ids.add(t.id);
      leituraAnterior.keySet().retainAll(ids);
      ultimaTentativa.keySet().retainAll(ids);
      assinaturas.keySet().retainAll(ids);
      for (Tarefa t : tarefas) {
        String ass = t.assinatura();
        String antiga = assinaturas.get(t.id);
        if (antiga != null && !antiga.equals(ass)) { leituraAnterior.remove(t.id); ultimaTentativa.remove(t.id); }
        assinaturas.put(t.id, ass);
      }

      long t0 = relogio.agora();
      List<Tarefa> devidas = new ArrayList<Tarefa>();
      for (Tarefa t : tarefas) {
        Long ultima = ultimaTentativa.get(t.id);
        if (forcar || ultima == null || t0 - ultima >= t.minutos * 60000 - 2000) devidas.add(t);
      }
      if (devidas.isEmpty()) return;

      Map<String, Resposta> cacheDoCiclo = new HashMap<String, Resposta>();
      List<Dados.Classificado> novos = new ArrayList<Dados.Classificado>();
      List<String> erros = new ArrayList<String>();
      for (Tarefa t : devidas) {
        Resultado r;
        try {
          r = rodarTarefa(t, cacheDoCiclo);
        } catch (RuntimeException e) {
          r = new Resultado();
          r.ok = false;
          r.erro = e.getMessage() != null ? e.getMessage() : "erro inesperado";
        }
        // falhou: tenta de novo em ~1 min em vez de esperar o intervalo inteiro
        ultimaTentativa.put(t.id, r.ok ? t0 : t0 - (long) Math.max(0, t.minutos * 60000 - 60000));
        if (r.ok) novos.addAll(r.novos); else erros.add(r.erro);
      }

      if (!novos.isEmpty() && !Boolean.FALSE.equals(configuracao.obter().get("notifyEnabled"))) {
        Set<String> vistos = new HashSet<String>();
        List<Dados.Classificado> unicos = new ArrayList<Dados.Classificado>();
        for (Dados.Classificado x : novos) {
          if (vistos.add(x.registro.item + "|" + x.cls.tipo)) unicos.add(x); // o mesmo item em 2 widgets avisa uma vez
        }
        try {
          avisos.notificar(Dados.descreverSinais(unicos));
        } catch (RuntimeException e) {
          // uma notificação que falha não derruba o vigia
        }
      }
      if (aoCiclo != null) {
        Estado e = new Estado();
        e.quando = relogio.agora();
        e.ok = erros.isEmpty();
        e.erro = erros.isEmpty() ? "" : erros.get(0);
        e.tarefas = tarefas.size();
        aoCiclo.concluido(e);
      }
    } finally {
      synchronized (this) { rodando = false; }
    }
  }
}
