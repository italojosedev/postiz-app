# PRD Quality Review — Postiz (as-built baseline)

- **PRD reviewed:** `prd.md` as saved at 2026-11-30 08:48:50 (522 lines, FR-1 to FR-99, 15 open questions). The file changed once during this review (FR-99, section 9.1, the Deployment and Product limits bullets and open questions 14 and 15 were added); everything below refers to that later version.
- **Judged against:** its stated purpose, not the greenfield template. Audience is AI agents adding features to this fork; the question the PRD must answer is "does X already exist, where, and what do I extend instead of rebuilding". Stakes: internal reference.
- **Checks made:** about 95 code paths cited in the PRD were tested for existence (all exist); FR numbering, counts and cross-references were compared with the PRD itself, the five extract files and the repository.

## Overall verdict

The PRD does its main job: the shape is right for a brownfield reference, every code path checked exists, the counts agree with the extracts and the code, and the Reuse Map, the "designed, not built" list and the documentation-versus-code table are useful additions. Two things put an agent at risk of a wrong answer. Several FRs state access and limit enforcement as fact while the Open Questions say that enforcement is doubtful, with no mark on the FR. And the Glossary leaves out the words that collide most in this product ("app", "integration", "tool", "admin", "member"), so the first step of the PRD's own lookup procedure can lead to the wrong mechanism. Forty of the 99 FRs also give no code location.

## Decision-readiness — adequate

For a reference document, "decision" means: can an agent decide to reuse, extend or build. In most areas it can. Decisions are stated as decisions ("This is the only publishing path; there is no separate cron", "Delivery is best effort: no retry and no signature", "the code in this repository is the reference"). The Open Questions are open: none is answered in the next sentence, and most are real choices for the fork owner (4, 5, 8, 10, 14).

The weak point is that the open questions and the FRs they undermine are not connected. An agent following the "How to use it" steps reads section 4 and stops; nothing there tells it that a statement is in doubt.

### Findings

- **high** FRs state enforcement that the Open Questions doubt (§4.2 FR-11, §4.3 FR-18 and FR-19, §4.8 FR-57, §10 items 2, 4, 6, 9) — FR-11 says "Billing, API key rotation, OAuth app management, short-link preference and Agent settings require it" (the `admin` policy), while §10 item 4 says "Without Stripe the `admin` policy is granted to every member". FR-18 says "The number of active Channels is limited by the Tier", while item 2 says "The policy guard skips the connect routes". FR-57 says "Requires the `ai` policy", while item 6 says the Agent screen has no Tier check. FR-19 describes scheduled refresh, while item 9 asks whether the activity registers at all. An agent building a role-gated or plan-gated feature will copy the FR-11 pattern and ship something open to every member on a self-hosted instance. *Fix:* add the `[UNVERIFIED]` mark or a "see §10 item N" reference to each of these FRs, and state the self-hosted behaviour in FR-11 itself (it is already in §7 "Edition switches", but FR-11 does not point there).
- **medium** Open questions have no owner and no statement of what an agent does meanwhile (§10) — for example item 4 does not say which check a new admin-only feature should use until it is answered, although it names the alternative ("as `/settings/agent` already does"). *Fix:* add one line per question that affects new code (2, 3, 4, 5, 6): the rule to follow until it is resolved.
- **low** Open question 1 mixes a fact and a question (§10 item 1) — that the code is Next.js 16 and the file is `tailwind.config.cjs` is settled; only the correction of `CLAUDE.md` is open. Because `CLAUDE.md` is loaded as an overriding instruction and says "Vite ReactJS" and `tailwind.config.js`, the fact deserves a line in §6 next to R26 and R33, not only a question.

## Substance over theater — adequate

Little furniture. The Vision is specific to this product (two editions, publishing pipeline, platform surface) and could not be swapped into another PRD. The plan table, the Provider table and the Reuse Map carry real information. Non-Goals name the actual near-misses (social inbox, ads).

### Findings

- **low** Seven user types that drive nothing (§2.1) — the Jobs To Be Done list seven roles; no FR, rule or reuse entry refers to them, and §11 admits they are "inferred from the README and from the features". For an agent audience they cost reading time. *Fix:* cut to a three-line list or move below the Features section; keep "Platform operator" only if it is tied to the Platform super admin term.
- **low** Journeys are half linked (§2.3) — only UJ-2 and UJ-3 are referenced from FRs ("realizes UJ-2", "realizes UJ-3"); UJ-1, UJ-4, UJ-5 and UJ-6 have no link in either direction. *Fix:* give each journey its FR numbers in one parenthesis (UJ-1: FR-25, FR-29, FR-33, FR-42, FR-71; UJ-4: FR-13, FR-82, FR-86; and so on), or drop the two existing links.
- **low** FR-23 is a pointer, not a capability (§4.3) — "35 Providers are registered. See section 4.17." *Fix:* fold it into the §4.3 description or into FR-14.
- **low** §2.2 and §8.1 say the same thing twice (social inbox, ads). *Fix:* keep §8.1 and point to it from §2.2.

## Strategic coherence — adequate

The thesis is the document purpose, and it is stated: "Its job is to stop duplication". The structure follows from it: glossary, then what exists, then where to extend, then rules, then what not to trust. Dropping MVP Scope and Success Metrics was right: nothing is planned, so both would have been invented content. Keeping a short Vision and Non-Goals was also right, because "what Postiz is not" stops an agent from assuming a social inbox or ads module exists.

One thing the template would have supplied and the adaptation lost: there is no statement of how this baseline is kept true. It is dated to one commit (`545bcb60`), and the first feature built by an agent makes it stale.

### Findings

- **medium** No maintenance rule for the baseline (§0, §8.2) — §8.2 says a built feature "gets its own PRD that references this baseline", but nothing says whether a new capability also gets an FR, a glossary term or a Reuse Map row here. After a few features, "not in this PRD" stops meaning "does not exist", which is the one inference the document exists to support. *Fix:* add a line to §0: what an agent must add to this file when it ships a capability, and that absence from this PRD is evidence, not proof, until checked in code.

## Done-ness clarity — thin

The template's test ("would an engineer know what done looks like") does not apply; every FR is done. The equivalent test for this PRD is: can an agent locate the capability and tell how sure the statement is. On that test the PRD is uneven.

### Findings

- **medium** 40 of 99 FRs give no code location (§4) — FR-3, 4, 7, 10, 11, 13, 17, 18, 21, 22, 23, 26, 27, 28, 30, 31, 32, 33, 34, 40, 43, 44, 45, 47, 48, 59, 64, 66, 68, 73, 75, 76, 78, 80, 81, 84, 92, 93, 98 have no "Where", and FR-99 has a source but no location by design. §0 promises "Each FR says what exists and where the code lives". Several are the ones most likely to be duplicated: FR-34 Tags, FR-78 Credits, FR-66 Review comments, FR-44 Failure handling (`handleErrors`), FR-13 API key, FR-73 Announcements. Some are covered by a neighbour's path (FR-30 to FR-33 by FR-29), but the reader cannot know that. *Fix:* add a location to each, or put one "Where" line under each subsection heading and state in §4 that an FR without its own location uses the subsection's.
- **medium** Verified and inferred statements look the same (§4, §11) — §11 says "Descriptions marked '(inferred)' in the extracts are carried here without the mark when they describe the obvious purpose of a named endpoint". The reader of §4 therefore cannot tell a read-and-confirmed behaviour from a guess from a name. Examples that reach the PRD as plain fact: FR-41 (the extract says the purpose of `/modal/[style]/[platform]` was "inferred from naming and texts"), FR-75 Trial (the extract marks `is-trial-finished` as inferred and says the "7-day free trial" was not traced to code). *Fix:* keep a short mark on the FRs that rest on inference, or list their numbers in §11.
- **low** FR-56 may overstate (§4.7) — "A member can connect HeyGen, Reel.Farm or HubSpot"; `LIB/3rdparties/` has all three, but `extract-frontend.md` section 2.9 reports "currently one provider screen in code, HeyGen", and the repository has only `third-parties/providers/heygen.provider.tsx`. *Fix:* check and say which have a screen.
- **low** FR-69 and the extract differ on state (§4.11) — FR-69 says Autopost "creates a Post"; `extract-frontend.md` calls it "RSS-driven draft creation". *Fix:* say whether the created Post is `DRAFT` or `QUEUE`.

## Scope honesty — adequate

This is the PRD's best side in substance. §8.2 lists designed-but-unbuilt features and forbids reusing their names. §9 lists code that exists but should not be built on. §9.1 puts documentation claims next to code facts and tells the agent which wins. §11 defines "no evidence of use" as a static-search result, not a production check. The limits of the method are stated once and plainly: "Nothing was run."

The marking conventions promised in §0 are not carried through.

### Findings

- **medium** Unverified points in the extracts that did not reach §10 (§10) — `extract-data-rules.md` section 7: `volta` pins Node 20.17.0 while `engines` says 22.23.4 (§7 states "Node 22" flat); locales `bn` and `ka_ge` exist on disk but are not in the runtime list (FR-97 says 14); `Integration.customInstanceDetails` encryption is inferred. `extract-integrations-workflows.md` section 7: webhook service limits were not read; the model identifiers were recorded as written. `extract-frontend.md` section 5: the profile form finding is "not confirmed at runtime" (it is in §9 without that caveat). *Fix:* add the ones that affect new work (Node version, locale folders, `customInstanceDetails`) to §10 or mark them inline.
- **medium** Documentation-only limits sit among code-derived constraints (§7 "Product limits stated in the documentation") — the bullet is labelled honestly, but §9.1 and §10 item 14 say the documentation describes v2.x and may not match this code. An agent will read "images 10 MB, video 1 GB", "20 a day per Organization" as constraints of this repository. *Fix:* move the bullet to §9.1 or add "not checked against code; see §10 item 14".
- **low** `[ASSUMPTION]` and `[UNVERIFIED]` conventions do not round-trip (§0, §11) — §0 says "`[ASSUMPTION]` marks an inference made while writing. Each one is indexed in section 11", but there is no inline `[ASSUMPTION]` tag anywhere; §11 has six entries keyed only by section. `[UNVERIFIED]` appears twice inline (§9 Gitroom, §9.1 post analytics); both resolve to §10 (items 10 and 15), but 13 of the 15 open questions have no inline mark. *Fix:* either tag inline or reword §0 to say the index is by section.
- **low** "the design canvas" is unexplained (§8.2) — an agent cannot find the designs or confirm the names. *Fix:* name the tool and the canvas, or say the designs are not in the repository.
- **low** "Not in this document" is not accurate (§0) — the unbuilt features are in the document, in §8.2. *Fix:* "Not built:".

## Downstream usability — thin

The consumer is an agent that searches the text. IDs are unique and the cross-references that exist resolve (R-numbers match `extract-data-rules.md` section 5; extract section numbers cited in §4.17, §5.3, §6, §7 and FR-99 exist). The Glossary gives code names, which is what agents search by. The problem is what the Glossary does not cover.

### Findings

- **high** The Glossary omits the terms that collide (§3, §4.16 FR-96, §5.1) — each of these has two or more meanings in the PRD and none is defined:
  - **"app"**: "Third-party app" (HeyGen), "OAuth app", "approved apps", "platform apps" / "developer apps" (the operator's apps on each social network, §1 and UJ-6), and the Settings tab "Apps". FR-96 lists the tabs "Integrations, Plugs, Apps" without saying that the **Integrations** tab holds Third-party apps (`components/third-parties/`) and the **Apps** tab holds OAuth apps and approved apps. The Glossary says "integration" means Channel, so an agent asked to "add something to Integrations settings" is sent to the wrong code.
  - **"tool"**: §5.1 has "`@Tool` on a Provider method" (a helper on a Channel) and "A tool in the tool list" (an Agent or MCP capability); FR-58 says "26 tools", FR-82 says "call a Provider helper". Two mechanisms, one word, no glossary entry.
  - **"admin"**: Role `ADMIN`, the `admin` Policy section (which also admits `SUPERADMIN`), "An admin can…" in 13 FRs, and "Platform super admin". "An admin" is never defined.
  - **"member"**: used 43 times as the actor of FRs ("A member can…"); the Glossary defines "Membership" but not which Roles "member" covers.
  - **"platform"**: a social network (§7 "Platform compliance", §9.1 "Number of platforms"), Postiz itself ("a platform for other software"), and Postiz staff ("Platform super admin"); "network" and "Provider" are also used for the first meaning.
  - Also undefined though used as actors or places: "operator", "visitor", "dashboard", "editor", "instance", "Draft".
  *Fix:* add entries for app (four kinds, with the Settings tab each lives in), Provider tool versus Agent tool, admin, member, operator, and one sentence fixing "platform". Map the ten Settings tab labels to Glossary terms in FR-96.
- **medium** No way in from a code name (§3) — the Glossary goes term to code name only, and the folder vocabulary an agent meets first is not explained: `launches` (calendar and Channel list), `new-launch` (Post editor), `polonto` (design editor), `copilot.controller.ts` (hosts the Agent, FR-57), `3rdparties`, the `@gitroom/` import alias, and "libs/server" in `CLAUDE.md` meaning `libraries/nestjs-libraries`. *Fix:* add a short "code name to term" table after the Glossary.
- **medium** Data models are promised but not indexed (§0, §3) — §0 says an agent checks here "whether the capability, the data model, the extension point or the UI building block already exists". The PRD names about 30 of the 89 models, only through Glossary entries and §9, and the "How to use it" steps never send the reader to `extract-data-rules.md` section 3. *Fix:* add a step to §0 ("before adding a model or column, read `extract-data-rules.md` section 3") or a one-line-per-domain model index.
- **medium** Reuse Map lacks rows for common additions (§5.1) — missing: an admin-only or role-gated endpoint (which decorator and section; made urgent by §10 item 4); a Public API endpoint and, with it, the MCP and Agent exposure (R16 applies); a schema change (R9: `prisma db push`, no migrations folder); a Webhook event (only "post published" exists); a new page or route; a notification. The "background job" row does not mention registering the workflow in `ORCH/workflows/index.ts`. *Fix:* add those rows.
- **low** FR-99 breaks the numbering order and the section's own claim (§4.14) — it sits between FR-89 and FR-90, and it describes something "not in this repository" under a heading that says "All FRs below are implemented" and a §0 that says "Every functional requirement (FR) here is already implemented". The content is valuable. *Fix:* move it after FR-98 or turn it into a note under §4.14 and a line in §8.
- **low** R3 is cited but not listed (§6, §10 item 12) — item 12 says "The rule says lint from the root"; §6 lists R1, R2, R4, R5 and skips R3. §6 also does not say it is a selection (R6 to R8, R40 to R44, R46, R48 to R50 are omitted). *Fix:* add R3 and one sentence saying which rules were left out and why.

## Shape fit — strong

The adaptation fits the product and the audience. One-line capability statements with locations are the right unit for "does X exist"; consequence blocks would have tripled the length for no gain. The two invented sections earn their place: the Reuse Map answers "where do I add X" directly, and Legacy and Unverified Code stops an agent from building on dead models. Section 9.1 is a good third addition. The brownfield requirement that code references be accurate is met: all paths checked exist, `[DEV-ONLY]` separates fork additions from upstream, and the baseline commit is recorded.

### Findings

- **medium** R14 and R9 pull against each other and the PRD does not say how (§6) — R14: "when stored data is affected, provide a migration path"; R9: "The schema is applied with `prisma db push`. There is no migrations folder." An agent told to provide a migration has no mechanism to follow. *Fix:* say what a migration is in this repository (for example a one-off workflow such as the token-encryption one listed in the extracts, or a backfill in a service), or raise it in §10.
- **low** Two status fields (frontmatter) — `status: draft` next to `implementation_status: complete`. *Fix:* one line in §0 saying the document is a draft and the product is complete.
- **low** R34 differs from its source (§6, §5.3) — the PRD says strings "go through translation with an English default"; `extract-data-rules.md` R34 says strings are added to `locales/en/translation.json` and translated per locale, and marks that as inferred. *Fix:* state both steps or mark the rule as inferred.

## Mechanical notes

- **ID continuity.** FR-1 to FR-99, unique, no gaps; FR-99 is out of order (between FR-89 and FR-90). UJ-1 to UJ-6 contiguous. R-numbers are a deliberate subset of R1 to R52 and match the extract.
- **Counts checked.** 35 Providers (table rows sum to 35; `integration.manager.ts` has 35 registered plus the commented-out `mastodon-custom`); 89 models and 11 enums in `schema.prisma`; 26 tool files in `LIB/chat/tools/`; 18 soft-delete models; ten Settings tabs; 14 runtime languages; 32 controllers and 253 endpoints as in the backend extract. All agree.
- **Cross-references.** §0 says "nothing in sections 1 to 7 is a plan"; true, and also true of 9 to 11, so the range reads oddly. §5 intro cites "section 6, R20 and R22": resolves. `extract-data-rules.md` section 2.2, `extract-frontend.md` section 3, `extract-integrations-workflows.md` section 1.3, `extract-docs.md` sections 5, 7.4 and 8.3: all exist.
- **Extract table in §0.** The `extract-docs.md` row gives no counts while the other four do; its description omits the limits and known-issues sections that §7 cites.
- **Glossary drift.** "Channel" is held well; "social account" appears twice and "social accounts" once in the Vision, before the term is defined. "Time slot" (Glossary) against "slot", "empty slot", "next free slot" (FR-25, FR-26, FR-82), where "slot" sometimes means a calendar cell and sometimes a Channel's posting time. "Preview" against "preview link" and "public preview". "Agent" against the Settings tab "Agents / Dev" and the left-menu entry "Agent". "Tier" against "plan" (used throughout §4.13 and §10). "Policy section" against "policy" and "plan flags" (§10 item 3 names `public_api`, `autoPost`, `image_generator`, which are in neither the Glossary list nor the plan table).
- **Assumptions Index roundtrip.** Fails as defined in §0: no inline `[ASSUMPTION]` tags exist; the six index entries are keyed by section only.
- **`[UNVERIFIED]` roundtrip.** Two inline marks, both resolve to §10 (items 10 and 15).
- **Journey protagonists.** UJ-1 has a named protagonist (Lena); UJ-2 to UJ-6 use roles. Acceptable given §2.3 says the journeys are for orientation.
- **Required sections for the agreed shape.** Present. MVP Scope and Success Metrics are absent by decision, and correctly so.
