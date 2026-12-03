# Review polish log — Brand Hub PRD (2026-12-01)

Lenses: `bmad-review` structure, then prose (prose ran on top of the structure findings). Model: Strategic/Context (Pyramid). Reader: humans.
Baseline: prd.md 7,140 words, addendum.md 976 words. Net word change: about +10. The documents were already dense, so no cuts were needed.

## prd.md (12 edits)

Structure
1. §5: moved NFR-10 from between NFR-6 and NFR-7 to after NFR-9, so the NFRs read in numeric order. The ID and the text are unchanged, apart from the prose fix in item 12.

Prose
2. §1 Vision: "value proposition and media" became "Value Proposition and Product Assets", to use the Glossary terms.
3. §1 Vision: "It must be strictly scoped" became "That source must be strictly scoped". The old "It" did not clearly point back to the source.
4. UJ-3: "Product section" became "Products section", to match the `## Products` heading.
5. FR-2: the list of surfaces now sits in parentheses. The run of commas had made the subject hard to follow.
6. FR-11: "cannot share a name once converted to their export key" became "cannot have names that convert to the same export key".
7. FR-13: the Value Proposition rule now reads "holds only headings, with no list item or other text". The old "no list item or text beyond headings" was ambiguous.
8. FR-13: "plain text on one paragraph" became "in one paragraph".
9. §4.5: "Whoever holds the power to change the rule" became "Members who may change the rule (FR-18)".
10. FR-19: moved the `[ASSUMPTION]` tag to the end of the claim it qualifies, and replaced the ambiguous "it" with "the rule".
11. §4.6: split an overlong auth sentence in two: the credential types, then where the credential goes.
12. NFR-10: "will be able to read" became "can read", and "before launch" moved to the front of the sentence so it qualifies "must list". In the old wording it seemed to qualify "can read".

## addendum.md (5 edits)

1. Media fact: "graphic elements" became "Graphic Elements", to use the Glossary term.
2. AI context fact: split the colon sentence and added the missing verb ("OpenAI calls are made in").
3. Storage shape: noted that `media_assets` holds the Product Assets, to tie the brief's field name to the Glossary term.
4. `BrandEditorGrant`: "It is used by FR-18" became "FR-18 uses it".
5. Example intro: "Empty values would simply be absent" became "Empty values are left out (FR-21)".

## Deliberately left alone

- FR order inside sections (FR-27 after FR-2, FR-28 before FR-22). The order follows the topic, and changing it would only reshuffle IDs.
- UJ-3, UJ-4 and UJ-5 have no Entry state or Resolution lines. Adding them would add content.
- §8.1 In Scope partly repeats §4. Kept as a scope summary that helps readers.
- Addendum: the SVG note in "Storage shape" partly repeats the Media fact. Kept, because one states a fact and the other a proposal.
- Existing uses of "workspace" (Glossary note, FR-2, FR-20, addendum rejected alternative and Organization identity). Each one explains that the word is not used or refers to a rejected parameter.
- YAML frontmatter, the "Working title — confirm." line, all quoted UI messages, endpoints, headers, the FR-21 rules and the Markdown example block.
