# Draft posts in Approvals: status of the work

Asked on 2026-12-11: Claude sends posts to the app as drafts, and those drafts did not show in
Approvals, which listed only post campaigns and Ads decisions. No spec or plan file: the user chose
the approach in the conversation and asked to go straight to the code. Updated as each step finishes.

Last update: 2026-12-11

## Tasks

| #   | Task                                                                                  | Status | Commits         |
| --- | ------------------------------------------------------------------------------------- | ------ | --------------- |
| 1   | Backend: list, approve and pass a draft (`/campaigns/drafts`)                         | Done   | `6e03c158`      |
| 2   | Desktop Approvals: draft rows, panel, confirms                                        | Done   | `6e03c158`      |
| 3   | Mobile Approvals: draft cards, confirms                                               | Done   | `6e03c158`      |
| 4   | MCP instructions, tool descriptions and help pages say drafts wait in Approvals       | Done   | `6e03c158`      |
| 5   | Pattern review against the existing code (CLAUDE.md), and its fixes                   | Done   | `6e03c158`      |

## Release

- Commit `6e03c158` on `dev`, then PR #6 (`dev` into `main`, merge commit `60ddb4b1`), merged on
  2026-12-11. The user chose to ship everything that was in `dev`, so the same release carries the
  comment replies feature (see `comments-status.md`), which had never been deployed.
- Deploy: the "Deploy to Fly" run for `60ddb4b1` ended in success on 2026-12-11 (19:15 UTC). After
  it, `https://impulsa.fly.dev/api/` answers "App is running!", `/api/comments/monitors` answers 401
  (it was 404 before this release) and the MCP reads the organization's brand and channels.
- This change has no schema change. The comment replies tables in the same release are created by
  `prisma db push` when the app boots.

## Waiting on the user

- QA in the browser with the Gamelo drafts (desktop and mobile); the steps are in PR #6.
- Decide: a cut-off for old drafts. Every draft of the organization enters the queue, whatever its
  date, and the list has no page size. Fine for an organization with tens of drafts; one with
  hundreds of old ones (clipping, autopost and the post generator also create drafts) gets them all.

## Decisions

- Which drafts enter the queue (user's choice, option 1): every draft post of the organizations the
  user is ADMIN or SUPERADMIN of, whoever created it (Claude, API, or a person in the calendar).
- A draft is its own kind of item, like the Ads items: it is read from `Post`, with no new table and
  no campaign created for it. A campaign holds one text and one image with no channel settings, so
  an Instagram story or a YouTube title would not fit in one.
- One item per channel post (the first post of a thread); its comments are counted and approved with it.
- Approve: refused, with nothing changed, when the channel is disabled or needs reconnecting, or when
  `validatePosts` rejects the post (the same check as scheduling). Then the thread goes from `DRAFT`
  to `QUEUE` and the publish workflow starts. It is conditional on the draft still being a draft and
  on `updatedAt` as the screen showed it (409 otherwise).
- Pass deletes the draft (soft delete, the same as deleting it in the calendar), after a confirm.
  There is no state for a refused draft, and a draft left as it is would stay in the queue. It is
  conditional the same way as approve, so a post somebody scheduled meanwhile is never deleted.
- The list only reads: it shows the media the draft holds (thumbnail, or the first frame of a video)
  and does not refresh it the way the editor does, which writes to the post.
- On mobile a draft card has "Skip for now", since its only decisions are to publish or to delete;
  skipped drafts go to the back of the deck, in the order they were skipped.
- A draft whose publish date has passed is published right away when approved, so the screen asks
  for a confirm first.
- Rework and Boost do not exist for a draft.
- `Post.approvedById` also holds who approved a draft in Approvals, on the post and its comments
  (user's decision, 2026-12-11; schema comment updated). It is still never returned to a client.
- Order in the queue: campaigns, then Ads items, then drafts by publish date.
- Through the MCP nothing new is exposed: `approvalsListTool` and `approvalApproveTool` still handle
  campaigns only; the instructions tell Claude that drafts wait in Approvals and are approved in the app.

## Not done

- Approving a draft from a conversation (`approvalApproveTool`) and listing drafts in `approvalsListTool`.
- pt translations of the new keys: the Approvals screen has none, it shows in English.

## Checks

- Specs: approvals screen, help, campaigns, posts repository, approval tools, MCP instructions:
  227 passing (`pnpm exec vitest run`).
- `tsc` clean on the touched files. The ~60 backend errors and the failing `brand.*` chat specs come
  from the local Prisma client being older than the schema, and were there before.
- `PostsService.getDraftsForApproval`, `approveDraft` and `deleteDraft` have no spec of their own
  (there is no posts service spec); the repository under them and the service above them do.
- ESLint does not start here (it fails while loading its config), so the lint was not run.

## Found on the way, not part of this change

- `CampaignsService.approve` passes its own `group` to `createPost`, which gives each post a new
  group, so `Campaign.postGroup` and the cleanup after a failed approve may match no post. Read in
  the review only, not confirmed by a test.
