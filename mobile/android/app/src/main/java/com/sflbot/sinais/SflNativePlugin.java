package com.sflbot.sinais;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Ponte entre a interface (a mesma do desktop) e o Android. O JS enxerga isto
 * como window.api (ver web/android-shim.js).
 */
@CapacitorPlugin(
    name = "SflNative",
    permissions = {@Permission(alias = "notificacoes", strings = {Manifest.permission.POST_NOTIFICATIONS})})
public class SflNativePlugin extends Plugin {
  // Busca de planilha pode levar até 20 s: não pode prender a fila de chamadas do Capacitor.
  private final ExecutorService rede = Executors.newCachedThreadPool();
  private final RedeHttp http = new RedeHttp();

  /** Baixa o CSV. Responde { ok, csv } ou { ok:false, error }, como o desktop. */
  @PluginMethod
  public void fetchText(final PluginCall call) {
    final String url = call.getString("url", "");
    rede.execute(new Runnable() {
      @Override public void run() {
        JSObject r = new JSObject();
        try {
          String csv = http.buscar(url == null ? "" : url.trim());
          r.put("ok", true);
          r.put("csv", csv);
        } catch (Exception e) {
          r.put("ok", false);
          r.put("error", e.getMessage() == null ? "Falha desconhecida ao buscar os dados." : e.getMessage());
        }
        call.resolve(r);
      }
    });
  }

  @PluginMethod
  public void getConfig(PluginCall call) {
    JSObject r = new JSObject();
    r.put("json", Armazenamento.lerJson(getContext()));
    call.resolve(r);
  }

  /** Guarda a configuração e avisa o vigia (se estiver de pé) para reavaliar. */
  @PluginMethod
  public void setConfig(PluginCall call) {
    String json = call.getString("json", "");
    Armazenamento.salvarJson(getContext(), json == null ? "" : json);
    if (VigiaService.rodando) iniciarServico();
    call.resolve();
  }

  /** Liga o vigia (pede a permissão de notificação antes, no Android 13+). */
  @PluginMethod
  public void vigiaLigar(PluginCall call) {
    if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notificacoes") != PermissionState.GRANTED) {
      requestPermissionForAlias("notificacoes", call, "aposPermissao");
      return;
    }
    ligarEResponder(call);
  }

  /** Só a permissão de notificação (avisos com o app aberto, sem o vigia). */
  @PluginMethod
  public void pedirPermissao(PluginCall call) {
    if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notificacoes") != PermissionState.GRANTED) {
      requestPermissionForAlias("notificacoes", call, "aposPermissaoSimples");
      return;
    }
    call.resolve(estadoAtual());
  }

  @PermissionCallback
  private void aposPermissaoSimples(PluginCall call) {
    call.resolve(estadoAtual());
  }

  @PermissionCallback
  private void aposPermissao(PluginCall call) {
    ligarEResponder(call); // mesmo sem permissão o estado volta com notificacoes:false
  }

  private void ligarEResponder(PluginCall call) {
    if (notificacoesPermitidas()) iniciarServico();
    call.resolve(estadoAtual());
  }

  @PluginMethod
  public void vigiaDesligar(PluginCall call) {
    Context ctx = getContext();
    if (VigiaService.rodando) {
      ctx.startService(new Intent(ctx, VigiaService.class).setAction(VigiaService.ACAO_PARAR));
    }
    call.resolve(estadoAtual());
  }

  @PluginMethod
  public void vigiaAgora(PluginCall call) {
    if (VigiaService.rodando) {
      Context ctx = getContext();
      ContextCompat.startForegroundService(ctx, new Intent(ctx, VigiaService.class).setAction(VigiaService.ACAO_AGORA));
    }
    call.resolve();
  }

  @PluginMethod
  public void estado(PluginCall call) {
    call.resolve(estadoAtual());
  }

  /** Notificação feita pela própria interface (só quando o vigia não está rodando). */
  @PluginMethod
  public void notificar(PluginCall call) {
    Notificador.avisar(getContext(), call.getString("titulo", ""), call.getString("corpo", ""), call.getString("tag", ""));
    call.resolve();
  }

  /** Abre a tela do Android para tirar o app da economia de bateria (o vigia depende disso). */
  @PluginMethod
  public void abrirConfigBateria(PluginCall call) {
    Context ctx = getContext();
    try {
      Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + ctx.getPackageName()));
      i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      ctx.startActivity(i);
    } catch (RuntimeException e) {
      Intent i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
      i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      ctx.startActivity(i);
    }
    call.resolve();
  }

  /** Botão "fechar/minimizar" da interface: manda o app para segundo plano. */
  @PluginMethod
  public void minimizar(final PluginCall call) {
    getActivity().runOnUiThread(new Runnable() {
      @Override public void run() {
        getActivity().moveTaskToBack(true);
        call.resolve();
      }
    });
  }

  // ---------------------------------------------------------------- internos
  private void iniciarServico() {
    Context ctx = getContext();
    try {
      ContextCompat.startForegroundService(ctx, new Intent(ctx, VigiaService.class).setAction(VigiaService.ACAO_INICIAR));
    } catch (RuntimeException e) {
      // o Android recusou (ex.: app fora de primeiro plano): o estado volta com rodando:false
    }
  }

  private boolean notificacoesPermitidas() {
    return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
  }

  private JSObject estadoAtual() {
    Context ctx = getContext();
    PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
    JSObject r = new JSObject();
    r.put("rodando", VigiaService.rodando);
    r.put("notificacoes", notificacoesPermitidas());
    r.put("bateriaLivre", pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName()));
    return r;
  }
}
