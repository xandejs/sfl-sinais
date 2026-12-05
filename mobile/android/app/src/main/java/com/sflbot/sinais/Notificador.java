package com.sflbot.sinais;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;

import androidx.core.app.NotificationCompat;

import com.sflbot.sinais.nucleo.Dados;

import java.util.List;

/** Canais e notificações do app (avisos de sinal + a notificação fixa do vigia). */
final class Notificador {
  static final String CANAL_SINAIS = "sinais";
  static final String CANAL_VIGIA = "vigia";
  static final int ID_AVISO = 2;
  static final int ID_VIGIA = 1;

  private Notificador() {}

  static void criarCanais(Context ctx) {
    NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm == null) return;
    NotificationChannel sinais = new NotificationChannel(CANAL_SINAIS, "Novos sinais", NotificationManager.IMPORTANCE_HIGH);
    sinais.setDescription("Avisa quando um item vira COMPRAR ou VENDER.");
    sinais.enableVibration(true);
    nm.createNotificationChannel(sinais);

    NotificationChannel vigia = new NotificationChannel(CANAL_VIGIA, "Vigia em segundo plano", NotificationManager.IMPORTANCE_LOW);
    vigia.setDescription("Notificação fixa enquanto o app confere as planilhas com a tela fechada.");
    vigia.setShowBadge(false);
    nm.createNotificationChannel(vigia);
  }

  /** Toque na notificação: abre o app. */
  static PendingIntent abrirApp(Context ctx) {
    Intent i = new Intent(ctx, MainActivity.class);
    i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }

  static void avisar(Context ctx, List<Dados.Aviso> avisos) {
    for (Dados.Aviso a : avisos) avisar(ctx, a.titulo, a.corpo, a.tag);
  }

  /** Mesma tag = substitui o aviso anterior (igual à tag da notificação do desktop). */
  static void avisar(Context ctx, String titulo, String corpo, String tag) {
    try {
      NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
      if (nm == null) return;
      criarCanais(ctx);
      Notification n = new NotificationCompat.Builder(ctx, CANAL_SINAIS)
          .setSmallIcon(R.drawable.ic_stat_sfl)
          .setContentTitle(titulo)
          .setContentText(corpo)
          .setStyle(new NotificationCompat.BigTextStyle().bigText(corpo))
          .setPriority(NotificationCompat.PRIORITY_HIGH)
          .setAutoCancel(true)
          .setContentIntent(abrirApp(ctx))
          .build();
      nm.notify(tag == null || tag.isEmpty() ? "sfl" : tag, ID_AVISO, n);
    } catch (SecurityException e) {
      // sem permissão de notificação: nada a fazer aqui (a interface avisa a pessoa)
    }
  }

  static Notification fixa(Context ctx, String texto) {
    Intent parar = new Intent(ctx, VigiaService.class).setAction(VigiaService.ACAO_PARAR);
    PendingIntent paraPi = PendingIntent.getForegroundService(ctx, 2, parar, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    return new NotificationCompat.Builder(ctx, CANAL_VIGIA)
        .setSmallIcon(R.drawable.ic_stat_sfl)
        .setContentTitle("SFL Sinais — vigiando")
        .setContentText(texto)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setContentIntent(abrirApp(ctx))
        .addAction(0, "Parar", paraPi)
        .build();
  }
}
