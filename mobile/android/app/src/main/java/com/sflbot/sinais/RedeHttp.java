package com.sflbot.sinais;

import com.sflbot.sinais.nucleo.Vigia;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.MalformedURLException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;

/**
 * Busca o CSV publicado (o equivalente nativo do buscarTexto do main.js).
 * Segue redirecionamentos, tem tempo limite de 20 s, limite de 15 MB e uma
 * tentativa extra só para falha de rede (queda momentânea, DNS).
 */
public final class RedeHttp implements Vigia.Rede {
  private static final int TEMPO_LIMITE_MS = 20000;
  private static final int TAMANHO_MAXIMO = 15 * 1024 * 1024;

  @Override
  public String buscar(String url) throws Exception {
    try {
      return uma(url);
    } catch (UnknownHostException e) {
      return novamente(url);
    } catch (ConnectException e) {
      return novamente(url);
    }
  }

  private String novamente(String url) throws Exception {
    Thread.sleep(1200);
    try {
      return uma(url);
    } catch (UnknownHostException e) {
      throw new IOException("Sem conexão com a internet.");
    } catch (ConnectException e) {
      throw new IOException("Sem conexão com a internet.");
    }
  }

  private String uma(String endereco) throws Exception {
    URL url;
    try {
      url = new URL(endereco);
    } catch (MalformedURLException e) {
      throw new IOException("URL inválida.");
    }
    String protocolo = url.getProtocol();
    if (!"https".equals(protocolo) && !"http".equals(protocolo)) {
      throw new IOException("O link precisa começar com https://");
    }

    HttpURLConnection conexao = (HttpURLConnection) url.openConnection();
    try {
      conexao.setRequestMethod("GET");
      conexao.setConnectTimeout(TEMPO_LIMITE_MS);
      conexao.setReadTimeout(TEMPO_LIMITE_MS);
      conexao.setInstanceFollowRedirects(true);
      conexao.setUseCaches(false);
      conexao.setRequestProperty("User-Agent", "SFL-Sinais-Android/1.3");
      conexao.setRequestProperty("Accept", "text/csv,text/plain,*/*");
      conexao.setRequestProperty("Cache-Control", "no-cache");

      int codigo = conexao.getResponseCode();
      if (codigo < 200 || codigo >= 400) {
        throw new IOException("A planilha respondeu com o código HTTP " + codigo + ".");
      }
      InputStream in = conexao.getInputStream();
      try {
        ByteArrayOutputStream saida = new ByteArrayOutputStream();
        byte[] buf = new byte[16 * 1024];
        int total = 0;
        int n;
        while ((n = in.read(buf)) != -1) {
          total += n;
          if (total > TAMANHO_MAXIMO) throw new IOException("A resposta é grande demais para ser uma planilha.");
          saida.write(buf, 0, n);
        }
        String texto = new String(saida.toByteArray(), StandardCharsets.UTF_8);
        return texto.startsWith("﻿") ? texto.substring(1) : texto;
      } finally {
        try { in.close(); } catch (IOException ignorado) { /* nada a fazer */ }
      }
    } catch (SocketTimeoutException e) {
      throw new IOException("A planilha demorou demais para responder (mais de " + (TEMPO_LIMITE_MS / 1000) + " s).");
    } finally {
      conexao.disconnect();
    }
  }
}
