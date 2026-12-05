import com.sflbot.sinais.nucleo.Dados;
import com.sflbot.sinais.nucleo.Json;
import com.sflbot.sinais.nucleo.Vigia;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Roda os mesmos cenários que o teste em JS (test/cruzado.test.js) contra o
 * núcleo Java e escreve o resultado em JSON, para os dois serem comparados.
 * Uso: java Cruzado cenarios.json saida.json
 */
public class Cruzado {
  static String esc(String s) {
    StringBuilder sb = new StringBuilder("\"");
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c == '"') sb.append("\\\"");
      else if (c == '\\') sb.append("\\\\");
      else if (c == '\n') sb.append("\\n");
      else if (c == '\r') sb.append("\\r");
      else if (c == '\t') sb.append("\\t");
      else if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
      else sb.append(c);
    }
    return sb.append('"').toString();
  }

  @SuppressWarnings("unchecked")
  public static void main(String[] args) throws Exception {
    String entrada = new String(Files.readAllBytes(Paths.get(args[0])), StandardCharsets.UTF_8);
    List<Object> cenarios = (List<Object>) Json.ler(entrada);
    StringBuilder out = new StringBuilder("[");
    for (int ci = 0; ci < cenarios.size(); ci++) {
      Map<String, Object> cen = (Map<String, Object>) cenarios.get(ci);
      final Map<String, Object> cfg = (Map<String, Object>) cen.get("cfg");
      final long[] relogio = {1000000L};
      final Map<String, Object>[] csvAtual = new Map[1];
      final List<String> urls = new ArrayList<String>();
      final List<Dados.Aviso> avisos = new ArrayList<Dados.Aviso>();
      final Vigia.Estado[] ciclo = new Vigia.Estado[1];

      Vigia v = new Vigia(
          new Vigia.Rede() {
            public String buscar(String url) throws Exception {
              urls.add(url);
              Object r = csvAtual[0].get(url);
              if (r == null) throw new Exception("sem dados");
              if (r instanceof Map) throw new Exception((String) ((Map<String, Object>) r).get("erro"));
              return (String) r;
            }
          },
          new Vigia.Configuracao() { public Map<String, Object> obter() { return cfg; } },
          new Vigia.Avisos() { public void notificar(List<Dados.Aviso> a) { avisos.addAll(a); } },
          new Vigia.Relogio() { public long agora() { return relogio[0]; } },
          new Vigia.AoCiclo() { public void concluido(Vigia.Estado e) { ciclo[0] = e; } });

      List<Object> passos = (List<Object>) cen.get("passos");
      if (ci > 0) out.append(",");
      out.append("[");
      for (int pi = 0; pi < passos.size(); pi++) {
        Map<String, Object> p = (Map<String, Object>) passos.get(pi);
        relogio[0] += (long) Json.numero(p.get("avancarMs"));
        csvAtual[0] = (Map<String, Object>) p.get("csv");
        urls.clear(); avisos.clear(); ciclo[0] = null;
        v.ciclo(Boolean.TRUE.equals(p.get("forcar")));

        if (pi > 0) out.append(",");
        out.append("{\"urls\":[");
        for (int i = 0; i < urls.size(); i++) { if (i > 0) out.append(","); out.append(esc(urls.get(i))); }
        out.append("],\"avisos\":[");
        for (int i = 0; i < avisos.size(); i++) {
          Dados.Aviso a = avisos.get(i);
          if (i > 0) out.append(",");
          out.append("{\"titulo\":").append(esc(a.titulo)).append(",\"corpo\":").append(esc(a.corpo)).append(",\"tag\":").append(esc(a.tag)).append("}");
        }
        out.append("],\"ciclo\":");
        if (ciclo[0] == null) out.append("null");
        else out.append("{\"ok\":").append(ciclo[0].ok).append(",\"erro\":").append(esc(ciclo[0].erro)).append(",\"tarefas\":").append(ciclo[0].tarefas).append("}");
        out.append("}");
      }
      out.append("]");
    }
    out.append("]");
    Files.write(Paths.get(args[1]), out.toString().getBytes(StandardCharsets.UTF_8));
  }
}
