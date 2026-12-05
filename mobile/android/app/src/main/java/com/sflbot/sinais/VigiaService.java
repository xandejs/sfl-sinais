package com.sflbot.sinais;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.text.format.DateFormat;

import com.sflbot.sinais.nucleo.Vigia;

import java.util.Date;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Serviço em primeiro plano que confere as planilhas com a tela fechada e
 * dispara as notificações de sinal novo. Funciona por alarmes (um a cada
 * intervalo) — entre um alarme e outro o processo fica parado, então o gasto
 * de bateria é o de uma checagem de rede por intervalo.
 */
public class VigiaService extends Service {
  public static final String ACAO_INICIAR = "com.sflbot.sinais.INICIAR";
  public static final String ACAO_TICK = "com.sflbot.sinais.TICK";
  public static final String ACAO_AGORA = "com.sflbot.sinais.AGORA";
  public static final String ACAO_PARAR = "com.sflbot.sinais.PARAR";

  /** A interface consulta isto (mesmo processo) para saber se o vigia está de pé. */
  static volatile boolean rodando = false;

  private ExecutorService trabalho;
  private Vigia vigia;
  private volatile String status = "Iniciando…";
  private volatile long proximoEmMs = 60000;

  @Override
  public void onCreate() {
    super.onCreate();
    rodando = true;
    Notificador.criarCanais(this);
    trabalho = Executors.newSingleThreadExecutor();
    final Context ctx = getApplicationContext();
    vigia = new Vigia(
        new RedeHttp(),
        new Vigia.Configuracao() {
          @Override public java.util.Map<String, Object> obter() { return Armazenamento.lerConfig(ctx); }
        },
        new Vigia.Avisos() {
          @Override public void notificar(java.util.List<com.sflbot.sinais.nucleo.Dados.Aviso> avisos) { Notificador.avisar(ctx, avisos); }
        },
        new Vigia.Relogio() {
          @Override public long agora() { return System.currentTimeMillis(); }
        },
        new Vigia.AoCiclo() {
          @Override public void concluido(Vigia.Estado e) { aoCiclo(e); }
        });
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    String acao = intent == null ? null : intent.getAction();

    // Depois de startForegroundService() o Android exige startForeground() em
    // poucos segundos, mesmo que a gente vá parar logo em seguida.
    promoverParaPrimeiroPlano();

    if (ACAO_PARAR.equals(acao)) {
      Armazenamento.desligarVigia(this);
      encerrar();
      return START_NOT_STICKY;
    }
    if (!Armazenamento.vigiaLigado(this)) {
      encerrar();
      return START_NOT_STICKY;
    }
    // INICIAR (app aberto), TICK (alarme), AGORA (botão atualizar) e reinício
    // do sistema (intent nulo) fazem a mesma coisa: um ciclo e o próximo alarme.
    executarCiclo(ACAO_AGORA.equals(acao));
    return START_STICKY;
  }

  private void promoverParaPrimeiroPlano() {
    android.app.Notification n = Notificador.fixa(this, status);
    if (Build.VERSION.SDK_INT >= 34) {
      startForeground(Notificador.ID_VIGIA, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
    } else {
      startForeground(Notificador.ID_VIGIA, n);
    }
  }

  private void executarCiclo(final boolean forcar) {
    trabalho.execute(new Runnable() {
      @Override public void run() {
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        PowerManager.WakeLock wl = pm == null ? null : pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sfl:vigia");
        if (wl != null) wl.acquire(90000L); // só durante a checagem
        try {
          vigia.ciclo(forcar);
        } catch (RuntimeException e) {
          status = "Erro inesperado: " + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
        } finally {
          if (wl != null && wl.isHeld()) wl.release();
          if (rodando) agendarProximo();
        }
      }
    });
  }

  private void aoCiclo(Vigia.Estado e) {
    double minutos = Vigia.minutosDosSinais(Armazenamento.lerConfig(this));
    long intervalo = (long) (minutos * 60000);
    // falhou: tenta de novo em ~1 min em vez de esperar o intervalo inteiro
    proximoEmMs = e.ok ? intervalo : Math.min(60000L, intervalo);
    String hora = DateFormat.getTimeFormat(this).format(new Date(e.quando));
    if (e.tarefas == 0) status = "Nada a vigiar (configure uma planilha).";
    else if (e.ok) status = "Última checagem às " + hora;
    else status = "Falha às " + hora + ": " + e.erro;
    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm != null && rodando) {
      try { nm.notify(Notificador.ID_VIGIA, Notificador.fixa(this, status)); } catch (SecurityException ignorado) { /* sem permissão */ }
    }
  }

  private PendingIntent intentDoAlarme() {
    Intent i = new Intent(this, VigiaService.class).setAction(ACAO_TICK);
    return PendingIntent.getForegroundService(this, 1, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }

  private void agendarProximo() {
    AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
    if (am == null) return;
    PendingIntent pi = intentDoAlarme();
    am.cancel(pi);
    // Inexato mas acorda o aparelho (inclusive em Doze); não exige permissão especial.
    am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + Math.max(15000L, proximoEmMs), pi);
  }

  private void cancelarAlarme() {
    AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
    if (am != null) am.cancel(intentDoAlarme());
  }

  private void encerrar() {
    rodando = false;
    cancelarAlarme();
    stopForeground(STOP_FOREGROUND_REMOVE);
    stopSelf();
  }

  @Override
  public void onDestroy() {
    rodando = false;
    if (trabalho != null) trabalho.shutdownNow();
    super.onDestroy();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }
}
