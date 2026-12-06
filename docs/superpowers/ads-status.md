# Ads (paid media): status of the work

Spec: `docs/superpowers/specs/2026-12-04-ads-design.md`. Design: Doop canvas `qgnn0tOIMN`, page
`1NcZxoESI9`. Updated as each step finishes.

Last update: 2026-12-06

## Overview

| Group | What | Status |
|---|---|---|
| A | Screens on local data (list, form, detail, limits) | Done, merged into `dev` |
| B | The AI agent drafts a campaign; Brand Hub audience; product landing page | Done, merged into `dev` (`837ac29c`) |
| C1 | Meta and Google Ads: connect an account, publish, pause, resume, budget; Connections and Platforms screens | In progress: Tasks 1-8 of 9 done (data model and provider contract, Meta sign-in, Google Ads sign-in, connect accounts backend, Connections screens, Meta sync, Google Ads search sync, Start and sync workflow). Plan: `docs/superpowers/plans/2026-12-06-ads-c1-platforms.md` |
| C2 | Hourly metrics, hard spending limit, monthly reset | Not started |
| C3 | Stripe / Pagar.me / Mercado Pago, lead webhook, orders without tracking, ROAS alert | Not started |
| C4 | Telegram alerts (same Postiz bot, /start link) and in-app notifications | Not started |
| C5 | V2 proposals | Not started |
| C6 | Approvals reads ad campaigns | Not started |

## Group C: how it is built

- Built against the official APIs and tested with simulated responses. No credentials exist yet;
  every part that needs one is marked "real QA pending".
- Order: C1 → C2 → C3 → C4 → C5 → C6 (user decision, 2026-12-06).

## Waiting on the user (credentials, needed only for real QA and production)

- [ ] Meta app with Marketing API (`ads_management`, `ads_read`) approved in App Review
- [ ] Google Ads developer token (Basic/Standard) and an OAuth client
- [ ] Stripe Connect platform account
- [ ] Pagar.me and Mercado Pago credentials

## Checks still to do outside the tests

- [ ] Group B: compare frames #5, #7, #14, #20, #25 in a browser with the Doop design
- [ ] Group B: run the orchestrator once and draft a campaign with the agent (real Temporal run)
- [ ] C1: connect a real Meta and a real Google Ads account (needs the credentials)
- [ ] C1: compare frames #11, #12, #32 in a browser with the Doop design
- [ ] C1: run a real campaign on Meta with a test ad account (needs the credentials)
- [ ] C1: on a real Meta test ad account, confirm with validate_only the fields of campaign, ad set (awareness, traffic, sales), image and video creatives
- [ ] C1: run a real Search campaign on a Google Ads test account (needs the developer token)
- [ ] C1: run the orchestrator and Start a campaign end to end (real Temporal run)

## Known open items (accepted, can wait)

- B: a finish call from an ended agent run is not checked against the run id (one DB write window).
- B: a failure stored by an ended run is not checked against the run id either.
- B: the draft progress compares the backend clock with the orchestrator clock (display only).
- C1: if Temporal is unreachable right after Pause/End, or a pause keeps failing after its retries, the platform can keep running until the next sync (reconciliation/alerts in C2/C4).
