import { HelpPage } from '@gitroom/frontend/components/help/help.pages';

export const conceitosPage: HelpPage = {
  slug: 'conceitos',
  title: 'Conceitos',
  body: `# Conceitos

Os termos que o Postiz usa em todas as telas: organização, canais, clientes, posts e funções.

## Organização

Tudo o que você cria vive dentro de uma **organização**: canais, posts, mídias, marca e membros da equipe. Cada organização é um espaço separado, com cobrança própria.

Se você participa de mais de uma, o nome da organização atual aparece na barra do topo. Clique nele para trocar: a página recarrega com os dados da outra organização. No mesmo menu existe a opção **Criar organização**, para ter um espaço novo e vazio para outra empresa, marca ou cliente. Quem cria a organização vira o Super Administrador dela.

> [!NOTE]
> Um canal, um post ou uma mídia pertence a uma única organização. Para usar o mesmo canal em duas organizações, conecte-o nas duas.

## Canal

Um **canal** é uma conta conectada de uma rede social ou de chat: um perfil do X, uma página do LinkedIn, um servidor do Discord. Conectar a mesma plataforma duas vezes cria dois canais. Veja [Canais](/help/canais).

Um canal pode estar **desativado**: ele mantém o histórico, mas deixa de aparecer para criar posts.

## Cliente (grupo)

Um **cliente** é um grupo de canais, normalmente um cliente seu. Na lista de canais, cada cliente vira um grupo com o nome dele. Os clientes servem para:

- filtrar o calendário por cliente;
- selecionar de uma vez todos os canais de um cliente ao criar um post.

O seletor de clientes só aparece quando existe mais de um grupo entre os seus canais.

## Post

Quando você agenda um conteúdo para cinco canais, o Postiz guarda cinco posts, um por canal, ligados entre si. Ao abrir qualquer um deles no calendário, o editor mostra todos os canais, cada um com seu conteúdo e sua data.

Um post pode ter várias partes: a primeira é o post e as seguintes viram uma sequência (thread) ou comentários, conforme a plataforma. Veja [Criar posts](/help/posts).

### Estados de um post

| Estado | Como aparece no calendário |
|---|---|
| Rascunho | Cartão com o prefixo "Rascunho:". Nunca é publicado |
| Agendado | Cartão normal. Será publicado na data e hora marcadas |
| Publicado | Cartão com contorno verde e um sinal de confirmação |
| Com erro | Cartão com contorno vermelho e um "!". Passe o mouse sobre o "!" para ver o motivo |

## Tag

Uma **tag** é uma etiqueta colorida do post. A cor da primeira tag pinta o topo do cartão no calendário, o que ajuda a enxergar campanhas ou tipos de conteúdo.

## Conjunto e assinatura

Um **conjunto** (em Configurações, aba **Conjuntos**) guarda um modelo de post: o texto, os canais e as configurações que você quer reaproveitar. Uma **assinatura** (aba **Assinaturas**) é um trecho de texto que você insere nos posts. Uma assinatura marcada como automática entra sozinha em todo post novo.

## Funções

Cada pessoa tem uma função na organização. As funções que o app mostra são **Usuário**, **Administrador** e **Super Administrador**. Os convites da equipe, em Configurações, permitem escolher entre Usuário e Administrador.

| Área do menu | Usuário | Administrador | Super Administrador |
|---|---|---|---|
| Calendário, Agent (Agente), Análises, Mídia, Marca | Sim | Sim | Sim |
| Sales (Vendas), quando ativado para a organização | Sim | Sim | Sim |
| Ads | Não | Sim | Sim |
| Approvals (Aprovações) | Não | Sim | Sim |
| Cobrança | Não | Sim | Sim |
| Ajuda e Configurações | Sim | Sim | Sim |

Dentro de Configurações, a aba **Equipes**, onde você convida e remove membros, não aparece para quem é Usuário e depende do plano da organização.

> [!NOTE]
> Alguns itens também dependem do plano ou da instalação. Por exemplo, Cobrança só existe quando a cobrança está ativada. Se um item descrito aqui não aparece para você, confira sua função e seu plano.

## Próximos passos

1. [Conecte seus canais](/help/canais).
2. [Crie seu primeiro post](/help/posts).
3. [Acompanhe tudo no calendário](/help/calendario).
`,
};

export const canaisPage: HelpPage = {
  slug: 'canais',
  title: 'Canais',
  body: `# Canais

Conecte suas contas de redes sociais, organize-as por cliente e mantenha cada canal funcionando.

Os canais ficam na coluna **Canais**, à esquerda do calendário. A seta no topo da coluna recolhe a lista para mostrar só as fotos.

## Conectar um canal

1. No calendário, clique em **Adicionar canal**, na coluna **Canais**.
2. Escolha a plataforma na janela que abrir.
3. Siga o fluxo da plataforma (veja abaixo) e aprove o acesso.
4. Ao voltar para o Postiz, o canal aparece na lista. A mensagem **Canal adicionado** confirma a conexão.

Existem quatro jeitos de conectar, e a plataforma escolhida define qual deles você vê:

| Jeito | O que acontece |
|---|---|
| Login na plataforma | O caso mais comum. Você é levado ao site da plataforma, entra e aprova o acesso. |
| Dados da conta | Algumas plataformas pedem dados em vez de um login. No Bluesky, por exemplo, você informa o serviço, o identificador e a senha. Em outras, como o Medium, você informa uma chave de API. |
| Fluxo especial | Telegram, Farcaster e Moltbook abrem uma janela própria para a conexão. |
| Extensão do navegador | O Skool conecta pela extensão do Postiz. O app avisa que esse método pode violar os termos da plataforma e desconectar de vez em quando, e só continua depois que você clicar em **I understand, continue**. |

Em algumas plataformas, depois do login, o Postiz pede para você escolher qual página ou conta quer conectar. Selecione e clique em **Conectar**. Enquanto essa escolha não termina, o canal aparece com um "!" vermelho na foto: clique nele para continuar.

> [!TIP]
> Se aparecer **Não foi possível conectar à plataforma**, tente de novo. Confira também se você está logado na conta certa da plataforma.

## Convidar alguém para conectar um canal

Para que um cliente conecte a própria conta sem entrar no seu Postiz:

1. Na coluna **Canais**, clique no botão com o ícone de link, ao lado de **Adicionar canal**.
2. Escolha a plataforma. Só aparecem as que conectam por login.
3. O Postiz copia o link para a área de transferência. Envie-o à pessoa.
4. A pessoa abre o link, entra na plataforma e aprova o acesso. O canal entra na sua organização.

> [!WARNING]
> O link vale por 1 hora. Depois disso, gere outro.

## O menu de cada canal

Passe o mouse sobre um canal e clique nos três pontos. As opções variam conforme o estado do canal e a plataforma.

| Opção | Para que serve |
|---|---|
| Criar publicação | Abre o editor já com este canal selecionado. Só aparece em canais ativos e conectados. |
| Copiar ID do canal | Copia o identificador do canal. Útil quando alguém pede o ID. |
| Reconectar canal | Aparece quando o canal perdeu o acesso. Veja a seção abaixo. |
| Atualizar Credenciais | Para canais conectados com dados da conta: reabre o formulário. |
| Configurações Adicionais | Ajustes próprios da plataforma, quando ela tem algum. |
| Trocar Bot | Troca a imagem e/ou o apelido do bot, nas plataformas que permitem. |
| Renomear canal | Muda o nome do canal só dentro do Postiz. |
| Redefinir para o nome original | Volta ao nome da plataforma. Só aparece depois de renomear. |
| Mover / adicionar ao grupo | Coloca o canal em um cliente. |
| Editar Faixas de Horário | Define os horários em que o canal costuma postar. |
| Desativar canal / Ativar canal | Tira o canal de uso sem apagar o histórico, ou volta a usá-lo. |
| Excluir | Apaga o canal. |

## Clientes (grupos)

1. No menu do canal, clique em **Mover / adicionar ao grupo**.
2. Em **Selecionar cliente**, digite um nome. As sugestões mostram os clientes que já existem. Um nome novo cria o grupo.
3. Clique em **Salvar**.

O canal passa a aparecer sob o nome do cliente. Você também pode arrastar um canal e soltá-lo sobre um grupo. Para tirar o canal do grupo, abra a mesma janela e clique em **Remover do cliente**. Para renomear um grupo, passe o mouse sobre o nome dele e clique no lápis (**Editar nome do grupo**).

## Horários

Os horários mostram quando cada canal normalmente publica.

1. No menu do canal, clique em **Editar Faixas de Horário**.
2. Em **Adicionar Horário**, escolha a hora e os minutos e clique em **Adicionar**.
3. Para remover um horário, use a lixeira ao lado dele e confirme.
4. Clique em salvar as alterações.

Os horários aparecem como linhas na visão **Dia** do [calendário](/help/calendario). Eles são só uma ajuda: você pode agendar um post em qualquer horário, tenha ele um horário cadastrado ou não. Os horários usam o fuso do seu navegador.

## Reconectar um canal

Quando a plataforma revoga o acesso (por exemplo, depois de uma troca de senha), o canal fica com um "!" vermelho na foto. Passe o mouse para ver **Canal desconectado, clique para reconectar.**

1. Clique no canal, ou abra o menu e escolha **Reconectar canal**.
2. Faça o login na plataforma e aprove o acesso de novo.

Os posts agendados continuam no calendário. Em [Análises](/help/analises), um canal desconectado também mostra a opção de reconectar.

## Desativar, ativar e excluir

- **Desativar canal** pede confirmação. O canal fica esmaecido na lista, mas guarda o histórico.
- **Ativar canal** só funciona se o seu plano ainda tem vaga para mais um canal. Se não tiver, o canal desativado mostra o aviso para fazer upgrade do plano.
- **Excluir** pede confirmação. Antes, é preciso excluir todos os posts desse canal; se ainda houver posts, o Postiz avisa e não apaga.

## Pelo Claude

Com o MCP, o Claude pode listar seus canais e clientes e gerar o link para conectar um canal novo. Veja [O que o MCP pode fazer](/help/mcp-acoes).
`,
};

export const postsPage: HelpPage = {
  slug: 'posts',
  title: 'Criar posts',
  body: `# Criar posts

Escreva uma vez, escolha os canais e agende. Ou ajuste o texto de cada canal separadamente.

## Abrir o editor

Há três caminhos, todos no calendário:

- **Criar publicação**, na coluna **Canais**;
- um espaço vazio do calendário (só em horários que ainda não passaram): a data e a hora do espaço já vêm preenchidas;
- o menu de um canal, em **Criar publicação**, que já seleciona esse canal.

Se a sua organização tem conjuntos salvos, o Postiz abre antes a janela **Selecionar um conjunto**. Escolha um ou clique em **Continuar sem conjunto**.

Sem nenhum canal conectado, clicar no calendário abre a janela **Adicionar canal**.

## Como o editor é organizado

- **Em cima**: as fotos dos seus canais. Os canais em cinza estão fora do post. Clique para incluir ou tirar. Se você tem mais de um cliente, o ícone de pessoa (**Selecionar cliente**) seleciona todos os canais de um cliente de uma vez.
- **Abas**: a primeira, com o ícone de globo, é o conteúdo global. Depois dela vem uma aba para cada canal selecionado.
- **Centro**: o texto, as mídias e a barra de ferramentas.
- **Direita**: **Prévia da publicação**, mostrando como o post vai ficar.
- **Embaixo**: tags, repetição, data e os botões de salvar.

## Global ou por canal

Na aba do globo, o texto vale para todos os canais. Para ajustar um canal:

1. Clique na aba do canal.
2. Clique em **Editar conteúdo**.
3. Reescreva o que quiser. Uma bolinha rosa na aba indica que o canal **não está mais no modo global**.

O texto dos outros canais não muda. Para desfazer, clique em **Voltar para o global** (ao lado de **Editando uma Rede Específica**) e confirme. Essa ação é irreversível: o texto específico do canal é descartado.

> [!NOTE]
> As menções (@) só funcionam na aba de um canal, porque cada plataforma tem seus próprios usuários.

## Escrever o post

A barra de ferramentas fica logo abaixo do texto:

| Ferramenta | O que faz |
|---|---|
| Inserir mídia | Abre a [biblioteca de mídia](/help/midia) para anexar imagens ou vídeos |
| Mídia de design | Abre o editor de design para criar uma imagem. Depende do plano |
| IA Image, IA Video | Geram uma imagem ou um vídeo com IA. Dependem do plano |
| Assinatura | Insere uma das suas assinaturas |
| Sublinhado e negrito | Formatação do texto |
| Link, lista e título | Aparecem nos canais cujo editor aceita esse tipo de formatação |
| Inserir emoji | Abre o seletor de emojis |

Você também pode arrastar arquivos para o editor (**Solte seus arquivos aqui para fazer upload**).

### Contador e validação

Um contador no formato "texto/limite" mostra quantos caracteres você usou. Ele fica vermelho quando algum canal selecionado excede o limite ou quando o post não tem texto nem imagem. Na aba global, o contador mostra o limite mais apertado entre os canais. Em canais que removem links, o editor avisa que os links serão removidos.

### Mídia, texto alternativo e miniatura

Depois de anexar uma mídia, abra **Configurações de Mídia** (**Miniaturas e texto alternativo**) e clique na mídia para definir o texto alternativo ou, se for um vídeo, a miniatura. As mídias podem ser arrastadas para mudar a ordem.

## Threads e comentários

O botão abaixo do texto adiciona mais uma parte ao post. O nome muda conforme a plataforma:

- **Adicionar postagem em um tópico**, em plataformas como X, Bluesky, Threads e Mastodon: as partes viram uma sequência;
- **Adicionar comentário**, em plataformas como LinkedIn, Facebook e Instagram: as partes viram comentários do post;
- **Adicionar comentário / postagem**, quando a plataforma aceita as duas coisas.

Algumas plataformas não aceitam partes extras, e o botão não aparece. É o caso de Pinterest, Tumblr, YouTube, TikTok e MeWe. Em Instagram, Kick e Twitch os comentários não aceitam mídia.

Cada parte extra tem setas para mudar a ordem, uma lixeira para excluir e um relógio (**Comentário de atraso**) que escolhe quanto tempo depois do post anterior ela sai: 1, 2, 5, 10, 15 ou 30 minutos, 1 ou 2 horas, ou um valor em minutos que você digita.

## Configurações do canal

Cada plataforma tem as suas, e elas aparecem na barra roxa com o nome do canal, abaixo do editor. Por exemplo: título e privacidade no YouTube, ou título e link no Pinterest. Os campos obrigatórios precisam estar preenchidos para agendar. Se faltar algo, o Postiz mostra o aviso com o nome do canal e abre a configuração para corrigir.

## Tags, repetição e data

- **Tags**: escolha ou crie tags (nome e cor) para organizar o calendário.
- **Repetir post**: em **Repetir postagem a cada...**, escolha de 1 dia até 1 mês (Dia, dois a seis dias, Semana, duas semanas, Mês), ou **Não repetir**.
- **Data e hora**: o seletor mostra **Data** e **Hora**. Os horários seguem o fuso do seu navegador.

## Salvar, agendar e publicar

| Botão | Resultado |
|---|---|
| **Adicionar ao calendário** | Agenda o post para a data e a hora escolhidas |
| **Publicar agora** (na seta ao lado do botão anterior) | Publica imediatamente |
| **Salvar como rascunho** | Guarda o post sem publicar. Um rascunho não passa pelas verificações de configuração; elas rodam quando você o agenda |

Se nenhum canal estiver selecionado, o botão mostra **Verifique os círculos acima**.

Ao salvar, o Postiz pode perguntar se você quer encurtar os links (**Você quer encurtar as URLs?**), para depois ver os cliques nas estatísticas do post. Essa pergunta segue a preferência de links curtos de Configurações.

Em um post que já existe, o botão principal vira **Atualizar** (ou **Agendar**, se o post é um rascunho). Se o post foi para vários canais, uma janela pergunta a quais canais a ação se aplica, e os canais desmarcados guardam seus estados. Se o post já foi publicado, o Postiz pergunta se você quer só atualizar os detalhes ou republicar. Você também pode **Excluir publicação**; um post já publicado é removido só do Postiz e continua no ar na plataforma.

> [!WARNING]
> Fechar o editor com texto não salvo pede confirmação, e os dados são perdidos se você confirmar.

## Gerar com IA

Em planos com IA e cobrança ativada, um botão com o ícone de IA ao lado de **Criar publicação** abre **Gerar postagens**. Escreva o assunto (ou links), escolha o formato (post curto ou longo, thread curta ou longa) e o tom (voz pessoal ou da empresa), e clique em **Gerar**. O texto gerado abre no editor, pronto para você revisar.

## Pelo Claude

O Claude também cria, edita e exclui posts pelo MCP. Veja [O que o MCP pode fazer](/help/mcp-acoes).
`,
};

export const calendarioPage: HelpPage = {
  slug: 'calendario',
  title: 'Calendário',
  body: `# Calendário

Veja, edite e reorganize todos os seus posts em uma visão de dia, semana, mês ou lista.

O Calendário é a tela principal do Postiz. Ele fica no menu à esquerda e reúne a lista de canais, o calendário e o editor de posts.

## Visões

Os botões no topo alternam entre **Dia**, **Semana**, **Mês** e **Lista**. As setas ao lado do período avançam e voltam, e **Hoje** volta ao período atual.

| Visão | O que mostra |
|---|---|
| Dia | Uma linha por horário. Entram os horários cadastrados nos canais e os horários dos posts do dia |
| Semana | Uma coluna por dia, de segunda a domingo, com uma linha por hora |
| Mês | O mês inteiro. Cada dia mostra até 3 posts, e **+ Mostrar mais** abre o resto |
| Lista | Os posts em ordem, agrupados por data, em páginas |

Na visão **Lista**, os filtros **Todos**, **Agendado**, **Rascunho** e **Publicado** limitam a lista pelo estado. Os agendados e rascunhos são os que ainda estão por vir; os publicados aparecem do mais recente para o mais antigo. Posts com repetição não entram na lista.

## Filtros

- **Selecionar cliente** mostra só os posts dos canais de um cliente. O seletor aparece quando existe mais de um cliente.
- **Selecionar canais** mostra só os posts dos canais escolhidos.

## O cartão de um post

Cada post aparece como um cartão com a foto do canal, a hora e o começo do texto. O topo mostra as tags (e a cor da primeira). Passe o mouse sobre o topo para ver as ações:

| Ação | O que faz |
|---|---|
| Abrir postagem | Abre o post publicado na plataforma, quando há link |
| Estatísticas | Abre as estatísticas do post (veja [Análises](/help/analises)) |
| Visualizar post | Abre a prévia pública do post em outra aba |
| Duplicar post | Abre o editor com uma cópia do post |
| Excluir publicação | Exclui o post depois de confirmar |

Clique no corpo do cartão para editar o post. Se um post foi publicado mas o Postiz não recebeu o endereço dele na plataforma, a ação de estatísticas vira **Connect Post**, para você ligar o post ao conteúdo certo.

Um post com erro mostra um "!" vermelho; passe o mouse para ler o motivo. Corrija o que for preciso (por exemplo, [reconecte o canal](/help/canais)) e reagende.

## Criar um post em um horário

Em um horário que ainda não passou, clique no espaço vazio (o "+" aparece ao passar o mouse). O editor abre com aquela data e hora. Horários passados ficam listrados, com o aviso **Date passed**, e não aceitam novos posts.

## Mover um post

Arraste o cartão para outro horário que ainda não passou. A data muda na hora.

Se o post já foi publicado, ou estava agendado para um horário que passou, o Postiz pergunta **O que você deseja fazer?**:

- **Apenas atualizar os detalhes da publicação**: muda a data guardada, sem publicar de novo;
- **Reagendar a publicação**: publica de novo no novo horário.

## Compartilhar um post para aprovação

1. Passe o mouse sobre o cartão e clique em **Visualizar post**.
2. Na página que abrir, clique em **Compartilhar com um cliente**. O link é copiado.
3. Envie o link. Quem abrir vê o post como ele vai aparecer e não precisa de conta.
4. O revisor seleciona um trecho do texto para comentar, ou adiciona um comentário geral, e informa o nome. Os comentários podem receber respostas e ser marcados como **Resolvido** ou reabertos.

> [!NOTE]
> Os comentários em um trecho perdem o destaque se o texto for editado depois.

## Pelo Claude

Pelo MCP, o Claude lista, cria, edita e exclui posts. Veja [O que o MCP pode fazer](/help/mcp-acoes).
`,
};

export const midiaPage: HelpPage = {
  slug: 'midia',
  title: 'Mídia',
  body: `# Mídia

Guarde imagens e vídeos em um só lugar e reutilize nos seus posts.

## A biblioteca

Abra **Mídia** no menu à esquerda. A biblioteca mostra tudo o que você já enviou, em miniaturas, e tem uma busca por nome do arquivo (**Search by file name**, em inglês no app). Quando há mais de uma página, a paginação aparece embaixo.

Passe o mouse sobre uma mídia para ver:

- o ícone de ampliar, no centro, para ver a mídia em tamanho maior;
- o X vermelho, no canto, para excluir (o Postiz pede confirmação).

Na parte de baixo da miniatura aparece o nome original do arquivo.

## Enviar arquivos

1. Clique em **Enviar** e escolha os arquivos. Também dá para arrastar e soltar os arquivos na tela.
2. Acompanhe o progresso na barra acima da lista.
3. Quando terminar, as mídias aparecem na biblioteca.

> [!WARNING]
> O limite é de 1 GB por envio. Se a soma dos arquivos passar disso, o Postiz recusa o envio e avisa.

Se o upload de algum arquivo falhar, aparece **Alguns arquivos não foram carregados, tente novamente**. Envie só os que falharam.

## Usar a mídia em um post

1. No editor de posts, clique em **Inserir mídia**.
2. Na **Biblioteca de Mídia**, clique nas mídias que quer usar. Cada uma recebe um número, na ordem em que você escolheu. Você também pode enviar arquivos novos nessa janela, e eles já ficam selecionados.
3. Clique em **Adicionar mídia selecionada**.

Para tirar uma mídia de um post, use o X na própria miniatura dentro do editor. Isso não apaga o arquivo da biblioteca.

Mais detalhes sobre mídias no editor, como texto alternativo e miniaturas de vídeo, estão em [Criar posts](/help/posts).

## Gerar mídia

No editor, **Mídia de design**, **IA Image** e **IA Video** criam imagens e vídeos novos, que vão direto para o post. Eles dependem do plano da organização.

## Pelo Claude

Com o MCP, o Claude lista a biblioteca e envia imagens e vídeos a partir de uma URL ou do seu computador. Veja [O que o MCP pode fazer](/help/mcp-acoes).
`,
};

export const analisesPage: HelpPage = {
  slug: 'analises',
  title: 'Análises',
  body: `# Análises

Acompanhe o desempenho dos seus canais e dos seus posts.

## Análises dos canais

Abra **Análises** no menu à esquerda. A coluna **Canais** lista os canais que têm análises e o painel mostra os números do canal escolhido.

1. Clique em um canal da lista.
2. Escolha o período no seletor acima dos gráficos.
3. Leia os cartões: cada métrica tem um gráfico, o total do período e, quando há como comparar, um indicador verde ou vermelho com a variação.

### Plataformas e períodos

| Plataforma | 7 dias | 30 dias | 90 dias |
|---|---|---|---|
| Facebook | Sim | Sim | Sim |
| LinkedIn Page | Sim | Sim | Sim |
| Pinterest | Sim | Sim | Sim |
| YouTube | Sim | Sim | Sim |
| X | Sim | Sim | Sim |
| Google My Business | Sim | Sim | Sim |
| Instagram | Sim | Sim | Não |
| Threads | Sim | Sim | Não |
| TikTok | Sim | Sim | Não |

As métricas mudam de uma plataforma para outra, porque cada uma informa os seus dados.

> [!NOTE]
> A análise do X pode estar desligada na sua instalação. Nesse caso, o X não aparece na lista.

Se você ainda não tem nenhum canal de uma plataforma compatível, a tela mostra **Ainda não é possível mostrar análises** e leva ao calendário para você adicionar canais.

### Sem dados

Se o canal não tiver dados, aparece **Não há análises para mostrar neste canal. Se você esperava ver dados, tente reconectar o canal.** com o botão **Reconectar canal**. Canais com o "!" vermelho precisam ser [reconectados](/help/canais) pelo calendário antes.

## Estatísticas de um post

Posts publicados têm estatísticas próprias.

1. No [calendário](/help/calendario), passe o mouse sobre o post publicado.
2. Clique em **Estatísticas**.
3. Escolha 7, 30 ou 90 dias.

A janela mostra as métricas do post e, se você encurtou os links ao salvar, os cliques de cada link curto (**Link curto**, **Link original**, **Cliques**). A ação não aparece em posts que ainda não foram publicados nem em posts sem o endereço da plataforma.

## Pelo Claude

O Claude consulta as métricas de canais e de posts pelo MCP. Veja [O que o MCP pode fazer](/help/mcp-acoes).
`,
};
