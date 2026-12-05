package com.sflbot.sinais;

import android.content.Context;
import android.content.SharedPreferences;

import com.sflbot.sinais.nucleo.Json;

import org.json.JSONObject;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Configuração do app (o mesmo JSON que a interface edita). A interface grava
 * o JSON inteiro; o serviço em segundo plano lê daqui a cada ciclo, então uma
 * mudança nos links/intervalos vale sem reiniciar nada.
 */
final class Armazenamento {
  private static final String PREFS = "sfl";
  private static final String CHAVE_CONFIG = "config";

  private Armazenamento() {}

  private static SharedPreferences prefs(Context c) {
    return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  static String lerJson(Context c) {
    return prefs(c).getString(CHAVE_CONFIG, "");
  }

  static void salvarJson(Context c, String json) {
    prefs(c).edit().putString(CHAVE_CONFIG, json).commit();
  }

  /** Configuração já lida; JSON ausente ou quebrado = vazia (nada a vigiar). */
  static Map<String, Object> lerConfig(Context c) {
    try {
      String j = lerJson(c);
      return j.isEmpty() ? new LinkedHashMap<String, Object>() : Json.lerObjeto(j);
    } catch (RuntimeException e) {
      return new LinkedHashMap<String, Object>();
    }
  }

  /**
   * O vigia em segundo plano roda quando a opção "continuar vigiando" está
   * ligada (em desktop: fecharParaBandeja) e as notificações estão ligadas.
   */
  static boolean vigiaLigado(Context c) {
    Map<String, Object> cfg = lerConfig(c);
    return Json.verdadeiro(cfg.get("fecharParaBandeja")) && !Boolean.FALSE.equals(cfg.get("notifyEnabled"));
  }

  static boolean iniciarComCelular(Context c) {
    return Json.verdadeiro(lerConfig(c).get("iniciarComSistema"));
  }

  /** Botão "Parar" da notificação: desliga a opção no JSON, para a interface refletir. */
  static void desligarVigia(Context c) {
    try {
      String j = lerJson(c);
      JSONObject o = j.isEmpty() ? new JSONObject() : new JSONObject(j);
      o.put("fecharParaBandeja", false);
      salvarJson(c, o.toString());
    } catch (Exception e) {
      // sem configuração legível: não há o que desligar
    }
  }
}
