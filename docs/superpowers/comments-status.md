# Comment replies (Instagram and YouTube): status of the work

Spec: `docs/superpowers/specs/2026-12-09-comment-replies-design.md`. Plan:
`docs/superpowers/plans/2026-12-09-comment-replies.md`. Updated as each task finishes.

Last update: 2026-12-10

## Tasks

| #   | Task                                                | Status  | Commits       |
| --- | --------------------------------------------------- | ------- | ------------- |
| 1   | Brand rules                                         | Done    | see `git log` |
| 2   | Provider methods (`listComments`, `replyToComment`) | Done    | see `git log` |
| 3   | Storage, network, quota, claim                      | Pending |               |
| 4   | AI and processing rules                             | Pending |               |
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
