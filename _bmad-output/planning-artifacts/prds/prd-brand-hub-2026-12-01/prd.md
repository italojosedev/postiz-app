---
title: "PRD — Brand Hub (Brand DNA & Products)"
status: final
created: 2026-12-01
updated: 2026-12-01
baseline: ../prd-organizations-2026-11-30/prd.md
glossary_baseline: ../prd-postiz-app-2026-11-30/prd.md#3-glossary
design_source: "Doop canvas https://doop.design/c/qgnn0tOIMN, page 'New features' (Brand Hub frames)"
---

# PRD: Brand Hub (Brand DNA & Products)
*Working title — confirm.*

## 0. Document Purpose

This PRD is for the product owner, the architect, and whoever writes the epics and stories for the Brand Hub. It defines what the Brand Hub stores for each Organization, who may change it, and how machines read it back: the Context Export endpoint, the Postiz Agent, and the MCP server.

It builds on two documents and does not repeat them:
- **The Organizations PRD** (`../prd-organizations-2026-11-30/prd.md`): the tenant model, Memberships, Roles and the API key.
- **The baseline PRD glossary** (`../prd-postiz-app-2026-11-30/prd.md` §3): terms such as Organization, Role, Media and Agent keep their meaning here.

The screens are designed in Doop (canvas `qgnn0tOIMN`, page "New features"):

| Screen | Frame |
|---|---|
| Visual Identity | `NSgPGVWrQ8`; empty `j8-EAhPqXX`; errors `YYFc5SVAeR` |
| Brand Voice | `BK8gBWRVWi`; empty `aVMRqSJKPi` |
| Positioning | `v6gXh7tMOh`; empty `E4d4VEzm7n` |
| Products | `05ySgOOEVQ`; empty `7FrokiAU-K`; add `8RkRgsHm0L`; add errors `Rc8m74ygw5`; delete `3tJqHaT46V` |
| Context Export | `dBEV16TqSJ`; empty `lWVZiPcmJi` |

These frames are the visual contract, and this PRD does not describe layout.

How the document is organized:
- Every domain noun is defined in §3, and the rest of the document uses those words only.
- Features are grouped in §4, with globally numbered FRs nested under them.
- Anything inferred without confirmation carries an inline `[ASSUMPTION]` tag and is indexed in §11.
- Technical facts from the codebase, and choices that belong to architecture, are in `addendum.md`.

## 1. Vision

The Brand Hub is where an Organization writes down who it is once, in a form a language model reads well. It holds:
- a Brand Voice and a Positioning, each a Markdown document;
- a Visual Identity: fixed slots for logos, fonts, colors and graphic elements;
- a catalog of Products, each with its own Value Proposition and Product Assets.

The Brand Hub is not a design tool. Its screens exist only so a person can write and check this data. The data itself is meant to be read by machines.

That reading happens through one call. The **Context Export** joins the Brand DNA with the active Products and returns a single Markdown file. A caller drops the file into a system prompt as is:
- Claude, through the API or MCP;
- the Postiz Agent;
- M-Core, the headless marketing-decision layer that runs on top of Postiz;
- a Python or Spine 2D script on a local GPU machine.

Each consumer then writes, designs and decides in the Organization's voice without being told again.

This matters because every AI surface in Postiz today starts from zero. No system prompt carries anything about the Organization (see `addendum.md`). Each person who drafts with an AI pastes their own notes, and the notes drift. A single, versioned source keeps every generator on the same rules. That source must be strictly scoped to one Organization, because the same instance serves many paying tenants, and one tenant's voice or product data reaching another tenant's model would be a breach.

## 2. Target User

### 2.1 Jobs To Be Done

- **Machine consumer (Claude, the Postiz Agent, M-Core, local scripts):**
  - Get everything known about this Organization's brand in one request, in a format I can inject without parsing.
  - Get only this Organization's data, and only the Products that are on sale.
- **Brand owner (Organization ADMIN or SUPERADMIN):**
  - Write the voice, positioning and product pains once, in plain Markdown.
  - Know that every post, image or script generated afterwards follows them.
  - Switch a Product off without deleting it, so the AI stops pitching it.
- **Delegated editor (a member granted edit rights):**
  - Keep the Products and copy rules current without holding admin rights over billing or the team.
- **Developer wiring M-Core or a local pipeline:**
  - Copy a URL or a curl command, add the API key, and get a stable, predictable Markdown file.

### 2.2 Non-Users (v1)

- Designers who need a visual brand editor (color pickers, layout canvases, template builders). The Brand Hub stores values and does not compose with them.
- Anyone outside the Organization. There is no public or shared brand page.
- Agencies that want one brand shared across several Organizations. Each Organization owns its own Brand DNA, and nothing is shared or copied (same rule as Organizations FR-O3).

### 2.3 Key User Journeys

- **UJ-1. Daniel writes the voice once.**
  - **Persona and context:** Daniel is the SUPERADMIN of a small agency's Organization. He is tired of re-explaining tone to every AI chat.
  - **Entry state:** logged in, active Organization selected.
  - **Path:**
    1. He opens Brand in the left nav, then Brand Voice.
    2. He pastes his notes as Markdown (Persona, Tone, Always, Never, Limits) and checks the preview beside the editor.
    3. He saves.
  - **Climax:** he opens Context Export and sees his rules at the top of the preview, under "Brand Voice".
  - **Resolution:** "Last saved … by Daniel" shows under the editor. Every consumer that reads the export from now on gets his rules.
  - **Edge case:** he navigates away with unsaved changes. The page warns him, and Discard restores the last saved text.

- **UJ-2. An M-Core job fetches the context before generating.**
  - **Persona and context:** a scheduled M-Core job is about to draft next week's posts for the Organization.
  - **Entry state:** it holds the Organization's API key.
  - **Path:** `GET /public/v1/context/export` with the key in the `Authorization` header.
  - **Climax:** it receives `text/markdown` containing the Brand Voice, the Positioning, the Visual Identity values and the two active Products. The inactive "Self-hosted" Product is absent.
  - **Resolution:** the job prepends the file to its system prompt and drafts.
  - **Edge case:** the key was rotated. The job receives 401 and no partial content.

- **UJ-3. A local GPU script renders a product shot with the brand kit.**
  - **Persona and context:** Rafa runs a Python and Spine 2D pipeline on a workstation.
  - **Path:**
    1. The script fetches the export.
    2. It reads the color hexes, font families and logo URLs from the Visual Identity section.
    3. It reads the Cutout asset URLs from the Products section, downloads them, and composes the image.
  - **Climax:** the output uses the exact primary color and the monochrome logo, with no manual copying.
  - **Edge case:** the Monochrome slot is empty. The section omits that line instead of printing an empty value, and the script falls back to the Primary logo.

- **UJ-4. The Postiz Agent answers in the brand's voice.**
  - **Persona and context:** Marta, an ADMIN, asks the in-app Agent to "draft three LinkedIn posts about Postiz Cloud".
  - **Path:** the Agent's system prompt already contains her Organization's Context Export.
  - **Climax:** the drafts lead with the outcome, avoid "revolutionary", and cite the pains listed for Postiz Cloud.
  - **Resolution:** Marta schedules them as usual.
  - **Edge case:** Marta switches to another Organization in the top bar. The Agent's next reply uses that Organization's context and never the previous one's.

- **UJ-5. Marta delegates product upkeep.**
  - **Persona and context:** Marta wants Joana, a USER, to maintain Products.
  - **Path:** she opens the Brand Hub permission setting and grants edit rights to Joana.
  - **Resolution:** Joana can now edit the Brand Hub. She still cannot see billing or the team.

## 3. Glossary

Terms already defined in the baseline glossary keep their meaning: Organization, User, Membership, Role (SUPERADMIN, ADMIN, USER), Media, Agent, API key. "Workspace" is not used in this PRD. Where the brief said "workspace", this PRD means **Organization**.

- **Brand Hub** — The per-Organization module made of Brand DNA, Products and the Context Export. It is reached from the left nav item "Brand".
- **Brand DNA** — The Organization's brand record, exactly one per Organization (1:1). It holds three parts: Brand Voice, Positioning and Visual Identity. It is empty until someone first saves one of its parts.
- **Brand Voice** — One Markdown document with the persona, tone and writing rules (for example Always, Never, Limits). It is read by models exactly as written.
- **Positioning** — One Markdown document with the category, the audience, the direct competitors and the differentiators. Tables are allowed.
- **Visual Identity** — The fixed set of brand values: four Logo Slots, two Font Roles, six Color Roles, and a list of Graphic Elements. It is stored as structured data, not Markdown.
- **Logo Slot** — One of four fixed, named places for a logo: Primary, Icon, Light background, Monochrome. Each holds at most one SVG file. Slots cannot be added, removed or renamed.
- **Font Role** — One of two fixed type roles, Headings and Body. Each holds a font family and a weight.
- **Color Role** — One of six fixed color roles: Primary, Secondary, Accent, Background, Surface, Text. Each holds one 6-digit HEX value.
- **Graphic Element** — A named SVG vector shape used for overlays and decorations. An Organization has zero or more.
- **Product** — An offer the Organization sells or promotes (for example "Postiz Cloud", "Postiz Agent"). An Organization has zero or more (1:N). A Product has a name, a description, a Value Proposition, Product Assets, and an Active flag.
- **Value Proposition** — The Markdown document on a Product that lists the pains it solves and why it wins.
- **Product Asset** — An image file attached to one Product, marked as either **Reference** (a screenshot or mood image) or **Cutout** (an isolated, transparent image meant for composition).
- **Active Product** — A Product whose Active flag is on. Only Active Products appear in the Context Export.
- **Context Export** — The single Markdown file built on request from the Brand DNA and the Active Products of one Organization. It is served by the Export Endpoint, shown on the Context Export screen, given to the Postiz Agent and returned by the MCP Brand Context tool.
- **Export Endpoint** — `GET /public/v1/context/export`. It returns the Context Export of the Organization that owns the API key.
- **MCP Brand Context tool** — The MCP server tool that returns the Context Export of the authenticated Organization.
- **Brand Editor** — A member allowed to change the Brand Hub. By default these are the ADMIN and SUPERADMIN members. More can be added through the Brand Editor Rule.
- **Brand Editor Rule** — The per-Organization setting that grants Brand Editor rights beyond the default. It can name additional Roles, or specific members.

## 4. Features

### 4.1 Brand DNA record and access

**Description:** Each Organization has at most one Brand DNA.
- A new Organization starts with none. Nothing is copied from another Organization, the same as Organizations FR-O3.
- The record is created the first time a Brand Editor saves any of its three parts. Until then, each screen shows its empty state.
- Every member of the Organization can read the Brand Hub screens. Only Brand Editors can change them.
- Every read and write is scoped to the active Organization. Changing the active Organization in the top bar changes what the Brand Hub shows.

Realizes UJ-1, UJ-5.

**Functional Requirements:**

#### FR-1: One Brand DNA per Organization

The system keeps at most one Brand DNA per Organization and creates it on the first save of any part.

**Consequences (testable):**
- Saving Brand Voice on an Organization with no Brand DNA creates exactly one record. Positioning and Visual Identity stay empty.
- Saving any part again updates the same record. Two concurrent first saves never produce two records.
- A newly created Organization has no Brand DNA and no Products.

#### FR-2: Organization scoping

Every Brand Hub read and write (in the app, the Export Endpoint, the Postiz Agent and the MCP Brand Context tool) is limited to one Organization. The Organization is resolved from the caller's session or credential, never from a client-supplied identifier.

**Consequences (testable):**
- A request that names another Organization's Product id returns 404 and changes nothing.
- After a switch from Organization A to Organization B in the top bar, the next Brand Hub screen, Context Export preview and Agent reply contain only B's data.
- No endpoint in the Brand Hub accepts an Organization id, workspace id or slug as an input that selects the tenant. The only Organization id a client may send is the FR-27 precondition, which can refuse a request but never redirect it.

#### FR-27: Stale page guard

Every Brand Hub write, and every Postiz Agent request, carries the id of the Organization the page was loaded for. The server compares it with the Organization of the session and refuses the request if they differ.

**Consequences (testable):**
- Two tabs are open on Organization A, and tab 2 switches to B. When tab 1 then saves Brand Voice, the server returns 409, and B's Brand Voice is unchanged. Tab 1 shows "Your active organization changed. Reload to continue."
- An Agent message sent from tab 1 after the switch is refused the same way. B's brand context is never injected into a thread that started in A.
- The id is only a precondition: a matching id adds nothing, and a missing id is refused.

#### FR-3: Last saved attribution

Each part of the Brand DNA, and each Product, records when it was last saved and by which User. The screens show it as "Last saved {date} by {name}".

**Consequences (testable):**
- After Daniel saves Brand Voice, the footer shows the save time and "Daniel".
- Attribution never shows a User from another Organization, and never shows an email address.

### 4.2 Brand Voice and Positioning documents

**Description:**
- Brand Voice and Positioning are each a single Markdown document. They are edited in a plain Markdown editor with a live preview beside it and a small toolbar (H1, H2, bold, italic, list; Positioning also has table).
- The footer shows the word and character counts and the last-saved attribution.
- Save and Discard act on the whole document. The text is stored exactly as typed: no rewriting, no AI rewording, no normalization except trimming trailing whitespace at the end of the document.

Realizes UJ-1.

**Functional Requirements:**

#### FR-4: Edit a Markdown document

A Brand Editor can write, preview, save and discard the Brand Voice and the Positioning.

**Consequences (testable):**
- The preview renders headings, lists, bold, italic and tables (GitHub-flavored Markdown) as typed.
- Discard restores the last saved text without a server call.
- Leaving the page with unsaved changes asks for confirmation.
- A member who is not a Brand Editor sees the document read-only, with no Save or Discard.

#### FR-5: Document size limit

Each document accepts up to 20,000 characters, and every save also respects the export cap in FR-28.

**Consequences (testable):**
- A save over the limit is refused by the server with a message stating the limit. The stored text is unchanged.
- The editor shows the character count and warns before the limit is reached.

#### FR-6: Raw storage

The stored Markdown is the exact text the Brand Editor saved. The Context Export embeds it with only the heading adjustment defined in FR-21.

**Consequences (testable):**
- Text saved with a Markdown table, a code block and emoji comes back byte-identical from the edit screen.

### 4.3 Visual Identity

**Description:** Visual Identity is a fixed kit, not a design surface.
- **Logos:** four Logo Slots that only accept SVG. A slot can be empty, replaced, or downloaded.
- **Fonts:** two Font Roles, each set by choosing a font family and a weight from lists. A sample text renders in the chosen font.
- **Colors:** six Color Roles, each set by typing a HEX value. A swatch shows the color.
- **Graphic Elements:** a list of named SVG shapes that can be added or removed.

There is no color picker, palette generator, layout canvas or template builder.

The whole kit saves at once:
- If any value is invalid, nothing is saved. A banner states how many things need fixing, and each one is marked in place.
- The previously saved kit stays in use until a valid save happens.

Realizes UJ-3.

**Functional Requirements:**

#### FR-7: Logo Slots

A Brand Editor can upload, replace, download and clear the SVG file of each of the four Logo Slots.

**Consequences (testable):**
- Uploading a PNG to a Logo Slot fails with "{file} is a PNG. This slot only accepts SVG files."
- The header shows how many of the four slots are filled (for example "3 of 4 filled").
- Slots cannot be added, renamed or reordered.

#### FR-8: SVG safety

Every SVG accepted by the Brand Hub, whether a logo or a Graphic Element, is checked and sanitized before it is stored.
- It may contain only vector content.
- Scripts, event handlers, external references and `foreignObject` are removed or the file is refused.
- An embedded bitmap is refused.

**Consequences (testable):**
- An SVG containing a `<script>` element or an `onload` attribute is refused, or stored with those parts stripped. `[ASSUMPTION: refuse rather than strip, so the stored file is always the one the user sees.]`
- An SVG with an embedded `<image>` bitmap is refused with "This SVG has a bitmap image inside. Only vector shapes are accepted."
- An SVG served back by the system never executes script in the browser of any viewer.

#### FR-9: Font Roles

A Brand Editor can set a font family and a weight for the Headings role and for the Body role.

**Consequences (testable):**
- Families come from a fixed list. `[ASSUMPTION: the Google Fonts catalog, so local scripts can fetch the same family by name.]` Weights come from those the chosen family offers.
- A role with a family but no weight fails validation with "Choose a weight for the {role} font."

#### FR-10: Color Roles

A Brand Editor can set each of the six Color Roles by typing a HEX value.

**Consequences (testable):**
- A value is valid only as `#` followed by 6 characters 0–9 or A–F, case-insensitive. It is stored uppercase.
- An invalid value shows "Use 6 characters, 0–9 and A–F. Example: #D82D7E", and its swatch shows "No preview".
- `[ASSUMPTION]` A role may be left empty. An empty role is omitted from the Context Export.

#### FR-11: Graphic Elements

A Brand Editor can add a Graphic Element by uploading an SVG with a name, rename it, and remove it.

**Consequences (testable):**
- The section header shows the element count.
- Two Graphic Elements cannot have names that convert to the same export key (FR-21). The second one is refused with "An element with this name already exists."
- The system accepts at most 20 Graphic Elements per Organization. `[ASSUMPTION]`

#### FR-12: All-or-nothing save

Saving the Visual Identity validates every slot, role and element together. It either stores the whole new kit or stores nothing.

**Consequences (testable):**
- With one invalid HEX and one PNG logo, Save reports "2 things need fixing before you can save" and the stored kit is unchanged.
- The "Unsaved changes" indicator shows while edits are pending. Discard restores the stored kit.
- The server repeats every validation. A request that skips the browser checks gets the same refusals.

### 4.4 Products

**Description:**
- The Products screen lists the Organization's Products with an Active toggle on each row. Selecting a row opens its editor: name, Active, description, Value Proposition (Markdown) and Product Assets.
- "Add a product" opens a modal with the same fields. Product Assets are optional at creation.
- Deleting a Product asks for confirmation. The confirmation names the Product and the number of files that will be removed, and the deletion cannot be undone from the app.
- Turning a Product off keeps all its data but removes it from the Context Export immediately.

Realizes UJ-2, UJ-3, UJ-4.

**Functional Requirements:**

#### FR-13: Create a Product

A Brand Editor can create a Product with a name, a description, a Value Proposition, an Active flag (on by default) and optional Product Assets.

**Consequences (testable):**
- An empty name fails with "Name is required."
- The name is trimmed, 1 to 100 characters. `[ASSUMPTION]`
- A Value Proposition that holds only headings, with no list item or other text, fails with "Write at least one pain this product solves."
- The description is plain text in one paragraph, up to 500 characters. `[ASSUMPTION]`
- The Value Proposition accepts up to 4,000 characters.
- Creating an Active Product is subject to the export cap in FR-28.
- Two Products in the same Organization may not share a name, compared case-insensitively. `[ASSUMPTION]`
- An Organization can have at most 50 Products. `[ASSUMPTION]`

#### FR-14: Edit, toggle and delete a Product

A Brand Editor can change any field of a Product, switch its Active flag from the list or the editor, and delete it after confirmation.

**Consequences (testable):**
- Toggling Active off and then calling the Export Endpoint returns a file without that Product.
- After deletion the Product and its Product Assets no longer appear in any screen, export, Agent prompt or MCP result.
- The Product record follows the platform's soft-delete convention. `[ASSUMPTION]` Its Product Asset files are deleted from storage (FR-22), so "cannot be undone" is literally true for the files.
- Turning a Product on is subject to the export cap in FR-28.

#### FR-15: Product Assets

A Brand Editor can attach image files to a Product, mark each as Reference or Cutout, and remove them.

**Consequences (testable):**
- Accepted types are PNG, JPG, WebP and SVG. SVG follows FR-8. Other types fail with "Videos are not supported here. Upload an image (PNG, JPG, WebP or SVG)." or a matching message for the type.
- A file over 10 MB fails with "This file is {n} MB. The limit is 10 MB per file."
- In a multi-file upload, each file succeeds or fails on its own. The modal shows "{x} of {y} uploaded" and offers Remove on the failed ones.
- A Product holds at most 20 Product Assets. `[ASSUMPTION]`
- Each Product Asset has a stable absolute URL that the Context Export lists.

#### FR-16: Product order

Products appear in the list and in the Context Export in a stable order. `[ASSUMPTION: creation order, oldest first; reordering is out of scope for v1.]`

**Consequences (testable):**
- Two exports with no edits in between list the Products in the same order.

### 4.5 Brand Editor Rule

**Description:**
- By default only ADMIN and SUPERADMIN members are Brand Editors.
- Members who may change the rule (FR-18) can widen it by granting Brand Editor rights to a whole Role (USER) or to specific members. The rule is per Organization.
- Reading the Brand Hub is open to every member. The Export Endpoint is open to whoever holds the API key, and only ADMIN and SUPERADMIN can see that key today.

Realizes UJ-5.

**Functional Requirements:**

#### FR-17: Default editors

Without any rule change, ADMIN and SUPERADMIN members are Brand Editors and USER members are not.

**Consequences (testable):**
- A USER calling a Brand Hub write receives 403, and nothing changes.
- A USER sees every Brand Hub screen read-only.

#### FR-18: Grant and revoke editor rights

A member who may change the rule can grant Brand Editor rights to the USER Role as a whole, or to named members of the Organization, and can revoke them.

**Consequences (testable):**
- After Marta grants Joana, Joana's next Brand Hub write succeeds. After Marta revokes, it returns 403.
- A grant to a member applies only in that Organization. Joana is not an editor in any other Organization.
- Removing Joana from the Organization removes her grant.
- ADMIN and SUPERADMIN cannot be removed from the editors. The rule only adds.
- `[ASSUMPTION]` Only ADMIN and SUPERADMIN may change the rule. A granted Brand Editor cannot grant others.

#### FR-19: Rule visibility

The Brand Hub shows who is currently a Brand Editor. The rule setting lives in the Brand Hub `[ASSUMPTION]`, as a section of the Brand Hub left menu, visible to the members who may change the rule.

**Consequences (testable):**
- A USER without a grant does not see the rule setting.

### 4.6 Context Export (Markdown file and endpoint)

**Description:**
- The Context Export is built on each request, with no cache that can serve stale or foreign data.
- It is one Markdown document whose sections always appear in the same order and with the same headings, so consumers can rely on its shape. Its title is the Organization name.
- The Export Endpoint returns it as `text/markdown; charset=utf-8`. It authenticates with the Organization's existing API key or with an OAuth app token authorized for that Organization. The credential goes in the `Authorization` header, with or without a `Bearer ` prefix.
- The Organization is the one the credential belongs to. There is no query parameter or header for choosing it.
- A section with nothing in it is left out. When everything is empty, the endpoint still returns 200 with a file that holds only the title and generation time.

Realizes UJ-2, UJ-3.

**Functional Requirements:**

#### FR-20: Export Endpoint

Any caller holding a valid API key of an Organization, or an OAuth app token authorized for it, can `GET /public/v1/context/export` and receive that Organization's Context Export.

**Consequences (testable):**
- `Authorization: <key>` and `Authorization: Bearer <key>` both succeed. Every existing public API route keeps accepting the bare key exactly as today.
- An OAuth app token (`pos_…`) authorized for Organization A returns A's export.
- A missing, wrong or rotated key, or a revoked token, returns 401 with no body content from any Organization.
- A key of a deleted Organization returns 401.
- The `x-postiz-org` and `x-postiz-include-deleted` headers are refused on this route with 400, whatever the key. They are never honored, even for an instance super-admin key. Other public API routes keep their current behavior.
- The response carries `Cache-Control: no-store` and `Vary: Authorization`.
- With billing enabled, an Organization without an active subscription gets the same refusal the rest of the public API gives. `[ASSUMPTION]`
- The response is `200`, `Content-Type: text/markdown; charset=utf-8`.
- With `?download=1` the response adds `Content-Disposition: attachment; filename="brand-context.md"`. `[ASSUMPTION]`
- Query parameters other than `download` are ignored. In particular `workspaceId` or `workspace` never changes which Organization is exported.
- The endpoint is rate limited per Organization. `[ASSUMPTION: 60 requests per minute.]` Above the limit it returns 429.

#### FR-21: File format

The Context Export follows one fixed layout. The file is UTF-8 with LF line endings. Blocks are separated by exactly one blank line, and the file ends with one newline.

1. `# {Organization name}: brand context`
2. `Generated {ISO-8601 UTC timestamp, seconds precision, Z suffix}`
3. `## Brand Voice`: the Brand Voice text, with headings demoted by two levels.
4. `## Positioning`: the Positioning text, demoted by two levels.
5. `## Visual Identity`: one `- key: value` line per filled value, in this order, with these exact keys:
   - `colors.primary`, `colors.secondary`, `colors.accent`, `colors.background`, `colors.surface`, `colors.text`. The value is `#RRGGBB` in uppercase.
   - `fonts.headings`, `fonts.body`. The value is `{family} {weight}`, with the weight as a number from 100 to 900, for example `Inter 400`.
   - `logos.primary`, `logos.icon`, `logos.lightBackground`, `logos.monochrome`. The value is an absolute URL.
   - `elements.{key}`, one per Graphic Element, in the order they were added. The value is an absolute URL. `{key}` is the element name in lowercase, with every run of characters other than a–z and 0–9 replaced by `-`. Element names are unique per Organization after this conversion.
6. `## Products`: one block per Active Product, in FR-16 order. Each block contains:
   - `### {name}`;
   - the description as one paragraph;
   - the Value Proposition, with headings demoted by three levels;
   - `Assets:`, followed by one `- {reference|cutout}: {absolute URL}` line per Product Asset, in upload order.
   A Product with no assets omits the `Assets:` line.

Rules for demoting and escaping:
- Demotion applies to ATX headings (`#` to `######`) outside fenced code blocks. A demoted heading never goes past `######`; deeper ones stay at `######`.
- Setext headings (text underlined with `===` or `---`) are rewritten as ATX headings at the demoted level.
- Text inside fenced code blocks is copied unchanged. Stored text is never modified (FR-6); demotion exists only in the export.
- A description line that begins with `#` is escaped as `\#`. Product names are single-line and are copied as is.

**Consequences (testable):**
- An Organization with only Brand Voice filled gets a file with the title, the timestamp and the Brand Voice section, and no other `##` headings.
- An empty value, an empty Logo Slot or an empty section produces no line or heading.
- An inactive Product never appears.
- A user-written `# Brand Voice` heading appears as `### Brand Voice` under the system's `## Brand Voice`. No user text can produce a `#` or `##` line outside a code block, so user headings can never be mistaken for section boundaries.
- A `# comment` line inside a fenced Python block in the Brand Voice is exported unchanged.
- The same data exported twice differs only in the timestamp line.
- The complete example in `addendum.md` matches this layout line for line and is the reference for consumers. Changing the layout after launch is a breaking change (see §6).

#### FR-28: Export size cap

The Context Export of an Organization never exceeds 60,000 characters (about 15,000 tokens). The cap is enforced when content is saved, not by cutting the file.

**Consequences (testable):**
- A save that would make the export exceed the cap is refused, whether it is a document, a Product, a Product turned on, or Visual Identity. The message states the current size and the cap, and nothing is stored.
- Inactive Products do not count toward the cap.
- The Context Export screen and the editors show the current export size and warn when it passes 80% of the cap.
- The Export Endpoint never returns more than 60,000 characters plus the header lines.

#### FR-22: Asset URLs: reachable, unguessable, revocable

Every URL in the Context Export can be fetched without a Postiz session by a local script that holds only the export. Because these URLs end up in third-party LLM logs, they are unguessable, and the system deletes their files when the content they belong to is removed.

**Consequences (testable):**
- `curl` on a logo URL from the export returns the file with an image content type.
- Opening an SVG URL directly in a browser never runs script in the context of the app's origin, on every storage provider the platform supports. The mechanism is for architecture to choose.
- Every Brand Hub and Product Asset file name contains at least 128 bits from a cryptographically secure random source.
- These URLs return 404, after a documented propagation delay, once any of the following happens:
  - the Product is deleted;
  - the Product Asset is removed;
  - the Logo Slot is replaced or cleared;
  - the Graphic Element is replaced or removed;
  - the Organization is deleted.

### 4.7 Context Export screen

**Description:** The Context Export screen shows:
- the Export Endpoint URL, with Copy URL and Copy curl buttons and a hint on where to find the API key;
- an "Included" checklist: each part with its size ("94 words", "3 logos · 2 fonts · 6 colors · 5 elements", "2 of 3 active"), and inactive Products listed as left out;
- a preview of the exact file, with its size and an approximate token count, plus Copy Markdown and Download .md.

In the empty state:
- each checklist line links to the screen that fills it ("Write it", "Set it up", "Add a product");
- the preview says "Nothing to export yet";
- Copy Markdown and Download .md are disabled.

Realizes UJ-1, UJ-2.

**Functional Requirements:**

#### FR-23: Identical preview

The preview on the Context Export screen is produced by the same builder as the Export Endpoint, for the active Organization.

**Consequences (testable):**
- Except for the timestamp line, the downloaded file and the endpoint response are byte-identical.
- The token count is labeled approximate.

#### FR-24: Copy affordances

Any member can copy the endpoint URL and a curl command.

**Consequences (testable):**
- The copied curl contains a placeholder for the API key, never the key itself. `[ASSUMPTION: avoids leaking the key into clipboards and chats.]`

### 4.8 Brand context in the Postiz Agent and MCP

**Description:**
- The Postiz Agent, the in-app Mastra agent, adds the active Organization's Context Export to its system prompt on every run.
- The MCP server gains the MCP Brand Context tool, which returns the same Markdown for the Organization its credential belongs to.
- Both use the FR-21 builder, so every consumer sees the same file.

Realizes UJ-4.

**Functional Requirements:**

#### FR-25: Agent system prompt

Every Postiz Agent run includes the Context Export of the Organization that is active for that run, inside a clearly delimited block of the system prompt.

**Consequences (testable):**
- An Agent run in Organization A, followed by a switch to B and a new run, includes only B's export in the second run's prompt. This is checked by inspecting the built prompt in a test.
- An Organization with an empty Brand Hub gets no brand block, and the Agent behaves as it does today.
- The block states that it is reference data about the brand and that it does not override the Agent's tool and safety rules.
- Every Agent tool that deletes or changes existing data (for example deleting a post or changing its settings) requires an explicit confirmation by the human in the chat. Text from the brand block cannot satisfy that confirmation.
- Each Agent run logs which version of the brand content it injected (the last-saved time of each part), without logging the content.
- If the export exceeds the Agent's context budget, it is truncated at a section boundary and marked as truncated, rather than failing the run. `[ASSUMPTION]`

#### FR-26: MCP Brand Context tool

An MCP client authenticated for an Organization can call the MCP Brand Context tool and receive that Organization's Context Export.

**Consequences (testable):**
- The tool takes no Organization argument.
- It accepts the same credentials as the Export Endpoint: the API key, or an OAuth app token authorized for the Organization.
- A client authenticated for Organization A never receives B's data.
- The tool's output equals the Export Endpoint's output for the same Organization, except for the timestamp line.
- The tool is optional for self-hosted instances. A self-hosted instance on an older version, which lacks the tool, still connects to the MCP relay.
- Through the relay, the tool returns the self-hosted instance's own brand context and never the cloud Organization's. `[ASSUMPTION]`

## 5. Cross-Cutting Non-Functional Requirements

- **NFR-1 Tenant isolation (critical):**
  - Every query that reads Brand DNA, Products, Product Assets or editor grants filters by the Organization taken from the session or credential.
  - Automated tests cover every read path: screens, Export Endpoint, Agent prompt, MCP tool. Each test uses two Organizations and asserts that B's data never appears in A's output.
  - There is no cross-Organization cache key.
- **NFR-2 Credential safety:**
  - No Brand Hub response contains the API key or any field of the Organization row except its name.
  - Writes on Organization-related models select only the fields the caller needs, per the project rules.
- **NFR-3 Performance:** the Export Endpoint answers within 300 ms at p95 for an Organization with 50 Products and full documents, measured server-side. `[ASSUMPTION]`
- **NFR-4 Backward compatibility:**
  - No change to existing public API routes, their authentication, or the MCP tools already shipped.
  - Database changes are additive only: new tables and columns, no change to the meaning of existing columns.
  - No data migration is needed for existing Organizations, which simply start with an empty Brand Hub.
- **NFR-5 Content safety:**
  - Uploaded SVGs are sanitized (FR-8).
  - Markdown is rendered in the app with HTML disabled, so a document cannot inject markup or script into a viewer's page.
- **NFR-6 Prompt injection inside a tenant:**
  - Brand Hub text reaches only its own Organization's models (NFR-1). Within the Organization, though, a delegated Brand Editor (FR-18) writes text that runs inside the Agent sessions of ADMINs and SUPERADMINs. That is a trust boundary.
  - The control is FR-25: destructive tools need human confirmation, and each run's injected brand version is logged.
  - The PRD does not try to filter instructions out of brand text.
- **NFR-7 Localization:** every new UI string goes through the existing translation helper with entries in English and Portuguese. The Context Export's fixed headings stay in English, as a stable contract.
- **NFR-8 Observability:** each Export Endpoint and MCP Brand Context call is logged with the Organization id, status and response size. Content is never logged.
- **NFR-9 Platform conventions:** follow the project rules for layers (DTO → Controller → Service → Repository), Prisma only, SWR with one hook per call, Tailwind tokens, and no components installed from npm.
- **NFR-10 Consent for existing OAuth apps:** OAuth apps that users authorized before the Brand Hub existed can read the Context Export. Before launch, the consent screen and the API docs must list brand context among the data an authorized app can read.

## 6. API Contract and Versioning

- The Export Endpoint and the FR-21 layout are a public contract for M-Core and local scripts.
- Additions that keep existing headings and line formats are allowed: a new `##` section at the end, or a new `- key: value` line.
- Renaming or reordering sections, changing a heading level, or changing a line format is a breaking change and needs a new versioned route.
- The MCP Brand Context tool keeps its name and argument list once shipped.

## 7. Non-Goals (Explicit)

- Not a design tool: no color picker, palette generator, layout canvas, template builder or brand-guideline PDF.
- No AI writing or rewriting of brand documents, and no "generate my brand voice from my website".
- No version history or diff of brand documents in v1. Only the last saved state and its attribution are kept.
- No multiple brands per Organization, and no sharing or copying a Brand DNA between Organizations.
- No video or audio Product Assets.
- No JSON or YAML variant of the export in v1. Markdown is the only format.
- No automatic application of the Visual Identity to the post editor, image generators or video tools already in Postiz. Consumers read the export themselves.
- No public, unauthenticated brand page.

## 8. MVP Scope

### 8.1 In Scope

- Brand DNA (Brand Voice, Positioning, Visual Identity) with the Doop screens and empty and error states.
- Products with create, edit, Active toggle, delete, and Product Assets.
- The Brand Editor Rule with default ADMIN and SUPERADMIN editors.
- The Export Endpoint at `/public/v1/context/export`:
  - accepts the API key or an OAuth app token, with or without Bearer;
  - refuses tenant overrides;
  - is rate limited per Organization;
  - caps the file at 60,000 characters.
- The stale page guard on every Brand Hub write and Agent request.
- Real deletion of asset files when their content is removed.
- The Context Export screen.
- Context in the Postiz Agent system prompt and the MCP Brand Context tool.

### 8.2 Out of Scope for MVP

- Manual ordering of Products (creation order instead). Deferred to v2.
- Brand document history and restore. Deferred to v2.
- Filtering the export by section or by Product (for example `?products=…`). Deferred to v2 if consumers ask.
- Exposing Brand Hub writes on the public API or MCP (write tools). Deferred: this is a data-exposure decision to take separately.
- Using the Brand Hub in Postiz's existing AI features outside the Agent (post editor AI, image generation). Deferred to v2. `[NOTE FOR PM]` Users may expect this the moment the Agent speaks in their voice.

## 9. Success Metrics

**Primary**
- **SM-1 Adoption:** share of Organizations active in the last 30 days that have at least one Brand DNA part saved. Target 30% within 90 days of launch. `[ASSUMPTION]` Validates FR-1, FR-4.
- **SM-2 Machine consumption:** share of Organizations with a saved Brand DNA that call the Export Endpoint or the MCP Brand Context tool at least weekly. Target 40%. Validates FR-20, FR-26.

**Secondary**
- **SM-3 Agent coverage:** share of Agent runs that include a brand block. Validates FR-25.
- **SM-4 Product hygiene:** share of Organizations with Products that have at least one inactive Product. This signals the toggle is used instead of deletion. Validates FR-14.

**Counter-metrics (do not optimize)**
- **SM-C1 Export size:** median Context Export tokens. Growing it is not success. Bloated exports cost every consumer, and the Agent truncates them. Counterbalances SM-1.
- **SM-C2 Cross-tenant incidents:** must stay at zero. No adoption gain justifies any risk here. Counterbalances SM-2.

## 10. Open Questions

1. **Brand Hub tier.** Is the Brand Hub available on every tier, or gated like Sets and Signatures (not FREE)?
2. **Agent budget.** What token budget should the Agent reserve for the brand block? The FR-28 cap (about 15,000 tokens) is the upper bound.
3. **Font list.** Should the Font Role list be the Google Fonts catalog, or a curated subset?

## 11. Assumptions Index

- §4.3 FR-8: unsafe SVGs are refused, not stripped.
- §4.3 FR-9: font families come from the Google Fonts catalog.
- §4.3 FR-10: Color Roles may be empty and are then omitted from the export.
- §4.3 FR-11: at most 20 Graphic Elements per Organization.
- §4.4 FR-13: name 1–100 characters and unique per Organization (case-insensitive); description up to 500 characters; at most 50 Products.
- §4.4 FR-14: the Product record is soft-deleted, and its files are deleted.
- §4.4 FR-15: at most 20 Product Assets per Product.
- §4.4 FR-16: Products ordered by creation, oldest first.
- §4.5 FR-18: only ADMIN and SUPERADMIN may change the Brand Editor Rule.
- §4.5 FR-19: the rule setting lives inside the Brand Hub.
- §4.6 FR-20: subscription refusal matches the public API; `?download=1` adds an attachment header; 60 requests per minute per Organization.
- §4.7 FR-24: the copied curl uses an API key placeholder.
- §4.8 FR-25: an export larger than the Agent budget is truncated at a section boundary.
- §4.8 FR-26: through the self-hosted relay, the tool returns the self-hosted instance's own brand.
- §5 NFR-3: 300 ms p95 for 50 Products.
- §9 SM-1: 30% adoption target within 90 days.
