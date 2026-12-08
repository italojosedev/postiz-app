# Ads (paid media) — Group C4 (Telegram and in-app alerts) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Ads alert reaches the organization's admins, as an in-app notification and as a Telegram message from the "Postiz Ads" bot (frames #16, #35). The loss alert can be answered from the chat. Each admin links their Telegram from Settings with a `/start` link. Two gaps from earlier groups are closed:
- an expired ad account now raises CONNECTION_EXPIRED;
- an open loss alert no longer shows stale numbers.

**Architecture:**
- **Bot:** a separate bot. User decision 2026-12-07: env `TELEGRAM_ADS_TOKEN` and `TELEGRAM_ADS_BOT_NAME`.
  - It receives updates on a webhook, `POST /ads-hooks/telegram` on the existing unauthenticated `AdsHooksController`.
  - The webhook is registered when the backend boots.
  - The existing `TELEGRAM_TOKEN` bot keeps polling for channel `/connect` and is not touched.
- **Talking to Telegram:** `AdsTelegramClient` is the only file that speaks the Bot API, over plain `fetch`.
- **Linking and buttons:** `AdsTelegramService` owns linking (`AdTelegramLink`) and the updates (`/start`, button presses).
- **Delivery:** `AdsAlertsService` turns an `AdAlert` into one neutral message `{ title, body, buttons }`.
  - It writes that message as an in-app notification (`NotificationService`) and sends it to every linked admin.
  - It runs as the last step of each hour in `adsMetricsWorkflow`, behind `patched('ads-alert-delivery')`.
  - An alert is claimed once through `AdAlert.deliveredAt`.

**Tech Stack:** NestJS, Prisma (`db push`), Temporal (`patched`), Telegram Bot API over plain `fetch` (no new npm package; `node-telegram-bot-api` is NOT used, because its module-level singleton belongs to the other bot), Vite React, Tailwind 3, SWR + `useFetch`, vitest.

**Spec:**
- Read `docs/superpowers/specs/2026-12-04-ads-design.md` §9, the "Telegram" and "Jobs" paragraphs.
- C1 to C3 are on `dev` (`dfe80206`).
- House style is `docs/superpowers/plans/2026-12-07-ads-c3-sales.md`; its rulings C3-11 and C3-12 (loss alert and choice) bind here.
- User decision (2026-12-07): the alerts use a **separate Telegram bot**. A webhook would break the existing bot's `getUpdates` polling (`telegram.provider.ts` `getBotId`), so that bot is left alone.

## Global Constraints

- **Everything from the A, B and C1 to C3 Global Constraints still binds:**
  - CLAUDE.md layers;
  - no raw SQL;
  - one SWR call per hook;
  - no `--color-custom*`;
  - **no new npm packages**;
  - translation keys in `libraries/react-shared-libraries/src/translation/locales/en/translation.json`;
  - money in integer minor units;
  - tests with `npx -y pnpm@10.6.1 exec vitest run --config vitest.config.ts <path>`;
  - the lint gate: `tsc --noEmit -p <project>` + prettier.
- **Secrets:**
  - `TELEGRAM_ADS_TOKEN`, the webhook secret and a `/start` code are **never** logged, returned, or put in an error message.
  - The token appears only inside `AdsTelegramClient`.
- **Webhook-invoked code never throws:**
  - `POST /ads-hooks/telegram` and everything below it catch, log, and answer `200 { received: boolean }`.
  - A Telegram call that fails is logged and skipped; it never fails an alert check, the delivery step, or the hourly loop.
- **No bot, no Telegram:** with `TELEGRAM_ADS_TOKEN` or `TELEGRAM_ADS_BOT_NAME` unset, nothing calls Telegram. The Settings section is hidden, and in-app notifications still go out.
- **Generic code never names a platform or a gateway.** Platform names come from `AdsProvider.name` (through `AdsProviderManager`).
- **Orchestrator:**
  - `adsMetricsWorkflow` gains one step guarded by `patched('ads-alert-delivery')`, after the `ads-losing-money` step.
  - Existing activity signatures and the existing `proxyActivities` group stay as they are.
  - The new activity joins the first group (1 minute, 3 attempts).
- **Telegram calls** are `fetch` to `https://api.telegram.org/bot<token>/<method>` with a JSON body; specs stub them with `vi.stubGlobal('fetch', fetchMock)`. Real QA waits for the bot.
- **Visual source:**
  - Doop canvas `qgnn0tOIMN`, page `1NcZxoESI9`: #16 `-rmheDtRYE` (loss alert) and #35 `oQbJ5bATPw` (limit and failure alerts).
  - Read them with the Doop MCP (`get_frame`, agent_name `"Claude"`), read-only.
  - The message copy is fixed in C4-6 below.
- **Commits:** commit after each task, with the message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Each task updates `docs/superpowers/ads-status.md`: the C4 task table, "Checks still to do", and the known open items.

## Review Focus

1. **A forged webhook call.** The `X-Telegram-Bot-Api-Secret-Token` header is missing or wrong, or the body is not an update. Answer `200 { received: false }`, change nothing, never throw (Task 2 test `a call without the secret is ignored`).
2. **A button pressed by the wrong person, or twice.** This covers a chat linked to nobody, a user who does not administer the organization, an alert already chosen, and two admins pressing at once. Exactly one choice is stored. The others get the "Already chosen" answer naming who chose, and nothing throws (Task 5 tests).
3. **A `/start` code that is reused, expired, unknown, or sent from a group.** Nothing is linked and the chat gets the C4-4 refusal (Task 2 tests).
4. **Telegram is down, or an admin blocked the bot.**
   - The in-app notification is still written and the alert is still marked delivered.
   - A 403 "blocked" unlinks that chat, while the other admins still get the message.
   - The hourly loop never fails (Task 4 tests `telegram failing still writes the notification`, `a blocked chat is unlinked`).
5. **The same alert reaching delivery twice** (an activity retry, or two workers). Each admin gets one message, through the claim on `deliveredAt` (Task 4 test `an alert is delivered once`).

## Rulings in this plan (spec gaps decided here, open to correction)

- **C4-1 The bot:**
  - **Env:** `TELEGRAM_ADS_TOKEN` (from @BotFather) and `TELEGRAM_ADS_BOT_NAME` (its username, without `@`). Both are added to `.env.example`.
  - **Webhook secret:** `sha256(TELEGRAM_ADS_TOKEN)` in hex, first 48 characters, so there is no third env. It is sent as `secret_token` and checked against the `X-Telegram-Bot-Api-Secret-Token` header with a constant-time compare.
  - **Registration:** on backend boot, `setWebhook` with:
    - `url`: `${NEXT_PUBLIC_BACKEND_URL}/ads-hooks/telegram`;
    - `allowed_updates`: `['message', 'callback_query']`;
    - `drop_pending_updates`: `false`.

    A failure is logged and boot continues.
- **C4-2 One link per user:**
  - **Model:** `AdTelegramLink { userId @unique, chatId String? @unique, chatName String?, code String? @unique, codeExpiresAt DateTime?, linkedAt DateTime? }`. It is a new table, and `User` is not changed.
  - **Linking:**
    - A new link request replaces the code. The code is `makeId(32)` and lives 15 minutes.
    - `/start <code>` in a **private** chat sets `chatId` and `chatName` (the Telegram first name) and clears the code.
    - A chat already linked to another user moves to the new user.
- **C4-3 Who receives:**
  - Every user with a link whose membership in the alert's organization is `role in (ADMIN, SUPERADMIN)`, not disabled, in a non-deleted organization. This is the rule of `AdsRepository.adminOrgs`.
  - The in-app notification goes to the organization, which is how `NotificationService` works.
- **C4-4 Chat replies.** Messages are English only: the server has no translation layer for bots.
  - `/start <valid code>`: "Connected. Postiz will send the ads alerts of the organizations you administer here."
  - `/start` with a bad, used or expired code, or from a group: "This link has expired. Open Settings in Postiz and connect Telegram again."
  - Any other message: "This bot only sends ads alerts. Manage them in Postiz."
- **C4-5 What is delivered:**
  - **Which alerts:** every `AdAlert` with `deliveredAt = null`, `choice = null` and `createdAt ≥ now − 24 h`. Older ones are marked delivered without sending, so a deploy never floods chats.
  - **Claim:** each alert is claimed with `updateMany where { id, deliveredAt: null }` before sending.
  - **In-app:** written with `inAppNotification(orgId, title, text, false, false, 'info')`. The text is `"{{title}}: {{name}}. {{firstUrl}}"`: only the alert title, the campaign, account or organization name and the link, with no spend, revenue, ROAS, percent or limit amount, for example `Campaign losing money: Summer Sale. https://…/ads/<campaignId>` (user decision 2026-12-08: no money in-app; notifications are org-wide and on the public API). The name is left out when the title already carries it (TURN_OFF_FAILED), and LIMIT_WARNING uses the title "Spending limit warning" because its chat title carries the percent. Telegram, which reaches linked admins only, keeps the full text.
- **C4-6 The messages.** The title is bold, followed by a blank line and the body; names are HTML-escaped. Money is shown with `Intl.NumberFormat('en-US', { style: 'currency', currency })`, and ROAS is floored to one decimal like the screens. The bodies leave out the times the frames show, because Telegram shows the message time.

  | Kind | Title | Body | Buttons |
  |---|---|---|---|
  | LOSING_MONEY | Campaign losing money | `<b>{{campaign}}</b> of {{org}} has had ROAS below 1.0 for the last 48 hours.\n\nSpent <b>{{spent}}</b> · Back <b>{{back}}</b> · ROAS <b>{{roas}}</b>\nMade by {{madeBy}}, running on {{platforms}}.\n\nTurn it off?` | `Turn off only` (action T), `Keep running` (action K), `Open in Postiz` (url `/ads/{{id}}`) |
  | LIMIT_WARNING | {{percent}}% of the limit used | `<b>{{org}}</b> has spent {{spent}} of its {{limit}} for {{month}}. {{left}} is left, and its campaigns use {{daily}} a day.` (the daily clause only when `data.dailyCents` exists) | `Open spending limits` (url `/ads/limits`) |
  | LIMIT_REACHED | Spending limit reached | `<b>{{org}}</b> reached its {{limit}} for {{month}}. Postiz turned off {{n}} campaign (1) or {{n}} campaigns (more). They come back on the 1st, or when an admin raises the limit.` | `Raise the limit in Postiz` (url `/ads/limits`), `See what ran` (url `/ads`) |
  | TURN_OFF_FAILED | {{campaign}} is still on at {{platform}} | `<b>{{campaign}}</b> of {{org}} is off in Postiz, but {{platform}} refused to turn it off, so it may still be spending there. Postiz tries again every hour.` | `Try again` (action R), `Open in Postiz` (url `/ads/{{id}}`) |
  | CONNECTION_EXPIRED | {{platform}} needs to be connected again | `The access of Postiz to the {{platform}} account <b>{{account}}</b> of {{org}} expired. Postiz cannot read its spend or turn its campaigns off until it is connected again.` | `Reconnect in Postiz` (url `/ads/connections`) |

  - URLs are `${FRONTEND_URL}<path>`.
  - `{{madeBy}}` is "the AI agent" when `createdByAi`, otherwise the creator's name, otherwise "a person".
  - `{{platforms}}` are the `AdsProvider.name`s of the campaign's deployments, joined with ", " and " and ".
  - `{{month}}` is the English month name of the alert's month.
  - "Turn off and propose V2" (#16) is C5 and is not shown.
- **C4-7 Buttons:**
  - `callback_data` is `ad:<alertId>:<K|T|R>`.
  - **Who may press:** a press from a chat linked to nobody answers "Connect this Telegram in Postiz Settings first."
  - **K / T** go through `AdsRoasService.choose(userId, campaignId, 'KEEP' | 'TURN_OFF')` (C3-12), which checks the admin and records the choice.
    - **Success:** the pressed message's keyboard is removed (`editMessageReplyMarkup`). A new message `{{name}} chose “Keep running”.` (or “Turn off only”) is sent to that chat; the alert text is never re-rendered, because a callback carries only its plain text. The answer is "Done".
    - **`NO_ALERT`:** the answer is "Already chosen by {{name}}." when the alert has a `choiceById` user; otherwise it is "This alert is closed."
  - **R:** checks the admin like `AdsService.get`, then calls `AdsSyncService.request(campaignId)`. The answer is "Trying again now."
  - **Errors:** a user who is not an admin, or any error, answers "You cannot change this campaign." and is logged.
  - Only the pressed message is edited; the copies other admins received keep their buttons.
- **C4-8 CONNECTION_EXPIRED:**
  - **When:** `AdsAccountsService.markExpired` writes the alert only when its `updateMany` changed a row, which is the CONNECTED → EXPIRED transition.
  - **Key:** `connection-expired:<accountId>:<expiredAt ISO>`.
  - **Data:** `{ platform, accountName }`; `adCampaignId` is null.
  - The frontend reads no alert kind it does not know, so nothing on screen changes.
- **C4-9 The loss alert stays current (C3 open item).** On each hourly `AdsRoasService.check`, an open LOSING_MONEY alert (no choice) is handled by the state of its campaign:
  - **ACTIVE and still losing:** its `data` is replaced with this window's numbers.
  - **ACTIVE and no longer losing:** it is closed with `choice: 'RECOVERED'`, `choiceById: null`.
  - **No longer ACTIVE:** it is closed with `choice: 'OFF'`. When the organization has no connected sales source any more, every open loss alert of it is closed with `'OFF'` (C3-15 stops the alert). These closes run before `check`'s early returns.

  A closed alert silences the next one for 48 hours, like a person's choice (C3-11). The banner already hides when `choice` is set.
- **C4-10 LIMIT_WARNING data** gains `dailyCents` (`view.activeDailyCents`) when it is written. Rows written before have no such field, and C4-6 handles that.
- **C4-11 Settings** (no frame; copy decided here):
  - **Where:** a "Telegram alerts" section in Settings → Global, after Email notifications, shown only when `GET /ads/telegram` says `enabled`.
  - **Not linked:**
    - Text: "Get the ads alerts of the organizations you administer in Telegram, and answer them from the chat."
    - Button: "Connect Telegram". It opens the link in a new tab.
  - **Waiting:**
    - Text: "Open Telegram and press Start. The link works for 15 minutes."
    - It polls every 3 s until linked or 15 minutes pass.
  - **Linked:** "Connected as {{name}}" with a "Disconnect" button.
  - **API:**
    - `GET /ads/telegram` → `{ enabled: boolean; linked: boolean; name: string | null }`.
    - `POST /ads/telegram/link` → `{ url: string }`, or 400 `{ reason: 'DISABLED' }` when the bot is not configured.
    - `DELETE /ads/telegram` → `{ ok: true }`.

## File Structure

- **Schema and data access:**
  - Modify `libraries/nestjs-libraries/src/database/prisma/schema.prisma`:
    - `AdAlertKind` gains `CONNECTION_EXPIRED`;
    - `AdAlert` gains `deliveredAt DateTime?` and `@@index([deliveredAt, createdAt])`;
    - the new `AdTelegramLink`.
  - Create `libraries/nestjs-libraries/src/database/prisma/ads/ads.telegram.repository.ts` (+ spec).
  - Modify `ads.repository.ts`: undelivered alerts, claim, close, data refresh, and the organization's linked admins.
- **Telegram:**
  - Create `libraries/nestjs-libraries/src/ads/telegram/ads.telegram.client.ts` (+ spec).
  - Create `libraries/nestjs-libraries/src/database/prisma/ads/ads.telegram.service.ts` (+ spec): linking and updates.
  - Create `libraries/nestjs-libraries/src/ads/telegram/ads.telegram.register.ts`: registration on boot.
- **Delivery:** create `libraries/nestjs-libraries/src/database/prisma/ads/ads.alerts.service.ts` (+ spec).
- **Alert writers:** modify `ads.roas.service.ts` (C4-9), `ads.limit.service.ts` (C4-10), `ads.accounts.service.ts` (C4-8) and `database.module.ts`.
- **Backend:**
  - Create `apps/backend/src/api/routes/ads.telegram.controller.ts` (authenticated, `/ads/telegram`, registered before `AdsController`).
  - Modify `apps/backend/src/api/routes/ads.hooks.controller.ts` (`POST /telegram`), `apps/backend/src/api/api.module.ts` and `.env.example`.
- **Orchestrator:** modify `apps/orchestrator/src/activities/ads.activity.ts` (`adDeliverAlerts`) and `apps/orchestrator/src/workflows/ads.metrics.workflow.ts` (the patched step).
- **Frontend:**
  - Create `apps/frontend/src/components/settings/telegram-alerts.component.tsx` (+ spec).
  - Modify `apps/frontend/src/components/settings/global.settings.tsx` and the translations.

---

### Task 1: Data model, the Telegram client and the link repository

**Files:** Modify `schema.prisma`, `database.module.ts`, `.env.example`; create `ads/telegram/ads.telegram.client.ts` + spec and `ads.telegram.repository.ts` + spec.

**Interfaces:**
- Prisma (additive):
  ```prisma
  model AdTelegramLink {
    id            String    @id @default(uuid())
    userId        String    @unique
    chatId        String?   @unique
    chatName      String?
    code          String?   @unique
    codeExpiresAt DateTime?
    linkedAt      DateTime?
    createdAt     DateTime  @default(now())
    updatedAt     DateTime  @updatedAt
    user          User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  }
  // AdAlertKind gains CONNECTION_EXPIRED; AdAlert gains deliveredAt DateTime? and @@index([deliveredAt, createdAt])
  ```
- **`AdsTelegramClient`** (`@Injectable`):
  - `enabled(): boolean` — both envs are set.
  - `botName(): string`.
  - `webhookSecret(): string` (C4-1).
  - `send(chatId: string, html: string, buttons: AdsTelegramButton[][]): Promise<AdsTelegramSent>`.
  - `closeButtons(chatId: string, messageId: number): Promise<AdsTelegramSent>` — `editMessageReplyMarkup` with an empty keyboard.
  - `answer(callbackId: string, text: string): Promise<AdsTelegramSent>`.
  - `register(url: string): Promise<AdsTelegramSent>` — `setWebhook` per C4-1.
  - Types:
    - `type AdsTelegramButton = { label: string; url: string } | { label: string; data: string }`;
    - `type AdsTelegramSent = { ok: true } | { ok: false; blocked: boolean }`. `blocked` is true for HTTP 403.
  - It never throws: a network error is `{ ok: false, blocked: false }`, logged without the token.
- **`AdsTelegramRepository`:**
  - `newCode(userId, code, expiresAt)`;
  - `byCode(code)`, which returns the link only when the code has not expired;
  - `link(userId, chatId, chatName)`, which clears the chat from any other user first, in one `$transaction`;
  - `byChat(chatId)` → `{ userId, user: { name } } | null`;
  - `status(userId)` → `{ linked, name }`;
  - `unlink(userId)` and `unlinkChat(chatId)`.

  Every read uses a `select`.

- [ ] **Step 1: Failing tests:**
  - `send posts the html and the keyboard` (asserts the URL `…/bot<token>/sendMessage`, `parse_mode: 'HTML'`, and `inline_keyboard` with `url` / `callback_data`);
  - `a 403 is blocked`;
  - `a network error is a failed send, not a throw`;
  - `the token never appears in a log` (spy on `Logger.prototype.error`);
  - `disabled without both envs`;
  - `a code works once and expires after 15 minutes`;
  - `linking a chat takes it from another user`.
- [ ] **Step 2-4: FAIL → implement → PASS.** `prisma-db-push` against the local DB.
- [ ] **Step 5: Commit** `feat: store Telegram links and talk to the ads bot`.

### Task 2: Linking from Settings and the webhook

**Files:** Create `ads.telegram.service.ts` + spec, `ads/telegram/ads.telegram.register.ts`, `apps/backend/src/api/routes/ads.telegram.controller.ts`; modify `ads.hooks.controller.ts`, `api.module.ts`.

**Interfaces:**
- **`AdsTelegramService`:**
  - `status(userId)` → `{ enabled, linked, name }`.
  - `link(userId)` → `{ url: \`https://t.me/${botName}?start=${code}\` } | { reason: 'DISABLED' }`.
  - `unlink(userId)`.
  - `update(body: unknown, secret: string | undefined): Promise<{ received: boolean }>` — it checks the secret (C4-1), then routes:
    - `message` → `/start` (C4-2, C4-4);
    - `callback_query` → `this._onButton` (a stub in Task 2; Task 5 fills it in).
- **`AdsTelegramRegister`:** an `OnModuleInit` provider that calls `register` when `enabled()`, added to the backend `api.module.ts` providers only (never the orchestrator).
- **Routes:**
  - `GET /ads/telegram`, `POST /ads/telegram/link` and `DELETE /ads/telegram`, on `AdsTelegramController` (authenticated, listed before `AdsController`).
  - `POST /ads-hooks/telegram` on `AdsHooksController`, `@HttpCode(200)`. It reads the header `x-telegram-bot-api-secret-token`, reduced to its first string like the other hooks.

- [ ] **Step 1: Failing tests:**
  - `a call without the secret is ignored` (Review Focus 1);
  - `start with a valid code links the private chat and replies`;
  - `a used, expired or unknown code is refused` (Review Focus 3);
  - `a group chat is refused`;
  - `another message gets the help reply`;
  - `link is refused when the bot is not configured`;
  - `status says the linked name`;
  - `the controller never throws on a malformed body`.
- [ ] **Step 2-4: FAIL → implement → PASS.**
- [ ] **Step 5: Commit** `feat: link a Telegram chat to the ads bot`.

### Task 3: Alerts that stay current, and the expired connection

**Files:** Modify `ads.roas.service.ts` (+ spec), `ads.limit.service.ts` (+ spec), `ads.accounts.service.ts` (+ spec), `ads.repository.ts`, `ads.accounts.repository.ts`.

**Interfaces:**
- **`AdsRepository`:**
  - `openLosingMoney(orgId)` → `{ id, adCampaignId, campaignStatus }[]`;
  - `refreshAlert(id, data)`, which updates only while `choice` is null;
  - `closeAlert(id, choice: 'RECOVERED' | 'OFF')`, which is `updateMany where { id, choice: null }` with `choiceAt` now and `choiceById` null.
- **`AdsAccountsRepository.markExpired`** returns the `updateMany` result unchanged. `AdsAccountsService.markExpired(accountId)` reads the account (platform, name, organizationId, expiredAt) and writes CONNECTION_EXPIRED when `count > 0` (C4-8). It keeps its call sites and return value.
- **`AdsLimitService`:** the LIMIT_WARNING data gains `dailyCents` (C4-10).

- [ ] **Step 1: Failing tests:**
  - `an open loss alert takes the new numbers` (two hourly checks, the second with more spend → the same alert row with the new `spentCents`);
  - `a recovered campaign closes its alert` (choice RECOVERED, banner `losingMoney` null);
  - `a paused campaign closes its alert` (choice OFF);
  - `a closed alert silences the next one for 48 hours`;
  - `an expired account raises one alert` (the second `markExpired` → still one row);
  - `the limit warning carries the daily spend`.
- [ ] **Step 2-4: FAIL → implement → PASS** (+ every `database/prisma/ads/**` spec).
- [ ] **Step 5: Commit** `feat: keep the loss alert current and raise the expired connection alert`.

### Task 4: Delivering alerts in the app and on Telegram

**Files:** Create `ads.alerts.service.ts` + spec; modify `ads.repository.ts`, `database.module.ts`, `apps/orchestrator/src/activities/ads.activity.ts`, `apps/orchestrator/src/workflows/ads.metrics.workflow.ts`.

**Interfaces:**
- **`AdsRepository`:**
  - `undeliveredAlerts(since: Date)` → the alerts with the fields C4-6 needs: org name and `adsCurrency`; the campaign name, `createdByAi`, creator name and platforms. It uses a `select`.
  - `claimAlert(id)` → boolean.
  - `staleAlerts(before: Date)` → the count marked delivered without sending (C4-5).
  - `linkedAdmins(orgId)` → `{ userId, chatId }[]` (C4-3).
- **`AdsAlertsService`:**
  - `message(alert)` → `{ title: string; body: string; buttons: AdsTelegramButton[][] }`, with C4-6 verbatim.
  - `deliver(): Promise<{ delivered: number }>` — for each claimed alert:
    - write `inAppNotification`;
    - `send` to every linked admin;
    - on `blocked`, call `unlinkChat`;
    - log and continue on any error.
- **Orchestrator:**
  - `AdsActivity.adDeliverAlerts(): Promise<void>` catches, logs and never throws. It is added to the first `proxyActivities` group.
  - In `hour()`, after the loss step:
    ```ts
    if (patched('ads-alert-delivery')) {
      try { await adDeliverAlerts(); } catch (err) { /* delivered next hour */ }
    }
    ```

- [ ] **Step 1: Failing tests:**
  - `each kind reads like the frames` (one test per C4-6 row: title, body and buttons);
  - `an alert is delivered once` (two `deliver()` calls → one send per admin; Review Focus 5);
  - `only admins with a link receive it`;
  - `telegram failing still writes the notification` (Review Focus 4);
  - `a blocked chat is unlinked`;
  - `alerts older than 24 hours are not sent`;
  - `a chosen alert is not sent`;
  - `no bot, only the in-app notification`;
  - `names are escaped` (`<b>` in a campaign name arrives as `&lt;b&gt;`).
- [ ] **Step 2-4: FAIL → implement → PASS.** The workflow has no harness; add "run the orchestrator and watch one alert arrive" to Checks still to do.
- [ ] **Step 5: Commit** `feat: deliver ads alerts in the app and on Telegram`.

### Task 5: Answering from the chat

**Files:** Modify `ads.telegram.service.ts` (+ spec), `ads.repository.ts`.

**Interfaces:**
- **Consumes:**
  - `AdsRoasService.choose` (C3-12);
  - `AdsService.get(userId, campaignId)` (throws when the user is not an admin);
  - `AdsSyncService.request(campaignId)`;
  - the Task 1 and Task 4 reads.
- **Produces:** `AdsRepository.alertForButton(id)` → `{ id, kind, adCampaignId, choice, chooser: { name } | null } | null`, with a `select`.
- `_onButton(query)` follows C4-7. It always answers the callback query, even on errors.

- [ ] **Step 1: Failing tests:**
  - `keep running from the chat records the choice, closes the buttons and says who chose`;
  - `turn off only pauses the campaign` (status PAUSED, choice TURN_OFF by the linked user);
  - `a second press says who chose` (Review Focus 2);
  - `two admins at once, one choice`;
  - `a chat linked to nobody is told to connect`;
  - `a non-admin cannot change the campaign`;
  - `try again asks for a sync`;
  - `bad callback data is answered and ignored`.
- [ ] **Step 2-4: FAIL → implement → PASS.**
- [ ] **Step 5: Commit** `feat: answer ads alerts from Telegram`.

### Task 6: Telegram alerts in Settings (frontend)

**Files:** Create `apps/frontend/src/components/settings/telegram-alerts.component.tsx` + spec; modify `global.settings.tsx` and the translations.

**Interfaces:**
- **Hook:** `useAdsTelegram(waiting: boolean)` is one SWR call with key `ads-telegram`. It uses `refreshInterval: waiting ? 3000 : 0`, following `useEmailNotifications`.
- **Behaviour (C4-11):**
  - **Connect:** calls `POST /ads/telegram/link`, opens the URL with `window.open(url, '_blank')`, and enters waiting for 15 minutes.
  - **Disconnect:** calls `DELETE`, then `mutate`.
  - **Errors:** use the existing toaster.

- [ ] **Step 1: Failing tests:**
  - `hidden when the bot is not configured`;
  - `connect opens the bot link and waits`;
  - `shows the linked name`;
  - `disconnect unlinks`.
- [ ] **Step 2-4: FAIL → implement → PASS.** Run every `components/settings/**` spec.
- [ ] **Step 5: Commit** `feat: connect Telegram for ads alerts in Settings`.
