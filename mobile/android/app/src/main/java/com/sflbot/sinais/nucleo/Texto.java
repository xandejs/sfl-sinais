package com.sflbot.sinais.nucleo;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Helpers de texto/número que imitam o comportamento do JavaScript usado em
 * lib/dados.js (trim, toLowerCase, parseFloat, toLocaleString('pt-BR')...).
 * Java puro: roda no Android e no JDK (é o que permite testar no computador).
 */
public final class Texto {
  private Texto() {}

  // Espaços que o String.prototype.trim() do JS remove (ASCII + Unicode + BOM).
  private static boolean espaco(char c) {
    return c == ' ' || (c >= 9 && c <= 13) || c == 0xA0 || c == 0x1680
        || (c >= 0x2000 && c <= 0x200A) || c == 0x2028 || c == 0x2029
        || c == 0x202F || c == 0x205F || c == 0x3000 || c == 0xFEFF;
  }

  public static String trim(String s) {
    if (s == null) return "";
    int i = 0;
    int f = s.length();
    while (i < f && espaco(s.charAt(i))) i++;
    while (f > i && espaco(s.charAt(f - 1))) f--;
    return s.substring(i, f);
  }

  public static String minusculas(String s) {
    return s.toLowerCase(Locale.ROOT);
  }

  private static final Pattern MARCAS = Pattern.compile("[̀-ͯ]");

  public static String semAcento(String s) {
    if (s == null) return "";
    return MARCAS.matcher(Normalizer.normalize(s, Normalizer.Form.NFD)).replaceAll("");
  }

  /** "Ação" / "ACAO" / "ROI PREV %" -> chave comparável (igual ao JS). */
  public static String normalizarChave(String s) {
    String t = minusculas(trim(s));
    t = semAcento(t);
    StringBuilder sb = new StringBuilder();
    boolean emEspaco = false;
    for (int i = 0; i < t.length(); i++) {
      char c = t.charAt(i);
      if (espaco(c)) {
        if (!emEspaco) sb.append('_');
        emEspaco = true;
      } else {
        sb.append(c);
        emEspaco = false;
      }
    }
    return sb.toString();
  }

  private static final Pattern PREFIXO_FLOAT = Pattern.compile("^[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?");

  /** parseFloat do JS: lê o prefixo numérico; sem número -> NaN. */
  public static double parseFloatJs(String s) {
    Matcher m = PREFIXO_FLOAT.matcher(trim(s));
    if (!m.find()) return Double.NaN;
    try {
      return Double.parseDouble(m.group());
    } catch (NumberFormatException e) {
      return Double.NaN;
    }
  }

  private static final Pattern MOEDA = Pattern.compile("^(R\\$|US\\$|\\$|€|£)\\s*", Pattern.CASE_INSENSITIVE);
  private static final Pattern EXPOENTE = Pattern.compile("[eE]([+-]?\\d+)$");

  private static String tiraPrimeiroPercentual(String s) {
    int i = s.indexOf('%');
    return i < 0 ? s : s.substring(0, i) + s.substring(i + 1);
  }

  /**
   * Número escrito em pt-BR ou en-US. Com os dois separadores o ÚLTIMO é o
   * decimal; separador repetido é milhar; um só é decimal. Sem número -> 0.
   */
  public static double limparNumero(String texto) {
    if (texto == null) return 0;
    String s = trim(tiraPrimeiroPercentual(trim(texto)));
    s = MOEDA.matcher(s).replaceFirst("");
    if (s.isEmpty()) return 0;
    String exp = "";
    Matcher me = EXPOENTE.matcher(s);
    if (me.find()) {
      exp = "e" + me.group(1);
      s = s.substring(0, me.start());
    }
    int ultV = s.lastIndexOf(',');
    int ultP = s.lastIndexOf('.');
    if (ultV >= 0 && ultP >= 0) {
      if (ultV > ultP) {
        s = s.replace(".", "");
        s = s.replaceFirst(",", ".");
      } else {
        s = s.replace(",", "");
      }
    } else if (ultV >= 0) {
      if (s.indexOf(',') != ultV) s = s.replace(",", "");
      else s = s.replaceFirst(",", ".");
    } else if (ultP >= 0 && s.indexOf('.') != ultP) {
      s = s.replace(".", "");
    }
    double n = parseFloatJs(s + exp);
    return (Double.isNaN(n) || Double.isInfinite(n)) ? 0 : n;
  }

  /** toLocaleString('pt-BR', {minimumFractionDigits: casas, maximumFractionDigits: casas}). */
  public static String fmtNumero(double n, int casas) {
    casas = Math.min(20, Math.max(0, casas));
    boolean negativo = n < 0 || (n == 0 && 1 / n < 0);
    // BigDecimal.valueOf usa a representação decimal mais curta, como o ICU do JS
    // (1,005 -> 1,01), e HALF_UP = "arredonda metade para longe do zero".
    String plano = BigDecimal.valueOf(Math.abs(n)).setScale(casas, RoundingMode.HALF_UP).toPlainString();
    String inteiro = plano;
    String frac = "";
    int p = plano.indexOf('.');
    if (p >= 0) {
      inteiro = plano.substring(0, p);
      frac = plano.substring(p + 1);
    }
    StringBuilder sb = new StringBuilder();
    for (int i = 0; i < inteiro.length(); i++) {
      if (i > 0 && (inteiro.length() - i) % 3 == 0) sb.append('.');
      sb.append(inteiro.charAt(i));
    }
    String r = sb.toString();
    if (!frac.isEmpty()) r += "," + frac;
    return (negativo ? "-" : "") + r;
  }

  public static String fmtPct(double n) {
    double v = Math.abs(n) < 0.05 ? 0 : n;
    return (v > 0 ? "+" : "") + fmtNumero(v, 1) + "%";
  }
}
