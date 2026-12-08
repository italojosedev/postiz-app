# Ads (paid media) — Group C6 (Approvals link) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ads decisions wait in the single Approvals queue next to the agent's post campaigns: new ad campaigns awaiting approval, ready V2 proposals and running campaigns with changes waiting for approval. Deciding them there calls the same Ads endpoints as the Ads screens, and the "of $X left this month" line of every Approvals card uses the Ads spending-limit math.

**Architecture:**
- **Backend:** Approvals stays ignorant of Ads tables in its own module. Ads gains one read endpoint, `GET /ads/approvals`, that returns what waits for a decision as `AdApprovalItem`s. Decisions go to the Ads endpoints that already exist (`/ads/:id/approve`, `/ads/:id/back-to-draft`, `/ads/:id/proposal/approve|discard|rewrite`, `/ads/:id/changes/approve|discard`), so "approving there calls the same Ads service method" (spec §9) holds by construction.
- **Limit line:** `CampaignsService` reads the limit through `AdsService.limitView(orgId)`. The remaining amount is the Ads "available" amount (limit − measured spend − committed daily budgets × days left). Approvals post campaigns no longer count, because they spend no real money.
- **Frontend:** the Approvals hooks gain `useAdApprovals` and `useAdApprovalDecision`. The desktop "Awaiting approval" tab and the mobile deck show ad items after the post campaigns, with a kind label. The gestures map per kind (C6-3).

**Tech Stack:** NestJS, Prisma, Vite React, Tailwind 3, SWR + `useFetch`, vitest.

**Spec:**
- `docs/superpowers/specs/2026-12-04-ads-design.md` §9 "Approvals link (last step of C)" and §7.5 ("their numbers converge at the Approvals link step of C").
- `docs/superpowers/specs/2026-12-04-campaign-approvals-design.md` §3 "Spending limit", §4 rules 2 and 9.
- **User decisions (2026-12-08):**
  - Ad items join the same queue, mapped as C6-3.
  - Boost is hidden for ads.
  - The limit line uses the Ads number everywhere, and post-campaign budgets stop counting.
- C1 to C5 are on `dev` (`5d746600`). House style: `docs/superpowers/plans/2026-12-08-ads-c5-v2.md`.

## Global Constraints

- **Everything from the A, B and C1 to C5 Global Constraints still binds:**
  - CLAUDE.md layers: DTO → Controller → Service → Repository;
  - no raw SQL;
  - one SWR call per hook, through `useFetch`;
  - no `--color-custom*`;
  - **no new npm packages**;
  - translation keys in `libraries/react-shared-libraries/src/translation/locales/en/translation.json`, called as `t('key', 'English default')`;
  - money in integer minor units;
  - tests: `npx -y pnpm@10.6.1 exec vitest run --config vitest.config.ts <path>`;
  - lint gate: `tsc --noEmit -p <project>` + prettier.
- **Admins only:**
  - `GET /ads/approvals` lists only organizations from `AdsService._allowedOrgIds(userId, orgIds)`.
  - Every decision goes through the existing Ads endpoints, which already return 404 to a non-admin.
- **Approvals post campaigns keep working as they are:**
  - Their statuses, gestures, render queue, worker banner, FAILED flow and summary stay unchanged.
  - The only change on their side is the number and currency of the limit line (C6-4).
- **No new Ads decision logic.** Approving, sending back, discarding and rewriting from Approvals call the same service methods as the Ads screens. The limit check, the checks, NO_ACCOUNT and the 409 guards come from them unchanged.
- **No money in places that did not show it.** The ad card shows the daily budget and the limit line, as the Approvals card already does for its budget. Nothing new goes to notifications or the public API.
- **Generic code never names a platform.** Platform names come from the Ads platform list the Ads screens already use.
- **Commits:** commit after each task, with the message ending in `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Each task updates `docs/superpowers/ads-status.md`: the C6 task table, "Checks still to do", and the known open items.

## Review Focus

1. **Approving over the limit, or with a failing check, from Approvals.**
   - The answer is OVER_LIMIT (with the most that fits), the checks, or NO_ACCOUNT, exactly as in Ads.
   - The item stays in the queue with a warning toast and is not dropped as decided.
   - Tests: Task 3 `an ad over the limit stays with the max-fits toast` and Task 4 `a refused ad card stays on top`.
2. **Two admins deciding the same ad item** (one in Ads, one in Approvals).
   - The second gets 409 and sees "This campaign was already decided."; the list refreshes.
   - Test: Task 3 `a 409 on an ad item drops it with the already-decided toast` (since the final review: a 409 says "changed" while the item is still listed and "already decided" once it left the list).
3. **A V2 proposal edited after the card loaded.**
   - Approve sends the `expectedUpdatedAt` the card was built from, and a teammate's later save answers 409, never launching an unseen version.
   - Running changes get the same guard (C6-2).
   - Tests: Task 1 `changes approve with a stale expectedUpdatedAt changes nothing` and Task 3 `approving a proposal sends the version it showed`.
4. **An accidental left swipe on an ad item.**
   - Sending back to draft and discarding are confirmed in a sheet first, like Pass already asks for a reason.
   - Test: Task 4 `a left swipe on an ad asks before discarding`.
5. **The limit line in another currency.**
   - An organization billed in BRL shows "R$ …" on every Approvals card, not "$ …".
   - Test: Task 2 `the limit line carries the organization's ads currency` and Task 3 `the limit line is formatted in the organization's currency`.

## Rulings in this plan (spec gaps decided here, open to correction)

- **C6-1 What waits for a decision.** `AdsService.approvals(userId, orgIds?)` returns, for the allowed organizations:
  - **CAMPAIGN:** campaigns in AWAITING_APPROVAL.
  - **PROPOSAL:** campaigns whose open proposal is READY.
  - **CHANGES:** campaigns in APPROVED, ACTIVE, PAUSED or OFF_LIMIT with changes waiting for approval. The rule is the same as the Ads "Changes waiting for approval" chip: `pendingDailyBudgetCents` is set, or pending copies or assets of the campaign's version exist.
  - A campaign can be both PROPOSAL and CHANGES only in theory, because a proposal starts from a paused V1. When it happens both items are listed, each keyed `${kind}:${id}`.
  - **Order:** by `waitingSince` ascending (oldest first). `waitingSince` is `campaign.updatedAt`, or `proposal.updatedAt` for PROPOSAL.
- **C6-2 The item** (exported from `ads.service.ts`):
  ```ts
  export interface AdApprovalItem {
    kind: 'CAMPAIGN' | 'PROPOSAL' | 'CHANGES';
    key: string;                       // `${kind}:${campaignId}`
    id: string;                        // the campaign id, for every Ads endpoint
    organization: { id: string; name: string };
    name: string;
    currency: AdCurrency;
    objective: AdObjective | null;
    platforms: AdPlatform[];
    createdByAi: boolean;
    version: number;                   // PROPOSAL: the proposal's version; else campaign.version
    dailyBudgetCents: number;          // what approving commits
    copy: string | null;               // the first enabled copy of that version
    image: { path: string; thumbnail: string | null; kind: AdAssetKind } | null; // the first enabled asset
    copies: number;                    // enabled copies of that version
    assets: number;                    // enabled assets of that version
    changes: { key: 'budget' | 'copies' | 'assets'; from: number; to: number }[];
    remainingCents: number | null;     // C6-4, null without a limit
    waitingSince: string;
    expectedUpdatedAt: string;         // PROPOSAL: proposal.updatedAt; else campaign.updatedAt
  }
  ```
  - **CAMPAIGN:** `changes` is `[]`.
  - **PROPOSAL:** `changes` holds the rows that differ between V(n−1) and the proposal. The rows are the budget in cents and the counts of enabled copies and assets.
  - **CHANGES:** the budget row appears when `pendingDailyBudgetCents` is set (from the current budget, to the pending one). The copies and assets rows go from the enabled non-pending count to that count plus the pending new ones. `dailyBudgetCents` is `pendingDailyBudgetCents ?? dailyBudgetCents`.
  - **Changes approve** gets an optional `AdChangesApproveDto { expectedUpdatedAt?: string }`. When it is sent and differs from `campaign.updatedAt`, the answer is 409 "The campaign changed, open it again." The Ads detail screen keeps sending nothing, so its behaviour is unchanged. Campaign approve now also takes the optional guard (`AdApproveDto { expectedUpdatedAt?: string }` on `POST /ads/:id/approve`), because an AWAITING_APPROVAL campaign can be edited and sent again (final review fix).
- **C6-3 The gestures per kind** (user decision, "Same queue, mapped"):

  | Kind | → Approve | ← Pass | ↓ Rework | ↑ Boost |
  |---|---|---|---|---|
  | CAMPAIGN | `POST /ads/:id/approve {expectedUpdatedAt}` | confirm, then `POST /ads/:id/back-to-draft` | hidden | hidden |
  | PROPOSAL | `POST /ads/:id/proposal/approve {expectedUpdatedAt}` | confirm, then `POST /ads/:id/proposal/discard` | rework note, then `POST /ads/:id/proposal/rewrite {note}` | hidden |
  | CHANGES | `POST /ads/:id/changes/approve {expectedUpdatedAt}` | confirm, then `POST /ads/:id/changes/discard` | hidden | hidden |

  - On desktop, hidden actions are absent from the panel and their arrow keys do nothing.
  - On mobile, the round buttons of hidden actions are not rendered and their swipes snap the card back.
  - "Details" opens Ads: `/ads/{id}/proposal` for PROPOSAL and `/ads/{id}` otherwise.
- **C6-4 The limit line** (user decision, "Ads number everywhere"):
  - **Formula:** `remainingCents = limitCents − spentCents − committedDailyCents × daysLeft`, which is the `available` of `AdsService.fits`, extracted as `AdsService.available(limit: AdLimitView): number | null`. `fits` uses it, so the existing math is not duplicated. The value may go negative and is not clamped, as today.
  - **Applies to** both the post-campaign `CampaignView.remainingCents` and `AdApprovalItem.remainingCents`.
  - **Currency:** `CampaignView` gains `currency: AdCurrency` (the organization's `adsCurrency`). The line is formatted with `formatAdMoney`. The post campaign's own budget keeps `formatMoney`.
  - **Repository cleanup:** `CampaignsRepository.spentThisMonth` and `monthlyLimits` are removed when nothing else reads them (grep first). Approvals is not on `origin/main`, so no production reader changes.
- **C6-5 Where ad items show:**
  - **Desktop:** only the "Awaiting approval" tab lists them, after the post campaigns. Its rail count adds `items.length`.
  - **Mobile:** the deck shows them after AWAITING and FAILED post campaigns, and "N left" counts them.
  - Other tabs and the "Decided today" summary stay post-campaign only. Decided ad items live in Ads.
- **C6-6 Outcomes:** the toasts reuse the Ads keys where Ads already says it (OVER_LIMIT max-fits, NO_ACCOUNT, SYNC_UNAVAILABLE, the checks).
  - **Approved:**
    - CAMPAIGN reuses `campaign_approved_toast` "Approved · {{org}} {{name}}".
    - PROPOSAL uses `approvals_ad_v2_approved_toast` "V2 approved · {{org}} {{name}}".
    - CHANGES uses `approvals_ad_changes_approved_toast` "Changes approved · {{org}} {{name}}".
  - **Passed:**
    - CAMPAIGN uses `approvals_ad_back_to_draft_toast` "Back to draft · {{org}} {{name}}".
    - PROPOSAL uses `approvals_ad_v2_discarded_toast` "V2 discarded · {{org}} {{name}}".
    - CHANGES uses `approvals_ad_changes_discarded_toast` "Changes discarded · {{org}} {{name}}".
  - **Rework:** `campaign_rework_toast` with the body `approvals_ad_rework_body` "The agent is rewriting V2 from your note."
  - **Failing checks:** `approvals_ad_checks_toast` "{{count}} things to fix before it goes out." plus the action "Open in Ads".
  - **409:** `campaign_already_decided`.
  - **Other errors:** `campaign_decision_failed`.
  - A refused approve (OVER_LIMIT, checks, NO_ACCOUNT) keeps the item. The others drop it and revalidate.
  - SYNC_UNAVAILABLE after a proposal approve means V2 is approved but not started. The item drops, because the proposal is APPROVED, and the toast says so through the Ads copy.
- **C6-7 The confirm sheets for ←** use the confirm copy the Ads screens already show:
  - back to draft from the detail;
  - discard proposal from #6;
  - discard changes from the detail.
  - Where Ads has no confirm, the keys are `approvals_ad_confirm_back_to_draft` "Send {{name}} back to draft? It leaves Approvals until it is sent again." and `approvals_ad_confirm_discard_changes` "Discard the changes waiting for approval? What is running stays as it is."
- **C6-8 The Ads copy that waited for C6** (Doop, verbatim):
  - **#6 footnote:** "This proposal is also waiting as a card in Approvals. Approving it in either place launches V2."
  - **#9 footnote:** "The card in Approvals is updated when you save, so anyone reviewing it there sees the same version."
  - **#15 aside:** "**You can leave this page.** When the proposal is ready you get a notification, a message on Telegram and a card in Approvals." This replaces C5's sentence without the card.
- **C6-9 SWR keys:** both new hooks use keys starting with `campaigns-` (`campaigns-ads-/ads/approvals?…`), so the existing `mutate(isCampaignKey)` after every decision refreshes them too.

---

### Task 1: What waits for a decision (backend)

**Files:** Modify `libraries/nestjs-libraries/src/database/prisma/ads/ads.service.ts` (+ a new spec `ads.approvals.spec.ts` next to it, following `ads.service.spec.ts` fixtures), `ads.repository.ts` (one read for the three kinds), `ads.proposal.repository.ts` if the READY rows need a read, `apps/backend/src/api/routes/ads.controller.ts`, `libraries/nestjs-libraries/src/dtos/ads/ad.campaign.dto.ts`.

**Interfaces:**
- **Service:**
  - `AdsService.approvals(userId: string, orgIds?: string[]): Promise<AdApprovalItem[]>` (C6-1, C6-2).
  - `AdsService.available(limit: AdLimitView): number | null` (C6-4), now used by `fits`.
  - `AdsService.approveChanges(userId, id, expectedUpdatedAt?: string)`.
- **DTOs:** `AdApprovalsQueryDto { orgs?: string }`, `AdChangesApproveDto { expectedUpdatedAt?: string }` and, since the final review, `AdApproveDto { expectedUpdatedAt?: string }` (`@IsOptional() @IsDateString()`).
- **Endpoint:** `GET /ads/approvals?orgs=a,b`, declared **before** `GET /:id` in `AdsController`. `POST /ads/:id/changes/approve` reads the optional body.

- [ ] **Step 1: Failing tests:**
  - `lists awaiting campaigns, ready proposals and running changes`;
  - `leaves out drafts, working proposals and running campaigns without changes`;
  - `only the organizations the user administers`;
  - `a proposal item shows the budget and counts it changes`;
  - `a changes item shows the pending budget and the new copies`;
  - `remainingCents is the available amount of the limit` and `null without a limit`;
  - `oldest first`;
  - `changes approve with a stale expectedUpdatedAt changes nothing` (Review Focus 3);
  - `changes approve without expectedUpdatedAt works as before`;
  - the controller spec `GET /ads/approvals is not taken by /:id`.
- [ ] **Step 2-4: FAIL → implement → PASS.** Run every `prisma/ads/**` spec.
- [ ] **Step 5: Commit** `feat: list the ads decisions waiting for approval`.

### Task 2: One limit line for Approvals (backend)

**Files:** Modify `libraries/nestjs-libraries/src/database/prisma/campaigns/campaigns.service.ts` (+ `campaigns.service.spec.ts`), `campaigns.repository.ts` (+ spec, removals of C6-4), `docs/superpowers/specs/2026-12-04-campaign-approvals-design.md` §3 "Spending limit" (one paragraph: now the Ads amount and currency, C6-4).

**Interfaces:**
- `CampaignsService` injects `AdsService`. Check that no injection cycle appears: `AdsProposalService` already depends on both, and `AdsService` must not depend on `CampaignsService`.
- `CampaignView` gains `currency: AdCurrency`. `remainingCents` = `AdsService.available(await AdsService.limitView(orgId))`, with one `limitView` per organization in `_toViews`.

- [ ] **Step 1: Failing tests:** replace the three `remainingCents` tests:
  - `remainingCents is the ads available amount` (limit 20000, measured spend 3000, one ACTIVE ad campaign at 500/day → `20000 − 3000 − 500 × daysLeft`);
  - `approved post campaigns no longer count`;
  - `remainingCents is null without a limit`;
  - `remainingCents goes negative without clamping`;
  - `the limit line carries the organization's ads currency` (Review Focus 5).
- [ ] **Step 2-4: FAIL → implement → PASS.** Run every `prisma/campaigns/**` and `prisma/ads/**` spec.
- [ ] **Step 5: Commit** `feat: approvals show the ads spending limit`.

### Task 3: Ad items in Approvals on desktop

**Files:** Modify `apps/frontend/src/components/approvals/approvals.hooks.ts`, `desktop/desktop.approvals.tsx`, `desktop/campaign.table.tsx`, `desktop/campaign.panel.tsx`, `desktop/approvals.rail.tsx` if the count needs it, and `campaign.card.tsx` (limit line currency). Create `apps/frontend/src/components/approvals/ad.approval.tsx`, which holds the ad row, the ad panel body, the confirm sheet and the kind label, sharing what `campaign.card.tsx` already renders where the look is the same. Add `desktop/desktop.ad.approvals.spec.tsx`. Modify the Ads proposal screens for C6-8 (`ads/proposal/proposal.ready.tsx`, `proposal.edit.tsx`, `proposal.steps.tsx` and their specs) and the translations.

**Interfaces:**
- **Types:** `AdApprovalItem` in `approvals.hooks.ts` mirrors C6-2, and `CampaignView` gains `currency`.
- **Hook:** `useAdApprovals(orgIds: string[] | null)` is one SWR call to `/ads/approvals`, with key `campaigns-ads-${url}` (C6-9). It skips the request when every organization is unchecked, like `useCampaigns`.
- **Decisions:** `useAdApprovalDecision()` returns `{ approve(item), pass(item), rework(item, note) }` → `Promise<AdApprovalResult>`, routing per C6-3. `AdApprovalResult` is `{ ok: true } | { ok: false; status: number } | { ok: false; decision: AdDecision-like refusal }`. It shows no toast; the callers own the feedback, as `useCampaignDecision` does.
- **Desktop:**
  - In the AWAITING tab, rows are the post campaigns, then the ad items.
  - Selecting an ad item shows the ad panel: kind label, organization, name, budget with `formatAdMoney`, the change rows, the limit line, and the actions of C6-3.
  - Arrow keys follow C6-3.
  - Outcomes follow C6-6 and the confirm follows C6-7.

- [ ] **Step 1: Failing tests:**
  - `the awaiting tab lists ad items after the campaigns with their kind`;
  - `the rail count adds the ad items`;
  - `approving an ad calls the ads approve`;
  - `approving a proposal sends the version it showed` (Review Focus 3);
  - `an ad over the limit stays with the max-fits toast` (Review Focus 1);
  - `a 409 on an ad item drops it with the already-decided toast` (Review Focus 2);
  - `pass on an ad asks first, then sends it back to draft`;
  - `rework is offered only on a proposal and sends the note`;
  - `the up arrow does nothing on an ad`;
  - `details open the campaign or the proposal in Ads`;
  - `the limit line is formatted in the organization's currency` (Review Focus 5);
  - for C6-8, the three Ads sentences in the proposal specs.
- [ ] **Step 2-4: FAIL → implement → PASS.** Run every `components/approvals/**` and `components/ads/**` spec.
- [ ] **Step 5: Commit** `feat: decide ads from the approvals queue on desktop`.

### Task 4: Ad cards in the mobile deck

**Files:** Modify `apps/frontend/src/components/approvals/mobile/mobile.approvals.tsx`, `mobile/round.buttons.tsx`, `mobile/details.sheet.tsx` if Details needs the Ads link, and `ad.approval.tsx` (the mobile card). Add `mobile/mobile.ad.approvals.spec.tsx`, and add translations.

**Interfaces:**
- **Deck:** the post campaigns (FAILED, AWAITING), then the ad items (C6-5). Decided ad keys stay hidden until `/ads/approvals` stops returning them, as `hidden` does for post campaigns.
- **Card:** the ad card follows the `CampaignCard` layout: image, kind label chip, organization, name, copy, budget, the change rows in the amber box of `CampaignChanges`, and the limit line.
- **Buttons:** `RoundButtons` takes the allowed directions. An ad item renders only its C6-3 actions, and a swipe in a hidden direction snaps back.
- **Sheets:** ← opens the confirm sheet of C6-7. ↓ on a proposal opens the existing `ReworkForm` (both limits are 2000 characters).
- **Outcomes:** C6-6, shown through the deck's existing toast.

- [ ] **Step 1: Failing tests:**
  - `ad cards follow the campaigns and count in N left`;
  - `a right swipe approves the ad`;
  - `a refused ad card stays on top` (Review Focus 1);
  - `a left swipe on an ad asks before discarding` (Review Focus 4);
  - `up is not offered and an up swipe snaps back`;
  - `down on a proposal sends the note to rewrite`;
  - `details open Ads`.
- [ ] **Step 2-4: FAIL → implement → PASS.** Run every `components/approvals/**` spec.
- [ ] **Step 5: Commit** `feat: decide ads from the approvals deck on mobile`.
