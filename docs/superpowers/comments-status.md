# Comment replies (Instagram and YouTube): status of the work

Spec: `docs/superpowers/specs/2026-12-09-comment-replies-design.md`. Plan:
`docs/superpowers/plans/2026-12-09-comment-replies.md`. Updated as each task finishes.

Last update: 2026-12-10

## Tasks

| #   | Task                                                | Status  | Commits       |
| --- | --------------------------------------------------- | ------- | ------------- |
| 1   | Brand rules                                         | Done    | see `git log` |
| 2   | Provider methods (`listComments`, `replyToComment`) | Done    | see `git log` |
| 3   | Storage, network, quota, claim                      | Done    | see `git log` |
| 4   | AI and processing rules                             | Done    | see `git log` |
| 5   | Workflow, monitors, channel deletion                | Pending |               |
| 6   | Comments API                                        | Pending |               |
| 7   | MCP tools                                           | Pending |               |
| 8   | Brand Hub tab                                       | Pending |               |
| 9   | Comments screen, menu, help                         | Pending |               |

## Waiting on the user

- QA with a real Instagram channel and a real YouTube channel.
- `db push` on production (`pnpm run prisma-db-push`) before the feature ships.
- Set `YOUTUBE_COMMENTS_DAILY_UNITS` if the default of 6,000 units per channel per day does not fit the channel quota.
- Merge into `dev`.

## Decisions

- Schema relations: the new tables (`CommentMonitor`, `SocialComment`) cascade from `Organization` and `Integration`; `SocialComment.postId` has no FK (posts are deleted on their own); `repliedById` and `commentRepliesUpdatedById` are set null when the user is deleted.
- Instance cap on polling (R4): when the provider has a quota and today's instance units are at or above `dailyUnits`, `fetchNew` makes no call, sets `pausedReason = 'daily_limit'` and returns it. The next successful poll clears the pause. Members and the MCP are never refused by the cap, their replies only count units.
- A disabled channel pauses, it does not stop (R5): `fetchNew` sets `pausedReason` to `disabled`, `refresh_needed` or `in_between_steps` and makes no call. A deleted channel also makes no call; ending the loop and removing the rows is `poll`'s job.
- AI reply URLs (R7): `validReply` compares parsed URLs, never text prefixes. Every `http(s)://` link and every scheme-less `www.` link must have the same origin as an active product's `landingUrl` and a path equal to or under it; an unparseable URL is refused. `https://shop.com.evil.io/x` and `www.other.io` fail against `https://shop.com`.
- A paused channel (`disabled`, `refresh_needed`, ...) keeps the loop alive, but `poll` returns no comment ids while paused, since no reply could go out.
