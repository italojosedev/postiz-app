# Sales (prospecting, outreach, pipeline) — Design Spec

**Date:** 2026-12-05
**Research behind it:** `reports/Prospecção e vendas por segmento.md` and its notes in
`research_notes/Prospecção e vendas por segmento/` (lead sources, LGPD, WhatsApp and e-mail rules,
playbooks per segment, open-source repos evaluated).
**Design source:** none yet. The screens are designed in Doop **after** this spec, from the screen
inventory in §8 (user decision). Order: Doop frames for a group's screens come before that group's
frontend tasks; backend and orchestrator tasks of the group can start in parallel. Frame numbers below (`S#3`) refer to that inventory; once the Doop page exists, its
link goes here and the frames are named "Sales — 3 · Search".

## 1. Intent

Postiz gets a **Sales** area next to Posts and Ads. An organization finds businesses that may need
what it sells (Google Maps and other sources), sees why each one is a good fit, **decides** who is
worth contacting, contacts them by e-mail (and by WhatsApp once they agree), follows each deal on a
pipeline, and wins back customers it lost. A sales plan, drawn as a mind map, says how many contacts
the goal needs and what to say to them.

**Who it is for (user decision).** A feature of the product for **every organization**, like Ads:
agencies and small businesses prospecting their own customers. The Postiz team is the first user
(selling Postiz, art/social-media services and Gamelo).

**Why it is built this way.**
- Posts produce the proof (a sample feed, a published audit), Ads produce conversations with consent,
  and Sales connects both to a person who decides. That loop is what scrapers and CRMs on their own
  cannot do.
- Nothing is ever sent because a search found someone. **Search → review → a person decides →
  outreach** (user decision). Every message goes through a human approval in an outbox.
- Same shape as Ads (user decision, approach 1): a self-contained module with its own data, pages
  and approve action; the Approvals queue only *reads* it later.

**Delivery order:** group **A** (find, review, pipeline, plans — no message leaves Postiz), then
**B** (e-mail outreach, sequences, outbox, replies, scraper fallback), then **C** (WhatsApp, AI,
leads from ads, checkout recovery, platform quota, Approvals). Each group ships working on its own.

## 2. Goals, non-goals, anti-goals

**Goals**
- A: search businesses on Google Maps (organization's own Google key) and enrich them with CNPJ data;
  a review list where a person accepts or discards each candidate; companies and contacts; a pipeline
  board (new business) and a separate win-back board; manual add and CSV import; a suppression
  (opt-out) list; sales plans with a reverse-funnel calculator and a mind map, with presets per
  segment.
- B: connect the organization's mailboxes; sequences (cadences) of e-mail + manual tasks; an outbox
  where a person approves sends; replies read back into the deal; opt-out words stop everything;
  engagement score; the free scraper fallback after the Google free quota (opt-in per organization).
- C: WhatsApp through the official Cloud API, only for contacts with opt-in; ad leads (any landing
  link, not only WhatsApp) enter Sales as contacts with consent; AI writes first messages, the
  sales plan mind map and a "sample feed" for a prospect from the Brand Hub; checkout recovery
  (expired Pix, unpaid boleto, declined card) from the sales sources of Ads C; platform quota for
  Google per plan; Approvals reads the outbox.

**Non-goals**
- No dialer, call recording or SMS.
- No Instagram/LinkedIn/TikTok scraping or DM automation (Terms of Service; not researched enough).
- No unofficial WhatsApp (Baileys, Evolution in Baileys mode, WAHA web) anywhere in the product.
- No change to Ads models or screens in A and B. No change to the existing Approvals feature until C.
- Sales data is **not** added to the public API, webhooks or the brand context export
  (exposing it is a separate decision, CLAUDE.md). The MCP is the exception, decided on
  2026-12-14: see `2026-12-14-mcp-sales-design.md`.

**Anti-goals (a failure even if it "works")**
- A message reaches someone who did not pass through a human decision, or who opted out.
- A cold WhatsApp message (no opt-in recorded) leaves Postiz.
- A number or score shown that Postiz did not measure or cannot explain ("why 82?" must always have
  an answer listing the signals).
- A Google bill the organization did not see coming: the cost of a search is shown before it runs,
  and passing the free quota never happens silently.
- Personal data kept without its origin and legal basis, or CPFs of company partners stored at all.
- Provider-specific `if` branches in generic code (CLAUDE.md): Google, scraper, CNPJ, SMTP, Gmail,
  WhatsApp logic lives only in their provider classes.

## 3. Constraints (from CLAUDE.md, the codebase and the research)

- Backend layers DTO → Controller → Service → Repository; logic in `libraries/nestjs-libraries`
  (new folder `src/database/prisma/sales/`), controller `apps/backend/src/api/routes/sales.controller.ts`.
  Prisma only, no raw SQL.
- Frontend: Vite React, Tailwind 3 with existing tokens (no `--color-custom*`), **native components
  only** (no npm UI packages — the mind map is a native component, not Markmap), one SWR hook per
  fetch via `useFetch`, translations with `useT` / `t(key, default)`. Components in
  `apps/frontend/src/components/sales/`, routes under `/sales`.
- Orchestrator: every Sales workflow and activity is **new** (`sales.*.workflow.ts`,
  `sales.activity.ts`); nothing on `origin/main` is edited; activity parameters never change once
  merged.
- Credentials (Google key, mailbox passwords/tokens, WhatsApp tokens) are encrypted with
  `AuthService.fixedEncryption` (as `ThirdParty.apiKey`), never returned to the frontend; repository
  writes on credential models use a `select` with only what the caller needs.
- Every server-side fetch of a URL that came from a source or a user (website checks, scraper
  results) goes through `getSsrfSafeDispatcher()`.
- Webhook-invoked code (WhatsApp inbound, ad leads, payment events in C) never throws; it logs and
  returns 200.
- Production has many users: all models additive; every new column on an existing model has a
  default or is nullable.
- **Name collision:** Ads C reserves `SalesSource` for payment gateways. Lead sources here are
  **`ProspectSource*`**, never `SalesSource`.
- **Legal (research):** LGPD legitimate interest for B2B e-mail with transparency, minimization,
  record of processing and opt-out; WhatsApp Business Policy requires that the person gave the number
  and opted in; Google Maps terms forbid scraping (the scraper is the organization's opt-in choice,
  §6.3). The module ships with a legal review item before C goes to production (§12).

## 4. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| 1 | **Self-contained Sales module** (own models, outbox, Temporal workflows, own provider interfaces for sources and channels); Approvals reads it later | More tables; nothing in production is touched; same path as Ads | **Chosen by the user** |
| 2 | E-mail/WhatsApp as providers on the existing `Integration` model | Reuses connection screens; but `Integration` is built for publishing posts — 1:1 conversations, sequences and replies do not fit, and every `Integration` reader would have to branch | Rejected |
| 3 | External CRM (Twenty, Krayin) or Garimpo running beside Postiz | Less code; a second system with another login and licence, not linked to posts and ads; Garimpo sends cold WhatsApp through Baileys by default | Rejected |

Reference projects (concepts only, no code imported): Sellbird (outbox approval, consent gate,
pre-send checks), ProspectOS (website diagnosis), google-maps-scraper-kit (intent signals),
gosom/google-maps-scraper (the scraper service itself, MIT, run as a separate container).

## 5. Access and scope

- Sales is **scoped to the current organization** (like Posts), not across organizations like Ads:
  a sales rep works one organization's pipeline. *(Builder call.)*
- Every role (USER, ADMIN, SUPERADMIN) can search, review, work deals, write plans and approve sends
  of the deals they own. Connecting sources and mailboxes, turning the scraper on, editing the
  suppression list and deleting data: ADMIN/SUPERADMIN. *(Builder call.)*
- Menu item "Sales" in `top.menu.tsx`, path `/sales`, after Ads.
- **Rollout (user decision): first enabled organizations only, then paid plans.**
  - Phase 1: `Organization.salesEnabled Boolean @default(false)`, turned on by a SUPERADMIN for chosen
    organizations (the Postiz team first). The menu item, routes and every `/sales` endpoint require
    it (a guard on the controller; the frontend hides the item).
  - Phase 2: access by subscription tier — every paid tier (STANDARD and up) gets Sales, FREE sees an
    upgrade prompt, with per-tier limits (searches per month, contacts, mailboxes) added to
    `pricing.ts`. Limit numbers are set when phase 2 starts, from phase 1 usage.
  - When billing is disabled (self-hosted), Sales is available to every organization, as the menu
    already does for other gated items (`!billingEnabled`).
  - Enabling never removes access: an organization enabled in phase 1 keeps Sales in phase 2 if it
    is on a paid plan; the flag stays as an override for the team's own organizations.

## 6. Sources: how a search finds businesses

### 6.1 Provider interface

A new `ProspectSourceProvider` (abstract class + decorator registry, like `ThirdPartyAbstract` /
`@ThirdParty` in `libraries/nestjs-libraries/src/3rdparties`):

```ts
search(query: { text, city?, lat?, lng?, radiusKm?, limit }): Promise<{ candidates: RawCandidate[], usage: UsageLine[] }>
details(refs: string[]): Promise<{ candidates: RawCandidate[], usage: UsageLine[] }>   // optional
checkConnection(credentials): Promise<boolean>
```

`RawCandidate` is source-neutral: `{ sourceRef, name, address, city, lat, lng, phone?, website?,
rating?, reviewsCount?, categories[], businessStatus?, cnpj?, extra }`. `UsageLine` is
`{ sku, count }`. Generic code never asks which provider it is.

Implementations:
- **`GooglePlacesProvider`** (A) — Places API (New) with the organization's key. Text Search for
  ids/basic fields, Place Details only for candidates shown in the review list. The builder verifies
  the field → SKU mapping in Google's docs at build time (phone, website, rating and opening hours are
  Enterprise per the research) and keeps the field masks minimal.
- **`CnpjLookupProvider`** (A) — enrichment by CNPJ (public lookup API; the builder picks one with
  free use and records it). Google never returns a CNPJ, so in A the CNPJ comes from **the company's
  homepage** (the website check already fetches it; a CNPJ pattern, numeric or alphanumeric, with a
  valid check digit, is extracted), from a CSV column, or typed by a person. When one is found during
  a search, enrichment runs automatically in the search workflow. *(Builder-check answer, builder call.)* Fills legal name, CNAE, size, opening date, Simples/MEI, registered phone
  and e-mail. Accepts **alphanumeric CNPJs** (issued since July 2026). Partner names and CPFs are
  never stored.
- **`MapsScraperProvider`** (B) — calls a gosom/google-maps-scraper container through its REST API.
- **CNPJ search by CNAE + city** (B, **open**, §12) — needs the monthly Receita Federal dump loaded
  somewhere or a paid API.

### 6.2 Usage and cost (A)

- `ProspectUsage` counts, per organization, provider, SKU and calendar month, what was used.
- Before a search runs, the Search screen shows the estimate: "About 60 businesses · uses 60 of your
  1,000 free Enterprise calls this month (Google)". Numbers come from the counters and a constant
  table of free caps per SKU (10k Essentials / 5k Pro / 1k Enterprise per the research; one constant,
  checked at build time).
- When a search would pass the free cap, it stops before running and asks: **Continue on my key
  (Google bills you)**, **Use the free scraper** (only when §6.3 allows), or **Cancel**. Never silent.
- *(Builder-check answer, builder call.)* Google's free caps belong to the whole Google billing
  account, so Postiz's counters cannot see use outside Postiz. The meter is labelled **"counted by
  Postiz"**, S#9 tells the admin to set a quota cap in Google Cloud, and Sources has a **hard monthly
  limit per SKU** (default = the free cap) above which Postiz refuses to call Google with that key,
  even if the user clicks "Continue on my key", until an admin raises it.

### 6.3 Free scraper fallback (B, user decision)

- Exists only when the instance admin sets `GMAPS_SCRAPER_URL` (a gosom container). Otherwise the
  option is not shown.
- Each organization turns it on in Sources (S#9) after a notice: "This collects data from Google Maps
  without Google's permission, which goes against Google's terms. Your organization chooses to use it."
  Who turned it on and when is stored.
- Used only after the organization's free Google quota for the month is used up, or when the
  organization has no Google key at all (builder call: a free path for organizations without a key).
- Scraper results go through the same pipeline (dedupe, signals, review list) and are marked
  "Source: scraper".

### 6.4 Platform quota (C, user decision)

A `PlatformGooglePlacesProvider` using Postiz's key with a per-plan monthly quota; same interface,
same counters, chosen when the organization has no key of its own. Prices and quotas per plan: open
(§12).

### 6.5 Dedupe and origin

Candidates are matched to existing companies by `placeId`, then CNPJ, then normalized phone, then
website domain. Every company and contact keeps `source`, `sourceRef`, `sourceFetchedAt` and
`legalBasis` (LGPD record of processing).

## 7. Signals and scores

**Where things live.** Plan-neutral **signals** live on `SalesCompany.signals` (no website, low
rating, opened < 12 months…). **Fit** is computed against a plan's ICP and therefore lives on the
**candidate** (the search's plan) and on the **deal** (the deal's plan), with its parts. Without a
plan (manual add, CSV, search with no plan) Fit uses only the need/contact rows of the table below and
the ICP rows score 0, which the "why" popover says. Moving a deal to another plan recomputes its Fit.
*(Builder-check answer, builder call.)*

**Fit (0–100), group A.** Computed server-side when a candidate is created, a deal is created or
moved to another plan, or the company is refreshed. Stored with its parts, so the UI can show *why*:

| Signal | Source | Example points (constant table, tuned later) |
|---|---|---|
| no website | Places / scraper | +20 |
| website does not answer or is not https (SSRF-safe GET, 5 s) | check | +10 |
| rating < 4 or fewer than 10 reviews | Places | +15 |
| category in the plan's ICP categories | Places / CNAE | +20 |
| inside the plan's city / radius | Places | +10 |
| company opened < 12 months (CNPJ) | CNPJ | +10 |
| has phone / has e-mail | any | +5 / +10 |
| closed permanently / out of ICP / already a customer / suppressed | any | disqualifies (score 0, reason shown) |

Signals the research says Postiz cannot measure reliably (whether a business runs Meta ads, Instagram
inactivity) are **not** in A; they may come in C only with a real source.

**Engagement (0–100), group B.** From replies, clicks on the preview link and meetings; loses 40 %
per month without activity. A deal is marked **"Ready for a call"** when Fit ≥ 70 and Engagement ≥ 60
(thresholds per organization in settings, defaults from the research).

## 8. Screens (inventory for Doop)

Desktop and mobile for each, matching the app layout (mobile breakpoint as Ads/Approvals,
`max-width: 1025px`). Each item lists the states the Doop frames must show.

| # | Screen | Group | States to design |
|---|---|---|---|
| S#1 | **Sales home / Pipeline board** (`/sales`) — columns: New, In sequence, Replied, Meeting, Qualified, Proposal, Negotiation, Won, Lost (Lost requires a reason); tabs New business / Win-back; filters owner, plan, score | A | empty (first use: "Find businesses" CTA), board with cards (company, contact, score chips, next action, days in stage, owner), drag between stages, stale card (over max days), mobile as stage list with swipe |
| S#2 | **Search** (`/sales/search`) — what (text or ICP from a plan), where (city / map radius), source shown, cost estimate | A | ready, estimate within free quota, estimate passing free quota (the 3-choice dialog of §6.2), running (progress, can leave page), no key connected (link to S#9), error |
| S#3 | **Review list** (`/sales/search/:id`) — candidates of a search with Fit score and signal chips; accept / discard one or many; "why this score" popover | A | loading details, list, bulk select, all reviewed, duplicates already in the pipeline (shown, not re-added), disqualified group collapsed |
| S#4 | **Company detail** (`/sales/companies/:id`) — data with origin per field, signals and score, contacts, deals, activity timeline, website check, CNPJ enrich button | A | full, partial data, suppressed (banner, actions disabled), refreshing |
| S#5 | **Deal side panel / detail** — stage, value, owner, next action, plan, notes, activities, lost reason, "reopen as win-back" | A | new, lost with reason, won, win-back reopened (link to original) |
| S#6 | **Add / import** — manual company + contact form; CSV import with column mapping and preview, origin and legal basis required | A | form, CSV mapping, preview with errors, rows matching suppression skipped (count shown), done |
| S#7 | **Sales plans list** (`/sales/plans`) | A | empty with presets gallery, list |
| S#8 | **Sales plan editor** (`/sales/plans/:id`) — left: goal, ticket, cycle, conversion rates per stage → reverse funnel (contacts/week needed); right: mind map (native, collapsible) of the plan's Markdown; preset picker; "planned vs actual" per stage | A (actual numbers from A data; "Write with AI" in C) | preset applied, editing a branch, funnel numbers, actual vs planned, mobile (map collapses to outline) |
| S#9 | **Sources & settings** (`/sales/settings`) — Google key (connect/test/remove), usage meter per SKU this month, scraper toggle with notice (B), score thresholds, stale-days per stage | A (+B toggle) | no key, key connected, key invalid, usage near/at free cap, scraper not available on this instance, scraper on |
| S#10 | **Suppression list** (`/sales/settings/opt-outs`) — e-mail, phone, domain; reason; date; add manually; never deleted (only admins can view) | A | empty, list, add |
| S#11 | **Mailboxes** (`/sales/settings/mailboxes`) — connect SMTP/IMAP or Gmail; daily cap; DNS check (SPF/DKIM/DMARC) shown as pass/fail | B | none, connected, failing check, paused for bounces |
| S#12 | **Sequences** (`/sales/sequences`, `/sales/sequences/:id`) — steps: e-mail (subject, body with variables), wait N days, manual task (call, LinkedIn); stop rules | B | list, editor, variable missing warning, preview for a contact |
| S#13 | **Outbox** (`/sales/outbox`) — messages ready to go, grouped by sequence; approve / edit / skip, one or many; pre-send checks (missing variable, suppressed, cap reached) | B | empty, list, blocked item with reason, approving |
| S#14 | **Inbox / replies** — replies matched to deals; classify (interested, not now, opt-out, out of office); opt-out words in Portuguese stop all sequences | B | list, opt-out detected, unmatched reply |
| S#15 | **WhatsApp connection & conversation** — Cloud API number, templates, opt-in status per contact, 24 h window indicator | C | not connected, connected, contact without opt-in (send disabled with reason), window closed (template only) |
| S#16 | **Sample feed for a prospect** — AI makes 3–9 posts in the prospect's brand look, side by side with their current feed, attach to e-mail | C | generating, ready, failed |
| S#17 | **Recovery** — checkout recovery queue (expired Pix, unpaid boleto, declined card) from Ads sales sources | C | empty (no sales source), queue, recovered |

Shared components the Doop page should define: ScoreChip (Fit / Engagement with tooltip), SignalChip,
SourceBadge (Google / Scraper / CNPJ / CSV / Ad lead / Manual), StageColumn, DealCard, UsageMeter,
MindMap (node, collapsed node, edge), FunnelStep, ConsentBadge (email OK / WhatsApp opt-in / opted
out).

## 9. Sales plans and the mind map (A)

- `SalesPlan` holds: name, preset, goal (money, period), average ticket, sales cycle days, conversion
  rate per stage, ICP (categories/CNAEs, cities/radius, size, disqualifiers), offers, cadence
  outline, objections, and a **Markdown** body.
- **Reverse funnel**: goal ÷ ticket = deals; each stage divided by its rate back to contacts; ÷ weeks
  in the period = contacts per week. Shown live; "actual" counts come from deals linked to the plan.
- **Source of truth** *(builder-check answer, builder call)*: the **structured fields** (goal,
  ticket, cycle, rates, ICP) are edited in the form on the left and are what Search and Fit read. The
  **Markdown** holds only the narrative branches (offers, cadence, objections, scripts, notes). No
  Markdown → JSON parsing.
- **Mind map**: a native component renders one tree: a root with the plan name, read-only branches
  generated from the structured fields (clicking one focuses its form field), and the Markdown's
  headings and lists as editable branches. Collapsible, SVG or nested flex, pan/zoom on desktop,
  outline on mobile; export as PNG/SVG is a builder option. No npm mind-map library.
- **Presets** (static content in the frontend, translated): Digital services, Digital products,
  Physical services, Physical products, Marketing / creative (Postiz-like), SaaS. Each fills ICP,
  offers, cadence, objections and default rates from the research (marked "starting values — replace
  with your own after 30 days").
- The ICP of a plan feeds the Search screen and the Fit score.
- C: "Write with AI" drafts the Markdown from a brief and the Brand Hub, through the existing agent
  LLM setup.

## 10. Data model (A, then B and C outlined)

All new models; names prefixed to avoid collisions. Sketch (builder finalizes types and indexes):

```prisma
enum SalesStage      { NEW IN_SEQUENCE REPLIED MEETING QUALIFIED PROPOSAL NEGOTIATION WON LOST }
enum SalesWinBackStage { ELIGIBLE REQUALIFY NEW_OFFER IN_SEQUENCE REENGAGED REOPENED CLOSED }
enum SalesPipeline   { NEW_BUSINESS WIN_BACK }
enum SalesReview     { PENDING ACCEPTED DISCARDED }
enum SalesSuppressionKind { EMAIL PHONE DOMAIN }

model ProspectSourceAccount {   // credentials per org and provider (encrypted)
  id, organizationId, provider String, credentials String /* encrypted */, status,
  scraperOptInAt DateTime?, scraperOptInById String?, createdAt, updatedAt, deletedAt
  @@unique([organizationId, provider])
}
model ProspectUsage { id, organizationId, provider, sku, month String /* YYYY-MM */, count Int
  @@unique([organizationId, provider, sku, month]) }
model ProspectSearch { id, organizationId, planId?, query Json, provider, status, found Int,
  createdById, createdAt, finishedAt?, failure Json? }
model ProspectCandidate { id, searchId, organizationId, companyId?, raw Json, fitScore Int,
  fitParts Json, review SalesReview @default(PENDING), reviewedById?, reviewedAt? }

model SalesCompany { id, organizationId, name, legalName?, cnpj?, placeId?, address?, city?,
  lat?, lng?, phone?, website?, rating?, reviewsCount?, categories String[], cnae?, openedAt?,
  signals Json, source, sourceRef?, sourceFetchedAt,
  legalBasis String, createdAt, updatedAt, deletedAt?
  @@unique([organizationId, placeId]) @@unique([organizationId, cnpj]) }
model SalesContact { id, organizationId, companyId?, name?, role?, email?, emailStatus?, phone?,
  whatsappOptInAt?, whatsappOptInSource?, source, legalBasis, createdAt, updatedAt, deletedAt? }
model SalesDeal { id, organizationId, companyId, contactId?, planId?, pipeline SalesPipeline,
  stage SalesStage?, winBackStage SalesWinBackStage?, valueCents Int?, currency, ownerId,
  nextActionAt?, nextAction?, stageChangedAt, lostReason?, reopenedFromId?, winBackOfId?,
  fitScore Int @default(0), fitParts Json?, engagement Int @default(0),
  createdAt, updatedAt, deletedAt? }
model SalesActivity { id, organizationId, dealId?, contactId?, kind, body?, meta Json?, byId?, at }
model SalesSuppression { id, organizationId, kind SalesSuppressionKind, valueHash String,
  valueHint String /* masked */, reason, byId?, at  @@unique([organizationId, kind, valueHash]) }
model SalesPlan { id, organizationId, name, preset?, goalCents?, currency, period, ticketCents?,
  cycleDays?, rates Json, icp Json, markdown String, createdById, createdAt, updatedAt, deletedAt? }
```

- `Organization` gains `salesEnabled Boolean @default(false)` (rollout flag, §5).
- **Suppression is checked before any send and before import**; it stores a hash of the normalized
  value (so the list survives the deletion of the contact) and a masked hint for display.
- **Deleting a contact or company** (LGPD request) soft-deletes it and adds its e-mail/phone to the
  suppression list. *(Builder call; the legal review in §12 may change retention.)*
- **Win-back** *(builder-check answer, builder call)*: a LOST deal is **never changed** — it keeps
  its stage, reason and plan, so plan counts stay true. Lost reasons are a fixed list, each with
  "win back after N days" or "never" (e.g. price 60, timing 90, no answer 120, not ICP never;
  per-organization settings). A daily sweep workflow `salesWinBackSweepWorkflow` creates a **separate**
  deal with `pipeline = WIN_BACK`, `winBackStage = ELIGIBLE` and `winBackOfId` pointing at the lost
  deal. "Reopen" on a win-back deal sets it to REOPENED and creates a new NEW_BUSINESS deal linked by
  `reopenedFromId`. A deal row only ever uses the stage field of its own pipeline (`stage` for
  NEW_BUSINESS, `winBackStage` for WIN_BACK); `updateMany` guards on that field. Won-then-churned
  customers can be added to win-back by hand in A (automatically from payment data in C).

**B adds:** `SalesMailbox` (encrypted credentials, daily cap, sentToday, status, DNS check result),
`SalesSequence` + `SalesSequenceStep`, `SalesEnrollment` (deal × sequence, current step, status),
`SalesOutboxMessage` (rendered subject/body, due at, status WAITING_APPROVAL/APPROVED/SENT/SKIPPED/
BLOCKED + reason, approvedById), `SalesReply` (raw headers kept minimal, classification).
**C adds:** `SalesWhatsappAccount`, `SalesWhatsappMessage`, link `AdLead → SalesContact`, recovery
items from Ads' `AdOrder`.

## 11. Behaviour per group

### 11.1 Group A — find, review, pipeline, plans (no message leaves Postiz)

- **Search** runs as a new Temporal workflow `salesProspectSearchWorkflow` (search → details for up
  to `limit` → website checks → CNPJ enrich when a CNPJ is known → dedupe → fit score → candidates).
  The page polls `GET /sales/searches/:id` while running; the user can leave.
- **Review**: Accept creates (or links) `SalesCompany` + `SalesContact` from the candidate and a
  `SalesDeal` in NEW on the chosen plan, owned by the reviewer. Discard records who and why; the same
  place is not offered again in later searches unless the user asks to "show discarded".
- **Pipeline**: stage changes write `SalesActivity` and `stageChangedAt`; LOST requires a reason; a
  card is "stale" after the per-stage max days (settings). Transitions use `updateMany` with the
  expected stage in `where` (as Ads/Approvals) so two people cannot move the same card twice.
- **Plans**: §9. Actual-vs-planned counts read deals by `planId`.
- **Import CSV**: mapping + preview; rows without origin/legal basis are refused; suppressed rows
  skipped and counted.

### 11.2 Group B — e-mail outreach (still human-approved)

- **Mailboxes**: provider interface `SalesChannelProvider` (`send`, `fetchReplies`, `checkDns`,
  `checkConnection`) with `SmtpImapChannel` only in B (Gmail and Google Workspace connect through
  SMTP/IMAP with an app password). A `GmailChannel` over the Gmail API needs Google's restricted
  scopes, app verification and a yearly security assessment for the Postiz OAuth client, so it is
  **deferred** until the user decides to take that on. *(Builder-check answer, builder call.)* Each mailbox has a daily cap
  (default 30, max 50 while the domain is new — research numbers, constants). No open-tracking pixel.
  Every e-mail carries the origin sentence ("We found your business on {source}") and a one-click
  unsubscribe (header + link) that writes the suppression list.
- **Sequences**: default preset from the research — D1 short e-mail (< 80 words), D3 manual task
  (call / LinkedIn), D5 e-mail written as a reply, up to 5–7 touches; WhatsApp step allowed only in C
  and only for contacts with opt-in.
- **Enrollment** starts a new workflow `salesSequenceWorkflow` per enrollment: each due step renders
  into `SalesOutboxMessage` (WAITING_APPROVAL) — **nothing is sent until a person approves it** in
  S#13. Approved messages are sent by an activity that re-checks suppression, caps and missing
  variables at send time.
- **Replies**: `salesReplyPollWorkflow` (IMAP/Gmail polling per mailbox) matches by thread / address,
  moves the deal to REPLIED, stops the sequence, and classifies; Portuguese and English opt-out words
  ("sair", "remover", "descadastrar", "não tenho interesse", "stop", "unsubscribe") suppress the
  contact.
- **Bounces** over 2 % in a day pause the mailbox.
- **Engagement score** (§7) updates on replies, clicks on links in the e-mail (redirect through a
  Postiz link that does not identify the reader beyond the enrollment) and meetings.
- **Scraper fallback**: §6.3.

### 11.3 Group C — outlined (one short round with the user before building)

- **WhatsApp** (`WhatsappCloudChannel` on the same `SalesChannelProvider` interface): the
  organization's own WABA number; send is **disabled** for contacts without `whatsappOptInAt`;
  templates only outside the 24 h window; utility vs marketing category respected; inbound webhook
  never throws. Opt-in sources: ad leads, a reply on another channel asking to continue on WhatsApp
  (recorded with the message), a form, or a contact who wrote first.
- **Ad leads**: whatever the campaign's landing link is (site, form, preview site, `wa.me`), a lead
  that Ads C records as `AdLead` with contact data becomes a `SalesContact` with source "Ad lead",
  the campaign as origin and the consent given on the form. This changes Ads' non-goal "no customer
  data from lead forms": the data is held by Sales, not Ads, and needs the user's go-ahead when C
  starts.
- **AI**: first-message drafts from company signals and the Brand Hub voice; plan Markdown; sample
  feed (S#16) through the existing AI image/post generation. All AI output is marked and editable,
  as in Ads B.
- **Recovery** (S#17): from Ads' sales sources (expired Pix in minutes, declined card within 30 min,
  boleto at +24 h and the day before due, abandoned cart at 30 min / 24 h / 48 h), sent only to
  buyers with a lawful basis, through the outbox.
- **Approvals** lists the outbox (and later AI-drafted sequences); approving there calls the same
  Sales service method.
- **Platform Google quota**: §6.4.

## 12. Open questions (owner: the user)

1. **Per-tier limits for phase 2** (searches, contacts, mailboxes per tier) — decided after phase 1
   usage (§5).
2. **CNPJ search by CNAE + city** (B): host the monthly Receita dump (tens of millions of rows, a
   monthly import job) or pay an API? A only does lookup by CNPJ.
3. **Platform Google quota** (C): price and quota per plan.
4. **Legal review** before B goes to production for all organizations: the legitimate-interest
   balancing test template, the origin sentence, retention after deletion, and the role of Postiz
   (processor) vs the organization (controller) in the terms of use.
5. **Ad lead data** (C): confirm Sales may keep name / e-mail / phone from ad lead forms (changes the
   Ads non-goal).

## 13. Builder calls (made here, open to correction)

- Sales scoped to the current organization; any role works deals, admins manage sources, mailboxes,
  scraper and suppression.
- Scraper also offered to organizations with no Google key (only where the instance has it).
- Fit score points table and Engagement decay as constants from the research, tuned later; signals
  Postiz cannot measure (ads running, Instagram activity) left out until a real source exists.
- Discarded candidates are not offered again unless asked.
- Deleting a contact adds it to the suppression list (hash).
- Default mailbox cap 30/day, no open tracking, origin sentence and one-click unsubscribe on every
  e-mail.
- Presets are static translated content in the frontend, not database rows.
- Native mind map component (Markdown → collapsible tree); no npm library.

## 14. Left to the builder

Component breakdown inside `components/sales/`, SWR hook names, exact Tailwind classes (following
existing components and the Doop tokens once the frames exist), DTO shapes, test layout (following
the Ads specs), translation keys, the CNPJ lookup API chosen, gosom REST endpoints and job polling.
