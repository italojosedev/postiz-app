# Sales — Group B Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Sales module's group B, which is e-mail outreach that a person still approves:
- the organization connects its own mailboxes (SMTP/IMAP);
- it writes sequences and enrolls deals in them;
- each due e-mail waits in an Outbox until a person approves it;
- approved e-mails go out within each mailbox's daily cap;
- replies are read back, matched to deals and classified, and an opt-out reply suppresses the contact;
- Engagement and "Ready for a call" start working;
- a free Google Maps scraper can be used where the instance offers it;
- companies can be found by CNAE and city through CNPJ APIs, free or paid, which each organization connects with its own keys;
- an admin can permanently erase personal data (LGPD) from a page reached only by link.

**Architecture:** B extends the group A module and does not grow A's two large services.
- **Services:** the new code lives in new services next to A's, in `libraries/nestjs-libraries/src/database/prisma/sales/`:
  - `sales.mailbox.service.ts`
  - `sales.sequence.service.ts`
  - `sales.outbox.service.ts`
  - `sales.reply.service.ts`
  - one `sales.outreach.repository.ts`, which they share
- **Mail channels:** they plug in through a decorator registry, `libraries/nestjs-libraries/src/sales-channels/`, which copies `prospect-sources`. B has one channel, `SmtpImapChannel`. C adds WhatsApp to the same interface.
- **Scraper:** it is a new `prospect-sources` provider with its own search workflow, so A's search workflow is not touched.
- **CNPJ search:** three new `prospect-sources` providers: CNPJá, Casa dos Dados and CNPJ.ws.
  - They run through A's search workflow, which is unchanged.
  - IBGE's public API supplies the city and CNAE lists.
  - BrasilAPI, with minhareceita.org as a fallback, fills in contacts.
- **Privacy:** `sales.privacy.service.ts` erases personal data. Large erasures run in their own workflow.
- **Workflows:** four new Temporal workflows. The privacy erasure is the fourth; the other three are:
  - one per enrollment;
  - one per mailbox, which sends and reads replies;
  - one for scraper searches.
- **Frontend:** new tabs under `/sales`.

**Tech Stack:** NestJS, Prisma (PostgreSQL, `db push`), Temporal (`nestjs-temporal-core`), nodemailer (already a dependency), and three new backend dependencies: `imapflow`, `mailparser` and `csv-parse`. The frontend is Vite React with Tailwind 3 and SWR via `useFetch`. Tests use vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-sales-design.md`. The relevant sections are:
- §6.1 sources, and §12.2, which the user decided: CNPJ APIs, not the Receita dump
- §6.3 scraper
- §7 Engagement
- §8 S#9 and S#11–S#14
- §10 "B adds"
- §11.2 behaviour
- §13 builder calls

Read the spec and the group A plan (`docs/superpowers/plans/2026-12-06-sales-group-a.md`) before starting a task. Every Global Constraint of plan A still holds unless this plan says otherwise.

## Global Constraints

- **Group A's constraints apply.** That covers layering, Prisma only, additive schema, org scope, `adminOnly(org)`, `select: { id: true }` on credential models, constants at the top of the owning service, translations as `t('sales_<key>', 'English')`, native frontend components and the commit trailer.
- **A's orchestrator files are frozen.**
  - B never edits these:
    - `sales.prospect.search.workflow.ts`
    - `sales.win.back.sweep.workflow.ts`
    - the parameters of any existing `SalesTasksActivity` method
  - B adds:
    - new methods to `SalesTasksActivity`;
    - new workflow files, exported from `workflows/index.ts`.
  - Each activity takes a single object of ids, as in A.
- **Nothing is sent without a person.**
  - **Approval:** an e-mail leaves Postiz only from a `SalesOutboxMessage` in `APPROVED` with an `approvedById`.
  - **Checks again at send time:**
    - suppression of the e-mail and the domain;
    - the mailbox status and cap;
    - the enrollment status;
    - variables still missing.
  - **No tracking pixel:** e-mails are `text/plain` only.
  - **Footer:** every e-mail ends with a fixed footer that the sequence text cannot remove. It holds the origin sentence and the unsubscribe link, in the sequence's `locale`.
    - pt: `Encontramos sua empresa em {source}. Não quer mais receber? Responda SAIR ou acesse {unsubscribeUrl}`
    - en: `We found your business on {source}. Don't want these e-mails? Reply STOP or visit {unsubscribeUrl}`
    - `{source}` comes from the company's `source`:
      - `google` and `scraper` → "Google Maps"
      - `cnpj` → "Receita Federal (CNPJ)"
      - `csv` → the import's origin text
      - `manual` → "indicação" in pt, "a referral" in en
  - **Headers:** every e-mail carries `List-Unsubscribe: <{backendUnsub}>, <mailto:{mailbox}?subject=unsubscribe>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`.
- **Mailbox credentials:**
  - **Storage:** the SMTP/IMAP settings and the app password are one JSON string, encrypted with `AuthService.fixedEncryption`. They are never returned to the frontend; the view shows only hosts, ports and the address.
  - **Writes:** repository writes on `SalesMailbox` use `select: { id: true }`.
  - **SSRF:** SMTP and IMAP connect to a host the user typed, so the host is resolved first with `dns.lookup(host, { all: true })`. Any address rejected by `isBlockedIp` from `libraries/nestjs-libraries/src/dtos/webhooks/webhook.url.validator.ts` refuses the connection with "This server is not reachable." Otherwise the connection goes to the resolved IP, with `servername: host` for TLS. This applies to nodemailer and imapflow alike. A spec proves that `127.0.0.1` and `169.254.169.254` are refused.
- **Public endpoints:**
  - **Click:** `GET /public/sales/c/:messageId/:index` redirects only to a URL stored in that message's `links`. Anything else gets 404, so it is never an open redirect.
  - **Unsubscribe:** `POST /public/sales/u/:messageId` suppresses the recipient. The token is the message's UUID.
  - **Neither throws:**
    - an unknown id answers 404;
    - an internal failure is logged, and the unsubscribe still answers 200 when the suppression was written.
- **External data APIs (Task 11):**
  - Every call goes through `getSsrfSafeFetch()` to a fixed host, with a 10 s timeout.
  - Organization keys are stored and hidden exactly like the Google key.
  - No partner data (`company.partners`, `quadro_societario`, `qsa`) is ever read or stored, as in A.
  - The Casa dos Dados keyless "public" search is not used, because its own docs say every request needs a key. Base dos Dados on BigQuery is not used in B either, because it needs a Google Cloud service account per organization.
- **Privacy page:** `/sales/privacy` is reached only by its link. It is never in `SalesNav`. Erasure never deletes the opt-out list, which keeps only hashes and masked hints.
- **Orchestrator time:** due times, sending windows and caps are computed in activities, never in workflow code. Workflow code uses only `sleep`, `condition`, signals and `continueAsNew`.
- **Constants** live at the top of the owning service.
  - `sales.mailbox.service.ts`:
    - `MAILBOX_CAP_DEFAULT = 30`
    - `MAILBOX_CAP_MAX = 50`
    - `BOUNCE_PAUSE_RATE = 0.02`
    - `BOUNCE_PAUSE_MIN = 2`
    - `SEND_WINDOW = { startHour: 8, endHour: 18, weekdays: [1,2,3,4,5] }`
    - `SEND_GAP_SECONDS = { min: 60, max: 180 }`
    - `REPLY_POLL_MINUTES = 5`
    - `DKIM_SELECTORS = ['google','default','selector1','selector2','k1','s1','s2','mail','dkim']`
  - `sales.sequence.service.ts`:
    - `SEQUENCE_MAX_STEPS = 7`
    - `FIRST_EMAIL_MAX_WORDS = 80`
    - `SEQUENCE_VARIABLES = ['first_name','name','company','city','rating','reviews','website','sender_name','sender_company']`
  - `sales.reply.service.ts`:
    - `OPT_OUT_WORDS`, the spec's list verbatim plus the frame's: `['sair','remover','me remova','descadastrar','não tenho interesse','nao tenho interesse','stop','unsubscribe']`
    - `OUT_OF_OFFICE_WORDS = ['ausente','férias','ferias','out of office','automatic reply','resposta automática','resposta automatica']`
    - `ENGAGEMENT_POINTS = { REPLY: 30, INTERESTED: 30, CLICK: 10, MEETING: 40 }`
    - `ENGAGEMENT_DECAY_MONTHLY = 0.4`
- **Doop frames:** canvas `qgnn0tOIMN`, page `FLVImgrnc2`.
  - Desktop:
    - 9 Sources and settings `Z3wkTTOd8q` (the scraper card)
    - 11 Mailboxes `XlCCNKPTb1`
    - 12 Sequence editor `A2fwu7HvRe`
    - 13 Outbox `3lLeDJPsgE`
    - 14 Replies `gkTESJ_gyy`
  - Mobile:
    - 28 Outbox `XW70KWGkJN`
    - 29 Replies `kmjWrWcYF5`
  - New for CNPJ search and privacy:
    - 30 Search by CNAE and city `t6TfIiNE3f`
    - 31 CNPJ sources `xAiLXVJnk3`
    - 32 Privacy (LGPD) `KTcibVYije`
  - Mailboxes and sequences on mobile show "Mailboxes and sequences are set up on a computer." and nothing else, the same pattern as A's mobile CSV import.
  - When a frame disagrees with the spec or this plan, the spec and this plan win. Layout and copy still come from the frames. Known cases:
    - **S#11 "Domain 9 months old":** domain age is not measured in B, so the line is dropped.
    - **S#11 "queued messages moved to the other two mailboxes":** a paused mailbox keeps its approved messages, shown as held with "Mailbox paused". The copy reads "Its approved messages wait until you resume it."
    - **S#12 `{{days_since_post}}`:** this variable is not offered, because Postiz cannot measure it (§13).
    - **S#12 WhatsApp step:** shown only as the disabled "Group C" row; the API refuses `WHATSAPP` steps in B.
    - **S#14 "Not an opt-out, undo":** exists only as Task 9's admin action, and only if the user keeps it (see the hand-off note).
- **Tests:**
  - Add the glob `libraries/nestjs-libraries/src/sales-channels/**/*.spec.ts` to `vitest.config.ts`.
  - No spec opens a real SMTP, IMAP or DNS connection, or calls the scraper. Stub them with `vi.spyOn` on the channel or provider instance, or `vi.mock('node:dns/promises')`.
  - DB specs use `DATABASE_URL` as in A.
- **Rollout:** B rides on A's `salesEnabled` flag. Spec §12.4 asks for a legal review before B goes to production for every organization; that is a release decision, not a code gate.

## Review Focus

1. **The same e-mail twice.** A Temporal retry, two approvals at once, or a mailbox workflow restarted mid-send must never send a message twice.
   - Before the SMTP call, the send claims the message with `updateMany({ where: { id, status: 'APPROVED' } })` → `SENDING`. A claim that changes 0 rows sends nothing.
   - After the SMTP call answers, the message moves `SENDING` → `SENT`.
   - A `SENDING` older than 10 minutes may or may not have left. It is never resent: it becomes `FAILED` with "Not sure it was sent; check the mailbox's Sent folder." (Tasks 1, 6)
2. **An opt-out that races a send.** A contact replies "sair" while their next message is APPROVED. The reply suppresses the contact and moves every unsent message of theirs to BLOCKED in one transaction. The send-time check reads the suppression list again, so no e-mail goes to a suppressed address even if approval came first. (Tasks 6, 7)
3. **A mailbox that turns bad mid-day.** The app password is revoked, the SMTP server answers 5xx, or bounces pass 2% with at least 2 bounces. The mailbox goes PAUSED or INVALID with the reason, its approved messages stay held with "Mailbox paused", and nothing is retried in a loop. (Tasks 3, 6, 7)
4. **A reply that matches nothing or matches wrongly.** A forwarded e-mail from a new address, an auto-reply, a bounce (DSN) or a reply to an old thread. Matching uses `In-Reply-To`/`References` against stored `messageId`s first, then the sender's normalized e-mail against contacts with an active enrollment. Otherwise it is "Not matched". Auto-replies never move a deal or stop a sequence; bounces do stop it. (Task 7)
5. **Local time.** A mailbox in `America/Sao_Paulo` sends only 08:00–18:00 on weekdays, local time. Its cap resets at local midnight, not UTC midnight. A held message's "goes out tomorrow at 08:00" is computed in that zone. (Tasks 3, 6)

---

### Task 1: Schema B and the outreach repository

**Files:**
- Modify: `libraries/nestjs-libraries/src/database/prisma/schema.prisma`, `database.module.ts`, `sales/test/sales.fixture.ts`
- Create: `sales/sales.outreach.repository.ts`, `sales/sales.outreach.repository.spec.ts`

**Interfaces:** spec §10 "B adds", finalized as follows.
- **Enums:**
  - `SalesMailboxStatus { ACTIVE PAUSED INVALID }`
  - `SalesEnrollmentStatus { ACTIVE STOPPED DONE }`
  - `SalesOutboxStatus { WAITING_APPROVAL APPROVED SENDING SENT SKIPPED BLOCKED BOUNCED FAILED }`
  - `SalesReplyKind { NEW INTERESTED NOT_NOW OPT_OUT OUT_OF_OFFICE BOUNCE }`
  - `SalesLostReason` gains `OPTED_OUT`. `WIN_BACK_DAYS.OPTED_OUT = null` in `prospect.service.ts`. The lost-reason modal of A does not offer it.
- **`SalesMailbox`:**
  - `id`, `organizationId`
  - `channel String` (`'smtp'`)
  - `address`, `fromName`
  - `credentials String`
  - `dailyCap Int @default(30)`
  - `timezone String @default("America/Sao_Paulo")`
  - `status SalesMailboxStatus @default(ACTIVE)`
  - `statusReason String?`
  - `dns Json @default("{}")`: `{ spf, dkim, dmarc: 'pass'|'missing'|'unknown', checkedAt }`
  - `dkimSelector String?`
  - `lastUid Int?`, `lastPolledAt DateTime?`
  - `createdById`, timestamps, `deletedAt`
  - `@@index([organizationId, deletedAt])`
- **`SalesSequence`:**
  - `id`, `organizationId`, `name`
  - `locale String @default("pt")`
  - `planId String?`
  - `createdById`, timestamps, `deletedAt`
  - `steps SalesSequenceStep[]`
- **`SalesSequenceStep`:**
  - `id`, `sequenceId`, `position Int`
  - `kind String` (`EMAIL | TASK`)
  - `dayOffset Int`
  - `subject String?`, `body String`
  - `asReply Boolean @default(false)`
  - `@@unique([sequenceId, position])`
  - Relation with `onDelete: Cascade`.
- **`SalesEnrollment`:**
  - `id`, `organizationId`, `dealId`, `sequenceId`, `contactId`, `mailboxId`
  - `status @default(ACTIVE)`
  - `position Int @default(0)`
  - `stoppedReason String?`
  - `startedAt @default(now())`, `lastStepAt DateTime?`
  - `createdById`, timestamps
  - `@@unique([dealId, sequenceId])`, `@@index([organizationId, status])`, `@@index([contactId, status])`
- **`SalesOutboxMessage`:**
  - `id`, `organizationId`, `enrollmentId`, `dealId`, `contactId`, `mailboxId`, `stepId`, `position Int`
  - `toEmail`, `subject`, `body`
  - `status @default(WAITING_APPROVAL)`
  - `reason String?`, `problem String?` (`MISSING_VARIABLE:first_name`)
  - `links Json @default("[]")`
  - `edited Boolean @default(false)`
  - `dueAt`
  - `approvedById?`, `approvedAt?`, `sendingAt?`, `sentAt?`
  - `messageId String?`, `inReplyTo String?`
  - `clicks Int @default(0)`
  - timestamps
  - `@@unique([enrollmentId, stepId])`, `@@index([organizationId, status])`, `@@index([mailboxId, status, sentAt])`, `@@index([messageId])`
- **`SalesReply`:**
  - `id`, `organizationId`, `mailboxId`
  - `dealId?`, `contactId?`, `enrollmentId?`, `outboxMessageId?`
  - `messageId`, `fromEmail`, `subject`
  - `snippet String` (the first 500 characters of the plain text only; no headers, no attachments)
  - `kind SalesReplyKind`, `detected String?`
  - `receivedAt`
  - `classifiedById?`
  - `createdAt`
  - `@@unique([mailboxId, messageId])`, `@@index([organizationId, receivedAt])`
- **Existing models:**
  - `SalesDeal` gains `engagementAt DateTime?`.
  - `SalesSuppression` gains `replyId String?`.
  - `Organization` gains the back-relations.
- **`SalesOutreachRepository`:** CRUD for the models above, used by Tasks 3–9. It has these claim helpers, and each returns the count it changed:
  - `claimForSending(id)`: `updateMany` `APPROVED`→`SENDING`, setting `sendingAt`.
  - `markSent(id, data)`: `SENDING`→`SENT`.
  - `setStatus(id, from[], to, data)`
  - Every write on `SalesMailbox` selects `{ id: true }`. `getMailboxSecret(id)` is the only read that returns `credentials`, and only services call it.

- [ ] **Step 1:** Write `sales.outreach.repository.spec.ts` with these cases:
  - `a second claimForSending of the same message changes nothing`
  - `markSent only moves a SENDING message`
  - `the mailbox view never contains credentials`
  - `a step position is unique per sequence`
  - `an enrollment is unique per deal and sequence`
  - `deleting a sequence keeps its sent messages`

  Run; expect FAIL.
- [ ] **Step 2:** Add the schema, run `prisma db push` and `prisma generate` (commands as in plan A), then write the repository and extend the fixture with `mailbox()`, `sequence()`, `enrollment()` and `outbox()`.
- [ ] **Step 3:** Run the sales specs; expect PASS.
- [ ] **Step 4:** Commit `feat: add the sales outreach models`.

### Task 2: Mail channels and the SMTP/IMAP channel

**Files:**
- Create in `libraries/nestjs-libraries/src/sales-channels/`:
  - `sales.channel.interface.ts`, `sales.channel.manager.ts` and `sales.channel.module.ts` (copy the `prospect-sources` files)
  - `smtp/smtp.imap.channel.ts`
  - `sales.channels.spec.ts`
- Modify: `database.module.ts` (import `SalesChannelModule`, as A did with `ProspectSourceModule`), `vitest.config.ts`, `package.json` (`pnpm add imapflow mailparser` at the root)

**Interfaces:**
- `SalesChannelAbstract`:
  - `checkConnection(secret: MailboxSecret): Promise<{ ok: true } | { ok: false; reason: string }>`
  - `send(secret, mail: OutgoingMail): Promise<{ messageId: string }>`. It throws `SalesChannelError(message, permanent: boolean)`.
  - `fetchReplies(secret, sinceUid: number | null): Promise<{ replies: IncomingMail[]; lastUid: number | null }>`
  - `checkDns(address: string, dkimSelector?: string): Promise<MailboxDns>`
- Decorator: `@SalesChannel({ identifier: 'smtp', title: 'SMTP / IMAP', kinds: ['EMAIL'] })`.
- Types:
  - `MailboxSecret = { smtpHost; smtpPort; smtpSecure: boolean; imapHost; imapPort; user; password }`
  - `OutgoingMail = { from: { name; address }; to; subject; text; messageId; inReplyTo?; references?; headers: Record<string,string> }`
  - `IncomingMail = { uid; messageId; inReplyTo?; references: string[]; from; subject; text; receivedAt; autoSubmitted: boolean; isBounce: boolean; bouncedRecipient?: string }`
- **`SmtpImapChannel`:**
  - It uses nodemailer `createTransport` per call, and `ImapFlow` plus mailparser `simpleParser`, read only `INBOX` from `sinceUid + 1`.
  - Both connect through `resolveSafeHost(host)` (Global Constraints).
  - An SMTP 5xx or an auth failure is `permanent: true`. A timeout or 4xx is `permanent: false`.
  - **Bounces:** `isBounce` is a `multipart/report; report-type=delivery-status` message or one from `mailer-daemon@`/`postmaster@`. `bouncedRecipient` comes from `Final-Recipient`.
  - **Auto-replies:** `autoSubmitted` is `Auto-Submitted` other than `no`, or an `X-Autoreply`/`X-Autorespond` header.
  - **DNS** uses `node:dns/promises` `resolveTxt`:
    - SPF is a `v=spf1` record on the domain.
    - DMARC is `v=DMARC1` on `_dmarc.<domain>`.
    - DKIM is `v=DKIM1` on `<selector>._domainkey.<domain>` for the given selector, else for each of `DKIM_SELECTORS`.
    - `ENOTFOUND`/`ENODATA` is `missing`. Any other error is `unknown`.
- Check the current `imapflow` API with Context7 before writing the channel.

- [ ] **Step 1:** Write `sales.channels.spec.ts` with these cases:
  - `the manager finds the smtp channel by identifier`
  - `an SMTP host resolving to 127.0.0.1 is refused before connecting`
  - `the metadata IP 169.254.169.254 is refused`
  - `send passes Message-ID, In-Reply-To and the List-Unsubscribe headers`
  - `a 550 from the server is a permanent error`
  - `a timeout is not permanent`
  - `fetchReplies reads only uids after sinceUid`
  - `a delivery-status report is a bounce with its Final-Recipient`
  - `Auto-Submitted auto-replied is an auto reply`
  - `checkDns finds DKIM under the google selector`
  - `a missing DMARC record is missing, a SERVFAIL is unknown`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: send and read sales e-mail through SMTP and IMAP`.

### Task 3: Mailboxes

**Files:**
- Create: `sales/sales.mailbox.service.ts`, `sales/sales.mailbox.spec.ts`, `apps/orchestrator/src/workflows/sales.mailbox.workflow.ts`
- Modify: `apps/orchestrator/src/activities/sales.activity.ts`, `apps/orchestrator/src/workflows/index.ts`, `database.module.ts`

**Interfaces:**
- **`SalesMailboxService` reads:**
  - `mailboxes(orgId): MailboxView[]`. A view has:
    - `id`, `address`, `fromName`, `hosts`
    - `dailyCap`, `sentToday`
    - `status`, `statusReason`
    - `dns`
    - `bounceRate7d`
    - `timezone`
  - `summary(orgId)`: sent today and total cap, the 7-day bounce rate, and the reply count with the last poll time. These are the three KPIs of S#11.
- **`SalesMailboxService` writes:**
  - `connect(orgId, userId, dto)`:
    - It runs `checkConnection`, and a failure is a 400 with the channel's reason.
    - A duplicate active address is a 409.
    - It encrypts, saves, runs `checkDns` and starts the mailbox workflow.
    - `timezone` is the connecting user's `timezoneName`, or `America/Sao_Paulo`.
  - `update(orgId, id, { fromName, dailyCap, dkimSelector })`: `dailyCap` is 1..`MAILBOX_CAP_MAX`.
  - `recheckDns(orgId, id)`
  - `test(orgId, id)`
  - `pause(orgId, userId, id, reason)` and `resume(orgId, userId, id)`. Resume runs `checkConnection` first.
  - `remove(orgId, userId, id)`:
    - It soft-deletes the mailbox and terminates its workflow.
    - Active enrollments on it are stopped with "Mailbox removed".
    - Their unsent messages become `SKIPPED`.
- **Helpers used by Task 6:**
  - `sendSlot(mailbox, now): { ok: true } | { ok: false; nextAt: Date; reason: 'WINDOW'|'CAP'|'PAUSED' }`. It uses `SEND_WINDOW` in the mailbox `timezone`, through dayjs's own `utc` and `timezone` plugins (they ship with dayjs, so nothing is installed). `sentToday` counts `SENT` messages since local midnight.
  - `checkBounces(mailboxId)`: it pauses with "{n} of {m} e-mails bounced today" when `bounces/sent > BOUNCE_PAUSE_RATE` and `bounces >= BOUNCE_PAUSE_MIN`.
- **`salesMailboxWorkflow({ mailboxId })`** (workflowId `sales_mailbox_${id}`):
  - It runs a loop: `dueSalesMessages({ mailboxId })` returns `{ messageIds, stop }`.
  - For each id it calls `sendSalesMessage({ messageId })` and then sleeps a random `SEND_GAP_SECONDS`.
  - Then it calls `pollSalesReplies({ mailboxId })`, sleeps `REPLY_POLL_MINUTES`, and repeats.
  - `continueAsNew` after 200 loops or a history length over 2000.
  - `stop: true` (mailbox deleted) returns.
  - Activity errors are caught per call, so a bad tick never ends the loop.
  - The mailbox workflows are started on connect. `InfiniteWorkflowRegister` is not changed.
- **Activities added to `SalesTasksActivity`:** `dueSalesMessages`, `sendSalesMessage` and `pollSalesReplies`. They call Tasks 6 and 7, which can be stubs returning `{ messageIds: [], stop: false }` until those tasks land.

- [ ] **Step 1:** Write `sales.mailbox.spec.ts` with these cases:
  - `connect with a wrong password shows the server's reason and saves nothing`
  - `connect stores the password encrypted and the view never has it`
  - `a second mailbox with the same address is refused`
  - `dailyCap above 50 is refused`
  - `sendSlot is closed at 07:59 and open at 08:00 in America/Sao_Paulo`
  - `sendSlot is closed on Saturday and nextAt is Monday 08:00 local`
  - `the cap resets at local midnight, not UTC`
  - `2 bounces out of 30 sent today pause the mailbox; 1 of 30 does not`
  - `removing a mailbox stops its enrollments and skips their unsent messages`

  Run; expect FAIL.
- [ ] **Step 2:** Implement the service, the workflow and the activity methods.
- [ ] **Step 3:** Run; expect PASS. Run the orchestrator `tsc` and compare it with the baseline (3–4 errors).
- [ ] **Step 4:** Commit `feat: connect sales mailboxes with a daily cap and DNS check`.

### Task 4: Sequences, variables and preview

**Files:**
- Create: `sales/sales.sequence.service.ts`, `sales/sales.sequence.spec.ts`, `libraries/nestjs-libraries/src/dtos/sales/sales.sequence.dto.ts`
- Modify: `database.module.ts`

**Interfaces:**
- **CRUD:**
  - `sequences(orgId)` lists sequences with step count, active enrollments and replies.
  - `sequence(orgId, id)`
  - `createSequence(orgId, userId, dto)` and `updateSequence(orgId, id, dto)`:
    - The steps are replaced as a whole list.
    - At most `SEQUENCE_MAX_STEPS`.
    - Step kinds are `EMAIL | TASK`.
    - `dayOffset` strictly increases.
    - The first step is an EMAIL without `asReply`.
    - An `asReply` step needs an earlier EMAIL step.
  - `deleteSequence(orgId, id)` soft-deletes. Active enrollments are stopped with "Sequence deleted".
- **`defaultSteps(locale)`:** the preset from §11.2, written for pt and en:
  - D1: a short e-mail under 80 words.
  - D3: a TASK, "Call or LinkedIn".
  - D5: an e-mail written as a reply.
  - D9: a last e-mail.
  - "New sequence" starts from it.
- **`render(step, ctx: RenderContext): { subject; body; links: string[]; missing: string[] }`:**
  - It replaces `{{var}}` for `SEQUENCE_VARIABLES`.
  - An unknown `{{x}}` is left as is and listed in `missing`.
  - An empty known variable is listed in `missing`.
  - `links` are the `https?://` URLs found in the body, in order.
  - `RenderContext` is built by `contextFor(orgId, dealId, mailboxId)`: the contact name and first name, the company fields, the mailbox `fromName` as sender and the organization's name.
- **`preview(orgId, sequenceId, dealId)`:** every step rendered for that deal, with its `missing` list and the footer appended (S#12 right column).
- **Warning:** the editor shows "The first e-mail has {n} words; short first e-mails get more replies." when the first e-mail has more than `FIRST_EMAIL_MAX_WORDS` words. Saving is still allowed.

- [ ] **Step 1:** Write `sales.sequence.spec.ts` with these cases:
  - `a WHATSAPP step is refused in B`
  - `dayOffset must increase`
  - `an asReply first step is refused`
  - `render fills company and first_name`
  - `an empty first_name is listed as missing`
  - `an unknown {{days_since_post}} is kept and listed as missing`
  - `the footer is pt for a pt sequence and names Google Maps for a google company`
  - `preview renders every step for the deal`
  - `deleting a sequence stops its active enrollments`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: write sales sequences with variables and preview`.

### Task 5: Enrollment and the sequence workflow

**Files:**
- Create: `apps/orchestrator/src/workflows/sales.sequence.workflow.ts`, `sales/sales.enrollment.spec.ts`
- Modify: `sales.sequence.service.ts`, `apps/orchestrator/src/activities/sales.activity.ts`, `workflows/index.ts`

**Interfaces:**
- **`enroll(orgId, userId, { sequenceId, dealIds, mailboxId? }): { enrolled: string[]; skipped: { dealId; reason }[] }`:**
  - **Skip reasons:**
    - `NO_EMAIL`
    - `SUPPRESSED` (the e-mail or domain is on the list)
    - `ALREADY_ACTIVE` (any active enrollment for the deal)
    - `CLOSED` (WON, LOST or deleted)
    - `NO_MAILBOX`
  - **Mailbox:** `mailboxId` or, when it is omitted, the ACTIVE mailbox with the fewest active enrollments.
  - A NEW_BUSINESS deal in NEW moves to IN_SEQUENCE through the guarded `updateMany`, with a `STAGE` activity. A WIN_BACK deal moves to its own `IN_SEQUENCE` win-back stage.
  - It writes an `ENROLLED` activity and starts `salesSequenceWorkflow` with workflowId `sales_enrollment_${id}`.
  - If the workflow cannot start, the enrollment is stopped with "Could not start" and the deal is listed in `skipped`.
- **`stopEnrollment(orgId, userId, id, reason)`:**
  - The status becomes STOPPED.
  - Its `WAITING_APPROVAL`/`APPROVED` messages become `SKIPPED` with the reason.
  - It signals the workflow.
- **`advance({ enrollmentId }): { next: 'wait'; ms: number } | { next: 'done' }`** is the activity `advanceSalesEnrollment`.
  - If the enrollment is not ACTIVE, it returns `done`.
  - The next step is `position`. Its due time is the completion of the previous step (an e-mail SENT or SKIPPED, or a task done) plus `(dayOffset - previous dayOffset)` days. The first step is due at `startedAt`.
  - While the previous e-mail is still waiting or approved, it returns `wait` 6 h.
  - **A due EMAIL step creates its `SalesOutboxMessage`** idempotently, through `@@unique([enrollmentId, stepId])`:
    - The status is `BLOCKED` with "On the opt-out list" when suppressed.
    - Otherwise it is `WAITING_APPROVAL` with `problem` set when variables are missing.
    - `inReplyTo` is the first sent message's `messageId` for an `asReply` step.
  - **A due TASK step** sets `deal.nextAction` and `nextActionAt`, and writes a `TASK` activity. It counts as done when the deal gets a NOTE or a stage change after it, or after 2 days.
  - After the last step completes, the status is DONE.
- **`salesSequenceWorkflow({ enrollmentId })`:**
  - It loops on `advanceSalesEnrollment` and waits with `condition(() => poked, ms)` on the signal `salesEnrollmentPoke`.
  - `continueAsNew` after 50 loops.
  - Approving, skipping, sending or stopping signals the workflow through `client.workflow.getHandle(\`sales_enrollment_${id}\`).signal('salesEnrollmentPoke')`. A signal to a finished workflow is caught and ignored.
  - The signal is defined in the workflow file with `defineSignal`, as the existing `apps/orchestrator/src/signals` do.

- [ ] **Step 1:** Write `sales.enrollment.spec.ts` with these cases:
  - `enrolling a deal without e-mail skips it with NO_EMAIL`
  - `a suppressed domain skips with SUPPRESSED`
  - `a deal already in a sequence skips with ALREADY_ACTIVE`
  - `enroll moves NEW to IN_SEQUENCE and writes STAGE and ENROLLED activities`
  - `advance creates the D1 message once even when called twice`
  - `the D5 reply waits 6 hours while D1 is not sent`
  - `D5 is due 4 days after D1 was sent`
  - `a TASK step sets the deal's next action`
  - `a stopped enrollment returns done`
  - `the last step completing marks the enrollment DONE`

  Run; expect FAIL.
- [ ] **Step 2:** Implement the service methods, the workflow and the activity method.
- [ ] **Step 3:** Run; expect PASS. Check the orchestrator `tsc` baseline.
- [ ] **Step 4:** Commit `feat: enroll deals in sales sequences`.

### Task 6: Outbox, approval and sending

**Files:**
- Create: `sales/sales.outbox.service.ts`, `sales/sales.outbox.spec.ts`
- Modify: `sales.mailbox.service.ts` (wire `dueSalesMessages`/`sendSalesMessage`), `database.module.ts`

**Interfaces:**
- **`outbox(orgId, { sequenceId?, mailboxId?, show?: 'ready'|'held' })`:**
  - The messages are `WAITING_APPROVAL`, plus `APPROVED` ones not yet sent, grouped by sequence.
  - Each item carries:
    - `state`: `ready | held | blocked`
    - `reason`: the cap with "goes out {date} at 08:00", the window, "Mailbox paused", a missing variable, or "On the opt-out list since {date}"
    - the source badge and the consent badge
  - `counts` gives ready, held and blocked.
  - The KPIs are waiting, sent today over the total cap, and replies today.
- **Actions:**
  - `approve(orgId, userId, ids[])`:
    - It moves only `WAITING_APPROVAL` messages with no `problem` to `APPROVED`, setting `approvedById` and `approvedAt`.
    - It re-checks suppression, and a suppressed message becomes `BLOCKED`.
    - It returns `{ approved, blocked, skipped }`.
  - `edit(orgId, userId, id, { subject, body })`:
    - Only `WAITING_APPROVAL`.
    - It re-renders the variables, recomputes `problem` and sets `edited: true`.
  - `skip(orgId, userId, ids[])` sets `SKIPPED` and pokes the enrollment.
- **Mailbox work:**
  - `due(mailboxId): { messageIds; stop }` returns up to the remaining cap of `APPROVED` messages ordered by `approvedAt`. It is empty when `sendSlot` is closed.
  - **`send({ messageId })`:**
    - It claims with `claimForSending`; a count of 0 returns.
    - **Re-checks:** suppression, the enrollment ACTIVE, the mailbox ACTIVE, the cap and `problem`. A failure moves the message back to `APPROVED` (held) or to `BLOCKED`/`SKIPPED` with the reason.
    - **Message-ID:** `<sales.${message.id}@${mailbox domain}>`.
    - **Links:** each link is rewritten to `${NEXT_PUBLIC_BACKEND_URL}/public/sales/c/${id}/${i}`.
    - **Footer:** the footer is appended with `${FRONTEND_URL}/p/unsubscribe/${id}`, and the List-Unsubscribe header points at `${NEXT_PUBLIC_BACKEND_URL}/public/sales/u/${id}`.
    - **Errors:** a permanent channel error marks the message `FAILED` and the mailbox `INVALID` with the reason. A temporary one moves the message back to `APPROVED`.
    - **Success:** `markSent`, an `EMAIL_SENT` activity on the deal, and a poke of the enrollment.
  - **`failStaleSending()`:** called at the start of `due`. A `SENDING` older than 10 minutes becomes `FAILED` with "Not sure it was sent; check the mailbox's Sent folder." It is never resent.

- [ ] **Step 1:** Write `sales.outbox.spec.ts` with these cases:
  - `approve skips messages with a missing variable`
  - `approving a message whose contact opted out blocks it`
  - `two approvals at once approve once`
  - `send twice sends once`
  - `send re-checks suppression added after approval`
  - `a message of a stopped enrollment is skipped at send`
  - `the cap reached keeps the message approved with goes out tomorrow at 08:00`
  - `links are rewritten and the footer and List-Unsubscribe are added`
  - `a D5 reply carries In-Reply-To of the D1 Message-ID`
  - `a 535 auth error marks the mailbox INVALID and the message FAILED`
  - `a SENDING message older than 10 minutes becomes FAILED, never resent`
  - `editing re-checks variables`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: approve and send sales e-mails from the outbox`.

### Task 7: Replies, opt-outs and bounces

**Files:**
- Create: `sales/sales.reply.service.ts`, `sales/sales.reply.spec.ts`
- Modify: `sales.mailbox.service.ts` (wire `pollSalesReplies`), `database.module.ts`

**Interfaces:**
- **`poll({ mailboxId })`:**
  - It calls `fetchReplies(secret, lastUid)` and saves each new reply, deduped by `@@unique([mailboxId, messageId])`.
  - It then updates `lastUid` and `lastPolledAt`.
  - An auth failure marks the mailbox `INVALID`.
- **Matching:**
  1. The `In-Reply-To`/`References` header is compared with `SalesOutboxMessage.messageId`.
  2. Otherwise, the normalized `fromEmail` is compared with contacts that have an enrollment ACTIVE or finished in the last 30 days.
  3. Otherwise the reply is unmatched (`dealId` null).
- **Classification:**
  - **A bounce** (`isBounce`): kind `BOUNCE`.
    - The original message becomes `BOUNCED`.
    - The contact's `emailStatus` becomes `invalid`.
    - The enrollment stops with "E-mail bounced".
    - It then calls `checkBounces`.
  - **An auto-reply** (`autoSubmitted`, or a subject or text with `OUT_OF_OFFICE_WORDS`): kind `OUT_OF_OFFICE`. The deal and the sequence are not touched.
  - **An opt-out** (the text, before any quoted part, normalized as lowercase without accents, contains an `OPT_OUT_WORDS` entry): kind `OPT_OUT`, `detected` = the words. In one `$transaction`:
    - The e-mail goes on the suppression list with `reason: 'REPLY_OPT_OUT'` and `replyId`.
    - Every active enrollment of the contact stops.
    - Their unsent messages become `BLOCKED`.
    - A NEW_BUSINESS deal not WON moves to LOST with `OPTED_OUT`, through the guarded `updateMany`.
    - An `OPT_OUT` activity is written.
  - **Anything else:** kind `NEW`.
    - The enrollment stops with "Replied".
    - Its unsent messages become `SKIPPED`.
    - A deal in NEW or IN_SEQUENCE moves to REPLIED.
    - Engagement gains `REPLY`.
    - A `REPLIED` activity is written.
- **People's actions:**
  - `classify(orgId, userId, id, kind: 'INTERESTED'|'NOT_NOW')`. INTERESTED adds `ENGAGEMENT_POINTS.INTERESTED` once.
  - `linkToDeal(orgId, userId, id, dealId)` for an unmatched reply. It applies the "anything else" effects to that deal.
  - `replies(orgId, { kind?, days })` and `reply(orgId, id)`. The detail lists "What Postiz did", built from the activities the reply wrote (S#14).
- **Engagement**, which lives in `sales.reply.service.ts` and is used by A's `DealView`:
  - `addEngagement(dealId, points)` stores `min(100, effective + points)` and sets `engagementAt`.
  - `effectiveEngagement(stored, at, now) = round(stored × (1 − ENGAGEMENT_DECAY_MONTHLY) ^ (days / 30))`.
  - A's `_view` uses the effective value.
  - "Ready for a call" is `fit >= settings.readyFit && effective >= settings.readyEngagement`.
  - A's `moveStage` to `MEETING` adds `MEETING` once per deal.
  - These are B's only edits to `sales.service.ts`: `_view` reads the effective value and `ready`, and `moveStage` adds the meeting points.

- [ ] **Step 1:** Write `sales.reply.spec.ts` with these cases:
  - `a reply with In-Reply-To of a sent message matches its deal`
  - `a reply from the contact's address matches when headers are missing`
  - `a reply from an unknown address is unmatched`
  - `"Por favor, me remova da lista" suppresses the e-mail, blocks the D5 and moves the deal to Lost OPTED_OUT`
  - `"sair" inside the quoted original does not count`
  - `an auto-reply does not stop the sequence`
  - `a DSN bounce marks the message BOUNCED and the contact invalid and stops the enrollment`
  - `a plain reply moves IN_SEQUENCE to REPLIED and skips the rest`
  - `polling the same uid twice saves one reply`
  - `engagement 60 decays to 36 after 30 days`
  - `a deal with Fit 72 and Engagement 65 is Ready for a call`
  - `moving to MEETING adds 40 once`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run every sales spec; expect PASS.
- [ ] **Step 4:** Commit `feat: read sales replies, opt-outs and bounces`.

### Task 8: Public click and unsubscribe

**Files:**
- Create: `apps/backend/src/api/routes/sales.public.controller.ts`, `sales/sales.public.spec.ts`, `apps/frontend/src/app/(app)/(preview)/p/unsubscribe/[id]/page.tsx`, `apps/frontend/src/components/sales/unsubscribe.page.tsx`
- Modify: `apps/backend/src/api/api.module.ts` (register it with the controllers that are not authenticated, next to `PublicController`), `sales.outbox.service.ts`

**Interfaces:**
- **`GET /public/sales/c/:messageId/:index`:**
  - It answers a 302 to `links[index]` of a SENT message.
  - It increments `clicks`. Engagement gains `CLICK` only on the first click of that message.
  - Otherwise it answers 404.
- **`POST /public/sales/u/:messageId`:**
  - It suppresses the message's `toEmail` with `reason: 'UNSUBSCRIBE_LINK'`.
  - It runs the same transaction as a reply opt-out: stop, block, Lost `OPTED_OUT` and an `OPT_OUT` activity.
  - It answers `{ ok: true }`. An unknown id is a 404.
  - Repeating it is a no-op that also answers ok.
- **The page at `/p/unsubscribe/[id]`:** no login, the existing `/p/` exemption in `proxy.ts`. It has:
  - one sentence: "Stop receiving e-mails from {sender_company}?";
  - one button, "Unsubscribe", that POSTs;
  - the confirmation "Done. You will not receive e-mails from {sender_company} again."
  - A GET never unsubscribes, because link scanners open links.
  - The page reads the sender name from `GET /public/sales/u/:messageId`, which answers `{ sender }` and nothing else.

- [ ] **Step 1:** Write `sales.public.spec.ts` with these cases:
  - `a click redirects to the stored link and counts once for engagement`
  - `an index outside links is 404, never a redirect`
  - `a click on a message that was not sent is 404`
  - `unsubscribe suppresses the e-mail and blocks the contact's next message`
  - `unsubscribing twice answers ok`
  - `GET returns only the sender name`

  Also write a frontend spec, `the unsubscribe page posts only after the button`. Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: unsubscribe and track clicks of sales e-mails`.

### Task 9: Undo of a detected opt-out (admin, only if the user keeps it)

**This task exists only if the user keeps S#14's "Not an opt-out, undo".** A group A rule says opt-out rows are never deleted. If the user drops the action, skip this task and remove the button from S#14 and frame 29.

**Files:** modify `sales.reply.service.ts` and `sales.reply.spec.ts`.

**Interfaces:** `undoOptOut(orgId, userId, replyId)`:
- **Allowed** only when all of these hold:
  - the user is an admin;
  - the reply's kind is `OPT_OUT`;
  - it was detected from words, not from an unsubscribe link;
  - it is at most 7 days old.
- **Effect:**
  - It deletes only the suppression row whose `replyId` is that reply.
  - It sets the reply kind to `NEW` and writes `OPT_OUT_UNDONE` with the admin's id on the deal.
  - The deal stays Lost; the person reopens it by hand.
- Spec cases:
  - `undo is refused for a USER`
  - `undo is refused for an unsubscribe-link opt-out`
  - `undo removes only the row the reply created and keeps the history`

- [ ] Steps: test, implement, run, then commit `feat: let an admin undo a wrongly detected opt-out`.

### Task 10: Free scraper source (§6.3)

**Files:**
- Create: `libraries/nestjs-libraries/src/prospect-sources/gmaps/gmaps.scraper.provider.ts`, `apps/orchestrator/src/workflows/sales.scraper.search.workflow.ts`, `sales/prospect.scraper.spec.ts`
- Modify:
  - `prospect.source.interface.ts`: optional job methods, the role `'scraper'`
  - `prospect.service.ts`: `startSearch`, `sources`, the opt-in
  - `sales.activity.ts`, `workflows/index.ts`
  - `package.json`: `pnpm add csv-parse`
  - `.env.example`: `GMAPS_SCRAPER_URL`

**Interfaces:**
- **`ProspectSourceAbstract` gains three optional methods:**
  - `startJob?(apiKey, query): Promise<{ jobId: string }>`
  - `jobStatus?(apiKey, jobId): Promise<'running'|'done'|'failed'>`
  - `jobResults?(apiKey, jobId): Promise<RawCandidate[]>`
- **`GmapsScraperProvider`** is registered `{ identifier: 'gmaps-scraper', title: 'Scraper', needsKey: false, roles: ['scraper'], skus: {} }`. It is available only when `GMAPS_SCRAPER_URL` is set. It uses the gosom web API through `getSsrfSafeFetch()` (the URL is the admin's, but the rule holds):
  - **Start:** `POST {url}/api/v1/jobs` with `{ Name, keywords: ["{text} em {city}"], lang: "pt", zoom: 15, depth: 1, email: true, max_time: 600 }`, plus `lat`/`lon`/`radius` (meters) when the query has them. The answer is `{ id }`.
  - **Status:** `GET /api/v1/jobs/{id}`. `Status` `pending|working` is running, `ok` is done and `failed` is failed.
  - **Results:** `GET /api/v1/jobs/{id}/download` returns a CSV, parsed with `csv-parse/sync` and `columns: true`. The columns are `title`, `place_id`, `category`, `address`, `website`, `phone`, `review_count`, `review_rating`, `latitude`, `longitude`, `status` and `emails`.
  - Each row becomes a `RawCandidate` with `sourceRef = place_id`, so it dedupes with Google results, `categories = [category]` and `extra.emails`.
  - `DELETE /api/v1/jobs/{id}` runs after the results are read.
- **Opt-in:**
  - `setScraper(orgId, userId, on)` is admin only. It upserts the `ProspectSourceAccount` with provider `gmaps-scraper`, `credentials ''`, `status CONNECTED`, `scraperOptInAt` and `scraperOptInById`. Off soft-deletes it.
  - `sources()` gains `scraper: { available, on, optInAt, optInBy }`.
- **`startSearch`:** with `confirm: 'use_scraper'`, when the scraper is available and on, and the estimate is `noKey` or `passesFree`, it creates the search with provider `gmaps-scraper` and starts `salesScraperSearchWorkflow` instead. Without the opt-in it answers 400 "Turn on the free scraper in Sources first".
- **`salesScraperSearchWorkflow({ searchId })`:**
  1. `startScraperSearch` stores `jobId` in `query.jobId`.
  2. It loops `checkScraperSearch` with `sleep('30 seconds')` for at most 40 checks.
  3. `collectScraperSearch` returns `{ candidateIds }`, with the same dedupe and discarded-refs rules as `runSearch`.
  4. A's `enrichProspect`, `finishProspectSearch` and `failProspectSearch` are reused unchanged. `enrichCandidate` already skips `details` for a source without it.
  - A failed or timed-out job ends with "The scraper did not finish".
  - The email from `extra.emails[0]` fills `company.email` when the site gave none.
- **Activities added to `SalesTasksActivity`:** `startScraperSearch`, `checkScraperSearch` and `collectScraperSearch`.

- [ ] **Step 1:** Write `prospect.scraper.spec.ts` with these cases:
  - `without GMAPS_SCRAPER_URL the scraper is not available`
  - `use_scraper without the opt-in is refused`
  - `use_scraper with no Google key starts the scraper workflow`
  - `the CSV row maps place_id, phone, website, rating and emails`
  - `a scraper result with the same place_id as a pipeline company is a duplicate`
  - `turning the scraper on stores who and when`
  - `a failed job fails the search with its reason`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS. Check the orchestrator `tsc` baseline.
- [ ] **Step 4:** Commit `feat: search with the free Google Maps scraper`.

### Task 11: Search companies by CNAE and city (CNPJ sources)

The user's decision (§12.2): the Receita dump is not hosted. CNPJ search uses APIs instead:
- **Free:**
  - CNPJá's free plan. Each organization creates its own free key.
  - Two public APIs with no key: IBGE, for the city and CNAE lists, and BrasilAPI with minhareceita.org as a fallback, for contact data.
- **Paid:** CNPJá Pro (the same connector), Casa dos Dados and CNPJ.ws Premium.

Each organization connects its own keys and picks its default.

The search runs through A's `salesProspectSearchWorkflow` unchanged. `searchProspects` already resolves the source from `search.provider`.

**Files:**
- Create in `libraries/nestjs-libraries/src/prospect-sources/`:
  - `cnpja/cnpja.provider.ts`
  - `casadosdados/casa.dos.dados.provider.ts`
  - `cnpjws/cnpj.ws.provider.ts`
  - `ibge/ibge.directory.ts`
- Create: `sales/prospect.cnpj.search.spec.ts`
- Modify:
  - `prospect.source.interface.ts`
  - `prospect.source.module.ts`
  - `cnpj/cnpj.lookup.provider.ts`
  - `prospect.service.ts`
  - `dtos/sales/prospect.search.dto.ts`
  - `schema.prisma`: `SalesSettings.cnpjProvider String?`, which is additive

**Interfaces:**
- **`prospect.source.interface.ts`:**
  - `ProspectSourceRole` gains `'cnpj-search'`.
  - `ProspectQuery` gains these optional fields:
    - `cnaes?: string[]`: 7 digits each, no punctuation.
    - `municipalityCode?: string`: the 7-digit IBGE code.
    - `municipalityName?: string`
    - `state?: string`: the UF, as in `SP`.
  - `ProspectSourceParams` gains these optional fields:
    - `plans?: ('free' | 'paid')[]`
    - `signupUrl?: string`
    - `companySource?: 'google' | 'cnpj' | 'scraper'`, which defaults to `'google'`.
- **Candidates from a CNPJ source:**
  - `sourceRef` and `cnpj` both hold the normalized CNPJ.
  - `name` is the trade name, or the legal name when there is none.
  - `categories = [cnaeCode, cnaeLabel]`.
  - `lat` and `lng` are `null`.
  - `extra` holds `legalName`, `email`, `size` and `openedAt`.
- **`CnpjaProvider`:**
  - **Registration:** `{ identifier: 'cnpja', title: 'CNPJá', needsKey: true, roles: ['cnpj-search'], skus: { 'cnpja-search': CNPJA_FREE_RECORDS }, plans: ['free', 'paid'], signupUrl: 'https://cnpja.com', companySource: 'cnpj' }`.
  - **Free cap:** `CNPJA_FREE_RECORDS = 1000` is the free plan's monthly cached-record quota as cnpja.com/pricing showed it. The builder checks it again. The meter already says "counted by Postiz".
  - **Search:**
    - Request: `GET https://api.cnpja.com/v2/establishments?primaryActivity.code.in={cnaes joined by ,}&address.municipality.in={municipalityCode}&status.code.in=ACTIVE&limit={min(limit, 1000)}`.
    - Header: `Authorization: {key}`, with no `Bearer` prefix.
    - Pages: the provider follows `nextCursor`. The next request sends `?cursor=` as its only parameter, until `limit` records or `nextCursor === null`.
    - Mapping:
      - `records[].taxId`
      - `tradeName` and `company.legalName`
      - `phones[0]` (E.164) → `phone`
      - `emails[0].address` → `extra.email`
      - `address`: street, number, district and city
      - `primaryActivity.code` and `.text`
      - `company.size.text`
      - `incorporationDate`
  - **Usage:** `callsNeeded(limit) = [{ sku: 'cnpja-search', count: limit }]`. Usage counts the records returned, which is how CNPJá meters a search.
  - **Errors:**
    - 401: a stop, "CNPJá refused the key".
    - 402: a stop, "Your CNPJá quota for this month is used up".
    - 429 and 5xx: retryable.
  - **`checkConnection`:** the same search with `status.code.in=ACTIVE&limit=1`.
- **`CasaDosDadosProvider`:**
  - **Registration:** `{ identifier: 'casadosdados', title: 'Casa dos Dados', needsKey: true, roles: ['cnpj-search'], skus: { 'casadosdados-search': 0 }, plans: ['paid'], signupUrl: 'https://casadosdados.com.br', companySource: 'cnpj' }`.
  - **Search:**
    - Request: `POST https://api.casadosdados.com.br/v5/cnpj/pesquisa`, header `api-key: {key}`.
    - Body:
      - `codigo_atividade_principal`: the cnaes
      - `incluir_atividade_secundaria: false`
      - `municipio`: the municipality name in lowercase without accents, as in `["sao paulo"]`
      - `uf`: the state in lowercase
      - `situacao_cadastral: ["ATIVA"]`
      - `mais_filtros: { excluir_email_contab: true }`
      - `limite` and `pagina`
    - The response is `{ total, cnpjs: [...] }`.
    - Mapping: `cnpj`, `razao_social`, `nome_fantasia`, `endereco`, `data_abertura` and `porte_empresa`.
    - Contacts are not in the documented response. They come from the public lookup during enrichment.
  - **`checkConnection`:** `GET /v5/saldo`, which costs no balance.
  - **Errors:**
    - 401: a stop, "Casa dos Dados refused the key".
    - 403: a stop, "Your Casa dos Dados balance is used up".
- **`CnpjWsProvider`:**
  - **Registration:** `{ identifier: 'cnpjws', title: 'CNPJ.ws', needsKey: true, roles: ['cnpj-search'], skus: { 'cnpjws-search': 0 }, plans: ['paid'], signupUrl: 'https://www.cnpj.ws', companySource: 'cnpj' }`.
  - **Search:**
    - Request: `GET https://comercial.cnpj.ws/v2/pesquisa?atividade_principal_id={cnae}&cidade_id={municipalityCode}&situacao_cadastral={active}&limite=100&cursor=`, header `x_api_token: {key}`.
    - It makes one run per CNAE and follows `paginacao.proximo_cursor`.
    - The value for an active status is the one docs.cnpj.ws gives. The builder checks it.
    - `data` holds CNPJ strings only. The candidates start with `name = ''`, and enrichment fills the name and contacts from the public lookup.
  - **`checkConnection`:** a search with `estado_id=35&limite=1`.
  - **Errors:** a 403 "Recurso não disponível para plano gratuito" fails the connection with "This CNPJ.ws plan has no company search (Premium only)".
- **`IbgeDirectory`:** an `@Injectable` in `ProspectSourceModule` that uses `getSsrfSafeFetch()`.
  - **Municipalities:** `municipalities(q): Promise<{ code: string; name: string; state: string }[]>` comes from `https://servicodados.ibge.gov.br/api/v1/localidades/municipios`.
  - **CNAEs:** `cnaes(q): Promise<{ code: string; label: string }[]>` comes from `https://servicodados.ibge.gov.br/api/v2/cnae/subclasses`. The code is 7 digits.
  - **Cache:** each list is fetched once and kept in memory for 24 h.
  - **Matching:** it ignores case and accents. CNAEs match on the code or the text. It returns at most 20 results.
  - **Failure:** the endpoint answers 503 "The IBGE list is not available right now".
- **`CnpjLookupProvider`:**
  - **Fallback:** on a BrasilAPI 429, a 5xx or a timeout, it tries `https://minhareceita.org/{cnpj}`. That API uses the same field names; the builder confirms that against one live response.
  - **Mapping:** it now also fills `name`, from `nome_fantasia` or `razao_social`, and `address` when they are empty. CNPJ.ws results need both.
- **`prospect.service.ts`:**
  - **Key methods:** `saveSourceKey(orgId, provider, apiKey)`, `testSourceKey(orgId, provider)` and `removeSourceKey(orgId, provider)` are generic and admin only. They work only for providers with `needsKey`, and they store the key with `AuthService.fixedEncryption` as Google's is. Google's three methods delegate to them, so A's routes stay as they are.
  - **Default source:** `setCnpjProvider(orgId, provider | null)` stores the default in `SalesSettings.cnpjProvider`. The provider must be connected.
  - **Sources view:** `sources()` gains `cnpjSearch: { provider, title, plans, signupUrl, connected, status, updatedAt, isDefault }[]`. The meters cover the new SKUs.
  - **Estimate:** `estimate(orgId, limit, provider?)` defaults to Google.
  - **`startSearch` with `mode: 'cnpj'`:**
    - It needs 1–5 `cnaes` and a `municipalityCode`, and allows `limit ≤ CNPJ_SEARCH_LIMIT_MAX = 200`.
    - The provider is `body.provider`, then `settings.cnpjProvider`, then the only connected CNPJ source. With none it answers 400 "Connect a CNPJ source in Sources first".
    - `municipalityName` and `state` are resolved through `IbgeDirectory` and stored in the query.
    - It starts A's `salesProspectSearchWorkflow` unchanged.
  - **`mode: 'places'`** stays the default and keeps its limit of 60.
  - **Company source:** the company created on accept takes `source` from the provider's `companySource`, so CNPJ sources give `'cnpj'`. This replaces the `'csv' ? 'csv' : 'google'` branches, and CSV keeps `'csv'`.
  - **Dedupe:** it also matches `SalesCompany.cnpj`, if A's dedupe does not already.
  - **Fit:** an ICP category made only of digits after punctuation is stripped is a CNAE code. It matches the candidate's `categories[0]`.
- **`ProspectSearchDto`:**
  - It gains `mode?: 'places' | 'cnpj'`, `provider?`, `cnaes?: string[]` (1–5 entries, each `/^\d{7}$/` after punctuation is stripped) and `municipalityCode?` (`/^\d{7}$/`).
  - `text` is required only for `places`, with `@ValidateIf`.
  - The DTO's `limit` maximum becomes 200, and the service enforces 60 for `places`.

- [ ] **Step 1:** Write `prospect.cnpj.search.spec.ts`. Stub every HTTP call with `vi.spyOn` on the provider's fetch. Cases:
  - `a CNAE + city search with CNPJá maps phone, e-mail, CNAE and trade name`
  - `CNPJá follows nextCursor until the limit and sends the key without a prefix`
  - `CNPJá 402 ends the search with the quota reason`
  - `Casa dos Dados sends the city without accents and excludes accountants' e-mails`
  - `CNPJ.ws results get name and phone from the public lookup`
  - `CNPJ.ws on a free plan says search needs Premium`
  - `the lookup falls back to minhareceita when BrasilAPI answers 429`
  - `a CNPJ search without a connected source is refused`
  - `a CNPJ already in the pipeline is a duplicate`
  - `a company accepted from a CNPJ search has source cnpj`
  - `an ICP CNAE code scores the category points`
  - `a source key is stored encrypted and never returned`
  - `the IBGE city list is fetched once and matches without accents`

  Run; expect FAIL.
- [ ] **Step 2:** Implement. Run `db push`, then `prisma generate`, on the test DB.
- [ ] **Step 3:** Run; expect PASS. Run A's prospect specs too, unchanged. Check the backend `tsc` baseline.
- [ ] **Step 4:** Commit `feat: search companies by CNAE and city through CNPJ sources`.

### Task 12: Privacy erasure (LGPD)

The user's decision: Sales gets a page where an admin permanently erases personal data. It is reached only by a link, never from the menu. It also settles A's pending decision: deleted rows still kept name, phone and e-mail, and this page erases them.

**Files:**
- Create in `libraries/nestjs-libraries/src/database/prisma/sales/`:
  - `sales.privacy.service.ts`
  - `sales.privacy.repository.ts`
  - `sales.privacy.spec.ts`
- Create: `apps/orchestrator/src/workflows/sales.privacy.erase.workflow.ts`
- Modify:
  - `schema.prisma`
  - `database.module.ts`
  - `sales.activity.ts`
  - `workflows/index.ts`

**Interfaces:**
- **Schema (additive):**
  - `enum SalesErasureKind { PERSON DELETED_ROWS EVERYTHING }`
  - `enum SalesErasureStatus { RUNNING DONE FAILED }`
  - `model SalesErasure { id, organizationId, kind, hint String?, counts Json @default("{}"), status, failure String?, byId, createdAt, finishedAt DateTime? }`, with `@@index([organizationId, createdAt])`.
    - `hint` holds a masked value only, as in A's `valueHint`.
  - `erasedAt DateTime?` on `SalesCompany` and `SalesContact`.
- **What erasing a row means (the "scrub"):**
  - **Contact:**
    - `name`, `role`, `email`, `emailKey`, `phone`, `phoneKey` and `whatsappOptInSource` become `null`.
    - `deletedAt` and `erasedAt` are set.
  - **Company:**
    - `name` becomes `ERASED_NAME = 'Erased'`.
    - `legalName`, `cnpj`, `placeId`, `address`, `lat`, `lng`, `phone`, `phoneKey`, `website`, `domainKey` and `sourceRef` become `null`, and `signals` becomes `{}`.
    - `deletedAt` and `erasedAt` are set.
  - **Deals:**
    - Their deals are soft-deleted, with `nextAction` and `lostNote` set to `null`.
    - The `SalesActivity` rows of those deals and contacts get `body` and `meta` set to `null`.
  - **Group B rows:**
    - Their `SalesReply` rows are deleted.
    - Their `SalesOutboxMessage` rows are deleted, except `SENDING` ones, which are only scrubbed (`subject`, `body` and `to` set to `null`) so the stale-SENDING rule still works.
    - Their enrollments are stopped and then deleted.
  - **Candidates:** they go through A's `scrubCandidates`.
- **`SalesPrivacyService`** (all methods are `adminOnly(org)`):
  - **`find(orgId, userId, { email?, phone?, cnpj?, domain? })`:**
    - It needs at least one field, and soft-deleted rows count too.
    - It returns counts `{ companies, contacts, deals, candidates, messages, replies }` and masked hints only.
  - **`erasePerson(orgId, userId, same)`:**
    - It runs synchronously.
    - It scrubs every match, then adds the e-mail, phone and domain to the opt-out list through A's `_optOut`. Only the hash and the masked hint are kept there, so the person is never contacted again.
    - It writes a `PERSON` `SalesErasure` with the counts.
  - **`startErase(orgId, userId, { kind: 'DELETED_ROWS' | 'EVERYTHING', confirm? })`:**
    - `EVERYTHING` requires `confirm` to equal the organization's name, trimmed. Otherwise it answers 400 "Type the organization name to confirm".
    - Only one erasure may be `RUNNING` per organization; a second one answers 409.
    - It starts `salesPrivacyEraseWorkflow({ erasureId })` with workflowId `sales_erase_${id}` and the `organizationId` search attribute.
  - **`erasures(orgId, userId)`:** the last 50 erasures, each with who ran it and its counts.
- **The two background kinds:**
  - **`DELETED_ROWS`:** scrubs every soft-deleted company, contact and deal that still has `erasedAt` null, including their activities and B rows.
  - **`EVERYTHING`:**
    - **What it deletes**, by organization, with batched `deleteMany`, in this order:
      1. `SalesReply`
      2. `SalesOutboxMessage` (`SENDING` rows are scrubbed and left)
      3. `SalesEnrollment`
      4. `SalesActivity`
      5. `ProspectCandidate`
      6. `ProspectSearch`
      7. `SalesDeal`, after `winBackOfId` is set to `null`
      8. `SalesContact`
      9. `SalesCompany`
    - **What it keeps:**
      - the opt-out list (`SalesSuppression`)
      - settings, plans, sequences, mailboxes and source keys
      - `ProspectUsage`
      - `SalesErasure`
    - It adds nothing to the opt-out list, because erasing everything is not those people's opt-out.
- **Workflow `salesPrivacyEraseWorkflow({ erasureId })`:**
  - It loops the activity `eraseSalesBatch({ erasureId })`, which handles up to `ERASE_BATCH = 200` rows per model and returns `{ done }`.
  - After 500 loops it uses `continueAsNew`.
  - It ends with `finishSalesErasure({ erasureId })`.
  - A failure calls `failSalesErasure({ erasureId, reason })` inside `CancellationScope.nonCancellable`, as A's search workflow does.
  - Each batch is idempotent: it re-reads what is left.
- **Running B workflows survive the erasure:**
  - Task 5's `advanceSalesEnrollment` returns `{ done: true }` when the enrollment no longer exists.
  - Task 6's send claim changes 0 rows for a deleted message and sends nothing.

- [ ] **Step 1:** Write `sales.privacy.spec.ts` with these cases:
  - `find returns counts and masked hints only`
  - `a USER cannot find or erase`
  - `erasing a person scrubs contact and company fields, soft-deleted rows included`
  - `erasing a person deletes their replies and unsent messages and keeps the opt-out row`
  - `erasing a person clears the activity bodies of their deals`
  - `erase everything refuses a wrong organization name`
  - `erase everything deletes sales rows and keeps opt-outs, plans, sequences, mailboxes and keys`
  - `only one erasure runs at a time`
  - `the deleted-rows purge scrubs only soft-deleted rows and marks erasedAt`
  - `an enrollment erased mid-sequence ends without sending`

  Run; expect FAIL.
- [ ] **Step 2:** Implement. Run `db push`, then `prisma generate`.
- [ ] **Step 3:** Run; expect PASS. Check the backend and orchestrator `tsc` baselines.
- [ ] **Step 4:** Commit `feat: let an admin erase sales personal data (LGPD)`.

### Task 13: Controller routes for B

**Files:**
- Modify: `apps/backend/src/api/routes/sales.controller.ts`, `sales/sales.controller.spec.ts`
- Create: the DTOs in `libraries/nestjs-libraries/src/dtos/sales/`:
  - `sales.mailbox.dto.ts`
  - `sales.outbox.dto.ts`
  - `sales.reply.dto.ts`
  - `sales.enroll.dto.ts`
  - The DTOs import nothing from services or providers (A ruling).

**Interfaces** (all behind `SalesEnabledGuard`; "admin" means `adminOnly(org)`):
- **Mailboxes:**
  - `GET /sales/mailboxes`
  - `POST /sales/mailboxes` (admin)
  - `PUT /sales/mailboxes/:id` (admin)
  - `POST /sales/mailboxes/:id/test` (admin)
  - `POST /sales/mailboxes/:id/dns` (admin)
  - `POST /sales/mailboxes/:id/pause` (admin)
  - `POST /sales/mailboxes/:id/resume` (admin)
  - `DELETE /sales/mailboxes/:id` (admin)
- **Sequences:**
  - `GET /sales/sequences`
  - `GET /sales/sequences/default?locale=`
  - `POST /sales/sequences`
  - `GET /sales/sequences/:id`
  - `PUT /sales/sequences/:id`
  - `DELETE /sales/sequences/:id`
  - `GET /sales/sequences/:id/preview?dealId=`
- **Enrollments:**
  - `POST /sales/enrollments` with `{ sequenceId, dealIds, mailboxId? }`
  - `POST /sales/enrollments/:id/stop`
- **Outbox:**
  - `GET /sales/outbox`
  - `POST /sales/outbox/approve`
  - `POST /sales/outbox/skip`
  - `PUT /sales/outbox/:id`
- **Replies:**
  - `GET /sales/replies`
  - `GET /sales/replies/:id`
  - `POST /sales/replies/:id/classify`
  - `POST /sales/replies/:id/link`
  - `POST /sales/replies/:id/undo-opt-out` (admin; only if Task 9 exists)
- **Scraper:** `PUT /sales/sources/scraper` with `{ on }` (admin).
- **CNPJ sources (Task 11):**
  - `GET /sales/ibge/municipalities?q=`
  - `GET /sales/ibge/cnaes?q=`
  - `PUT /sales/sources/keys/:provider` with `{ apiKey }` (admin)
  - `POST /sales/sources/keys/:provider/test` (admin)
  - `DELETE /sales/sources/keys/:provider` (admin)
  - `PUT /sales/settings/cnpj-provider` with `{ provider }` (admin)
  - The `keys/` segment keeps these routes clear of A's `google` routes and the `scraper` route.
- **Privacy (Task 12, all admin):**
  - `POST /sales/privacy/find`: a POST, so e-mails and phones never appear in URLs or access logs.
  - `POST /sales/privacy/erase-person`
  - `POST /sales/privacy/erase` with `{ kind, confirm? }`
  - `GET /sales/privacy/erasures`
  - DTO: `sales.privacy.dto.ts`.
- **`ProspectSearchDto.confirm`** also accepts `'use_scraper'`.
- **Response shapes:** controllers return the services' views. No raw `SalesMailbox` row is ever returned.

- [ ] **Step 1:** Extend `sales.controller.spec.ts` with these cases:
  - `a USER cannot connect a mailbox`
  - `the mailbox list never contains credentials or password`
  - `a USER can approve the outbox`
  - `routes are 403 when Sales is disabled`
  - `undo-opt-out is 403 for a USER`
  - `privacy routes are 403 for a USER`
  - `a source key route never returns the key`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS. Check the backend `tsc` baseline (4–7 errors).
- [ ] **Step 4:** Commit `feat: expose sales outreach routes`.

### Task 14: Frontend — hooks, navigation and routes

**Files:**
- Modify: `components/sales/sales.hooks.ts`, `sales.nav.tsx`, `sales.layout.tsx`
- Create:
  - the pages under `apps/frontend/src/app/(app)/(site)/sales/`:
    - `sequences/page.tsx`
    - `sequences/[id]/page.tsx`
    - `outbox/page.tsx`
    - `replies/page.tsx`
    - `settings/mailboxes/page.tsx`
    - Task 21 adds `privacy/page.tsx`. It has no nav entry.
  - `components/sales/outreach.spec.tsx`

**Interfaces:**
- **Hooks:** one SWR hook per resource, as in A:
  - `useMailboxes`
  - `useSequences`
  - `useSequence(id)`
  - `useSequencePreview(id, dealId)`
  - `useOutbox(filters)`
  - `useReplies(filters)`
  - `useReply(id)`
  - `useIbgeMunicipalities(q)`
  - `useIbgeCnaes(q)`
  - `useErasures()`
- **`useSalesActions` gains:**
  - `saveSourceKey`, `testSourceKey`, `removeSourceKey`, `setCnpjProvider`
  - `findPerson`, `erasePerson`, `startErase`
  - `connectMailbox`, `updateMailbox`, `testMailbox`, `recheckDns`, `pauseMailbox`, `resumeMailbox`, `removeMailbox`
  - `saveSequence`, `deleteSequence`, `enroll`, `stopEnrollment`
  - `approve`, `skip`, `editMessage`
  - `classifyReply`, `linkReply`, `undoOptOut`
  - `setScraper`
- **Types:** copied into `sales.hooks.ts` (A ruling).
- **`SalesNav`:**
  - It gains Sequences, Outbox and Replies with counts, as in the frames: Outbox counts waiting messages, Replies counts unclassified ones.
  - The Settings sub-links gain Mailboxes.
  - The side filters of each B screen come from the frames:
    - Outbox: by sequence, mailbox and show.
    - Replies: by classification.
    - Sequence editor: the list of sequences.
- **Mobile:** below 1025 px, Outbox and Replies render their mobile components (Tasks 17 and 18). Sequences and Mailboxes render the "set up on a computer" note.

- [ ] **Step 1:** Write `outreach.spec.tsx` with these cases:
  - `the nav shows Outbox with the waiting count`
  - `mobile sequences shows the set up on a computer note`
  - `useOutbox revalidates after approve`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS. Check the frontend `tsc` baseline (11 errors) and Prettier.
- [ ] **Step 4:** Commit `feat: add the sales outreach navigation`.

### Task 15: Mailboxes screen (S#11)

**Files:** create in `components/sales/settings/`: `mailboxes.tsx`, `mailbox.connect.tsx`, `mailboxes.spec.tsx`.

**Interfaces** (frame `XlCCNKPTb1`):
- **KPIs:** sent today over the total cap, the 7-day bounce rate (green under 2%, red above), and replies read with the last check time.
- **Connected list:**
  - Each row shows the address, the hosts, a today/cap bar with "{n} left, the rest go tomorrow" when near the cap, the SPF/DKIM/DMARC chips (`pass` green, `missing` red, `unknown` grey) and the status.
  - A paused mailbox shows the red banner with `statusReason` and "Its approved messages wait until you resume it."
  - Admins get a row menu with Test, Check DNS, Pause/Resume, Edit cap and Remove. Remove opens `deleteDialog` with "Remove this mailbox? Its sequences stop and its unsent messages are skipped."
- **Connect form** (admin):
  - Fields: e-mail address, from name, SMTP host and port, IMAP host and port, app password, and an optional DKIM selector.
  - Typing an `@gmail.com` or Google Workspace address fills `smtp.gmail.com:587` and `imap.gmail.com:993`.
  - The Gmail note from the frame appears under the fields.
  - "Test connection" and "Connect" show the server's reason under the form on failure.
  - The footnote copy is in the frame.
- A non-admin sees the list read-only with "Only an admin can connect mailboxes."
- The empty state reads "Connect a mailbox to start sending sequences." with the form open.

- [ ] **Step 1:** Write `mailboxes.spec.tsx` with these cases:
  - `typing a gmail address fills the Gmail hosts`
  - `a failed connect shows the server reason`
  - `the password is never shown after connecting`
  - `a paused mailbox shows its reason`
  - `DKIM missing is red`
  - `a USER sees no Connect form`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: manage sales mailboxes`.

### Task 16: Sequences list, editor and enrollment (S#12)

**Files:**
- Create in `components/sales/sequences/`: `sequences.list.tsx`, `sequence.editor.tsx`, `step.card.tsx`, `enroll.dialog.tsx`, `sequences.spec.tsx`
- Modify: `components/sales/deal/deal.panel.tsx`, which gains "Enroll in a sequence" and the sequence status, and shows `EMAIL_SENT`, `REPLIED`, `OPT_OUT` and `TASK` activities in the timeline.

**Interfaces** (frame `A2fwu7HvRe`):
- **List:** each sequence card shows its name, steps, enrolled count and replies. "New sequence" opens the editor with `defaultSteps(locale)`.
- **Editor, left column:**
  - A step timeline with day markers. EMAIL steps have a subject and body; TASK steps have text. A disabled WhatsApp row reads "Only for contacts with opt-in · Group C".
  - Each `{{variable}}` is highlighted as a chip, and an "Insert variable" menu lists `SEQUENCE_VARIABLES`.
  - The word count and the >80-word warning.
  - "Add a step" (up to 7), plus remove and reorder.
  - The footer is shown greyed and read-only under each e-mail.
- **Editor, right column:**
  - "Preview for a contact": a deal picker, then the rendered message. A missing variable shows the amber box from the frame.
  - Below it, the stop rules copy.
- **Header:** Save, plus "Enroll deals", which opens `enroll.dialog`: pick deals from the pipeline (filters stage NEW and plan), pick a mailbox or "spread across mailboxes", then confirm. The result lists the skipped deals with reasons.
- **Deal panel:** "Enroll in a sequence" is shown when the deal has an e-mail and is not in an active sequence. While enrolled it shows "{sequence} · step {n} of {m}" with Stop.

- [ ] **Step 1:** Write `sequences.spec.tsx` with these cases:
  - `a new sequence starts from the four default steps`
  - `inserting a variable adds {{first_name}} at the cursor`
  - `the preview shows the missing variable warning`
  - `the footer cannot be edited`
  - `enroll shows skipped deals with their reasons`
  - `the deal panel hides Enroll while the deal is in a sequence`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: write sequences and enroll deals`.

### Task 17: Outbox (S#13, mobile 28)

**Files:** create in `components/sales/outbox/`: `outbox.tsx`, `outbox.item.tsx`, `mobile.outbox.tsx`, `outbox.spec.tsx`.

**Interfaces** (frames `3lLeDJPsgE` and `XW70KWGkJN`):
- **KPIs:** waiting, sent today over the total cap, and replies today.
- **Selection bar:** "{n} selected · …" with "Approve sends them today, in order, from {mailboxes}".
- **Groups by sequence:** an `OutboxItem` per message, with ready, held (amber, with reason) and blocked (red, struck through, only Skip) states.
- **Actions:** Edit opens an inline editor for subject and body that re-checks variables. "Approve {n}" and "Skip {n}" act on the selection.
- **Mobile 28:** cards with Skip, Edit and Approve, and a sticky "Approve {n} ready" bar.
- **Empty state:** "Nothing waiting. Enroll deals in a sequence to fill the outbox."

- [ ] **Step 1:** Write `outbox.spec.tsx` with these cases:
  - `a blocked item has only Skip`
  - `a held item shows goes out tomorrow at 08:00`
  - `Approve 8 sends the selected ids`
  - `an item with a missing variable cannot be approved until edited`
  - `mobile shows the sticky Approve bar with the ready count`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: approve sales e-mails in the outbox`.

### Task 18: Replies (S#14, mobile 29)

**Files:** create in `components/sales/replies/`: `replies.tsx`, `reply.detail.tsx`, `mobile.replies.tsx`, `replies.spec.tsx`.

**Interfaces** (frames `gkTESJ_gyy` and `kmjWrWcYF5`):
- **List:** `ReplyRow` items with the classification chip, a period select, and side filters by classification.
- **Detail:**
  - The header shows the contact and company, the replied subject and a `ConsentBadge`.
  - The message snippet shows the detected words highlighted.
  - "What Postiz did" lists the activities.
  - Actions: "Open the deal", Interested / Not now for a NEW reply, "Link to a deal" for an unmatched one (a deal search picker), and "Not an opt-out, undo" for admins (only if Task 9 exists).
- **Mobile 29:** filter pills, and the open reply expands in place.

- [ ] **Step 1:** Write `replies.spec.tsx` with these cases:
  - `an opt-out reply shows what Postiz did`
  - `Interested classifies the reply`
  - `an unmatched reply can be linked to a deal`
  - `undo is hidden for a USER`
  - `mobile expands the selected reply in place`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run; expect PASS.
- [ ] **Step 4:** Commit `feat: read and classify sales replies`.

### Task 19: Scraper card, quota choice, Engagement on the board

**Files:**
- Modify:
  - `components/sales/settings/sources.settings.tsx` (and its mobile counterpart)
  - `components/sales/search/quota.dialog.tsx`, `search.form.tsx`
  - `components/sales/pipeline/deal.card.tsx`
  - `settings.spec.tsx`, `search.spec.tsx`, `pipeline.spec.tsx`

**Interfaces:**
- **Sources (frame `Z3wkTTOd8q`):**
  - The "Free scraper" card is rendered only when `scraper.available`.
  - Turning it on opens a confirmation with the notice verbatim from §6.3, then shows "Turned on by {name} on {date} · results are marked Source: scraper".
  - It is admin only.
- **Quota dialog (S#2b) and the no-key state of Search (S#2):** a further choice, "Use the free scraper", appears when the scraper is available and on, and sends `confirm: 'use_scraper'`. When it is available but off, admins see a link to turn it on.
- **Deal card:** the Engagement chip uses the effective value from the API. `state="ready"` (Ready for a call) is shown when the API says `ready: true`.

- [ ] **Step 1:** Extend the specs with these cases:
  - `the scraper card is hidden when not available`
  - `turning the scraper on asks to confirm the notice`
  - `the quota dialog offers Use the free scraper only when it is on`
  - `a ready deal shows Ready for a call`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run all sales specs, backend and frontend; expect PASS. Check the frontend `tsc` baseline and Prettier.
- [ ] **Step 4:** Commit `feat: offer the free scraper and show engagement on the board`.

### Task 20: CNPJ search on the Search screen and in Sources (frames 30, 31)

**Files:**
- Modify:
  - `components/sales/settings/sources.settings.tsx` and `mobile.settings.tsx`
  - `components/sales/search/search.form.tsx` and its mobile form
  - `settings.spec.tsx`
  - `search.spec.tsx`
- Create: `components/sales/search/cnae.picker.tsx`, `city.picker.tsx`

**Interfaces:**
- **Sources (frame 31 `xAiLXVJnk3`):** a "CNPJ search (CNAE + city)" section with one card per `cnpjSearch` provider.
  - **Card contents:**
    - the title;
    - badges: "Free plan" when `plans` has `free`, and "Paid" when it has `paid`;
    - a "Create an account" link to `signupUrl`;
    - a key field with Connect, then "Test again" and Remove, as on A's Google card;
    - one `UsageMeter` per SKU, labelled "counted by Postiz";
    - a "Use for CNPJ searches" radio that calls `setCnpjProvider`.
  - **Section note:** "Data from the Receita Federal registry. Phones and e-mails are often the accountant's."
  - **Permissions:** only an admin can edit; others see the section read-only.
- **Search (frame 30 `t6TfIiNE3f`):**
  - **Mode switch:** a segmented control at the top, "Google Maps | CNPJ (CNAE + city)".
  - **CNPJ mode fields:**
    - **CNAE picker:** searches `useIbgeCnaes(q)` and shows the chosen CNAEs as chips "5611-2/01 Restaurantes", at most 5.
    - **City picker:** `useIbgeMunicipalities(q)`, shown as "São Paulo · SP".
    - **Source:** a select of the connected sources, preset to the default.
    - **Limit:** at most 200.
  - **Plan ICP:** "Use plan ICP" fills the CNAEs from the plan's categories that are codes.
  - **No connected source:** the form shows "Connect a CNPJ source in Sources" with a link instead.
  - **Estimate:** it shows the chosen source's meter line, as A's estimate does.
  - **Mobile:** the same fields, stacked.

- [ ] **Step 1:** Extend the specs with these cases:
  - `the CNPJ mode needs a CNAE and a city`
  - `the CNAE picker stops at 5`
  - `without a CNPJ source the form links to Sources`
  - `a provider card shows Free plan and Paid badges`
  - `a CNPJ source key is never rendered after connecting`
  - `Use for CNPJ searches calls setCnpjProvider`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run all sales specs; expect PASS. Check the frontend `tsc` baseline and Prettier.
- [ ] **Step 4:** Commit `feat: search companies by CNAE and city`.

### Task 21: Privacy page, reached only by link (frame 32)

**Files:**
- Create:
  - `apps/frontend/src/app/(app)/(site)/sales/privacy/page.tsx`
  - `components/sales/privacy/privacy.page.tsx`
  - `privacy.spec.tsx`
- Modify:
  - `components/sales/settings/opt.out.list.tsx`
  - `sources.settings.tsx`

**Interfaces (frame 32 `KTcibVYije`):**
- **Route:** `/sales/privacy`.
  - **Navigation:** it is never added to `SalesNav` or to the Settings sub-links.
  - **Links:** the only way in is a small text link, "Privacy and data erasure (LGPD)". It sits at the bottom of the opt-out list and at the bottom of Settings.
  - **Permissions:** it is admin only. A USER sees "Only an admin can erase data."
- **Sections:**
  1. **"Erase a person's data":**
     - **Find:** fields for e-mail, phone, CNPJ and domain, where any one is enough, and a "Find" button that shows the counts per kind with masked values.
     - **Erase:** "Erase permanently" opens a confirmation dialog, then shows the result counts.
     - **Copy:** "Their e-mail, phone and domain stay on the opt-out list as a code, so they are never contacted again."
  2. **"Erase deleted records":**
     - **Copy:** "Companies and contacts you deleted still keep their name, phone and e-mail. This erases them for good."
     - **Action:** a "Start" button. A running erasure shows its progress from the history.
  3. **"Erase all Sales data"** (red zone):
     - It lists what is erased and what stays, as in Task 12.
     - Its button stays disabled until the organization's name is typed exactly.
  4. **History:** a table of kind, by, date, status and counts. It polls every 5 s while one erasure is `RUNNING`.

- [ ] **Step 1:** Write `privacy.spec.tsx` with these cases:
  - `the sales nav has no privacy entry`
  - `the opt-out list links to the privacy page`
  - `a USER sees the admin-only note`
  - `find shows counts and never the full e-mail`
  - `erase everything stays disabled until the organization name is typed`
  - `the history polls while an erasure runs`

  Run; expect FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Run all sales specs; expect PASS. Check the frontend `tsc` baseline and Prettier.
- [ ] **Step 4:** Commit `feat: add the sales privacy page`.

---

## Execution notes for the controller

- **Branch:** work on `feat/sales-group-b`, created from `dev` at `48c1b3d3`.
- **Task order:**
  - Backend: 1 → 13 in order. Task 9 runs only if the user keeps the undo.
  - Frontend: 14 runs after 13; tasks 15–21 can follow in any order.
- **After task 21:** per CLAUDE.md, dispatch one agent to compare the new code with existing patterns.
  - Backend references: `prospect-sources` (the registry), `ads.draft.service.ts` (a second service beside the main one) and A's sales workflows.
  - Frontend references: `components/sales` from A.
- **Manual check before handing over** (`pnpm dev`, a Gmail test account with an app password):
  1. Connect the mailbox and check the DNS chips.
  2. Write a 3-step sequence and enroll 2 deals.
  3. Approve D1 and watch it arrive.
  4. Reply "sair" from the recipient and see the opt-out, the blocked D5 and Lost.
  5. Click the unsubscribe link from the other recipient.
  6. Turn the scraper on with a local gosom container and run a 10-business search.
  7. Connect a free CNPJá key and search one CNAE in one city with a limit of 10. Accept 2 and check that the company's source is CNPJ.
  8. Open `/sales/privacy` from the opt-out list's link. Erase one accepted company's e-mail, then run "Erase deleted records".
