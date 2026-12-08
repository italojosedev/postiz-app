# Campaign Approvals — Design Spec

**Date:** 2026-12-04
**Design source:** Doop canvas `qgnn0tOIMN`, page `Fwv_Xb8iJI` "Campaign Approval (mobile)"
(https://doop.design/c/qgnn0tOIMN?page=Fwv_Xb8iJI). Read any frame with the Doop MCP
`get_frame` / `get_frame_screenshot` (agent_name "Claude").
**Out of scope (user decision):** the "Ads (paid media)" page and anything that sets the monthly spending limit.

## 1. What it is

The AI agent proposes **campaigns** for an organization: one copy, one image (and optionally one
video), a set of target channels, a publish date and a Meta Ads budget. A human decides each
campaign from an **Approvals** screen that spans every organization they administer:

| Gesture (mobile) | Key (desktop) | Decision | Effect |
|---|---|---|---|
| swipe right | → | **Approve** | schedules one post per channel at the publish date; queues the video render |
| swipe up | ↑ | **Boost ×2** | same as Approve, budget doubled, video render goes to the front of the queue |
| swipe left | ← | **Pass** | asks for a reason (required); nothing is scheduled |
| swipe down | ↓ | **Rework** | asks "What should be changed?" (required note); the agent writes version N+1 |

## 2. Screens (Doop frame ids)

Route `/approvals`. Mobile, 390×844, shown at the app's `mobile:` breakpoint (max-width 1025px), inside the
existing app shell (its mobile top bar shows the title "Approvals"; the deck adds the org filter chip and
"N left" chip in its own row):

| # | Frame | Id |
|---|---|---|
| 1 | Card awaiting approval (deck, header "Approvals", org filter chip, "N left" chip, 4 action buttons) | `wocCFtJ30z` |
| 2 | Swipe right — card tilts, green APPROVE stamp, "Release to approve" | `TfuvHO7Up8` |
| 3 | Swipe up — pink BOOST ×2 stamp, preview box "Meta Ads budget $50 → $100", "Video render #3 in queue → First in queue", "Release to boost" | `s_HL9ZpVK0` |
| 4 | Swipe left — PASS stamp, bottom sheet "Why are you passing?" with 3 reasons, "Undo, put the card back" | `Q0HEYT-FX0` |
| 5 | Campaign details sheet: copy, image prompt, channels with kind and time, cost | `6Upth7e_jd` |
| 6 | Approved — next card, green toast "Approved · {org} {name}" | `X3_piQWeEC` |
| 7 | Queue empty — "All caught up", 4 counters, "Decided today" list, "Open the calendar" | `dmQ7fX7uwl` |
| 8 | Swipe down — REWORK stamp, sheet "What should be changed?", "Send for rework", "Cancel, put the card back" | `PUVEXLG3Hy` |
| 9 | Sent for rework — next card, amber toast | `07R2SChGHH` |
| 10 | Version 2 back on top — "Version 2" chip, amber "Changed from version 1, after your note" box with diff rows and "See note" | `Sxvmiwi0aV` |
| 11 | Error — could not schedule: red toast, "Try again" / "Approve without X" / "Skip for now" | `f35s4x1Z9U` |
| 12 | Error — render not queued: amber toast with checklist, "Check again" / "Dismiss" | `Ii3HnyrAdd` |

Desktop, wider than 1025px, inside the normal app shell (SideMenu with active "Approvals", TopBar title "Approvals"):

| Frame | Id |
|---|---|
| Approvals queue: left rail with status tabs + counts and the organizations checkbox filter; middle table (Campaign, Budget, Render, Channels); right detail panel with the 4 decision buttons; hint "Arrow keys decide the selected campaign" | `1iq5zesu6X` |
| Approvals — errors: "Failed" tab, worker-offline banner with "Check again", Problem column, detail panel with per-channel failure list, "Try again" / "Approve without X" / "Reconnect X" | `hAsOBXelDX` |

Doop components that map to this feature: `CampaignCard` (c3lebzl7zi), `SpendLimit`, `MadeBy`, `SideMenu` (`approvals: show`), `TopBar`, `Button`. Colours and sizes come from the existing Tailwind tokens (see `apps/frontend/src/app/colors.scss`); Doop token names map 1:1 to the `new*` colours listed in each token description.

## 3. Domain model

### Campaign (one per proposal, organization-scoped)
- `status`: `AWAITING | REWORKING | APPROVED | BOOSTED | PASSED | FAILED`
- `name`, `publishDate`, `currentVersion` (int, starts at 1)
- `passReason`: `BUDGET_TOO_HIGH | COPY_NOT_GOOD | WRONG_BRAND_VOICE` (set only when PASSED)
- `decidedAt`, `decidedById` (user)
- `failure` (JSON, set only when FAILED): `{ at, channels: [{ integrationId, problem: 'DISCONNECTED' | 'INVALID_POST' | 'HELD_BACK' }] }`
- `postGroup` (set on approve/boost: the `group` of the posts it created)
- render: `renderQueuedAt`, `renderPriority` (0 normal, 1 boosted), `renderedAt`
- `deletedAt`

### CampaignVersion (immutable once written)
- `version` (int), `copy`, `imagePrompt`, `imageUrl`
- `budgetCents` (Meta Ads budget, integer cents)
- `videoSeconds` (null = no video), `renderMinutes` (null = no video)
- `channels` (JSON): `[{ integrationId, kind: 'POST' | 'POST_AND_AD' | 'NEWSLETTER', time: 'HH:mm' }]`
- `changes` (JSON, version ≥ 2): `[{ label, from, to }]`, e.g. `{label:'Meta Ads budget', from:'$120', to:'$20'}`
- `reworkNote`: the note the human wrote on the PREVIOUS version that produced this one (null on v1)

"What gets made" is derived: `{channels.length} posts · {1 image} · {1 video, Ns}`.

### Spending limit
"of $X left this month" is the Ads amount (C6-4): `Organization.adsMonthlyLimitCents` minus the
measured spend of the current month minus what the running ad campaigns still commit until the month
ends (`AdsService.available`). Post-campaign budgets no longer count. It may be negative and is not
clamped. It is shown in the organization's `adsCurrency`, which `CampaignView.currency` carries. When
the limit is null, the line is hidden. Approving is never blocked by it (enforcement belongs to the
Ads page).

## 4. Rules

1. **Who decides.** A user may list and decide campaigns of every organization where their
   `UserOrganization` role is `ADMIN` or `SUPERADMIN` and the membership is not disabled. Any
   other campaign id returns 404 (never 403, to avoid leaking existence).
2. **Only AWAITING and FAILED are decidable.** Deciding a campaign in any other status returns 409
   with the current status. Two tabs deciding the same card: the second gets 409 and the UI drops
   the card and refreshes.
3. **Approve is all-or-nothing.** Before scheduling, every channel's integration must exist in the
   campaign's organization, not be deleted, not be `disabled`, and not need a refresh
   (`refreshNeeded`). If any fails: status FAILED, `failure.channels` lists the bad one(s) as
   `DISCONNECTED` and every other channel as `HELD_BACK`, **no post is created**. The posts are then
   checked with `PostsService.validatePosts`; a channel whose post is not valid is reported as
   `INVALID_POST` the same way. Posts are created in one `PostsService.createPost` call per
   approval (`type: 'schedule'`, creation method `WEB`, because a human approved it in the web app),
   one post per channel, at `publishDate`, with the version's copy and image, sharing one `group`
   that is stored on the campaign as `postGroup`.
4. **Approve without X.** Approve accepts `excludeIntegrationIds`; excluded channels are skipped.
   Excluding every channel is a 400.
5. **Boost** = approve, then `renderPriority = 1`. The budget shown/used doubles; the stored
   `budgetCents` of the version does not change (the ×2 is derived from status BOOSTED).
6. **Render queue.** Campaigns with a video enter the queue on approve/boost (`renderQueuedAt =
   now`). Position = rank among the organization's campaigns with `renderQueuedAt` set and
   `renderedAt` null, ordered by `renderPriority desc, renderQueuedAt asc` (1-based). No render
   worker exists yet: the queue is data only, and the "render not queued / worker offline" UI
   (frame 12 and the desktop banner) is driven by the worker heartbeat of plan Task 9: a campaign
   with a queued video is `renderWaiting` when the org's worker never checked in or last checked in
   more than 10 minutes ago.
7. **Pass** requires `reason`. **Rework** requires a non-empty `note` (≤ 2000 chars); the
   campaign goes to REWORKING and the note is kept for the next version.
8. **New version.** `POST /campaigns/:id/versions` (used by the agent) is accepted only while
   REWORKING; it writes version `currentVersion + 1` with `reworkNote` = the stored note and puts
   the campaign back to AWAITING. **Create** (`POST /campaigns`) writes version 1, status AWAITING.
9. **Queue order** (mobile deck and desktop "Awaiting approval"): FAILED first, then AWAITING, each by
   `publishDate asc`. Mobile shows AWAITING + FAILED; FAILED cards show the frame-11 toast.
10. **Today's summary** (frame 7): counts and list of campaigns with `decidedAt` today in the
    browser's timezone (client sends `from`/`to`), plus REWORKING ones decided today.

## 5. Copy rulings

The Doop copy says "You will get a Telegram message…". Postiz sends no Telegram message for
campaigns, so the shipped copy is: frame 9 "The agent is writing a new version from your note." and
frame 7 "No campaigns are waiting for you." (sentence about Telegram dropped). All strings go
through the frontend i18n helper.

## 6. Explicitly not in this feature
- Meta Ads API calls (no ad is created, no money is spent; "Post and ad" is a label).
- Agent/MCP tools that create campaigns or read pass reasons (the HTTP endpoints exist for them).
- Telegram or e-mail notifications.
- A real render worker (plan Task 9 adds only its HTTP contract on the public API; approved by the user 2026-12-04).
- Setting `adsMonthlyLimitCents`.
