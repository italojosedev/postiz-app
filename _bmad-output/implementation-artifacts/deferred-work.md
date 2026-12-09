- source_spec: `_bmad-output/implementation-artifacts/spec-1-1-create-an-organization-through-the-api.md`
  summary: Make the default active Organization deterministic when no `showorg` cookie is set (`getOrgsByUserId` has no `orderBy`; `AuthMiddleware` falls back to `organization[0]`).
  evidence: Unverified, would be medium. Pre-existing for every multi-Organization User and made more common by Epic 1. Settle by checking which row Postgres returns first after the original Organization's row is updated (e.g. `streakSince`), with no `showorg` cookie. A fix changes a shared method used by the auth middleware, listing and account deletion, so it needs its own story.
- source_spec: `_bmad-output/implementation-artifacts/spec-1-1-create-an-organization-through-the-api.md`
  summary: Add automated tests for `POST /user/organizations` (repository write shape, DTO trim and length, 5-per-hour limit per User).
  evidence: The repository has no runnable Jest project, so nothing guards these rules against regression; the story was verified with a throwaway harness. Until a test setup exists, cover them with numbered steps in the PR's `# QA` section.
- source_spec: `_bmad-output/implementation-artifacts/spec-1-2-create-an-organization-from-the-switcher.md`
  summary: Add automated tests for the create modal (DTO message and trim, create → change-org → onboarding redirect, refusal toast) and run its manual QA once Story 1.3 shows the switcher to single-Organization Users.
  evidence: No runnable test project exists for frontend or backend; the local account has one Organization, so the row could not be seen in the browser during Story 1.2.
- source_spec: `_bmad-output/implementation-artifacts/spec-1-3-create-a-second-organization-when-i-have-only-one.md`
  summary: Confirm the hover-only Organization switcher menu (and its "Create organization" row) is reachable on touch devices and at the `mobile:` breakpoint.
  evidence: Unverified, would be medium. The menu opens only through `group-hover:flex`, with no click toggle; mobile browsers usually emulate hover on tap. Settle by tapping the Organization icon on a real phone.
- source_spec: `_bmad-output/implementation-artifacts/spec-1-3-create-a-second-organization-when-i-have-only-one.md`
  summary: Add `uploads/` to `.gitignore` or move `UPLOAD_DIRECTORY` outside the repository.
  evidence: `git check-ignore` does not ignore `uploads/`, which holds local media files; a `git add -A` would commit them.

- source_spec: `_bmad-output/implementation-artifacts/spec-2-1-save-the-brand-voice-and-the-positioning-through-the-api.md`
  summary: No CI step runs `pnpm test:brand-hub` against a migrated Postgres, so the Brand Hub specs only protect behavior when run by hand.
  evidence: `.github/workflows/build.yml` runs only `pnpm install` and `pnpm run build`; the repo has no test step at all, and adding one with a Postgres service is broader than this story.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-1-save-the-brand-voice-and-the-positioning-through-the-api.md`
  summary: Account deletion leaves the `BrandDna` row (brand voice and positioning text) of the soft-deleted Organization in the database.
  evidence: `users.service.ts` `deleteAccount` deletes `AgentSettings` but not `BrandDna`; Story 5.2 (`purgeOrganization`) is planned to remove it.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-2-build-the-context-export-and-enforce-its-size-cap.md`
  summary: The Context Export renderer and size cap specs run only through `pnpm test:brand-hub` by hand; no CI step runs them.
  evidence: No workflow in `.github/workflows` runs a test script; same root cause as the 2.1 entry.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-3-fetch-the-context-export-from-the-public-api.md`
  summary: Publish a "Brand context" page on docs.postiz.com for `GET /public/v1/context/export` (auth, headers, `download=1`, 60/min limit) before the Brand Hub launches (NFR-B10).
  evidence: The public API docs live outside this repository (README.md links to docs.postiz.com/public-api); the story ships only the consent line and the Swagger description.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-3-fetch-the-context-export-from-the-public-api.md`
  summary: `pos_` OAuth tokens of soft-deleted Organizations still authenticate on every existing public route and MCP, because `findByAccessToken` does not filter `organization.deletedAt`.
  evidence: `oauth.repository.ts:231-260` filters only `accessToken` and `revokedAt`; Story 2.3 closes it only for the export route to avoid changing existing routes.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-3-fetch-the-context-export-from-the-public-api.md`
  summary: Failed credentials on the public API (including `/public/v1/context/export`) are not rate limited, because `PublicAuthMiddleware` rejects them before any route guard runs and the global guard only throttles `POST /public/v1/posts`.
  evidence: `ThrottlerOrgGuard` runs after the middleware; pre-existing for every public route.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-3-fetch-the-context-export-from-the-public-api.md`
  summary: `test:brand-hub` now also guards the shared `PublicAuthMiddleware` Bearer change, which raises the priority of running it in CI (see the 2.1/2.2 entries).
  evidence: No workflow in `.github/workflows` runs vitest.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-4-refuse-writes-from-a-stale-tab.md`
  summary: The Context Export still lets user text produce `#`/`##` headings when they sit inside a list item, a blockquote or a raw HTML block (`<h2>`), because `demote` in `brand.context.service.ts` only rewrites top-level `heading` tokens.
  evidence: Found by the code-review pass during Story 2.4 (outside its diff, from Story 2.2). `marked.lexer('- x\n\n  ## Positioning')` returns one `list` token whose raw is copied unchanged; the same holds for `> ## Positioning` and `<h2>Positioning</h2>`. Contradicts the epic rule "no user text can yield a #/## line outside code".
- source_spec: `_bmad-output/implementation-artifacts/spec-2-4-refuse-writes-from-a-stale-tab.md`
  summary: The Brand Hub frontend wiring of the stale-tab guard (`setLoadedOrg` in `LayoutComponent`, the Reload modal in `layout.context.tsx`) and the CORS preflight for `x-loaded-org` have no automated test.
  evidence: The repository has no frontend or HTTP test setup; `loaded.org.spec.ts` covers the guard, `customFetch` and `isLoadedOrgMismatch` directly. Check both by hand in Story 2.5's two-tab QA.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-4-refuse-writes-from-a-stale-tab.md`
  summary: Refused `POST /user/organizations` attempts (400 validation, impersonation refusal) still consume the 5-per-hour creation limit, because `ThrottlerUserGuard` runs before the validation pipe.
  evidence: Found by the code-review pass during Story 2.4 (from Story 1.1, `users.controller.ts:309`). Five 400s followed by a valid name gives 429.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-5-edit-the-brand-voice-and-the-positioning-in-the-brand-hub.md`
  summary: Browser Back/Forward inside the app leaves the Brand Voice or Positioning editor with unsaved text and no confirmation.
  evidence: The guard covers `beforeunload`, secondary-menu switches and same-origin `<a href>` clicks; the Next app router has no navigation-blocking API, so `popstate` needs a history-replay mechanism.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-5-edit-the-brand-voice-and-the-positioning-in-the-brand-hub.md`
  summary: A current member with no name on their profile is shown as "Last saved ... by a former member", because `BrandHubService.displayName` returns null both for a deleted saver and for an empty name.
  evidence: Seen in the Story 2.5 Chrome check with the logged-in SUPERADMIN, whose profile has no name. Story-notes 44 and the AC define a null name as "a former member"; telling the cases apart needs a backend response change (a flag, never the email).
- source_spec: `_bmad-output/implementation-artifacts/spec-2-5-edit-the-brand-voice-and-the-positioning-in-the-brand-hub.md`
  summary: After a stale-tab 409, closing the Reload modal leaves the editor in its saving state (Save spinning, Discard disabled), and Reload or closing the browser tab also shows the browser's leave prompt.
  evidence: Story 2.4 keeps the refused request pending so no screen handles 409; the in-app Leave on a menu switch still exits. Seen in the Story 2.5 Chrome check.
- source_spec: `_bmad-output/implementation-artifacts/spec-2-5-edit-the-brand-voice-and-the-positioning-in-the-brand-hub.md`
  summary: The new Brand Hub frontend specs (`apps/frontend/src/components/brand-hub/*.spec.ts(x)`) run only through vitest by hand; no CI step runs them.
  evidence: Same root cause as the 2.1-2.4 entries.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-accept-and-serve-brand-svgs-safely.md`
  summary: Inkscape exports that keep editor metadata (`sodipodi:*`, `inkscape:*`, RDF metadata) are refused with "This SVG contains a script or event handler.", which is misleading.
  evidence: DOMPurify's SVG profile removes those parts and AD-6 refuses any non-BODY removal. Inkscape's "Plain SVG" export passes. The same holds for legacy Illustrator "Save As SVG" files that declare entities in the DOCTYPE (`[<!ENTITY ns_svg ...>]`, `i:pgf`): they are refused as not an SVG or as a script; Illustrator's "Export As" output passes. Allowing editor namespaces or giving them their own message changes AD-6 and needs a human decision; Story 3.3 should at least tell users to export plain SVG.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-accept-and-serve-brand-svgs-safely.md`
  summary: `libraries/helpers/src/utils/accept.svg.ts` imports jsdom and builds a window at module load, so no frontend file may import it, not even for `SVG_ERRORS` or `SVG_MAX_BYTES`.
  evidence: The spine fixes the path in the shared helpers library. Story 3.3 must keep its 200 KB text separate or move the constants to a side-effect-free file.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-accept-and-serve-brand-svgs-safely.md`
  summary: `ThrottlerRealIpGuard` keys on the first `X-Forwarded-For` entry, which a client can spoof to bypass the per-IP limit of `GET /public/brand-files/:token.svg` (unverified; depends on whether the production proxy overwrites the header).
  evidence: Pre-existing guard shared with the auth and OAuth routes; the spine mandates it for this route.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-1-accept-and-serve-brand-svgs-safely.md`
  summary: The new `accept.svg.spec.ts` and `brand-files.spec.ts` run only through vitest by hand; no CI step runs them.
  evidence: Same root cause as the 2.1-2.5 entries.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-2-save-the-visual-identity-kit-through-the-api.md`
  summary: `PUT /brand-hub/visual-identity` parts over 1 MB, or more than 24 parts, get multer's own 413/400 body without the `errors[]` paths, and no test covers these limits.
  evidence: Seen in the Story 3.2 curl check (2 MB part gives `{"message":"File too large","statusCode":413}`). Parts up to 1 MB get the per-slot acceptSvg message. Mapping MulterError needs an exception filter or a custom interceptor; Story 3.3 can also check the size before sending.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-2-save-the-visual-identity-kit-through-the-api.md`
  summary: The Context Export "Included" card still shows "Set it up" for Visual Identity when the kit is filled; only the empty check reads `included.visualIdentity`.
  evidence: The card belongs to Story 3.3's screen work; `included.visualIdentity: { lines }` is already served.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-2-save-the-visual-identity-kit-through-the-api.md`
  summary: `GET /brand-hub` reads every Logo and Graphic Element `svgContent` (up to 24 x 200 KB) only to report file sizes.
  evidence: Frozen decision of Story 3.2 because no size column exists; a size column written by `createSvgFile` would remove the read.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-2-save-the-visual-identity-kit-through-the-api.md`
  summary: `elementKey` follows FR-21 literally, so keys keep edge dashes, accented letters are dropped (`Café` gives `caf-`) and names in non-Latin scripts all become `-` and are refused as duplicates.
  evidence: FR-21 defines the key as lowercase with every run of non a-z0-9 replaced by `-`. Normalising (NFKD, trimming dashes, a fallback key) changes the export contract and needs a human decision before launch.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-2-save-the-visual-identity-kit-through-the-api.md`
  summary: A large Visual Identity save runs up to about 44 sequential writes inside one interactive transaction with Prisma's default 5 s timeout (unverified).
  evidence: A timing run of a 20-element plus 4-logo save against a slow database would settle whether P2028 can occur.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-2-save-the-visual-identity-kit-through-the-api.md`
  summary: The new `brand.visual.identity.spec.ts` runs only through vitest by hand; no CI step runs it.
  evidence: Same root cause as the 2.1-3.1 entries.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-3-fill-in-the-visual-identity-screen.md`
  summary: The Typography sample loads stylesheets from `fonts.googleapis.com` at runtime, a third-party request the app did not make before; the links stay in `document.head` for the session.
  evidence: Frozen decision of Story 3.3 (the catalog is Google Fonts and no CSP blocks it). Self-hosted or privacy-sensitive deployments may want local font files or a config switch; needs a human product/privacy decision.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-3-fill-in-the-visual-identity-screen.md`
  summary: Server refusals on the Visual Identity screen show the server's English message under the field, so a Portuguese user sees mixed languages for checks only the server makes (SVG content, size above 1 MB, foreign element id).
  evidence: The 400 body carries `{ path, message }` with English text. Translating needs an error code per entry from `BrandHubService.checkKit`, an API contract change.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-3-fill-in-the-visual-identity-screen.md`
  summary: A Visual Identity draft is never re-based when SWR brings a newer kit, so a save from a tab opened before another editor's save drops that editor's new elements and colors.
  evidence: Last-write-wins is the documented rule (story-notes 8) and the API has no version check; a `updatedAt` precondition (409) would need an API change and a human decision.
- source_spec: `_bmad-output/implementation-artifacts/spec-3-3-fill-in-the-visual-identity-screen.md`
  summary: The new `brand.visual.identity.spec.tsx` runs only through vitest by hand; no CI step runs it.
  evidence: Same root cause as the 2.1-3.2 entries.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-1-manage-products-through-the-api.md`
  summary: A Product description that starts with another block marker (`- `, `1. `, `> `, `---`, `<div`) exports as that block instead of a paragraph, and an indented Value Proposition after a list description nests inside it.
  evidence: FR-21 only requires escaping a leading `#`, which is done; no user text can create a `#`/`##` line and open blocks are closed. Escaping every block start changes the export format and needs a decision.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-1-manage-products-through-the-api.md`
  summary: `hasPain` counts letters in an HTML comment, a link reference definition or a blockquote holding only a heading, so such a Value Proposition passes "at least one pain".
  evidence: Frozen decision of Story 4.1 (letters or digits in any non-heading block). Story 4.3 reuses `hasPain` in the resolver, so tightening it there keeps one rule.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-1-manage-products-through-the-api.md`
  summary: The duplicate-name check compares `toLowerCase()`, which does not fold `ß`/`SS` or Turkish dotted I, so "STRASSE" and "straße" can both exist.
  evidence: PRD asks for a case-insensitive comparison without defining folding; full Unicode case folding is a product decision.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-1-manage-products-through-the-api.md`
  summary: The 300 ms p95 Export Endpoint target with 50 Active Products and full documents was not measured.
  evidence: The epic asks for it in the PR; Story 4.2 adds assets, so measuring after 4.2 covers the full shape. Resolved by Story 4.2: measured in `brand.product.assets.spec.ts` and over HTTP.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-1-manage-products-through-the-api.md`
  summary: The new `brand.products.spec.ts` runs only through vitest by hand; no CI step runs it.
  evidence: Same root cause as the 2.1-3.3 entries.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-2-attach-product-assets.md`
  summary: The media library's presigned and multipart R2 uploads (`r2.uploader.ts` `generateRandomString`) still name objects with `makeId(20)`, which uses `Math.random`.
  evidence: Brand Hub files only use `IUploadProvider.uploadFile`, now 128 CSPRNG bits; the spine scopes the change to `CloudflareStorage`. Switching the media path is a separate change.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-2-attach-product-assets.md`
  summary: No test pins the 32-hex key of `CloudflareStorage.uploadStream` (media streaming path).
  evidence: The same one-line change as `uploadFile`/`uploadSimple`, which are tested; outside the Product asset path.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-2-attach-product-assets.md`
  summary: A Product asset upload can hold up to 20 parts of up to 16 MB in memory (about 320 MB per request), and a part over 16 MB or a 21st part fails the whole request with multer's 413/400.
  evidence: Frozen decision mirroring `KIT_PART_MAX_BYTES`; the 4.3 UI pre-checks size and count. Streaming uploads or a lower cap needs a product decision on the per-file size message.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-2-attach-product-assets.md`
  summary: The new `brand.product.assets.spec.ts` runs only through vitest by hand; no CI step runs it.
  evidence: Same root cause as the 2.1-4.1 entries.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-3-manage-the-catalog-on-the-products-screen.md`
  summary: A saver whose user row has no `name` and no `lastName` is shown as "a former member" on every Brand Hub screen (`displayName` returns null), although the member still exists.
  evidence: Seen in the 4.3 Chrome check with a nameless dev user. Telling a deleted user from a nameless one (e.g. falling back to the email) is a data-exposure decision on display names.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-3-manage-the-catalog-on-the-products-screen.md`
  summary: The Products screen keeps the editor on a Product that another member deletes; the next revalidation falls back to the first Product and drops an unsaved draft without notice.
  evidence: Review finding rejected as rare (needs a concurrent delete); a notice needs a busy/dirty channel the sibling screens do not have either.
- source_spec: `_bmad-output/implementation-artifacts/spec-4-3-manage-the-catalog-on-the-products-screen.md`
  summary: The new `brand.products.spec.tsx` runs only through vitest by hand; no CI step runs it.
  evidence: Same root cause as the 2.1-4.2 entries.
- source_spec: `_bmad-output/implementation-artifacts/spec-5-1-grant-and-revoke-brand-editor-rights.md`
  summary: `setEditorGrant` checks the membership and inserts the grant in two calls; a `deleteTeamMember` running in between can leave a grant for a non-member that revives on re-invite.
  evidence: Needs a concurrent grant and removal of the same member; a fix spans `BrandHubRepository` and `OrganizationRepository` in one transaction.
- source_spec: `_bmad-output/implementation-artifacts/spec-5-1-grant-and-revoke-brand-editor-rights.md`
  summary: The Brand Editors list shows a member without first/last name by email; attribution elsewhere still shows such a saver as "a former member" (unchanged, needs a human decision).
  evidence: Managers already see member emails in Team settings; `displayName` attribution untouched.
- source_spec: `_bmad-output/implementation-artifacts/spec-5-1-grant-and-revoke-brand-editor-rights.md`
  summary: The new `brand.editors.spec.ts` and `brand.editors.spec.tsx` run only through vitest by hand; no CI step runs them.
  evidence: Same root cause as the 2.1-4.3 entries.
- source_spec: `_bmad-output/implementation-artifacts/spec-5-2-remove-brand-hub-data-when-an-account-is-deleted.md`
  summary: A failed account-deletion purge is only logged and never retried, and Organizations soft-deleted before Story 5.2 keep their Brand Hub rows and raster files (raster public URLs stay reachable; SVGs already 404).
  evidence: Intent accepts log-and-continue; a sweep of Organizations with `deletedAt` set and remaining `BrandFile` rows touches historical production data and needs a human decision.
- source_spec: `_bmad-output/implementation-artifacts/spec-5-2-remove-brand-hub-data-when-an-account-is-deleted.md`
  summary: The new `brand.purge.spec.ts` runs only through vitest by hand; no CI step runs it.
  evidence: Same root cause as the 2.1-5.1 entries.
- source_spec: `_bmad-output/implementation-artifacts/spec-6-1-approve-destructive-agent-actions-in-the-chat.md`
  summary: A pending Agent approval lives only in the open page; reloading or switching thread drops the prompt while Mastra keeps the run suspended with an unanswered tool call (no re-show, no auto-decline, no expiry).
  evidence: `useLangGraphInterrupt` state is in memory; rebuilding it needs `agent.listSuspendedRuns` exposed through a new copilot route, or a decline-on-reopen policy (product decision).
- source_spec: `_bmad-output/implementation-artifacts/spec-6-1-approve-destructive-agent-actions-in-the-chat.md`
  summary: The approval prompt names the action from the tool id in English ("Delete post", "Trigger", "Integration schedule post") and shows raw JSON arguments; a translatable per-tool label/summary would need a new field on `AgentToolInterface`.
  evidence: Review finding; intent only requires naming the action. Also: AD-12 in the architecture spine still describes a static `requireApproval: true`, while the story (and code) use the per-call function.
- source_spec: `_bmad-output/implementation-artifacts/spec-6-1-approve-destructive-agent-actions-in-the-chat.md`
  summary: The new `load.tools.service.spec.ts` and `agent.approval.spec.tsx` run only through vitest by hand; no CI step runs them.
  evidence: Same root cause as the 2.1-5.2 entries.
- source_spec: `_bmad-output/implementation-artifacts/spec-6-1-approve-destructive-agent-actions-in-the-chat.md`
  summary: The Agent page (`/agents/new`) crashes in the dev app on load with "Cannot read properties of undefined (reading 'length')" in `ThirdPartyMedia` (`third-party.media.tsx:178`, `!data.length` when SWR returns no data), and `POST /copilot/agent` never answers when the Organization has no OpenAI key (the controller returns without responding).
  evidence: Seen in the 6.1 Chrome check; both files are untouched since Oct 2026 and unrelated to the approval change. `/third-party` itself returns `[]` on 3000 and 3100. They blocked a browser run of the approval prompt.
- source_spec: `_bmad-output/implementation-artifacts/spec-6-2-the-agent-writes-in-the-organization-s-voice.md`
  summary: The Agent truncation keeps whole `##` sections up to the first that does not fit, so a long Brand Voice + Positioning drops the (small) Visual Identity and Products sections, and a Brand Voice alone over 32,000 characters leaves only the marker.
  evidence: Owner rule is "truncate at the last `##` boundary"; skipping a section or trimming inside one would need a product decision (code-review finding). Brand Voice is capped at 20,000 characters, so the empty case needs heading-heavy text.
- source_spec: `_bmad-output/implementation-artifacts/spec-6-2-the-agent-writes-in-the-organization-s-voice.md`
  summary: The per-run brand version log reads `*UpdatedAt`/Product `updatedAt` in a second query and does not reflect logo, element or asset changes by itself; the SHA-256 of the injected body is the exact version.
  evidence: Review and code-review findings; widening `BrandSnapshot` was avoided (frozen decision).
- source_spec: `_bmad-output/implementation-artifacts/spec-6-2-the-agent-writes-in-the-organization-s-voice.md`
  summary: Tabs open on the previous frontend bundle send no `x-loaded-org`, so their Agent chat gets 409 (generic error, no Reload prompt) until reloaded after the deploy.
  evidence: FR-27 refuses a missing id; mention in the PR / release notes.
- source_spec: `_bmad-output/implementation-artifacts/spec-6-2-the-agent-writes-in-the-organization-s-voice.md`
  summary: The new `brand.injection.spec.ts` and `agent.chat.spec.tsx` run only through vitest by hand; no CI step runs them.
  evidence: Same root cause as the 2.1-6.1 entries.
