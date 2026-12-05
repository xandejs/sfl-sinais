package com.sflbot.sinais;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // plugins próprios precisam ser registrados antes do super.onCreate
        registerPlugin(SflNativePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // Botão "voltar": primeiro fecha o que estiver aberto na interface
        // (configurações, janelas); sem nada aberto, manda o app para o fundo
        // (o vigia continua) em vez de encerrá-lo.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                final WebView web = getBridge() == null ? null : getBridge().getWebView();
                if (web == null) { moveTaskToBack(true); return; }
                web.evaluateJavascript("(function(){return !!(window.__sflVoltar && window.__sflVoltar());})()", value -> {
                    if (!"true".equals(value)) moveTaskToBack(true);
                });
            }
        });
    }
}
