# SFL Sinais para Android

Mesma interface do app de computador (lista clássica e mosaico de widgets) dentro de um app Android, com um
**vigia em segundo plano** que confere as planilhas com a tela apagada e avisa quando um item vira
COMPRAR/VENDER.

> **Status honesto:** este projeto foi escrito e testado em um ambiente sem o SDK do Android. Foi verificado:
> a lógica do vigia (Java puro, comparada com a versão JS em 404 cenários) e a interface (Chromium com tela de
> celular e plugin simulado). **Não foi verificado:** a compilação do código nativo (serviço, plugin) e o
> comportamento num aparelho real. Se o build acusar algum erro, mande o texto do erro que eu corrijo.

## 1. Gerar o APK

### Opção A — GitHub (não precisa instalar nada no computador)
1. Crie um repositório no GitHub e suba **o projeto inteiro** (esta pasta `mobile/` junto com `lib/`, `index.html`… e `.github/`).
2. Aba **Actions → APK Android → Run workflow** (ou é automático a cada push na branch `main`).
3. Quando terminar, abra a execução e baixe **sfl-sinais-apk** (dentro vem o `app-debug.apk`).

### Opção B — Android Studio
1. Instale Node.js 24+ e o Android Studio.
2. Em `mobile/`: `npm install` e depois `npm run sync` (monta a interface e copia para o projeto Android).
3. No Android Studio: **Open** → `mobile/android` → **Build → Build APK(s)**.

### Opção C — linha de comando
```
cd mobile
npm install
npm run sync
cd android
./gradlew assembleDebug        # Windows: gradlew.bat assembleDebug
```
O APK sai em `mobile/android/app/build/outputs/apk/debug/app-debug.apk`.

## 2. Instalar
Passe o `.apk` para o celular e abra (o Android pede para permitir "instalar apps desconhecidos" para o app que você usou para abrir o arquivo). É um APK de teste (assinado com a chave de debug), suficiente para uso pessoal.

## 3. Primeiro uso
1. Abra o app, cole o link da planilha (igual ao desktop) e **Salvar e atualizar**.
2. Aceite a permissão de **notificações**.
3. Em ⚙, deixe marcado **"Continuar vigiando com o app fechado"** e toque em **"Liberar uso de bateria"** → *Permitir*. Sem isso muitos aparelhos (Xiaomi, Samsung, Motorola…) pausam o vigia com a tela apagada.
4. Se quiser que volte sozinho depois de reiniciar o celular: **"Religar o vigia quando o celular ligar"**.

Enquanto o vigia roda aparece uma notificação fixa discreta ("SFL Sinais — vigiando", com a hora da última checagem e o botão **Parar**). Ela é exigência do Android para apps que trabalham em segundo plano.

## 4. Como funciona
- **Interface:** `scripts/sync-web.js` copia `index.html`, `style.css`, `renderer.js`, `mosaico.js`, `lib/` e `icons/` do desktop para `www/` e acrescenta `web/android-shim.js` (implementa o `window.api` em cima do plugin nativo) e `web/android.css` (toque, áreas seguras, esconde botões de janela).
- **Vigia:** `VigiaService` (serviço em primeiro plano, tipo `specialUse`) + `AlarmManager`: um alarme por intervalo; o processo só trabalha durante a checagem (com um *wake lock* de até 90 s). Falhou? Tenta de novo em ~1 min. Primeira leitura = linha de base (não avisa o que já estava ativo).
- **Sem aviso em dobro:** com o vigia rodando, só ele notifica; a interface só notifica quando o vigia está desligado.
- **Lógica:** `android/app/src/main/java/com/sflbot/sinais/nucleo/` (Java puro, sem classes do Android) é um porte de `lib/dados.js`, `lib/planilha.js` e `lib/vigia.js`.

## 5. Diferenças para o desktop
- Sem perfis, sem "sempre visível", sem minimizar/fechar (o botão voltar leva o app para o fundo).
- Mosaico funciona em retrato e paisagem; em tela estreita widgets lado a lado ficam apertados — redimensione em *Editar mosaico*.
- Com o aparelho em modo de economia profunda (Doze), o Android pode atrasar os alarmes (alguns minutos). "Liberar uso de bateria" reduz isso, mas o horário não é garantido ao segundo.
- Fontes (Space Grotesk / JetBrains Mono) vêm do Google Fonts; sem internet na primeira abertura usa fontes do sistema.

## 6. Testes
```
cd mobile
npm test                      # cruzado.test.js (precisa de JDK) + e2e.android.test.js (precisa de playwright e de `npm run web`)
```
- `test/cruzado.test.js`: roda os mesmos cenários no `lib/vigia.js` e no núcleo Java e exige notificações idênticas.
- `test/e2e.android.test.js`: abre `www/` num Chromium com tela de celular e confere a ponte `window.api` ↔ plugin, notificações sem duplicar, botão voltar e layout.

## 7. Ideias para depois
APK assinado para loja (release), fontes embutidas, Google Fonts offline, usar `gid` em vez do nome da aba, widget de tela inicial com os sinais ativos.
