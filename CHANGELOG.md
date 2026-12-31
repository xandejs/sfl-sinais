# Changelog

## 1.4.0 — widget Meta (barra de progresso)

- **Novo widget "Meta (barra de progresso)"** no mosaico: escolha um NFT/item da lista (a meta é o preço dele), digite o valor ou aponte uma célula; o saldo (FLOWER que você tem) é digitado — editável pelo ✎ no próprio widget — ou lido de uma célula. Barra dourada que fica verde ao alcançar, com porcentagem, "saldo / meta" e quanto falta.
- Conta isolada em `lib/meta.js` (com testes em `test/meta.test.js`); o app Android recebe o widget automaticamente pelo `sync-web`.

## 1.3.0 — versão Android

- **Novo: app Android** (pasta `mobile/`). A interface é a mesma do desktop (lista clássica e mosaico), embutida num app Capacitor; `mobile/scripts/sync-web.js` copia os arquivos do desktop, então não há uma segunda interface para manter.
- **Vigia em segundo plano nativo:** um serviço em primeiro plano confere as planilhas com a tela apagada e dispara as notificações (um alarme por intervalo; entre os alarmes o app não consome CPU). A lógica (CSV, link do Google, intervalo, mescla de 2 fontes, COMPRAR/VENDER, sinal novo, texto do aviso) foi portada para Java puro em `mobile/android/.../nucleo/` e é comparada automaticamente com `lib/vigia.js` (`mobile/test/cruzado.test.js`: 404 cenários, 1.839 avisos idênticos).
- Diferente do modo bandeja do desktop, o serviço Android roda também com o app aberto, então **não há lacuna de linha de base** ao abrir/fechar a tela.
- Link/planilha trocados com o serviço rodando ganham linha de base própria (não avisa tudo de uma vez).
- Botão "voltar" fecha painéis/janelas e, sem nada aberto, manda o app para o fundo (o vigia continua).
- `.github/workflows/android.yml`: gera o APK no GitHub sem precisar instalar nada.
- Limite conhecido: não foi compilado nem rodado num aparelho durante o desenvolvimento (o ambiente não tem o SDK do Android) — ver `mobile/README.md`.

## 1.1.0 — revisão geral

### Novo: modo bandeja
- Fechar a janela mantém só o ícone na bandeja e as notificações (o vigia roda no processo principal, `lib/vigia.js`); a interface e o GPU são encerrados de verdade, o que libera a maior parte da memória. Clique no ícone reabre.
- Opções novas no painel: continuar na bandeja ao fechar; iniciar com o sistema (já na bandeja).
- O texto e o agrupamento das notificações agora vêm de `lib/dados.js`, igual na janela e na bandeja.

### Bugs corrigidos
- **Mosaico: posição voltava ao salvar.** Depois de arrastar/redimensionar um widget, abrir o ⚙ e salvar devolvia o widget à posição antiga (os botões guardavam uma cópia velha). Também afetava duplicar e a largura das colunas da tabela. Agora a posição é atualizada no próprio widget.
- **Texto da planilha virava HTML** nas colunas extras do modo clássico (um valor como `<img …>` era interpretado). Agora entra sempre como texto.
- **Notificações falsas:** se a fonte com a coluna Ação caía e voltava, todos os sinais pareciam "novos". Agora só notifica com todas as fontes respondendo.
- **Lista da fonte que caiu sumia:** com a fonte principal fora do ar a tela dizia "nenhum sinal". Agora mostra o último dado bom, esmaecido, com aviso.
- **Busca sem tempo limite:** uma planilha que não respondia travava a atualização para sempre. Agora: 20 s de limite, teto de 15 MB, uma nova tentativa só em falha de rede.
- **Números:** `1,234.56` (en-US) era lido como 1,23456; `1.234.567` virava 1234,567; datas como `14.11.2026` e versões `1.2.3` eram formatadas como número; `0.010` virava 10 no mosaico; `1E-07` não era número; `R$ 1,5` virava 0; `-0,0%`.
- **Links do Google:** `/spreadsheets/u/1/d/…` (várias contas logadas) e links sem `/edit` no fim não eram reconhecidos.
- **CSV:** aspas no meio de um campo (`5" pipe`) quebravam a leitura; cabeçalho repetido vazava a última coluna.
- **Janela fora da tela** quando o monitor mudava; posição gravada como −32000 ao minimizar.
- **Config:** gravação não era atômica (queda de energia podia zerar tudo); JSON quebrado agora é copiado para `configuracoes.corrompido.json` antes de voltar ao padrão.
- Gráficos: `Math.min(...lista)` estourava com séries enormes; `''` contava como 0; mês inválido contava como data; eixo mostrava `-0`.
- Clicar fora de um diálogo apagava o que estava sendo digitado.
- Aviso inofensivo "ResizeObserver loop" aparecia como erro no banner.

### Desempenho
- Gravar a posição da janela espera ela parar de mexer (antes: leitura + escrita do arquivo a cada pixel).
- Configuração lida do disco uma vez (cache em memória).
- Mosaico só redesenha widgets cujo dado mudou e, no arraste, só os que mudaram de tamanho (1 layout por quadro).
- `backgroundThrottling: false`: com a janela minimizada/coberta o relógio de atualização e as notificações não atrasam mais.
- Atualização manual durante uma busca entra na fila, em vez de ser ignorada ou duplicada.

### Refatoração
- `lib/dados.js` (novo): CSV, números, mescla e classificação saíram do renderer e do mosaico, que tinham versões duplicadas.
- 58 testes automáticos (`npm test`), incluindo um para cada bug acima.

### Detalhes
- Notificação: várias de uma vez viram uma só; mesma tag evita duplicata; Windows mostra "SFL Sinais" (AppUserModelId).
- Campos que a planilha não tem (roi/entrada/saída) não aparecem como "0,0000".
- Rolagem das listas preservada ao atualizar; atualiza na hora quando a internet volta.
- Foco visível nos botões; painéis fechados saem da ordem de Tab; valores e células podem ser selecionados/copiados.
- Segurança: a janela não abre nem navega para outras páginas; configuração inválida (widget de tipo desconhecido, ids repetidos, coordenadas NaN) é saneada ao abrir.

### Sugestões para depois
- Embutir as fontes (Inter/JetBrains Mono) em vez de carregar do Google Fonts — hoje, sem internet, cai na fonte do sistema.
- Aba por **nome** usa o endpoint gviz, que adivinha o tipo da coluna e pode apagar células de tipo misto; prefira o número da aba (gid) — dá para mostrar um aviso no diálogo.
- Guardar o último dado bom em disco para o widget abrir já preenchido, mesmo offline.
- Auto-update (electron-updater) e assinatura do instalador.
