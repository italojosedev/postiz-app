# Editorial review: prd.md

Skill: `bmad-review`, lenses `structure` then `prose` (prose ran on top of the structure findings). Content class: docs. Reader type: llm (stated in the request). Style guide: Microsoft Writing Style Guide (configured default; no project override). Word counts come from `scripts/word_metrics.py` run before the edits: 9,811 words in total.

**Purpose read.** This document exists to help AI agents working in this repository find what Postiz already has (capabilities, data models, extension points, UI building blocks) so that they extend it and do not duplicate it.

**Structure model.** Reference/Database inside a Strategic/Context (pyramid) frame. Sections 0 to 2 orient; sections 3 to 9 are random-access lookup. The shape fits the purpose: status first, a "how to use it" recipe, the Glossary before first use of the terms, stable FR numbers, tables for lookup. No section fails to justify itself and nothing describes planned work.

Content was treated as fixed. No fact, number, path or FR number was checked against the code or changed. A severity column was added because the request asked for one; the skill itself does not rank.

## Edits applied to prd.md

All are term, spelling or grammar fixes. The YAML frontmatter is untouched.

| # | Location | Before | After | Reason |
|---|---|---|---|---|
| 1 | FR-16, FR-65 | realizes UJ-2 / realizes UJ-3 | realises | The document is in British spelling everywhere else |
| 2 | FR-11 | `admin` policy section | `admin` Policy section | Glossary term is "Policy section" |
| 3 | FR-9 | the `team_members` policy | the `team_members` Policy section | Glossary term |
| 4 | FR-57 | the `ai` policy | the `ai` Policy section | Glossary term |
| 5 | Section 10, item 4 | the `admin` policy is granted | the `admin` Policy section is granted | Glossary term |
| 6 | Section 10, item 6 | the `ai` policy | the `ai` Policy section | Glossary term |
| 7 | Glossary, Set | (channels and content) | (Channels and content) | Glossary term "Channel" |
| 8 | FR-35 | the current channels and content | the current Channels and content | Glossary term "Channel" |
| 9 | FR-33 | every 1 to 6 days, week, two weeks or month | every 1 to 6 days, every week, every two weeks or every month | "every 1 to 6" read as governing all four units |
| 10 | UJ-3 | selects a sentence, leaves a comment and the team resolves it | selects a sentence and leaves a comment, and the team resolves it | Faulty parallel list (subject changes in the third item) |

## Checks that passed (no change needed)

- Every internal cross-reference resolves: section numbers, all "section 10, item N" pointers (items 2, 4, 6, 9, 14, 16), FR-62, FR-89, FR-96, R6, R9, R14 to R17, R20, R22, R23.
- Every pointer into an extract resolves to an existing heading (`extract-data-rules.md` 2.2, 3, 5; `extract-integrations-workflows.md` 1.2, 1.3; `extract-frontend.md` 3; `extract-docs.md` 5, 7.4, 8.3).
- FR numbering is continuous from 1 to 99 with FR-99 placed in 4.14 as the text says; the count "99" is right.
- Internal counts agree: 44 + 45 = 89 models, the 44 application models listed in 5.4, 35 Providers in 4.17, ten Settings tabs in FR-96, 26 Agent tools in three places.
- All tables are well formed (constant column count per table). Heading levels are consistent.

## Findings not applied

| Pass | Severity | Original Text | Revised Text | Changes |
|---|---|---|---|---|
| structure | High | 5.1, rows "An Agent or MCP capability" and "A route with plan or Role checks": two guard-bypass facts (MCP routes run outside the policy guard and the throttler; the policy guard skips any path containing `/auth`, `/integrations/social-connect` or `/integrations/provider`) live only inside table cells | MOVE (or repeat once) into section 7 as its own bullet, for example "Guards that do not run", and point the two 5.1 rows at it | Buried critical information. An agent that reads sections 6 and 7 as "the constraints" never meets these two. About +60 words in section 7 if repeated, 0 if moved |
| structure | Medium | Section 0 convention: "`[UNVERIFIED]` ... Each one is listed in section 10" | QUESTION: either add the missing items to section 10 or weaken the sentence to "the open ones are listed in section 10" | The promise does not hold. The reCAPTCHA statement in FR-66 has no item in section 10, and the Gitroom-mode marker in section 9 is covered only loosely by item 10. Adding an item is a content decision, so not edited |
| structure | Medium | Glossary, "Platform": "'The Postiz platform' is never meant by this word here" against section 1 ("a social media management platform", "a platform for other software"), 2.1 "Platform operator", headings 4.14 "Developer platform" and 4.15 "Platform administration", and the term "Platform super admin" | QUESTION: narrow the Glossary sentence to exempt the fixed compounds, or rename the headings to use "instance" | The Glossary rule is broken by the document's own headings and by another Glossary term. For an LLM reader, one word with two meanings is the costliest kind of inconsistency. Renaming headings or a defined term is beyond a low-risk edit |
| structure | Medium | 5.1 "Server extension points" (810 words): the table holds two frontend rows ("A public page or a new access rule in the dashboard", "A settings section") and several rows that are prohibitions, not extension points ("A route with plan or Role checks", "Work on a Provider's queue", "A Webhook event") | MOVE the two frontend rows to 5.3 (the "settings section" row merges with 5.3 "A settings tab"); MERGE "The same capability for AI assistants" into "An Agent or MCP capability" | Table is not mutually exclusive and its heading does not match its content, so a lookup by heading can miss a row. Saves about 40 words |
| structure | Low | The "admin check is open when billing is off" fact appears four times: FR-11 caveat, 5.1 "An admin-only endpoint", section 7 "Edition switches", section 10 item 4. Likewise "`prisma db push`, no migrations" appears in R9, R14, 5.1 "A table or column", section 10 item 16 and section 11; the 45 `mastra_*` tables in 5.2, 5.4 and section 7 | CONDENSE: keep one full statement (5.1 for the admin pattern, R9/R14 for the schema, section 7 for the Mastra tables) and reduce the others to a pointer. PRESERVE the FR-11 caveat in short form | Repetition here has some reinforcement value for a random-access reader, so this is optional. Saves about 80 to 100 words |
| structure | Low | Section 9 "Legacy and Unverified Code" contains 9.1 "Where the documentation and the code disagree", and step 6 of "How to use it" describes section 9 only as legacy code | QUESTION: retitle section 9 (for example "Legacy code and documentation conflicts") or mention 9.1 in step 6 | 9.1 is not about legacy code; an agent holding a documentation claim has no step that sends it there. 0 words |
| structure | Low | Section 6 groups rules under bold run-in labels ("**Tooling and structure**", "**Backend**", ...) while every other section uses numbered `###` headings; section 4 subsections have a "**Description.**" lead in 4.1, 4.3, 4.5, 4.6, 4.13 only | QUESTION: promote the section 6 labels to 6.1 to 6.7 so they can be cited and jumped to; accept the uneven "Description" lead as is | Inconsistent item schema for a reference document. Also "Code conventions observed (not written as rules ...)" cites R6 in its last bullet, which reads as a contradiction. 0 words |
| prose | Low | Glossary headwords **Member**, **Admin**, **Operator** are capitalised, the body writes "member", "admin", "the operator" (about 70 places), and the Glossary itself mixes them ("Admin. A member whose Role ...", "an Operator registers" against "the operator is Postiz itself") | Consider: state once in the Glossary that role words are written lowercase in running text, or capitalise them throughout? | The Glossary says "Use these terms exactly". The body is consistent with itself, so this was left for the author to choose a direction. Same pattern, smaller: "Tier" against "plan", and "Draft" against "draft" Posts (FR-33, FR-42, FR-55, FR-61, FR-69) |

6 further minor points, none blocking; ask to expand: only FR-16 and FR-65 carry a "realises UJ-n" trace while UJ-1, 4, 5 and 6 have none; FR-8 gives a bare file name (`users.controller.ts`) with no directory established earlier in that line; section 7 says "Three variables" and then lists a fourth bullet with six more; section 11 uses "§" where the body writes "section"; only one of the seven assumptions in section 11 has an inline `[ASSUMPTION]` marker although section 0 implies all do; section 5.4 lists `SocialMediaAgencyNiche` as legacy "see section 9" and section 9 does not name it.

## Summary

- Structure: 7 recommendations (1 high, 3 medium, 3 low). Prose: 10 fixes applied, 1 finding left open, 6 minor points rolled up.
- Estimated reduction if every structure recommendation is accepted: about 120 to 140 words (about 1.3% of 9,811), partly offset by about 60 words if the guard-bypass facts are repeated in section 7. No length target was given; the document does not need to shrink.
- Trade-offs: none of the recommendations removes a table or reference content. The condensing of repeated caveats trades a little reinforcement for a single source of truth; it is the only one with a comprehension cost and is marked optional.

```json
[
  {"lens": "structure", "location": "5.1 rows 'An Agent or MCP capability', 'A route with plan or Role checks'", "disposition": "MOVE", "issue": "Two guard-bypass constraints exist only inside table cells", "fix": "State them as a bullet in section 7 and point the rows at it"},
  {"lens": "structure", "location": "0 Conventions; FR-66; 9; 10", "disposition": "QUESTION", "issue": "'Each [UNVERIFIED] is listed in section 10' is not true for FR-66 reCAPTCHA", "fix": "Add the item or weaken the sentence"},
  {"lens": "structure", "location": "3 Glossary 'Platform'; 1; 2.1; 4.14; 4.15", "disposition": "QUESTION", "issue": "Glossary rule on 'platform' is broken by headings and by 'Platform super admin'", "fix": "Exempt the fixed compounds in the Glossary or rename the headings"},
  {"lens": "structure", "location": "5.1; 5.3", "disposition": "MOVE/MERGE", "issue": "Frontend rows and prohibition rows in 'Server extension points'; two overlapping Agent rows", "fix": "Move frontend rows to 5.3, merge the Agent rows"},
  {"lens": "structure", "location": "FR-11; 5.1; 5.2; 5.4; 6 R9/R14; 7; 10; 11", "disposition": "CONDENSE", "issue": "Three facts restated three to five times each", "fix": "One full statement each, pointers elsewhere"},
  {"lens": "structure", "location": "9; 9.1; 0 step 6", "disposition": "QUESTION", "issue": "9.1 is not legacy code and no usage step points to it", "fix": "Retitle section 9 or extend step 6"},
  {"lens": "structure", "location": "6; 4.x", "disposition": "QUESTION", "issue": "Bold labels in section 6 where the rest uses numbered headings; uneven 'Description' lead", "fix": "Promote labels to 6.1-6.7"},
  {"lens": "prose", "location": "3 Glossary; body passim", "issue": "Member/Admin/Operator capitalised as headwords, lowercase in the body", "fix": "Consider: declare lowercase for role words, or capitalise throughout?"}
]
```
