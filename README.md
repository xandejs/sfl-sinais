# SFL Sinais — widget de desktop

App de desktop (Electron) compacto que mostra os itens com sinal de **COMPRAR** ou **VENDER**
lidos de uma aba do Google Sheets publicada como CSV. É só leitura: não executa nada.

## Planilha de exemplo

O app só mostra a interface: os dados vêm de uma planilha do Google. Use esta como modelo —
abra o link e faça **Arquivo → Fazer uma cópia** para a sua conta:

https://docs.google.com/spreadsheets/d/1ypIJF9F_6amLCvr3SjBQ5A_SvwGIZFblr-CL_wHqTkQ/edit?usp=sharing

Depois, na sua cópia, use **Compartilhar → Qualquer pessoa com o link → Leitor** e cole o link do
widget em **Planilhas** (ou nas configurações). Para ler uma aba específica, informe o número dela (gid).

## 1. Rodar

```bash
cd sfl-sinais-widget
npm install
npm start
```

## 2. Virar executável (não depende do terminal)

```bash
npm run dist
```

Gera o instalador em `dist/` (Windows `.exe`, macOS `.dmg`, Linux `.AppImage`). Depois de
instalado abre como qualquer programa. Na primeira vez o Windows pode avisar "editor
desconhecido" porque o app não é assinado: "Mais informações" → "Executar assim mesmo".

## 3. Conectar a planilha

Na planilha: **Arquivo → Compartilhar → Publicar na Web** → escolha a aba → formato **CSV**
→ Publicar → copie o link. No widget: ⚙ → cole em **Link principal**.

Só a aba escolhida fica pública.

### Dois links mesclados

Com **Link principal** e **Link secundário**, o widget junta as duas abas por item numa linha
só. O principal manda: se os dois têm o mesmo campo preenchido, vale o do principal; o
secundário só completa o que faltar. Se um link falhar, o outro continua sendo exibido com um
aviso.

## 4. Colunas fixas reconhecidas

O widget reconhece sozinho (sem acento/maiúscula) estas colunas, com os apelidos de cada fonte:

| Campo | Apelidos aceitos |
|---|---|
| Item | `Item` |
| ROI | `ROI_Prev_%`, `ROI PREV %`, `ROI` |
| Decisão | `Ação`, `DECISÃO` |
| Preço | `PREÇO`, `Price` |
| Entrada | `Alvo_Entrada`, `ENTRADA` |
| Saída | `Alvo_Saída`, `SAÍDA` |
| Estoque | `STOK`, `Estoque` |
| Alocação | `ALOC`, `Alocação` |

## 5. Colunas extras personalizadas

Para planilhas com colunas próprias (ex.: `ALOCAR?`, `ALOCAÇÃO`):

1. ⚙ → seção **Colunas extras** → **+ adicionar**.
2. **Coluna no CSV**: o nome do cabeçalho da planilha (maiúscula e acento não importam).
3. **Rótulo**: o texto curto exibido na linha. Vazio = usa o nome da coluna.
4. **Salvar e atualizar**.

Regras de exibição:
- Valor em branco → a coluna não aparece naquele item.
- Valor numérico (`-3,5`, `22,5%`) → formatado como número.
- Valor de texto (`EVITAR`, `NEUTRO`) → mostrado como está.
- Caixa **só > 0** (em cada coluna extra): mostra a coluna apenas quando o valor é maior que
  zero. Use em `ALOCAÇÃO` para ver só o que ainda falta alocar. A coluna fixa `ALOC` já
  funciona assim por padrão.
- Funciona também com o link secundário (os extras são mesclados do mesmo jeito).

A configuração fica salva, então trocar de planilha é só editar a lista.

## 6. Notificações

Com "Notificar quando um novo sinal aparecer" ligado, o app dispara notificação nativa quando
um item **muda** para COMPRAR/VENDER (não repete enquanto o sinal continuar igual). A primeira
leitura ao abrir o app só define a linha de base e não notifica. Clicar na notificação traz a
janela pra frente. Em modo dev (`npm start`) no Windows, a notificação pode aparecer com o nome
genérico do Electron; instalada pelo `npm run dist`, aparece como "SFL Sinais".

## 7. Ícones

Os ícones vêm de quatro lugares. Se o mesmo nome aparecer em mais de um, vale o último da lista:

1. `icons/` dentro do projeto (os que já vêm no app).
2. `icons/<perfil>/` dentro do projeto (só para aquele perfil).
3. Pasta de ícones do usuário, **compartilhada por todos os perfis**.
4. Pasta de ícones do usuário **só daquele perfil**.

As pastas 3 e 4 funcionam também com o app instalado, sem gerar o instalador de novo. Abra
pelo painel de perfis (👤): botão **Ícones** na linha do perfil, ou **Pasta de ícones (todos)**.
Solte os arquivos (`.png`, `.webp`, `.jpg`, `.gif`, `.svg`) e reabra o perfil.

O nome do arquivo sem a extensão precisa ser o nome do item em minúsculo, com espaço trocado
por `_` (`Merino Wool` → `merino_wool.png`, `COPPER` → `copper.png`). Item sem ícone usa 🌱.

## 8. Perfis (várias planilhas ao mesmo tempo)

Cada perfil é uma janela com configuração, links, colunas extras e posição próprios. Gerencie
tudo pelo botão **👤** da barra de título:

- **Criar**: digite o nome (letras sem acento, números, `-` e `_`, até 30 caracteres).
- **Abrir**: abre o perfil em uma nova janela. Se ele já estiver aberto, a janela existente
  vem para a frente (um perfil não abre duas vezes).
- **Atalho** (Windows): cria na área de trabalho um atalho que abre direto aquele perfil.
- **Ícones**: abre a pasta de ícones só daquele perfil.
- **Renomear** e **Excluir**: só para perfis que não estão abertos nesta janela. Excluir pede
  um segundo clique em **Confirmar?** e apaga a configuração do perfil. Se o perfil estiver
  aberto em outra janela, feche-a antes.
- O perfil **Padrão** é o de sempre e não pode ser renomeado nem excluído.

Pela linha de comando continua funcionando: `npm start -- --perfil=planilha2`, ou
`"SFL Sinais.exe" --perfil=planilha2` no destino de um atalho.

## 9. Problemas comuns

- **"Não foi possível carregar os sinais"**: o link colado é o de compartilhamento (`.../edit`),
  e não o de publicação (`.../pub?...output=csv`), ou a aba não foi publicada.
- **"Não consegui interpretar..."**: o link aponta para outra aba.
- **Coluna extra não aparece**: confira se o nome digitado bate com o cabeçalho do CSV e se o
  valor não está em branco.

## Casas decimais das colunas extras

Cada coluna extra tem um seletor de casas: **Auto**, ou de 0 a 8 casas (padrão **4**, então `0,0001`
aparece como `0,0001`). **Auto** mostra as casas que a planilha trouxer (`0,00012345` → `0,00012345`,
`120` → `120`). STOK e ALOC mostram no mínimo 2 casas e mais se o valor tiver (`0,0003` não vira `0,00`).
Configurações antigas, sem esse campo, passam a usar 4 casas.

## 10. Mosaico de widgets

Botão **▦** na barra de título: troca a lista clássica por um painel de widgets que você
monta. Clicar de novo volta à lista clássica (as duas coisas ficam salvas por perfil).
Na primeira vez, o mosaico já nasce com uma **Lista de sinais** usando os links que você tinha.

### Planilhas
**Planilhas** (barra do mosaico): cole o link normal da planilha (o da barra de endereço) e
compartilhe como **"Qualquer pessoa com o link"**. Pode cadastrar quantas quiser; **Testar** mostra
se o link funciona. Links de "Publicar na Web" também servem (aí a aba só pelo número).

### Aba e intervalo
Cada widget escolhe **planilha + aba + intervalo**:
- **Aba**: use o **número** dela (o `gid=` do endereço ao abrir a aba) — é o jeito exato. Pelo nome
  (`Sinais_IA`) o Google pode apagar textos de colunas que têm números (títulos, frases) e deslocar
  as linhas. Vazio = primeira aba (ou a aba do link, se ele tiver `gid=`).
- **Intervalo**: `B2:F20`, uma célula `C5`, colunas inteiras `B:D`, linhas `2:10`, ou até o fim
  `A2:F`. Vazio = a aba toda. O recorte é feito dentro do app.

### Widgets
- **Lista de sinais**: a lista COMPRAR/VENDER de sempre (ícones, notificações), com até duas
  planilhas mescladas. O intervalo deve começar na linha do cabeçalho.
- **Tabela de um intervalo**: linhas e colunas, cabeçalho opcional, casas decimais ou automático
  (números inteiros ficam inteiros).
- **Valor único**: um número ou texto de uma célula, grande; prefixo/sufixo, casas e cor
  (automática: verde se positivo, vermelho se negativo).
- **Cartões (painel)**: cada coluna do intervalo vira um cartão — linha 1 = título, linha 2 = valor
  grande, linha 3 = frase (ex.: `A1:D3`). Bom para planilhas-painel; ajusta ao tamanho do widget.
- **Meta (barra de progresso)**: quanto falta para juntar um valor. A meta pode ser o **preço de um
  NFT/item da lista** (escolha o nome numa lista sugerida a partir da planilha e informe a coluna do
  preço), um **valor digitado** ou o **valor de uma célula**. O que você tem (ex.: FLOWER) pode ser
  **digitado** — e alterado direto no widget, clicando no ✎ — ou **lido de uma célula**. Mostra a
  porcentagem, a barra (dourada, verde ao alcançar), "saldo / meta" e quanto falta (ou quanto passou).
- **Gráfico**: linha ou barras de um intervalo (1ª coluna = eixo X, demais = séries; 1ª linha =
  nome das séries).

### Gráfico de um item (com mín / máx / média)
No ⚙ do widget **Gráfico**, em **De onde vêm os dados**, escolha **Um item**:

- **Item**: o nome a procurar (ex.: `Wheat`; maiúscula e acento não importam).
- **Coluna dos nomes**: a letra da coluna na planilha (`A`) ou o nome do cabeçalho (`Item`).
- **Coluna(s) dos valores**:
  - item em **uma linha só** (ex.: aba `ResourceStats`): informe a faixa dos valores nessa linha,
    como `AA:AAU`. Cada coluna vira um ponto.
  - item em **várias linhas** (ex.: aba `RecLog`): informe a coluna do valor, como `C`. Cada linha
    vira um ponto; em **Coluna dos rótulos** pode pôr a das datas (`A`).
  O widget escolhe sozinho conforme quantas linhas têm o item.
- **Últimos N pontos**: opcional, para não desenhar a série inteira.

**Linhas de referência** (valem também no modo Intervalo, para a 1ª série):
- **Mínimo** e **Máximo**: *Sem linha*, *Valor fixo (absoluto)* ou *Percentil dos dados*
  (percentil 0 = menor valor real; 100 = maior valor real; 5 e 95 ignoram os extremos).
- **Linha central**: *Média* ou *Mediana*.

**Aparência** (modo Um item): o ícone do item aparece ao lado do título (achado pelo nome digitado em
*Item*; sem título, o nome do item vira o título). *Cor do widget* = Cor do ícone pinta título e borda;
*Cor da linha / barras* = dourada, cor do ícone (clareada), azul, verde ou lilás. As duas são independentes.
*Suavização* aplica uma média móvel (a série real fica apagada por trás); mín/máx/média usam os valores reais.

O percentil usa a mesma conta do Google Sheets (interpolação linear). As linhas aparecem
tracejadas, com o valor escrito, e o eixo cresce se precisar para mostrá-las.

### Gráfico ao clicar no sinal (Lista de sinais)
No ⚙ da **Lista de sinais**, marque **Abrir o gráfico do item ao clicar no sinal** e preencha de onde
vem o histórico (os mesmos campos do gráfico em modo **Um item**: planilha, aba, intervalo, coluna dos
nomes, coluna(s) dos valores, coluna dos rótulos, últimos N, tipo, suavização, cor, mín/máx/média).
O nome do sinal clicado é procurado na *coluna dos nomes*.

- Clique na linha (ou Enter/Espaço com ela focada) para abrir; clique de novo para fechar. Pode abrir vários.
- Os gráficos abertos continuam abertos quando a lista atualiza ou o widget é redimensionado.
- Item que não existe na aba do histórico mostra um aviso no lugar do gráfico.
- *Altura do gráfico* ajusta o tamanho da área aberta. Sem a opção marcada, a lista funciona como antes.
- Só no mosaico: o modo clássico não tem planilha/aba configuráveis para o histórico.

### Tempos de atualização (mosaico)
Em ⚙ há três tempos independentes, em minutos:

| Campo | Vale para |
|---|---|
| **Sinais** | planilhas da Lista de sinais |
| **Gráficos dos sinais** | histórico dos gráficos que abrem ao clicar num sinal |
| **Demais widgets** | tabela, valor único, cartões e gráfico comum (e é o padrão das duas acima quando vazias) |

Sinais e Gráficos dos sinais aceitam de 0,5 a 1440 min; vazio = usa o dos demais (1–60). Cada planilha+aba
é buscada só quando o tempo da sua categoria vence; se a mesma aba serve a duas categorias, vale o menor
tempo. O botão ⟳ atualiza tudo na hora. No modo clássico, o tempo da lista é o de **Sinais** (ou o dos demais, se vazio).

### Montar o layout
**Editar mosaico** → arraste um widget de qualquer ponto para mover; puxe o canto dourado para
redimensionar; os outros se ajeitam sozinhos. ⧉ duplica o widget (com a mesma configuração), ⚙ configura — e no topo da configuração dá para
**trocar o tipo** (ex.: de Tabela para Cartões) mantendo posição, tamanho, planilha, aba e intervalo —
× remove (clique duas vezes).
**+ Widget** adiciona. **Concluir** sai da edição. Tudo é salvo na hora. A grade tem 12 colunas;
aumente a janela para ter mais espaço.

### Atenção
- Mesma planilha+aba usada por vários widgets é buscada uma vez só por atualização.
- Se uma aba falhar, o widget mostra o último dado bom esmaecido (ou o erro) e os outros continuam.
- Nome de aba usa o endereço `gviz` do Google, que tem esse defeito com textos misturados a números: prefira o número (gid).

### Largura das colunas da tabela
- Padrão **Ajustar ao tamanho do widget**: a tabela ocupa exatamente a largura do widget, as colunas
  dividem o espaço pelo tamanho do texto e o que não cabe vira `…` (passe o mouse para ler a célula
  inteira). A letra diminui um pouco quando há muitas colunas.
- Arraste a divisa entre os títulos para mudar a largura de uma coluna; **duplo clique** na divisa
  restaura. Fica salvo.
- Opção **Manual** (⚙ do widget): cada coluna tem largura fixa e a tabela rola de lado se passar do
  widget — para quando você quer rolagem de propósito.
- No **Valor único**, texto longo quebra em linhas com letra menor em vez de ser cortado.

## 11. Estrutura do código e testes

```
main.js        processo principal: janela, configuração, busca das planilhas (rede), perfis
preload.js     ponte segura (window.api) entre a janela e o main.js
renderer.js    modo clássico: lista de sinais, painel de configuração, notificações
mosaico.js     modo mosaico: widgets, arrastar/redimensionar, diálogos
lib/dados.js   lógica pura: CSV, números, mescla de fontes, classificação do sinal
lib/planilha.js links do Google Sheets, abas e intervalos (A1:F20)
lib/grade.js   grade de 12 colunas do mosaico (empurrar, gravidade)
lib/graficos.js gráficos SVG
lib/vigia.js   modo bandeja: busca as planilhas e notifica sem a janela (roda no main.js)
test/          testes automáticos (rodam no Node, sem abrir o app)
```

`npm test` roda os testes (precisa do Node 20 ou mais novo). Tudo o que não depende
da tela mora em `lib/` justamente para poder ser testado assim.

## 12. Bandeja do sistema (só notificações, sem a interface)

Com **"Ao fechar, continuar na bandeja"** ligado (já vem ligado), o botão **×** não encerra o
app: a janela é *destruída* — isso fecha a interface e o processo gráfico, que são quase toda a
memória — e fica só o ícone 🌻 na bandeja. Por trás, o vigia (`lib/vigia.js`) continua buscando as
planilhas no tempo de atualização dos sinais e manda as notificações nativas.

- **Clique no ícone** (ou numa notificação): reabre a janela. Com a janela aberta quem notifica é ela.
- **Botão direito no ícone:** Abrir · última checagem · Atualizar agora · Notificar novos sinais (liga/desliga) · Sair.
- **Sair de verdade:** "Sair" no menu da bandeja. Desligando a opção, o × volta a encerrar o app.
- **Iniciar com o sistema** (só no app instalado): abre já na bandeja, sem janela. Manualmente: `"SFL Sinais.exe" --oculto`.
- No mosaico, o vigia acompanha cada *Lista de sinais* com notificação ligada. Os demais widgets ficam parados enquanto não há janela.
- Ao fechar a janela, a primeira leitura do vigia vira a nova "linha de base": um sinal que aparecer
  exatamente entre a última atualização da janela e essa leitura não gera aviso.
- Linux: precisa de um ambiente com suporte a ícone de bandeja (AppIndicator).

## 13. Versão Android

Há uma versão para celular na pasta `mobile/` (mesma interface, com um serviço que avisa de novos sinais
mesmo com a tela apagada). Como gerar o APK e instalar: veja `mobile/README.md`.
