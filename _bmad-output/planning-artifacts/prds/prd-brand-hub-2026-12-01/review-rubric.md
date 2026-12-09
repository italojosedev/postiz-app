# PRD Quality Review — Brand Hub (Brand DNA & Products)

## Overall verdict
This is a well-built PRD. The thesis is sharp ("write down who it is once, in a form a language model reads well"), tenant isolation is treated as the first constraint, FRs mostly carry exact, testable consequences, and the addendum grounds the design in real code. What it puts at risk is the core promise itself: the export format is called a public contract but is only partly pinned down, nothing bounds the export's total size even though the whole idea is that it goes "into a system prompt as is", and two decisions on the tenant-selection and credential path (the `x-postiz-org` override and OAuth tokens) are left as Open Questions when the existing middleware already answers them by default, and answers them the opposite way to FR-2. Resolve those, and the security-relevant `[ASSUMPTION]`s, before stories are cut. Everything else is parameter tuning.

## Decision-readiness — adequate
Most decisions are stated as decisions. The route choice is argued in the addendum's "Rejected alternatives" (the `workspaceId` route was dropped because it "creates a path to request another tenant's data"). §7 Non-Goals and §8.2 name what was given up. The Open Questions in §10 are genuinely open, not rhetorical. Both `[NOTE FOR PM]` callouts sit at real tensions: the layout becoming a public contract (FR-21), and users expecting their brand voice in post-editor AI (§8.2).

The weakness is that some questions which decide whether the design is safe are parked as open even though the code already answers them by default. Several trade-offs are also chosen without saying what was given up: one all-powerful API key handed to GPU scripts, all-or-nothing editor grants, and last-write-wins editing with no history.

### Findings
- **[high] Open Questions 1 and 2 are already answered by the existing middleware, against FR-2** (§10 Q1, Q2; FR-2; FR-20) — `PublicAuthMiddleware` applies the `x-postiz-org` override and accepts `pos_` OAuth tokens on every `/public/v1` route. If the Export Endpoint is mounted under it like the other routes, it will honor the super-admin override, which is a client-supplied tenant selector. FR-2 forbids exactly that: "never from a client-supplied identifier". It will also accept OAuth tokens unless someone builds a way to stop it. So "open" here really means "the default ships unless someone acts". *Fix:* decide both now. Recommended: FR-20 explicitly refuses or ignores `x-postiz-org` (add a testable consequence), and states whether OAuth tokens are accepted. If they are, add an FR-2 consequence covering the token's authorized Organization.
- **[medium] The full-power API key is the only credential for a read-only use** (§4.6 description; UJ-2, UJ-3) — The Export Endpoint uses the Organization API key, which can also create and delete posts across all channels. The PRD sends that key to M-Core jobs and "a Python or Spine 2D script on a local GPU machine" without calling it a trade-off. *Fix:* add one sentence making it a conscious decision ("no read-scoped key in v1; the key is full-power") and either a `[NON-GOAL for MVP]` or an Open Question on scoped keys.
- **[medium] Editor grants are all-or-nothing, but the motivating journey is narrower** (UJ-5; FR-18; §2.1 Delegated editor) — UJ-5 is "Marta wants Joana… to maintain Products", yet the grant gives Joana edit rights over Brand Voice, Positioning and Visual Identity too. The trade-off (simplicity over per-part grants) is never named. *Fix:* state it in §4.5 as a decision, with per-part grants as a v2 non-goal.
- **[medium] Concurrent edits are unaddressed while there is no history** (FR-1, FR-4, §7 "No version history") — FR-1 only covers two concurrent *first* saves. Two Brand Editors saving the same document will silently overwrite each other, with no history to recover from. *Fix:* choose last-write-wins (say so) or a stale-save check (an "edited by X since you opened it" refusal), and add a consequence.
- **[medium] Tier gating is open but changes several FRs** (§10 Q3) — If the Brand Hub is gated like Sets and Signatures, then FR-17 (read-only screens), FR-20 (refusal), FR-25 (Agent block) and FR-26 (MCP) all need a "not on this plan" behavior. *Fix:* resolve before stories, or add a placeholder FR stating the gated behavior for each surface.

## Substance over theater — strong
Very little furniture. Personas are few and each drives an FR: Daniel drives FR-3 and FR-4, the M-Core job drives FR-20, Rafa drives FR-21 and FR-22, Marta and Joana drive FR-18 and FR-25. The Vision is specific to this product and could not move into another PRD ("one tenant's voice or product data reaching another tenant's model would be a breach"). NFRs carry product-specific content: NFR-1 names the four read paths and the two-Organization test design, NFR-2 says exactly which Organization field may leak (name only), and NFR-8 says content is never logged. There is no innovation section to pad. NFR-9 restates project rules, but it is short and costs little.

### Findings
- **[low] NFR-9 restates project rules** (§5 NFR-9) — It repeats CLAUDE.md conventions, so it is harmless but adds nothing to this PRD. *Fix:* keep it as a single pointer line, or drop it.

## Strategic coherence — adequate
The thesis is clear: one versioned, tenant-scoped, machine-readable source of brand truth, so that "every generator [stays] on the same rules". The features follow from it, and the MVP is coherently a platform-kind scope (storage, then the single builder, then three consumer surfaces). Counter-metrics are present and well chosen (SM-C1, SM-C2).

Two problems weaken it. First, the size limits contradict the thesis. Second, the Success Metrics measure activity, not the thesis's actual claim, which is consistent on-brand output.

### Findings
- **[high] The PRD's own limits allow an export far too large to "drop into a system prompt as is"** (§1 Vision; FR-5; FR-13; FR-25; NFR-3; SM-C1) — The FR-5 rationale is "keeps the full export inside a reasonable system prompt budget". But FR-13 allows 50 Products, each with a 20,000-character Value Proposition, plus 2 × 20,000 for the Brand DNA. That totals about 1,040,000 characters, roughly 250k tokens, before descriptions and asset lists. FR-25 deals with this only for the Agent (truncation, with the budget left open in Q5). Every external consumer gets the full file. *Fix:* set a total export cap, or a per-Product cap much smaller than 20,000, and state what the Export Endpoint does above it. Fix the FR-5 rationale so it describes the whole export, not one document.
- **[medium] No Success Metric tests the thesis** (§9) — SM-1 and SM-2 measure adoption and calls. SM-3 measures whether the block is present. None checks that generated output actually follows the brand: for example, the edit distance or rejection rate of Agent drafts in Organizations with a brand block versus without. SM-3 and SM-4 also have no targets, and SM-2 ("at least weekly. Target 40%") has no time window. *Fix:* add one outcome metric tied to Agent draft acceptance, and give SM-2, SM-3 and SM-4 targets and windows.
- **[low] SM-4 rewards the wrong thing** (§9 SM-4) — "Share of Organizations… that have at least one inactive Product" goes up as Products go stale. It is a weak proxy for "the toggle is used instead of deletion". *Fix:* measure toggles versus deletes, or drop SM-4.

## Done-ness clarity — adequate
This is the PRD's strongest area, with a few soft spots that matter because they sit in the public contract. Most consequences are exact: error strings, 401/403/404/429 codes, "3 of 4 filled", "byte-identical", and the header names in FR-22. The gaps are in FR-21 (the contract), FR-8 (an ambiguous stance), FR-12 versus FR-7 (contradictory upload timing) and FR-25 (truncation with no budget).

### Findings
- **[high] FR-21 is called a public contract but leaves the format underspecified** (FR-21; §6; addendum example) — Missing pieces:
  - the exact key spelling for multi-word slots and roles (`logos.light background`? `logos.lightBackground`?);
  - the order of lines inside Visual Identity;
  - the format of the weight (`600` or `SemiBold`);
  - how many levels the Value Proposition is demoted ("demoted to fit under the `###` heading", while the example implies three);
  - whether a heading-only Value Proposition is valid in the export;
  - blank-line and newline rules, even though FR-23 promises "byte-identical";
  - how Graphic Element names that contain spaces, colons or dots render as `elements.{name}` keys.

  The addendum example covers only some of these and names neither the icon or monochrome logo slots nor the surface or text color roles. §6 makes any later change to these a breaking change, so a guess at build time becomes permanent. *Fix:* add a full example in the addendum where every key is filled, plus a short grammar (key names, order, separators, demotion depth, escaping of names).
- **[high] The guarantee about section boundaries has holes** (FR-21 consequence: "user headings can never be mistaken for section boundaries") — Three holes:
  - The Product description is "plain text" and is not demoted, so a description line `## Products` becomes a section boundary.
  - Setext headings (`Title` followed by `===`) are not covered by "`#` becomes `###`".
  - Demoting `#` lines inside fenced code blocks would change user code, which contradicts FR-6's raw-storage promise.

  Product names in `### {name}` also need a no-newline rule. *Fix:* state the escaping and demotion rules for every user-supplied field (name, description, element names, Organization name), and say that headings inside code fences are left alone.
- **[medium] FR-8 states both outcomes** (FR-8) — The description says "removed or the file is refused". The consequence says "refused, or stored with those parts stripped", and only then does the `[ASSUMPTION]` pick refuse. An engineer cannot write the test without guessing which line wins. *Fix:* make "refuse" the requirement and move "strip" to the rejected alternatives, then add the refusal message string the way FR-8 already does for bitmaps.
- **[medium] FR-7 and FR-12 contradict each other on upload timing** (FR-7; FR-12) — FR-7 says "Uploading a PNG to a Logo Slot fails", which implies validation at upload. FR-12's example counts "one PNG logo" among the "2 things need fixing" when Save is pressed, which implies uploads are staged and validated at save. These are different flows, with different server endpoints and different orphan-file handling. *Fix:* state whether files upload immediately (and stay pending until Save) or only on Save, and align both consequences.
- **[medium] FR-25 truncation cannot be tested** (FR-25; §10 Q5) — "If the export exceeds the Agent's context budget, it is truncated" has no budget, no order for what gets cut first, and no exact truncation marker. *Fix:* set a default budget as an `[ASSUMPTION]` (for example N tokens), the cut order (Products from the end first), and the marker text.
- **[low] FR-19 does not say who sees the editor list** (FR-19) — "The Brand Hub shows who is currently a Brand Editor": to every member, or only to those who can change the rule? *Fix:* state the audience.
- **[low] FR-3 does not cover departed Users** (FR-3) — After the saving User leaves the Organization, should "by {name}" still show them? Under "never shows a User from another Organization", a User who has left may now count as one. *Fix:* add a consequence, such as "former member" or the name kept.

## Scope honesty — adequate
The scope is honest. §7 and §8.2 are explicit, inline `[ASSUMPTION]` tags are applied carefully, and the deferred write tools are flagged as "a data-exposure decision to take separately", which matches the project rule.

Open-items density is high for launch stakes: 24 inline `[ASSUMPTION]` tags, 2 `[NOTE FOR PM]` and 6 Open Questions, 32 in total. Fast path makes most of them acceptable, since they are parameter defaults (character limits, counts, ordering). A small subset is security- or billing-relevant and blocks building:
- OQ1, the `x-postiz-org` override;
- OQ2, OAuth tokens;
- OQ3, tier gating;
- OQ4 together with the FR-22 assumption, public asset URLs;
- the FR-8 refuse-or-strip stance;
- the FR-18 question of who may change the rule.

### Findings
- **[high] Assets of deleted or inactive Products stay publicly reachable** (FR-14; FR-22; §10 Q4) — FR-14 promises that a deleted Product's assets "no longer appear in any screen, export, Agent prompt or MCP result". It also makes deletion a soft delete, and FR-22 makes asset URLs "public but unguessable". The delete confirmation says files "will be removed", yet the files stay fetchable by anyone holding an old export, including the local scripts and M-Core caches the PRD encourages. Nothing says this out loud. *Fix:* decide whether deletion removes the stored files (and state it), or say explicitly that URLs outlive deletion and change the confirmation wording to match.
- **[medium] The open items that block building are mixed in with parameter defaults** (§10; §11) — The Assumptions Index treats "at most 20 Graphic Elements" with the same weight as "asset URLs are public". *Fix:* split §11 into "confirm before build" (the six items above) and "safe defaults".
- **[low] Partial Product Asset uploads in the Add modal are unspecified** (FR-15) — "Each file succeeds or fails on its own" inside a modal that creates the Product: if the Product is never saved, what happens to the uploaded files? *Fix:* one consequence on orphan cleanup, or a `[NON-GOAL for MVP]`.

## Downstream usability — strong
The PRD sits at the top of the chain (UX, then architecture, then stories), and it extracts cleanly:
- the glossary is defined and used consistently (Brand Editor, Active Product, Context Export, Export Endpoint);
- FR-1 to FR-26 are contiguous and unique;
- each feature block lists the UJs it realizes;
- Doop frame ids give UX an exact visual contract;
- the addendum separates codebase facts and the proposed storage from the requirements.

Brownfield claims spot-checked against the code hold up. `PublicAuthMiddleware` does not strip `Bearer ` and honors `x-postiz-org`. The Mastra `instructions` is a function of `requestContext`, so per-run injection under FR-25 is feasible. The FR-O3 cross-reference resolves.

### Findings
- **[low] Some consumer names are not in the glossary** (§1, §2.1, §4.8) — "Postiz Agent" (the baseline defines "Agent"), "M-Core", "Context Export screen" and "Brand Hub permission setting" (UJ-5, where the glossary has "Brand Editor Rule") are used but not defined here. *Fix:* add glossary entries or aliases, and use "Brand Editor Rule" in UJ-5.

## Shape fit — strong
This is a brownfield, multi-tenant B2B feature with both human and machine consumers, and the PRD's shape fits that. The UJs mix named humans (Daniel, Rafa, Marta) with a machine protagonist (UJ-2, an M-Core job), which is the right call when the main consumer is a machine. Layout is delegated to Doop instead of being described in prose, and codebase facts sit in the addendum. It is neither over- nor under-formalized.

### Findings
- **[low] UJ-3 has no entry state** (UJ-3) — The other UJs state one. *Fix:* add "holds the API key and the export URL".

## Mechanical notes
- **IDs:** FR-1 to FR-26, UJ-1 to UJ-5, NFR-1 to NFR-9, SM-1 to SM-4 and SM-C1 to SM-C2 are all contiguous with no duplicates. The cross-references (FR-16, FR-21, FR-8, §6, Organizations FR-O3) resolve.
- **Assumptions Index roundtrip:** all 24 inline `[ASSUMPTION]` tags appear in §11 and every index entry appears inline. The FR-13 index line bundles five tags, which is acceptable.
- **Glossary drift:** "editors" (FR-18, "cannot be removed from the editors") versus "Brand Editors". The glossary says the rule "can name additional Roles" (plural), but USER is the only non-default Role, so it should read "the USER Role". "Brand Hub permission setting" (UJ-5) versus "Brand Editor Rule".
- **Template residue:** the title still says "*Working title — confirm.*"
- **Required sections:** all present for launch stakes: Vision, users, UJs, glossary, FRs, NFRs, API contract, non-goals, scope, metrics, open questions, assumptions.
