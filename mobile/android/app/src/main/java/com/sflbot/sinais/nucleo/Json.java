package com.sflbot.sinais.nucleo;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Leitor de JSON mínimo (objeto -> Map, lista -> List, número -> Double,
 * texto -> String, true/false -> Boolean, null -> null). Existe para o núcleo
 * não depender do org.json do Android e poder ser testado no JDK puro.
 */
public final class Json {
  private final String s;
  private int i = 0;

  private Json(String s) { this.s = s; }

  public static Object ler(String texto) {
    Json j = new Json(texto == null ? "" : texto);
    j.espacos();
    Object v = j.valor();
    j.espacos();
    if (j.i != j.s.length()) throw new IllegalArgumentException("JSON: sobrou texto na posição " + j.i);
    return v;
  }

  @SuppressWarnings("unchecked")
  public static Map<String, Object> lerObjeto(String texto) {
    Object o = ler(texto);
    if (!(o instanceof Map)) throw new IllegalArgumentException("JSON: esperava um objeto");
    return (Map<String, Object>) o;
  }

  private void espacos() {
    while (i < s.length()) {
      char c = s.charAt(i);
      if (c == ' ' || c == '\t' || c == '\n' || c == '\r') i++;
      else break;
    }
  }

  private IllegalArgumentException erro(String m) {
    return new IllegalArgumentException("JSON: " + m + " na posição " + i);
  }

  private Object valor() {
    if (i >= s.length()) throw erro("fim inesperado");
    char c = s.charAt(i);
    if (c == '{') return objeto();
    if (c == '[') return lista();
    if (c == '"') return texto();
    if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
    if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
    if (s.startsWith("null", i)) { i += 4; return null; }
    return numero();
  }

  private Map<String, Object> objeto() {
    Map<String, Object> m = new LinkedHashMap<String, Object>();
    i++; // {
    espacos();
    if (i < s.length() && s.charAt(i) == '}') { i++; return m; }
    while (true) {
      espacos();
      if (i >= s.length() || s.charAt(i) != '"') throw erro("esperava o nome do campo");
      String k = texto();
      espacos();
      if (i >= s.length() || s.charAt(i) != ':') throw erro("esperava ':'");
      i++;
      espacos();
      m.put(k, valor());
      espacos();
      if (i >= s.length()) throw erro("objeto não fechado");
      char c = s.charAt(i++);
      if (c == '}') return m;
      if (c != ',') throw erro("esperava ',' ou '}'");
    }
  }

  private List<Object> lista() {
    List<Object> l = new ArrayList<Object>();
    i++; // [
    espacos();
    if (i < s.length() && s.charAt(i) == ']') { i++; return l; }
    while (true) {
      espacos();
      l.add(valor());
      espacos();
      if (i >= s.length()) throw erro("lista não fechada");
      char c = s.charAt(i++);
      if (c == ']') return l;
      if (c != ',') throw erro("esperava ',' ou ']'");
    }
  }

  private String texto() {
    StringBuilder sb = new StringBuilder();
    i++; // "
    while (true) {
      if (i >= s.length()) throw erro("texto não fechado");
      char c = s.charAt(i++);
      if (c == '"') return sb.toString();
      if (c != '\\') { sb.append(c); continue; }
      if (i >= s.length()) throw erro("escape incompleto");
      char e = s.charAt(i++);
      switch (e) {
        case 'n': sb.append('\n'); break;
        case 't': sb.append('\t'); break;
        case 'r': sb.append('\r'); break;
        case 'b': sb.append('\b'); break;
        case 'f': sb.append('\f'); break;
        case 'u':
          if (i + 4 > s.length()) throw erro("\\u incompleto");
          try {
            sb.append((char) Integer.parseInt(s.substring(i, i + 4), 16));
          } catch (NumberFormatException ex) {
            throw erro("\\u inválido");
          }
          i += 4;
          break;
        default: sb.append(e); // \" \\ \/
      }
    }
  }

  private Object numero() {
    int ini = i;
    while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
    if (ini == i) throw erro("valor inesperado");
    try {
      return Double.valueOf(s.substring(ini, i));
    } catch (NumberFormatException e) {
      throw erro("número inválido");
    }
  }

  // ---- helpers de leitura "à la JavaScript" para a configuração ----

  /** Verdade do JS: false, 0, NaN, "", null/undefined são falsos. */
  public static boolean verdadeiro(Object v) {
    if (v == null) return false;
    if (v instanceof Boolean) return (Boolean) v;
    if (v instanceof Double) { double d = (Double) v; return d != 0 && !Double.isNaN(d); }
    if (v instanceof String) return !((String) v).isEmpty();
    return true;
  }

  /** String(v || '') do JS. */
  public static String texto(Object v) {
    if (!verdadeiro(v)) return "";
    if (v instanceof Double) {
      double d = (Double) v;
      if (d == Math.rint(d) && Math.abs(d) < 1e15) return String.valueOf((long) d);
      return String.valueOf(d);
    }
    return String.valueOf(v);
  }

  /** Number(v) do JS (texto vazio ou inválido -> 0 / NaN tratado como 0). */
  public static double numero(Object v) {
    if (v instanceof Double) return Double.isNaN((Double) v) ? 0 : (Double) v;
    if (v instanceof Boolean) return ((Boolean) v) ? 1 : 0;
    if (v instanceof String) {
      String t = Texto.trim((String) v);
      if (t.isEmpty()) return 0;
      try {
        double d = Double.parseDouble(t);
        return (Double.isNaN(d) || Double.isInfinite(d)) ? 0 : d;
      } catch (NumberFormatException e) {
        return 0;
      }
    }
    return 0;
  }
}
