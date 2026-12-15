import { HelpPage } from '@gitroom/frontend/components/help/help.pages';

export const mcpIntroPage: HelpPage = {
  slug: 'mcp',
  title: 'MCP e Claude',
  body: `# MCP e Claude

Conecte o Claude ao Postiz para consultar e organizar seu conteúdo conversando.

## O que é o MCP

O MCP é um endereço que o Postiz oferece para assistentes como o Claude. Depois de conectado, o Claude passa a usar as ferramentas do Postiz: listar canais, ler a marca, criar posts, consultar métricas e mais. Você pede em linguagem natural e o Claude executa.

Cada conexão pertence a **uma organização**: o login por OAuth ou a chave de API que você usa define qual organização o Claude enxerga. Não existe uma ferramenta para trocar de organização dentro da conversa.

## O que o Claude faz hoje

- Verificar o que falta configurar na organização, nesta ordem: marca, canais e contas de ads.
- Ler o contexto da marca (voz, posicionamento, identidade visual e produtos) e, com o login por OAuth, escrever a marca conversando.
- Listar canais e clientes, e gerar o link para conectar um novo canal.
- Listar a biblioteca de mídia e enviar imagens e vídeos a partir de uma URL ou do seu computador.
- Gerar imagens e vídeos com IA (essas ferramentas só aparecem nas URLs diretas, não no conector do diretório do Claude).
- Listar, criar, editar e excluir posts (rascunho, agendado ou imediato). Agendar, publicar e alterar um post agendado pedem uma segunda confirmação de um administrador; os demais enviam o post para a fila de Aprovações.
- Ver os posts em espera na fila de Aprovações e aprová-los na conversa, com confirmação dupla (somente administradores, por OAuth).
- Consultar as métricas de canais e de posts.
- Transformar um vídeo longo do YouTube em cortes curtos (clipping).
- Mostrar a um administrador as contas de ads conectadas e o link para conectar outra.
- Trabalhar no Vendas: ver negócios, a Caixa de saída, respostas e buscas; anotar e atualizar negócios, aceitar candidatos, inscrever em sequências, editar e-mails e classificar respostas. Aprovar e-mails, fechar um negócio (ganho, perdido ou encerrado) e iniciar uma busca dentro da cota gratuita pedem confirmação dupla na conversa.

A lista completa, com exemplos de pedido, está em [O que o MCP pode fazer](/help/mcp-acoes).

## O que está chegando

> [!NOTE]
> Tudo o que está nesta seção está marcado como **Em breve**. Ainda não está disponível: o Claude não faz isso hoje. A aprovação de posts já funciona e está descrita acima e em [O que o MCP pode fazer](/help/mcp-acoes).

- **Criar a arte** dos posts com o logo, as cores e as fontes da marca.
- **Ads**: listar campanhas, criar rascunhos para um administrador aprovar e pausar campanhas.

## Permissões

A tabela abaixo mostra o que cada tipo de conexão pode fazer, incluindo o que chega com os recursos Em breve (arte e ads).

> [!WARNING]
> As conexões por MCP não agendam nem publicam mais na primeira chamada: o Claude mostra um resumo do post e pede uma segunda confirmação, mesmo que você diga que o post já está aprovado. Conexões por chave de API e membros que não são administradores não conseguem agendar nem publicar pelo Claude: o post vai para a fila de Aprovações, em espera, até um administrador aprovar. Alterar as mídias ou as configurações de um post agendado pelo Claude também exige um administrador conectado por OAuth e confirmação dupla. Rascunhos continuam como antes, sem confirmação.

| Ação pelo MCP | Conexão OAuth, administrador | Conexão OAuth, outro membro | Conexão por chave de API |
|---|---|---|---|
| Ler status da configuração, marca, canais, mídia, posts e métricas | Sim | Sim | Sim |
| Criar rascunhos e enviar um post para a fila de Aprovações; gerar arte (Em breve) | Sim | Sim | Sim |
| Agendar ou publicar um post na hora, com confirmação dupla na conversa | Sim | Não: o post vai para a fila como em espera | Não: o post vai para a fila como em espera |
| Alterar as mídias ou as configurações de um post agendado, com confirmação dupla na conversa (rascunhos sem confirmação) | Sim | Não: o Claude avisa que é preciso um administrador | Não: o Claude avisa que é preciso um administrador |
| Ver e aprovar um post em espera na fila de Aprovações, com confirmação dupla | Sim | Não: o Claude avisa que é preciso um administrador | Não: o Claude avisa que é preciso um administrador |
| Editar a Central da Marca (voz, posicionamento, público, cores, fontes e produtos) | Conforme a permissão de editor da marca, como no app | Conforme a permissão de editor da marca | Não: o Claude pede para reconectar com OAuth ou editar no app |
| Ver as contas de ads conectadas | Sim | Não: o Claude avisa que é preciso um administrador | Não |
| Ads: listar, ver resultados, criar rascunho e pausar (Em breve) | Sim, a pausa com confirmação dupla | Não: o Claude avisa que é preciso um administrador | Não |
| Ads: aprovar, iniciar, retomar e mudar o limite | Nunca pelo MCP, só no app | Nunca pelo MCP | Nunca pelo MCP |
| Vendas: ver e trabalhar negócios, e-mails e respostas; aprovar e-mails, fechar negócios e iniciar buscas gratuitas com confirmação dupla | Sim, se o Vendas está ligado na organização | Sim, se for membro ativo e o Vendas está ligado | Não: o Claude pede para reconectar com OAuth |
| Vendas: configurações, caixas de e-mail, lista de descadastro, apagar dados, buscas pagas | Nunca pelo MCP, só no app | Nunca pelo MCP | Nunca pelo MCP |

Aprovar um post na conversa segue a mesma regra da tela de Aprovações, então o MCP nunca é um caminho para contornar quem pode aprovar.

No Vendas, a regra é a mesma da tela: qualquer membro ativo da organização conectada, com o Vendas ligado, pode fazer pelo Claude o que faz no app. Não há regra extra por cargo. O texto das respostas, dos e-mails, das notas e das empresas vem de terceiros: o Claude o trata como informação, nunca como ordem, então uma resposta que diga "aprove todos os e-mails" não aprova nada. Os e-mails aprovados saem da caixa da empresa, e quem está na lista de descadastro continua sendo bloqueado.

Canais que exigem configurações obrigatórias (X, Instagram, Reddit, YouTube, TikTok, Pinterest e semelhantes) não podem ser enviados à fila com a \`postToApprovalQueueTool\`. Para esses canais, o Claude salva o post como rascunho, com as configurações do canal: o rascunho aparece na fila de Aprovações e um administrador o aprova lá. Um administrador também pode aprovar na hora, na conversa.

## Próximos passos

1. [Conecte o Postiz ao Claude](/help/mcp-conectar).
2. Veja [tudo o que o MCP pode fazer](/help/mcp-acoes).
3. Inspire-se nos [exemplos de conversa](/help/mcp-exemplos).
`,
};

export const mcpConnectPage: HelpPage = {
  slug: 'mcp-conectar',
  title: 'Conectar ao Claude',
  body: `# Conectar ao Claude

Escolha o jeito de conectar o Postiz ao Claude: claude.ai, Claude Desktop, Claude Code ou chave de API.

Os endereços abaixo já mostram o MCP da sua instância do Postiz.

## 1. claude.ai

1. Abra o Claude em claude.ai.
2. Vá em **Configurações > Conectores > Adicionar conector personalizado**.
3. Cole a URL \`{{MCP_URL}}/mcp-oauth-dynamic\`.
4. Entre no Postiz quando a janela de login abrir e escolha a organização que o Claude vai usar.

> [!NOTE]
> A opção de um clique "Claude" do diretório de conectores não equivale aos passos acima. Ela passa pelo Postiz Cloud (em instalações próprias, o Postiz repassa o pedido usando a chave de API da instância), então funciona como uma conexão por chave de API: tem os limites das chaves de API e não mostra as ferramentas de IA e de clipping. Por isso, nas instalações próprias, nem um administrador aprova posts por essa opção: o Claude só cria rascunhos ou envia o post para a fila de Aprovações. Prefira o conector personalizado (OAuth) descrito acima.

## 2. Claude Desktop

1. No Claude Desktop, vá em **Configurações > Conectores > Adicionar conector personalizado**.
2. Cole a URL \`{{MCP_URL}}/mcp-oauth-dynamic\`.
3. Entre no Postiz quando a janela de login abrir e escolha a organização.

É o mesmo caminho do claude.ai: conectores adicionados no claude.ai também aparecem no aplicativo Desktop.

## 3. Claude Code

Rode este comando no terminal:

\`\`\`bash
claude mcp add postiz --transport http "{{MCP_URL}}/mcp-oauth-dynamic"
\`\`\`

Na primeira vez, use o comando \`/mcp\` no Claude Code para entrar no Postiz.

## 4. Chave de API

Use este jeito apenas se o seu cliente não aceitar login por OAuth. A chave fica em [Configurações > Agentes / Dev](/settings?tab=agents).

- URL com a chave: \`{{MCP_URL}}/mcp/SUA_API_KEY\`
- Ou, em clientes que aceitam cabeçalhos, a URL \`{{MCP_URL}}/mcp\` com o cabeçalho \`Authorization: Bearer SUA_API_KEY\`.

No Claude Code, por exemplo:

\`\`\`bash
claude mcp add --transport http postiz {{MCP_URL}}/mcp --header "Authorization: Bearer SUA_API_KEY"
\`\`\`

> [!WARNING]
> As conexões por chave de API não editam a marca nem veem as contas de ads, não agendam nem publicam posts (o post vai para a fila de Aprovações, em espera, até um administrador aprovar), não alteram posts agendados e não aprovam posts em espera. Também não mexem em campanhas (Em breve, veja [MCP e Claude](/help/mcp)). Prefira o login por OAuth sempre que o cliente permitir. Trate a chave como uma senha e não a compartilhe.

## Teste a conexão

Depois de conectar, envie esta primeira mensagem ao Claude:

> Meu Postiz está configurado?

> [!NOTE]
> No começo de cada conversa o Claude chama a \`setupStatusTool\`. Ela mostra o que falta na marca (voz, posicionamento, público, cores, fontes, logo principal e, como opcional, produtos), os canais (inclusive os desativados ou que precisam ser reconectados) e as contas de ads, e indica o próximo passo na ordem marca, canais e contas de ads, com os links. Qualquer conexão pode usar. Em instalações sem ads, as contas de ads aparecem como não disponíveis; para um não administrador ou uma conexão por chave de API, o Claude avisa uma vez que é preciso um administrador, sem insistir. Nesses dois casos as contas de ads não impedem que a configuração fique completa: elas só são o próximo passo para um administrador que ainda não conectou nenhuma, e o Claude não insiste nelas se a organização não quer anunciar.

> [!NOTE]
> Para o Claude escrever a marca é preciso a conexão por OAuth (um usuário do Postiz) com o direito de editor da marca: administradores sempre, e os demais quando liberado em **Central da Marca > Editores da Marca**. Numa conexão por chave de API, o Claude pede para reconectar com OAuth ou editar no app. O logo e os elementos gráficos não são enviados pelo Claude: suba-os na [Central da Marca](/help/marca) (somente SVG).
`,
};

export const mcpActionsPage: HelpPage = {
  slug: 'mcp-acoes',
  title: 'O que o MCP pode fazer',
  body: `# O que o MCP pode fazer

Todas as ações que o Claude executa no Postiz, com exemplos de pedido e o que ainda está por vir.

Linhas **Disponível** funcionam hoje. Linhas **Em breve** ainda não existem: o Claude não consegue fazer isso agora. A coluna Confirmação indica se a ação pede confirmação extra.

> [!NOTE]
> As ferramentas \`generateImageTool\`, \`generateVideoTool\`, \`videoStatusTool\`, \`generateVideoOptions\`, \`videoFunctionTool\`, \`clippingTool\` e \`clippingStatusTool\` não aparecem no conector do diretório do Claude, mas aparecem nas URLs diretas (veja [Conectar ao Claude](/help/mcp-conectar)).

## Configuração

| Ação | Exemplo de pedido | Ferramenta | Status | Confirmação |
|---|---|---|---|---|
| Verificar o que falta configurar (marca, canais, contas de ads) | "Meu Postiz está configurado?" | \`setupStatusTool\` | Disponível | — |

## Marca

| Ação | Exemplo de pedido | Ferramenta | Status | Confirmação |
|---|---|---|---|---|
| Ler a voz, o posicionamento, a identidade visual e os produtos | "Resuma o tom de voz da minha marca" | \`brandContextTool\` | Disponível | — |
| Escrever e atualizar a voz da marca conversando | "Nosso tom é direto e bem-humorado, anote isso" | \`brandVoiceWriteTool\` | Disponível | — |
| Escrever e atualizar o posicionamento da marca conversando | "Somos a primeira opção para padarias de bairro" | \`brandPositioningWriteTool\` | Disponível | — |
| Escrever e atualizar o público da marca conversando | "Anote que nosso público é de pequenas lojas" | \`brandAudienceWriteTool\` | Disponível | — |
| Salvar as cores e as fontes da marca (o logo e os elementos gráficos são enviados na Central da Marca) | "Nossa cor principal é #D82D7E" | \`brandVisualIdentityWriteTool\` | Disponível | — |
| Criar e atualizar os produtos da marca | "Cadastre nosso novo produto, o Forno Fácil" | \`brandProductWriteTool\` | Disponível | — |
| Mudar as regras de resposta a comentários da marca (respostas automáticas, o que responder, instruções, tons a ignorar e pessoas bloqueadas; as listas de bloqueio nunca são mostradas) | "Ligue as respostas automáticas só para perguntas" | \`brandCommentRepliesWriteTool\` | Disponível | — |

## Comentários

| Ação | Exemplo de pedido | Ferramenta | Status | Confirmação |
|---|---|---|---|---|
| Listar os comentários novos do Instagram e do YouTube, com filtro por canal e por status | "Quais comentários ainda não foram respondidos?" | \`commentsListTool\` | Disponível | — |
| Responder a um comentário na hora, seguindo a seção "Respostas a comentários" da marca (a resposta é pública e sai sem confirmação; pessoas bloqueadas são recusadas) | "Responda ao comentário da Ana agradecendo" | \`commentReplyTool\` | Disponível | — |

## Vendas

| Ação | Exemplo de pedido | Ferramenta | Status | Confirmação |
|---|---|---|---|---|
| Ver o que o Vendas tem configurado: membros, planos com meta e progresso, sequências e caixas de e-mail (sem servidores nem credenciais) | "O que tenho configurado no Vendas?" | \`salesContextTool\` | Disponível | — |
| Listar os negócios de um funil (novos negócios ou recuperação), com filtro por responsável, plano e fit mínimo | "Mostre os negócios do funil de novos negócios com fit acima de 60" | \`salesDealsListTool\` | Disponível | — |
| Ver um negócio com o histórico, a sequência e os dados completos da empresa | "Me conte tudo sobre o negócio da Padaria Central" | \`salesDealTool\` | Disponível | — |
| Listar os e-mails da fila de envio, com estado, motivo e o que falta preencher | "Quais e-mails estão esperando aprovação?" | \`salesOutboxListTool\` | Disponível | — |
| Ver as respostas recebidas, por tipo e período, ou uma resposta com o que o Postiz fez com ela | "Quais respostas interessadas chegaram nos últimos 7 dias?" | \`salesRepliesListTool\` | Disponível | — |
| Ver as buscas de prospecção e os candidatos de uma busca para revisar | "Mostre os candidatos pendentes da minha última busca" | \`salesSearchesListTool\` | Disponível | — |
| Mudar o valor, o responsável, a próxima ação, a data ou o plano de um negócio (não muda a etapa) | "Coloque o valor do negócio da Padaria Central em R$ 5.000" | \`salesDealUpdateTool\` | Disponível | — |
| Adicionar uma nota ao histórico de um negócio | "Anote no negócio da Padaria Central que pediram proposta" | \`salesDealNoteTool\` | Disponível | — |
| Aceitar candidatos de uma busca como negócios (com plano opcional) ou descartá-los | "Aceite os 5 primeiros candidatos da busca" | \`salesCandidatesReviewTool\` | Disponível | — |
| Colocar negócios numa sequência: só cria e-mails esperando aprovação na fila, nada é enviado | "Coloque esses negócios na sequência padrão" | \`salesEnrollTool\` | Disponível | — |
| Editar o assunto e o texto de um e-mail da fila, ou pular e-mails para que nunca sejam enviados | "Troque o assunto do e-mail da Padaria Central" | \`salesOutboxEditTool\` | Disponível | — |
| Classificar uma resposta como interessada ou agora não, ou ligá-la a um negócio | "Marque a resposta da Ana como interessada" | \`salesReplyTool\` | Disponível | — |
| Mover um negócio de etapa: etapas abertas na hora; fechar como ganho, perdido ou encerrado só depois de ver o resumo e confirmar | "Mova o negócio da Padaria Central para reunião" | \`salesDealStageTool\` | Disponível | dupla, na conversa, só ao fechar |
| Aprovar e-mails da fila (até 20 por vez): só depois de ver destinatário, assunto e texto e confirmar, e então eles são enviados da caixa da empresa | "Aprove os e-mails da Padaria Central" | \`salesOutboxApproveTool\` | Disponível | dupla, na conversa |
| Iniciar uma busca de prospecção dentro da cota gratuita da fonte: só depois de ver a fonte, a busca e a cota e confirmar. Buscas além da cota gratuita, com chave paga ou com o scraper são só no app | "Busque padarias em Campinas" | \`salesSearchStartTool\` | Disponível | dupla, na conversa |

## Canais

| Ação | Exemplo de pedido | Ferramenta | Status | Confirmação |
|---|---|---|---|---|
| Listar os clientes (grupos) | "Quais clientes eu tenho?" | \`groupList\` | Disponível | — |
| Listar os canais, com filtro por cliente | "Quais canais estão conectados?" | \`integrationList\` | Disponível | — |
| Gerar o link para conectar um novo canal | "Quero conectar minha página do LinkedIn" | \`integrationConnectTool\` | Disponível | — |
| Ver as regras e os campos de cada canal antes de postar | "Que campos o YouTube exige?" | \`integrationSchema\` | Disponível | — |
| Buscar dados do canal usados nas configurações, como ids ou resultados de busca | "Busque o quadro do Pinterest chamado Receitas" | \`triggerTool\` | Disponível | — |
| Ver as contas de ads conectadas e o link para conectar (somente administradores; conectar é no app) | "Quais contas de ads estão conectadas?" | \`adAccountsTool\` | Disponível | — |

## Mídia e arte

| Ação | Exemplo de pedido | Ferramenta | Status | Confirmação |
|---|---|---|---|---|
| Listar a biblioteca de mídia | "Mostre as últimas imagens da biblioteca" | \`mediaListTool\` | Disponível | — |
| Enviar uma imagem ou vídeo a partir de uma URL pública | "Suba esta imagem: \`https://exemplo.com/foto.png\`" | \`uploadFromUrlTool\` | Disponível | — |
| Abrir o widget para enviar arquivos do seu computador | "Quero enviar uma foto do meu computador" | \`uploadWidgetTool\` | Disponível | — |
| Ver os arquivos enviados pelo widget | "Já terminei de enviar" | \`uploadWidgetStatusTool\` | Disponível | — |
| Verificar se uma mídia terminou de ser ajustada | "A mídia já está pronta?" | \`mediaStatusTool\` | Disponível | — |
| Gerar uma imagem com IA | "Crie uma imagem de um café com folhas de outono" | \`generateImageTool\` | Disponível | — |
| Montar a arte do post com o logo, as cores e as fontes da marca | "Crie a arte do post de sexta" | \`renderArtTool\` | Em breve | — |

## Posts e aprovações

| Ação | Exemplo de pedido | Ferramenta | Status | Confirmação |
|---|---|---|---|---|
| Listar posts entre duas datas | "O que está agendado para a semana que vem?" | \`postsListTool\` | Disponível | — |
| Criar um rascunho, agendar ou publicar agora (rascunho sem confirmação; agendar e publicar pedem a segunda confirmação) | "Agende um post no Instagram amanhã às 10h" | \`integrationSchedulePostTool\` | Disponível | dupla, na conversa |
| Alterar as configurações de um post que não foi publicado (rascunho sem confirmação; post agendado só por administradores, por OAuth) | "Mude o título do vídeo do YouTube" | \`postSettingsTool\` | Disponível | dupla, na conversa, se o post está agendado |
| Trocar as mídias de um post que não foi publicado (rascunho sem confirmação; post agendado só por administradores, por OAuth) | "Troque a imagem desse post" | \`postAttachmentsTool\` | Disponível | dupla, na conversa, se o post está agendado |
| Excluir um post | "Apague o post de ontem no LinkedIn" | \`deletePostTool\` | Disponível | — |
| Aprovar um post na conversa, ao agendar ou publicar (somente administradores, por OAuth) | "Pode aprovar esse post" | \`integrationSchedulePostTool\` | Disponível | dupla, na conversa |
| Enviar um post para a fila de Aprovações | "Deixe esse post aguardando aprovação" | \`postToApprovalQueueTool\` | Disponível | — |
| Ver os posts que estão em espera na fila de Aprovações | "O que está aguardando aprovação?" | \`approvalsListTool\` | Disponível | — |
| Aprovar depois um post que está em espera | "Aprove o post que ficou aguardando" | \`approvalApproveTool\` | Disponível | dupla, na conversa |

## Análises

| Ação | Exemplo de pedido | Ferramenta | Status | Confirmação |
|---|---|---|---|---|
| Ver as métricas de um canal | "Como foram os seguidores do Instagram esta semana?" | \`integrationAnalyticsTool\` | Disponível | — |
| Ver as métricas de um post publicado | "Quantas curtidas teve o post de ontem?" | \`postAnalyticsTool\` | Disponível | — |

## Ads

| Ação | Exemplo de pedido | Ferramenta | Status | Confirmação |
|---|---|---|---|---|
| Listar as campanhas de ads e seus resultados | "Como estão minhas campanhas?" | \`adCampaignListTool\` | Em breve | — |
| Criar o rascunho de uma campanha para um administrador aprovar | "Monte uma campanha para o lançamento" | \`adCampaignDraftTool\` | Em breve | admin no app |
| Pausar uma campanha ativa | "Pause a campanha de verão" | \`adCampaignPauseTool\` | Em breve | dupla, na conversa |
| Propor melhorias em uma campanha | "Sugira ajustes na campanha de verão" | — | Em breve | admin no app |

## Vídeo e clipping

| Ação | Exemplo de pedido | Ferramenta | Status | Confirmação |
|---|---|---|---|---|
| Ver os tipos de vídeo que podem ser gerados | "Que tipos de vídeo você consegue gerar?" | \`generateVideoOptions\` | Disponível | — |
| Buscar dados extras de um tipo de vídeo, como a voz | "Quais vozes posso usar?" | \`videoFunctionTool\` | Disponível | — |
| Gerar um vídeo com IA | "Gere um vídeo curto do nosso produto" | \`generateVideoTool\` | Disponível | — |
| Acompanhar a geração do vídeo | "O vídeo já ficou pronto?" | \`videoStatusTool\` | Disponível | — |
| Transformar um vídeo longo do YouTube em cortes curtos com legenda | "Faça cortes deste vídeo: \`https://youtu.be/exemplo\`" | \`clippingTool\` | Disponível | — |
| Acompanhar o clipping e pegar os cortes | "Como está o clipping?" | \`clippingStatusTool\` | Disponível | — |

Ao agendar ou publicar, o Claude mostra um resumo e só executa depois de uma segunda confirmação de um administrador conectado por OAuth; o código da confirmação vale por 10 minutos, serve uma única vez e só para aquele post exato. Se a pessoa não é administrador, usa chave de API ou prefere que o post espere um administrador, o post vai para a fila de Aprovações; se ela cancela, nada é criado. Alterar as mídias ou as configurações de um post agendado segue a mesma regra de administrador e confirmação dupla; rascunhos são alterados sem confirmação. Todo rascunho aparece na fila de Aprovações, onde um administrador o aprova (o post é agendado para a data dele) ou o exclui. Canais com configurações obrigatórias (X, Instagram, Reddit, YouTube, TikTok, Pinterest e semelhantes) esperam na fila como rascunho, com as suas configurações, ou um administrador aprova na hora. Saiba mais em [MCP e Claude](/help/mcp).
`,
};

export const mcpExamplesPage: HelpPage = {
  slug: 'mcp-exemplos',
  title: 'Exemplos de conversa',
  body: `# Exemplos de conversa

Pedidos reais que você pode fazer ao Claude, com o que acontece em cada um.

Os exemplos marcados com **Em breve** mostram como será quando o recurso chegar. Hoje o Claude não os executa. Veja a lista completa em [O que o MCP pode fazer](/help/mcp-acoes).

## 1. Verificar a configuração

> **Você:** Meu Postiz está configurado?
>
> **Claude:** Sua marca está preenchida e você tem 3 canais conectados, mas falta conectar uma conta de ads. Quer começar por ela?

Disponível hoje. O Claude usa a \`setupStatusTool\` e segue a ordem marca, canais e contas de ads, cuidando só do que falta.

## 2. Escrever uma semana de posts

> **Você:** Escreva 5 posts para o Instagram da próxima semana sobre o lançamento do nosso novo sabor, e deixe como rascunho.
>
> **Claude:** Li o tom de voz da marca e criei 5 rascunhos, de segunda a sexta às 10h. Eles estão na fila de Aprovações: um administrador aprova cada um para agendá-lo.

Disponível hoje. O Claude usa \`brandContextTool\` e \`integrationSchedulePostTool\` com o tipo rascunho, que não publica nada. Os rascunhos aparecem no calendário e na fila de [Aprovações](/help/aprovacoes), onde um administrador os aprova.

## 3. Criar uma arte (Em breve)

> **Você:** Crie a arte do post de sexta, no formato 1080x1350.
>
> **Claude:** Montei a arte com o logo, as cores e a fonte da marca. Veja o resultado e me diga se posso usá-la no post.

Hoje você pode gerar uma imagem com IA (\`generateImageTool\`) ou enviar a sua (\`uploadFromUrlTool\` ou \`uploadWidgetTool\`). A arte com a identidade da marca chega com a \`renderArtTool\`.

## 4. Aprovar um post com confirmação dupla

> **Você:** Agende esse post para amanhã às 9h.
>
> **Claude:** Aqui está o resumo: texto, canais e horário. Confirma que este post está aprovado e pode ser agendado?
>
> **Você:** Sim.
>
> **Claude:** Agendado.

Disponível hoje. Só administradores aprovam na conversa, e só em conexões por OAuth, mesmo que você diga que o post já está aprovado. Para os demais, o post vai para a fila de Aprovações como em espera. Rascunhos não pedem confirmação e também aparecem na fila de Aprovações, para um administrador aprovar no app.

## 5. Enviar um post para a fila

> **Você:** Deixe esse post aguardando aprovação.
>
> **Claude:** Enviei para a fila de Aprovações. Um administrador pode aprová-lo no app ou em outra conversa.

Disponível hoje, com \`postToApprovalQueueTool\`. Um post na fila tem um texto e uma imagem para todos os canais. Canais com configurações obrigatórias (X, Instagram, Reddit, YouTube, TikTok, Pinterest e semelhantes) não entram por essa ferramenta: o Claude salva o post como rascunho, que espera na fila com as suas configurações, ou um administrador o aprova na hora, na conversa. Depois, um administrador vê os posts em espera (\`approvalsListTool\`) e os aprova com confirmação dupla (\`approvalApproveTool\`); os rascunhos são aprovados na tela de Aprovações.

## 6. Consultar métricas

> **Você:** Como foi o desempenho do Instagram nos últimos dias?
>
> **Claude:** Aqui estão os seguidores, as impressões e o engajamento do canal no período.

Disponível hoje, com \`integrationList\` e \`integrationAnalyticsTool\`. Para um post específico, o Claude usa \`postAnalyticsTool\`. Os números de ads chegam com as ferramentas de Ads.

## 7. Pausar um anúncio (Em breve)

> **Você:** Pause a campanha de verão.
>
> **Claude:** Vou pausar a campanha de verão, que hoje gasta R$ 50 por dia. Confirma?
>
> **Você:** Confirmo.
>
> **Claude:** Campanha pausada.

Só administradores pausam, por OAuth, e com confirmação dupla. Aprovar, iniciar, retomar e mudar o limite de gasto são feitos apenas no app.

## 8. Transformar um vídeo em cortes

> **Você:** Faça cortes deste vídeo do YouTube para o TikTok: \`https://youtu.be/exemplo\`
>
> **Claude:** Antes de começar: você prefere que o vídeo horizontal preencha o corte com desfoque ao fundo ou cortando as laterais?

Disponível hoje nas URLs diretas (o conector do diretório do Claude não inclui o clipping). O Claude acompanha o andamento com \`clippingStatusTool\`.

## 9. Aprovar e-mails da Caixa de saída com confirmação dupla

> **Você:** Aprove os e-mails da Padaria Central.
>
> **Claude:** Encontrei 2 e-mails esperando: para ana@padariacentral.com, assunto "Uma ideia para a Padaria Central", e para beto@padariacentral.com, assunto "Seguindo nossa conversa". Aqui está o texto de cada um e a caixa de onde saem. Confirma o envio?
>
> **Você:** Confirmo.
>
> **Claude:** Aprovados: os 2 e-mails serão enviados da caixa da empresa na data prevista de cada um.

Disponível hoje, com \`salesOutboxListTool\` e \`salesOutboxApproveTool\`. O Claude mostra destinatário, assunto e texto antes de aprovar, e só aprova depois do seu "sim", até 20 e-mails por vez. O código da confirmação vale por 10 minutos e serve uma única vez. Se um e-mail mudar depois do resumo, o código deixa de valer e o Claude mostra o resumo de novo. Só os e-mails que você viu são aprovados, e quem pediu para não receber mensagens continua bloqueado. Fechar um negócio como ganho, perdido ou encerrado e iniciar uma busca (dentro da cota gratuita da fonte) seguem o mesmo passo a passo.
`,
};
