import { HelpPage } from '@gitroom/frontend/components/help/help.pages';

export const marcaPage: HelpPage = {
  slug: 'marca',
  title: 'Central da Marca',
  body: `# Central da Marca

O lugar onde a organização guarda a voz, o posicionamento, a identidade visual, o público e os produtos da marca, para que a IA escreva e crie dentro do estilo de vocês.

## Onde fica

No menu lateral, clique em **Marca**. A tela se chama **Central da Marca** e todos os membros da organização conseguem abri-la. Quem não é editor da marca vê o conteúdo, mas não vê os botões de edição.

A tela tem uma lista de abas à esquerda:

| Aba | O que guarda |
|---|---|
| **Identidade Visual** | Cores, fontes, logos e elementos gráficos |
| **Voz da Marca** | Um documento sobre quem fala, o tom e os limites de escrita (a aba que abre primeiro) |
| **Posicionamento** | Sua categoria, para quem você vende, concorrentes diretos e o pitch |
| **Audience** | Faixa de idade e interesses do público. Esta aba aparece em inglês, porque ainda não tem tradução |
| **Produtos** | O que a organização vende |
| **Respostas a comentários** | As regras para a IA responder comentários do Instagram e do YouTube (veja [Comentários](/help/comentarios)) |
| **Exportação de Contexto** | Tudo isso em um único arquivo Markdown |
| **Editores da Marca** | Quem pode editar (só para administradores) |

> [!NOTE]
> A Central da Marca é por organização. Quem tem mais de uma organização precisa preencher cada uma separadamente.

## Quem pode editar

- **Administrador** e **Super Administrador** sempre podem editar.
- Quem tem a função **Usuário** só edita se um administrador permitir, na aba **Editores da Marca** (veja abaixo).
- Quem não pode editar vê os campos somente para leitura.

## Voz da Marca e Posicionamento

As duas abas usam o mesmo editor: o texto em Markdown à esquerda e a **Pré-visualização** à direita. A IA lê o documento exatamente como você escreveu.

1. Abra **Voz da Marca** ou **Posicionamento**.
2. Se a aba estiver vazia, clique em **Inserir roteiro** para começar de um modelo, ou simplesmente escreva à esquerda.
3. Use a barra do editor para formatar: **Título 1**, **Título 2**, **Negrito**, **Itálico**. Em Voz da Marca há também **Lista**; em Posicionamento, **Tabela**.
4. Clique em **Salvar alterações**. Para desfazer o que ainda não foi salvo, clique em **Descartar**.

O roteiro de cada aba traz as seções usuais:

- **Voz da Marca**: Persona, Tom, Sempre, Nunca, Limites.
- **Posicionamento**: Categoria, Para quem é, Concorrentes diretos (uma tabela com **Concorrente** e **Como nos diferenciamos**) e Pitch em uma linha.

Embaixo do editor aparecem a contagem de palavras e de caracteres e quem salvou por último e quando. Cada documento aceita até 20.000 caracteres. Se você digitar HTML, ele aparece como texto na pré-visualização, nunca é executado.

Se você tentar sair da aba com alterações não salvas, o app pergunta **Você tem alterações não salvas. Sair sem salvar?** com as opções **Sair** e **Ficar**.

> [!TIP]
> Seja concreto no que a marca **Nunca** diz: palavras proibidas, promessas que não pode fazer, assuntos evitados. É o que mais ajuda a IA a não errar o tom.

## Identidade Visual

O kit fixo de onde saem posts, imagens e vídeos. Tudo é definido à mão e salvo de uma vez com **Salvar alterações**.

- **Cores**: seis papéis fixos (Primária, Secundária, Destaque, Fundo, Superfície e Texto). Digite o valor hex, por exemplo #D82D7E. O contador mostra quantas das 6 estão definidas.
- **Tipografia**: dois papéis, **Títulos** e **Corpo**. Escolha a **Família da fonte** na lista e o **Peso**. Posts e mídias geradas usam essas fontes e nenhuma outra.
- **Logos**: quatro espaços fixos (**Principal**, **Ícone**, **Fundo claro**, **Monocromático**). Você substitui o arquivo de cada espaço, mas não cria nem renomeia espaços. Aceita só SVG simples, de até 200 KB. Se o SVG vier de outro programa, exporte como "SVG simples" (no Inkscape, Salvar como > SVG simples).
- **Elementos Gráficos**: até 20 formas, padrões ou adesivos em SVG, cada um com um nome único. Use **Adicionar elemento** ou arraste e solte os arquivos. Eles usam as cores da marca acima.

Se algum item tiver erro (cor inválida, SVG grande demais, nome repetido), o botão de salvar fica desativado e um aviso mostra quantos itens precisam de correção. Nada é alterado até você corrigir, e o último kit salvo continua em uso.

## Audience

A aba aparece como **Audience**, com os campos **Age from**, **Age to** e **Interests**, tudo em inglês porque ainda não há tradução.

1. Preencha a idade inicial e a final (de 13 a 65, as duas preenchidas ou as duas vazias, com a primeira não maior que a segunda).
2. Digite um interesse e pressione Enter, ou clique em **Add**. São até 20 interesses, de até 40 caracteres, sem repetir.
3. Clique em **Salvar alterações**.

O agente de anúncios parte dessa idade e desses interesses ao planejar campanhas. Esta aba **não entra** no arquivo da Exportação de Contexto.

## Produtos

Os produtos que a organização vende, para que a IA ofereça só o que vocês realmente têm. Cada produto fica numa lista à esquerda, com um interruptor **Ativo**; o editor aparece à direita. Só produtos ativos entram na exportação.

1. Clique em **Adicionar um produto**.
2. Preencha **Nome** (até 100 caracteres, uma linha), **Descrição** (até 500, um parágrafo) e **Proposta de valor** (Markdown, até 4.000 caracteres). A proposta de valor precisa citar pelo menos uma dor que o produto resolve, por exemplo em uma lista.
3. O campo **Landing page** é opcional e precisa ser um endereço https:// completo. Esse rótulo aparece em inglês no app.
4. Em **Arquivos de mídia** você pode enviar imagens PNG, JPG, WebP ou SVG já na criação ou depois (até 20 por produto, 10 MB por arquivo, e SVG de até 200 KB). Cada arquivo tem um **Tipo do arquivo**: **Referência** ou **Recorte**.
5. Salve. Para remover um produto, use **Excluir produto**; o app pede confirmação e a ação não pode ser desfeita.

É possível cadastrar até 50 produtos.

## Exportação de Contexto

Tudo o que está na Central da Marca (Voz da Marca, Posicionamento, Identidade Visual e produtos ativos) reunido em um único arquivo Markdown, o brand-context.md, gerado na hora.

- **Endpoint**: um endereço GET (terminando em /public/v1/context/export) que devolve o arquivo. Use **Copiar URL** ou **Copiar curl**. Envie sua chave de API como token Bearer; ela fica em Configurações > Agentes / Dev.
- **Incluído**: mostra o que já entra no arquivo e quantas palavras, valores ou produtos cada parte tem. O que estiver vazio traz um atalho: **Escrever**, **Configurar** ou **Gerenciar produtos**.
- **Pré-visualização**: o arquivo completo, com **Copiar Markdown** e **Baixar .md**.

O arquivo tem um limite de 60.000 caracteres. Em Voz da Marca e Posicionamento, o contador **Tamanho da exportação** fica laranja quando passa de 80% desse limite, e salvar um texto que ultrapasse o limite é recusado.

> [!WARNING]
> Qualquer URL listada nesse arquivo (por exemplo, a de um logo) pode ser aberta por quem a tiver. Não coloque nele nada que não possa ser público.

## Editores da Marca

Aba exclusiva de **Administradores** e **Super Administradores**. O texto da tela resume: administradores sempre podem alterar a Central da Marca, e você decide se a função Usuário, ou membros específicos, também podem.

- **Função Usuário**: o interruptor **Todos com a função Usuário** libera a edição para todos de uma vez.
- **Membros**: cada membro tem seu interruptor **Editor da Marca: nome**, e a lista mostra a função dele e a marcação **Sempre editor** (administradores) ou **Editor pela função Usuário**.

O acesso para editar a marca é independente do acesso à tela de [Aprovações](/help/aprovacoes), que continua só para administradores.

## Pelo Claude

O Claude lê a voz, o posicionamento, a identidade visual e os produtos pelo MCP, e o [Agente de IA](/help/agente) do app também usa esse contexto ao escrever. Com o login por OAuth, o Claude também escreve a voz, o posicionamento, o público, as cores, as fontes e os produtos, e mostra o que foi salvo. Isso exige o direito de editor da marca (administradores sempre; os demais quando liberado na aba **Editores da Marca**). Numa conexão por chave de API, o Claude pede para reconectar com OAuth ou para editar no app. Numa instalação própria conectada pelo Postiz Cloud, a marca é editada nesta tela do app, não pelo Claude.

Os logos e os elementos gráficos não passam pelo Claude: eles são enviados nesta tela, em SVG. Salvar as cores e as fontes pelo Claude mantém os logos e os elementos que já estão lá. Veja [O que o MCP pode fazer](/help/mcp-acoes).
`,
};

export const agentePage: HelpPage = {
  slug: 'agente',
  title: 'Agente de IA',
  body: `# Agente de IA

Um assistente de conversa dentro do Postiz que agenda posts, gera imagens e vídeos e consulta seus canais.

## Onde fica

No menu lateral, clique em **Agent** (no menu o nome aparece assim, em inglês). A tela abre uma nova conversa, com o título **Seu Assistente** e uma mensagem de boas-vindas.

A tela tem três áreas:

| Área | O que faz |
|---|---|
| Esquerda, **Selecionar canais** | Lista seus canais. Clique nos que você quer usar na conversa; os não selecionados ficam esmaecidos |
| Centro | A conversa, com o campo de texto e a opção de anexar mídia |
| Direita | O botão **Iniciar um novo chat** e a lista das conversas anteriores, cada uma com o título gerado automaticamente |

## O que o agente faz

- Agendar um post ou vários, para um ou mais canais, com texto, imagens e vídeos.
- Gerar imagens, vídeos e textos para os posts.
- Listar os posts de um período, alterar as configurações e os anexos de um post que ainda não foi publicado e excluir posts.
- Mostrar as análises de um canal ou de um post publicado.
- Listar canais e clientes, e dar o link para conectar um novo canal.
- Reaproveitar mídias da sua [biblioteca de mídia](/help/midia).
- Transformar um vídeo do YouTube em cortes curtos, quando o clipping estiver disponível na sua instalação (veja [Clipping](/help/clipping)).
- Dizer o que falta configurar na organização (marca, canais e contas de ads) e qual é o próximo passo.
- Escrever na [Central da Marca](/help/marca) a voz, o posicionamento, o público, as cores, as fontes e os produtos, se você tiver o direito de editor da marca. Os logos e os elementos gráficos continuam sendo enviados na Central da Marca.
- Mostrar a um administrador as contas de ads conectadas e o link para conectar outra; a conexão em si é feita no app, em **Ads > Ad accounts**.

O agente usa a [Central da Marca](/help/marca) como referência para escrever no tom da organização. Se a Central estiver vazia, ele escreve sem esse contexto.

## Um exemplo

1. Em **Selecionar canais**, clique nos canais em que o post deve sair.
2. Escreva o pedido, por exemplo: "Crie um post sobre nosso lançamento de sexta, com uma imagem".
3. O agente propõe o texto e os detalhes (canal, data e hora). Antes de agendar, ele sempre pede sua confirmação.
4. Confirme. O post aparece no [calendário](/help/calendario).

## Aprovar ações na conversa

Algumas ações, as que criam ou alteram dados (agendar um post, alterar configurações ou anexos de um post, excluir um post, buscar dados de uma plataforma para preencher configurações e salvar a voz, o posicionamento, o público, as cores, as fontes ou os produtos da marca), só rodam depois da sua autorização. Quando isso acontece, aparece um cartão na conversa:

- Título **Aprovar esta ação?** e o nome da ação.
- **Detalhes**, para ver os dados exatos que o agente vai usar.
- Os botões **Recusar** e **Aprovar**.

Se você recusar, o agente avisa que a ação foi cancelada e não tenta de novo, a menos que você peça. Apenas o clique no botão aprova a ação: escrever "sim" na conversa não basta.

Ver o que falta configurar e ver as contas de ads não alteram nada, então rodam sem esse cartão.

O cartão **Aprovar esta ação?** existe só no agente do app. Pelo Claude conectado ao MCP, essas ações rodam sem esse cartão.

## Configurar a chave e o modelo

Por padrão o agente usa a chave e o modelo da instalação. Administradores podem usar a chave de API da OpenAI da própria organização em **Configurações > Configurações Globais**, na seção **Configurações do Agente**, com os campos **Chave de API da OpenAI** e **Modelo**. A chave é guardada criptografada e não pode ser exibida de novo. Quem tem a função Usuário não vê essa seção.

> [!NOTE]
> Esta é a configuração do agente que roda dentro do Postiz. Para usar o Claude, o ChatGPT ou outro assistente, veja [Conectar ao Claude](/help/mcp-conectar).

## Agente do app ou Claude

O agente do Postiz e o Claude conectado pelo MCP compartilham em grande parte as mesmas ferramentas de posts, canais, mídia, análises, marca e configuração. A diferença é onde você conversa. Veja [O que o MCP pode fazer](/help/mcp-acoes).
`,
};

export const aprovacoesPage: HelpPage = {
  slug: 'aprovacoes',
  title: 'Aprovações',
  body: `# Aprovações

A fila onde um administrador decide as campanhas propostas pelo agente (aprovar, dar um Boost x2, passar ou pedir para refazer) e os posts que estão em rascunho (aprovar ou excluir).

## Quem vê e quem decide

Aprovações é um item do menu lateral só para **Administradores** e **Super Administradores**. A tela reúne as campanhas de todas as organizações em que você tem uma dessas funções, e você só decide as campanhas dessas organizações.

> [!NOTE]
> Toda a tela de Aprovações aparece em inglês, inclusive o nome do item no menu (**Approvals**). Esta página usa os mesmos nomes que você vê na tela.

## O que é uma campanha

Uma campanha é uma proposta do agente para uma organização: um texto, uma imagem (e, às vezes, um vídeo), os canais, a data de publicação e um orçamento de Meta Ads. O Postiz não tem um botão para criar campanhas: elas chegam à fila quando um agente ou uma integração as envia pela API. Se nenhuma foi enviada, a fila fica vazia (**No campaigns are waiting for you.**).

## Rascunhos

Todo post em rascunho das suas organizações também espera na aba **Awaiting approval**, depois das campanhas, com a marcação **Draft**: os que o Claude ou a API criaram e os que alguém salvou como rascunho no calendário. Cada rascunho é um post de um canal, com o texto, as mídias, os comentários e as configurações do canal que ele já tem.

| Decisão | Efeito |
|---|---|
| **Approve** | Agenda o rascunho como ele está, para a data dele, e o post é publicado na hora marcada. Antes, o Postiz confere o canal e as regras da plataforma |
| **Pass** | Exclui o rascunho, depois de uma confirmação (**Delete this draft?**). Ele sai também do calendário |

**Rework** e **Boost ×2** não existem para rascunhos. **Open preview** (no celular, **Details**) abre a prévia do post em outra aba. No celular, **Skip for now** deixa o rascunho para depois e mostra o próximo cartão.

> [!WARNING]
> Um rascunho cuja hora já passou mostra **Its time has passed**. Aprová-lo publica o post na mesma hora, por isso a tela pede uma confirmação (**Publish it now?**).

Quando o rascunho não pode ser agendado, nada muda e um aviso diz o motivo: **Reconnect** seguido do canal, quando o canal está desativado ou precisa ser reconectado, ou **This post cannot be scheduled** seguido do que a plataforma recusa. Se o rascunho foi alterado depois que você abriu a tela, ele não é aprovado nem excluído: aparece **This changed since you opened it. Check it again.** e a lista é atualizada. Um rascunho que outra pessoa já agendou ou excluiu sai da fila com **This draft was already decided.**

## As quatro decisões

| Decisão | Efeito |
|---|---|
| **Approve** | Agenda um post por canal, na data de publicação, com o texto e a imagem da campanha. O vídeo, se houver, entra na fila de renderização |
| **Boost ×2** | Faz o mesmo que Approve, mostra o orçamento dobrado e coloca o vídeo na frente da fila de renderização |
| **Pass** | Não agenda nada. Você escolhe o motivo: **Budget is too high**, **The copy is not good** ou **Wrong brand voice**. O agente lê o motivo antes de planejar a próxima rodada |
| **Rework** | Não agenda nada. Você escreve o que deve mudar (**What should be changed?**, obrigatório, até 2.000 caracteres) e o agente escreve uma nova versão a partir da sua nota |

> [!WARNING]
> O orçamento de Meta Ads é só uma informação da campanha. Aprovar ou dar Boost agenda os posts e nada mais: esta tela não cria anúncio nem gasta orçamento.

## No computador

Em telas largas, a tela tem três partes.

1. **Esquerda**: as abas **Awaiting approval**, **Reworking**, **Approved**, **Boosted**, **Passed** e **Failed**, cada uma com a contagem, e a lista **Organizations** com uma caixa de seleção por organização para filtrar.
2. **Centro**: uma tabela com **Campaign**, **Budget**, **Render** e **Channels** (na aba Failed, a última coluna vira **Problem**). 
3. **Direita**: os detalhes da campanha selecionada (imagem, texto, **Image prompt**, orçamento, tempo de renderização) e os quatro botões de decisão, cada um com uma seta.

Você pode decidir pelo teclado, com a campanha selecionada: seta para a direita aprova, para cima dá Boost, para a esquerda passa e para baixo pede para refazer (**Arrow keys decide the selected campaign**). As setas não funcionam enquanto você digita ou com uma janela aberta. Depois da decisão, um aviso confirma, por exemplo **Approved · organização nome**, e a próxima campanha é selecionada.

Quando a campanha já foi decidida em outra aba ou por outra pessoa, aparece **This campaign was already decided.** e a lista é atualizada. Se não for possível salvar, aparece **Could not save your decision**; nada mudou e você pode tentar de novo.

## No celular

Em telas pequenas, as campanhas aparecem como cartões, um de cada vez, com um filtro de organização e a contagem de pendentes (**N left**).

| Gesto | Decisão |
|---|---|
| Arrastar para a direita | Approve |
| Arrastar para cima | Boost ×2 |
| Arrastar para a esquerda | Pass (abre **Why are you passing?**, com **Undo, put the card back**) |
| Arrastar para baixo | Rework (abre **What should be changed?**, com **Send for rework** e **Cancel, put the card back**) |

Quatro botões redondos fazem o mesmo, e **Details** abre o texto completo, o **Image prompt**, os canais e o custo. Quando a fila acaba, a tela mostra **All caught up**, com o resumo do dia (**Decided today**) e o botão **Open the calendar**.

## Versões depois de um Rework

Quando o agente entrega a nova versão, a campanha volta à fila com a marcação **Version 2** (ou o número seguinte) e um quadro **Changed from version 1, after your note** com o que mudou e a opção **See note** para reler o seu pedido.

## Quando algo dá errado

Aprovar é tudo ou nada: antes de agendar, o Postiz confere cada canal. Se algum não estiver conectado ou o post não for válido, nada é agendado, nenhum orçamento é gasto e a campanha vai para a aba **Failed** (no celular, volta ao topo da fila com **Could not approve this campaign**).

| Problema | Significado |
|---|---|
| **Channel disconnected** | O canal foi removido, desativado ou precisa ser reconectado |
| **Post is not valid** | O post desse canal não passa nas regras da plataforma |
| **Held back** | O canal estava bem, mas ficou de fora porque outro falhou |

Para resolver, escolha uma opção:

1. **Try again**: tenta aprovar de novo, depois de você corrigir o problema.
2. **Approve without** seguido do canal: aprova a campanha sem os canais que falharam (só aparece quando há um canal desconectado ou inválido).
3. **Reconnect** seguido do canal (no computador): leva ao calendário, onde você [reconecta o canal](/help/canais).
4. **Skip for now** (no celular): deixa a campanha de lado por enquanto.

### Vídeo esperando o worker

O vídeo das campanhas é renderizado por um worker local. Se ele não avisou que está ativo há mais de 10 minutos (ou nunca avisou), a campanha aprovada mostra **Render waiting** e, no computador, a aba **Failed** exibe o aviso **The local render worker is offline.** com o botão **Check again**. Os posts continuam agendados, mas **the posts that need the video will not go out until it is rendered**.

## Pelo Claude

Os posts enviados pelo Claude para a fila aparecem aqui como **Awaiting approval**, com um texto e uma imagem para todos os canais. Um administrador pode aprová-los nesta tela ou em outra conversa com o Claude (conexão por OAuth de um administrador, com confirmação dupla), com a mesma regra de quem pode aprovar. Os rascunhos que o Claude cria também aparecem aqui, como **Draft**, e são aprovados nesta tela; é assim que esperam os posts de canais com configurações obrigatórias (X, Instagram, Reddit, YouTube, TikTok, Pinterest e semelhantes). Veja [O que o MCP pode fazer](/help/mcp-acoes) e [Exemplos de conversa](/help/mcp-exemplos).
`,
};

export const clippingPage: HelpPage = {
  slug: 'clipping',
  title: 'Clipping',
  body: `# Clipping

Transforma um vídeo longo do YouTube em cortes curtos e verticais, com legenda, prontos para virar posts.

## Como funciona

O Postiz escolhe automaticamente as melhores partes do vídeo, corta cada trecho em formato vertical, queima a legenda no vídeo e salva cada corte na sua [biblioteca de mídia](/help/midia). Se você indicar canais, ele também cria um **rascunho** de post para cada corte em cada canal, nos próximos horários livres do calendário. Nada é agendado nem publicado sem você revisar.

O clipping não tem uma tela própria no app. Você o pede de duas formas:

- Pelo [Agente de IA](/help/agente) do app ou pelo Claude conectado ao MCP: "Faça cortes deste vídeo: \`https://youtu.be/exemplo\`".
- Pela API pública, com a chave de API da organização.

> [!NOTE]
> O clipping só está disponível em instalações com o armazenamento e os serviços de vídeo configurados. Se o agente não oferecer essa ação, a sua instalação não a tem.

## Pedir pelo agente ou pelo Claude

1. Envie a URL do vídeo do YouTube. Se quiser rascunhos, diga em quais canais.
2. Responda como o vídeo horizontal deve preencher a tela vertical. O agente sempre pergunta isto antes de começar:
   - **blur**: mantém a imagem inteira sobre uma cópia desfocada dela mesma.
   - **crop**: preenche a tela com o centro da imagem e corta as laterais. Não há rastreamento de rosto, então quem estiver fora do centro sai do corte.
3. Opcionalmente, diga quantos cortes quer, de 1 a 10 (o padrão é 5).
4. O clipping demora vários minutos. O agente avisa que começou e acompanha o andamento; pergunte "Como está o clipping?" a qualquer momento para ver o status e os cortes prontos.

## Regras

| Regra | Valor |
|---|---|
| Origem | Só vídeos do YouTube |
| Duração do vídeo | Até 180 minutos, e dentro dos minutos de clipping que restam no mês |
| Tamanho de cada corte | De 10 a 90 segundos |
| Simultâneos | Um clipping por vez por organização |
| Por dia | Até 20 clippings iniciados |
| Período de teste | Não disponível. É preciso encerrar o teste e pagar em **Cobrança** (só administradores) |

## Minutos de clipping

O clipping consome minutos do seu plano, um por minuto do vídeo de origem. Na tela de cobrança, o uso aparece como **Minutos de recorte**, e os planos que incluem o recurso mostram "minutos de recorte de vídeo com IA por mês". Os minutos são cobrados quando o app descobre a duração real do vídeo. Se o clipping falhar, os minutos são devolvidos.

Se não restarem minutos, o agente avisa que não há minutos de clipping neste mês e nenhum minuto é usado.

## Quando falha

Alguns casos em que o clipping para: vídeo privado ou indisponível, vídeo sem legenda e sem áudio, nenhuma fala encontrada, nenhum trecho que funcione como corte curto ou vídeo maior que o saldo de minutos. Cada corte tem seu próprio estado: um clipping concluído pode ter cortes que falharam, e os outros continuam utilizáveis.

## Depois dos cortes

1. Abra a [biblioteca de mídia](/help/midia) para ver os vídeos.
2. Se você indicou canais, abra o [calendário](/help/calendario): cada corte está como rascunho, com o texto sugerido a partir do vídeo.
3. Revise, ajuste e agende, como em qualquer post (veja [Criar posts](/help/posts)).

> [!WARNING]
> O título e o texto dos cortes são escritos a partir do vídeo de outra pessoa. Leia antes de agendar.

## Pelo Claude

O Claude usa as ferramentas clippingTool e clippingStatusTool. Elas aparecem nas URLs diretas do MCP, mas não no conector do diretório do Claude. Veja [O que o MCP pode fazer](/help/mcp-acoes).
`,
};

export const comentariosPage: HelpPage = {
  slug: 'comentarios',
  title: 'Comentários',
  body: `# Comentários

A tela que mostra os comentários recebidos nos seus canais do Instagram e do YouTube e permite respondê-los à mão ou com ajuda da IA.

## Onde fica

No menu lateral, clique em **Comentários**. Todos os membros da organização conseguem abrir a tela.

## O que a tela mostra

No topo ficam os canais que aceitam comentários, cada um com um interruptor, e dois filtros: **canal** e **status**. Abaixo, uma lista dos comentários mais novos primeiro. Cada linha mostra quem comentou, o canal, há quanto tempo, o texto, o status e os botões que valem para ele. A lista carrega 30 por vez; use **Carregar mais** para ver os anteriores.

## Ligar e desligar o monitoramento

O monitoramento vem desligado. Só administradores mexem nos interruptores. Ao ligar um canal, o Postiz passa a buscar os comentários novos dali em diante (os comentários antigos não entram). O Instagram é consultado a cada 10 minutos e o YouTube a cada 30. Ao desligar, o canal deixa de ser consultado. Uma organização com todos os canais desligados não faz nenhuma chamada.

Se um canal está ligado mas parado, o motivo aparece ao lado do interruptor: canal desativado, reconexão necessária, configuração do canal inacabada, limite diário atingido ou erro ao ler os comentários (o Postiz tenta de novo na consulta seguinte).

## Status

| Status | O que significa |
|---|---|
| **Novo / Aguardando** | O comentário chegou e ainda não foi tratado |
| **Enviando a resposta** | A resposta está sendo enviada. Se ficar assim por mais de 10 minutos, aparecem **Marcar respondido** e **Marcar falhou** |
| **Respondido** | Respondido pela IA, por um membro ou pelo MCP |
| **Pulado** | Não foi respondido, com o motivo na linha |
| **Falhou** | A resposta não foi enviada. Use **Tentar de novo**, **Responder** ou **Ignorar** |

Motivos de um comentário pulado ou parado: comentário da própria conta, perfil bloqueado, resposta automática desligada, sem chave de IA, limite de respostas atingido, tom (ofensivo, spam, ironia, reclamação ou assunto sensível), fora do escopo, a IA não respondeu, resposta da IA inválida, ignorado por um membro, erro de rede, erro da IA ou antigo demais (a IA só responde sozinha a comentários das últimas 24 horas; os mais antigos ficam aguardando um membro).

## Responder, sugerir e ignorar

- **Responder** abre uma caixa de texto (até 2.200 caracteres). A resposta sai em nome do canal e é registrada como sua.
- **Sugerir com IA** escreve um rascunho na caixa, mas nunca envia. Você edita e envia. Funciona mesmo com a resposta automática desligada ou com o comentário pulado por tom, mas nunca para perfis bloqueados. Precisa da chave de IA própria da organização.
- **Ignorar** marca o comentário como pulado, com o seu nome.

As regras de bloqueio da Marca valem para a IA, nunca para um membro respondendo à mão. Se outra pessoa responder antes de você, a tela avisa "Este comentário acabou de ser respondido" e atualiza a lista.

## Resposta automática e a aba da Marca

A IA só responde sozinha se a resposta automática estiver ligada na aba **Respostas a comentários** da [Central da Marca](/help/marca). Quando estiver desligada, a tela mostra um aviso com o link para a aba. Nela você define o escopo, as instruções, os perfis bloqueados e os tons que a IA deve pular. A IA usa apenas a chave de IA própria da organização e responde com no máximo 500 caracteres.

## Limite diário no YouTube

O YouTube cobra cota por chamada: cada consulta custa 1 unidade e cada resposta custa 50. Por isso o Postiz limita as respostas automáticas a 20 por dia em cada canal do YouTube (e 30 por hora em qualquer canal). Ao atingir o limite diário de cota, o canal fica parado e volta no dia seguinte. As respostas feitas por membros não são recusadas por esse limite.

> [!NOTE]
> O Instagram e o YouTube não expõem e-mails dos autores dos comentários. A lista de e-mails bloqueados da aba da Marca é guardada, mas não é aplicada aqui.
`,
};
