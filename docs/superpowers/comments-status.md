# Comment replies (Instagram and YouTube): status of the work

Spec: `docs/superpowers/specs/2026-12-09-comment-replies-design.md`. Plan:
`docs/superpowers/plans/2026-12-09-comment-replies.md`. Updated as each task finishes.

Last update: 2026-12-11

## Tasks

| #   | Task                                                | Status  | Commits       |
| --- | --------------------------------------------------- | ------- | ------------- |
| 1   | Brand rules                                         | Done    | see `git log` |
| 2   | Provider methods (`listComments`, `replyToComment`) | Done    | see `git log` |
| 3   | Storage, network, quota, claim                      | Done    | see `git log` |
| 4   | AI and processing rules                             | Done    | see `git log` |
| 5   | Workflow, monitors, channel deletion                | Done    | see `git log` |
| 6   | Comments API                                        | Done    | see `git log` |
| 7   | MCP tools                                           | Done    | see `git log` |
| 8   | Brand Hub tab                                       | Done    | see `git log` |
| 9   | Comments screen, menu, help                         | Done    | see `git log` |

## Waiting on the user

- QA with a real Instagram channel and a real YouTube channel.
- Set `YOUTUBE_COMMENTS_DAILY_UNITS` if the default of 6,000 units per day does not fit the YouTube quota. The cap is per instance (one Google project), shared by every monitored YouTube channel; a missing, non-numeric or non-positive value keeps 6,000.

## Release

- Shipped on 2026-12-11 with PR #6 (`dev` into `main`, merge commit `60ddb4b1`), together with the
  draft posts in Approvals (see `approvals-drafts-status.md`). The "Deploy to Fly" run ended in
  success; the app runs `prisma db push` when it boots, which creates the new tables.
- Not checked in production: that a monitor can be turned on and a comment read (it needs the QA above).

## Decisions

- Schema relations: the new tables (`CommentMonitor`, `SocialComment`) cascade from `Organization` and `Integration`; `SocialComment.postId` has no FK (posts are deleted on their own); `repliedById` and `commentRepliesUpdatedById` are set null when the user is deleted.
- Instance cap on polling (R4): when the provider has a quota and today's instance units are at or above `dailyUnits`, `fetchNew` makes no call, sets `pausedReason = 'daily_limit'` and returns it. The next successful poll clears the pause. Members and the MCP are never refused by the cap, their replies only count units.
- A disabled channel pauses, it does not stop (R5): `fetchNew` sets `pausedReason` to `disabled`, `refresh_needed` or `in_between_steps` and makes no call. A deleted channel also makes no call; ending the loop and removing the rows is `poll`'s job.
- A paused channel (`disabled`, `refresh_needed`, ...) keeps the loop alive, but `poll` returns no comment ids while paused, since no reply could go out.
- Outcomes are conditional: every `process` outcome is written only while the comment is `NEW` (`finishIfNew`), so a reply that lands meanwhile is never overwritten.
- AI failures (R11, reason code `ai_error`): a refusal by the model ends as `SKIPPED/no_reply` with no tone; other errors are counted in Redis (`comments:ai-fail:{id}`, 2 days) and the 3rd leaves the comment `PENDING` with reason `ai_error` and the error in `detail`. "Suggest" asks the model for a draft even for skipped tones (R10).
- Reply link rule (R14, replaces R7/R9/R12/R13): a landing URL counts only as a whole whitespace-delimited word. The reply is NFC-normalised and split on whitespace; each word drops leading wrappers (`( [ { < " ' « “ ‘ * _ ~`, and a markdown link's text up to the last `](`) and trailing punctuation or emojis, and is fine when what is left equals, case-sensitively, the NFC form of an active product's `landingUrl` (or that URL with one trailing `/` added or removed, when it has no query or hash). Any other word, whole and NFKC-folded, must not look like a link: a scheme with `://`, `https:` or `//`, `www.` after a non-letter, two or more labels joined by `.` with a last label of two letters or `xn--` (`。` joins only ASCII labels, so Chinese and Japanese sentences pass), or a dotted IPv4. One bad word refuses the reply. The text of a markdown link must not look like a link either, and the reply must pass both with format characters removed and with them read as spaces. Fail-safe refusals: `Link:https://shop.com`, `end.Thanks`, `Node.js`, dotted handles, and same-origin pages that are not exactly a landing. `suggest` answers `invalid_reply` for a draft with a bad link.
- HTTP mapping of the Comments API (R15): every comment action loads the comment by organization first (404 for an unknown id or another organization's). `reply`: 409 when the comment is `REPLIED`/`REPLYING` or `send` answers `busy`, 502 with the network error text when it answers `failed`, the updated view when `replied`; through the MCP a blocked handle is 403 before any claim, the app never checks the block list. `ignore` (from `NEW|PENDING|FAILED` to `SKIPPED/ignored`, the member's name in `detail`), `retry` (only `FAILED` with a `replyText`, same stored via and member) and `resolve` (only from `REPLYING`) give 409 otherwise. `suggest` returns 200 with `{ text }` or `{ error }`, an AI exception becoming `{ error: 'ai_error' }`. `list` is 0-based, 30 per page, newest first, `hasMore` from one extra row. `repliedBy` is the member's name or null. Only admins switch a monitor (403).
- Final review fixes (after task 9):
  - A provider or storage error in `fetchNew` no longer throws: it is logged, pauses the monitor as `error` (the next successful poll clears it) and, when the list call itself failed on a provider with a quota, still counts one list call. The workflow is unchanged; the loop simply waits the provider's normal interval.
  - Each poll moves the monitor's `NEW` comments older than 24 hours to `PENDING/too_old`, and the AI takes the remaining `NEW` ones newest first. Only `NEW` comments can be claimed by `AUTO`; the app and the MCP keep `NEW|PENDING|SKIPPED|FAILED`. `retry` claims only from `FAILED`, whatever the stored via, so a failed AI reply can be sent again (it keeps via `AUTO` and counts against the AI limits).
  - `resolve` settles a `REPLYING` comment only after 10 minutes without a change (`updatedAt`), otherwise 409 "This reply is still being sent"; the screen shows "Sending…" until then. The comment view gains `updatedAt` (the MCP output leaves it out).
  - YouTube reads every page whole (skipping seen and old threads), follows the next page only while one had something new, up to 4 pages. Instagram asks for `comments_count` and skips the comments call of a media whose count is 0 or unchanged (`counts` in the provider cursor, kept to the media of the current list).
  - Block-list entries are capped (500 per list or edit, 100 characters per handle, 254 per e-mail). The AI prompt keeps `instructionsMd` in its rules block, so the instructions survive the 32,000-character cut of the brand context. Comment text is marked as third-party data in the MCP list tool and instructions. New index `SocialComment(organizationId, commentedAt)`.
