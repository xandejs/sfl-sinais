package com.sflbot.sinais.nucleo;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Porte da parte de lib/dados.js que o vigia usa: linhas -> registros,
 * mescla de 2 fontes, classificação COMPRAR/VENDER, "o que mudou" e o texto
 * das notificações. Mantém as mesmas regras (e as mesmas esquisitices) da
 * versão JS; o teste cruzado em mobile/test compara as duas.
 */
public final class Dados {
  private Dados() {}

  /** Só os campos que influenciam o aviso (colunas extras/preço/estoque não). */
  public static final class Registro {
    public String item = "";
    public String roi;        // null = coluna não existe (diferente de "" = vazia)
    public String acaoTexto = "";
    public String entrada;
    public String saida;
  }

  public static final class Cls {
    public String tipo;       // "buy" | "sell" | "other"
    public String alerta;     // pode ser null
  }

  public static final class Classificado {
    public final Registro registro;
    public final Cls cls;
    public Classificado(Registro r, Cls c) { registro = r; cls = c; }
  }

  public static final class Aviso {
    public final String titulo;
    public final String corpo;
    public final String tag;
    public Aviso(String t, String c, String g) { titulo = t; corpo = c; tag = g; }
  }

  // --------------------------------------------------------- linhas -> objetos
  /** Cabeçalho + linhas -> lista de (coluna -> valor). Cabeçalho repetido: vale a 1ª. */
  public static List<Map<String, String>> matrizParaObjetos(List<List<String>> matriz) {
    List<List<String>> linhas = new ArrayList<List<String>>();
    for (List<String> l : matriz) {
      boolean algum = false;
      for (String c : l) if (!Texto.trim(c).isEmpty()) { algum = true; break; }
      if (algum) linhas.add(l);
    }
    List<Map<String, String>> saida = new ArrayList<Map<String, String>>();
    if (linhas.size() < 2) return saida;
    List<String> cab = new ArrayList<String>();
    for (String h : linhas.get(0)) cab.add(Texto.trim(h));
    for (int n = 1; n < linhas.size(); n++) {
      List<String> l = linhas.get(n);
      Map<String, String> o = new LinkedHashMap<String, String>();
      for (int i = 0; i < cab.size(); i++) {
        String h = cab.get(i);
        if (h.isEmpty() || o.containsKey(h)) continue;
        o.put(h, i < l.size() ? Texto.trim(l.get(i)) : "");
      }
      saida.add(o);
    }
    return saida;
  }

  public static List<Map<String, String>> csvParaObjetos(String texto) {
    return matrizParaObjetos(Planilha.parseCsv(texto));
  }

  // ------------------------------------------------------------- registros
  private static String pegar(Map<String, String> mapa, String... alias) {
    for (String a : alias) {
      String chave = Texto.normalizarChave(a);
      if (mapa.containsKey(chave)) return mapa.get(chave);
    }
    return null;
  }

  private static String ouVazio(String s) { return s == null ? "" : s; }

  public static Registro normalizarRegistro(Map<String, String> bruto) {
    Map<String, String> mapa = new HashMap<String, String>();
    for (Map.Entry<String, String> e : bruto.entrySet()) {
      String nk = Texto.normalizarChave(e.getKey());
      if (!mapa.containsKey(nk)) mapa.put(nk, e.getValue());
    }
    Registro r = new Registro();
    r.item = Texto.trim(ouVazio(pegar(mapa, "Item")));
    r.roi = pegar(mapa, "ROI_Prev_%", "ROI PREV %", "ROI");
    r.acaoTexto = ouVazio(pegar(mapa, "Ação", "Acao", "DECISÃO", "DECISAO"));
    r.entrada = pegar(mapa, "Alvo_Entrada", "ENTRADA");
    r.saida = pegar(mapa, "Alvo_Saída", "Alvo_Saida", "SAÍDA", "SAIDA");
    return r;
  }

  public static List<Registro> normalizarTodos(List<Map<String, String>> brutos) {
    List<Registro> l = new ArrayList<Registro>();
    for (Map<String, String> b : brutos) l.add(normalizarRegistro(b));
    return l;
  }

  // ---------------------------------------------------------------- mescla
  public static boolean valorPreenchido(String v) {
    return v != null && !Texto.trim(v).isEmpty();
  }

  private static String escolher(String principal, String secundario) {
    return valorPreenchido(principal) ? principal : secundario;
  }

  static Registro mesclarPar(Registro p, Registro s) {
    Registro o = new Registro();
    o.item = escolher(p.item, s.item);
    o.roi = escolher(p.roi, s.roi);
    o.acaoTexto = escolher(p.acaoTexto, s.acaoTexto);
    o.entrada = escolher(p.entrada, s.entrada);
    o.saida = escolher(p.saida, s.saida);
    return o;
  }

  private static Map<String, Registro> porItem(List<Registro> registros) {
    Map<String, Registro> mapa = new LinkedHashMap<String, Registro>();
    for (Registro r : registros) {
      if (r.item.isEmpty()) continue;
      String chave = Texto.minusculas(Texto.trim(r.item));
      if (!mapa.containsKey(chave)) mapa.put(chave, r); // duplicata na mesma fonte: mantém a 1ª
    }
    return mapa;
  }

  public static List<Registro> mesclarFontes(List<Registro> principal, List<Registro> secundario) {
    Map<String, Registro> mp = porItem(principal);
    Map<String, Registro> ms = porItem(secundario);
    Set<String> chaves = new LinkedHashSet<String>(mp.keySet());
    chaves.addAll(ms.keySet());
    List<Registro> out = new ArrayList<Registro>();
    for (String k : chaves) {
      Registro p = mp.get(k);
      Registro s = ms.get(k);
      out.add(p != null && s != null ? mesclarPar(p, s) : (p != null ? p : s));
    }
    return out;
  }

  // ---------------------------------------------------------- classificação
  public static Cls classificarAcao(String acaoBruta) {
    String acao = Texto.semAcento(Texto.trim(acaoBruta));
    Cls c = new Cls();
    c.tipo = "other";
    if (acao.isEmpty()) return c;
    if (acao.contains("COMPRAR")) {
      c.tipo = "buy";
      c.alerta = acao.contains("QUEDA") ? "queda 24h" : null;
      return c;
    }
    if (acao.contains("VENDER")) {
      c.tipo = "sell";
      if (acao.contains("Stop Loss")) c.alerta = "stop loss";
      else if (acao.contains("Lucro Disponivel")) c.alerta = "lucro disponível";
      return c;
    }
    return c; // vetado / perto da entrada / prejuízo / aguardando: nenhum é sinal
  }

  public static List<Classificado> classificar(List<Registro> registros) {
    List<Classificado> l = new ArrayList<Classificado>();
    for (Registro r : registros) l.add(new Classificado(r, classificarAcao(r.acaoTexto)));
    return l;
  }

  // ---------------------------------------------------- o que mudou na leitura
  public static Map<String, String> estadoDosItens(List<Classificado> lista) {
    Map<String, String> mapa = new LinkedHashMap<String, String>();
    for (Classificado x : lista) if (!x.registro.item.isEmpty()) mapa.put(x.registro.item, x.cls.tipo);
    return mapa;
  }

  public static List<Classificado> novosSinais(List<Classificado> lista, Map<String, String> antes) {
    List<Classificado> novos = new ArrayList<Classificado>();
    for (Classificado x : lista) {
      String nome = x.registro.item;
      if (nome.isEmpty() || (!x.cls.tipo.equals("buy") && !x.cls.tipo.equals("sell"))) continue;
      if (!x.cls.tipo.equals(antes.get(nome))) novos.add(x);
    }
    return novos;
  }

  // ------------------------------------------------------ texto da notificação
  private static final int MAX_SEPARADAS = 3;
  private static final String VERDE = "🟢";
  private static final String VERMELHO = "🔴";
  private static final String SINO = "🔔";

  public static Aviso descreverSinal(Registro r, Cls cls) {
    String nome = r.item.isEmpty() ? "Item" : r.item;
    List<String> partes = new ArrayList<String>();
    if (r.roi != null) partes.add("ROI " + Texto.fmtPct(Texto.limparNumero(r.roi)));
    if (cls.tipo.equals("buy") && valorPreenchido(r.entrada)) partes.add("Entrada " + Texto.fmtNumero(Texto.limparNumero(r.entrada), 4));
    if (cls.tipo.equals("sell") && valorPreenchido(r.saida)) partes.add("Saída " + Texto.fmtNumero(Texto.limparNumero(r.saida), 4));
    if (cls.alerta != null) partes.add(cls.alerta);
    StringBuilder corpo = new StringBuilder();
    for (int i = 0; i < partes.size(); i++) { if (i > 0) corpo.append(" · "); corpo.append(partes.get(i)); }
    return new Aviso(
        (cls.tipo.equals("buy") ? VERDE + " COMPRAR — " : VERMELHO + " VENDER — ") + nome,
        corpo.toString(),
        "sfl-" + Texto.normalizarChave(nome) + "-" + cls.tipo);
  }

  /** Até 3 avisos separados; mais que isso vira UM resumo. */
  public static List<Aviso> descreverSinais(List<Classificado> lista) {
    List<Aviso> out = new ArrayList<Aviso>();
    if (lista.isEmpty()) return out;
    if (lista.size() <= MAX_SEPARADAS) {
      for (Classificado x : lista) out.add(descreverSinal(x.registro, x.cls));
      return out;
    }
    StringBuilder nomes = new StringBuilder();
    for (int i = 0; i < Math.min(5, lista.size()); i++) {
      Classificado x = lista.get(i);
      if (i > 0) nomes.append(" · ");
      nomes.append(x.cls.tipo.equals("buy") ? VERDE + " " : VERMELHO + " ");
      nomes.append(x.registro.item.isEmpty() ? "?" : x.registro.item);
    }
    if (lista.size() > 5) nomes.append(" …");
    out.add(new Aviso(SINO + " " + lista.size() + " novos sinais", nomes.toString(), "sfl-resumo"));
    return out;
  }
}
