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

No alto ficam os quadros **Spend**, **Purchases**, **ROAS** e **Active variants**. Hoje só **Active variants** tem número: os três primeiros aparecem com um traço (—), porque o Postiz ainda não lê os resultados das plataformas (veja **Em breve**, no fim desta página).

A tabela mostra **Campaign**, **Made by**, **Objective**, **Daily budget**, **Platforms**, **Spend**, **ROAS** e **Status**. Uma campanha escrita pelo agente tem a marca **Made by AI agent**; se uma pessoa mexeu depois, aparece **Edited by** com o nome dela.

## O caminho de uma campanha

| Status na tela | O que significa | Quem avança |
|---|---|---|
| **Drafting** | O agente está escrevendo | O agente, até terminar |
| **Draft** | Rascunho, ainda editável | Você, com **Send for approval** |
| **Awaiting approval** | Esperando um administrador | Um administrador, com **Approve** (ou **Back to draft**) |
| **Approved · not live** | Aprovada, ainda não foi para as plataformas | Um administrador, com **Start** |
| **Active** | Rodando em pelo menos uma plataforma | **Pause** ou **End** |
| **Paused** | Desligada nas plataformas | **Resume** ou **End** |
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

**Como o limite vale hoje:** ao aprovar, retomar, iniciar ou aprovar um aumento de orçamento, o Postiz soma o orçamento diário de todas as campanhas já aprovadas e confere se o valor, multiplicado pelos dias que restam no mês, cabe no que sobra. Se não couber, a ação é recusada com **This budget does not fit the spending limit. The most that fits is {valor} a day.** O quadro **Spending limit** do formulário mostra o que resta.

> [!WARNING]
> A tela de limites descreve um corte automático (**It is a hard stop**) e a leitura do gasto a cada hora. Isso ainda **não** está ativo: hoje o gasto que a tela mostra é sempre zero e nenhuma campanha é desligada sozinha ao atingir o limite. Veja **Em breve**.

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

## Detalhe e aba Platforms

A página da campanha mostra **Objective**, **Daily budget**, **Audience**, **Variants** (a matriz de textos e arquivos) e a aba **Platforms**. Para cada plataforma, a aba mostra como a campanha foi traduzida: tipo de campanha, orçamento por dia, idades, interesses, os anúncios (um por variante), os links de rastreio e a página de destino. O estado vem em palavras: **In sync**, **Starting…**, **Turning off…**, **Failed: {motivo}**, **Could not turn off: {motivo}** ou **Access expired** (com **Reconnect**).

> [!NOTE]
> O Postiz repete uma sincronização que falha por até 6 horas. Se a plataforma recusar os textos, o motivo aparece na aba **Platforms**; corrija e use **Start** de novo.

## Pelo Claude

Hoje o Claude ainda não lista, cria nem pausa campanhas de ads: isso chega em uma etapa futura do MCP (**Em breve**). Aprovar, iniciar, retomar e mudar o limite de gasto ficam sempre no app, nunca pelo MCP. Veja [O que o MCP pode fazer](/help/mcp-acoes).

## Em breve

Estas partes ainda não estão disponíveis:

- **Resultados**: gasto, compras e ROAS reais, lidos das plataformas a cada hora, com a telemetria por campanha, plataforma e variante.
- **Corte automático do limite**: desligar as campanhas ao atingir o limite e religar quando o limite sobe ou no dia 1º do mês.
- **Pagamentos e leads**: ligação com Stripe, Pagar.me e Mercado Pago, entrada de leads e o alerta de ROAS.
- **Alertas no Telegram** e avisos dentro do app.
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

## Depois de conectar

Com a conta conectada, **Start** na campanha aprovada envia os anúncios às plataformas, e **Pause**, **Resume**, **End** e as mudanças de orçamento são repassadas a elas. Veja [Ads](/help/ads).
`,
};

export const vendasPage: HelpPage = {
  slug: 'vendas',
  title: 'Vendas',
  body: `# Vendas

Encontre empresas que combinam com o seu cliente ideal, revise cada resultado e acompanhe os negócios do primeiro contato até ganho ou perdido. Nenhuma mensagem sai do Postiz por aqui.

## Onde fica

No menu lateral, clique em **Sales**. O item aparece para **Usuário**, **Administrador** e **Super Administrador**, mas só quando as Vendas estão ativas para a organização:

- Se estão desativadas, quem não é Super Administrador não vê o item no menu.
- O **Super Administrador** vê o item sempre. Ao abrir uma organização sem Vendas, ele encontra **Sales is off for this organization** e o botão **Turn on Sales**.
- Quem abre o endereço direto, sem estar ativo, lê **Sales is not available for this organization yet.**

As Vendas são **da organização atual**, como os posts: cada organização tem o próprio funil.

> [!NOTE]
> As telas de Vendas ainda não têm tradução para o português: os nomes aparecem em inglês, e este guia usa os mesmos.

A tela tem seis abas, à esquerda: **Pipeline**, **Win-back**, **Find businesses**, **Review**, **Plans** e **Settings**.

## Quem pode o quê

| Ação | Usuário | Administrador | Super Administrador |
|---|---|---|---|
| Buscar, revisar, adicionar empresas, mexer nos negócios e escrever planos | Sim | Sim | Sim |
| Conectar ou remover a chave do Google, mudar **Settings** | Não | Sim | Sim |
| Ver e acrescentar à lista de descadastro (**Opt-out list**) | Não | Sim | Sim |
| Excluir uma empresa ou um contato (pedido LGPD) | Não | Sim | Sim |

Quem não é administrador vê **Only an admin can change sources and settings.** e **Only an admin can see the opt-out list.**

## 1. Planos de vendas

Um plano guarda a meta, o cliente ideal e os números do funil. Abra a aba **Plans** (**Sales plans**).

1. Em **Start from a preset**, escolha um modelo com **Use this preset**: todo plano nasce de um modelo. Os modelos trazem valores iniciais de benchmarks públicos e estimativas. A tela avisa para trocar pelos seus números depois de 30 dias.
2. Em **Goal and reverse funnel**, preencha **Name**, **Goal per month** (ou por trimestre, em **Period**), **Average ticket** e **Cycle (days)**.
3. Em **Ideal customer (ICP)**, preencha **Categories**, **Around** (cidade), **Radius (km)** e **Disqualifiers**. Digite e aperte Enter para adicionar cada item.
4. Confira o funil reverso: da meta e do ticket médio o Postiz calcula quantos negócios e contatos por semana você precisa, com **Reply rate**, **Meeting rate**, **Proposal rate** e **Win rate**. A coluna **Actual** conta os negócios ligados ao plano neste mês ou trimestre.
5. Use as abas **Numbers**, **Map** (mapa mental, com arrastar e zoom) e **Markdown** (texto livre: ofertas, cadência, objeções). Clique em **Save plan**.

**Delete plan** apaga o plano e os negócios continuam no funil, sem plano. O ICP do plano alimenta **Find businesses** e a nota **Fit**.

## 2. Encontrar empresas

A aba **Find businesses** busca empresas no Google Maps: "Search Google Maps for businesses that match a plan. You review every result before anything happens."

**Antes de buscar (administrador):** em **Settings**, conecte a sua chave do **Google Places** (Places API New). A busca usa a chave da sua organização, e o Google cobra dessa chave. Sem chave a tela avisa **Connect a Google key in Settings first.**

1. Clique em **New search**.
2. Escolha o **Sales plan**: ele preenche **What to look for** e **Where** (você pode mudar). Escolha **Radius** e **At most** (quantas empresas).
3. A tela estima o uso da cota gratuita do Google (**About {n} businesses · uses {x} of your {y} free calls this month**). Se a busca passar da cota gratuita, um aviso mostra o que falta e pede para confirmar com **Continue on my key (Google bills you)**. Se o limite mensal da chave já foi atingido, a busca é recusada até um administrador aumentar o limite em **Settings**.
4. Clique em **Search**. A busca roda em segundo plano e você pode sair da página (**{n} of {total} checked**). Para cada empresa, o Postiz checa o site e consulta o CNPJ quando acha um.

A lista **Recent searches** guarda as buscas anteriores.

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

As colunas são **New**, **In sequence**, **Replied**, **Meeting**, **Qualified**, **Proposal**, **Negotiation**, **Won** e **Lost**. Arraste um cartão para mudar de etapa. **In sequence** e **Replied** vêm do envio de e-mails, que ainda não está disponível (veja **Em breve**).

Clique num cartão para abrir o painel do negócio: **Stage**, **Value**, **Owner**, **Sales plan**, **Next action** com **Date**, **Notes** (**Add note**) e a linha do tempo **Activity**. Se duas pessoas mexem no mesmo negócio, a segunda vê **Someone moved this deal first.**

- Um cartão fica **parado** (**Stale**) quando passa dos dias definidos para a etapa. O painel diz, por exemplo, "{n} days in {etapa}, over the {max} days set for this stage".
- **Mark as lost** pede um motivo (**Price**, **Timing, not now**, **No answer**, **Chose a competitor**, **Not our ICP** ou **Other**) e uma nota opcional. O motivo mostra em quantos dias o negócio volta ao Win-back (**win back after {n} days**) ou **never**.
- Um negócio **Won** ou **Lost** fica fechado.

### Win-back

A aba **Win-back** reúne negócios perdidos que voltam depois dos dias definidos para o motivo: "Lost deals come back here after the days set for their reason". Um negócio perdido não é alterado: o Postiz cria um negócio novo de win-back. Um negócio ganho também pode ser levado para lá à mão (**Add to win-back**), para um cliente que foi embora.

As etapas são **Eligible**, **Requalify**, **New offer**, **Reengaged**, **Reopened** e **Closed**. **Reopen** cria um negócio novo na etapa **New**, ligado ao original.

## 6. A empresa e a LGPD

Clique no nome da empresa para ver **Company data**, onde cada campo mostra de onde veio: **Address**, **Phone**, **Website**, **Rating**, **CNAE**, **Opened**, os **Contacts**, os **Deals** e a **Activity**. **Refresh** atualiza os dados e **Enrich** guarda um CNPJ para consultar. **Origin of this data (LGPD)** mostra a **Source** (**Google Maps**, **CNPJ**, **CSV**, **Ad** ou **Manual**) e a **Legal basis**.

Um administrador pode atender um pedido de exclusão: **Delete (LGPD request)** na empresa ou **Delete contact** no contato. O e-mail e o telefone vão para a lista de descadastro, para nunca serem adicionados de novo.

## 7. Settings e descadastro

A aba **Settings** (**Sources and settings**) tem, para administradores:

- **Google Places**: **Connect** com a **Google API key** (guardada criptografada e nunca mostrada de novo), **Test again** e **Remove key**.
- **Usage this month**: quanto foi usado, contado pelo Postiz. A cota gratuita do Google vale para toda a sua conta de cobrança do Google; defina uma cota também no Google Cloud (**Open Google Cloud quotas**).
- **Monthly limit per SKU**: acima dele o Postiz não chama o Google com essa chave até um administrador aumentar.
- **Scores**: **Fit at least** e **Engagement at least**. O negócio é **Ready for a call** quando passa nos dois.
- **Stale after**: dias que um cartão pode ficar em cada etapa.
- **Win back after**: dias por motivo de perda. Vazio significa **Never**.
- **Currency**.

Clique em **Save settings**.

A **Opt-out list** (link em **Settings**) reúne pessoas e empresas que pediram para não ser contatadas: "Nothing is ever sent to them." Um administrador acrescenta itens à mão em **Add manually** (**Kind**: **E-mail**, **Phone** ou **Domain**, **Value** e **Reason**), para um pedido que veio por telefone, pessoalmente ou por carta. As entradas **não podem ser removidas**: ficam como uma impressão digital, para sobreviver a uma exclusão. As automáticas aparecem como **Automatic**.

## Pelo Claude

O Claude ainda não tem ferramentas de Vendas no MCP. Veja [O que o MCP pode fazer](/help/mcp-acoes) para o que existe hoje.

## Em breve

Ainda não estão disponíveis:

- **Envio de e-mails**: caixas de e-mail da organização, sequências, a fila de saída (**Outbox**) com aprovação de cada mensagem e a leitura das respostas. É isso que alimenta a nota **Engagement** e as etapas **In sequence** e **Replied**.
- **Busca de empresas por CNAE e cidade** em bases de CNPJ e o **raspador gratuito** do Google Maps.
- **Página de exclusão definitiva** de dados pessoais (LGPD) em lote.
- Leads vindos de anúncios, recuperação de checkout e Aprovações, e canais como o WhatsApp.
`,
};
