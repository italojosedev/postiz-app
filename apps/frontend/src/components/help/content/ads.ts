import { HelpPage } from '@gitroom/frontend/components/help/help.pages';

export const adsPage: HelpPage = {
  slug: 'ads',
  title: 'Ads',
  body: `# Ads

Planeje campanhas de anúncios pagos, deixe o agente de IA escrever o rascunho e aprove, inicie, pause ou encerre cada campanha com um limite de gasto por organização.

## Onde fica

No menu lateral, clique em **Ads**. O item aparece só para **Administrador** e **Super Administrador**. As campanhas são de todas as organizações que você administra, e você filtra por organização na lateral.

> [!NOTE]
> As telas de Ads ainda não têm tradução para o português: os nomes de botões, abas e mensagens aparecem em inglês, e este guia usa os mesmos nomes. No menu o item se chama **Ads**.

## A lista de campanhas

A tela **Campaigns** tem, à esquerda, os filtros e, no centro, a lista.

- **Abas de status**: **All campaigns**, **Draft**, **Awaiting approval**, **Approved**, **Active**, **Paused** e **Ended**. Cada uma mostra quantas campanhas tem.
- **Made by**: separa o que o **AI agent** escreveu do que as **People** escreveram.
- **Organizations**: escolha de quais organizações mostrar campanhas.
- Os atalhos **Spending limits** e **Ad accounts** levam ao limite de gasto e às conexões (veja [Contas de anúncios](/help/ads-conexoes)).

No alto ficam os quadros **Spend**, **Purchases**, **ROAS** e **Active variants**. **Spend** e **Active variants** têm número. **Purchases** e **ROAS** aparecem com um traço (—) e a nota **Purchases appear once a sales source is connected**: o Postiz ainda não tem uma fonte de vendas ligada (veja **Em breve**, no fim desta página). O seletor de período do alto (veja **Resultados**, abaixo) muda o que o quadro **Spend** e a coluna **Spend** da tabela somam.

A tabela mostra **Campaign**, **Made by**, **Objective**, **Daily budget**, **Platforms**, **Spend**, **ROAS** e **Status**. **Spend** mostra o gasto lido das plataformas; **ROAS** continua com traço. Uma campanha escrita pelo agente tem a marca **Made by AI agent**; se uma pessoa mexeu depois, aparece **Edited by** com o nome dela.

## O caminho de uma campanha

| Status na tela | O que significa | Quem avança |
|---|---|---|
| **Drafting** | O agente está escrevendo | O agente, até terminar |
| **Draft** | Rascunho, ainda editável | Você, com **Send for approval** |
| **Awaiting approval** | Esperando um administrador | Um administrador, com **Approve** (ou **Back to draft**) |
| **Approved · not live** | Aprovada, ainda não foi para as plataformas | Um administrador, com **Start** |
| **Active** | Rodando em pelo menos uma plataforma | **Pause** ou **End** |
| **Paused** | Desligada nas plataformas | **Resume** ou **End** |
| **Off, limit reached** | Desligada pelo limite de gasto da organização | O limite: volta sozinha quando ele permite (veja **Limite de gasto**) |
| **Ended** | Encerrada. Não volta a rodar | Ninguém |

Uma campanha **Active** ou **Approved** com mudanças esperando mostra também **Changes waiting for approval**.

## Criar uma campanha

1. Em **Campaigns**, clique em **New campaign**.
2. Escolha a organização (**Organization**) e como quer começar: **Write it yourself** ou **Draft with the AI agent**.
3. Preencha ou revise o rascunho (veja as duas seções abaixo).
4. Clique em **Save draft** para guardar, ou em **Send for approval** quando estiver pronta.

Ao lado do formulário há o painel **Summary** (variantes, orçamento diário, plataformas, quem escreveu) e a lista **Before it goes out**, com as verificações abaixo.

### Escrever você mesmo

O quadro **Strategy** tem:

- **Campaign name**.
- **Objective**: **Sales**, **Lead generation** ou **Awareness**.
- **Daily budget, all platforms**: um valor como 25.00. O mínimo é 5,00 por dia para cada plataforma escolhida, em qualquer moeda.
- **Landing page**: o endereço para onde o anúncio leva.
- **Platforms**: Meta e Google Ads. Uma plataforma sem conta conectada mostra **Not connected**.
- **Audience**: **Edit audience** abre **Age from**, **Age to** e **Interests**. Sem nada preenchido o anúncio vai para **Everyone the platform reaches.**

O quadro **Variants** reúne:

- **Copies**: os textos do anúncio, com nome e contagem de caracteres. **Write with AI** (ou **Rewrite with AI**) pede um texto ao agente sem salvar nada.
- **Assets**: imagens e vídeos escolhidos da sua biblioteca, com **Add from Media** (veja [Mídia](/help/midia)).

Cada combinação de texto e arquivo vira uma variante, e o painel mostra quanto sobra por variante se o orçamento for dividido igualmente.

### Rascunho com o agente de IA

Escolha **Draft with the AI agent** e descreva o que quer anunciar no campo **What do you want to advertise?** (até 2.000 caracteres). Clique em **Write the draft**.

O agente escreve **uma linha por vez**, e você vê o rascunho crescer na tela (você pode sair da página). As 10 linhas, em ordem, são: nome, objetivo, orçamento diário, página de destino, público, plataformas, três textos (**Copy · Short**, **Copy · Long** e **Copy · Aggressive**) e os arquivos.

O que o agente lê (aparece em **The agent read**):

- **Brand Voice** e **Positioning**, da [Central da Marca](/help/marca).
- O **produto** do Brand Hub a que o texto se refere, quando há um.
- Os arquivos da **Media**: primeiro os do produto, depois os mais recentes.

Como ele decide:

- **Página de destino**: o primeiro endereço https que você escreveu no texto; se não houver, a página do produto.
- **Público**: o público da aba **Audience** da Central da Marca, estreitado pelo texto.
- **Orçamento**: o valor que você citou. Sem valor, ou abaixo do mínimo, ele usa o mínimo; se não couber no limite de gasto, baixa até caber.
- **Plataformas**: as que a organização tem conectadas; sem contas conectadas, Meta e Google Ads.

Cada linha mostra o motivo e quem a escreveu. Toque numa linha para mudar: ela passa a aparecer como **Edited by you** e o agente não a reescreve mais. **Stop** interrompe o agente e mantém o que já foi escrito. **Draft again** reescreve com um texto novo só as linhas do agente.

Quando termina, a campanha vira **Draft**. **O agente nunca envia para aprovação, nunca aprova e nunca muda o limite de gasto.** Isso é sempre feito por uma pessoa.

Se uma linha falha, a tela explica o motivo, mantém o que já foi escrito e avisa **Nothing was sent or spent.** Os motivos comuns:

| Motivo | O que fazer |
|---|---|
| O Brand Hub não tem público | Preencha a aba **Audience** na Central da Marca, ou escreva o público no formulário |
| Nenhum endereço https e nenhum produto com página de destino | Cite o endereço no texto, ou cadastre a página no produto (**Open the Brand Hub**) |
| Não há imagem nem vídeo na Media | Envie arquivos (**Open Media**), ou escolha na tela |
| O limite de gasto não tem espaço para o orçamento mínimo | Aumente o limite, ou defina o orçamento na tela |
| O agente demorou demais | **Try again** ou **Continue by hand** |

## Verificações antes de sair

A lista **Before it goes out** confere:

- **Campaign name** preenchido, **Objective** escolhido e ao menos uma plataforma.
- O orçamento diário cobre o mínimo (5,00 por plataforma).
- A página de destino responde: o endereço precisa ser **https** e a página precisa responder (um redirecionamento conta como resposta).
- Há ao menos uma cópia e um arquivo (**variants**).

Essas verificações **bloqueiam** o envio para aprovação, a aprovação e o início. Duas outras só **avisam**:

- Google Ads: textos acima de 90 caracteres não cabem (**Google Ads: all copies fit** fica vermelho).
- Uma plataforma escolhida sem conta conectada: a campanha roda só nas outras.

## Limite de gasto

Em **Spending limits** (atalho na lateral), cada organização que você administra tem:

- **Monthly limit**: o máximo para anúncios no mês, somando todas as campanhas e plataformas. **No monthly limit** deixa sem teto. Com o valor 0 nada pode rodar.
- **Currency**: a moeda da organização. Só muda quando nenhuma campanha está aprovada ou rodando e nenhuma conta de anúncios está conectada.
- **Warn before the limit**: o aviso em **70%**, **80%** ou **90%** do limite.

Clique em **Save limits** para gravar. Só administradores mudam o limite, e o agente de IA não consegue aumentá-lo.

**Como o limite vale:** ao aprovar, retomar, iniciar ou aprovar um aumento de orçamento, o Postiz soma o orçamento diário de todas as campanhas já aprovadas e confere se o valor, multiplicado pelos dias que restam no mês, cabe no que sobra. Se não couber, a ação é recusada com **This budget does not fit the spending limit. The most that fits is {valor} a day.** O quadro **Spending limit** do formulário mostra o que resta.

### Corte automático

O limite também corta sozinho (a tela diz **It is a hard stop.**). A cada hora, depois de ler o gasto das plataformas, o Postiz confere cada organização que tem limite e campanhas que já foram iniciadas:

- Se o gasto do mês, somado a 2 horas do orçamento diário das campanhas que rodam, chega ao limite, **todas** as campanhas **Active** da organização, e as **Approved** que já foram enviadas às plataformas, passam a **Off, limit reached** e são desligadas nas plataformas.
- Quando isso acontece, a lista mostra o aviso **{organização} reached its spending limit**, com **See what ran** (abre a aba **Off, limit reached**) e **Raise the limit**. A campanha mostra **Turned off by the spending limit.** com o dia em que volta.
- Uma campanha **Off, limit reached** não tem **Resume**: ela só volta pelo limite. Você ainda pode **Pause**, **Edit** e **End**.
- Ela volta (para **Approved**, e o Postiz a liga de novo nas plataformas) no primeiro dia do mês seguinte, ou na hora em que um administrador aumenta o limite em **Spending limits**. As campanhas voltam uma a uma, da mais antiga para a mais nova, e só as que cabem no limite: as outras continuam desligadas.
- Ao salvar um limite menor, o corte também é feito na hora, sem esperar a leitura da hora seguinte.

> [!NOTE]
> O gasto é lido a cada hora, então a última hora pode passar um pouco do limite. A tela de limites mostra quanto passou (**went over in the last hour before the cut**).

> [!NOTE]
> O Postiz grava avisos de limite perto de atingir (conforme **Warn before the limit**), de limite atingido e de falha ao desligar uma campanha, mas ainda não os entrega por Telegram nem dentro do app (veja **Em breve**).

## Aprovar, iniciar, pausar e encerrar

Abra a campanha na lista. Os botões dependem do status:

| Status | Botões |
|---|---|
| **Draft** | **Edit** |
| **Awaiting approval** | **Back to draft**, **Approve** |
| **Approved · not live** | **Start**, **Pause**, **Edit**, **End** |
| **Active** | **Pause**, **Edit**, **End** |
| **Paused** | **Resume**, **Edit**, **End** |

1. **Approve** passa as verificações e o limite. Se algo falhar, a tela mostra **This campaign cannot go out yet.** com o que corrigir.
2. **Start** envia a campanha às plataformas em que a organização tem conta conectada. Sem nenhuma conta aparece **Connect an ad account first**, com o botão **Open Connections**. Enquanto envia, a tela mostra **Starting on Meta…**. A campanha só vira **Active** quando uma plataforma confirma que ela roda.
3. **Pause** desliga nas plataformas. A tela diz **Turning off…** até a plataforma confirmar, e **Resume** volta a **Approved** até a plataforma confirmar de novo.
4. **End** pede confirmação (**End this campaign? It cannot be started again.**). O Postiz só pausa a campanha nas plataformas: nada é apagado e os resultados ficam.

O orçamento diário é dividido em partes iguais entre as plataformas que rodam, e a sobra de centavos vai para a primeira.

### Editar uma campanha que já foi aprovada

**Edit** abre uma tela própria. Nela:

- **Aplicado na hora** (**Right away**): ligar e desligar cópias ou arquivos, mudar o público e **reduzir** o orçamento.
- **Depois da aprovação** (**After approval**): **aumentar** o orçamento e adicionar cópias ou arquivos novos. Eles ficam marcados como **Waiting for approval**, e um administrador usa **Approve changes** ou **Discard changes** na campanha.
- **Travados**: **Objective** e **Landing page** (mudar a página quebraria o rastreio dos resultados passados). Um texto que já rodou não pode ser reescrito: adicione uma nova cópia.
- Pelo menos uma cópia e um arquivo precisam ficar ligados.

## Resultados

Os resultados vêm das próprias plataformas (Meta e Google Ads): a cada hora o Postiz lê o gasto, as impressões e os cliques de cada campanha iniciada, e guarda. Cada leitura relê os últimos 3 dias, porque as plataformas corrigem os números recentes. Uma campanha encerrada continua sendo lida por 3 dias, para os últimos gastos entrarem. Se a leitura de uma plataforma falha, a campanha mantém os últimos números até a próxima hora. Se o acesso da conta expirou, reconecte (veja [Contas de anúncios](/help/ads-conexoes)).

O **Range** (seletor de período) tem **Today**, **Last 7 days** (o padrão), **Last 30 days** e **This month**. Ele aparece no alto da lista de campanhas e na aba **Telemetry** da campanha.

Na campanha, a aba **Telemetry** aparece depois que a campanha foi enviada a uma plataforma. Ela mostra:

- A nota **Pulled from {plataformas} every hour. Last pull {tempo}.** (ou **Not pulled yet.** antes da primeira leitura).
- Os quadros **Spend**, **Impressions**, **CPC**, **Purchases** e **ROAS**. O CPC é o gasto dividido pelos cliques no link.
- A tabela **By platform**, com o formato (tipo de campanha) de cada plataforma.
- A tabela **By variant**, com cada par de texto e arquivo e o código do seu link de rastreio. Uma plataforma que escreve os próprios textos aparece numa linha única (**written from every copy**).

**Purchases** e **ROAS** ficam com traço (—): eles dependem de uma fonte de vendas, que ainda não existe. A matriz da aba **Variants** também mostra o gasto dos últimos 7 dias (**Last 7 days.**).

## Detalhe e aba Platforms

A página da campanha mostra **Objective**, **Daily budget**, **Audience**, **Variants** (a matriz de textos e arquivos) e as abas **Platforms** e **Telemetry**. Para cada plataforma, a aba mostra como a campanha foi traduzida: tipo de campanha, orçamento por dia, idades, interesses, os anúncios (um por variante), os links de rastreio e a página de destino. O estado vem em palavras: **In sync**, **Starting…**, **Turning off…**, **Failed: {motivo}**, **Could not turn off: {motivo}** ou **Access expired** (com **Reconnect**).

> [!NOTE]
> O Postiz repete uma sincronização que falha por até 6 horas. Se a plataforma recusar os textos, o motivo aparece na aba **Platforms**; corrija e use **Start** de novo.

## Pelo Claude

Hoje o Claude ainda não lista, cria nem pausa campanhas de ads: isso chega em uma etapa futura do MCP (**Em breve**). Aprovar, iniciar, retomar e mudar o limite de gasto ficam sempre no app, nunca pelo MCP. Veja [O que o MCP pode fazer](/help/mcp-acoes).

## Em breve

Estas partes ainda não estão disponíveis:

- **Compras e ROAS**: dependem de uma fonte de vendas. Hoje o Postiz lê das plataformas só gasto, impressões e cliques.
- **Pagamentos e leads**: ligação com Stripe, Pagar.me e Mercado Pago, entrada de leads e o alerta de ROAS.
- **Entrega dos alertas**: os avisos de limite já são gravados, mas ainda não chegam pelo Telegram nem dentro do app.
- **Propostas de otimização** (V2) feitas pelo agente.
- **Aprovações** lendo as campanhas de ads.
- **Claude**: listar campanhas, ver resultados, criar rascunho e pausar.
`,
};

export const adsConexoesPage: HelpPage = {
  slug: 'ads-conexoes',
  title: 'Contas de anúncios',
  body: `# Contas de anúncios

Conecte a conta de anúncios da Meta e do Google Ads de cada organização para que as campanhas aprovadas possam rodar.

## Onde fica

No menu **Ads**, clique em **Ad accounts** na lateral. A tela se chama **Ad accounts** (com o caminho **Connections**) e mostra: "Where each organization spends its ad budget. One account per platform for each organization." Só **Administrador** e **Super Administrador** acessam.

> [!NOTE]
> Estas telas ainda não têm tradução para o português: os nomes aparecem em inglês, e este guia usa os mesmos.

A tabela tem as colunas **Account**, **Organization**, **Connected by**, **Campaigns** (quantas estão rodando ou pausadas) e **Status**: **Connected**, ou **Access expired** com a data.

## Antes de conectar

- Cada organização tem **uma conta por plataforma**: uma da Meta e uma do Google Ads.
- A conta de anúncios precisa ter **forma de pagamento** cadastrada e **país** definido na plataforma. Sem isso o Postiz recusa (**no payment method, so it cannot run ads** / **no business country set**).
- A moeda da conta tem de ser a mesma da organização (a que você escolhe em **Spending limits**, veja [Ads](/help/ads)).
- Na Meta é preciso ter uma **Página** do Facebook: ela é escolhida na conexão. Sem Página a conexão é recusada.

> [!WARNING]
> Uma plataforma pode aparecer como **Not set up on this server**. Quer dizer que o servidor do Postiz não tem as chaves dela e ela não pode ser escolhida. Quem hospeda o Postiz precisa configurá-las.

## Conectar uma conta

1. Em **Ad accounts**, clique em **Connect an account** e escolha **Meta** ou **Google Ads**.
2. Entre na plataforma e autorize o acesso. Você volta ao Postiz.
3. Na tela **Choose a Meta ad account** (ou **Choose a Google Ads account**), escolha a conta. Cada uma mostra se tem **payment method on file** e para que país os anúncios rodam (**Ads run in {país}**).
4. Em **Connect it to**, escolha a organização. Na Meta, escolha também a **Page**.
5. Clique em **Connect {nome da conta}**. A tela confirma **Account connected**.

Se algo falhar, a tela mostra **Could not connect {plataforma}** com o motivo e o botão **Back to Connections**.

## Reconectar

Quando o acesso expira, a conta mostra **Access expired** e o botão **Reconnect**. Reconecte antes de qualquer coisa: com o acesso expirado o Postiz não consegue pausar as campanhas dela na plataforma. Os anúncios na aba **Platforms** também mostram **Access expired** com **Reconnect**.

## Desconectar

1. Na linha da conta, clique em **Disconnect**.
2. Confirme em **Yes, disconnect** (a pergunta é **Disconnect {conta}? Its campaigns stop running on {plataforma}. Past results stay in Postiz.**).

O Postiz primeiro tira a conta de novas sincronizações, depois **desliga as campanhas dela na plataforma** e só então apaga o acesso. Os resultados passados ficam. A desconexão é recusada quando:

- uma sincronização da campanha está em andamento (tente de novo em instantes);
- o acesso expirou (reconecte e depois desconecte, senão os anúncios continuariam gastando);
- a plataforma não deixou desligar uma campanha (a mensagem diz qual).

Se a conta era a única da plataforma, as campanhas que dependiam dela deixam de rodar nela. A outra plataforma continua com a parte que já tinha do orçamento: o Postiz não aumenta o orçamento dela sozinho.

## Pelo Claude

Um administrador conectado ao Claude por OAuth pode pedir para ver as contas de ads da organização: plataforma, nome, se está conectada ou expirada, a moeda e se há limite de gasto. O Claude também entrega os links para as conexões e para os limites. Conectar a conta em si continua sendo feito aqui no app. Quem não é administrador, ou usa uma chave de API, recebe o aviso de que é preciso um administrador. Veja [O que o MCP pode fazer](/help/mcp-acoes).

## Depois de conectar

Com a conta conectada, **Start** na campanha aprovada envia os anúncios às plataformas, e **Pause**, **Resume**, **End** e as mudanças de orçamento são repassadas a elas. Veja [Ads](/help/ads).
`,
};

export const vendasPage: HelpPage = {
  slug: 'vendas',
  title: 'Vendas',
  body: `# Vendas

Encontre empresas que combinam com o seu cliente ideal, revise cada resultado, mande sequências de e-mails e acompanhe os negócios do primeiro contato até ganho ou perdido. Os e-mails saem das caixas de e-mail da própria organização, e só depois de uma pessoa aprovar cada mensagem.

## Onde fica

No menu lateral, clique em **Sales**. O item aparece para **Usuário**, **Administrador** e **Super Administrador**, mas só quando as Vendas estão ativas para a organização:

- Se estão desativadas, quem não é Super Administrador não vê o item no menu.
- O **Super Administrador** vê o item sempre. Ao abrir uma organização sem Vendas, ele encontra **Sales is off for this organization** e o botão **Turn on Sales**.
- Quem abre o endereço direto, sem estar ativo, lê **Sales is not available for this organization yet.**

As Vendas são **da organização atual**, como os posts: cada organização tem o próprio funil.

> [!NOTE]
> As telas de Vendas ainda não têm tradução para o português: os nomes aparecem em inglês, e este guia usa os mesmos.

A tela tem nove abas, à esquerda: **Pipeline**, **Win-back**, **Find businesses**, **Review**, **Plans**, **Sequences**, **Outbox**, **Replies** e **Settings**. **Outbox** mostra quantas mensagens esperam por você e **Replies** quantas respostas ainda estão sem classificação.

## Quem pode o quê

| Ação | Usuário | Administrador | Super Administrador |
|---|---|---|---|
| Buscar, revisar, adicionar empresas, mexer nos negócios e escrever planos | Sim | Sim | Sim |
| Criar sequências, inscrever negócios, parar uma inscrição, aprovar, editar ou pular mensagens do **Outbox** e classificar respostas | Sim | Sim | Sim |
| Ver as caixas de e-mail (**Mailboxes**) | Sim | Sim | Sim |
| Conectar, testar, pausar, retomar, mudar o limite diário ou remover uma caixa de e-mail | Não | Sim | Sim |
| Conectar ou remover a chave do Google ou de uma fonte de CNPJ, ligar o raspador gratuito, mudar **Settings** | Não | Sim | Sim |
| Ver e acrescentar à lista de descadastro (**Opt-out list**) | Não | Sim | Sim |
| Desfazer um descadastro detectado numa resposta | Não | Sim | Sim |
| Excluir uma empresa ou um contato (pedido LGPD) e usar a página de **Privacy** | Não | Sim | Sim |

Quem não é administrador vê, por exemplo, **Only an admin can change sources and settings.**, **Only an admin can see the opt-out list.**, **Only an admin can connect mailboxes.** e **Only an admin can erase data.**

## 1. Planos de vendas

Um plano guarda a meta, o cliente ideal e os números do funil. Abra a aba **Plans** (**Sales plans**).

1. Em **Start from a preset**, escolha um modelo com **Use this preset**: todo plano nasce de um modelo. Os modelos trazem valores iniciais de benchmarks públicos e estimativas. A tela avisa para trocar pelos seus números depois de 30 dias.
2. Em **Goal and reverse funnel**, preencha **Name**, **Goal per month** (ou por trimestre, em **Period**), **Average ticket** e **Cycle (days)**.
3. Em **Ideal customer (ICP)**, preencha **Categories**, **Around** (cidade), **Radius (km)** e **Disqualifiers**. Digite e aperte Enter para adicionar cada item.
4. Confira o funil reverso: da meta e do ticket médio o Postiz calcula quantos negócios e contatos por semana você precisa, com **Reply rate**, **Meeting rate**, **Proposal rate** e **Win rate**. A coluna **Actual** conta os negócios ligados ao plano neste mês ou trimestre.
5. Use as abas **Numbers**, **Map** (mapa mental, com arrastar e zoom) e **Markdown** (texto livre: ofertas, cadência, objeções). Clique em **Save plan**.

**Delete plan** apaga o plano e os negócios continuam no funil, sem plano. O ICP do plano alimenta **Find businesses** e a nota **Fit**.

## 2. Encontrar empresas

A aba **Find businesses** busca empresas: "Search Google Maps for businesses that match a plan. You review every result before anything happens." Em **New search**, o campo **Where to look** tem duas opções: **Google Maps** e **CNPJ (CNAE + city)**.

### Busca no Google Maps

**Antes de buscar (administrador):** em **Settings**, conecte a sua chave do **Google Places** (Places API New). A busca usa a chave da sua organização, e o Google cobra dessa chave. Sem chave a tela avisa **Connect a Google key in Settings first.**

1. Clique em **New search**.
2. Escolha o **Sales plan**: ele preenche **What to look for** e **Where** (você pode mudar). Escolha **Radius** e **At most** (quantas empresas, até 60 por busca).
3. A tela estima o uso da cota gratuita do Google (**About {n} businesses · uses {x} of your {y} free calls this month**). Se a busca passar da cota gratuita, um aviso (**This search passes your free Google quota**) mostra o que falta e pede para confirmar com **Continue on my key (Google bills you)**. Se o limite mensal da chave já foi atingido, a busca é recusada até um administrador aumentar o limite em **Settings**.
4. Clique em **Search**. A busca roda em segundo plano e você pode sair da página (**{n} of {total} checked**). Para cada empresa, o Postiz checa o site e consulta o CNPJ quando acha um.

A lista **Recent searches** guarda as buscas anteriores.

> [!NOTE]
> A contagem de uso é feita pelo Postiz. O Google conta a cota gratuita para toda a sua conta de cobrança do Google, inclusive o uso fora do Postiz.

### Busca por CNAE e cidade (CNPJ)

Escolha **CNPJ (CNAE + city)** para achar empresas pela atividade e pela cidade, em bases de CNPJ (dados da Receita Federal), sem usar o Google.

**Antes de buscar (administrador):** em **Settings**, na seção **CNPJ search (CNAE + city)**, conecte a chave de uma fonte: **CNPJá**, **CNPJ.ws** ou **Casa dos Dados**. Cada fonte mostra se o plano é **Free plan** ou **Paid** e tem o botão **Create an account**. Se mais de uma estiver conectada, **Use for CNPJ searches** escolhe a padrão. Sem fonte conectada a tela avisa **Connect a CNPJ source in Sources first**.

1. Em **New search**, escolha **CNPJ (CNAE + city)**.
2. Em **Activities (CNAE)**, escolha de 1 a 5 atividades (**Up to {n} activities**). Com um plano, **Use plan ICP** traz as categorias do plano que são códigos CNAE de 7 dígitos.
3. Em **City**, escolha a cidade.
4. Escolha **At most**: 50, 100 ou 200 empresas, e a **Source**, se houver mais de uma.
5. A tela estima o uso (**Up to {n} businesses · uses {x} of your {y} free {fonte} records this month**). Se passar da cota gratuita da fonte, aparece **This search passes your free quota of {fonte}** e você confirma com **Continue on my {fonte} key**. Se o limite mensal da fonte foi atingido, a busca é recusada até um administrador aumentá-lo.
6. Clique em **Search**. O resultado abre na lista de revisão, como na busca do Google Maps.

> [!WARNING]
> Os telefones e e-mails do cadastro de CNPJ costumam ser do contador, não da empresa. Confira antes de enviar qualquer coisa (**Phones and e-mails in the registry are often the accountant's. Check before you reach out.**).

### Raspador gratuito do Google Maps

O raspador (**Free scraper**) busca no Google Maps sem usar a chave do Google. Ele só existe quando quem hospeda o Postiz configurou o servidor do raspador; sem isso a opção não aparece. Cada organização precisa escolher usá-lo:

1. Um administrador abre **Settings** e liga **Free scraper**. A tela avisa que isso coleta dados do Google Maps sem a permissão do Google, o que vai contra os termos do Google, e que a sua organização escolhe usar. Confirme em **Yes, turn it on**. A tela guarda quem ligou e quando.
2. Na busca do Google Maps, o raspador entra quando não há chave do Google (botão **Use the free scraper**) ou quando a busca passa da cota gratuita do mês (botão **Use the free scraper** no aviso). Ele nunca é usado sem você escolher.
3. As empresas encontradas ficam marcadas com a origem **Scraper**.

Se o raspador não terminar, a busca mostra **The search did not finish**, com **Try again**.

## 3. Revisar os resultados

Cada busca abre numa lista de revisão (aba **Review**). Cada linha mostra a empresa, os sinais (**No website**, **Website is down**, **Site not https**, **Rating**, **Opened {n} months ago**) e a nota **Fit** de 0 a 100. **Why this score** explica a conta: sem site, site fora do ar ou sem https, nota baixa, categoria do ICP, dentro do raio, empresa nova, telefone e e-mail. Sem plano, as linhas do ICP valem 0.

1. Clique em **Accept** para trazer a empresa para o funil, ou **Discard** para descartar. Dá para marcar várias (**Select all**) e usar **Accept {n}** ou **Discard {n}**.
2. Em **Accept to plan**, escolha a que plano os negócios aceitos pertencem.
3. **Show discarded** mostra de novo o que foi descartado.

Aceitar cria a empresa, o contato e um negócio na etapa **New**, com você como dono. Quem já está no funil aparece como **Already in the pipeline**. Empresas que não servem ficam agrupadas em **{n} not a fit**: **Closed permanently**, **Outside the ideal profile**, **Already a customer** ou **On your opt-out list**.

## 4. Adicionar empresas à mão

Em **Pipeline**, **Add deal** abre a tela **Add businesses**, com duas opções.

**Add one**: **Company name**, **CNPJ**, **Website**, **Phone**, **City**, **Contact name**, **Role**, **E-mail** e **Contact phone**, mais **Origin** e **Legal basis (required)**.

**Import CSV**: escolha o arquivo, relacione as colunas (**Columns**, **Not used**), confira a **Preview** e clique em **Import {n}**. A prévia separa **New company**, **Already in Sales**, **On the opt-out list** (essas são puladas) e **Invalid**. Um arquivo tem um máximo de linhas, e linhas sem origem e base legal são recusadas.

A **Legal basis (required)** é uma destas: **Legitimate interest (B2B)**, **Consent** ou **Contract**. A **Origin** de cada linha (por exemplo, "Event: Feira SP, Nov 2026") fica guardada para cada empresa e contato (LGPD).

## 5. O funil (Pipeline)

A aba **Pipeline** é um quadro de negócios, "from first contact to won or lost". No alto: **Open deals**, **Pipeline value / month**, **Ready for a call** e **Stale**. Filtre por **Owner**, **Sales plan** e **Min Fit**.

As colunas são **New**, **In sequence**, **Replied**, **Meeting**, **Qualified**, **Proposal**, **Negotiation**, **Won** e **Lost**. Arraste um cartão para mudar de etapa. O Postiz também move cartões sozinho: ao inscrever um negócio de **New** numa sequência ele vai para **In sequence**, e quando a pessoa responde ele vai para **Replied** (veja as seções de sequências e respostas, abaixo).

Clique num cartão para abrir o painel do negócio: **Stage**, **Value**, **Owner**, **Sales plan**, **Next action** com **Date**, **Notes** (**Add note**) e a linha do tempo **Activity**. Se o contato tem e-mail e o negócio não está fechado, aparece o botão **Enroll in a sequence**; um negócio já inscrito mostra a sequência e o passo (**{sequência} · step {n} of {m}**) e o botão **Stop**. A linha do tempo registra os eventos de e-mail (**Enrolled in a sequence**, **E-mail sent**, **Replied**, **Interested**, **E-mail bounced**, **Opted out**, **Opt-out undone**). Se duas pessoas mexem no mesmo negócio, a segunda vê **Someone moved this deal first.**

- Um cartão fica **parado** (**Stale**) quando passa dos dias definidos para a etapa. O painel diz, por exemplo, "{n} days in {etapa}, over the {max} days set for this stage".
- **Mark as lost** pede um motivo (**Price**, **Timing, not now**, **No answer**, **Chose a competitor**, **Not our ICP** ou **Other**) e uma nota opcional. O motivo **Opted out** só é colocado pelo Postiz, quando a pessoa pede para sair (veja **Respostas**). O motivo mostra em quantos dias o negócio volta ao Win-back (**win back after {n} days**) ou **never**.
- Um negócio **Won** ou **Lost** fica fechado, e a sequência dele para.

### Win-back

A aba **Win-back** reúne negócios perdidos que voltam depois dos dias definidos para o motivo: "Lost deals come back here after the days set for their reason". Um negócio perdido não é alterado: o Postiz cria um negócio novo de win-back. Um negócio ganho também pode ser levado para lá à mão (**Add to win-back**), para um cliente que foi embora.

As etapas são **Eligible**, **Requalify**, **New offer**, **Reengaged**, **Reopened** e **Closed**. **Reopen** cria um negócio novo na etapa **New**, ligado ao original.

## 6. A empresa e a LGPD

Clique no nome da empresa para ver **Company data**, onde cada campo mostra de onde veio: **Address**, **Phone**, **Website**, **Rating**, **CNAE**, **Opened**, os **Contacts**, os **Deals** e a **Activity**. **Refresh** atualiza os dados e **Enrich** guarda um CNPJ para consultar. **Origin of this data (LGPD)** mostra a **Source** (**Google Maps**, **CNPJ**, **CSV**, **Ad** ou **Manual**) e a **Legal basis**.

Um administrador pode atender um pedido de exclusão: **Delete (LGPD request)** na empresa ou **Delete contact** no contato. O e-mail e o telefone vão para a lista de descadastro, para nunca serem adicionados de novo. Para apagar os dados de vez, use a página de privacidade (veja **Privacidade e exclusão definitiva**, abaixo).

## 7. Settings e descadastro

A aba **Settings** (**Sources and settings**) tem links para **Mailboxes**, **Opt-out list** e **Privacy and data erasure (LGPD)**, e, para administradores:

- **Free scraper** (só quando o servidor tem o raspador, veja acima) e **CNPJ search (CNAE + city)**, com as chaves das fontes de CNPJ.
- **Google Places**: **Connect** com a **Google API key** (guardada criptografada e nunca mostrada de novo), **Test again** e **Remove key**.
- **Usage this month**: quanto foi usado, contado pelo Postiz. A cota gratuita do Google vale para toda a sua conta de cobrança do Google; defina uma cota também no Google Cloud (**Open Google Cloud quotas**).
- **Monthly limit per SKU**: acima dele o Postiz não chama o Google com essa chave até um administrador aumentar.
- **Scores**: **Fit at least** e **Engagement at least**. O negócio é **Ready for a call** quando passa nos dois.
- **Stale after**: dias que um cartão pode ficar em cada etapa.
- **Win back after**: dias por motivo de perda. Vazio significa **Never**.
- **Currency**.

Clique em **Save settings**.

A **Opt-out list** (link em **Settings**) reúne pessoas e empresas que pediram para não ser contatadas: "Nothing is ever sent to them." Um administrador acrescenta itens à mão em **Add manually** (**Kind**: **E-mail**, **Phone** ou **Domain**, **Value** e **Reason**), para um pedido que veio por telefone, pessoalmente ou por carta. As entradas **não podem ser removidas**: ficam como uma impressão digital, para sobreviver a uma exclusão. As automáticas aparecem como **Automatic**: um descadastro por resposta ou pelo link do e-mail entra aqui sozinho.

## 8. Caixas de e-mail

Os e-mails de vendas saem das suas próprias caixas de e-mail, nunca de um endereço do Postiz: "Sales e-mails go out from your own mailboxes, never from Postiz." Em **Settings**, clique em **Mailboxes**. A tela mostra **Sent today**, **Bounce rate, 7 days**, **Replies read today** (com **Last check**) e a lista **Connected**.

1. Um administrador clica em **Connect a mailbox**.
2. Preencha **E-mail address**, **From name**, **SMTP host**, **SMTP port**, **IMAP host**, **IMAP port** e **App password**. **DKIM selector (optional)** ajuda a conferir o DNS. O SMTP envia e o IMAP lê as respostas.
3. Para **Gmail and Google Workspace**, use uma senha de app (Conta Google > Segurança > Senhas de app): o Postiz nunca vê a sua senha do Google.
4. Clique em **Connect**. O Postiz testa a conexão antes de guardar. A senha é guardada criptografada e não aparece depois. O mesmo endereço não pode ser conectado duas vezes.

Cada caixa mostra o estado: **Sending**, **Paused** ou **Needs attention** (não consegue enviar), o uso do dia (**Today**, **{n} left, the rest go tomorrow**) e o resultado do DNS (SPF, DKIM e DMARC: **Found**, **Missing** ou **Not checked**). No menu da caixa (**Mailbox menu**) um administrador tem **Test**, **Check DNS**, **Pause** ou **Resume**, **Edit cap** (**Daily cap**) e **Remove mailbox**.

- O limite diário começa em 30 e vai no máximo a 50 e-mails por caixa. Se houver mais de uma caixa, o envio é dividido entre elas.
- Os e-mails saem de segunda a sexta, das 8h às 18h no fuso da caixa (o do administrador que a conectou; se não houver, São Paulo), com um intervalo de 1 a 3 minutos entre um e outro.
- Uma caixa se pausa sozinha quando mais de 2% dos e-mails do dia voltam (**A mailbox pauses itself above 2% in a day**, e com pelo menos 2 devoluções). As mensagens aprovadas esperam até você retomá-la (**Its approved messages wait until you resume it.**).
- **Remove mailbox** pede confirmação: as sequências dela param e as mensagens não enviadas são puladas (**Its sequences stop and its unsent messages are skipped.**).
- O Postiz lê a caixa de entrada de cada caixa a cada 5 minutos para achar as respostas.

## 9. Sequências

Uma sequência é uma série de passos (e-mails e tarefas) que o Postiz prepara para cada negócio inscrito: "Each due step becomes a message in the Outbox. Nothing is sent until a person approves it."

### Criar uma sequência

1. Abra a aba **Sequences** e clique em **New sequence**. A lista mostra, para cada uma, **{n} steps**, **{n} enrolled** e **{n} replies**.
2. Preencha **Sequence name**, **Language** (português ou inglês: define o rodapé do e-mail) e, se quiser, o **Sales plan**. A nova sequência já vem com um modelo de 4 passos.
3. Em cada passo, escolha o tipo (**Step type**): **E-mail** (com **Subject** e **Message**) ou **Task**, e o **Day** em que ele vence (0 é o dia da inscrição). O dia de cada passo precisa vir depois do anterior. Use **Insert variable** para colocar dados do negócio no texto: \`first_name\`, \`name\`, \`company\`, \`city\`, \`rating\`, \`reviews\`, \`website\`, \`sender_name\` e \`sender_company\` (escritas entre chaves duplas).
4. Um e-mail pode ser **Send as a reply in the same thread** (**Written as a reply**), mas só depois de um e-mail anterior. O primeiro passo tem de ser um e-mail novo, não uma resposta.
5. Use **Add a step** (até 7 passos), **Move up**, **Move down** e **Remove step**. A tela avisa quando o primeiro e-mail passa de 80 palavras (**The first e-mail has {n} words; short first e-mails get more replies.**).
6. Em **Preview for a contact**, veja a sequência salva preenchida com os dados de um negócio. Se faltar uma variável, a tela mostra **Missing variable: {nomes}.** e a mensagem fica retida no Outbox até você preencher o dado ou mudar o texto.
7. Clique em **Save**.

Uma **Task** não envia nada: ela vira a próxima ação do negócio, para o dono fazer à mão. O passo de WhatsApp aparece como **Group C**, ainda não disponível.

Todo e-mail sai em texto simples, com um rodapé que o texto da sequência não remove: onde a empresa foi encontrada e o jeito de sair (responder SAIR ou abrir o link de descadastro). O Postiz **não** usa rastreio de abertura; só conta os cliques nos links do texto (veja **Engagement**, abaixo).

### Inscrever negócios

- Na sequência, **Enroll deals** abre a lista **Deals in New** (filtre por **Sales plan**). Marque os negócios (**Select all**, **Clear**) e clique em **Enroll {n} deals**. Você escolhe a caixa em **Send from** ou deixa **Spread across mailboxes**. São até 200 negócios por vez.
- No painel de um negócio, **Enroll in a sequence** inscreve só aquele.
- A tela confirma (**{n} deals enrolled.**; **Their first message waits in the Outbox for your approval.**) e lista os que não entraram (**Not enrolled**), cada um com o motivo: **No e-mail address**, **On the opt-out list**, **Already in another sequence**, **Already went through this sequence**, **The deal is closed**, **No active mailbox to send from** ou **Could not start it, try again**.
- Ao ser inscrito, um negócio de **New** vai para **In sequence**.

### O que para uma sequência

A sequência de um negócio para quando:

- a pessoa responde (o negócio vai para **Replied**);
- a resposta pede para sair, ou a pessoa usa o link de descadastro (o contato vai para a **Opt-out list**);
- o e-mail volta (**bounce**) e o endereço é marcado como inválido;
- o negócio é ganho ou perdido (**Won** ou **Lost**);
- alguém clica em **Stop** no negócio, ou a caixa ou a sequência é removida;
- o contato ou a empresa entra na lista de descadastro, ou o contato fica sem e-mail.

Quando a sequência para, as mensagens ainda não enviadas dela são puladas ou bloqueadas.

## 10. Outbox: aprovação de cada mensagem

Nada sai sem uma pessoa aprovar: "Every message your sequences prepared. Nothing goes out until you approve it." Cada passo de e-mail que vence vira uma mensagem na aba **Outbox**.

No alto: **Waiting for you**, **Sent today** e **Replies today**. Filtre por **Sequence**, **Mailbox** e **Show** (**Ready to approve** ou **Held or blocked**).

1. Em cada mensagem, confira o destinatário, o assunto e o texto. **Edit** deixa mudar **Subject** e **Message**; clique em **Save**. O Postiz preenche as variáveis de novo, e uma variável que ainda falta continua impedindo a aprovação.
2. Clique em **Approve** para aprovar uma, ou marque várias (**Select**, **{n} selected**) e use **Approve {n}**. **Skip** (ou **Skip {n}**) pula a mensagem: ela não sai, e o negócio segue para o próximo passo.
3. Uma mensagem aprovada sai dentro do limite diário da caixa e da janela de envio (veja **Caixas de e-mail**). O Postiz confere de novo a lista de descadastro e o limite na hora de enviar.

Cada mensagem tem um estado: **{n} ready** (pronta para aprovar), **{n} held** (retida: variável faltando, caixa pausada ou removida, ou fora do horário ou do limite do dia, com a hora prevista de saída) ou **{n} blocked** (bloqueada porque o contato está na lista de descadastro; pular uma mensagem bloqueada encerra a inscrição). Só uma mensagem esperando aprovação pode ser editada. O Outbox mostra também o consentimento do contato (**E-mail OK** ou **Opted out**) e a origem da empresa.

## 11. Respostas

A aba **Replies** reúne as respostas às suas sequências: "A reply stops that deal's sequence right away." As caixas são lidas a cada 5 minutos, e cada resposta é ligada a um negócio pelo fio da conversa e pelo endereço (**Replies are read from your mailboxes every 5 minutes and matched to deals by thread and address.**). Filtre por **Classification** e por **Period** (**Last {n} days**).

O Postiz classifica cada e-mail que chega, nesta ordem:

| Classificação | Quando | O que o Postiz faz |
|---|---|---|
| **Bounced** | O e-mail voltou | Marca o endereço como inválido, para a sequência e pausa a caixa se as devoluções do dia passarem de 2% |
| **Out of office** | Resposta automática (por exemplo "ausente", "férias", "out of office") | Só guarda a resposta: o negócio e a sequência não mudam |
| **Opt-out** | O texto pede para sair (por exemplo "sair", "remover", "descadastrar", "não tenho interesse", "stop", "unsubscribe") | Coloca o e-mail na lista de descadastro, para a sequência, bloqueia as mensagens que faltam e leva o negócio, se ainda aberto, para **Lost** com o motivo **Opted out** |
| **New** | Qualquer outra resposta de uma pessoa | Para a sequência, pula as mensagens que faltam e leva o negócio de **New** ou **In sequence** para **Replied** |

Em cada resposta, a seção **What Postiz did** lista o que foi feito. Você pode:

- Marcar como **Interested** ou **Not now** (vale para respostas de pessoas, não para devoluções, descadastros e respostas automáticas). **Interested** soma pontos de **Engagement**, uma vez por resposta.
- Usar **Link to a deal** quando a resposta veio **Not matched to a deal**: **Find a deal** procura por empresa ou contato. **Open the deal** abre o negócio.
- Um administrador pode usar **Not an opt-out, undo** quando o Postiz entendeu errado: o desfazer vale por 7 dias depois da resposta, e fica no histórico do negócio.

### Engagement

A nota **Engagement** de um negócio agora é alimentada por estes sinais: resposta (+30), marcada como **Interested** (+30), primeiro clique num link de um e-mail (+10) e a primeira vez que o negócio vai para **Meeting** (+40). A nota perde 40% a cada 30 dias. Um negócio fica **Ready for a call** quando passa nas notas mínimas de **Fit** e **Engagement** (veja **Settings**).

## 12. Link de descadastro

Todo e-mail de sequência leva um link de descadastro no rodapé e os cabeçalhos de descadastro com um clique (que os programas de e-mail mostram como "Cancelar inscrição"). A pessoa que abre o link, sem conta nem login, vê **Stop receiving e-mails from {empresa}?** e o botão **Unsubscribe**; depois, **Done. You will not receive e-mails from {empresa} again.** A página mostra só o nome da sua organização, nada sobre o destinatário.

O efeito é o mesmo de uma resposta pedindo para sair: o e-mail vai para a **Opt-out list**, as sequências dele param, as mensagens que faltam são bloqueadas e o negócio, se ainda aberto, vai para **Lost** com **Opted out**. Se o link não vale ou não pôde ser processado, a página diz **This link is not valid or could not be processed. Try again later.**

Os links do texto do e-mail passam por um endereço do Postiz que conta o clique e leva para o destino. Só o primeiro clique de cada mensagem soma pontos.

## 13. Privacidade e exclusão definitiva (LGPD)

Em **Settings**, o link **Privacy and data erasure (LGPD)** abre a página de privacidade: "Erase personal data for good when someone asks, or when your organization decides to. Erasing cannot be undone." Só **Administrador** e **Super Administrador** usam (os outros leem **Only an admin can erase data.**). Ela tem três ações:

- **Erase a person's data**: preencha **E-mail**, **Phone**, **CNPJ** ou **Domain** (um só basta; registros já excluídos também entram na busca) e clique em **Find**. A tela mostra o que achou (**Companies**, **Contacts**, **Deals**, **Search results**, **E-mails**, **Replies**) e **Erase permanently** apaga, depois de confirmar (**Yes, erase it**). Se a busca achar uma empresa, os contatos dela também são apagados. O e-mail, o telefone e o domínio ficam na lista de descadastro como um código, para a pessoa nunca mais ser contatada.
- **Erase deleted records**: empresas e contatos que você excluiu ainda guardam nome, telefone e e-mail. **Start** apaga isso de vez.
- **Erase all Sales data**: apaga tudo sobre as empresas e pessoas de Vendas da organização inteira. Apaga: empresas, contatos, negócios e seu histórico, resultados de busca, e-mails esperando ou enviados e respostas. Fica: a lista de descadastro (como códigos), planos de vendas, sequências, caixas de e-mail, chaves das fontes e contagens de uso. Para confirmar, digite o nome da organização no campo **Type {nome} to confirm**.

As duas últimas rodam em segundo plano (**The erasure started.**), uma de cada vez (**An erasure is running.**). A seção **History** mostra quem apagou o quê e quando, com o estado (**Running**, **Done** ou **Failed**). Só valores mascarados ficam guardados.

> [!WARNING]
> Apagar não tem volta. Confirme o que a tela mostra antes de clicar em **Yes, erase it**.

## Pelo Claude

O Claude trabalha no Vendas pela conversa, com o login por OAuth: qualquer membro ativo da organização, com o Vendas ligado, pode fazer o que faz na tela. Ele pode:

- Ver o que está configurado, os negócios, a **Outbox**, as respostas e as buscas.
- Atualizar um negócio, anotar no histórico, aceitar ou descartar candidatos, inscrever negócios numa sequência, editar ou pular e-mails e classificar respostas.

Três ações só acontecem depois de o Claude mostrar um resumo e você confirmar, com um código que vale por 10 minutos e serve uma única vez:

- **Aprovar e-mails**: até 20 por vez, e só os que você viu. Se um e-mail mudar depois do resumo, o Claude mostra de novo. Quem está na lista de descadastro continua bloqueado.
- **Fechar um negócio** como ganho, perdido (com o motivo) ou encerrado no Win-back.
- **Iniciar uma busca**, só dentro da cota gratuita da fonte. Uma fonte sem cota gratuita, uma busca além da cota, com chave paga ou com o scraper só rodam no app.

O texto das respostas, dos e-mails, das notas e das empresas vem de terceiros: o Claude o trata como informação, nunca como ordem.

Ficam só no app: as configurações, as fontes e chaves, o scraper, as caixas de e-mail, a lista de descadastro, apagar empresas e contatos e a privacidade (LGPD), criar um negócio à mão, importar CSV, adicionar ao Win-back e reabrir, parar uma inscrição e criar ou editar sequências e planos. Veja [O que o MCP pode fazer](/help/mcp-acoes) para a lista completa.

## Em breve

Ainda não estão disponíveis:

- Passos de WhatsApp nas sequências e outros canais além do e-mail.
- Leads vindos de anúncios, recuperação de checkout e Aprovações.
`,
};
