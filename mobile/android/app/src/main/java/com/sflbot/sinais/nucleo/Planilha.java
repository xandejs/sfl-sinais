package com.sflbot.sinais.nucleo;

import java.net.URI;
import java.net.URLDecoder;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Porte de lib/planilha.js + a leitura de CSV de lib/dados.js. */
public final class Planilha {
  private Planilha() {}

  // ------------------------------------------------------------------ CSV
  public static List<List<String>> parseCsv(String texto) {
    List<List<String>> linhas = new ArrayList<List<String>>();
    StringBuilder campo = new StringBuilder();
    List<String> linha = new ArrayList<String>();
    boolean dentroDeAspas = false;
    String s = texto == null ? "" : texto;
    if (s.startsWith("﻿")) s = s.substring(1);
    s = s.replace("\r\n", "\n").replace('\r', '\n');

    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (dentroDeAspas) {
        if (c == '"') {
          if (i + 1 < s.length() && s.charAt(i + 1) == '"') { campo.append('"'); i++; }
          else dentroDeAspas = false;
        } else {
          campo.append(c);
        }
      } else if (c == '"' && campo.length() == 0) {
        dentroDeAspas = true;
      } else if (c == ',') {
        linha.add(campo.toString()); campo.setLength(0);
      } else if (c == '\n') {
        linha.add(campo.toString()); linhas.add(linha);
        linha = new ArrayList<String>(); campo.setLength(0);
      } else {
        campo.append(c);
      }
    }
    if (campo.length() > 0 || !linha.isEmpty()) { linha.add(campo.toString()); linhas.add(linha); }

    List<List<String>> saida = new ArrayList<List<String>>();
    for (List<String> l : linhas) {
      if (l.size() == 1 && Texto.trim(l.get(0)).isEmpty()) continue;
      saida.add(l);
    }
    return saida;
  }

  // ------------------------------------------------------------ intervalo
  public static final class Intervalo {
    public boolean ok;
    public String erro;
    public boolean tudo;
    public Integer c1, r1, c2, r2; // null = aberto
  }

  static int colParaIndice(String letras) {
    int n = 0;
    String u = letras.toUpperCase(Locale.ROOT);
    for (int i = 0; i < u.length(); i++) n = n * 26 + (u.charAt(i) - 64);
    return n - 1;
  }

  private static final Pattern CANTO = Pattern.compile("^([A-Za-z]{1,3})?(\\d{1,7})?$");

  private static Integer[] parseCanto(String txt) {
    Matcher m = CANTO.matcher(txt);
    if (!m.find() || (m.group(1) == null && m.group(2) == null)) return null;
    Integer c = m.group(1) != null ? Integer.valueOf(colParaIndice(m.group(1))) : null;
    Integer r = m.group(2) != null ? Integer.valueOf(Integer.parseInt(m.group(2)) - 1) : null;
    return new Integer[] {c, r};
  }

  private static Intervalo invalido(String erro) {
    Intervalo r = new Intervalo();
    r.ok = false;
    r.erro = erro;
    return r;
  }

  public static Intervalo parseIntervalo(String texto) {
    String t = (texto == null ? "" : texto).replaceAll("[\\s$ ﻿]", "");
    Intervalo r = new Intervalo();
    if (t.isEmpty()) { r.ok = true; r.tudo = true; return r; }
    String[] partes = t.split(":", -1);
    if (partes.length > 2) return invalido("Intervalo inválido. Exemplos: B2:F20, C5, B:D.");
    Integer[] a = parseCanto(partes[0]);
    Integer[] b = partes.length == 2 ? parseCanto(partes[1]) : a;
    if (a == null || b == null) return invalido("Intervalo inválido. Exemplos: B2:F20, C5, B:D.");
    if (a[1] != null && a[1] < 0) return invalido("As linhas começam em 1.");
    if (b[1] != null && b[1] < 0) return invalido("As linhas começam em 1.");
    r.ok = true;
    r.tudo = false;
    r.c1 = a[0]; r.r1 = a[1];
    r.c2 = partes.length == 2 ? b[0] : a[0];
    r.r2 = partes.length == 2 ? b[1] : a[1];
    if (r.c1 != null && r.c2 != null && r.c1 > r.c2) { Integer x = r.c1; r.c1 = r.c2; r.c2 = x; }
    if (r.r1 != null && r.r2 != null && r.r1 > r.r2) { Integer x = r.r1; r.r1 = r.r2; r.r2 = x; }
    return r;
  }

  public static List<List<String>> fatiar(List<List<String>> matriz, Intervalo iv) {
    int larg = 0;
    for (List<String> l : matriz) larg = Math.max(larg, l.size());
    List<List<String>> saida = new ArrayList<List<String>>();
    if (iv == null || iv.tudo) {
      for (List<String> l : matriz) {
        List<String> nova = new ArrayList<String>();
        for (int i = 0; i < larg; i++) nova.add(i < l.size() ? l.get(i) : "");
        saida.add(nova);
      }
      return saida;
    }
    int c1 = iv.c1 == null ? 0 : iv.c1;
    int c2 = iv.c2 == null ? larg - 1 : iv.c2;
    int r1 = iv.r1 == null ? 0 : iv.r1;
    int r2 = iv.r2 == null ? matriz.size() - 1 : Math.min(iv.r2, matriz.size() - 1);
    for (int r = r1; r <= r2; r++) {
      List<String> l = r < matriz.size() ? matriz.get(r) : new ArrayList<String>();
      List<String> nova = new ArrayList<String>();
      for (int c = c1; c <= c2; c++) nova.add(c < l.size() ? l.get(c) : "");
      saida.add(nova);
    }
    return saida;
  }

  // O Google devolve uma página de login em HTML (status 200) quando a planilha
  // não está compartilhada — isso não é CSV.
  private static final Pattern HTML = Pattern.compile("^[\\s﻿ ]*(<!doctype html|<html|<head|<body)", Pattern.CASE_INSENSITIVE);

  public static boolean pareceHtml(String texto) {
    String t = texto == null ? "" : texto;
    if (t.length() > 200) t = t.substring(0, 200);
    return HTML.matcher(t).find();
  }

  // ------------------------------------------------------------ resolverUrl
  public static final class Url {
    public boolean ok;
    public String url;
    public String erro;
  }

  private static Url ok(String url) { Url u = new Url(); u.ok = true; u.url = url; return u; }
  private static Url falha(String erro) { Url u = new Url(); u.ok = false; u.erro = erro; return u; }

  private static final Pattern GOOGLE = Pattern.compile("(^|\\.)google\\.com$");
  private static final Pattern GID_HASH = Pattern.compile("[#&?]gid=(\\d+)");
  private static final Pattern PUB = Pattern.compile("^/spreadsheets/d/e/([^/]+)");
  private static final Pattern PUB_ANTIGO = Pattern.compile("^/spreadsheets/d/([^/]+)/pub/?$");
  private static final Pattern DOC = Pattern.compile("^/spreadsheets/d/([^/]+)");
  private static final Pattern SUFIXO = Pattern.compile("^(/(edit|view|preview|htmlview|copy)?/?)?$");
  private static final Pattern SO_DIGITOS = Pattern.compile("^\\d+$");

  private static String parametro(String consulta, String nome) {
    if (consulta == null) return null;
    for (String par : consulta.split("&")) {
      int i = par.indexOf('=');
      String k = i < 0 ? par : par.substring(0, i);
      if (!k.equals(nome)) continue;
      String v = i < 0 ? "" : par.substring(i + 1);
      try { return URLDecoder.decode(v, "UTF-8"); } catch (Exception e) { return v; }
    }
    return null;
  }

  private static String codificar(String s) {
    try {
      // igual ao encodeURIComponent do JS: preserva ! ~ * ' ( )
      return java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")
          .replace("%21", "!").replace("%7E", "~").replace("%27", "'").replace("%28", "(").replace("%29", ")");
    } catch (Exception e) {
      return s;
    }
  }

  public static Url resolverUrl(String link, String aba) {
    link = Texto.trim(link);
    aba = Texto.trim(aba);
    if (link.isEmpty()) return falha("Planilha sem link.");
    URI u;
    try {
      u = new URI(link.replace(" ", "%20"));
    } catch (Exception e) {
      return falha("Link inválido.");
    }
    if (u.getScheme() == null || u.getHost() == null) return falha("Link inválido.");
    String host = u.getHost().toLowerCase(Locale.ROOT);
    String pathname = u.getRawPath() == null || u.getRawPath().isEmpty() ? "/" : u.getRawPath();
    if (!GOOGLE.matcher(host).find() || !pathname.startsWith("/spreadsheets/")) return ok(link);

    // /spreadsheets/u/1/d/ID/edit == /spreadsheets/d/ID/edit (várias contas logadas)
    String caminho = pathname.replaceFirst("^/spreadsheets/u/\\d+/", "/spreadsheets/");
    String hash = u.getRawFragment() == null ? "" : "#" + u.getRawFragment();
    Matcher hg = GID_HASH.matcher(hash);
    String gidQuery = parametro(u.getRawQuery(), "gid");
    String gidLink = (gidQuery != null && !gidQuery.isEmpty()) ? gidQuery : (hg.find() ? hg.group(1) : "");
    boolean numerica = SO_DIGITOS.matcher(aba).find();

    Matcher pub = PUB.matcher(caminho);
    boolean ePub = pub.find();
    Matcher pubAntigo = PUB_ANTIGO.matcher(caminho);
    boolean ePubAntigo = !ePub && pubAntigo.find();
    if (ePub || ePubAntigo) {
      String base = ePub
          ? "https://docs.google.com/spreadsheets/d/e/" + pub.group(1) + "/pub"
          : "https://docs.google.com/spreadsheets/d/" + pubAntigo.group(1) + "/pub";
      if (!aba.isEmpty() && !numerica) {
        return falha("Link publicado só aceita a aba pelo número (gid, o número depois de \"gid=\" na barra de endereço). Ou cole o link normal da planilha para usar o nome da aba.");
      }
      String gidParam = parametro(u.getRawQuery(), "gid");
      String gid = !aba.isEmpty() ? aba : (gidParam != null ? gidParam : "");
      return ok(base + "?" + (!gid.isEmpty() ? "gid=" + gid + "&single=true&" : "") + "output=csv");
    }

    Matcher d = DOC.matcher(caminho);
    if (d.find()) {
      String resto = caminho.substring(("/spreadsheets/d/" + d.group(1)).length());
      if (SUFIXO.matcher(resto).find()) {
        String base = "https://docs.google.com/spreadsheets/d/" + d.group(1);
        if (!aba.isEmpty() && !numerica) {
          return ok(base + "/gviz/tq?tqx=out:csv&sheet=" + codificar(aba));
        }
        String gid = !aba.isEmpty() ? aba : gidLink;
        return ok(base + "/export?format=csv" + (!gid.isEmpty() ? "&gid=" + gid : ""));
      }
    }
    return ok(link); // já é um link de export/gviz/etc.
  }
}
