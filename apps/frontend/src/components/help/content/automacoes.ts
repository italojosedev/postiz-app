import { HelpPage } from '@gitroom/frontend/components/help/help.pages';

export const automacoesPage: HelpPage = {
  slug: 'automacoes',
  title: 'Automações',
  body: `# Automações

Faça o Postiz trabalhar sozinho: criar rascunhos a partir de um feed RSS, avisar outros sistemas quando um post sai, reaproveitar modelos de post e dar mais alcance ao que já foi publicado.

## Onde fica

Tudo fica em **Configurações**, no menu lateral. A janela tem uma lista de abas à esquerda e algumas só aparecem conforme o seu plano e a sua função:

| Aba | O que faz | Quando aparece |
|---|---|---|
| **Webhooks** | Avisa um endereço seu quando um post é publicado | Planos que incluem webhooks |
| **Postagem Automática** | Cria rascunhos a partir de um feed RSS | Planos que incluem a postagem automática |
| **Conjuntos** | Modelos de post prontos para reaproveitar | Planos pagos |
| **Assinaturas** | Textos fixos para acrescentar aos posts | Planos pagos |
| **Integrações** | Conecta serviços de terceiros com uma chave de API | Sempre |
| **Divulgações** | Repostar e comentar automaticamente posts que já deram certo | Sempre |

> [!NOTE]
> Em uma instalação sem cobrança, todas as abas ficam liberadas. Com cobrança ativa, o plano gratuito não mostra Webhooks, Postagem Automática, Conjuntos nem Assinaturas, e o limite de webhooks depende do plano.

## Webhooks

Um webhook faz o Postiz enviar uma requisição HTTP (POST, com os dados do post em JSON) para o endereço que você informar, cada vez que um post é publicado em um canal. Serve para ligar o Postiz a outras ferramentas.

O título da aba mostra quantos você já criou e o limite do plano, por exemplo **Webhooks (1/2)**.

1. Abra **Configurações** e clique em **Webhooks**.
2. Clique em **Adicionar um webhook**.
3. Preencha **Nome** e **URL**.
4. Em **Integrações**, escolha **Todas as integrações** ou **Integrações específicas**. No segundo caso, marque os canais que devem disparar o webhook.
5. Clique em **Enviar teste** para mandar dois posts de exemplo para a URL e confirmar que ela recebe.
6. Clique em **Salvar**.

Na lista, **Editar** abre o mesmo formulário (**Atualizar webhook**) e **Excluir** remove depois de uma confirmação.

> [!NOTE]
> O envio acontece depois que o post já foi publicado e é feito uma vez só: se o seu servidor estiver fora do ar, o Postiz não tenta de novo e a publicação não é afetada. Endereços que apontam para a rede interna do servidor do Postiz são bloqueados.

## Postagem Automática

A **Postagem Automática** lê um feed RSS e, a cada novo item, cria um **rascunho** no calendário. Ela nunca publica sozinha: você revisa e agenda pelo calendário.

1. Abra **Configurações** e clique em **Postagem Automática**.
2. Clique em **Adicionar um autopost**.
3. Preencha **Título** e **URL** (o endereço do feed RSS).
4. Em **Devemos sincronizar a última postagem atual?**, escolha **Sim** para criar já um rascunho com o item mais recente do feed, ou **Não** para só reagir a itens novos a partir de agora.
5. Em **Gerar conteúdo automaticamente**, escolha **Sim** para que a IA escreva um texto curto a partir do item, ou **Não** para escrever você mesmo o **Conteúdo da postagem**, que será usado em todos os rascunhos.
6. Em **Gerar imagem?**, escolha **Sim** para acrescentar uma imagem criada por IA.
7. Em **Integrações**, escolha **Todas as integrações** ou **Integrações específicas** e marque os canais.
8. Clique em **Enviar teste**. Se o feed funcionar, aparece **RSS válido!**; senão, **Não foi possível usar este feed RSS**.
9. Só depois de um teste bem-sucedido aparece o botão **Salvar**.

A lista mostra **Título**, **URL**, **Editar**, **Excluir** e **Ativo**. O interruptor **Ativo** liga e desliga a automação sem apagá-la.

Como funciona por trás:

- O Postiz confere o feed a cada hora.
- Quando há um item novo, ele cria um rascunho para cada canal escolhido, no próximo horário livre do calendário, com o texto e o link do item.
- Se o feed trouxer vários itens novos entre duas conferências, só o mais recente vira rascunho.

> [!TIP]
> Como os rascunhos não saem sem a sua revisão, é seguro começar com **Todas as integrações**. Depois ajuste para canais específicos se algum não combinar com o assunto do feed.

## Conjuntos

Um conjunto é um modelo de post salvo: o texto, os canais e as configurações que você quer reaproveitar.

1. Abra **Configurações** e clique em **Conjuntos**.
2. Clique em **Add a set**. Abre o editor de posts em tela cheia.
3. Monte o post como de costume e salve. O app pede o nome em **Save as Set** (campo **Set Name**).
4. Na lista, **Editar** reabre o conjunto e **Excluir** o remove.

Depois de criar pelo menos um conjunto, toda vez que você começa um post novo (pelo calendário ou pelo botão de novo post) aparece **Selecionar um conjunto**: escolha um dos conjuntos ou **Continuar sem conjunto**.

> [!NOTE]
> Parte desta aba ainda não tem tradução: **Sets**, **Add a set**, **Save as Set**, **Set Name** e as mensagens de confirmação aparecem em inglês.

## Assinaturas

Uma assinatura é um texto fixo, como um fecho, um link ou hashtags da marca, que você acrescenta ao final de um post.

1. Abra **Configurações** e clique em **Assinaturas**.
2. Clique em **Adicionar uma assinatura**.
3. Escreva o texto e, em **Adicionar assinatura automaticamente?**, escolha **Sim** ou **Não**.
4. Clique em **Salvar**.

A lista mostra o início do texto, **Adicionar automaticamente?**, **Editar** e **Excluir**. Só uma assinatura pode ser automática: ao marcar **Sim** em uma, as outras voltam para **Não**.

- **Automática**: entra sozinha no texto quando você cria um post novo (sem escolher um conjunto).
- **Manual**: no editor de posts, clique no ícone de assinatura (a dica diz **Add Signature**, em inglês) e use o botão **Usar assinatura** da assinatura desejada. Ela é inserida no fim do texto.

## Integrações

A aba **Integrações** conecta serviços de terceiros ao Postiz. Não confunda com os **canais** de redes sociais: aqui ficam ferramentas auxiliares.

A parte de baixo da aba lista o que está disponível, com uma descrição em inglês:

| Serviço | Para que serve |
|---|---|
| **HeyGen** | Criar vídeos com avatares de IA |
| **Reel.Farm** | Importar vídeos UGC e greenscreen da sua conta Reel.Farm para a biblioteca de mídia |
| **HubSpot** | Agendar e gerenciar posts a partir dos agentes do HubSpot. Aparece só quando a instalação está configurada para isso |

1. Abra **Configurações** e clique em **Integrações**.
2. Clique no cartão do serviço (**Add**).
3. Para HeyGen e Reel.Farm, informe a **API Key** do serviço e clique em **Adicionar integração**. Se a chave não for aceita, o motivo aparece no campo.
4. Para o HubSpot, o cartão abre uma nova aba para você instalar o app direto no HubSpot, sem chave de API.

As integrações conectadas aparecem no alto da aba. Para remover uma, abra o menu de três pontos ao lado dela e clique em **Excluir integração**.

> [!NOTE]
> Quando não há nenhuma conectada, o app mostra **No Integrations Yet**, em inglês, e o título do botão do cartão (**Add**) também não é traduzido.

## Divulgações

Divulgações (os plugs) são ações automáticas sobre posts que você já publicou: quando um post atinge um número de curtidas, o Postiz o reposta ou publica um complemento para chamar mais atenção.

Elas só existem para canais **X**, **Página do LinkedIn**, **Threads** e **Bluesky**. Se nenhum desses estiver conectado, a aba mostra **Não há plugs compatíveis com seus canais** e o botão **Vá ao calendário para adicionar canais**.

| Divulgação | O que faz | Canais |
|---|---|---|
| **Auto Repost Posts** | Quando um post atinge a quantidade de curtidas escolhida, reposta | X, Página do LinkedIn, Bluesky |
| **Auto plug post** | Quando um post atinge a quantidade de curtidas escolhida, publica um novo post em resposta a ele, para que os seguidores recebam uma notificação | X, Página do LinkedIn, Threads, Bluesky |

1. Abra **Configurações** e clique em **Divulgações**.
2. No alto, escolha o canal. Um canal com um ponto vermelho precisa ser reconectado pelo calendário antes.
3. No cartão da divulgação, clique em **Set Plug**.
4. Preencha os campos: **Amount of likes** (a quantidade de curtidas) e, no **Auto plug post**, o **Post to plug** (o texto a publicar).
5. Clique em **Ativar**.

Depois disso, o cartão passa a ter um interruptor para ligar e desligar e o botão **Edit Plug** para mudar os valores.

Como funciona: depois que um post do canal é publicado, o Postiz confere as curtidas 6, 12 e 18 horas depois e age na primeira vez que o limite foi atingido. Se não foi, nada acontece.

> [!NOTE]
> Os nomes e as descrições das divulgações, o título **Auto Plug: ...** da janela e os botões **Set Plug** e **Edit Plug** aparecem em inglês, porque vêm do código de cada canal e ainda não têm tradução.

## Pelo Claude

Hoje o Claude não cria nem altera webhooks, postagens automáticas, conjuntos, assinaturas, integrações ou divulgações: isso é feito pelo app, como descrito acima. Para o que o Claude consegue fazer, veja [O que o MCP pode fazer](/help/mcp-acoes). Para ajustes de conta, equipe e API, veja [Configurações](/help/configuracoes).
`,
};

export const configuracoesPage: HelpPage = {
  slug: 'configuracoes',
  title: 'Configurações',
  body: `# Configurações

Ajuste a sua conta, convide a equipe, gere a chave de API para conectar o Claude e outras ferramentas, acompanhe os avisos e, quando a cobrança está ativa, gerencie o plano.

## Onde fica

No menu lateral, clique em **Configurações**. Todos os membros abrem a tela, mas as abas dependem do plano e da função:

| Aba | Para quê | Quem vê |
|---|---|---|
| **Configurações Globais** | Conta, fuso horário, e-mails, links e agente | Todos |
| **Agentes / Dev** | Chave de API, CLI e conexão do MCP | Planos com API pública |
| **Equipes** | Convidar e remover membros | Administradores, em planos com equipe |
| **Webhooks**, **Postagem Automática**, **Conjuntos**, **Assinaturas**, **Integrações**, **Divulgações** | Veja [Automações](/help/automacoes) | Conforme o plano |
| **Apps** | Aplicativos OAuth | Todos veem **Approved Apps**; administradores também gerenciam apps |

> [!NOTE]
> A aba **Apps** e várias telas dela aparecem em inglês, sem tradução.

## Configurações Globais

A aba reúne cartões independentes. Cada ajuste é salvo na hora e o app confirma com **Configurações Atualizadas**.

- **Autenticação**: mostra como você entra (por exemplo **E-mail e senha**) e o seu e-mail. É só informação.
- **Date Metrics**: escolha **AM:PM** ou **24 hours** para exibir as horas. Este ajuste vale só para este navegador e o título aparece em inglês.
- **Fuso horário**: por padrão fica em **Automático** com o fuso do navegador. Escolher outro recarrega a página, porque tudo na tela é redesenhado no novo fuso.
- **Email Notifications**: três interruptores, em inglês: **Success Emails** (e-mail quando um post é publicado), **Failure Emails** (quando um post falha) e **Streak Reminder Emails** (quando a sua sequência de publicações está para acabar). Todos começam ligados.
- **Shortlink Settings**: em **Shortlink Preference**, escolha o que fazer com links nos posts: **Ask every time**, **Always shortlink** ou **Never shortlink**. Links encurtados dão estatísticas de cliques. Só administradores conseguem salvar esta opção. Esta seção aparece em inglês.
- **Configurações do Agente**: veja abaixo.
- **Delete Account**: apaga a conta, as organizações, os canais e os posts, e cancela a assinatura quando existe. O app mostra o que será removido e pede confirmação em **Yes, delete my account**. Não dá para desfazer. Esta seção aparece em inglês.

### Configurações do Agente

Só administradores veem este cartão. Por padrão o agente da organização usa a chave de IA da instalação. Aqui você pode usar a **sua** chave:

1. Em **Chave de API da OpenAI**, cole a chave. Ela é guardada criptografada e nunca é exibida de novo: depois de salva, o cartão mostra só o começo e o fim (**Chave salva: ...**).
2. Em **Modelo**, informe o modelo da OpenAI que o agente deve usar, ou deixe vazio para o padrão. O modelo só vale com a sua própria chave.
3. Clique em **Salvar**. Se a chave ou o modelo não forem aceitos, o app avisa e nada é salvo.

**Remover** apaga a chave e o modelo, e o agente volta a usar a chave padrão. Para conhecer o agente, veja [Agente de IA](/help/agente).

## Equipe e funções

A aba **Equipes** (título **Membros da equipe**) aparece para **Administrador** e **Super Administrador**, em planos que incluem equipe. Quem tem a função **Usuário** não vê esta aba.

| Função | O que pode |
|---|---|
| **Usuário** | Usa o Postiz no dia a dia. Não gerencia a equipe nem a cobrança |
| **Administrador** | Tudo do Usuário, mais convidar e remover membros e a cobrança |
| **Super Administrador** | Tudo do Administrador. Só um Super Administrador remove outro Administrador |

Para convidar:

1. Abra **Configurações** e clique em **Equipes**.
2. Clique em **Adicionar outro membro**.
3. Escolha a função em **Selecionar função**. As opções **User** e **Admin** aparecem em inglês.
4. Para convidar por e-mail, deixe marcado **Enviar convite por e-mail?**, digite o e-mail e clique em **Enviar link de convite**.
5. Para convidar sem e-mail, desmarque a opção. O campo de e-mail some e o botão vira **Copiar link**: o link vai para a área de transferência e você o envia como quiser.

Na lista aparecem o nome, a função e o botão **Remover**, que só aparece para membros de função abaixo da sua, e pede confirmação. Se o convite falhar, o app mostra **Não foi possível enviar o convite** ou o motivo.

## Agentes / Dev: API pública e conexões

A aba **Agentes / Dev** (título **Agentes**) fica disponível nos planos com API pública. Ela tem três blocos:

1. **API Key**: a sua chave pessoal para automatizar a própria conta. Ela aparece borrada, e **Reveal** mostra, **Hide** esconde e **Copy** copia. **Rotate Key** gera uma chave nova e invalida a anterior; depois de confirmar em **Rotate**, tudo que usava a chave antiga para de funcionar até você atualizar. **Open Wizard** abre um assistente para montar o corpo de um POST em /posts e copiar o resultado. Os botões **Docs** e **N8N Node** abrem a documentação e o nó do n8n.
2. **CLI & AI Skills**: passos para instalar a linha de comando do Postiz e a skill para o seu agente de IA, para uso local ou em servidores e CI.
3. **MCP Client Configuration**: a configuração para conectar o Postiz a clientes de IA como o Claude. Escolha o cliente e a forma de autenticar: **Conector oficial**, **Entrar com o Postiz (sem chave de API)** ou **API Key**. O link **See everything the MCP can do** leva à página [O que o MCP pode fazer](/help/mcp-acoes).

> [!WARNING]
> A chave de API dá acesso à sua conta. Não a publique em repositórios nem a compartilhe. Se ela vazou, use **Rotate Key**.

Quem constrói um produto que agenda posts em nome de outros usuários do Postiz deve criar um **OAuth App** na aba **Apps**; os usuários autorizam por OAuth2 e o app recebe um token com prefixo pos_ que funciona na API, no MCP e na CLI.

Os títulos desta aba, em geral, aparecem em inglês (**API Key**, **CLI & AI Skills**, **MCP Client Configuration** e os botões). Para conectar o Claude passo a passo, veja [Conectar ao Claude](/help/mcp-conectar).

## Notificações

O sino no topo da tela abre **Notificações**, a lista de avisos da organização, com um contador dos que ainda não foram vistos. Quando não há nada, aparece **Nenhuma notificação**. Os avisos incluem, por exemplo, quando não foi possível publicar em um canal porque ele está desativado ou precisa ser reconectado.

> [!NOTE]
> O texto dos avisos vem do servidor e aparece em inglês, com os links já clicáveis.

Para receber também por e-mail os resultados das publicações, use **Email Notifications**, em **Configurações Globais**.

## Cobrança

> [!NOTE]
> O item **Cobrança** só existe quando a instalação tem a cobrança ativada, e só **Administrador** e **Super Administrador** o veem. Em instalações sem cobrança não há planos nem limites de plano.

No menu lateral, clique em **Cobrança** para ver os **Planos**, o **Plano atual**, o **Ciclo de cobrança** (**Seu plano renova em** a data) e o **Histórico de faturamento** com as faturas. Nos planos você compra um plano (**Comprar**, ou **Comece o teste gratuito de 7 dias** quando há teste), **Cancelar assinatura** ou **Reativar assinatura**. O plano define os limites usados no resto do app, como quantidade de canais, webhooks, equipe e API pública.

## Pelo Claude

A conexão do Claude é criada na aba **Agentes / Dev**, descrita acima, e vale para a organização atual. O Claude não altera as configurações da conta, a equipe nem a cobrança. Veja [Conectar ao Claude](/help/mcp-conectar) e [O que o MCP pode fazer](/help/mcp-acoes).
`,
};
