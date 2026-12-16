# Comment replies (Instagram and YouTube): status of the work

Spec: `docs/superpowers/specs/2026-12-09-comment-replies-design.md`. Plan:
`docs/superpowers/plans/2026-12-09-comment-replies.md`. Updated as each task finishes.

Last update: 2026-12-14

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

Merged into `dev` on 2026-12-10 (fast-forward to `4c9d57db`).

## QA with real channels (2026-12-10 to 2026-12-12)

Run locally and on `impulsa.fly.dev` with the Gamelo Instagram and YouTube channels, auto replies off.

Passed:
- Brand Hub tab: instructions and a blocked handle save and survive a reload; the handle is stored lower-case without `@`.
- Monitors switch on, start one workflow each and poll on time (Instagram every 10 minutes); comments made before the switch are never collected.
- A broken YouTube token pauses the monitor as `refresh_needed`, makes one Google call and no more, flags the channel and the screen says to reconnect.
- The channel's own comment (`@gamelo.live`) is stored as `SKIPPED/own_comment`; follower comments land as `PENDING/auto_reply_off`.
- The MCP list tool returns the collected comments of `impulsa.fly.dev`.
- After the token fix (PR #8, deployed 2026-12-14): the Instagram monitor collects again without another reconnect, the first poll read every media with comments at once, and the "Teste 1" comment that had been deleted and posted again was collected. A reply through the MCP (`commentReplyTool`) went out on Instagram (`REPLIED`, via `MCP`). Retry on the reply to a comment deleted on Instagram fails with "This comment was deleted on Instagram or can not be answered" and leaves the channel connected; Ignore moves it out of the failed list. After the YouTube channel was reconnected, Retry sent the app reply to "Teste YT" (`REPLIED`, via `APP`).

Bugs found and fixed:
- An Instagram comment without text (GIF or sticker) failed the whole insert, and as the cursor only moves on success the channel never collected again. Missing text and author are now empty strings (`ab8bb52e`).
- A reply to a comment deleted on Instagram got `error_subcode 33`, which the provider maps to refresh-token; the refresh Instagram cannot do flagged a working channel for reconnection in production. `replyToComment` now fails only that comment with "This comment was deleted on Instagram" (`4cf1c9a6`).
- A comment deleted and another added on the same media within one tick kept `comments_count` unchanged, so the new one was skipped. It happened in the first real test. Instagram now reads every media with comments again once an hour whatever its count (`fullReadAt` in the provider cursor; a cursor saved before has none, so the first poll after the deploy reads them all). Media with no comments are still skipped.
- With auto replies on, a comment without text (GIF or sticker) would have gone to the AI as an empty comment. It now waits for a member as `PENDING/no_text`, without calling the AI.
- The comments code read the channel straight from the database and never decrypted its tokens (`encrypt integration tokens`, `4ff97adf`). It only worked while a channel still had a plain token: after the Gamelo Instagram was reconnected on 2026-12-12 10:26 its token was stored encrypted, Meta answered "Cannot parse access token" (code 190, shown as "The account is missing some permissions...") to every poll and reply, and a YouTube refresh sent the encrypted refresh token to Google (`invalid_grant`), which flagged the channel. `fetchNew` and `send` now pass the channel through `IntegrationService.decryptTokens`, like the post activities. The YouTube "token expired" seen earlier in this QA was most likely the same bug.

Seen in QA and fixed after it (deployed with PR #9, see Release):
- The channel's own comments older than 24 hours ended as `PENDING/too_old` instead of `SKIPPED/own_comment`: each poll moved the old `NEW` comments to pending before the processor applied its rules. `pendOlderThan` is gone; the age is now a rule of `process`, after own comment and blocked handle and before any AI call, so an old comment still waits as `PENDING/too_old` and the brand's own one is skipped.
- A reply that failed because the channel needs reconnecting was stored with an empty `detail` and the reason `network_error`. The reason of a `FAILED` reply now says why: `refresh_needed` (the channel has to be reconnected), `comment_not_found` (the comment was deleted or can not be answered, a new `CommentNotFound` error the provider throws) or `network_error` (anything else), and `ChannelNeedsRefresh` carries a message for `detail`.
- A failed action showed the server's English text in the Portuguese screen. The toast is now translated ("The reply could not be sent" for a refused reply, the generic text otherwise); why it failed is on the comment's row.
- The monitor switches, the channel filter and the rows showed only the channel name, so the Instagram and YouTube "Gamelo" could not be told apart. Switches and rows show the platform icon; the filter options and the switches' labels read "Gamelo · Instagram".

Seen in QA, not fixed yet:
- The provider's `handleErrors` maps any `190,` (an access token Meta refuses) to a bad body ("The account is missing some permissions..."), shared with posting, so a refused token pauses the comments monitor as `error` (it keeps trying every 10 minutes) instead of `refresh_needed`. Retry of the deleted "adorei esse post!" comment can never succeed: ignore it.

## Waiting on the user

- Run the QA of PR #9 on `impulsa.fly.dev` (the switches and rows show the platform, a failed reply says why, the toast is in Portuguese).
- Set `YOUTUBE_COMMENTS_DAILY_UNITS` if the default of 6,000 units per day does not fit the YouTube quota. The cap is per instance (one Google project), shared by every monitored YouTube channel; a missing, non-numeric or non-positive value keeps 6,000.

## Release

- Shipped on 2026-12-11 with PR #6 (`dev` into `main`, merge commit `60ddb4b1`), together with the
  draft posts in Approvals (see `approvals-drafts-status.md`). The "Deploy to Fly" run ended in
  success; the app runs `prisma db push` when it boots, which creates the new tables.
- Turning a monitor on and reading comments in production was checked in the QA above.
- The QA fixes shipped on 2026-12-14 with PR #7 (empty comments, deleted comment, hourly read, `no_text`) and PR #8 (token decryption), both deployed.
- The four fixes found after them (old own comments, why a reply failed, translated toast, platform of each channel) shipped on 2026-12-14 with PR #9 (merge commit `e3001a46`), together with the Sales translations for every locale. The "Deploy to Fly" run ended in success and `impulsa.fly.dev/api/` answers.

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
  - YouTube reads every page whole (skipping seen and old threads), follows the next page only while one had something new, up to 4 pages. Instagram asks for `comments_count` and skips the comments call of a media whose count is 0 or unchanged (`counts` in the provider cursor, kept to the media of the current list); once an hour (`fullReadAt`) it reads every media with comments whatever the count, since a deletion plus a new comment keep the count.
  - Block-list entries are capped (500 per list or edit, 100 characters per handle, 254 per e-mail). The AI prompt keeps `instructionsMd` in its rules block, so the instructions survive the 32,000-character cut of the brand context. Comment text is marked as third-party data in the MCP list tool and instructions. New index `SocialComment(organizationId, commentedAt)`.
