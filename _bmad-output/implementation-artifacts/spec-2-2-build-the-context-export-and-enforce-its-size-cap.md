---
title: 'Build the Context Export and enforce its size cap'
type: 'feature'
created: '2026-12-01'
status: 'done'
baseline_commit: '8f0b219fb12fd3640e399f88ee2ebf749a78846a'
route: 'dispatch'
review_loop_iteration: 1
context:
  - '{project-root}/_bmad-output/implementation-artifacts/epic-2-context.md'
  - '{project-root}/_bmad-output/planning-artifacts/prds/prd-brand-hub-2026-12-01/addendum.md'
  - '{project-root}/CLAUDE.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The Brand Voice and the Positioning are stored, but nothing turns them into the single, deterministic Markdown file that M-Core, Claude and local scripts will consume. Nothing bounds its size either.

**Approach:**
- Add one `BrandSnapshot` type, loaded only by the repository, and one pure `render(snapshot)` that produces the FR-21 file; `build(orgId)` combines the two.
- Every Brand Hub write checks the 60,000-character cap inside the write lock, through the same renderer.
- Expose the result, with sizes, at `GET /brand-hub/export`.

## Boundaries & Constraints

**Always:**
- `BrandSnapshot` (`brand-hub/brand.snapshot.ts`) is the only in-memory brand shape. `BrandHubRepository.loadSnapshot(orgId, tx?)` is the only builder. It loads the Organization name with `select: { name: true }`, never from request data.
- `BrandContextService.render(snapshot, now)` is pure, and `now` is injected. `build(orgId)` is `render(await loadSnapshot(orgId), new Date())`. Nothing else formats brand Markdown. `BrandContextService` never writes.
- Output format:
  - `# {name cut to 100 code points}: brand context`, then `Generated {YYYY-MM-DDTHH:MM:SSZ}`, then `## Brand Voice` and `## Positioning`, in that order;
  - UTF-8 and LF only (CRLF becomes LF);
  - exactly one blank line between blocks, one trailing newline, and no trailing whitespace at the end of user text;
  - a null part omits its section, so an empty brand gives only the title and `Generated`.
- Demotion walks top-level `marked.lexer` tokens:
  - a `heading` becomes `'#'.repeat(min(depth + 2, 6)) + ' ' + text`, keeping the token's trailing newlines;
  - every other token is emitted from `raw`, unchanged.

  Setext headings therefore become ATX, and code, tables, block quotes and lists are copied as typed.
- `marked` is a direct dependency pinned to exactly `16.4.2`.
- Size: one exported helper, `exportBodySize(markdown)`, counts code points (`[...s].length`) of the file minus the title and `Generated` lines. Word count comes from one exported `countWords(text)`.
- Cap (FR-28): inside `withOrgWriteLock`, a write loads the snapshot with `tx`, applies its change in memory, and renders.
  - It is refused only when the new size is over 60,000 **and** larger than the current size. Shrinking always succeeds.
  - The refusal is 400 with "The context export would have {new} characters. The limit is 60,000." and nothing is stored.
- `GET /brand-hub/export` is for any member. It returns `{ markdown, chars, cap: 60000, tokensApprox: ceil(chars / 4), included: { brandVoice: { words, chars } | null, positioning: { words, chars } | null } }`.

**Never:**
- No regex heading scanner.
- No caching of the export.
- No change to stored text.
- No public endpoint, stale-page guard or frontend (2.3–2.6).
- No Visual Identity or Products sections (Epics 3–4).
- No Organization id taken from a body, query or path parameter.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Empty brand | No `BrandDna`, or both parts null | `# {name}: brand context\n\nGenerated …Z\n` | N/A |
| Voice only | Brand Voice saved, Positioning null | Title, Generated, `## Brand Voice` block; no other `##` | N/A |
| Demotion | `# A`, `## B`, `####### -`, Setext `T\n===` | `### A`, `#### B`, `######`-capped, `### T` | N/A |
| Code untouched | A fenced block holding `# comment` lines, and a table | Copied byte for byte; no `#`/`##` line can appear outside code | N/A |
| Determinism | Same data, two `now` values | Output differs only in the `Generated` line | N/A |
| Long name | 150-character Organization name | Title holds the first 100 code points | N/A |
| Over cap | A write making the body 60,001 characters (above the current size) | 400 with the message; the stored text is unchanged | Inside the lock |
| Shrinking over cap | The body is already above 60,000 and the save makes it smaller | Accepted | N/A |
| Export payload | Any member, `GET /brand-hub/export` | `markdown` equals `build(orgId)`; `chars` equals `exportBodySize(markdown)`; `included` holds the counts or null | N/A |
| Tenant isolation | Organizations A and B with different texts | `build(A)` contains none of B's text | N/A |
| Unclosed block | Brand Voice ends inside an unclosed fenced code block (```` ``` ```` or `~~~`) or an unclosed `<!--` comment; Positioning is saved | The export closes the block at the end of that part (matching fence, or ` -->`), so `## Positioning` and its text stay outside it; the stored text is unchanged | N/A |

**Decisions:**
- An unclosed fenced code block or HTML comment at the end of a part is closed in the export only (human decision after review loop 1); storage stays as typed.
- `marked@16.4.2` is added with `npx -y pnpm@10.6.1 add -w marked@16.4.2` (the `packageManager` version), which updates `package.json` and `pnpm-lock.yaml` together.

</frozen-after-approval>

## Code Map

- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.repository.ts` -- from 2.1: `withOrgWriteLock`, save methods taking `tx`. Add `loadSnapshot(orgId, tx?)`, which reads the Organization name and the `BrandDna` parts.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand-hub.service.ts` -- from 2.1: `assertCanEdit`, `saveBrandVoice`/`savePositioning` (blank becomes `null` via `partValue`). Add the cap check inside the existing lock callbacks.
- `libraries/nestjs-libraries/src/database/prisma/brand-hub/test/two-orgs.fixture.ts` -- `buildBrandHub(prisma)` builds the classes by hand; extend it to construct `BrandContextService`.
- `apps/backend/src/api/routes/brand-hub.controller.ts` -- add `GET /export`.
- `libraries/nestjs-libraries/src/database/prisma/database.module.ts` -- register `BrandContextService`.
- `node_modules/marked` 16.4.2 -- the lexer normalizes CRLF. `heading` tokens carry `depth`, `text` and a `raw` with trailing newlines, and Setext headings arrive as `heading`. Headings inside `blockquote` and `list` stay inside those tokens.

## Tasks & Acceptance

**Execution:**
- [x] `package.json` / `pnpm-lock.yaml` -- add `marked` exactly `16.4.2` to `dependencies`, with the command in Decisions.
- [x] `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.snapshot.ts` -- `BrandSnapshot { organizationName: string; brandVoiceMd: string | null; positioningMd: string | null }`.
- [x] `brand-hub.repository.ts` -- `loadSnapshot(organizationId, tx?)`.
- [x] `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.ts` -- `render`, `build`, exported `exportBodySize`, `countWords` and `EXPORT_CAP = 60000`; `getExportPayload(orgId)`.
- [x] `brand-hub.service.ts` -- inside each lock callback, load the snapshot, apply the part, render, compare sizes, and throw `HttpException(message, 400)` before writing.
- [x] `brand-hub.controller.ts` -- `GET /brand-hub/export` returns `getExportPayload(org.id)`.
- [x] `database.module.ts`, `two-orgs.fixture.ts` -- register and construct `BrandContextService`.
- [x] `libraries/nestjs-libraries/src/database/prisma/brand-hub/brand.context.service.spec.ts` -- cover every matrix row. Pure `render` tests need no database; the cap, payload and isolation rows use the fixture. Also: a heading-heavy cap test through the controller and its DTO pipe (two DTO-valid parts of `'#\n'.repeat(10000)` exceed the cap only because demotion grows them; assert 400 and an unchanged row); an empty heading (`#`) renders as `###` with no trailing space.

**Acceptance Criteria:**
- Given the addendum example's Brand Voice and Positioning sections, when they are rendered, then the output matches those sections line for line.
- Given `pnpm test:brand-hub`, when it runs, then the 2.1 specs and the new specs all pass.

## Implementation Notes

- Pattern check (CLAUDE.md): five suggestions reviewed and kept as built — the file names `brand.snapshot.ts`/`brand.context.service.ts` and the exported `build`/`countWords` are fixed by the spine for later stories, the two-query `loadSnapshot` was rejected in triage (#27), and the comma-formatted cap message is the message the spec requires.

## Spec Change Log

- Loop 1 (intent_gap, edge-case hunter): an unclosed fence or `<!--` at the end of a part swallowed the following sections in the export. The human decided to close the block in the export only; the decision and a matrix row were added to the frozen block. Tasks gained two tests (a reachable heading-heavy cap case and an empty heading with no trailing space). KEEP from attempt 1 (diff saved at `scratchpad/diff-2-2-attempt1.patch`): `loadSnapshot` reading the name with `select: { name: true }`; the pure `render(snapshot, now)` with newlines in the name replaced by spaces; `demote` walking top-level tokens; `assertWithinCap` inside the lock comparing the current and next sizes; the `getExportPayload` shape; the `marked` dependency added with pinned pnpm 10.6.1.

## Review Triage Log

| # | Layer | Finding | Verdict | Evidence | Route |
|---|---|---|---|---|---|
| 1 | edge-case | Unclosed fence or `<!--` at the end of a part swallows later sections | high | Confirmed with marked 16.4.2: the code or html token runs to EOF, so `## Positioning` lands inside it | intent_gap (resolved: close in export) |
| 2 | verification-gap | The cap is tested only with sizes the API cannot send | medium | Pre-verified: the DTO caps each part at 20,000; only heading demotion can push the export past 60,000 | moot (loopback); carried into Tasks |
| 3 | blind | An empty heading leaves a trailing space (`### `) | low | `demote('#\n\ntext')` returns `'### \n\ntext'`; the fix is a direct correction | moot (loopback); carried into Tasks |
| 4 | verification-gap | Brand Hub specs are not run in CI | medium | Pre-verified: no workflow runs any test script | defer |
| 5 | edge-case | Headings inside lists or block quotes are not demoted | false | The frozen rule and AD-4 keep them as typed; their lines are prefixed (`> `, list indent), so they are not top-level headings | reject |
| 6 | edge-case | Raw `<h1>` HTML passes through | low | Real, but unlikely in a brand document; the fix adds HTML parsing | reject |
| 7 | edge-case | A whitespace-only stored part renders an empty section | false | Every write goes through `partValue`, which stores `null` for blank text | reject |
| 8 | edge-case, blind | A missing Organization renders `# : brand context` | false | The Organization always comes from the authenticated session; no path reaches `loadSnapshot` without a live Organization | reject |
| 9 | blind | Lockfile lines unrelated to `marked` changed | false | Produced by the pinned pnpm 10.6.1 normalizing the file; no package version changes | reject |
| 10 | blind | No test for a refused first save | low | Unreachable: one part of at most 20,000 characters renders at most about 50,000, under the cap | reject |
| 11 | blind | `included` counts measure stored text | low | A documented choice; the screen shows approximate sizes | reject |
| 12 | blind | `getExportPayload` duplicates `build` | low | Both call `render` on the same snapshot; no second formatting path exists | reject |
| 13 | blind | The cap check renders twice inside the lock | low | At most two renders of about 60k characters; negligible next to the round trips | reject |
| 14 | blind | `exportBodySize` depends on the layout | low | The title and `Generated` are fixed by the frozen format; unlikely to drift silently | reject |
| 15 | blind | The "any member" test uses no member | low | The route reads only the session Organization; membership is enforced by the auth middleware | reject |
| 16 | blind | Missing Positioning-only and both-blank render cases | low | Symmetric to the tested cases; blank parts are stored as `null` | reject |
| 17 | blind, edge-case | Unclosed `<pre>`/`<script>`/`<style>`/`<textarea>`/`<?`/`<!DOCTYPE`/`<![CDATA[` blocks still swallow later sections | high | Verified with marked 16.4.2: the final `html` token's raw holds `## Positioning`; the decision's intent (later sections stay outside) has one reading | patch |
| 18 | blind | Branches of the fence-closing logic are untested (indented fence, longer closer, mixed fence characters, Positioning last) | low | The regex logic decides whether sections are swallowed; the fix is tests only | patch |
| 19 | verification-gap | No test pins the cap check inside the lock under concurrent saves | medium | Pre-verified: every cap test runs one save at a time | patch |
| 20 | edge-case | Unclosed `<!--` inside a list item or block quote | low | The Markdown container closes the HTML block; only an HTML rendering of the export would hide content | reject |
| 21 | edge-case | Missing Organization renders `# : brand context` | false | carried: same claim as #8; the Organization comes from the session | reject |
| 22 | blind, edge-case | `trimEnd()` removes trailing spaces from the last line of an unclosed fence | low | Real, but trailing spaces at the end of an unclosed code block do not change meaning; unlikely to matter | reject |
| 23 | edge-case | `included` counts raw text | low | carried: same claim as #11 | reject |
| 24 | edge-case | `<div>\n# x\n</div>` keeps a `# x` line | low | CommonMark reads it as HTML, not a heading; only a naive line splitter is affected; same class as #6 | reject |
| 25 | edge-case | `render` depends on `now` | false | The frozen Constraints require `now` to be injected | reject |
| 26 | blind | Link reference definitions resolve across sections | low | Real but rare in brand documents; the fix needs label rewriting | reject |
| 27 | blind | `loadSnapshot` uses two queries | low | Two indexed point reads; consistency inside the lock is preserved by `tx` | reject |
| 28 | blind | The cap error does not state the overage | low | The message states the new size and the limit; the frontend can compute the difference | reject |
| 29 | blind | The cap policy lives in `BrandHubService` | false | Every Brand Hub write (Epics 3–4 included) goes through `BrandHubService`, so the private helper is reachable by all of them | reject |
| 30 | blind | `exportBodySize` re-parses the render | low | carried: same claim as #14 | reject |
| 31 | blind | The title cut can split a grapheme cluster | low | Only names longer than 100 code points ending in a multi-code-point emoji; cosmetic | reject |
| 32 | blind | Lockfile normalization and the exact `marked` pin | false | carried: same claim as #9; the exact pin is a frozen requirement | reject |

## Verification

**Commands:**
- `./node_modules/.bin/vitest run --config vitest.config.ts` -- expected: all specs pass.
- `./node_modules/.bin/tsc --noEmit -p apps/backend/tsconfig.json` -- expected: no errors in the touched files (7 errors already exist elsewhere).

**Manual checks (if no CLI):**
- `pnpm-lock.yaml` lists `marked: 16.4.2` under the root importer's dependencies.
