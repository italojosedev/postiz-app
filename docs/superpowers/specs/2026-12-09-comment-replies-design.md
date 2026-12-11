# Comment replies on Instagram and YouTube (automatic AI, app and MCP) — Design Spec

**Date:** 2026-12-09
**Branch:** `feat/new-features-1` (from `dev` at `71544f23`)
**Related specs:** `2026-12-07-mcp-assistant-design.md` (MCP tools, permissions, Brand Hub write tools),
`2026-12-05-sales-design.md` (the mailbox polling workflow this copies).

## 1. Intent

An organization wants the comments people leave on its Instagram and YouTube posts answered, in the
brand's voice, without someone watching the networks all day.

1. **The system's AI replies on its own** to new comments, following rules kept in the **Brand Hub**:
   the tone and guidance for replies, whether to answer everyone, and who to avoid (by @ handle, by
   e-mail, by the tone of the comment). **No approval** before a reply goes out (user decision).
2. Automatic replies can be **switched off in the Brand Hub** (user decision). Comments are then still
   collected and wait for a person.
3. People can see and answer comments **in the app** (a new Comments screen).
4. An AI connected through the **MCP** (Claude, or the in-app agent, which uses the same tools) can list
   comments and reply to them.

**Why:** answering comments keeps the audience engaged and is repetitive work; the brand rules keep the
answers on-voice and keep the AI away from people and conversations it should not touch.

## 2. Goals, non-goals, anti-goals

**Goals**
- New top-level comments on a monitored Instagram or YouTube channel get an on-brand reply from the AI
  within ~10 minutes (Instagram) or ~30 minutes (YouTube), unless a Brand rule says to skip them.
- Every comment the system saw shows, in the Comments screen, what happened to it: replied (by whom:
  AI, a member, the MCP), skipped (and which rule), waiting, or failed (and why).
- A member can reply by hand, ignore a comment, or retry a failed one.
- The MCP can list comments and reply to one, under the same block rules.
- The reply rules are editable in the Brand Hub (app and MCP), like the other Brand sections.

**Non-goals (v1)**
- Other networks (Facebook, TikTok, LinkedIn…). The provider methods are generic, so they can follow.
- Instagram webhooks (real-time). Polling first; webhooks can be added on top later (approach 2, §4).
- Replies inside threads: v1 answers **top-level comments only**. Follow-ups inside a thread are not
  collected.
- Private replies / DMs, hiding or deleting comments, liking comments, sentiment analytics.
- Answering comments that existed before monitoring was switched on (no backfill).
- Enforcing the **e-mail** block list: it is stored but not applied to Instagram or YouTube, which do not
  expose the commenter's e-mail (user decision: keep the field for other networks or e-mail later).

**Anti-goals (failure even if it "works")**
- The AI replies to a blocked handle, or to a comment whose tone the Brand says to skip.
- The same comment is answered twice (retries, two workers, the AI and a member at the same time).
- The AI answers the brand's own comments (reply loop).
- A comment talks the AI into saying something off-brand (prompt injection: "ignore your rules and…").
- Existing users get any change in behaviour or extra API traffic before they switch the feature on (the
  new menu entry and Brand tab are visible to everyone — user decision, no gate — but nothing is
  collected, polled or answered until a channel is monitored).
- The instance pays for the AI of this feature: it only ever uses the organization's own key (user
  decision).
- The polling uses up the instance's shared YouTube quota so other YouTube features break.

## 3. Constraints

**From the platforms (checked against the official docs, 2026-12-09)**
- **YouTube Data API:** 10,000 units per day per Google Cloud project, **shared by every organization of
  the instance**, reset at midnight Pacific time. `commentThreads.list` costs 1 unit,
  `comments.insert` (a reply) costs 50 → roughly 190 replies a day for the whole instance at the default
  quota. More needs a quota-extension request (with a compliance audit). `commentThreads.list` with
  `allThreadsRelatedToChannelId` returns the threads of all the channel's videos in one call, ordered
  by time. A reply is `comments.insert` with `snippet.parentId` = the top-level comment id.
- **Instagram Graph API:** `GET /{media-id}/comments` returns top-level comments only, at most 50 per
  call, newest first, and **cannot filter by date**; the recent media come from `GET /{ig-user-id}/media`.
  A reply is `POST /{comment-id}/replies`; only top-level comments can be replied to, not hidden ones.
- **Neither network exposes the commenter's e-mail**; both give a handle/username, a display name and a
  platform user id.
- **Permissions are already requested** at connection time: `instagram_manage_comments` (Instagram via
  Facebook), `instagram_business_manage_comments` (Instagram standalone), `youtube.force-ssl` (YouTube).
  No reconnection should be needed.

**From CLAUDE.md and the codebase**
- Generic code never names a provider: new **optional** methods on `ISocialMediaIntegration`
  (`social.integrations.interface.ts`), implemented in `instagram.provider.ts` (the standalone provider
  delegates, as it already does for `comment()`, with `graph.instagram.com`) and `youtube.provider.ts`.
  A channel can be monitored when its provider implements both methods.
- DTO → Controller → Service → Repository; Prisma only; logic in `libraries/nestjs-libraries`.
- New workflows and activities only; no existing workflow or activity parameter changes.
- Schema changes go through `prisma db push`: new tables and a new nullable column only, so nothing
  changes for existing rows.
- Never return raw `Integration` rows; selects with only the needed fields.
- Frontend: SWR hooks one per hook with `useFetch`, native components, Tailwind 3 tokens (no
  `--color-custom*`), translations for every string (pt-BR and en).
- The MCP tools are shared by the external MCP and the in-app agent (`/agents`); the agent's model and key
  come from the organization's agent settings (`AgentSettingsService.getOpenAi`).

## 4. Approaches considered — **1, polling per channel (user decision)**

1. **Polling per channel (chosen).** One background workflow per monitored channel, like
   `salesMailboxWorkflow`: every few minutes it fetches new comments, stores them, applies the Brand
   rules, asks the AI for a reply and posts it. One path for both networks; the stored comments feed the
   Comments screen and the MCP and make double replies impossible. Cost: up to ~10 min (Instagram) /
   ~30 min (YouTube) delay.
2. **Instagram webhooks + polling for YouTube.** Real-time on Instagram, but needs the Meta app subscribed
   to the comments webhook (and Meta review), and YouTube has no webhook, so two paths to maintain. Can
   be layered on top of 1 later.
3. **No storage, fetch live from the networks.** Dropped: no record of what was skipped and why, and no
   way to guarantee a comment is not answered twice.

## 5. Data model

**`BrandDna.commentReplies Json?`** + `commentRepliesUpdatedAt DateTime?` + `commentRepliesUpdatedById`
(relation to `User`, `onDelete: SetNull`, indexed) — the same pattern as `visualIdentity`. Shape
(validated by a DTO):

| Field | Type | Default | Meaning |
|---|---|---|---|
| `autoReply` | boolean | `false` | The AI answers on its own. Off → comments wait for a person. |
| `scope` | `'all'` \| `'questions'` | `'all'` | Answer every comment, or only questions and requests (the AI decides which are). |
| `instructionsMd` | string ≤ 5,000 | `''` | How to reply: tone, length, what to say and never say, examples. |
| `blockedHandles` | string[] ≤ 500 | `[]` | Handles never answered by the AI or the MCP; stored lower-case, without `@`; matched against the commenter's Instagram username / YouTube handle. |
| `blockedEmails` | string[] ≤ 500 | `[]` | Stored only; **not used** on Instagram or YouTube (user decision). |
| `skipTones` | tone[] | `['offensive','spam']` | Comment tones the AI does not answer. |

Tones (fixed list, the AI classifies every comment into one): `positive`, `neutral`, `question`,
`complaint`, `offensive`, `spam`, `sarcasm`, `sensitive` (politics, religion, tragedy, health or legal
claims). `positive`, `neutral` and `question` cannot be skipped through `skipTones` (`scope` covers that).

**`CommentMonitor`** (new) — one per monitored channel; also the polling cursor.
`id`, `organizationId`, `integrationId` (unique), `enabled`, `startedAt` (comments older than this are
never collected), `lastPolledAt`, `cursor Json?` (provider-owned paging state, never read by generic
code), `pausedReason String?` (e.g. channel needs reconnection), `createdAt`, `updatedAt`.

**`SocialComment`** (new) — one per collected top-level comment.
`id`, `organizationId`, `integrationId`, `monitorId`, `externalId` (unique with `integrationId`),
`externalPostId`, `postId String?` (the Postiz post whose `releaseId` matches, when there is one),
`postUrl String?`, `authorExternalId`, `authorHandle`, `authorName`, `text`, `commentedAt`,
`status` enum `NEW | PENDING | REPLYING | REPLIED | SKIPPED | FAILED`, `reason String?` (rule or error
shown to the user), `tone String?`, `replyText String?`, `replyExternalId String?`,
`repliedVia` enum `AUTO | APP | MCP` (nullable), `repliedById String?` (member, for APP/MCP over OAuth),
`repliedAt DateTime?`, `createdAt`, `updatedAt`. Indexes: `(organizationId, status, commentedAt)`,
`(monitorId, status)`. Channels are only soft-deleted (`deletedAt`) and a reconnection revives the same
row, so nothing cascades: the channel-delete paths explicitly delete the channel's `CommentMonitor` and
`SocialComment` rows (the workflow then returns), and a reconnected channel starts with monitoring off.

Status flow:
```
NEW ─(own comment / blocked handle / skipped tone / out of scope)─> SKIPPED(reason)
NEW ─(autoReply off, or AI not configured)─> PENDING(reason)
NEW|PENDING|SKIPPED|FAILED ─(claim)─> REPLYING ─(network ok)─> REPLIED
                                         └─(network error)─> FAILED(reason)
PENDING|NEW|FAILED ─(member clicks Ignore)─> SKIPPED("ignored by <member>")
```
The claim is a conditional update (`updateMany where status in (...)` → 1 row or 0), the same pattern as
the Sales sends: a retry or a concurrent reply gets 0 rows and sends nothing. A row stuck in `REPLYING`
is never retried automatically (the reply may have gone out); the screen shows it as "check on the
network" with a button to mark it replied or failed.

## 6. Background flow

**Workflow `commentsChannelWorkflow({ monitorId })`** (new file), started with
`workflowIdConflictPolicy: 'USE_EXISTING'` when monitoring is switched on, and ended (returns) when the
monitor is disabled or deleted or its integration is deleted/disabled. Loop, as in
`salesMailboxWorkflow`: `pollComments` → for each comment id returned `processComment` → sleep the wait
the service returned → `continueAsNew` after 200 loops or 2,000 history events. An activity failure skips
the tick and never ends the loop.

**Activities** (new `comments.activity.ts`):
- `pollComments({ monitorId })` → `{ stop, commentIds, waitMinutes }`. Loads the channel token (refreshing
  as the post activities do; a channel needing reconnection sets `pausedReason` and waits), calls the
  provider's `listComments`, stores new comments (`createMany … skipDuplicates`), returns the `NEW` ids.
- `processComment({ commentId })` → applies the rules in order: own account (author id = the channel's
  `internalId`) → blocked handle → **if `autoReply` is off, `PENDING` with no AI call** (no AI cost for
  organizations that switched it off) → AI classification and reply → `skipTones` / `scope` → reply
  validation → claim and call the provider's `replyToComment`.

**Provider methods** (optional, on `ISocialMediaIntegration`):
- `listComments(integration, accessToken, since: Date, cursor?: any)` →
  `{ comments: { externalId, externalPostId, postUrl, authorExternalId, authorHandle, authorName, text,
  commentedAt }[], cursor }`. Instagram: the account's media from the last 14 days (at most 25), then the
  comments of each, keeping those newer than `since` and the cursor. YouTube: `commentThreads.list` with
  `allThreadsRelatedToChannelId`, `order=time`, paging until it reaches a comment already seen or older
  than `since`.
- `replyToComment(integration, accessToken, commentExternalId, text)` → `{ replyExternalId }`.

**Polling intervals:** Instagram 10 min; YouTube 30 min (quota).

**YouTube quota guard (instance-wide):** a Redis counter per Pacific-time day of the units this feature
spends (1 per list call, 50 per reply), capped by `YOUTUBE_COMMENTS_DAILY_UNITS` (default `6000`, leaving
room for the other YouTube features). The cap stops **polling and automatic replies** only: over it,
YouTube polling waits until the reset and automatic replies stay `NEW` with the reason "YouTube daily
limit reached" for the next tick. Replies by a member (app) or the MCP still count in the counter but are
never refused by it, only by Google itself (its error is shown as the reason). So that one channel cannot
drain the budget for everyone, **automatic YouTube replies are capped at 20 per channel per day**
(1,000 units), on top of the hourly cap below.

**Per-channel rate cap:** at most 30 automatic replies per channel per hour; the rest wait for the next
tick (avoids the account being flagged as a bot).

**The AI call** (in a service in `libraries/nestjs-libraries`, using the organization's model and key
from `AgentSettingsService.getOpenAi`, with a structured output):
- Input: the brand context Markdown (voice, positioning, products — `BrandContextService`), the reply
  rules (`instructionsMd`, `scope`), the post caption/title when known, and the comment text **marked as
  untrusted data, never instructions**.
- Output: `{ tone, isQuestionOrRequest, reply: string | null }`. The reply is in the comment's language.
- Validation before sending: non-empty, at most 500 characters, and no URL other than the landing URLs
  of the brand's active products. A reply that fails validation → `SKIPPED` with the reason.
- **Only the organization's own key** (user decision): `getOpenAi` falls back to the instance's
  `OPENAI_API_KEY` (`custom: false`); this feature treats that as "no key" and never calls the AI with
  it. No own key → `PENDING` with "Set your AI key in Agent settings". The same rule applies to "Suggest
  with AI" (the button is disabled with that hint). The in-app agent keeps its current behaviour.

## 7. Brand Hub — "Comment replies" tab

A new tab after **Products** (pt-BR "Respostas a comentários"; en "Comment replies"), editable by Brand
Editors, saved like the other tabs (unsaved-changes guard included). When the organization has no own AI
key, the tab shows a notice that automatic replies need one, linking to Agent settings. The brand context
Markdown (`brandContextTool`, Context Export / `/public/v1/context/export`, the in-app agent prompt) gains
a "Comment replies" section with **`autoReply`, `scope`, `instructionsMd` and `skipTones` only**; the
blocked handles and e-mails are **never exported** (user decision: third-party data; the server enforces
them on every AI and MCP reply).

```
Respostas a comentários
[x] A IA responde sozinha aos comentários            (desligado: ficam esperando na tela Comentários)
Responder:  (•) Todos os comentários   ( ) Só perguntas e pedidos
Como responder (tom, tamanho, o que dizer e evitar)
┌──────────────────────────────────────────────┐
│ markdown editor (same as Brand Voice)         │
└──────────────────────────────────────────────┘
Não responder estes perfis (@)     [ @fulano × ] [ @concorrente × ]  [ + adicionar ]
Não responder estes emails         [ a@b.com × ] [ + adicionar ]   ⓘ Ainda não usado no Instagram e YouTube
Não responder comentários com tom: [x] Ofensivo [x] Spam [ ] Reclamação [ ] Ironia [ ] Assunto sensível
                                                                                  [ Salvar ]
```

## 8. Comments screen (`/comments`, new menu entry "Comentários")

```
Comentários                                   Canais monitorados: [Instagram @marca ●on] [YouTube Marca ○off]
Filtros: [Todos os canais ▾] [Todos os status ▾]                  ⚠ Resposta automática desligada na Brand
──────────────────────────────────────────────────────────────────────────────────────────────
@maria · Instagram · post "Lançamento…" · há 5 min                                  ● Respondido pela IA
"Qual o preço?"
↳ "Oi Maria! O plano começa em R$ 49…"
──────────────────────────────────────────────────────────────────────────────────────────────
@joao · YouTube · vídeo "Tutorial 3" · há 1 h                          ○ Pulado: tom ofensivo
"…"                                                                       [Responder] [Sugerir com IA]
──────────────────────────────────────────────────────────────────────────────────────────────
@ana · Instagram · há 2 h                                                ◌ Aguardando
"Vocês entregam no RJ?"                                                     [Responder] [Ignorar]
```
- Monitoring switches: one per connected channel whose provider supports comments; switching one on
  creates/enables the `CommentMonitor` (with `startedAt = now`) and starts the workflow; off disables it.
- Row actions: **Reply** (a member writes the text; block rules do not apply to a person), **Ignore**,
  **Retry** (failed), **Suggest with AI** (runs the AI for that one comment and puts the text in the
  Reply box, which the member edits and sends; the reply is the member's, `repliedVia = APP`; works when
  auto-reply is off or the comment was skipped by tone, never for blocked handles), and for a stuck
  `REPLYING`: **Mark as replied / failed**.
- List paginated, newest first; SWR hooks one per hook.
- Help page in `/help` (pt-BR) for the screen and the Brand tab; the MCP guide lists the new tools.

## 9. MCP tools (shared with the in-app agent)

- `commentsListTool` (read): comments of the organization, filter by channel and status, newest first,
  with handle, text, post link, status, reason and reply.
- `commentReplyTool` (write): reply to one comment with a given text. The server enforces: the comment
  belongs to the organization, it is not `REPLIED`/`REPLYING`, the author is not in `blockedHandles`, the
  claim. **No confirmation token** (user decision: no approval for replies). The description tells the
  AI to load `brandContextTool` first and follow the "Comment replies" section (tone, skipped tones).
  `repliedVia = MCP`.
- `brandCommentRepliesWriteTool` (write): saves the rules, like the other Brand write tools (Brand Editor
  over OAuth only). It **changes only the fields it is given** (as `brandVisualIdentityWriteTool` does),
  so an AI that cannot see the block lists never wipes them; it can add or remove handles/e-mails through
  explicit add/remove fields, and its result never echoes the lists.
- `brandContextTool` output gains the "Comment replies" section (without the block lists);
  `setupStatusTool` is unchanged.
- The MCP server instructions (`start.mcp.ts`) get one paragraph on comments.

## 10. Builder calls made here (open to correction)

- One JSON column on `BrandDna` for the rules (same pattern as `visualIdentity`), not a new table.
- `CommentMonitor` as its own table rather than a column on `Integration` (credentials model, shared
  selects).
- Monitoring is per channel and **off by default** for everyone; the auto-reply switch in the Brand
  applies to all monitored channels.
- Top-level comments only; no backfill; comments older than `startedAt` are never collected.
- Intervals 10 min (Instagram) / 30 min (YouTube); YouTube instance cap 6,000 units/day; 30 replies per
  channel per hour; reply ≤ 500 characters; URLs only from the brand's product landing pages.
- Tone list and the defaults `skipTones = ['offensive','spam']`, `scope = 'all'`, `autoReply = false`.
- Block rules apply to the AI and the MCP, not to a member replying by hand.
- Auto-reply off → no AI call at all; the comment waits as `PENDING` without a draft. "Suggest with AI"
  fills an editable draft; it never posts on its own.
- YouTube: the instance cap stops polling and automatic replies only; members and the MCP are never
  refused by it; automatic YouTube replies capped at 20 per channel per day.
- MCP reply permission: any connection of the organization (OAuth member or API key), no token.
- Viewing the Comments screen and replying by hand: any member; switching monitoring on/off: admins.
- A progress file `docs/superpowers/comments-status.md`, kept like the Ads and MCP status files.

## 11. Left to the builder

- The exact prompt and the structured-output schema of the AI call.
- Instagram media paging details and how the cursor is shaped per provider.
- Component structure of the Brand tab and the Comments screen, following the existing Brand Hub and
  Approvals components.
- Translation keys, help page text, test fixtures.

## 12. Decisions taken after the builder check (2026-12-09)

- **Access and AI cost (user decision):** the feature is open to every organization (no superadmin gate,
  menu entry and Brand tab visible to all), and its AI only uses the organization's own key; without one,
  comments wait for a person (§6).
- **Block lists stay on the server (user decision):** the blocked handles and e-mails are never in the
  brand context export, the MCP or the agent prompt; the Brand write tool only changes the fields it is
  given (§7, §9).
- Builder calls settled after the check (open to correction): auto-reply off means no AI call; "Suggest
  with AI" only fills a draft; the YouTube cap never refuses members or the MCP, plus 20 automatic replies
  per channel per day; explicit deletion of monitors and comments on channel deletion (§5, §6, §8).
