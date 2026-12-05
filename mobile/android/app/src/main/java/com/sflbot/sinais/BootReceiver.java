package com.sflbot.sinais;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import androidx.core.content.ContextCompat;

/** Religa o vigia depois que o celular liga (se a pessoa pediu) ou que o app é atualizado. */
public class BootReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context ctx, Intent intent) {
    String acao = intent == null ? null : intent.getAction();
    boolean boot = Intent.ACTION_BOOT_COMPLETED.equals(acao);
    boolean atualizado = Intent.ACTION_MY_PACKAGE_REPLACED.equals(acao);
    if (!boot && !atualizado) return;
    if (!Armazenamento.vigiaLigado(ctx)) return;
    if (boot && !Armazenamento.iniciarComCelular(ctx)) return;
    try {
      ContextCompat.startForegroundService(ctx, new Intent(ctx, VigiaService.class).setAction(VigiaService.ACAO_INICIAR));
    } catch (RuntimeException e) {
      // o sistema recusou iniciar em segundo plano: a pessoa abre o app e liga de novo
    }
  }
}
