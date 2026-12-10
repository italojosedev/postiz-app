# Ads (paid media): status of the work

Spec: `docs/superpowers/specs/2026-12-04-ads-design.md`. Design: Doop canvas `qgnn0tOIMN`, page
`1NcZxoESI9`. Updated as each step finishes.

Last update: 2026-12-08

## Overview

| Group | What | Status |
|---|---|---|
| A | Screens on local data (list, form, detail, limits) | Done, merged into `dev` |
| B | The AI agent drafts a campaign; Brand Hub audience; product landing page | Done, merged into `dev` (`837ac29c`) |
| C1 | Meta and Google Ads: connect an account, publish, pause, resume, budget; Connections and Platforms screens | Done, merged into `dev` (`97cd9a23`). Plan: `docs/superpowers/plans/2026-12-06-ads-c1-platforms.md` |
| C2 | Hourly metrics, hard spending limit, monthly reset | Done, merged into `dev` (`78a4f89a`). Plan: `docs/superpowers/plans/2026-12-07-ads-c2-metrics.md` |
| C3 | Stripe / Pagar.me / Mercado Pago, lead webhook, orders without tracking, ROAS alert | Done, merged into `dev` (`dfe80206`). Plan: `docs/superpowers/plans/2026-12-07-ads-c3-sales.md` |
| C4 | Telegram alerts (separate "Postiz Ads" bot, /start link) and in-app notifications | Done, merged into `dev` (`ebad8b82`). Plan: `docs/superpowers/plans/2026-12-07-ads-c4-alerts.md` |
| C5 | V2 proposals | Done, merged into `dev` (`5d746600`). Plan: `docs/superpowers/plans/2026-12-08-ads-c5-v2.md` |
| C6 | Approvals reads ad campaigns | Done on `feat/ads-c6-approvals`, final review and its fix wave reviewed clean; not merged into `dev` yet. Plan: `docs/superpowers/plans/2026-12-08-ads-c6-approvals.md` |

## C6 tasks (branch `feat/ads-c6-approvals`)

User decisions 2026-12-08: ad items join the same Approvals queue (→ approve, ← back to draft / discard with a confirm, ↓ rewrite only for V2, ↑ Boost hidden); the "left this month" line uses the Ads math everywhere and post-campaign budgets stop counting.

| # | Task | Status | Commits |
|---|---|---|---|
| 1 | What waits for a decision (backend) | Done, review clean | `d1124b05`, `1c51c4c9` |
| 2 | One limit line for Approvals (backend) | Done, review clean | `18fca713` |
| 3 | Ad items in Approvals on desktop | Done, review clean | `f80799f9`, `68414073` |
| 4 | Ad cards in the mobile deck | Done, review clean | `df807f72` |
| — | Final review fixes | Done, re-review clean | `37429059`, `b1cfd7e1` |

## C5 tasks (branch `feat/ads-c5-v2`, merged)

| # | Task | Status | Commits |
|---|---|---|---|
| 1 | Data model, version scoping and the proposal repository | Done, review clean | `ab5832fb` |
| 2 | Starting a proposal and turning V1 off | Done, review clean | `081ab92d`, `d4fd14e2`, `7614f97d` |
| 3 | Proposal alerts in the app and on Telegram | Done, review clean | `d14ea915` |
| 4 | Reading V1, the agent's plan, the copies and the limits | Done, review clean | `6c842c72`, `f505745b` |
| 5 | Cutting a video on the local render worker | Done, review clean | `bce0f061` |
| 6 | The proposal view, editing and approving | Done, review clean | `048846ff` |
| 7 | Starting V2 and following the agent (frontend) | Done, review clean | `e86500e2` |
| 8 | Reviewing and editing V2 (frontend) | Done, review clean | `0b0b2710`, `6e33d6f4` |
| — | Final whole-branch review fixes (I-1 to I-7 and four minors) | Done, re-review clean | `842f5002`, `c8acb7a2` |

### C5 final review rulings (changes to the approved plan)

- I-3: a V1 copy or asset an admin turned off (`enabled: false`) stays in the results table the agent reads, but V2 does not carry it: it is not planned, not KEEP by default, and the "at least one copy and one asset" rule picks from the running rows.
- I-4: "Write V2 yourself" marks a CUT step that is not DONE as SKIPPED and clears the cut, like "Propose without"; both drop a V2 video a late upload wrote for the cut.
- I-5: after every OFF is DONE the proposal asks `adSyncWorkflow` for one more pass (`AdsSyncService.request`), and so does a turn-off whose run was lost while it pushed, so a pass already in flight cannot leave V1 ACTIVE on a platform. It never throws.
- I-6: `POST /ads/:id/proposal/approve` takes `{ expectedUpdatedAt }`; a proposal changed since it was opened answers 409 "The proposal changed, open it again." #6 sends what it shows, #9 the saved proposal after saving.
- I-7: a turn-off that fails is the platform's doing: on an OFF step ERROR reads "it refused the request" and TIMEOUT "it did not answer" (alert and #26/#34); other steps keep "the agent could not finish".
- Minors: the cut upload takes only `.mp4` (the endpoint checks the extension and the public docs say so); Telegram R on an older proposal's alert answers "This alert is closed."; a run that cannot start after the last step stops at the last step (never WORKING with nothing running); one fallback for unknown reasons on #15/#26/#34.
- I-1 and I-2 are bug fixes with no plan change: "Try again" pressed while a turn-off round runs ends the hour's wait at once; a failed refresh keeps the proposal screen and the editor (and its unsaved edits) on screen.

## C4 tasks (branch `feat/ads-c4-alerts`)

| # | Task | Status | Commits |
|---|---|---|---|
| 1 | Data model, Telegram client, link repository | Done, review clean; timeout and one `escape()` added in the final review | `1bdadcf3`, `1fa4a45c` |
| 2 | Linking from Settings and the webhook | Done, 1 fix round; crypto `/start` code in the final review | `2ea41ebc`, `33558bc4`, `1fa4a45c` |
| 3 | Loss alert stays current; expired connection alert | Done, review clean | `29a061ae` |
| 4 | Delivering alerts in the app and on Telegram | Done, review clean; in-app text without money in the final review | `c7bbd356`, `1fa4a45c` |
| 5 | Answering alerts from the chat | Done, review clean; honest "Try again" answer in the final review | `26ae6378`, `1fa4a45c` |
| 6 | Telegram alerts in Settings (frontend) | Done, review clean | `5e68b483` |
| — | Final review of the whole branch, full test suite | Done: 1 important (in-app text without money, user decision 2026-12-08) and 5 deferred items fixed, suite 121 / 1969 | `1fa4a45c` |

## C3 tasks (branch `feat/ads-c3-sales`)

| # | Task | Status | Commits |
|---|---|---|---|
| 1 | Data model (sales sources, orders, lead sources, leads), gateway contract, sales repository | Done, review clean | `6305c20c` |
| 2 | Stripe: restricted key, webhook created by Postiz, paid and refunded orders | Done, review clean | `f52d4c79` |
| 3 | Pagar.me (secret URL) and Mercado Pago (token + secret signature) | Done, review clean | `96b862ab` |
| 4 | Receiving orders and leads: matching to campaign and variant, hook endpoints | Done, review clean | `aff9cc95` |
| 5 | Sales and lead sources API, orders without tracking | Done, review clean | `f63b49aa` |
| 6 | Confirmed purchases, revenue, ROAS, leads in the metrics; checks before going out | Done, review clean | `1c43b61f` |
| 7 | LOSING_MONEY alert (ROAS below 1.0 for 48 h) and its choice | Done, 1 fix round | `fa56d5b7`, `a15fa74e` |
| 8 | Connections, connect dialogs, tracking help, orders without tracking, empty state (frontend) | Done, 1 fix round | `ccc0b581`, `06fd3774`, `cd404b56` |
| 9 | Purchases, ROAS and the loss alert on screen (frontend) | Done, review clean | `f685fa4e` |
| — | Final review of the whole branch, full test suite | Done: 2 important and 7 deferred items fixed, re-review clean, suite 96 / 1636 | `d7645179`, `942fd587`, `ed937ba0`, `38f10eb0`, `a8f27446`, `b9d9aca2`, `e7d2cdcd` |

## C2 tasks (branch `feat/ads-c2-metrics`, merged)

| # | Task | Status | Commits |
|---|---|---|---|
| 1 | Data model (`AdMetricHour`, `AdAlert`), `insights` in the provider contract, metrics repository | Done, review clean | `1aca4cbd` |
| 2 | Meta: hourly results | Done, review clean | `c14d032a` |
| 3 | Google Ads: hourly results | Done, review clean | `6d8c580c` |
| 4 | The hourly pull and the metrics workflow | Done, review clean | `b639f6e5` |
| 5 | Hard limit: turn off before the limit, bring back on the 1st or when raised, alerts, reconcile | Done, 1 fix round | `94403e8e`, `88cf0d5d` |
| 6 | Metrics API (campaign, platform, variant; list and summary) | Done, review clean | `bfffafea` |
| 7 | Telemetry tab (#4, #18) and variant matrix numbers | Done, review clean | `57c9bf73` |
| 8 | List results, Off-limit tab, limit reached banner (#23), OFF_LIMIT on screen | Done, review clean | `6c6f56cd` |
| — | Final review of the whole branch, full test suite | Done: 3 important fixed, re-review clean, suite 84 / 1483 | `56140795`, `3442c39f` |

## C1 tasks (branch `feat/ads-c1-platforms`, merged)

Each task: implemented, then reviewed by a fresh reviewer; fixes reviewed again.

| # | Task | Status | Commits |
|---|---|---|---|
| 1 | Data model (`AdAccount`, `AdDeployment`), provider contract and manager | Done, review clean | `9e3b13a8` |
| 2 | Meta: sign in and list ad accounts | Done, review clean | `35746550` |
| 3 | Google Ads: sign in and list accounts | Done, 1 fix round | `d2f51957`, `e1c740de` |
| 4 | Backend: connect, list and disconnect accounts (`/ads/accounts`) | Done, review clean | `e3b5158c` |
| 5 | Connections screens (#12, #32), choose the account (#11), rail link | Done, 1 fix round | `45106434`, `f8f4855c` |
| 6 | Meta sync: campaign, ad set, creatives, ads, budget, status | Done, 1 fix round | `87adebd9`, `b6bd5f3c` |
| 7 | Google Ads texts, keywords and Search sync | Done, 1 fix round | `81b7a926`, `d5943631`, `0eba24df` |
| 8 | Start, the sync workflow, the lifecycle (Active) and safe disconnect | Done, 1 fix round | `1137b957`, `df112ad0`, `86a35787` |
| 9 | Start button, Platforms tab (#3, #29) and sync states | Done, review clean | `b61426e0` |
| — | Final review of the whole branch, full test suite | Done: 1 critical and 3 important fixed, re-review clean | `81da26d4`, `f534caf6`, `926d848a`, `16360896`, `5ca1ee62` |

### C1 decisions taken during the work (changes to the approved plan)

- Meta without a Facebook Page cannot be connected: each provider says whether it needs a Page.
- Google Search also gets keywords written by the agent (up to 10, broad match): a Search campaign
  without keywords does not run.
- Google texts the platform would refuse ("!" in a headline, long keywords or banned characters) are
  left out as "not allowed" and never sent; duplicates differing only in case are dropped; ads show
  only to people in the country.
- Meta images are uploaded as files (the API does not take a URL); videos use Meta's thumbnail and
  wait while Meta processes them.
- One sync at a time per campaign (Temporal signal), so Start then Pause can never leave a platform
  running.
- Resume goes back to Approved; the campaign is Active only once a platform confirms it runs on a
  connected account. Start works again after every platform failed or the only account was removed.
- Start answers like Approve (checks, over the limit, no account connected).
- When a platform's account is lost, the other platform keeps its share of the budget (never raised
  without a person deciding).
- A campaign with no age set runs from 18.
- Disconnect is refused while a sync runs, skips campaigns that never reached the platform, and an
  expired account must be reconnected before it can be disconnected (ads would keep spending).
- Final review: the currency cannot change while an ad account is connected or expired; an account
  in another currency is not used (Start, checks) and a sync to it fails without sending anything.
- Final review: a platform sync is retried for up to 6 hours (each try reads the campaign again),
  and the platforms of a campaign sync side by side.
- Final review: after Pause or End the Platforms tab says "Turning off…" until the platform confirms,
  or "Could not turn off" with the reason; Start answers "try again in a minute" when the sync
  cannot be asked for, and leaves Start available.
- Final review: Disconnect removes the account first (new syncs skip it), then turns its campaigns
  off, then wipes the tokens; a refused pause gives the account back.

### C1 small items for the final review

- Two quick Connect clicks can create two accounts of one platform for one organization.
- The server builds a sign-in link even when a platform is not set up (the screen disables it).
- A lost answer from Meta or Google after a create: Meta may leave a paused duplicate; Google stays
  in error (no money spent either way).
- Other Google editorial rules (capitals, repeated punctuation, trademarks) can still refuse the
  Google campaign, which then stays in error.
- Image download has no size or time limit.
- Accessibility: the reason a row cannot be picked is not read by screen readers; the Connect menu
  has no keyboard handling.

## Group C: how it is built

- Built against the official APIs and tested with simulated responses. No credentials exist yet;
  every part that needs one is marked "real QA pending".
- Order: C1 → C2 → C3 → C4 → C5 → C6 (user decision, 2026-12-06).
- C4 Telegram (user decision, 2026-12-07): a separate "Postiz Ads" bot (`TELEGRAM_ADS_TOKEN`, `TELEGRAM_ADS_BOT_NAME`) on a webhook, because the existing bot connects channels by polling and Telegram allows only one of the two per bot.
- C4 in-app notifications (user decision, 2026-12-08): no money in the bell, because notifications are org-wide and on the public API; the numbers go to Telegram only.
- C5 video cut (user decision, 2026-12-08): a cut job of the organization's local render worker on the public API (list the cuts, upload the file into Media, report a failure). The server does not cut video (no ffmpeg).
- C3 connections (user decision, 2026-12-07): Stripe with a restricted key (Postiz creates the webhook); Pagar.me with a secret webhook URL only; Mercado Pago with the merchant's access token, its webhook secret signature and the Postiz URL pasted in "Suas integrações".

## Waiting on the user (credentials, needed only for real QA and production)

- [ ] Meta app with Marketing API (`ads_management`, `ads_read`) approved in App Review
- [x] Google Ads OAuth client ("Postiz Ads" in the Cloud project "Postiz Local"). The developer token was sunset by Google on 2026-09-09: access now follows the Cloud project (Test → Explorer requested 2026-12-09 → Basic → Standard), and Postiz no longer reads `GOOGLE_ADS_DEVELOPER_TOKEN`
- [ ] Stripe Connect platform account
- [ ] Pagar.me and Mercado Pago credentials

## Checks still to do outside the tests

- [ ] Group B: compare frames #5, #7, #14, #20, #25 in a browser with the Doop design
- [ ] Group B: run the orchestrator once and draft a campaign with the agent (real Temporal run)
- [ ] C1: connect a real Meta and a real Google Ads account (needs the credentials)
- [ ] C1: compare frames #11, #12, #32 in a browser with the Doop design
- [ ] C1: run a real campaign on Meta with a test ad account (needs the credentials)
- [ ] C1: on a real Meta test ad account, confirm with validate_only the fields of campaign, ad set (awareness, traffic, sales), image and video creatives
- [ ] C1: run a real Search campaign on a Google Ads test account (needs Explorer access or a test account)
- [ ] C1: run the orchestrator and Start a campaign end to end (real Temporal run)
- [ ] C1: compare frames #3 and #29 in a browser with the Doop design
- [ ] C2: run the orchestrator with RUN_CRON and confirm ads-metrics starts, pulls every hour and survives a failing pull (real Temporal run)
- [ ] C2: on real accounts, confirm Meta's hourly breakdown string and Google's segments.hour FROM campaign and REST field names (needs the credentials)
- [ ] C2: watch a real organization reach its limit: campaigns turn off before it and come back after raising it
- [ ] C2: compare frames #4, #18, #23 and the list KPIs of #1/#17 in a browser with the Doop design
- [ ] C2: time the hourly pull phase with a few deployments that fail permanently
- [ ] C3: run the orchestrator with RUN_CRON and confirm the losing money check runs after the limit check (real Temporal run)
- [ ] C3: compare frames #10, #12, #21, #24, #27, #32 in a browser with the Doop design
- [ ] C3: compare frames #1, #2, #4, #17, #18, #28 in a browser with the Doop design (the ROAS chart is only drawn in a real browser: the specs mock chart.js)
- [ ] C3: connect a real Stripe (restricted key), Pagar.me and Mercado Pago account and receive a test order (needs the credentials)
- [ ] C3: on a real Mercado Pago account, confirm the webhook secret signature stays the same after replacing the webhook address with the Postiz one (the connect steps rely on it)
- [ ] C3: on a real Mercado Pago account, confirm a chargeback (`charged_back`) arrives as a status change and is counted as a full refund
- [ ] C3: run ESLint on the changed files (the repo's ESLint 8.57 config fails to load here: circular JSON in the react plugin config)
- [ ] C4: with a real "Postiz Ads" bot, boot the backend on a public URL, confirm setWebhook succeeds, then open the link of `POST /ads/telegram/link`, press Start and see the chat linked; a second press of the same link gets the expired reply (needs the bot)
- [ ] C4: run the orchestrator with RUN_CRON and a real bot; watch one alert arrive in the app and in Telegram
- [ ] C4: connect Telegram from Settings with a real bot and receive an alert
- [ ] C4: press Keep running and Turn off only on a real alert message (needs the bot)
- [ ] C4: create the "Postiz Ads" bot with @BotFather and set `TELEGRAM_ADS_TOKEN` and `TELEGRAM_ADS_BOT_NAME` on both the backend (linking, the webhook) and the orchestrator (it sends the alerts)
- [ ] C4: a public `FRONTEND_URL` and `NEXT_PUBLIC_BACKEND_URL` are needed: the webhook is registered on the backend URL, and Telegram refuses URL buttons that are not public
- [ ] C5: run the orchestrator and watch a proposal turn V1 off (real Temporal run): both platforms paused, the V1 off alert in the app and on Telegram; then expire one account and see the proposal on hold, tried again every hour and on Try again ("Tried 3 times" after the 3 attempts); terminate its workflow in the Temporal UI and press Try again: a new run starts from the refused platform
- [ ] C5: with a real OpenAI key, let the agent write a proposal end to end (real Temporal run): READ stores results, findings and a plan that names V1's copies and assets; COPIES writes in the Brand Voice within 90 characters where V1 fit; LIMITS counts; READY sends one "V2 proposal is ready" alert; then "Rewrite proposal" with a note rewrites the unedited copies and sends no second alert. Check the real model answers the `proposal` schema and that a READ (up to two 60 s calls) fits its 3 minute timeout
- [ ] C5: approve a real V2 proposal on Meta and Google Ads: V2's ads are created with the `v2-` codes, V1's ads stay off, the budget is V2's, and the loss alert is not raised in V2's first 48 hours
- [ ] C5: run a fake worker against the public API and see Video C arrive: heartbeat `POST /public/v1/campaigns/render-worker/heartbeat`, list `GET /public/v1/ads/render-cuts`, upload an .mp4 to `POST /public/v1/ads/render-cuts/:id` (it shows in the Media library and the proposal goes on to LIMITS and READY with Video C), then a second proposal answered with `POST /public/v1/ads/render-cuts/:id/failed` (tried once more, then stopped with "the render machine could not cut Video C"), and one with the worker off (stopped after the hour with "the render machine is offline") and "Propose without Video C"
- [ ] C5: check #15, #26, #34 and the mobile column in a browser with the Doop design (loss banner "Turn off and propose V2", the campaign page's proposal banner, Cancel, Try again, Reconnect, Propose without, Open the editor)
- [ ] C5: check #6 and #9 and the mobile column in a browser with the Doop design (#6: off box and "Open V1 telemetry" landing on the Telemetry tab, findings in 3 columns, the "What changes" table with its pills, the variants grid, Discard, Approve over the limit; #9: tags and "The agent wrote … Restore" on a copy, Replace and Add from Media, the budget Restore, "Your edits" with Undo, Save changes, Rewrite proposal, Approve with unsaved edits)
- [ ] C6: Approvals cards show the Ads "left this month" amount in the organization currency (compare with the Ads Limits page)
- [ ] C6: desktop Approvals — approve, pass and rework ad items of each kind in a browser (an awaiting campaign, a ready V2 proposal, running changes), with an over-limit case (the item stays with the max-fits toast), a stale proposal case (edit the V2 in Ads after Approvals loaded it, then approve there: "This changed since you opened it. Check it again.", the item stays and nothing launches) and an already decided case (approve it in Ads, then in Approvals: "This campaign was already decided." and the item leaves)
- [ ] C6: mobile Approvals deck — swipe ad cards of each kind on a phone-sized browser

## Known open items (accepted, can wait)

- C6: the backend tsc gate is `apps/backend/tsconfig.json` (baseline 4 errors).
- B: a finish call from an ended agent run is not checked against the run id (one DB write window).
- B: a failure stored by an ended run is not checked against the run id either.
- B: the draft progress compares the backend clock with the orchestrator clock (display only).
- C1: if Temporal is unreachable right after Pause/End, or a pause keeps failing after its retries, the platform can keep running until the next sync (reconciliation/alerts in C2/C4).
- C1: a running edit on an Approved campaign whose platforms all failed re-runs the platform creation without the Start checks (budget can only go down there).
- C1: a platform connected after Start cannot be added to a running campaign (Pause and Resume keep the platforms it started on).
- C1: a platform whose first try fails shows "failed" while the orchestrator keeps retrying (up to 6 hours); a later success shows only after a page refresh.
- C2: a deployment on an expired account is not pulled, so its spend is unknown until it is reconnected. Since C4 Task 3 the expiry writes a CONNECTION_EXPIRED alert (once per expiry), which C4 Task 4 delivers to the admins (in the app and on Telegram).
- C2: the list summary (Spend tile) ignores the madeBy filter.
- C2: release race between a limit save and the hourly check (both can bring the same organization's campaigns back at once).
- C2: the Telemetry tab is hidden when the campaign's only account is deleted.
- C2: the limit reached banner count includes campaigns left off from last month.
- C2: one hour's pulls share one workflow history (~51k events ceiling, about 15k deployments).
- C2: paused and off-limit deployments are pulled every hour forever.
- C3: whoever has a Pagar.me or lead-source address can send false orders or leads (Pagar.me v5 documents no signature).
- C3: a sales or lead hook that receives malformed JSON gets a 400 from the body parser (before Postiz code runs).
- C3: the hook endpoints answer 200 even when saving fails for a moment (DB down), so the gateway does not retry; a lost order only lowers ROAS, never inflates it.
- C3: two connects of the same organization at the same moment can race (both pass the "already has a sales source" check).
- C3: if saving the Stripe source fails after Postiz created the webhook endpoint, the endpoint is left on the merchant's Stripe account.
- C3: the hook address (Pagar.me, Mercado Pago, lead source) is shown only in the connect dialog; losing it means disconnecting and connecting again.
- C3: the hook endpoints have no rate limit of their own.
- C3: Stripe subscription refunds, Pagar.me partial refunds and zero-decimal currencies on #24 are handled only in the simple cases.
- C3: a Stripe merchant who does not use Stripe Checkout is not tracked.
- C3: a variant with a confirmed order but no metric row in the range is missing from the By variant breakdown (its order still counts in the campaign totals).
- C3: a Mercado Pago chargeback the merchant later wins stays counted as a full refund (lowers ROAS, never inflates it).
- C4: a loss alert closed as OFF because the sales source was disconnected silences the next one for up to 48 h after reconnecting.
- C4: zero spend in the window closes an open loss alert as RECOVERED, which also silences the next one for up to 48 h.
- C4: a retried hourly loss check that crosses an hour boundary can write a second open alert for the same campaign (a duplicate Telegram message and an open row nothing closes until the campaign stops). Basing the alert key on the previous alert (`losing-money:<campaign>:<last?.id ?? 'first'>`) would rule it out.
- C4: the in-app ads notification carries no money (only the title, the campaign, account or organization name and the link), because notifications are org-wide and on the public API (user decision 2026-12-08). The amounts are in Telegram (linked admins only) and on the admin-only screens.
- C5: `AdsProposalRepository.create` checks for an open proposal inside its transaction, but at the default isolation two creates at the same moment can both pass; the alert claim (`chooseAlert`, Task 2) is what makes two presses create one proposal.
- C5: when the agent drops every asset, the server keeps the first one of V1 (not the best performing one).
- C5: a proposal whose campaign is deleted while the agent works ends its run and stays WORKING (Cancel is not reachable from a deleted campaign).
- C5: a cut upload goes through the Media library's own file check, which takes only .mp4 among videos: a .mov cut is refused with 400. Ruling: the worker uploads .mp4 only (plan C5-8 amended); taking .mov would change what every Media upload accepts.
- C5: a cut upload that is refused (not a video, or no cut waiting) is already in storage when it is refused, and stays there without a Media row (like any upload the public API refuses after streaming).
- C5: the reason a render worker gives for a failed cut is only logged; the screen and the alert say "could not cut {{label}}".
- C5: an offline render worker gets its second try an hour later (C5-8 leaves the wait open; same hourly wait as a refused turn-off), so a cut whose worker is off stops about an hour after the copies.
- C5: approving V2 refuses first only on the spending limit and on no connected account (C5-10); a blocking check that fails after the switch (the landing page, the sales source) is answered by `AdsService.start` like after any approval: V2 stays APPROVED and Start shows.
- C5: a file replaced in the V2 editor is a new asset row with the next position and its own label (like the cut, "Image C"), not V1's label.
- C5: a ready proposal's LIMITS line is counted by the view from the copies of now (a V2 finished by hand never ran LIMITS, and an edit changes the count); the stored step is left as it was.
- C5: a proposal stopped at CUT before its first try was stored (an error before `requestCut` wrote the cut) has no cut in the view, so #34 cannot name the video: it offers "Propose without the video".
- C5: #15's cut line reads "Rendered locally." without C5-12's "about {{minutes}} minutes": nothing in the view says how long a cut takes.
- C6: on desktop the ad toasts are one line (the app toaster has no body or action): the rework toast leaves out "The agent is rewriting V2 from your note." and the failing-checks toast has no "Open in Ads" action; the panel's "Open in Ads" is right there. Task 4's mobile toast shows both. On mobile a refused approve is one line (the Ads refusal text, plus "Open in Ads" for failing checks), with no "Could not approve" title, since a refused start after a V2 approve is already approved.
- C5: #6's cut line reads "A 10 second cut of Video A, rendered locally." without the frame's "in 4 min", and the carried-over note is C5-12's ("v2-01 carried over from V1. Results start again from zero."), not the frame's reason why.
- C5: approving V2 says NO_ACCOUNT in a toast ("Connect an ad account first"), not the campaign page's banner with the Connections link; an answer from Start after the switch (blocking checks, SYNC_UNAVAILABLE) is a toast and then the campaign page, where Start shows again.
- C5: "Rewrite proposal" and "Approve and launch V2" in #9 save the unsaved edits first, so "keeps the lines you edited by hand" holds for what was just typed; Save changes goes back to #6.
- C5: "Open V1 telemetry" opens `/ads/[id]?tab=telemetry`; the campaign page reads `tab=telemetry` once, as its first tab.
- C5: #9's "Your edits" shows a changed copy as the whole old and new text ("“…” became “…”"), not only the words that changed as the frame does.
- C5: a V1 row an admin turned off before the proposal is listed as "Removed" in #6 and counted in the ready alert's "removed" (it is not in V2); the plan does not carry it (final review ruling I-3).
- C5: on a campaign without a LIMITS step, "Propose without {{label}}" with Temporal down stops the proposal at the CUT step (UNAVAILABLE); its "Try again" then asks for the cut again, so the admin presses "Propose without" once more.
- C5: on an OFF failure #26 reads "{{platform}} refused the request: it refused the request." for ERROR, and the STOPPED alert reads "{{campaign}} of {{org}}: it refused the request." (final review ruling I-7 copy) — needs a wording pass.
- C5: the agent may still cut Video C from a V1 video an admin turned off (the disabled row itself is not carried; the cut is a new V2 asset shown on #6 before approval).
- C6: post-campaign cards read the limit with one `AdsService.limitView` per organization (about 4 queries each, before 2 in all); fine for the few organizations an admin has, batch it if Approvals gets slow (final review ruling R7).
- C6: when the refetch after an ad decision fails, SWR keeps the old list, so a 409 reads "This changed since you opened it" and nothing is hidden; reloading shows the truth.
