# The UI Fidelity Contract

> **الملخص بالعربية**
>
> العرض التوضيحي المعتمد ليس مصدر إلهام — بل هو **المواصفة الملزمة** لواجهة المنتج.
> يجب نقل الشيفرة الأصلية كما هي، لا إعادة تصميمها. أي انحراف مقصود يحتاج قرارًا مسجّلًا.

**Status: binding on every customer-facing route from Phase 5A onward — EXCEPT where superseded below.**

> **THE AUTHORITY IS NOW `docs/visual-reference/prototype-2026-09-27/` — OWNER DECISION D-468
> (2026-10-02).** The product must look exactly like the prototype: `Main.dc.html` for the customer
> application, `Auth.dc.html` for sign-up, sign-in and setup, both running on `support.js` (checksums
> in §3 and in that directory's README). It **replaces `docs/visual-reference/full-demo/`** (and, for
> Brand Brain, `brand-brain-native/`) as the visual authority for customer screens. Each screen is
> PORTED mechanically from the prototype's own markup, CSS, layout and motion, screen by screen, and
> wired to the product's existing data, permissions and logic. D-468 **supersedes D-277, the Phase 6
> Final UX contract and the banner below** wherever they tell a screen to differ from the prototype's
> look or composition; the ten rules in §1 apply again, with "the demo" meaning this prototype. The
> only allowed differences are D-468's three kinds — (a) a recorded owner decision that keeps the
> repo's behaviour, (b) an item moved to post-launch (the phone layout, website reading, the
> connection-expiry alert; View as is cancelled outright, D-486), whose prototype elements are left out, and (c) a state the prototype does
> not draw (errors, permission refusals, admin), built in its visual language — plus any prototype
> element that needs data or a feature that does not exist, which is left out. Every use is listed in
> the PR that ports the screen. The earlier sections stay so the decisions they record remain
> readable; where they disagree with the prototype, the prototype wins.

> **SUPERSEDED FOR PRODUCT / UX / IA BY OWNER DECISION D-277 (2026-09-24).** The Phase 6 Final UX
> Contract (`docs/PHASE-6-FINAL-UX-CONTRACT.md`) is now the product, UX and information-architecture
> authority. For every surface it redesigns — Home, the sidebar, the Setup Wizard, Brand Brain,
> Strategy, Campaigns, Content Library, Create Post, Assets, Calendar, Publishing, Analytics,
> Intelligence, the global Copilot, Notifications and Settings — the rules below that forbid
> repositioning, simplifying or reorganising a ported composition NO LONGER APPLY. What still applies
> everywhere: the demo's and the design system's visual language (identity, colours, typography,
> tokens, primitives), the token rule (§4 — no literals, no nearest-token approximation), accessibility,
> responsive and RTL behaviour, and §4.2's rule against introducing a new visual language. Rebuilding an
> old composition because the demo used it is now the mistake, not the safeguard.

---

## 0. Why this document exists

Phase 5A built the Brand Brain screen by reading the approved demo and then **re-interpreting** it: a
lavender container the demo does not have, a black rounded square where the demo has a transparent
circle, and floating white cards where the demo has twelve-pixel dots. Every automated check passed.
Tests asserted the data was real, the focus trap worked and axe was clean — and none of that is what
the owner asked for. The result was accessible, correct, well-tested and **wrong**.

The failure was not carelessness about any single value. It was treating the demo as a mood board.
This document removes that option.

---

## 1. The ten rules

1. **The approved demo is a UI SPECIFICATION, not a loose visual reference.** It has the same standing
   as a schema or an API contract.
2. **Implementations mechanically PORT the corresponding demo HTML, CSS, layout, motion and
   interaction.** Read the demo source and transcribe it. Do not build something that resembles it.
   **Where no approved reference exists, §6 applies instead** — the screen is built from the design
   system and recorded as an extension. A missing reference is never grounds to stop.
3. **Do not redesign, improve, simplify, reposition, recolour or replace an approved visual element**
   unless an owner decision explicitly authorises it. "It looked better" is not authorisation.
   Neither is "the design system has a similar token".
4. **Converting demo code into React must not alter its visual output.** JSX and hooks are a hosting
   change. Constants, geometry, easing and composition survive the move unchanged.
5. **Dynamic production data connects through TYPED ADAPTERS.** Real data replaces demo values at the
   prop boundary; it never causes the component to be redesigned to fit.
6. **Production never uses fake demo data.** No hard-coded 82%, 128 items or 4 sources reaches a
   customer.
7. **Deterministic E2E fixtures MAY reproduce demo data**, and only for automated visual testing.
8. **Every route declares its exact demo source file and pinned source commit** in the manifest below.
9. **Any intentional visual deviation requires a recorded decision with a reason** in
   `docs/DECISIONS.md`. A deviation nobody wrote down is a defect.
10. **No phase may claim visual completion because elements are visible or accessible.** Visible is not
    faithful. Accessible is not faithful. Only measured parity against the pinned source is.

---

## 2. What "mechanically port" means in practice

| Element               | The rule                                                                                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Numeric constants** | Transcribed exactly. `orbScale = 1.3`, not "about 1.3". A rounded constant is a deviation                                                             |
| **Geometry**          | Same formula, same order of operations. Perspective, radii, angles and easing are copied, not re-derived                                              |
| **Colour**            | The demo's own value. Where a lint rule demands a token, ADD A NAMED TOKEN CARRYING THE EXACT VALUE rather than substituting the nearest existing one |
| **Composition**       | Same element nesting and stacking order. A wrapper the demo does not have is a deviation                                                              |
| **Motion**            | Same speed coefficients and the same frame loop shape                                                                                                 |
| **Interaction**       | Same events, same thresholds, same state classes                                                                                                      |
| **Responsive**        | The demo's own breakpoints and their values                                                                                                           |

**The token trap, stated explicitly.** `CLAUDE.md` §4 forbids colour literals in components, and that
rule stands. It is satisfied by defining a Brand Brain token whose value IS the demo's value — never by
reaching for a token that is merely close. Substituting an approximate design-system value to satisfy a
linter changes the approved result and is a rule-3 violation wearing a rule-4 costume.

---

## 3. Route-to-reference manifest

Every customer route declares where its visual authority lives. Future phases extend this table; they
do not replace it.

| Route                                            | Authoritative source                          | Upstream repo                           | Pinned commit                              | SHA-256                                                            |
| ------------------------------------------------ | --------------------------------------------- | --------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------ |
| `/[locale]/brand-brain`                          | `demo/brand-brain-native.css`                 | `Mohamed-Omaar/Brandspace-Landing-page` | `b01d94738672c64f651098512c03faf4554ebb97` | `e5b8ca5308a6bc84db4789e6424328fe7ea85086e310abbab6aa124820081034` |
| `/[locale]/brand-brain`                          | `demo/brand-brain-native.js`                  | `Mohamed-Omaar/Brandspace-Landing-page` | `b01d94738672c64f651098512c03faf4554ebb97` | `dc91db029fb8388aece3b47cdb00de05b654002f2c1df8efd458803722591085` |
| `/[locale]/brand-brain`                          | `demo/brand-brain-nav.js`                     | `Mohamed-Omaar/Brandspace-Landing-page` | `b01d94738672c64f651098512c03faf4554ebb97` | `9dd56cfb137633dabf89e8b62c530de8551530dc49775c40eb56d81ec4d80e91` |
| `/[locale]/brand-brain`                          | `demo/index.html` (host page)                 | `Mohamed-Omaar/Brandspace-Landing-page` | `b01d94738672c64f651098512c03faf4554ebb97` | `0bae6b9e58c203bff107f3eb23c1b92e716e25000867ca5d232a7d68f327b893` |
| `/[locale]/content`, `/[locale]/content/compose` | `demo/app-2.js` (`postsPage()`, `composer()`) | `Mohamed-Omaar/Brandspace-Landing-page` | `10765e8cf4f5b89c91b144863330459611248b16` | `669339437605cf3c50fc13c23b10f793d0c4f142d1abd1e89d7c8be98ee7e7fe` |
| `/[locale]/content`, `/[locale]/content/compose` | `demo/styles-1.css`                           | `Mohamed-Omaar/Brandspace-Landing-page` | `10765e8cf4f5b89c91b144863330459611248b16` | `9569b83dedbbc3e24edc090397eadd3da03a9a1228ed1e2ea7b62b9cd1174d75` |
| `/[locale]/content`, `/[locale]/content/compose` | `demo/styles-2.css`                           | `Mohamed-Omaar/Brandspace-Landing-page` | `10765e8cf4f5b89c91b144863330459611248b16` | `fffa17614b8a01feb8f33bb36211366a5bbe9c1eac007867358a7893af8a66a9` |
| `/[locale]/content`, `/[locale]/content/compose` | `demo/styles-3.css`                           | `Mohamed-Omaar/Brandspace-Landing-page` | `10765e8cf4f5b89c91b144863330459611248b16` | `6319a57e97f0c506be1bcdc0cbe7edb3248277243345244f636da5c1d7d228f1` |

**THE PROTOTYPE (D-468).** The rows below are the current authority for every customer route. They
are not pinned to an upstream commit: the owner supplied the files directly, and they are vendored
byte for byte at `docs/visual-reference/prototype-2026-09-27/`. A ported screen names the screen it
came from inside `Main.dc.html` or `Auth.dc.html` in the PR that ports it.

| Routes                                                   | Authoritative source                  | Supplied                  | SHA-256                                                            |
| -------------------------------------------------------- | ------------------------------------- | ------------------------- | ------------------------------------------------------------------ |
| Every customer route (the shell, Home and each screen)   | `prototype-2026-09-27/Main.dc.html`   | owner, 2026-10-02 (D-468) | `eec2fcc23316aae5483761bf10706bfc7a9ee87130d8e50e5160d848a788c270` |
| Sign-up, sign-in, reset, setup and the workspace chooser | `prototype-2026-09-27/Auth.dc.html`   | owner, 2026-10-02 (D-468) | `19bf61a9d8141571473c946d5f64f4a075f44295fc241b41ceed6f047b3723ec` |
| The canvas runtime both files load                       | `prototype-2026-09-27/support.js`     | owner, 2026-10-02 (D-468) | `82ab863dabf94f79db1b4ced13046a03425dcd255e97a5e42c60b6e8035fea34` |
| None — the phone layout is post-launch (reference only)  | `prototype-2026-09-27/Mobile.dc.html` | owner, 2026-10-02 (D-468) | `23be0823637f9723304f4a9e0beb1d5696b26787bd334c6e9c04c0dc55872cfc` |

**TWO PINNED COMMITS, AND WHY (superseded by D-468; kept for the record).** The Brand Brain rows above are pinned to the
`brand-brain-native.*` files, which D-60 superseded the full demo with FOR THAT ROUTE ONLY. Every
other customer route still takes its authority from the full demo snapshot
(`docs/visual-reference/full-demo/`, D-60, commit `10765e8c…`), which is where `postsPage()` and
`composer()` live. Both snapshots are checksummed and neither can drift silently.

**Which source is authoritative, and how that was established.** The live route is
`https://www.brandspace.cc/demo/#customer/brand-brain`. Its host page `demo/index.html` loads
`./brand-brain-native.css` (line 24) and `./brand-brain-native.js` (line 97). It does **not** load
`brand-brain/index.html`, which is a separate standalone prototype. The files the live route actually
loads are therefore the authority; the standalone prototype may be consulted only where the live demo
imports or deliberately mirrors it, and it does neither here.

A byte-for-byte snapshot is vendored at `docs/visual-reference/brand-brain-native/` so a future session
never has to resolve the live page again or guess which reference is current. Verify with
`sha256sum docs/visual-reference/brand-brain-native/*`.

> The older vendored snapshot at `docs/visual-reference/full-demo/brand-brain-preview.index.html` is the
> STANDALONE PROTOTYPE (D-60). It is superseded as the Brand Brain authority by the files above and is
> kept only so earlier decisions stay readable. Where they disagree, `brand-brain-native.*` wins.

---

## 4. Authorised deviations for `/[locale]/brand-brain`

**Replaced by §6.3.93 (D-633).** The page is the owner's design of 2026-12-29 now; what follows is
kept so earlier decisions stay readable.

Recorded under rule 9. Nothing else deviates.

| Deviation                                                              | Authority       | Reason                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`prefers-reduced-motion` draws one static frame**                    | D-85            | The demo implements no reduced-motion path at all — it is a prototype. `CLAUDE.md` §4 sets WCAG 2.2 AA as a product requirement, which outranks a prototype's omission. The accommodation SHOWS the same orb; it only stops animating, so a reader who asked for less motion still gets the knowledge map                                                          |
| **Real data replaces every demo literal**                              | Rule 5 and 6    | 82%, 128, 4, "12 facts · complete" and the rest are demo values. Their POSITION, TYPOGRAPHY and TREATMENT are unchanged; only the numbers come from the database                                                                                                                                                                                                   |
| **Ten area cards below the hero; six orbit nodes**                     | The demo itself | The demo's orb carries exactly six nodes and its card grid carries eight. The product has ten areas, all of which appear in the grid below the hero. The ORB keeps the demo's six — adding four would be a redesign                                                                                                                                                |
| **Five small-text colours darkened for contrast**                      | D-89            | Five of the demo's greys and greens fall below the WCAG 2.2 AA 4.5:1 minimum at the sizes it uses them. Each is replaced by the nearest darker step of the SAME hue, listed with its measured before/after ratio in `packages/ui/src/brand-brain.css` §2. `.bb-count` takes the demo's own `--bb-muted`                                                            |
| **Physical directions become logical properties**                      | `CLAUDE.md` §4  | `text-align: left`, `margin-left` and `margin-right` render Arabic backwards. The logical equivalents produce an identical result in LTR. The full mapping is in `tests/unit/ui-fidelity-manifest.test.ts` so a real drift cannot hide behind it                                                                                                                   |
| **The progress bar's fixed `width: 82%` is dropped**                   | Rule 5          | The demo hard-codes the bar at its invented completion figure. The real width is the computed percentage, set inline from server data                                                                                                                                                                                                                              |
| **Orbit node position and scale are quantised**                        | D-91            | The demo writes fractional pixels, so a 12px dot's box changes every frame although it crosses a whole pixel about three times a second. A target that never holds still cannot be clicked reliably by assistive tooling, and Playwright refuses it outright — which is how the orb's own nodes went untested. Identical at any zoom a person uses                 |
| **The completion card counts key questions; the progress bar is gone** | D-357           | Q19 replaced the percentage with "answered n of m". The card keeps its place, its `small` label and its big figure's type; with no percentage there is nothing for the bar to measure, so it is not rendered (its CSS stays, transcribed)                                                                                                                          |
| **Four tabs above the page's blocks**                                  | D-359           | D1. Knowledge · Look & voice · Sources · Talk with the brand, on the shared `Tabs` primitive. The chat tab IS the demo's hero stats↔chat swap, kept exactly                                                                                                                                                                                                        |
| **`.bb-bottom` holds one card per tab (`.bb-bottom.single`)**          | D-359           | The sources card moved to its own tab, so the demo's two-column row would hold one card beside a hole. `.bb-bottom.single` is `grid-template-columns: 1fr`; gap, radius and cards are unchanged                                                                                                                                                                    |
| **The intelligence card is the one review inbox**                      | D-358           | D4. The same `.bb-intel` / `.bb-learning` markup and its `.accept` / `.later` buttons, one candidate at a time, with the current fact beside a proposal that would replace it                                                                                                                                                                                      |
| **Motion follows §8 (prototype v105)**                                 | D-348           | The owner ruled that §8 — newer than this route's pinned demo and approved — overrides the pinned MOTION here; layout and visual pins stay. `.bb-card` lifts 2 px over 220 ms (MO14) instead of 3 px over 0.2 s; the page's blocks enter as MO1 describes; reduced motion turns every item off. The orb's own reduced-motion static frame (D-85/D-86) is unchanged |

---

## 4.1 Authorised deviations for `/[locale]/content` and `/[locale]/content/compose`

Recorded under rule 9. Nothing else deviates.

| Deviation                                                                                               | Authority             | Reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`copilotPanel()` — the composer's third column — is not rendered**                                    | Phase boundary        | The AI Copilot is Phase 7 (`docs/ROADMAP.md`). Shipping its markup with nothing behind it would be a screen that lies about what the product does. The `.composer` grid therefore carries two tracks (`minmax(350px,1fr) 340px`) rather than three; every other declaration is the demo's                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **`socialPreview()`'s static mock becomes the generated variants**                                      | Rules 5 and 6         | The demo's second column is a hard-coded Instagram post with an invented sentence. It is replaced, in the same column and the same `surface-card`, by the real variants: the caption per channel, its count against that channel's CONFIGURED limit, the computed validation, the retrieved sources and the five editing tools                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **The "Campaign" and "Publish" pickers become Language and Content type**                               | Phase boundary        | Campaigns and scheduling belong to the Social Calendar, not to scope item 3. The `.form-row` geometry — `1fr 1fr`, `gap:10px`, collapsing to one column at 640px — is ported unchanged and carries this scope's own two controls                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **`.media-strip` and `.thumb` are not ported at all**                                                   | Rule 2                | Attaching media is the publishing pipeline's, and `content_variant.assetIds` has no customer-facing picker in this scope item. Porting a stylesheet for an element nothing renders would be dead code claiming to be fidelity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **The tab strip lists the states that are REACHABLE**                                                   | Rules 5 and 6         | The demo ships five fixed tabs (All / Drafts / Review / Scheduled / Published) with invented counts. The rule applied instead is that a tab exists when its state can actually occur: a tab that can only ever read zero is an invented number. Phase 5B-2 therefore rendered four; **Phase 5B-3 renders six**, because Changes requested and Approved became reachable when the approvals workflow shipped — and content in a state with no tab is content the library cannot find, which is the one thing that screen is for. Scheduled and Published stay out until Phase 6. The `.tabs` treatment, the counts' position and the `·` separator are unchanged throughout                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Real data replaces every demo literal**                                                               | Rules 5 and 6         | `All · 28`, the eight invented posts, "NEW CHAPTER" and the scripted caption are demo values. Their POSITION, TYPOGRAPHY and TREATMENT are unchanged; the counts are `groupBy` results, the cards are real drafts and the art carries the draft's own title                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **`post-art` gradients are chosen from the draft id**                                                   | Rule 5                | The demo assigns one of four gradients per invented card by hand. A real library has no such list, so the gradient is derived deterministically from the row's id: a draft keeps the same face across reloads, and the visual fixture renders the same page every run rather than one that has to be re-approved                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Physical directions become logical properties**                                                       | `CLAUDE.md` §4        | `text-align: left` on `.post-card` renders Arabic backwards. `text-align: start` is identical in LTR. The same one-class substitution the Brand Brain port records                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **`--muted` is one step darker (`#6A6A72`)**                                                            | `tokens.ts`           | The demo's `#717179` measures 4.44:1 on its own `--soft`, where the draft status pill and the search placeholder sit — under the AA 4.5:1 minimum at 8px and 9px. This is NOT a new decision: `packages/ui/src/tokens.ts` already carries `#6A6A72` as the platform's documented deviation for this exact value. Measured 4.92:1 on `#F5F5F6`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **A visible `:focus-visible` ring is added**                                                            | D-85's precedent      | The demo sets `outline: 0` on every field and ships no focus rule at all — it is a prototype nobody tabs through. WCAG 2.2 AA requires a visible indicator. The ring is drawn OUTSIDE the control, so the approved resting appearance is unchanged                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **The search field gains a visually hidden `<label>`**                                                  | `CLAUDE.md` §4        | The demo names its search box with a `placeholder` alone, which is not an accessible name. The placeholder stays exactly as the demo wrote it; the label is `.cs-sr-only` and changes no pixel                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **`.select-like` is a real `<select>`**                                                                 | Rule 5                | A `<div>` in the demo because a prototype has no options. The demo's own rule already groups `.select-like` with the filter-row buttons, so `.cs-select` carries those declarations verbatim                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **One dropdown marker, drawn by the product and mirrored for RTL**                                      | Phase 6 brief (P6-02) | The consequence of the row above, which the row above did not follow through. A `<div>` has no affordance; a real `<select>` gets the browser's arrow — at the physical edge, different in every browser, unmirrored in Arabic, and on `.cs-select` sitting beside design-system selects wearing the product's chevron. The demo never had either marker, so there is no demo answer to port and the choice is between two inconsistencies. The owner authorised the consistent one. `tokens.css` draws the marker for **every** `select` (the element, not a class, so a call site cannot forget it); `.cs-select` and `.cs-field select` set only `--bs-select-chevron-inset` and `--bs-select-chevron-space`, because a 36px control at 9px type cannot spare the default trailing room. **Where the browser supports `appearance: base-select` the product's chevron stands down** and the native `::picker-icon` is the single marker — the two were being painted on top of each other, which is the doubled arrow the owner reported. The demo's fill, radius, padding, type and geometry are unchanged |
| **`background: <colour>` is written as `background-color: <colour>` on the rules that render a select** | Phase 6 brief (P6-02) | The two paint the same pixels; they differ in what they RESET. The shorthand also clears `background-image`, and `.cs-select` / `.cs-field select` outrank an element rule on specificity — so the shorthand silently erased the marker above and handed the control back to the browser. Narrow and checked rather than asserted: `tests/unit/content-fidelity.test.ts` treats the two spellings as equal **only** where the demo's value is a bare colour, so a gradient, an image or a layered background is still compared literally and `.cs-gradient-*` cannot drift through this door. The VALUE is unchanged, so a genuine change of fill still fails                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Motion follows §8 (prototype v105)**                                                                  | D-348                 | The owner ruled that §8 overrides the pinned MOTION on `/content` and `/content/compose`; layout and visual pins stay. A post card lifts 2 px with a softer, larger shadow (MO14, `.bs-card-liftable`); the page's blocks enter as MO1 describes; menus, sheets and dialogs move as MO5–MO7 describe; reduced motion turns every item off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

---

## 4.2 Authorised deviation for the brand lockup (every route)

Recorded under rule 9. The lockup appears in the shell rail, the Control Center
and the auth card, so this deviation is platform-wide rather than per route.

| Deviation                                                    | Authority     | Reason                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------ | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The demo's CSS mark becomes the OFFICIAL BrandSpace logo** | Owner, PR #32 | The demo draws `.brand-mark` as an ink square with `border-radius: 11px` around a 15px/850 letter "B" — a placeholder standing in for a logo the prototype did not have. The product ships the real one. This is the one case where the demo is NOT the authority: a prototype's placeholder cannot outrank the company's actual mark |

**What is unchanged, and is still asserted.** The logo occupies the demo's slot
exactly — 34×34 inside `.brand { gap: 10px }` — and its artwork cuts the same
silhouette: the corner radius is 261.09 of an 877.07 viewBox, which renders at
~10.1px against the demo's 11px. The rhythm of the lockup is the demo's.

**What stopped being meaningful.** `border-radius`, `font-size` and
`font-weight` described a container that drew a square and typeset a letter. The
container now holds artwork: no radius, no background, no text. `tests/e2e/
design-system.spec.ts` → "the brand lockup" asserted all three and was updated
to the contract above — geometry, the artwork filling its slot, `flex-shrink: 0`,
the official black/white two-tone, and `aria-hidden` on both the span and the
SVG so the wordmark alone carries the accessible name.

**The artwork's `#000000` and `#FFFFFF` are not component colour literals.**
`CLAUDE.md` §4 forbids colour literals in components because a component must
take its colours from the design system. These are inside the logo's own `path`
fills — the mark's identity, fixed by the brand and not a token the platform may
re-theme. Routing them through tokens would let a palette change silently
repaint the company's logo.

---

## 4.3 D-468 batch 1 — the shell and Home: every difference from the prototype

The shell (`Main.dc.html` lines 79–191 and 1483) and Home (lines 192–328, logic 2172–4509) are
PORTED: `packages/ui/src/prototype.css`, `customer-shell.tsx`, `prototype-rail.tsx`,
`prototype-icons.tsx`, `prototype-hero-canvas.tsx`, `apps/dashboard/src/components/workspace-shell.tsx`
and `apps/dashboard/src/app/[locale]/overview/page.tsx`. Inter and Cairo are self-hosted
(`@fontsource`) because the CSP refuses Google Fonts; the prototype's colours and type steps are
named once as `--bsp-*` tokens with its exact values. The prototype has no `box-sizing` reset, so its
`section`/`div` sizes are content-box and are ported as content-box. Every difference that remains:

**(a) Recorded owner decisions that keep the repo's behaviour.**

- Search (`⌘K`) is not drawn: there is no search feature (Q6, D-276). Deferred by owner decision
  D-485 (2026-10-07): not a gap.
- "Switch business" stays in the account menu for a member with more than one business (D-302).
- Arabic copy is the product's formal Arabic (owner answer to D-468, 3a). The prototype's Egyptian
  strings are collected in `apps/dashboard/src/i18n/ar-eg.ts`; batch 1 left them unwired, and D-470
  wires them for Egyptian workspaces (§4.4).
- P6-14 (every Arabic dictionary value is Arabic): the logotype "BrandSpace", the language square's
  letters and the language names are rendered as locale data, not dictionary entries — no visual
  difference results.

- Entrance motion follows MO1 (D-349): Home's figures rise as the prototype's `.kpi` do on an
  in-app page change, and are simply present on a full page load, like every other entrance in
  the product.

**(b) Moved to post-launch by the owner — prototype elements left out.**

- "View as" (role preview) in the account menu and the role-preview banner — **cancelled, out of
  the plan (D-486, 2026-10-07)**, no longer post-launch.
- The phone layout: below 768px the product keeps its existing drawer and full-window layout.
  The Copilot is part of it: below 768px it is a control at the end of the header's action row, as
  the product had it, and no floating button covers the page (owner approval, 2026-10-04, after
  the floating button covered the calendar's Undo on a phone). From 768px up it is the prototype's
  floating button, unchanged.

**(c) States the prototype does not draw — built in its visual language.**

- A member without analytics reads "hidden" in the performance card and figures, never a fake value.
- Home with no brand, error and permission states keep the product's existing state screens.
- Windows narrower than the prototype's 1440px artboard: below 1340px the hero's floating cards sit
  in a row under its copy instead of over it, and below 1100px the four figures pair up and the
  side-by-side rows stack — sizes, surfaces and order unchanged, nothing cut off.
- **Interim:** "AI Creative Studio" (Create) and "Marketing Intelligence" (Improve) stay on the rail as
  prototype rail items until the prototype screens that absorb them (Media's Generate, Performance's
  Insights) are ported in batches 3 and 4; without them a member who may open either could lose the
  only general way in. Confirmed by the owner (D-470, 2026-10-04): they stay until those screens are
  ported, then come off.

**Accessibility findings in the prototype itself (listed, per D-468).** Three of its text colours fail
WCAG 2.2 AA contrast for the small text they set, and the product's axe suites require zero
violations: the quiet grey `#8a8a92` (3.43:1 on white — menu headings, counts, notes), the rail's
group and eyebrow grey `#7a7a82` (3.97:1 on the rail) and the "waiting for you" amber `#b86e00`
(3.99:1). Each is replaced by the prototype's own nearest passing colour — its secondary grey
`#6a6a72` and its warning-status ink `#8a6b00`. Keeping the prototype's values would need the axe
suites to exempt `color-contrast`. **Owner decision (D-470, 2026-10-04): the three darker
replacements stay, and colour contrast is not exempted from the tests.**

**Left out because the data or feature does not exist.**

- "Take the tour" and "My profile" in the account menu.
- The setup checklist's "Not needed" / hide control (no per-person flag exists).
- The credits figure's "of N · resets D" line and bar are shown only when the workspace has a plan
  allowance and a reset date; otherwise the line is empty rather than invented.
- The Notes and notification popovers keep their current panels until batch 4 (Notifications).

**Carried to later batches (owner decisions, 2026-10-04).**

- **Batch 4 (Brand Brain):** the review inbox's "Edit, then accept" `<summary>`
  (`apps/dashboard/src/app/[locale]/brand-brain/review-inbox.tsx`) is 14.4px tall at 9px text and
  fails WCAG 2.5.8 target size on a phone whenever a fact waits for review. Give it a 24px minimum
  target height when Brand Brain is ported. Not in batch 1, which does not touch that screen.
- **Batches 3 and 4:** remove the interim AI Creative Studio and Marketing Intelligence rail entries
  once Media's Generate and Performance's Insights are ported.

**Proven** by `tests/e2e/prototype-parity.spec.ts` (opt-in, `BRANDSPACE_PARITY=1`: side-by-side
1440×900 screenshots, prototype and product, English and Arabic, the prototype served the same local
fonts) and `tests/unit/d468-home-prototype.test.ts` (the prototype's `kfmt`, `delta`, `spark` and
`VA_meKind`, and the unwired Egyptian layer).

## 4.4 D-470 — the interface Arabic follows the workspace's country (RETIRED by D-474)

> **Retired in round 4, Step 6 (D-474).** There is one Arabic for every country: an Egyptian
> workspace reads the same formal `ar` as every other. `apps/dashboard/src/i18n/ar-eg.ts` is
> deleted, `messageLocaleFor` takes only the route locale, and no runtime path can select another
> dictionary (`tests/unit/d470-message-locale.test.ts`, `tests/e2e/d470-egyptian-arabic.spec.ts`).
> The prototype's Arabic wording is an allowed difference; its Arabic layout is ported. The text
> below is kept as the record of what D-470 built.

Approved by the owner on 2026-10-04 (D-470), from the batch 1 design note.

- **Where the country comes from.** `Workspace.country`, mapped onto the workspace context that
  `listWorkspaces` already loads for every page (`CustomerWorkspaceContext.country`) — one more field
  on a row already read, no extra query, no schema change.
- **Which words.** `messageLocaleFor(routeLocale, country)`: `en` on the English route; on the Arabic
  route `ar-EG` for Egypt and `ar` (formal) for every other country. `requireWorkspace` returns it as
  `session.messageLocale`. `dictionaryFor('ar-EG')` is formal Arabic with `apps/dashboard/src/i18n/ar-eg.ts`
  laid over it key by key, so a key the layer lacks reads the formal string.
- **How screens read it.** A page passes `session.messageLocale` to `translator` / `optionalMessage`
  and keeps the route locale for links, `dir` and number and date formatting. The shared server
  components (the shell, the "no access" page, the settings and billing tabs, the notes panel, the
  denial text) read the same value through `requestMessageLocale()`, recorded by `requireWorkspace`
  for the length of one server render. Client components that translate for themselves read it from
  the shell through `useMessageLocale()`. A unit guard fails any workspace page that translates with
  the route locale.
- **Server-rendered.** No flash, nothing decided in the browser. The route stays `/ar`; `dir` and the
  document's `<html lang>` are unchanged. The shell's root carries `lang="ar-EG"` in an Egyptian
  workspace, so assistive technology reads the dialect.
- **Formal Arabic where there is no workspace.** Sign-in, sign-up, verification, reset, the workspace
  chooser, the first onboarding step, errors outside the shell and the sign-in emails
  (`packages/auth/src/email-templates.ts`) have no country and stay formal.
- **Not changed.** The design note proposed `<html lang="ar">` in place of `ar-SA`. The tag is shared
  by all three apps and existing suites read it, so it stays `ar-SA` and the dialect is carried on the
  shell's root instead; changing the document tag remains open for the owner.
- **Proven** by `tests/unit/d470-message-locale.test.ts` (country → words, per-key fallback, the
  Egyptian dictionary's key set, the page guard) and `tests/e2e/d470-egyptian-arabic.spec.ts` (an
  Egyptian and a Saudi workspace on the same `/ar` route; formal Arabic before a workspace exists).
- Egyptian strings keep being collected in `ar-eg.ts` for every screen this PR ports.

## 4.5 D-468 batches 2–6 — every difference from the prototype, screen by screen

One pull request (D-470), one commit per screen. Each screen is ported from `Main.dc.html` (or
`Auth.dc.html`) into its own `§3-…` section of `packages/ui/src/prototype.css` and wired to the
product's existing data, permissions and actions. The rules of §4.3 carry over unchanged: entrances
follow MO1 (D-349); below 768px the product keeps its phone layout (D-468 (b)); colours that fail
WCAG 2.2 AA take the prototype's nearest passing colour (D-470); Arabic is formal, with every
differing prototype string collected in `ar-eg.ts` and read by Egyptian workspaces (§4.4).

### Calendar (`Main.dc.html` lines 599–660)

Ported: the head row (previous, next, the month — "· week N" in the week view —, Today when away
from the current month, the channel chips, the Month / Week / Agenda switch with its sliding pill),
the month card of `.cal` days with the number badge, "Today", ★ moments, the hover "+" and the
`.calchip` posts (status bar, picture, title, channel marks, time), the post's glass popover (picture,
title, status, meta, two lines of caption; Edit or Open, Move to another day, Duplicate), an empty
day's popover (+ New post on this day, Drafts without a date), the move banner, the week view's
cards, the agenda list, the legend and its hint. Only the weeks the month reaches are drawn.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-290: the post drawer stays — preview, facts, readiness, approval, notes, reschedule, request
  approval, take off the calendar — opened from the popover's "Details" (a control the prototype does
  not have) and from a week card or an agenda row (which in the prototype open the editor).
- D-290: the brand, campaign and status filters, the zone and quota notes, the gap line and the
  Unscheduled tray stay, drawn in the prototype's language (chips, `.xcard`, its rows).
- B7 / D-290: "Drafts without a date" opens the scheduling dialog for that day — a slot needs a time,
  which the prototype's one-click placement does not ask for. "+ New post on this day" and the day's
  "+" open the Studio dated, as the prototype's do.
- §8.2 / D-353: moving keeps the pointer drag, its label, its Undo and the phone's drop strip; the
  prototype's Move goes through the same move action.
- P6-14: channel names are the product's translated names in Arabic ("إنستغرام"); the prototype
  writes them in Latin.
- The product's Schedule button ("Add to calendar") sits after the switch: the prototype schedules
  only from the Studio.

**(b) Post-launch — left out.** The phone layout: below 768px the product's agenda stays.

**(c) States the prototype does not draw.** A member who may not schedule has no drop targets, no
Move and no hint; one who may not create has no "+" and no Duplicate. More channels than the
prototype's three wrap the head row. A long list of undated drafts scrolls inside the day's popover.

**Accessibility findings.** The day numbers of past days (`#9a9aa2`, 2.6:1) and of days outside the
month (`#c4c4cb`, 1.7:1), the weekday heads and popover headings (`#7a7a82`), the empty notes and the
hint (`#8a8a92`) take `#6a6a72`. The ★ moment is 17px tall in the prototype, under WCAG 2.5.8's 24px
target; it keeps its look and gains the height. The day's "+" also shows on keyboard focus.

**Left out — no data or feature.** "On hold" (a post held by a paused campaign) is not in the
calendar's data, so its legend entry and its pause mark are not drawn.

### Posts — the content library (`Main.dc.html` lines 538–566)

Ported: the status tabs as the prototype's `.seg` with counts (red when posts failed), the channel
chips and "+ New post", "From your strategy" with its ideas, the four-across grid of `.card lift`
posts (picture, title and status pill, meta, the purple campaign chip, the one button and the "…"
menu), the glass "…" menu in the prototype's order with its campaign sub-list (✓, Back) and its
inline two-step archive ("Archive", then "Sure? Archive"), and the empty card.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-282: the library is media-first — a post's real first picture, a video tile, and a text-only
  post's own words on the lavender card — rather than the prototype's sample artwork and overlay
  headline. Its search, brand, campaign, format and language filters and the grid / list switch stay,
  drawn as the calendar's chip selects and the prototype's `.seg`; the list view is the agenda's rows.
- The status tabs are the product's lifecycle states (Draft, In review, Changes requested, Approved,
  Scheduled, Publishing, Published, Failed, Archived — each when it has posts), not the prototype's six.
- B8 / Q21: the menu keeps the product's Request approval, Schedule, Move… (its date-and-time
  dialog), Unschedule, Restore and View on, each only when the permission and state allow; its first
  item is the prototype's Edit / Open. A member offered nothing beyond opening gets no menu.
- The card's one button follows the prototype's `kinds` (Continue, Review, Edit, Results, Retry,
  Restore) for a member the destination admits; anyone else gets Open. An approved post, a state the
  prototype does not have, offers Schedule.
- "From your strategy" lists the product's ideas, each with its own verb ("Create a post for it",
  "See the evidence"), not the prototype's single "Make it".

**(c) States the prototype does not draw.** Three cards a row below 1100px and two below 900px; on
a phone the product's card grid stays and the tabs scroll in their own track. A workspace with more
campaigns than fit scrolls the "…" menu inside itself.

**Left out — no data or feature.** The card's "Retry" opens the Publishing log, where the failed
post's retry is: retrying needs the publish job, which a library card does not carry.

### Studio — the post editor (`Main.dc.html` lines 329–537)

Ported: the banner for the post being edited (its picture, "Editing", status, title and what that
status means here, with the ways on, on the prototype's per-state backgrounds); the settings card's
twelve-column grid (Format, "Post to", the publish time with its glass popover, Campaign); the editor
card with its Words / Design tabs and sliding pill beside the 380px preview card with its channel
tabs; the caption field, its count, the AI edit chips and their cost line; the hashtag block (count,
the tags as removable chips, the field); the changed-fact warning (`capFix`: area, old → new, Rewrite,
Keep as is) and the "Used N Brand Brain facts" line with its list (`bbUse`); "Will it land right?" —
one card per channel with its status and its caption, hashtags and media rows; and the sticky bar
(status, saved, the next step). A new post is the same frame: the settings card (Format as the
prototype's segmented switch, "Post to" chips), the brief in the editor card, the preview card, and
the bar with Estimate, Save without AI and Write the draft.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-277 §20–§22 / D-284: every channel keeps its own version of the post — the "Post to" chips are
  the tabs that choose the version being edited (the prototype's chips add or remove a channel, which
  a written post cannot), and the preview card's tabs follow the same choice.
- §27: there is no autosave. The bar's Save is the version's save (it submits that version's form),
  and the saved line says "Saved 5 min ago" or "Unsaved changes" rather than the prototype's
  "saves as you type".
- D-288 / Q10: the next step follows the brand's approval policy — Send for review (with the reviewer
  picker in the prototype's reviewer chip) and, where approval is not needed or has been given,
  Schedule. Changes requested is answered from the banner (reply, reviewer, resend).
- B9 / F2: the publish-time popover holds the product's date and time, posted to the calendar's
  schedule action, offered exactly where Schedule is; the prototype's "Best time automatically" and
  "Right after approval" modes and its suggested times are not features of the product.
- D-285 / §23–§25: the Design tab is the product's media slides (order, cover, replace, remove, slide
  headlines) and media drawer (library, upload, Generate with AI). The prototype's source tiles,
  brand-template panel and slide strip are not drawn.
- AC-27.4: the preview is the product's `SocialPostPreview` — the post's real media, carousel paging
  and format — with "Compare previews"; the prototype's hand-drawn Instagram, Facebook, TikTok and
  LinkedIn frames are not.
- D-224 / Q18: a new post's controls stay the product's — template, language, goal (with the
  recommended goal and "Stop using" defaults), campaign — as fields of the settings card.

**(b) Post-launch — left out.** The phone layout: below 768px the cards stack in one column, the
settings one field to a row, and the bar wraps.

**(c) States the prototype does not draw.** A failed post's ways on (Reschedule, Make a new copy), a
published post's read-only note, the in-review, approved and scheduled warnings, an image carried
from the Creative Studio, and a changes request — all in the banner. The product's validation in
words, each with its fix (Shorten with AI, Choose media), and an expired channel's explanation sit in
that channel's check card. Restore, Save as template and Archive (asked first) sit under the checks.
The format of a written post is shown, not offered: it is chosen when the post is written. More
formats than the prototype's four wrap the switch. Below 1100px the editor and preview cards stack and
the bar wraps; the bar keeps its end clear for the shell's floating Copilot, which stands where the
prototype's bar has its own Copilot button.

**Accessibility findings.** The tag's ✕ (`#8a6ad8`, 3.6:1 on `#f6f3ff`) takes the tag's purple ink
and a 24px target; the popover note, the empty notes and the fact areas (`#8a8a92`) take `#6a6a72`.
The Words / Design switch is a group of pressed buttons rather than the prototype's `role="tab"` with
`aria-pressed`, which is not a valid pairing.

**Left out — no data or feature.** The brief's "Or start from" ideas and "Write caption with AI" on a
written post (AI edits are the chips; a new post is written from the brief), the content pillar
("auto-picked"), the hashtag suggestion groups and "Other ideas", "After publishing, BrandSpace opens
the live post and checks…" (no such check exists), and "Open approvals". The product's own lifecycle
path ("Where this post stands") and "Back to the library" link are not drawn: the prototype states
the status as the bar's pill and leaves navigation to the rail. Built since this list was first
written, and no longer left out (corrected in PR D): the size label and the notes count in the
preview card, the bar's second "When" chip, the Copilot button, and "Safe zones" on a 9:16 preview
(S38, D-500 — drawn only where configuration gives the platform's bands).

### Approvals (`Main.dc.html` lines 567–598)

Ported: the 330px list card with the "Waiting for me" / "Sent by me" switch (its sliding pill and the
waiting count), the queue's rows (52px picture, title, who sent it and when; the chosen row lavender)
and the sent rows with Withdraw, beside the review card — the post as it will look, its title and
facts (channels, who sent it), the note, and Approve, Request changes and Reject. A queue opens on its
first review, as the prototype's does.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-288 / AC-29.1: the review shows the product's `SocialPostPreview` for every channel version, the
  captions and the media under review, and the post's notes thread — not the prototype's single
  sample picture.
- B5: a reason is required to request changes (the field is required; Approve and Reject skip it),
  and the verdict is the product's Approve — approving does not schedule the post, so the prototype's
  "Approve & schedule" and its hint ("Approving schedules the post…") are not used.
- D-122 / D-126: a review the reader may not decide (self-approval forbidden by the policy it was
  opened under) says so on its row and offers no verdict.
- A8: the approval rules live in Settings → Approvals; the queue keeps its pointer there for
  `approvals.policy.manage`.

**(b) Post-launch — left out.** The phone layout: below 768px the list and the review stack.

**(c) States the prototype does not draw.** A member who may not review (the queue explains why), an
empty "Sent by me" with the way to the drafts, who a review is assigned to, who decided a sent one
and why, and "Open in Studio". Below 1280px the review's two columns stack; below 1024px the list
and the review do.

**Left out — no data or feature.** The rows' real pictures (a queue row carries no media; the
product's abstract art stands in, as on the calendar). The requested time and the campaign rows of the
review's facts are built (batch 7 PR C) and no longer left out (corrected in PR D).

### Campaigns (`Main.dc.html` lines 1159–1236)

Ported, the list: the lavender-to-yellow hero (running · planned · ended, what ends or starts next,
"+ New campaign", the stat tiles), the status switch with counts, and the two-across cards — the
posts' pictures with "+N", the status chip and its dot, "No posts yet", the name, dates, channel marks
and objective, what has been published with its bar, the next post, and Open. The room: "← All
campaigns" and the head card (name and status, the facts line, what has been published with its bar,
Edit, Start now, + New post), and the brief as the prototype's notes block.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-289: the room keeps its tabs — Overview, Content, Calendar, Assets, Performance and Activity —
  under the head, with their contents unchanged; the prototype's goal and linked-strategy cards and its
  post results table are not drawn above them.
- D-341: the hero's "Best campaign" tile is the product's (engagement over impressions, pooled, for a
  reader with `analytics.read`; "—" and "No campaign has published yet" otherwise).
- The switch lists the product's statuses that have campaigns (Draft, Planned, Active, Paused,
  Completed, Archived), not the prototype's four.

**(b) Post-launch — left out.** The phone layout: below 768px the hero and the cards are one column.

**(c) States the prototype does not draw.** A workspace with no brand (create one), no campaigns
(create one), and a campaign whose stored channel has no translated name (named by its key).

**Accessibility findings.** The switch's counts (`#7a7a82`), the ratio line and "No posts yet"
(`#8a8a92`) take `#6a6a72`.

**Left out — no data or feature.** The goal row on the cards and in the room (a campaign has no KPI
target), "Posts on hold" and the paused overlay (holding a paused campaign's posts is not in the
data), Pause / Resume on a card (pausing is the campaign's edit form), "Add an existing post" in the
room (the Posts menu files a post under a campaign), and the paused banner.

### Media — the library and its Generate tab (`Main.dc.html` lines 1237–1284)

Ported: the head row (the Library / Generate switch with its sliding pill, the kind chips, Upload), the
storage card (the figure against the plan's limit, its percentage and bar), the six-across file cards
(the picture, the AI pill, the name and Use), and the empty card with Upload and Generate. The Generate
tab is the Creative Studio drawn as the prototype's: the description, the format switch, what the image
draws on, Generate with its cost, and the result card (the picture in its own format, Use in post,
Generate again) with the dashed empty state. The interim "AI Creative Studio" rail entry is gone (owner
decision, batches 2–6); the top bar's Create menu and the Generate tab open it.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-287 / D-305: the library keeps its views (All, AI generated, Rights expiring, …), search, sort,
  status and tag filters, folders and breadcrumbs, bulk actions, the detail drawer with versions and
  the brand kit card, in the prototype's chips and cards. The head row carries the prototype's four
  chips (All, Photos, Video, AI); every other kind and view, search, status, tag and sort sit one press
  away under **Filters** (open by itself whenever one of them is in use), and the bulk bar appears once
  a file is ticked.
- AC-28: Generate keeps the quote before spending, one idempotency key per attempt, the scan step, the
  "made by AI" label, "Open in library" and the other sizes as their own generations (Adapt).

**(b) Post-launch — left out.** The phone layout: below 768px two files across and one column.

**(c) States the prototype does not draw.** Every file's state with its word (uploading, processing,
failed, quarantined, archived), its kind, size and dimensions, its badges (shared, rights expiring or
expired) and where it is used, under the prototype's foot. Four files across below 1200px. A failed
generation and the scan in progress.

**Accessibility findings.** The storage notes (`#8a8a92`) take `#6a6a72`.

**Left out — no data or feature.** The storage bar's categories and their legend (storage is one
figure), "Big files" and "Plan →", a video's duration on its card (not in the card's data), and the
generated example picture.

### Brand Brain (`Main.dc.html` lines 757–926, and the orb's `makeOrb`)

Ported: the four tabs in the prototype's segmented switch (Knowledge, Look & voice, Sources, Talk with
the brand); the hero card — the orb in its 450px column with its hint, beside the count, the lead and
the actions; "What's missing" with its question chips; the To review banner with "Accept the confident
ones" (its card lists what it will accept) and "Review one by one" (the review card: where the fact
goes, its confidence pill, the fact in large type, what was found in the source, old and new side by
side, Accept · Edit · Reject · Later, and "All reviewed" when the queue is empty); the ten area cards
four across; an open area IN PLACE of the grid ("← All areas", the head card with its key questions,
Approved facts beside Waiting for your review); Look & voice as the prototype's cards (Logo, Colours,
Voice and the fonts full width); Sources as the upload card and the list (type badge, name over meta,
"n · Facts", Read again, Remove with the prototype's inline confirmation); and the chat card (the small
orb, "Brand Brain", what it answers from, the log, suggestions, the mode switch with its glyphs, the
input and Send, the note). The orb is a transcription of the prototype's canvas orb — its particle
counts, scale, rotation, links, flares, pointer repulsion, no hole, and the six nodes on its ellipse —
replacing the `brand-brain-native` orb.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-357: the hero counts key questions — "answered n of m", the number in the prototype's 52px figure —
  not "areas complete out of 10", and there is no progress bar; an area's state and its card's count
  come from its key questions too, and a node's line is that area's "n of m".
- D-294: under the count, what BrandSpace understands, the four layers, the facts and sources; the
  brand's name is the page's eyebrow (as on the prototype).
- D-298 and the Copilot: "Ask about this brand" (the scoped Copilot) and "Brand profile" beside "Ask the
  brand" and "Upload files".
- D1: the Knowledge tab carries the number waiting for review; the tabs stay a keyboard tablist.
- D-91 / D-86: the six nodes are real buttons placed on the prototype's ellipse each frame (so a keyboard
  can open an area and a file can be dropped on one); reduced motion draws the prototype's `draw(0)`.
- D-65 / D4: one review queue; a candidate that precedence refuses offers Reject and "Edit fact", with
  the precedence note; the card names its source and its place in the queue, and an analytics
  learning its evidence. "Edit" opens both languages of the title and the body.
- D6 / D7: a fact's "valid until", its layer and authority, provenance and uses; adding a fact names
  its key and both languages, and without review rights is sent for review; the chat keeps Add, Edit,
  Remove (with Undo) and Attach.
- CLAUDE.md §2.5: "Upload files" and a file dropped on the orb place the file on the Sources form to be
  confirmed — nothing uploads silently; Remove asks Keep its facts / Drop its facts.

**(b) Post-launch — left out.** Website reading ("Read my website" and the site card). The phone layout:
below 768px the areas two across and everything else one column.

**(c) States the prototype does not draw.** An empty brain, a member who may not review ("waiting for
reviewers"), a document being read or failed, an upload in flight, a chat that cannot answer from
approved knowledge, chat errors, a fact that has expired.

**Accessibility findings.** The quiet greys (`#8a8a92`) take `#6a6a72`. "Edit, then accept" was a
`<summary>` under 24px; it is now the prototype's Edit button (40px), which also meets the owner's 24px
minimum.

**Left out — no data or feature.** "Suggest from sources" on an area, a fact's version history and
restore, the archived-facts list, the Look tab's templates card (Colours takes its column), the logo
"Replace" tiles, the chat's inline teach / fix cards (the product's modes do this), and a per-fact
"used by" from a chat answer.

### Performance (`Main.dc.html` lines 661–756)

Ported: the head row (Numbers · Insights with its count, the 7 / 28 / 90-day switch, the comparison chip,
Export), the sources strip, the four headline figures as the prototype's KPI cards (label, figure,
delta in green or red, the spark line, "vs the previous period"), the day-by-day chart on the
prototype's 900×230 geometry (grid, axis labels and their thinning, the line, its end value), By
channel (name, figure, share, the bar in the channel's colour), the Posts table, and the Insights tab
as the prototype's two-column cards (glyph, state, what the finding is, where it rests, Open and Save as
learning). All three are links, so the view, the period and the comparison are in the address. The
interim "Marketing Intelligence" rail entry is gone (owner decision, batches 2–6); a finding opens from
its Insights card, and the page highlights Performance.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-293: the story — what changed, why it might matter, what to try — stays first, as three of the
  prototype's cards, with Explain and "Give to Copilot".
- The product's own headline figures (impressions, reach, engagements, engagement rate) and its one
  ranked figure on the Posts table (engagements); every figure that has no value says why (the six
  reasons), never a zero; the mock-data and stale banners; "Repeat it" opens the Studio from that post.
- D-351 (MO11, MO12): the headline figures count up to the exact server value, the day-by-day line
  draws in with its end value after it, and the channel bars grow from their start edge.
- D11: Save as learning on a finding, and its pending / saved state. It and Explain (asking why the
  period moved) sit on the Insights tab with the findings, and both return to it.

**(b) Post-launch — left out.** The phone layout: below 768px one column, the post table without its
action column.

**(c) States the prototype does not draw.** No brand chosen, no figures yet (the chart's reason), no
findings, a finding saved as a learning, an explanation that failed.

**Accessibility findings.** The quiet greys (`#8a8a92`) take `#6a6a72`. The chart keeps its data table
for assistive technology (visually hidden), as every chart in the product does.

**Left out — no data or feature.** The channel filter chips and the "not connected" card (figures are
not split per channel on this screen), the hover day card and the published-post dots on the chart, the
PDF report and the weekly email in Export (CSV only), By strategy pillar, Best time to post, the link
clicks card, the Campaigns card, the strategy goal card, the Posts table's Channel, Reach, Saves and
Clicks columns, and a post's picture (a neutral tile stands in). Below 1,000 the chart's grid steps by a
quarter of its maximum (the prototype's smallest step, 500, would flatten a young account's line), and a
day with no reading is a gap in the line, never a zero.

### Copilot (`Main.dc.html` lines 1493–1525)

Ported: the floating panel — 380px wide, up to 580px tall, the glass card at the bottom inline end in
the floating button's place (the button steps aside while it is open), entering from its corner
(`bsPanel`, 340 ms); its head (the 34px spark tile, "Copilot" and what it is attached to, the close
chevron); the conversation as the prototype's bubbles (yours dark, the Copilot's grey, 16px corners);
the plan as the prototype's lavender-edged card; the foot under its rule with the suggestion chips and
the grey field beside the purple send button. Outside a click, Escape and the close button close it, and
focus returns to the control that opened it.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-277 §37 / D-304: the panel carries the product's one conversation component, with its plan →
  confirm → undo ceremony, its context line (brand, screen, object) and its inspection results; nothing
  runs from here that the full Copilot screen would not run, and nothing without the same confirmation.
- "Open full Copilot" stays in the head, and the control is still the link to the full screen (a
  modified click or no script follows it).
- D-294: "Give to Copilot" and "Ask about this Brand" open this panel with the request already in it.

**(b) Post-launch — left out.** The phone layout: below 768px the panel fills the screen less a 12px
margin.

**(c) States the prototype does not draw.** No brand chosen, a refusal (in words, never a code), credits
too low, a plan that expired, a result and its undo, an undo that was refused.

**Accessibility findings.** The speaker's name on each bubble, the field's label and the send button's
word stay for assistive technology (visually hidden), as the prototype shows only the bubbles, the field
and the arrow.

**Left out — no data or feature.** The credit pill in the head (the panel has no balance to read), and
the prototype's action button under an answer ("Open the Studio →"): the product's answers carry their
own links inside the plan.

### Notifications (`Main.dc.html` lines 162–170)

Ported: the bell's popover — 340px, the glass card 10px under the bell at its inline end, 18px corners;
the head (title and Dismiss under a rule); the rows (an 8px dot, purple while unread, the title at 13px /
700, the meta line at 12px), the unread row's lavender ground; and the "See all" foot in purple on its
light band. It opens and closes from the bell, Escape or an outside click, and returns focus to the bell.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-297: the three tabs — All, Mentions, Approvals — as the prototype's segmented control above the rows.
- Each row opens the exact place it is about; a note's excerpt is quoted under its title; unread is a
  word in the meta line as well as the dot (never colour alone). The bell is still the link to the full
  Notifications screen (a modified click or no script follows it).

**(b) Post-launch — left out.** The phone layout: below 768px the popover spans the screen less 16px.

**(c) States the prototype does not draw.** Loading, a feed that failed to load, and an empty tab.

**Accessibility findings.** The meta grey (`#8a8a92`) takes `#6a6a72`. The glass is drawn at `.94` white, not
`.62`: at `.62` the page behind (Home's hero heading) showed through the feed's text and failed contrast.

**Left out — no data or feature.** The unread count badge on the bell (the top bar is drawn before the
feed is read, and it is not read on every page), and "Mark all as read" (no such action exists).

### Automations (`Main.dc.html` lines 1304–1334, the rule builder at 1556–1569)

Ported: the head row (Rules · Run history and "New rule"); the requests waiting for an OK as the
prototype's amber card, Skip and Approve on each; the rules as one card of rows (the ↻ tile, the event →
the action, the meta line with its "Asks first" and "Uses credits" pills, the on / off pill, the switch
and the ⋯ menu with Edit and Delete); the "Suggested rules" row and the notes under the card, with the
link to Settings → Notifications; Run history as the prototype's Activity card (when, what, which rule,
the outcome's pill); and the rule builder as the prototype's 640px dialog — "1 · When" and "3 · Then" as
two-column grids of choices, "2 · Only if", each choice's settings under the lavender edge, the rule
read back in the gradient box, Cancel and Save. Both tabs and the dialog are addresses (`?view=runs`,
`?new=1`, `?edit=<rule>`), so they work without script; with script, Escape, the veil and ✕ close the
dialog and focus stays inside it while it is open.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- Phase 2B-3 (R4-1, PR 1–6): the builder is still built from the engine's closed registry — only the
  actions a trigger supports, only the condition fields it produces, each field's own operators and
  value control, a trigger whose thresholds are not set shown but not choosable, nothing preselected
  on a new rule, the browser's "choose one" in the page's language, a saved value no longer offered
  kept as "No longer available", an older automation captioned, the AI cap said on its rule.
- A rule keeps its name (and, when edited, its description); its brand is chosen on a new rule and
  fixed on an edited one, as are its event and action.
- B12: the requests waiting for an OK show only actions this person can decide; "Confirm publish"
  stays the publish's own words; Run history names who approved or skipped and who a request waits
  for.
- P6-12: Delete still asks twice.
- D-277 §39 / D-296: the suggested row is "Automate by asking", which hands the Copilot an example;
  its notes say a Copilot-prepared rule starts off and a publish always asks first.

**(b) Post-launch — left out.** The phone layout: below 768px the rows wrap and the builder is one
column.

**(c) States the prototype does not draw.** No rules, no runs, a refused save (the error banner), a
waiting request this person cannot decide, a failed or blocked run with its reason in words, ideas
drafted by a run (with the link to them), the conditions of a Copilot-written rule kept as they are.

**Accessibility findings.** The quiet greys (`#8a8a92`) take `#6a6a72`. The choices are radio buttons
(one tab stop per group, arrow keys between choices) with a visible focus ring on the tile. The switch
and the ⋯ button are named with the rule.

**Left out — no data or feature.** A rule's "Listens to …" line and its run count, each event's
"Listens to …" sub-line in the builder, the suggested-rule templates (the product has none; the
Copilot builds one from words instead), Duplicate in the ⋯ menu, the monthly cap chips (the cap is the
plan's, set in the Control Center), the cost and "asks how" sentences in the read-back, and the hours
left on a waiting request.

### Team (`Main.dc.html` lines 1381–1402)

Ported: the team as the prototype's card of rows — the head row with the count and "+ Invite", then a
row per member (the rounded tile, the name at 14px / 700 over a 12px line, the role pill, "Manage →") —
and a member opened on their own page at `?member=<membership>`: "← Team", the member's card (a 48px
tile, the name at 19px / 800, who they are), the owner's lock card, the role as the prototype's chips and
brand access in its own card.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- Each role chip is the existing role change, posted; brand access keeps its all-or-some choice and its
  save; Remove stays (on the member's page); the last owner still cannot be removed, and says so.
- The pending invitations (resend, revoke) and the invite form (email, role, brand access) stay, as a
  second card in the same rows and fields.
- A member's line carries their email, their brand access and when they joined (D-277 §45).

**(b) Post-launch — left out.** "View as" (cancelled, D-486), and the phone layout: below 768px the product's
record lists stay, with their actions in each row.

**(c) States the prototype does not draw.** No invitations, more invitations than shown, an invitation
revoked or expired, a member not yet active, an error from a refused change, the invite form not
offered (said, with who can).

**Accessibility findings.** The quiet greys take `#6a6a72`.

**Left out — no data or feature.** The seat count (the plan's seats are not read here; the count of
people stands in), per-member permission switches and the "customised" pill (permissions are the
role's), a role's one-line description, the audit note and the member page's save bar (each change is
saved by its own button).

### Settings (`Main.dc.html` lines 1336–1489)

Ported: the Settings column — 210px, the prototype's five groups (Workspace · People · Publishing ·
AI & billing · Security) under their small capitalised labels, each row the rail's `.nav` item, the
current one dark — beside the section; and, in every section, the prototype's parts: cards at radius 24
with the faint shadow, fields (`#e4e4e8` edge, radius 12, `9px 12px`, 14px), labels as `.lbl`, a card's
heading as `.sech`, switches as the prototype's `.tgl` rows (label and line, the switch at the end), and
the save bar — dark with a yellow dot while there are changes, glass with a green dot once saved.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-277 §3/§44, D-298: Settings is the one home of workspace administration — Team, Roles &
  permissions, Activity, Connections and Billing & usage are rows of it; a member sees only the rows
  they can open, and the table that decides is the one the guard test pins.
- Each section keeps its own fields, saves and audit (A8–A10, G1–G3, D-117, D-330, D-331, P6-13); a
  section's name is the page heading.
- The product's rows the prototype does not list sit in the group the prototype would put them in:
  Roles & permissions under People, Activity under Security.

**(b) Post-launch — left out.** The phone layout: below 768px the section list is one card above the
section.

**(c) States the prototype does not draw.** A refused or saved change (the banners), the sections only
an owner can open, a member without a brand, the retention control, multi-factor setup and recovery
codes, connected-account errors, data export in progress, workspace deletion pending.

**Accessibility findings.** The group labels' `#8a8a92` takes `#6a6a72`. The switches stay native
checkboxes (keyboard, form posting and the 24px target unchanged).

**Left out — no data or feature.** The "unsaved" dot on a row in the column (a section's changes are its
own form's), the prototype's per-section one-line subtitles under a second heading, each section's
composition where the product's section has different content (General's combo boxes, Brands' gradient
tiles and "Add brand", the notification e-mail column, the AI dialect chips, the activity log inside
Security), which keep the product's controls in the prototype's parts.

### Plan & billing (`Main.dc.html` lines 1445–1463)

Ported: the plan and the credits side by side (1.2fr / 1fr cards at `padding: 20px 22px`): the plan's
name at 20px / 800 with its monthly price, the status and the renewal date, "Change plan"; the credits at
34px / 800 with what they are and a way to buy more; the plans and the credit packs as the prototype's
tiles (`border-radius: 16px; padding: 12px`, the current one marked); the invoices as rows (number,
date, amount, the status pill, View).

**(a) Recorded owner decisions that keep the repo's behaviour.**

- D-298: Billing & usage is one Settings row with two tabs (Billing, Usage).
- Prices are the configured plan prices in the workspace's currency, never converted; a plan with no
  price says why. "Current" means paid for, not merely assigned (a trial can still buy).
- D-196: credits are prepaid, with a hard stop and no debt; packs ask before charging.
- Downgrades are scheduled for the period end and can be withdrawn; the accounting export and the
  cancellation stay, each in its own card.

**(b) Post-launch — left out.** The phone layout: below 768px one column.

**(c) States the prototype does not draw.** No subscription, a trial, past due, suspended, a scheduled
cancellation (with Resume), a pending plan change, no invoices, no packs, a member without
`billing.manage` (said, with who can).

**Accessibility findings.** The quiet greys take `#6a6a72`.

**Left out — no data or feature.** The usage bars in the plan card (they are the Usage tab's), the
low-credit alert threshold, and a PDF button on each invoice (an invoice opens on its own page, which
has its printable document).

### Sign-in and onboarding (`Auth.dc.html`)

Ported: the entry screens' card (lines 39–117) — one 540px card on the purple / pink / yellow wash, the
logo and wordmark beside the 44px language button, the purple eyebrow pill naming the screen, the 42px
heading over its 15px line (sign-in's "Welcome back" and sign-up's "Start with BrandSpace" are the
prototype's), `.lb` labels, the 58px `#f4f4f5` fields, the 56px buttons (ink; purple for creating an
account), the links row and the "Secure sign-in · separate customer and platform sessions" line —
for sign-in, sign-up, "check your inbox", password reset (both steps), e-mail verification,
two-factor sign-in and setup, an invitation, choosing a workspace, no workspace and deletion pending;
and the setup wizard (lines 114–200) as the prototype's 900px card with its step bars (green done,
purple current, grey ahead), each step's 34px heading over its 14px line, and its fields.

**(a) Recorded owner decisions that keep the repo's behaviour.**

- One generic sign-in failure for every cause (docs/SECURITY.md §3); sign-up keeps its fields (name,
  e-mail, password with its rule, time zone) and the legal documents to accept, and says when sign-up is
  closed; reset links expire.
- D-303: "Step n of m · name" stays in words beside the bars, with "Finish later"; the wizard keeps
  its five steps (brand, teach, connect, goal, done) and saves as it goes.
- The wizard stays inside the signed-in shell in its focus mode (no rail), as the product's routing
  places it after the workspace exists.

**(b) Post-launch — left out.** The phone layout: below 768px the card fills the width and the bars wrap.

**(c) States the prototype does not draw.** Sign-up closed, a refused sign-in, a locked or unverified account, an
expired or used link, a two-factor challenge and recovery codes, an invitation for another address,
no workspace yet, a workspace pending deletion, each wizard step's errors and empty states.

**Accessibility findings.** The footer and quiet greys (`#8a8a92`, `#7a7a82`) take `#6a6a72`. The
progress stays a real progressbar for assistive technology (visually the bars).

**Left out — no data or feature.** The password "Show" button inside each password field, sign-in's
"No account yet? Create account" (sign-up can be closed; it is reached from the public site), the trial note on sign-up (the trial is the configured plan's, stated on Billing), "I opened the link" on the inbox screens (the e-mailed link does it), the
country combobox's search (the product's picker stays), the wizard's team-size chips, logo upload and
colour swatches in the brand step, the "read my website" option, and the first post ideas on the last
step.

## 5. How compliance is proven

Not by looking at a screenshot and forming an opinion:

- **Pinned checksums.** `tests/unit/ui-fidelity-manifest.test.ts` asserts the vendored snapshot still
  matches the SHA-256 values in §3, so the reference cannot drift silently.
- **Declaration-by-declaration diff.** The same suite extracts each selector's block from the snapshot
  and from `packages/ui/src/brand-brain.css` and compares them BOTH ways: a declaration the demo has
  and the port lost fails, and a declaration the port added that the demo never had fails too. The
  second direction is the one that matters — a `background` added AFTER the demo's
  `background: transparent` overrides it while leaving it present, which is exactly how Phase 5A's
  lavender container passed every check in the suite. Every permitted addition and omission is
  enumerated in that test with its reason.
- **DOM geometry assertions.** `tests/e2e/brand-brain-visual.spec.ts` measures the real rendered
  elements against the demo's own values — stage height, centre diameter, node diameter, hero column
  ratio — and fails on material drift.
- **DOM geometry, against the demo's own numbers.** `tests/e2e/brand-brain-visual.spec.ts` measures the
  rendered elements — stage height and background, centre diameter and fill, node diameter and shape,
  hero column ratio and padding, node and card counts, the chat's position inside the hero, the drawer's
  side in RTL — against values transcribed from the pinned snapshot. They are duplicated in the test
  rather than imported from the stylesheet on purpose: a test that reads its expectations from the thing
  under test asserts nothing. Each assertion names the Phase 5A defect it would have caught.
- **A deterministic fixture.** `tests/e2e/seed-visual.ts` provisions a workspace whose Brand Brain is
  RESET to a fixed state on every seed. The functional suites deliberately leave state behind, and a
  visual test pointed at their workspace would photograph a different page every run — which makes
  re-approving the baseline the only way to stay green, and that is the failure this section forbids.
  The test asserts the page against the numbers the seed recorded, so fixture drift fails as fixture
  drift.
- **Numerical screenshot comparison.** Playwright snapshot assertions against committed baselines, with
  motion reduced to a single static frame (D-86), the orb's canvas masked — its particle field is seeded
  randomly and its rotation comes from a frame timestamp, so it is the one genuinely non-deterministic
  thing on the page — and a 1% pixel-ratio tolerance, tight enough that a moved element fails.

  This half is skipped where `BRANDSPACE_VISUAL_BASELINE=0`, and the reason is worth stating rather than
  hiding: the page uses a SYSTEM font stack, and two machines with different fonts installed rasterise
  the same layout differently. A baseline that must be re-approved whenever the runner image changes
  teaches exactly the habit the rule above forbids. So the environment-independent half is what gates
  the build, and the pixel half is a tight check run where its baselines were produced.

A baseline is never updated to make a failing test pass. It changes only when §3's pinned commit
changes or an owner authorises a deviation under rule 9.

---

## 6. When a route has NO approved reference — the design-system extension

**Binding from Phase 5B-1 onward, and mirrored in `CLAUDE.md` §4.2.**

### 6.1 Why this section exists

The Asset Library is a required product module — `docs/PRODUCT.md` §5 module 13, and scope item 4 of
Phase 5. Its route in the approved demo (`#customer/media`, "Media library") is **not a design**: the
router in `demo/app-3.js` sends it to `simpleFeaturePage()` in `demo/app-2.js`, which renders a
"Future product preview" kicker, a heading, one sentence and three identical placeholder cards. Every
other mention of a media or asset library in the Landing repository is marketing copy on a public
page. There is nothing to port.

§1 rule 2 as originally written had no answer for that, and the two readings it invited were both
wrong: invent a screen (rule 3 forbids it), or refuse to build a required module until the owner
designs it (which makes missing artwork a blocker on functional delivery, indefinitely).

### 6.2 The rule

|                                                  |                                                                                                                                                                                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. Reference exists and is complete**          | Port it mechanically. §1–§5 govern unchanged                                                                                                                                                                                                           |
| **2. No reference, or a placeholder route**      | **Build the screen.** Do not stop; do not require the owner to design it first                                                                                                                                                                         |
| **3. Build it from the platform's own language** | Existing tokens · typography · spacing and grid · cards and surfaces · buttons and controls · toolbars, search and filters · drawers and modals · empty, loading and error states · motion and interaction patterns · responsive and RTL/LTR behaviour |
| **4. Compose before creating**                   | Reuse an existing pattern. A new component or visual treatment is a last resort and carries a recorded reason                                                                                                                                          |
| **5. No new visual language**                    | No unrelated layout system, no new colour family, no new font, no new shadow style, no new interaction model                                                                                                                                           |
| **6. Record it as an EXTENSION**                 | In §6.3 below — not as a demo port, which it is not, and not as an unapproved deviation, which it also is not                                                                                                                                          |
| **7. Real data, every state**                    | Typed adapters at the prop boundary; loading, empty, processing, failed, quarantined and ready all implemented                                                                                                                                         |
| **8. Prove it like a port**                      | Deterministic fixtures, DOM geometry, responsive, RTL/LTR and accessibility tests                                                                                                                                                                      |
| **9. One final screenshot**                      | For owner review, after the targeted tests pass. Not repeated approval requests, and not screenshots generated throughout implementation                                                                                                               |
| **10. Refinable, not settled**                   | The owner may correct an extension in the final UI parity pass. Missing route artwork must not block functional delivery                                                                                                                               |

**What rule 5 costs, stated plainly.** An extension will look like the rest of BrandSpace rather than
like a screen designed for its own purpose. That is the intended trade: a screen that is unmistakably
part of this product and slightly generic is recoverable in a parity pass, and a screen with its own
colour family and its own idea of a card is not.

### 6.3 Extension manifest

Routes built under §6. Each names what it is composed FROM, so a reviewer can check rule 4 rather than
take it on trust.

| Route                      | Why no reference                                                                                                                                                                                                                                                                                                                                                                                                                       | Composed from                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Recorded |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `/[locale]/assets`         | The demo's `#customer/media` route is `simpleFeaturePage('media')` — a "Future product preview" placeholder with three identical cards. No Asset Library design exists in the Landing repository at the pinned commit                                                                                                                                                                                                                  | `packages/ui` tokens and primitives; the shared dashboard shell; the demo's own `view-toolbar`, card, chip, drawer and empty-state geometry as already ported for Brand Brain and the members, plan and settings routes                                                                                                                                                                                                                                                                         | D-98     |
| `/[locale]/calendar`       | The demo's `#customer/calendar` route IS a design (`calendar()` in `demo/app-2.js`), and it was already PORTED into `packages/ui`'s `ContentCalendar` during the design-system phase — its month grid transcribes the demo's `.calendar`, `.weekday` and `.day` geometry. This route is not a second port of the same thing; it is that component with the workspace's own slots behind it, plus the three states the demo has none of | `packages/ui`'s `ContentCalendar` (the existing demo port), `Dialog`, `Field`, `StateMessage`, `Button` and the design tokens; the shared dashboard shell. The additions are live period navigation, a scheduling dialog and a slot dialog — composed from existing primitives, with no new colour, font, shadow, layout system or interaction model                                                                                                                                            | D-118    |
| `/[locale]/approvals`      | The demo's `#customer/approvals` route is `simpleFeaturePage('approvals')` — a "Future product preview" kicker, one sentence and three identical placeholder cards. Exactly the case §6.1 was written for after the Asset Library: the router in `demo/app-3.js` sends it to the placeholder, and nothing else in the Landing repository at the pinned commit is an approvals design                                                   | `packages/ui`'s `Card`, `SectionHeader`, `StateMessage`, `StatusBadge`, `Field` and the button, spacing and typography tokens; the shared dashboard shell. The one addition is a checkbox composed from a native input with the existing label typography — `Field` renders a text control and a checkbox is the shape it does not cover                                                                                                                                                        | D-130    |
| `/[locale]/activity`       | The demo has **no activity route at all** — it is absent from `app-1.js`'s navigation, from `meta`, and from `page()`'s router. There is nothing to port                                                                                                                                                                                                                                                                               | `Card`, `SectionHeader`, `StateMessage`, `StatusBadge` and the tokens; the shared shell. The filter is a plain GET form using the existing control styles, so it works without scripting and a filtered view is a real URL                                                                                                                                                                                                                                                                      | D-124    |
| `/[locale]/notifications`  | Likewise absent from the demo. `notify()` in `demo/app-4.js` is the prototype's own "interactive preview" toast, not a notification centre                                                                                                                                                                                                                                                                                             | `Card`, `SectionHeader`, `StateMessage`, `StatusBadge` and the tokens; the shared shell. Unread is marked by an inline-start border **and** a badge carrying the word, never by colour alone (WCAG 2.2 AA 1.4.1)                                                                                                                                                                                                                                                                                | D-123    |
| `/[locale]/analytics`      | The demo's `#customer/analytics` route is `simpleFeaturePage('analytics')` — the "Future product preview" placeholder again. There is no dashboard, no chart and no metric layout to port                                                                                                                                                                                                                                              | `packages/ui`'s `MetricCard`, `Card`, `SectionHeader`, `ContentGrid`, `StateMessage`, `StatusBadge`, `DataTable` and the tokens; the shared shell; the demo's four-across metric row as already ported for the Command Center. The additions are `TrendChart`, `ComparisonChart`, `ChartDataTable`, `ChangeIndicator` and `ChartUnavailable` — see §6.4, which is where a new visual treatment has to earn its place                                                                            | D-156    |
| `/[locale]/strategy`       | Absent from the demo entirely — not in `app-1.js`'s navigation, not in `meta`, not in `page()`'s router                                                                                                                                                                                                                                                                                                                                | `Card`, `SectionHeader`, `StateMessage`, `StatusBadge`, `Field`, `Button` and the tokens; the shared shell. The generate control is a plain GET/POST form using the existing control styles, and an insight's evidence renders through the same `DataTable` the analytics route uses                                                                                                                                                                                                            | D-150    |
| `/[locale]/copilot`        | The demo has no Copilot ROUTE, but it does have the Copilot's visual SHELL, and that shell was ported into `packages/ui` during the design-system phase (`CopilotBody`, `docs/DESIGN-SYSTEM.md` §8). This route is that shell with real data behind it rather than a second visual system beside it                                                                                                                                    | `packages/ui`'s `CopilotBody` (the existing port) plus `Card`, `SectionHeader`, `Banner`, `StatusBadge`, `Button` and the tokens. The additions are the plan preview list and the confirm/reject pair — composed from existing primitives, with no new colour, font, shadow, layout system or interaction model                                                                                                                                                                                 | D-151    |
| `/[locale]/automations`    | Module 15 in `docs/PRODUCT.md`, and absent from the demo altogether                                                                                                                                                                                                                                                                                                                                                                    | `Card`, `SectionHeader`, `StateMessage`, `StatusBadge`, `Field`, `Button` and the tokens; the shared shell. The rule editor is a plain GET/POST form over the CLOSED trigger, action and CONDITION registries, so every control is a `select` over a fixed option list rather than free text; a condition's operator list, value control and closed values are all derived from `CONDITION_FIELD_CONTRACTS` (D-180), and `in`/`not_in` use a `multiple` select so the browser posts a real list | D-154    |
| `/[locale]/settings/brand` | **Brand Profile.** The demo has no brand-identity route at all — `#customer/brand` is not in `app-1.js`'s navigation, not in `meta` and not in `page()`'s router. It is also not a new KIND of screen: it is a settings form for one brand                                                                                                                                                                                             | `packages/ui`'s `SettingsSplit`, `Card`, `Field`, `StateMessage` and the input, button, spacing and typography tokens — the SAME composition `/[locale]/settings` already uses, deliberately, so a reader moving between workspace settings and brand settings meets one page design rather than two. The only addition is a row of colour swatches, each carrying its hex in a `title` and a visually-hidden span so the colour is never the only way to read the value                        | D-193    |

| `/[locale]/campaigns`, `/campaigns/new`, `/campaigns/[campaignId]` | The demo's `#customer/campaigns` route is `simpleFeaturePage('campaigns')` — the "Future product preview" placeholder with three identical cards. There is no campaign list, no campaign form and no campaign detail design in the Landing repository at the pinned commit | `packages/ui`'s `Card`, `SectionHeader`, `DataTable`, `StateMessage`, `StatusBadge`, `Field`, `Button` and the tokens; the shared shell. The list is the `DataTable` the members and activity routes already use; the form is the `Field`/`SettingsSplit` composition the settings routes use; the detail page's performance row is the SAME four-across metric row as the Command Center and Analytics. Nothing new was drawn | D-195 |
| `/[locale]/creative` | **AI Creative Studio.** The demo's `#customer/studio` route is `simpleFeaturePage('studio')` — the placeholder again. `DesignStudio` exists in `packages/ui` as a ported demo COMPONENT, but it is a layout canvas rather than a generation screen, and this route is neither a second port of it nor a redesign of it | `packages/ui`'s `Card`, `SectionHeader`, `Field`, `StateMessage`, `Button`, `AssetMedia` and the tokens; the shared shell. The format picker is a `select` over the closed `CREATIVE_FORMATS` catalogue, the quote line is caption typography, and the result is the same square `aspect-ratio: 1 / 1` frame the post card uses — so a generated image is framed exactly as a published one | D-195 |
| `/[locale]/intelligence` | **Marketing Intelligence.** Absent from the demo entirely — not in `app-1.js`'s navigation, not in `meta`, not in `page()`'s router | `Card`, `SectionHeader`, `StateMessage`, `StatusBadge`, `Field`, `Button` and the tokens; the shared shell — deliberately the SAME composition, in the same order and with the same spacing, as `/[locale]/strategy`, so a reader moving between Analytics, Intelligence and Strategy is reading one product rather than three. The evidence list is the identical markup `/strategy` renders its evidence with | D-198 |

| `/[locale]/billing`, `/billing/invoices/[invoiceId]`, `/billing/checkout/[outcome]` | **Billing & Usage.** The demo's `#customer/billing` route is `simpleFeaturePage('billing')` — the "Future product preview" placeholder with three identical cards. There is no plan grid, no invoice table, no invoice document and no checkout return state in the Landing repository at the pinned commit | `packages/ui`'s `Card`, `SectionHeader`, `Banner`, `StateMessage`, `DataTable`, `Field`, `Button` and the tokens; the shared shell. The subscription/credits pair is the SAME `bs-split-main` composition `/[locale]/plan` already uses, deliberately, so a reader moving between "what am I entitled to" and "what do I owe" meets one page design. The plan and pack grids are the auto-fit card grid the Campaigns list uses; the invoice list is the `DataTable` the members and activity routes use; the invoice document is the `Card` + definition-list composition the settings routes use. Nothing new was drawn, and no amount is rendered anywhere except through `formatMoney`, which takes the number of decimals from the currency itself. The credit-pack purchase confirmation (prototype v76 B-10) is `packages/ui`'s own `Dialog` with a neutral Cancel and a primary `Button` — reuse, not a new treatment | D-204, D-205 |
| `/[locale]/onboarding`, `/onboarding/workspace` | **The first-run Setup Wizard and workspace creation.** Absent from the demo entirely — not in `app-1.js`'s navigation, not in `meta`, not in `page()`'s router. Signing up is the one journey a product demo has no reason to draw. Since D-278 the checklist is a guided wizard (§6.3.6) | `Card`, `Field`, `StatusBadge`, the button variants and the tokens inside the shared shell; the stepper reuses the `LinkTabs` track-and-pill treatment. `AuthCard` — the existing sign-in/reset composition — for creation, because creating a first workspace happens before there is a workspace for the shell to be about | D-210, D-278 |
| `/[locale]/sign-up`, `/sign-up/sent`, `/verify`, `/mfa` | **Signup, verification and the second factor.** The demo has a marketing site and a signed-in product; it has no account-creation flow at all | `AuthCard`, `Field`, `Banner` and the auth control styles — the IDENTICAL composition `/sign-in` and `/reset` already use, in the same order. A reader arriving from the marketing site meets the same card they will meet again at every later sign-in | D-206 |
| `/[locale]/billing/invoices/[invoiceId]/document` | **The invoice as a printable document.** The demo has no invoice at all, and this is not a screen in the first place: it is a document that happens to be served over HTTP, with no navigation, no shell and A4 proportions | Deliberately NOT the dashboard shell, and that absence is the design decision. It is the platform's typography scale, the platform's own `surface`, `textPrimary` and `textSecondary` tokens, one new token (`documentRule` — a rule weight that survives a printer, where the screen borders do not), and the same definition-list and table composition the invoice SCREEN uses — so the two say the same thing in the same order. Its `@page` rules and print colours are declared inline on the route, because an accounting document must not be alterable by a change to a shared stylesheet. Every amount renders through `formatMoney`, which takes its decimals from the currency itself | D-216 |
| `/[locale]/settings/security` | **The customer's own security settings.** The demo has a signed-in product and no account-security screen anywhere — `#customer/security` is not in `app-1.js`'s navigation, not in `meta` and not in `page()`'s router. It is also not a new KIND of screen: it is a settings page for one person's second factor, which is why it is composed exactly like the settings pages beside it rather than designed for itself | `packages/ui`'s `SettingsSplit`, `Card`, `Field`, `buttonStyle`, `inputStyle` and the spacing and typography tokens, plus the shared shell and the same `CustomerBanner` every settings route uses — the IDENTICAL composition `/[locale]/settings` and `/[locale]/settings/brand` already use, in the same order, so a reader moving between the three meets one page design. The only additions are a `<code>` block for the otpauth string and a list of recovery codes in the same caption typography; nothing new was drawn, and no colour, font, shadow, layout system or interaction model was introduced | D-254 |

| `/[locale]/settings/data` | **Data controls.** The demo has no data-controls screen — not in `app-1.js`'s navigation, not in `meta`, not in `page()`'s router. It is a settings page listing controls that already live elsewhere, and stating plainly which self-serve controls do not exist | `packages/ui`'s `SettingsSplit`, `Card`, `SectionHeader`, `StatusBadge` and ghost `buttonStyle` links — the SAME composition every other Settings section uses, so it reads as one of them. Nothing new was drawn | D-273 |
| `/[locale]/notes` | **Notes across the product.** The demo has no notes or conversation route — its approvals, content and campaign placeholders carry no discussion, and there is no inbox of any kind to port | The IDENTICAL composition `/[locale]/notifications` uses — `Card`, `SectionHeader`, `StateMessage`, `StatusBadge`, the same list rows and the same inline-start border plus a worded badge for unread (never colour alone) — so the two inboxes are one design. Each row links back to the subject screen where the existing notes panel lives. Nothing new was drawn | D-276 |
| `/[locale]/my-space` | **My Space.** The prototype has no personal page | The platform's own cards, segments, menus, dialogs, fields and toasts, in two new arrangements: a grid of widgets and one day drawn across (§6.3.91) | D-628, D-629, D-631, D-632 |

| `/[locale]/publishing` | **Publishing — Queue, Published, Failed, Accounts.** The demo has no publishing screen; its closest route is `simpleFeaturePage`. The owner's final IA (D-277 §33) makes publishing one customer concept instead of a technical Integrations page | The `LinkTabs` strip (the existing `Tabs` visual treatment, as URL navigation), `Card`, `SectionHeader`, `StateMessage`, `StatusBadge` and `buttonStyle` actions, with the SAME list rows `/notifications` and `/notes` use. Nothing new was drawn | D-277 |

### 6.3.1 Phase 6 P6-11 — additions inside screens that were already extensions

`/analytics` and `/intelligence` were already §6 extensions (above). P6-11 adds content to them, and to
the Brand Brain review drawer, composed entirely from what those screens already use:

- **Analytics** — a _What changed_ card and a _What to do next_ card: `Card`, `SectionHeader`,
  `StatusBadge`, a token-styled list, and `buttonStyle` + `buttonClass` links and forms. No new
  component.
- **Intelligence** — _Why · What happened · What to do next_ blocks: a `label`-token heading over a
  `bodySm` list, the same scale as the evidence list beneath it. The deep-linked finding uses the existing
  `Card` tone `lavender` — an existing surface tone, not a new highlight treatment.
- **Brand Brain review drawer (a ported demo surface)** — the additions are the drawer's OWN micro
  caption style for source/measurement/conflict lines, and an _Edit, then accept_ disclosure whose
  inputs reuse `CONTROL_CLASS` + `drawerInputStyle` and whose button reuses `reviewButtonStyle`, exactly
  as the drawer's existing "add knowledge" form does. Nothing in the ported geometry changed.

### 6.3.2 Phase 6 P6-12 — Copilot and Automations additions

Both routes were already §6 extensions. The Copilot screen keeps the ported `CopilotBody` shell and
adds, inside its existing plan `Card`, a context caption, before → after in preview lines, an
inspection results list and localized status — `typographyTokens` captions and lists only. Automations
adds a brand caption, a proposal line on waiting runs, and a native `<details>` delete confirmation
styled with `buttonStyle` + `buttonClass`. The "Ask Copilot" entries on Home, Analytics, Intelligence
and Automations are ghost/primary `buttonStyle` links. Nothing new is drawn.

### 6.3.3 Phase 6 P6-13 — Team, Activity, Settings and Plan additions

`/settings/data` is a new §6 extension composed only of `SettingsSplit`, `Card`, `SectionHeader`,
`StatusBadge` and ghost `buttonStyle` links — the same parts every other Settings section uses. The Team
screen adds a Brand access column to its existing `DataTable`/`RecordList` pair and a `<details>` form
whose radios and checkboxes use native controls held to `layoutTokens.minTargetSize`, as the approvals
checkboxes are. Activity and Plan change words, not layout. Nothing new is drawn.

### 6.3.4 Phase 6 P6-14 — accessibility corrections to existing screens

No geometry changed. Plan's table wrappers take the opaque `surface` + `radiusTokens.lg` that
`DataTable` already has, because the demo's translucent `.surface-card` put 9px headings on the ambient
glow at 4.24:1; the card itself is untouched. Plan's tables and Brand Brain's `.bb-attention` take
keyboard focus (visible only as the standard focus ring). Brand Profile's locale checkboxes take the
approvals checkbox size. All three are corrections the owner may refine in the final parity pass.

### 6.3.5 Phase 6 P6-16 — the customer top bar

The top bar keeps the demo's composition and geometry exactly — `.icon-button` (38×38, soft fill, 12px
radius), `.notification-dot`, the 38px `.language-button` and `.primary-button.compact` — and changes
what each control DOES: Review, Notes, Notifications and Copilot are links to real screens and Create
opens a `DropdownMenu` of real creation flows, its trigger the unchanged purple button with no chevron
(the demo draws none; `aria-haspopup` carries it). The dot is drawn only from a real count. The search
control is removed (D-276), which is the one visible difference from the demo's bar, recorded here
rather than hidden. One glyph was added, `NoteIcon`, drawn to the family's own specification.

### 6.3.6 Phase 6 final — the first-run Setup Wizard (D-277 §6, D-278)

`/[locale]/onboarding` stopped being a checklist of links and became one guided journey: Workspace →
Brand → Learn → Review → Connect → First goal → "You're ready to start". No reference draws it, so it is
an extension composed only of what ships: the shell, `Card` for each step, `Field` and the control
classes for the brand form, the `brand` button for the one primary action per step and `neutral` for
"Skip for now", `StatusBadge` for a document's reading state and a connection's health. The stepper is
an ordered list of links carrying the `LinkTabs` treatment token for token (muted track, raised white
pill with the pressed-purple label for the current step) plus the success tint for a finished step; its
"done" state is spoken as text, not only drawn as a tick. The review step shows each extracted fact as a
soft-surface card with the same Accept / Edit, then accept / Reject controls the Brand Brain drawer
uses. No new colour, radius, shadow, font or motion.

### 6.3.7 Phase 6 final — the global Copilot drawer (D-277 §37, D-280)

`CopilotDrawer` is the demo's `.side-drawer` transcribed exactly as `PostDetailDrawer` already transcribes
it (430px, inset 20px, 28px radius, the drawer surface, blur and shadow) with the existing
`CopilotHeader` on top and the existing `CopilotView` inside. The 300px `CopilotPanel` is unchanged and
remains the composer's docked column. The context line gains one clause, "looking at “…”", in the same
caption style. No new colour, radius, shadow or motion.

### 6.3.8 Phase 6 final — Notes as conversations (D-277 §28, D-281)

The notes panel keeps its `Card` composition. Each note gains a 28px initial avatar in the lavender
tint with the pressed-purple letter (the same treatment Home's notes preview uses), the author in
bold and a relative time; the thread header gains `StatusBadge`s for Important (accent tone) and
Due / Overdue (neutral / danger), and a plain "waiting on" caption. Assignment, due date and
importance sit behind one native `<details>` disclosure in caption type, so a thread still reads as a
conversation. The @-mention suggestions are a small surface listbox (surface background, `md` radius,
the overlay shadow, lavender active row) under the field — the dropdown-menu treatment already in
`menu-style`. A deep-linked thread is drawn with the lavender surface and the purple border. No new
colour, font, radius or motion.

### 6.3.9 Phase 6 final — the media-first Content Library (D-277 §15, D-282)

`/[locale]/content` is no longer the `postsPage()` port: the owner's contract replaced the gradient
cards. The screen is composed from `LinkTabs` (status and Grid / List), the ordinary controls in a GET
form, `Card` (for "Ideas worth making"), `StatusBadge`, `AssetMedia` and the button variants. A card is
the surface-card treatment (`surfaceCardAlpha`, `cardBorder`, `2xl` radius) holding a square media well
in `surfaceSoft` with the `lg` radius; a text-only post shows its caption in `bodySm` / `textSecondary`
there. The composer (`/content/compose`) remains the demo port until its own workstream. The
manifest rows above for `/[locale]/content` now pin only the composer.

### 6.3.10 Phase 6 final — the Create Post entry (D-277 §17-§19, D-283)

`/[locale]/content/compose` without a draft opens on "What would you like to create?": four link cards
in a responsive grid using the surface-card treatment (`surfaceCardAlpha`, `cardBorder`, `2xl` radius)
with the `brandPurpleTint` icon tile, plus the idea and repurpose pickers composed from `Card`,
`StateMessage`, `StatusBadge` and the button variants. This is an APPROVED DESIGN-SYSTEM EXTENSION —
the demo's `composer()` has no entry step. The composer port itself is unchanged in geometry; inside
it the format selector moves above the channel chips (it decides which chips are enabled), a goal
selector joins the pre-draft form in AI mode, and the primary-action class swaps between Generate and
Save draft by mode — all with the port's own `cs-field`, `cs-channel`, `cs-dark-button` and
`cs-ghost-button` classes.

### 6.3.11 Phase 6 final — the draft editor (D-277 §20-§22, D-284)

With a draft open, `/[locale]/content/compose` renders `.cs-draft-layout`: three tracks (context
200–240px, editor fluid, preview 280–340px), collapsing to editor + preview at 1180px and to one
column at 760px. It is an APPROVED DESIGN-SYSTEM EXTENSION built only from the port's own classes and
colours (`cs-surface-card`, `cs-field`, `cs-channel` as the variant tabs, `cs-notice`, `cs-hint`,
`cs-counter`, `cs-citations`; `--cs-purple`, `--cs-soft`, `--cs-muted`, the port's warning and error
values). The preview track is where the demo's `copilotPanel()` column sat (§4.1): it now holds the
live `SocialPostPreview` rather than a Copilot, which is global (D-280). The pre-draft form keeps the
two-track `.cs-composer` port unchanged.

### 6.3.12 Phase 6 final — slides, the media drawer and the paged carousel (D-285)

The variant's media is `.cs-slides` / `.cs-slide-list`: rows on `--cs-soft` with the port's 13px radius,
a 3.25rem `AssetThumb`, the slide label in the port's type scale and `cs-channel` action chips; a dragged
row is outlined in `--cs-purple`. "Add media" opens `SideSheet` — a new `packages/ui` overlay that is the
Copilot drawer's geometry (`drawerAlpha`, blur, `3xl` radius, `shadowTokens.drawer`, `drawerWidth`) with
`Dialog`'s focus trap, Escape and restoration; the reason it exists is that `CopilotDrawer` is bound to
Copilot labels. Its library grid is `.cs-media-grid` / `.cs-media-choice` in the same tokens. The
`SocialPostPreview` carousel gains paging only when a caller passes `slides` and the three slide labels:
two round arrows in the existing play-button treatment (white 0.9, `surfaceInk`), the logical chevron
icons that flip in Arabic, and `CarouselDots`' existing `active` state. No new colour, font, shadow or
interaction model.

### 6.3.13 Phase 6 final — Asset Library views, badges and detail drawer (D-287)

`/[locale]/assets` keeps its §6 extension (D-98) and adds: a `LinkTabs` row of views above the filters;
tile badges in `StatusBadge` tones already in use (info = AI generated, neutral = Shared, warning =
Rights expiring, danger = Rights expired) and a caption line for "Used in"; a 24px selection checkbox
per tile (WCAG 2.5.8) feeding a bulk form of ordinary `Field` controls; and the detail moved from a card
under the grid into the `SideSheet` (D-285), with the preview, a tint link for "Use in a post" and a muted
link for Download. No new colour, font, shadow or interaction model.

### 6.3.14 Phase 6 final — the Campaign Project Room (D-289)

`/[locale]/campaigns/[id]` keeps its §6 extension composition (`Card`, `SectionHeader`, `StatusBadge`,
`MetricCard`, `StateMessage`) and adds `LinkTabs` for its six sections, a three-card overview grid, list
rows with a 3rem `AssetThumb`, and the edit form folded into a native `details`. No new visual treatment.

### 6.3.15 Phase 6 final — the calendar's tray, filters and post drawer (D-290)

`/[locale]/calendar` keeps the approved `ContentCalendar` grid, agenda and chips unchanged, and adds: a
filter row of native selects, the Unscheduled tray on the grid's `surfaceMuted` panel treatment with the
existing compact button, a caption-sized "BrandSpace noticed" line, and the post detail moved from the
centred `Dialog` into the shared `SideSheet` (D-285) holding the existing `VariantPreview`. The grid's
only new behaviour is a drop target on each day cell. No new colour, font, shadow or interaction model.
(Phase 2B-2b: the drop is now §8.2's pointer drag — §6.3.44, D-353.)

### 6.3.16 Phase 6 final — Publishing rows (D-291)

`/[locale]/publishing` keeps its §6 extension (`LinkTabs`, `Card`, `StatusBadge`, list rows) and gives each
job row a 3rem `AssetThumb` column — or a `surfaceMuted` tile with the title's first letter for a text-only
post — plus a readiness `StatusBadge` and a `success`-token line for "Account reconnected". No new visual
treatment.

### 6.3.17 Phase 6 final — Strategy as a plan (D-292)

`/[locale]/strategy` keeps its §6 extension primitives (`Card`, `SectionHeader`, `StatusBadge`, list rows)
in a two-column auto-fit grid for Audience / Key messages and Pillars / Channel mix. Shares are drawn as a
6px `surfaceMuted` track with a `brandPurple` fill beside the number (the number is the fact; the bar is
`aria-hidden`). Proposals use a dashed `border` frame to read as not-yet-accepted. No new colour, font or
shadow.

### 6.3.18 Phase 6 final — Brand Brain's head, layers and provenance (D-294)

`/[locale]/brand-brain` keeps the ported orb, hero, area grid, intel and sources cards unchanged. The
page head's demo headline is replaced by the brand's name inside the same `.bb-page-head` `h2 strong`,
with the understanding sentence in its `p` and a neutral compact button. Below the hero, a four-tile
strip on `surface` with a `border` hairline and the `h3` type step, and a caption line of ghost buttons
for gaps. Provenance is a `micro` caption under each item in the area drawer. No new colour, font or
shadow; the orb is untouched.

### 6.3.19 Phase 6 final — the bell's feed (D-297)

The top bar's bell opens the existing `SideSheet` primitive (the same sheet the Calendar and Content
drawers use). Tabs are `neutral` / `ghost` small buttons in a wrapping row; rows are a two-column grid
with a `surfaceMuted` initial disc, a `bodySm` headline, the excerpt in `textSecondary`, and a
`caption` context line; unread adds a 3px `brandPurple` inline-start edge and the word "unread". The
empty state is `StateMessage`. No new colour, font, shadow or interaction model.

### 6.3.20 Phase 6 final — Billing & usage tabs, Team member column, post history (D-298)

Billing & usage uses the existing `LinkTabs` primitive above each tab's unchanged cards. Team's member
cell stacks a `bodySm` strong name, the address in `caption` / `textSecondary` and a `textMuted` joined
line beside the existing tile avatar. "This post's history" is a `CustomerCard` below the Notes panel
holding the campaign room's timeline list, now shared as `ActivityTimeline`. The Brand Brain head gains
a ghost small "Brand profile" button next to "Ask about this brand". No new colour, font or shadow.

### 6.3.21 Phase 6 final — empty-state actions and whole-screen states (D-299)

Empty-state actions are small `brand` (first step) or `neutral` (secondary) buttons in
`StateMessage`'s existing action slot. The route error and not-found pages centre the same
`StateMessage` on `shellSurface`, max 32rem, with the same small buttons and a `caption` / `textMuted`
reference line. No new colour, font, shadow or interaction model.

### 6.3.22 Phase 6 final — Creative Studio identity card (D-301)

A `Card` above the studio: a `bodySm` strong title, the brand's palette as 1.25rem round swatches (the
brand's own colours as data, `cardBorder` hairline — the Asset Library brand-kit treatment at a smaller
step), a `caption` / `textSecondary` summary line and a caption link. No new colour, font or shadow.

### 6.3.23 Phase 6 final acceptance — the single-brand rail card (D-302)

`BrandCard` is the `BrandSwitcher` trigger's own content (`brandCardContent`) on the same rail card
surface (`railCardPad`, `radiusTokens.rail`, `shadowTokens.rail`) with no chevron and no menu — a
link to the brand profile when the reader may read it. Nothing new: it is the switcher, minus the
switch, for the business that has one brand.

### 6.3.24 Phase 6 final acceptance — setup progress and the focused shell (D-303)

`SetupProgress` is a `label`-scale line of text with a caption "Exit setup" link, over the `LinkTabs`
track (`surfaceMuted`, 0.375rem, full radius) filled in `brandPurple`. The position is also in the
text and the progressbar's value, never colour alone. The focused shell is the ordinary shell with
its navigation sections and top-bar links withheld. No new colour, font, shadow or motion.

### 6.3.25 Phase 6 final acceptance — the labelled Copilot control (D-304)

`TopbarLink showLabel` keeps the square control's height and radius and adds the word beside the
glyph, on `surfaceLavenderStrong` with `brandPurplePressed` text — the stepper's current-step pairing.
The action row may wrap on the narrowest phones.

### 6.3.26 Phase 6 final acceptance — the folder browser and the text-only card (D-305, D-306)

Breadcrumbs are `bodySm` links with a `textMuted` slash separator; folder cards are `surface` cards
with the `border` hairline, `radiusTokens.lg`, a `radiusTokens.md` `surfaceLavender` icon tile holding
`FolderIcon` in `brandPurplePressed` (a new glyph drawn on the existing 24-unit stroke grid, like every
icon in `icons.tsx`) and a `label`-scale name. The text-only content card uses `surfaceLavender`, a caption "Text post" label with `NoteIcon`
in `brandPurplePressed`, and the post's words in `bodySm` / `textPrimary`. `MediaImage` is the
existing `<img>` that removes itself on error so the tile's own neutral bed shows.

### 6.3.27 Prototype v90 Phase 2A — denial notices and "No access to this page" (A5, E6, E2, D-322)

Both are the existing `StateMessage` `forbidden` state (lock glyph, muted fill), with no new
treatment. `PermissionNotice` stands where a control the role does not offer would be — the invite
form on Team, the plan controls on Billing — and says who lacks which permission and who can change
the role. `NoAccessPage` is the same state inside the normal `WorkspaceShell` (the shell owns the
`h1`), with the not-found screen's Home button. The Permissions table adds a `label`-scale
`textSecondary` "From the role" line under each state.

### 6.3.28 Prototype v90 Phase 2A — Home sections by role (A6, E7)

Four cards, composed exactly like the Home cards beside them (`Card`, `SectionHeader`, the page's
own `listStyle` / `rowStyle`, `quiet` empty lines, neutral `sm` buttons): "Waiting for your review"
(`content.approve`), "Your work" — drafts, sent for review and scheduled, three columns in a
`ContentGrid` (`content.create` or `content.submit`) — "Top posts" (`analytics.read`) and "Waiting for
your feedback" (reads content, creates and approves nothing; links to the calendar). They sit between
"What needs you" and "Recommended", so the owner's A → E order is unchanged.

### 6.3.29 Prototype v90 Phase 2A — calendar drag, new post on a day, past days (B7, F2)

The ported grid, cells and chips keep their geometry. A chip for a post that can still move is
`draggable` for a scheduler; dropping it on another day reschedules it at the same time. An empty
day that has not passed offers a quiet "+ Create post" control — `micro` type, `textSecondary`, no
fill until hover — so an empty month does not become a wall of buttons. A day before today carries
`data-past` and refuses a drop with a warning `Banner`. On a phone (no drag) a `bs-narrow-only` line
says a post is moved from its own drawer. Drag is never the only way (WCAG 2.5.7).

### 6.3.30 Prototype v90 Phase 2A — the Posts "…" menu and a two-step archive (B8, Q21)

Each library card that has anything to offer gains a `DropdownMenu` in the `control` trigger — the
showcase's own "⋯" post menu, with the label as the trigger's visually hidden name. Items are
`menuItemStyle()` buttons or links: Move… (a `Dialog` with the calendar drawer's date and time
fields), Unschedule, Campaign… (a `Dialog` with one `select`), Archive…, Restore, and "View on
{platform}" for an `https:` published link (new tab, `noopener noreferrer`). An item appears only
when the role's permission and the post's state both allow it; a card with nothing to offer shows no
trigger. Archive asks first — `ConfirmDialog` in the menu, a `details` disclosure in the Studio — and
the server refuses an archive that does not carry the confirmation. No new component or treatment.

### 6.3.31 Prototype v94 Phase 2B-1 — one global scrollbar (UI-1)

An APPROVED DESIGN-SYSTEM EXTENSION: the demo styles only the sidebar scroller (`.nav-scroll`, hidden)
and leaves every other scroll area to the browser. UI-1 defines ONE scrollbar for the whole product,
once, in `packages/ui/src/tokens.css` — never per screen. Thin (8px), no arrow buttons, a transparent
track and a pill thumb in `--bs-scrollbar-thumb` (`#9A9AA2`, the grey the dropdown panel's "quiet
scrollbar" already used) that darkens to `--bs-scrollbar-thumb-hover` (`#6A6A72`, `textMuted`) on
hover. Chrome and Edge draw it with the `::-webkit-scrollbar` pseudo-elements; Firefox with
`scrollbar-width` / `scrollbar-color`, scoped by `@supports not selector(::-webkit-scrollbar)` because
Chromium 121+ ignores the pseudo-elements on any element that sets the standard properties. Scroll
areas that deliberately hide their bar keep both hiding rules on a class: the sidebar navigation
(`.bs-nav-scroll`, transcribing the demo's `.nav-scroll`, which had only the inline standard property
before and so still showed a bar in Safari) and Brand Brain's chat suggestions
(`.bb-chat-suggestions`). `tests/unit/ui1-scrollbar.test.ts` pins both halves.

### 6.3.32 Prototype v94 Phase 2B-1 — ★ holiday chips, "Suggested time", the planned day (G6)

A calendar day's holiday or industry observance is a ★ chip above its posts: the "today" pill's accent
pair (`brandYellowTint` behind `brandYellowText`) at the post chip's `micro` size and `full` radius, a
link to the Studio for that day where the member may create. The phone's agenda lists a day that has
one. The schedule dialog's configured posting times are neutral `sm` buttons after a `caption`
"Suggested time" label, the chosen one filled; the Studio opened from a ★ day shows one `cs-notice
info` line naming the day. No new component or treatment.

### 6.3.33 Prototype v94 Phase 2B-1 — the Settings save bar and the General fields (A9, G1)

The approved demo has no save bar, so it is built from what ships: a `sticky` strip at the foot of the
form on the card surface (`surface`, `cardBorder` hairline, `shadowTokens.card`, `xl` radius), a
`bodySm` status line — the check icon and muted "All changes saved" when clean, "Unsaved changes" in
`textPrimary` weight 600 when dirty — and the existing `ghost` Cancel and `primary` Save buttons, Save
dimmed and disabled while clean. The status is a polite live region. `DraftForm` (`packages/ui/src/save-bar.tsx`)
wraps a server-action form and compares what it would post with what it posted on load; Cancel re-mounts
the fields. The General fields reuse `Field` (its `hint` line says what each changes), `SearchableSelect`
for country, time zone and city, the `bs-form-row` two-up grid and the native `bs-select`. Nothing new
beyond the bar itself, and the bar is one component used by every draftable tab.

### 6.3.34 Prototype v94 Phase 2B-1 — Settings → Notifications and Settings → AI (A10, G2, G3)

Two Settings rows built exactly like Approvals: `SettingsSplit`, one `Card` with a `SectionHeader`, and
the §6.3.33 save bar. Notifications is four composed checkbox rows, each with its `caption` hint line
saying what it covers; AI is one `Field` with the native `bs-select` per brand the member may see (one
while multi-brand is off). Nothing new.

### 6.3.35 Prototype v94 Phase 2B-1 — "Expired" in the Studio and the calendar (A11, Q9)

The Studio's existing `cs-issues` list gains one warning row per expired channel: the short status in
bold ("Expired") and its explanation as a block line beneath it. The calendar's slot drawer lists an
expired channel in its existing warning `Banner`, with the same explanation on its own line. No new
component or treatment; the wider Studio redesign (B9) is Phase 2B-2.

### 6.3.36 Prototype v94 Phase 2B-1 — two-step set-up, new phone and the requirement (G4, Q23)

Settings → Security keeps its cards. Setting up shows a 192px QR code (a PNG data URL on the surface
colour), the printed key in the body type grouped by four, and the code `Field` with the primary button —
one shared panel, also used by "New phone" and by `/mfa-setup`, which is the sign-in `AuthCard`. Turning
off shows the code and password `Field`s side by side (`bs-form-row`). The Owner's requirement is its own
card with the composed checkbox row and its hint line. No new component or treatment beyond the panel.

### 6.3.37 Prototype v94 Phase 2B-1 — the time-zone warning in Settings → General (G5, Q22)

Choosing another time zone shows, under the field and before saving, the existing warning `Banner`: a line
saying how many planned posts keep their local time, and a list of the posts that would go back to planned
(title, then local time). No new component or treatment.

### 6.3.38 Prototype v94 Phase 2B-1 — the wizard's brand step, sign-up, reset and a new workspace (G8, C6, Q16)

The setup wizard's industry field is Settings → General's own (`IndustryField`, extracted from the General
fields so both screens render the one control: the catalogue select, "Something else", then the free-text
field). Its language fields keep their layout: the AI-language select above the publishing-language
checkboxes, which now require at least one (the browser's own validity message) and move the select when
exactly one is ticked (`SetupBrandLanguages`). The new-workspace page gains a plain Back link under the
form and, for Egypt only, the city `SearchableSelect` General already uses. A Brand Brain fact's origin
badge can read "From setup". No new visual treatment, colour, or interaction model.

### 6.3.39 Prototype v90 Phase 2B-2 — Settings → Publishing defaults (A8, A10, B2)

A Settings row built exactly like Settings → AI: `SettingsSplit`, per brand a `Card` with a `SectionHeader`
holding the defaults under the §6.3.33 save bar (channel `CheckboxRow`s in a `fieldset`, a native time
`Field`, and the first-comment `CheckboxRow` with its hint line), then a second `Card` for the brand's post
templates: rows with a `StatusBadge` for the default, ghost buttons for Edit and Make default, the
Automations screen's `<details>` two-step delete, and the new/edit form in the same `Field`s. The empty
list is a `StateMessage`. Nothing new.

### 6.3.40 Prototype v90 Phase 2B-2 — templates, slide headlines, inline date and time, and a failed post in the Studio (B9, E4, item 9)

Inside the ported composer (§4.1 route), four additions in its own vocabulary:

- **Template picker** on a new post: one more `cs-field` with the native select and a `cs-hint` line,
  above the format field. **Save as template** on an open post: a `<details>` disclosure beside Archive,
  the same `cs-ghost-button` summary and `cs-field` form Archive uses.
- **Slide headline**: one short text field under each numbered slide's name in `cs-slide-list`. It is the
  one new class, `cs-slide-headline` — the composer field's own radius, padding and type on the card's
  surface, so it reads against the slide row's soft fill; no new colour (the card surface and
  `--cs-ink`), and the purple focus outline the composer already uses.
- **Inline date and time**: a `cs-form-row` with two `cs-field` native inputs (date, time) and a
  `cs-dark-button`, under the action row, wherever the Schedule link is offered.
- **A failed post**: a `cs-notice warning` with the Publishing screen's own words and its actions
  (Reschedule as `cs-dark-button`, "Make a new copy" as `cs-ghost-button`); the Publishing row gains a
  primary "Reschedule" link beside its existing buttons.

No new component, interaction model or colour family.

### 6.3.41 Prototype v90 Phase 2B-2b — campaign results and the Best campaign card (B11)

On the Campaigns routes (D-195), in their own vocabulary:

- **Best campaign** above the list's filter row: one `MetricCard` in the auto-fit metric grid the campaign
  page uses — the rate as its figure and `<name> · avg engagement` as its caption, or the card's own
  unavailable "—" with "No campaign has published yet". The caption gains one option on `MetricCard`,
  `hintTitle`: a long name stays on one line, cut with an ellipsis, and the full text is the tooltip.
- **The campaign page**: its existing metric row gains Clicks and a caption naming the period; "No results
  yet" is the existing `StateMessage`; "Ends in N days" is one more caption in the header's row; **Start
  now** is the page's `brand` button with a caption beside it, in the header card. "What changed" is
  retitled "What changed · last 30 days".

No new component, colour, font, shadow or interaction model.

### 6.3.42 Prototype v90 Phase 2B-2b — editing a rule, and "Needs you" (B12, G13 a)

On `/[locale]/automations` (D-154), in its own vocabulary:

- **Edit**: a ghost `Edit` link beside each rule's Enable/Delete; the rule opens in the SAME authoring form
  and `Card` the create path uses, with the brand, trigger and action shown as a small definition list
  (they are fixed), one more `Field`-styled textarea for the description and, for "place on calendar",
  one number field for the offset. Rules with several conditions show a caption saying they are kept.
- **Needs you**: a `Card` with a `SectionHeader` at the top of the page, one row per waiting run with the
  existing primary Confirm button and a ghost Skip button. Home's existing attention list gains one kind.

No new component, colour, font, shadow or interaction model.

### 6.3.43 Prototype v90 Phase 2B-2b — the storage breakdown and the library count (C7)

- **Plan → Usage**: one more `CustomerCard` under the quota table, holding two of the page's existing
  tables side by side (by type, by source) with a caption line, and the page's own empty state.
- **Asset Library**: one caption line above the grid, "Latest 48 of M files", in the grid's caption style.

No new component, colour, font, shadow or interaction model.

### 6.3.44 Prototype v90 Phase 2B-2b — the calendar drag (§8.2, D-353)

§8.2 is the owner's text and defines the behaviour; it has no rendered reference, so its looks are an
APPROVED DESIGN-SYSTEM EXTENSION composed from what already ships:

- **The floating copy** is the post's own chip, cloned, with §8.2's lift (scale 1.04, −1.5°, the
  existing `--bs-shadow-overlay`). The spot it left is a dashed placeholder in `--bs-brand-purple-border`.
- **Days** are the grid's own cells: one that takes the post uses `--bs-brand-purple-tint` and a
  dashed `--bs-brand-purple` outline; a past day `--bs-surface-sunken` and a dashed `--bs-danger`
  outline — §8.2's "light purple" and "grey with a red dashed outline" in existing tokens.
- **The label** under the copy is an ink pill in the caption size (danger for a past day).
- **The phone's 14-day strip** (`CalendarDropStrip`) is the dropdown panel's glass
  (`--bs-surface-glass`, 24 px blur) holding the agenda's lavender day badges, two rows of seven so
  all fourteen fit 390 px without a scroll the drag would fight.
- **The toast** that says where it moved, and its Undo, are the one `ToastHost` (C8, D-347).
- **The status pulse** is one beat of MO13's rhythm drawn as a `box-shadow` ring in the brand purple.

No new colour family, font, shadow style or interaction model: the drag replaces native drag and drop
with pointer events, as §8.2 says, and the drawer's date-and-time form remains the keyboard path.

### 6.3.45 Prototype v90 Phase 2C-1 — "Use Brand Brain" in Settings → AI, and the Copilot's notice (D9, D-355)

- **Settings → AI** gains one `CheckboxRow` under "AI suggestions on Home", with its hint line, inside
  the same `DraftForm` and save bar.
- **The Copilot** shows the "Brand Brain is turned off for Copilot in this brand" notice as an ordinary
  assistant message in the conversation list — the same bubble every answer uses.

No new component, colour, font, shadow or interaction model.

### 6.3.46 Prototype v90 Phase 2C-1 — Brand Brain's tabs, review inbox, "What's missing", valid-until and Voice card (D-356–D-359)

APPROVED DESIGN-SYSTEM EXTENSIONS on the ported `/[locale]/brand-brain`, composed from what already ships
(§4.2 of `CLAUDE.md`). The orb, hero, area grid and their geometry are unchanged; the §4 rows above list
what deviates from the pinned demo.

- **Tabs** — the shared `Tabs` primitive (roving focus, arrow keys, mirrored in Arabic) above the page's
  blocks. "Talk with the brand" opens the hero's own chat swap.
- **"What's missing"** — a caption-sized list of ghost links under the hero, the same treatment as the
  Phase 6 gaps line (§6.3.18).
- **The review inbox** — the demo's `.bb-intel` card, one `.bb-learning` at a time; "Replace" shows the
  current and proposed text in a two-column grid that stacks on a phone; "Edit & accept" is a native
  `details` holding the drawer's own inputs; "Accept the confident ones" opens the shared `Dialog`.
- **Valid until** — the drawer's Edit details gains a native date input with the drawer's control class;
  an expired fact is shown in `textMuted` with an "Expired" caption.
- **The Voice card** — the route's own `.bb-source` card (white, 26 px radius, the soft shadow) with the
  drawer's controls: voice words, tone, Do, Don't and, only when there are any, unsorted rules.

No new colour family, font, shadow style or interaction model.

### 6.3.47 Prototype v90 Phase 2C-2 — Look & voice: colours, logo and the four font slots (D-362–D-368)

APPROVED DESIGN-SYSTEM EXTENSIONS, composed from what already ships (§4.2 of `CLAUDE.md`). The v90
prototype shows the Look & voice tab but no reference for its controls, so none of this is a demo port.

- **The Look card** — the route's own `.bb-source` card (the same white card, 26 px radius and soft
  shadow as the Voice card, §6.3.46), above the Voice card on the Look & voice tab. Four sections:
  - **Colours** — a native colour input beside its hex text input in the drawer's control class, a
    remove button per swatch, "Add colour" up to twelve.
  - **Logo** — the current logo or an empty state, a native select of the brand's ready, clean images,
    and a native file input to upload one.
  - **Fonts** — four native selects (heading and body, English and Arabic), each with a sample line
    drawn in the chosen font under its scoped name, and a fallback caption when the slot resolves to
    the default.
  - **Uploaded fonts** — per language, a list with the `.bb-badge` status badge (processing, ready,
    failed, unavailable), rename, replace, and remove confirmed through the shared `Dialog`.
- **Creative's identity card** — one caption-sized list of the four slots, each sample in its own font,
  independent of the interface language (decision C).
- **Settings → Brand** — the two font text inputs are replaced by a read-only summary of the four slots
  and a link to Look & voice (decision E).

No new colour family, interface font, shadow style or interaction model; nothing here animates. The
brand fonts are loaded under scoped family names (`bsf-…`) only where they are sampled, so the
interface's own font never changes.

### 6.3.48 Prototype v90 Phase 2C-3 — Brand Brain chat modes, the Studio's recorded facts and the changed-fact banner (D-376–D-378, D-383)

APPROVED DESIGN-SYSTEM EXTENSIONS. No demo exists for any of them; each is composed from what already
ships (§4.2 of `CLAUDE.md`), and the owner may refine them in the final parity pass.

- **Chat modes** — Ask · Add · Edit · Remove as a `role="radiogroup"` row directly under the chat's
  context pill, in the chat's own suggestion-chip style (`.bb-chat-modes`: the same border, radius,
  padding and type as `.bb-chat-suggestions button`; the chosen mode takes the context pill's purple
  tint). Arrow keys move the choice (mirrored in Arabic); focus stays on the radio. The row wraps rather
  than scrolls. A member without `brand_brain.edit` gets no row — only Ask.
- **Add, Edit and Remove** — forms rendered as a brain bubble (`.bb-chat-message.brain`) INSIDE the one
  scrolling list, so the panel's fixed box and the demo's geometry are unchanged; fields use the chat's
  dark palette; the action button takes the user bubble's purple gradient and the send button's radius.
  Edit shows the current text struck through above the new text. Add hides the composer (its fields are
  in the form); Edit and Remove turn the composer into the lookup.
- **Ask results** — "From Brand Brain · <areas>" in the citation caption style; a job is a bubble with a
  "Send to Copilot" action; a miss names the key question with an "Add it now" link.
- **The Studio's "Used N Brand Brain facts"** — under the draft's "Using … Brand Brain" disclosure in
  the context column: a section kicker and the Issues list's rhythm (`.cs-brain-fact-list`), each fact
  with its area, recorded version and state, and "Fix it" as the composer's compact ghost button.
- **The changed-fact banner** — the composer's `cs-notice warning` at the top of the editor column:
  old (struck through) → new, or "no longer valid for writing", a compact "Keep as is" per fact and one
  `cs-dark-button` Rewrite whose label carries the quoted credits.
- **Copilot** — "From Brand Brain · …" as a caption line; the missing notice and the save handoff as the
  shared `Banner` with a neutral button link.

No new colour family, font, shadow style or interaction model.

### 6.3.49 Prototype v90 Phase 2C-4 — the source row's detail, Read again, Remove (Keep/Drop), the upload state and "Save as learning" (D-384 – D-401)

APPROVED DESIGN-SYSTEM EXTENSIONS. The demo's Sources card describes counts per source, a facts list,
Read again and Remove with keep or drop, but draws none of them; each is composed from what already
ships (§4.2 of `CLAUDE.md`), and the owner may refine them in the final parity pass.

- **The row** — the demo's `.bb-doc` (badge, name over detail, status) is unchanged. Beneath it,
  `.bb-doc-meta`: type · stored size · upload date · N approved · N pending in the card's 9 px muted
  caption, and `.bb-doc-actions` — Facts (a disclosure, `aria-expanded`/`aria-controls`), Read again and
  Remove as small buttons in the row's own #f6f6f7 / ink values and 10 px radius, with a visible focus
  ring. A FAILED row's detail line carries the reason in the reader's language. "Reading…" is a
  `role="status"` caption while a job is queued or running.
- **The facts disclosure** — `.bb-doc-detail`: a white panel in the row's 15 px radius listing the
  approved facts the source currently owns (area · state, expired ones marked) and its pending
  proposals, each with an empty sentence.
- **Remove** — the shared `Dialog`: title, what removal does, and a `fieldset` of two radio cards (Keep
  its facts / Drop its facts, the latter only for `brand_brain.edit`), Cancel and Remove source.
- **Uploading** — the demo's ink submit reads "Uploading…" and is disabled while the file travels.
- **Performance** — "Save as learning" on an insight line is the screen's ghost `sm` button; the saved
  state is a muted caption.
- **Strategy "Brand Brain changed"** — the screen's existing `CustomerBanner` with the Brand Brain
  link and, for `strategy.manage` only, "Reviewed — keep this strategy" as the screen's ghost `sm`
  button beside it (D-398, owner decision Option 1).

No new colour family, font, shadow style, motion or interaction model.

### 6.3.50 Phase 2B-3 PR 6 — DRAFT_IDEAS on the Automations screen and in Control Center (D-461, D-466)

Approved design-system extensions, built only from what the screens already draw:

- **Rule card** — a DRAFT_IDEAS rule whose workspace has used this month's AI automation actions adds
  one muted `typographyTokens.caption` line, "Monthly AI limit reached — resumes next month", under its
  name, as the "(older automation)" caption already sits. No banner, badge or notification.
- **Run history** — a finished DRAFT_IDEAS run adds "Drafted 3 ideas in your content library." in the
  row's existing caption stack, as a plain link to the brand's drafts; a waiting or executing run reads
  "Drafting ideas…" in the existing status badge.
- **Control Center plan editors** (internal, not customer-facing) — the two AI automation caps are a
  `SimpleSection` (simple editor) and a `SectionHeader` group (Advanced) of the existing `Field`,
  `bs-control` select and number input.

No new colour family, font, shadow style, motion or interaction model.

### 6.3.51 Review of #67 — product controls behind the prototype's affordances (D-471)

The prototype's layout wins on every screen. A product control it does not draw is
kept, behind an affordance it already has, and nothing it draws moves for it:

| Screen                    | Moved behind                                                       | What                                                                                      |
| ------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Posts                     | "Filters"                                                          | search, brand, campaign, format, language, platform, exact status, grid/list              |
| Studio (new)              | "⋯" beside Post to                                                 | Video · Article · Thread, template, language, goal, defaults                              |
| Studio (edit)             | "⋯"                                                                | the other AI edits, Compare previews                                                      |
| Media                     | "Filters" / "⋯" beside Upload                                      | kinds, views, search, sort, scope, status, tags / New folder                              |
| Brand Brain               | "⋯" in the hero                                                    | answered n of m, what it understands, layers, counts, Ask about this brand, Brand profile |
| Settings → General        | "More options" / "⋯"                                               | Locale / the other first days of the week                                                 |
| Settings → Team & roles   | "+ Invite" / a row's "⋯" / the member's page                       | the invite form / resend, revoke / address and joining date                               |
| Settings → Plan & billing | "Change plan", "Buy … credits" (in place), "Usage & limits →", "⋯" | plans, packs, the usage tab, the accounting export and cancelling                         |
| Settings → Security       | a related link                                                     | Activity                                                                                  |
| Performance               | "Filters"; after the prototype's content                           | Compare with the previous period; What changed · Why · What to try                        |
| Automations               | after the summary box; "⋯" in the footer                           | the rule's name and brand; the three notes                                                |
| Notifications popover     | "⋯"                                                                | the kind filters, See all                                                                 |
| Copilot drawer            | "⋯"                                                                | the line on how it works, Open the full Copilot                                           |
| Approvals                 | "⋯"                                                                | the policy link, Open in the Studio                                                       |
| Calendar                  | "Filters" / "⋯"                                                    | brand, campaign, status, the zone and count / Add to calendar                             |

Onboarding is the standalone card (`SetupFrame`): Business (the workspace form), Brand,
Teach (learn + review), Accounts, Goal. Every element still not built is listed, with its
effort, in the PR for the owner.

**Round 2 of the review.** The Studio's sticky bar is the prototype's — status · save
state · hint · Reviewer · When · one purple "Send for review" · the round Copilot button
(the floating Copilot steps aside on the Studio, as the prototype's `fabUp`). On an open
post, "Save edit", the first comment, the tone, "Save as template" and Archive are under
the bar's "⋯"; the calendar's Schedule is in the When panel; choosing a campaign files the
post. "Post to" shows every channel, the post's own pressed. Brand Brain's notes are behind
a "Notes" disclosure at the page's foot. Publish time and Campaign share the settings row as
two equal columns until the Pillar exists.

**Round 3 of the review** (the reviewer's work list on `8e6755e`, applied under D-471):

- **Onboarding** — the prototype's five steps and its Ready, each with its own form, the
  "STEP n OF 5" chip and "BrandSpace" in Latin; a step whose data exists shows it prefilled.
- **Copilot drawer** — an opaque white panel docked at the shell's inline end, the credits
  pill (members who may read billing), "Working on: {screen} · {brand}", a greeting bubble
  and three suggestion chips that fill the box and never send. The purple send.
- **Approvals** — the large cover with its caption card under it; Channels · Requested
  time · Campaign; list rows are the cover and two lines. The per-channel previews, the
  request note and the conversation are compact disclosures under the cover (C1). The
  button stays "Approve" with a hint line: approving does not schedule (D-468 (a)).
- **Studio, lower half** — hashtags as "type one, then Add" with a "From Brand Brain" group
  (the existing AI hashtag tool); the post's notes as one compact card under the preview
  (C1); "Will it land right?" with a truthful sub line; the estimate under "⋯"; the Brand
  Brain source lines under the bar's "⋯". On a new post "Save draft" is the one primary
  action, because the product does not autosave (D-468 (a)).
- **Settings → General** — the prototype's field order, one industry field, the chevron as
  a background image (no native ▼), one "⋯" holding the other week days and the locale, and
  the sticky bar's "All changes saved · edit anything and Save turns on".
- **Automations** — "2 · Only if" as chips (one radio per field, the same posted value);
  the tiles in the prototype's words; the action tiles drawn, waiting, before a trigger is
  picked; the rule's name and brand behind "⋯" (opened when the browser's own check needs
  them).
- **Performance** — the KPIs Reach · Engagement rate · Posts published · New followers;
  "Reach, day by day" with one line per channel on one scale (a missing day is a gap);
  By channel, By pillar and Best time to post from the posts' own figures; the posts table
  and the campaigns card. Link clicks are left out: BrandSpace has no link tracking.
- **One date style (C2)** — "Oct 16 · 10:00", "5 Oct – 1 Nov", 24-hour, the year only for
  another year (`apps/dashboard/src/server/prototype-dates.ts`), on every screen that wrote
  a date its own way.
- **The rail** scrolls its active item into view; **Campaigns** draws the prototype's tabs
  always, and its tiles fill the row; **Home** hides the setup checklist once the brand,
  learning and accounts steps are done, and the credits card reads "of N · resets D" with
  its bar. The campaign room's notes are a compact disclosure, as Brand Brain's (C1).
- **Contrast** — the prototype's tan team avatar (`#b8794a`, 3.58:1 with white initials)
  is `#9c6539` (4.85:1, same hue), as D-470 (2) settled for text colours.

### 6.3.52 Review of #68, round 4 — one control system, measured (Gate 1)

The shared controls are the prototype's, and a spec measures them against the
prototype at runtime (`tests/e2e/r4-control-size-parity.spec.ts`; tolerance 0.5px on
lengths, exact on weight):

- buttons are the `.btn` class system (`buttonClass()`); `buttonStyle` is the Control
  Center's only;
- a text field is `9px 12px`, 14px, radius 12, with no stated height, like the
  prototype's;
- a select is the 40px dropdown trigger with the thin chevron (`::picker-icon` hidden);
- one toast (`.toastx`);
- the current rail item's count is a white circle;
- the collapsed rail's squares are centred, and the pill and scroll-into-view measure the
  link inside its label wrapper;
- channel icons include X;
- amounts are written as `formatMoneyDisplay` writes them, dates and times in 24-hour
  Latin digits.

Roles & permissions shows the prototype's seven groups (`T.groups`) on `/permissions`
and on a member's page, over the product's own keys. No key is rendered; every other
permission sits behind "All permissions", by description. The rail marks Team there.

**Recorded deviation.** The collapsed rail's label on hover is the product's `Tooltip`
(shown on focus too), not the prototype's native `title`, which a keyboard user never
sees (WCAG 1.4.13). The full status of every route and surface is in
`docs/R4-PARITY-INVENTORY.md`.

### 6.3.53 Review of #68, round 4 — the Studio, the owner's decisions, the screen fixes (Gate 2a)

**Studio (Step 3).** The first input — words, a hashtag, Design, When — creates the
draft through the same `createManualDraftAction` (same permission, audit, no credit),
and a DRAFT, CHANGES_REQUESTED or FAILED post saves as it is edited through the same
`saveVariantAction` ("Saves as you type" / "Saving…" / "Saved just now"). An APPROVED,
IN_REVIEW or SCHEDULED post still waits for "Save edit": a save there revokes an
approval, withdraws a review or unschedules. "Save draft" is gone; "Send for review"
is the bar's action. One visit is one draft (the idempotency key is the visit's).
Opening the Studio and leaving creates nothing; a template's words alone create
nothing. All four formats are always drawn — dimmed with the reason on a new post,
locked with the reason on a saved one. A scheduled post shows its date and time and
moves in place through the calendar's own reschedule. The preview is the prototype's
card (avatar, handle, ···, a 4:5 frame, the corner Draft mark) and draws a cover
headline. A cost quote is shown with one decimal, rounded up
(`docs/BILLING-AND-CREDITS.md` §13.1). The server saves as typed only a DRAFT,
CHANGES_REQUESTED or FAILED post: an autosave that arrives for a post already in
review, approved or scheduled is refused, so it can never withdraw or revoke anything.

**Owner decisions (Step 4).** Sign-up has one password field with Show and no zone
question (the browser's zone is posted; onboarding step 1 says it and "Change" opens it).
Settings has no Brands row with one brand (the brand profile is one link away from
General). Teach has "Accept all" — each fact's own Accept, in turn. The rail names the
person (email only without a name) with Latin initials. Home's reach change is "—"
unless the previous 28 days were measured from their first day; Home's credits are
Billing's balance, "of N · resets D" and the bar. Media's storage card shows the
meter's exact bytes, the file count and, under a limit, the bar in four parts — Photos,
Videos, AI images, Brand files — regrouped from the rows the meter sums (display only).

**Screen fixes (Step 5).** Approvals: titles and meta wrap; the self-approval reason is
where the verdicts would be; "Preview on every channel", the notes and "Open in Studio"
are under the review's one "⋯"; the queue has no "⋯" (the rules are Settings →
Approvals). Automations: no line above the first rule; the switch turns in place; the
sub-line is "Listens to … · Ran N times · last …" (the rule's name is the line's
hover title); the prototype's trigger titles. The rule dialog is set at the
prototype's normal line height, and when the product's longer list scrolls, it scrolls
above the prototype's Cancel/Save row, so Save is always in the frame; and "Only if" draws its four chips before
a trigger (three waiting until "When" is chosen). Teach: the prototype's upload tile
(no native control), and a long step scrolls inside the card with its footer on
screen. Media: no "⋯" beside Upload — "New folder" and the brand kit are in the
Filters panel. Brand Brain: the brand's notes are under its "⋯". Performance: what
changed / why / what to try lead the Insights tab; the posts table shows covers.
Copilot: "Working on" wraps. Settings → General: the save bar is the column's last
row, after the note, and stays on the frame's bottom edge as the page scrolls; at the
very end it rests on the page's 40px bottom padding, below the settings nav, as the
prototype's bar (drawn after the whole settings grid) does.

**Recorded interpretations for the owner to correct.** "Extra row" on Approvals is read
as the two rows under the cover; "extra ⋯" as the queue's. The Business recap shows
every configured industry; the suite's configuration holds two.

### 6.3.54 Review of #68, round 4 — the NOT PORTED pages and the PARTLY rows (Gate 2b, D-473)

**Settings.** Approvals: "Who approves" — each member of the team, marked "Approves",
"Approves others' posts" or "Doesn't approve" from the existing eligible-reviewer rule,
with "Edit" to Team — over the two policy rules as switch rows. AI: the writing language
as two chips (the same `defaultLocale`). Data: the prototype's rows, the retention card
and the danger card with its inline confirmation (the server still checks the name and
the password). Security: one card of rows (two-step, devices, the activity log). Publishing
defaults: channel chips, the suggested times as a segmented choice with "Other" and its
time field. Notifications: the event table with its "In app" column only (the Email
column is BLOCKED). Accounts: a row per account (channel tile, status pill, "⋯" with its
facts, Check and Disconnect) and a "Connect" row per platform not connected; the full
connect form is behind the card's "⋯".

**Notes.** Two panes: "For you" and "Other open" on the left, the chosen thread
(`?thread=`, else the first) on the right with its subject, Open, Resolve / Reopen, the
assignment, due date and Mark read under "⋯", the messages and the composer
(Mention, Important, Post). PR D (Notes 1, D-495): the composer's "@ Mention" button exists and
opens the people list; until then the @ list inside the text field did that job alone.

**The campaign room.** One page: the head (name, status, the facts line, published of
total, Edit · Start now · + New post · "⋯"), "Linked to" (the objective, a link to
Strategy when the campaign came from one), the brief, the paused line, and "Post
results" — every post by date with its reach, engagement rate and clicks over the
campaign's dates (the existing `topPosts` query, one metric at a time; "—" where nothing
was measured) and its status. The goal card is left out: a campaign stores no target.
Content by status, the calendar, the files, Performance (with the headline results) and
Activity are behind "⋯", and a strip moves between them once one is open.

**Strategy.** "This strategy" / "Next strategy" as the prototype's period switch. This
strategy: the gradient hero (accepted on, basis, the summary, "From your setup goal",
the channel mix with its reasons behind "Why this mix", Copilot, "Plan the next
strategy"), the Brand Brain alert as one line, "Built on Brand Brain" (audience and key
messages, each with Open) beside the pillars (dot, share, the planned bar, "↳" the
reason), the month as week cards with their three actions, and the evidence behind a
disclosure. No strategy yet: the prototype's card with "Plan a strategy". Next strategy:
the start title, "Let BrandSpace draft it" holding the proposal form, and each AI
proposal as the prototype's draft (tag, title, "Why", Accept / Dismiss / Propose
learnings, its pillars as chips). The weekly number and "Early signals" are left out
(owner).

**Look & voice.** The logo on two 72px tiles (ink and cream) with "Replace" (the file
button; sending appears once a file is chosen) and the library pick behind "⋯"; the
colours as 52px swatches that are the colour picker, the hex under each (still
typeable), × and the dashed "+"; the voice words as chips; the fonts as one card of two
language columns — each slot a row of chips drawn in their own face, the sample in the
chosen pair, and the uploaded fonts with their name field, status, Replace and Remove.
Brand templates are left out (owner).

**PARTLY rows closed.** Settings → General: "Business name", "Time zone". Publishing log:
the "Publish" eyebrow, "Publishing log", the prototype's subtitle, the segment at its own
width (its Accounts view is reached from Home and the Calendar; see the owner's review below). Brand Brain chat: the greeting names the brand; the scope pill,
the area's details and × appear only when the chat is scoped to an area. Sources: the
counts in the row's chip ("6 approved · 1 to review · Facts"), no "Ready" pill (only
reading or failed), the upload card at the prototype's first column, sending once a file
is chosen. Plan & billing: "Storage (GB)", "Usage & limits" behind the card's "⋯".

**After the parity pairs.** The campaign room sits under the Campaigns heading, as the
prototype draws it. Strategy's eyebrow is "Plan". Settings → Accounts: the row's title is
the platform and its line is the handle; the brand facts are in the row's "⋯"; the
publishing history is Accounts' own view behind the frame's "⋯" (`?history=1`, see the
owner's review below); Disconnect is the danger button. Notes: "Post", "On a post / campaign / the brand / a file", "Open", and the
prototype's reply hint. Posts: an image card shows its cover's headline over the picture
(the first slide's `headline`, which Studio already stores) — no headline, no overlay.

**The owner's review of Gate 2b (item 4, a–i).** Each product control the prototype does
not draw moved behind an existing affordance (D-471); none was deleted, and no
permission, API path or schema changed.

- (a) Look & voice: the parity fixture carries the brand's logo, four voice words and one
  rule. Each voice row is one field — the reader's language — and the other language opens
  from the row's own "عربي" / "English" chip, for that row only.
- (b) One settings frame, one place for the bar: General, Approvals, AI, Notifications and
  Publishing defaults each end in the form marked `.bsp-sg-form`, so the save bar sits on
  the frame's bottom edge (the prototype's sticky range) and its end keeps clear of the
  floating Copilot. With several brands each brand keeps its own form and bar (a recorded
  deviation: the prototype draws one brand); every bar sits on the frame's edge while its
  form crosses it, and the last brand's closes the column.
- (c) Data: the prototype's three rows first, in its order — Export all your data, Data
  retention (the product's own rule), Delete workspace — then one "More" holding the
  product's other rows and its retention control.
- (d) Publishing defaults: the times as chips (the configured suggestions, then "Other",
  which opens the time field; there is no native time input otherwise). "Best time
  automatically" stays left out. Post templates are their own view behind the frame's
  "⋯" (`?templates=1`). A chosen channel is drawn as the chosen chip.
- (e) Security: compact rows (the requirement is one switch row with its Save at the
  end), and one name on the page and in its messages: "Two-step verification".
- (f) Off the surface: the campaign's Notes (under "⋯", `?notes=1`; a link to one thread
  still opens them), Accounts' "Publishing history" (under "⋯", `?history=1`), the
  notifications popover's "⋯" (its title opens the full page, where the kinds are tabs and
  Mentions is the Notes inbox), the Copilot panel's "⋯" (its title opens the full Copilot,
  whose page carries the line on how it works) and the Publishing log tabs' "⋯" (its
  Accounts view is opened where it is needed — Home's attention items and the Calendar's
  readiness fix — and Settings → Accounts holds the accounts themselves).
- (g) The Copilot's "Working on: <screen> · <brand>" is one line, its whole text on hover.
- (h) The Publishing log shows a count on every tab, zero included.
- (i) Arabic: the brand switcher's caption is "العلامة النشطة", which fits; a person's
  initials are Latin in both languages (the name when it has Latin letters, else the
  address — `personInitials`).

**The rail's glide (a product defect the owner saw on staging).** The rail is drawn again
on every page. The pill took over the current item only after the item had been styled,
so the new page's first frame painted the item's own dark fill and the `.bsp-nav`
background transition then faded it while the pill glided in: the destination flashed
dark under a moving pill. The pill now takes over (`data-ind`) before the first
measurement. `r4-rail-active.spec.ts` fails on any frame where the current item paints
its own fill while the pill is in charge.

### 6.3.55 Round 4, Step 7 — what the flow walk on a fresh workspace changed

- **Business step (7.1).** The step asks its two questions; the workspace address under
  "More" follows the business name (or, for a name with no Latin letters, the account's
  address) until the person edits it, so Continue no longer stops on an empty required field
  the step never asked for. The server still validates the address and reports one taken.
- **Teach (7.1) and Team (7.6).** "We understood one thing · review it" and "1 person" in
  the singular (en + ar).
- **The Studio's media parts (7.2) — AN APPROVED DESIGN-SYSTEM EXTENSION.** The Design
  tab's media list, the "Add media" sheet and the carousel slides kept the retired
  full-demo `cs-*` scale (8–10px) and read variables only `.content-page` set, which no
  Studio page renders any more: the sheet's chosen tab was white on white. They now take
  the platform's own label, hint, segmented control, chip and button (`prototype.css`,
  "Step 7 (flow 7.2)"); no markup or test id changed except the buttons, which are
  `buttonClass`.
- **The "When" panel (7.2)** is a dialog: Escape closes it and focus returns to the "When"
  that opened it.
- **An upload from Design (7.2)** returns to Design; a file already in Media says so ("This
  file is already in Media. Choose it from the library.") instead of a generic conflict.
- **Media → "Use" (7.4).** The Studio's notice says the file comes "from Media" (it said
  "from Creative Studio" for an upload).
- **Brand access (7.6)** keeps its native radios and checkboxes (it works without script),
  drawn in ink rather than the browser's blue.

### 6.3.56 Round 5 (A) — the Studio under a slow link

Behaviour, not composition. Two states the prototype does not draw, in its own language (D-468 c):

- **The new post's time panel opens at once.** The prototype's "When" popover (the editor's own
  `bsp-st-when` panel, the same date and time controls) opens on the first press while the draft is
  still being made; a "Set" pressed there is handed to the draft's panel, which sets it. Drawn under
  whichever "When" opened it, as the editor's.
- **The format and the channels on a draft (round 5 B, D-478).** The prototype's format switch is
  live while the post is a draft (the lock and its reason come with the review). A channel not on the
  post is the prototype's `.chip`, pressed to add it; a channel on the post keeps its tab and gains the
  tag chip's own `✕` (`bsp-st-tag-x`) inside it, with Delete from the keyboard (a tab list holds tabs
  only). A refusal is one `bsp-st-hint` line under the switch (`studio.shape.*`, ar + en).
- **What setting the time does (round 5, item 4, D-479).** One `bsp-st-when-note` line above the date
  and time ("Setting a time schedules this post now."), and on a scheduled post the bar's note says
  what an edit needs and what saving does (`studio.when.*`, ar + en).

### 6.3.57 Round 5 (C–F) — contrast, the calendar popover, speed, and the review of the last pairs

- **C · Selected states keep their words.** The Brand Brain key question, once chosen, replaced only
  the shared pressed chip's fill (`#f6f3ff`) and kept its white text; it now carries the chip's own
  ink `#111114`. A sweep of every chip, tab, segment and toggle on the customer screens (selected,
  hover, focus and disabled; en + ar; 1,020 readings) found no other failure: the rail's 69 readings
  are its labels over the pill, a separate element, which F4 measures. Guards:
  `tests/unit/r5-selected-state-contrast.test.ts` (a rule that fills a selected state must set its
  text colour) and `tests/e2e/r5-selected-contrast.spec.ts` (computed contrast, WCAG 2.2 AA).
- **D · The calendar's popovers stay inside the frame.** The prototype's placement (`.bsp-cal-pop`
  under the chip, `.bsp-cal-popx` on the day) is kept wherever it fits. Where it would cross the
  window, a clipping ancestor or a fixed bar, it moves up above the chip, or inward along the row
  (mirrored in Arabic), by exactly the overflow. `tests/e2e/r5-calendar-popover.spec.ts` opens a
  post on each of a month's last seven days.
- **E · A press shows at once.** The rail's pill glides to the pressed item on the click, as the
  prototype's does, instead of when the next page arrives. A button-shaped link waiting for its page
  is pressed (`scale: .97`, the prototype's own press amount) and the cursor says it is working; a
  Create menu row keeps its hover fill. Hovering or focusing a rail item, a Create menu row or "New
  post" fetches the page (D-480). No new visual element.
- **F1 · Approvals.** The cover draws a headline only when the post's design has one
  (`review-cover-headline`); otherwise the picture is shown as it is.
- **F2 · Publishing log.** Each row is the prototype's `.row` in its `.card`: thumbnail, title, one
  meta line, the reason when there is one, the status pill and ONE primary action (reconnect, retry,
  reschedule, Results or Open, in that order of need). Everything else the old row carried — the
  readiness and review lines, the account, the post link, copy, cancel, the second action — sits
  behind the row's own "More" affordance (D-471), unchanged in behaviour.
- **F3 · Voice words.** Each word is a chip with its own "×"; one "Add a word" field adds one or
  more (commas split). Only the reader's language is written.
- **The Studio's time panel closes once the time it set has landed.** Since A the editor stays
  mounted through the schedule's answer, so the panel stayed open and the next "When" closed it
  instead of opening the reschedule; it now closes as the post's time changes, as it did when the
  page was re-made.
- **F4 · The rail's label through the glide.** A label is white while the pill covers more than
  half of it and ink otherwise, frame by frame, instead of switching on `aria-current` 0.26 s
  behind a pill that takes 0.44 s. Counts follow the same rule. `tests/e2e/r5-rail-label.spec.ts`
  reads every frame of four moves, en + ar.

### 6.3.58 Round 6 — formats a new customer can use, and the prototype's size at every screen (D-481)

An approved design-system extension: the prototype draws the format switch and the channel chips
but never a format or channel that cannot be used, so the refused state is built in its own
language, with nothing new but the dimming.

- **A refused format or channel is dimmed before the press.** `.bsp-seg` buttons and `.bsp-chip`
  chips marked `data-unavailable` take the existing disabled look (`opacity: .45`) and stay
  pressable (`aria-disabled`); the reason is the control's title.
- **The reason sits beside the control.** One `.bsp-st-hint` line under the switch names the
  formats the chosen channels cannot all carry. A press on a refused format or channel opens one
  `.bsp-st-hint.bsp-st-fit` row: the reason, and the fix as the prototype's own small secondary
  button when there is one. New post (`content-format-*`) and draft editor (`editor-shape-*`) alike.
- **The accounts line.** Under "Post to", one `.bsp-st-hint` line, full width, wrapping after the
  chips: which chosen channels still need an account (with the Integrations link, in the purple
  link ink `#5312c4` the prototype uses for text links), and which cannot be connected yet.
- **The Control Center warning** is the admin app's existing warning `Banner`, above each page.
- **The onboarding card is capped at the prototype's height.** A step that scrolls inside its card
  grows to `min(100vh - 64px, 836px)`: the prototype's 900 px stage less its 32 px padding each
  side, so at a 1080 px window it no longer reaches 1016 px.
- **Measured at five screens.** `tests/e2e/r6-viewport-sizes.spec.ts` opens the prototype and the
  product side by side at 1280×720, 1366×768, 1536×864, 1920×1080 and 2560×1440 and compares the
  sign-in and sign-up cards, every onboarding step (width, padding, heading, field and button
  height) and the app shell (rail, item, title, Create). Parity pairs are taken at 1920×1080 as well
  as 1440×900 from this round on.

### 6.3.59 Batch 7 (A) — the name Brandspace, one scroll, and uploads that say what happens (D-482, D-483)

Approved design-system extensions; the prototype draws none of these states.

- **The name (D-482).** The lockup is unchanged (the existing icon and the typed name); only the
  name reads "Brandspace". The owner's new mark was tried and not adopted; the deviation recorded
  above under "The demo's CSS mark becomes the OFFICIAL BrandSpace logo" stands as written.
- **One scroll (D-483, A2).** No new treatment: `display: flow-root` on `.bs-ambient-host`, the auth
  page held to the window with the card scrolling inside itself, and the existing `.bsp-wz-scroll`
  on every set-up step.
- **Uploads (D-483, A3/A4).** Built from what ships: the rules line is the tile's own second line
  (`.bsp-wz-up-s`) or a `.bsp-up-rules` caption; the state line is `.bsp-up-status` in the
  existing hint style, red for a refusal (`data-tone='error'`). The wizard logo tile keeps its
  dashed square and shows the image inside it, with the name and two small secondary buttons
  (Change, Remove) beside it (`.bsp-wz-logo-ctl`). Teach's files are a plain list under the tile
  (`.bsp-wz-srcs`), one row each: name, state, and the reason on a second line.
- **Time zones (D-483, A5).** The searchable select's row keeps its two ends: the city where the
  label was, the UTC offset where the identifier was.

### 6.3.60 Batch 7 (B) — the prototype at 0.88, a scale-only deviation (D-484)

**An authorised deviation of SCALE only.** Every route keeps the prototype's composition, nesting,
colours, motion and geometry formulas; every length is the prototype's × 0.88, rounded to the
nearest 0.5px, and type is never below 11px. The tokens carry the prototype's own values in their
names (`--bsp-px-N`, `--bsp-rem-N`, `--bsp-fs-N`), so a reader can still see the transcription; the
transcription tests read them back in prototype units, and the browser size checks expect the
product at prototype × 0.88. Not scaled: breakpoints, hairlines, motion offsets, focus outlines. The
customer frame fills the window at every width.

### 6.3.61 Batch 7 PR C — the publish-time popover, the entry screens at 0.80, the logo slot

**"When should it go out?" (`Main.dc.html` lines 343–349, `WHV` lines 2310–2321) — PORTED.** The
glass popover, the title, the choice cards (`border: 1px solid #ececef` on `#fff`, chosen `#7935fe`
on `#f6f3ff`, radius 12, padding 8/10, label 12.5px/600, line 11px `#6a6a72`), the date and time pair
(`1fr 110px`), the "When your audience is active" chips (`min-block-size: 28px; padding: 3px 10px;
font-size: 12px`), the note and "Done", at 0.88 like every customer screen. Recorded uses of D-468:

- **(a) Owner decisions that change the copy.** The footer follows D-488 (a post approved after its
  time is approved and NOT scheduled; "pick a new time"), not the prototype's "the post goes out as
  soon as it's approved and you're notified". On a brand without approval it says choosing a time
  does not schedule (D-487).
- **(a) "Right after approval" (D-489)** is drawn only where the post still needs approval; the
  reviewer named is the default reviewer, or "your reviewer". While it is chosen the date and time
  are hidden, as the prototype's `isPick` hides them.
- **(c) States the prototype does not draw:** saving / "That time has passed" / locked in review /
  failed, and "Remove the time" while one is stored — one line in the note's own type
  (`.bsp-st-when-foot`, `.bsp-st-when-clear`); the Studio's Schedule press inside the popover
  (B1.2), the existing purple small button.
- **Left out until real data exists (D-490):** "Best time automatically" and the chips. They are
  built and render only from enough real provider engagement on every channel of the post; no
  connector is real yet, so they are hidden everywhere today. Pairs with three choices use fixture
  data.

**Entry screens at 0.80 (D-491) — a scale-only amendment of §6.3.60.** Sign-in, sign-up, forgot
password, check your email, verify, MFA, the workspace chooser, invitations and every wizard step
are the prototype × 0.80 through the same tokens, redefined on `.bsp-auth`; type never under 11px.
The password hints (`PasswordField`) keep their composition; their invalid negative margin is now
`calc(-1 * …)` and their line height holds the text (1.5).

**The Look & voice logo slot (D-493) — (c) states the prototype does not draw.** "Checking
{name}…" while the scan runs, the logo once it passes (attached by the slot), and why a file was
refused — one line in the slot's muted type (`.bsp-lk-muted`), no new treatment.

### 6.4 The chart primitives — a new visual treatment, and the reason for it

Rule 4 says a new component is a last resort carrying a recorded reason. This is that reason.

**There was nothing to reuse.** No approved demo screen contains a chart of any kind, and `packages/ui`
shipped none. Analytics without a trend line is a table, and a table alone is not what the module is for.

**Rule 5 is what shaped them.** The obvious design — one colour per series, a legend — needs a palette,
and the palette was measured rather than judged:

| Candidate                        | Result                                                                             |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| `#7935FE` (brand purple)         | **PASS** on every check: contrast, lightness band, chroma floor                    |
| `#FFDD15` (brand yellow)         | **FAIL** — 1.31:1 against the chart surface, and outside the usable lightness band |
| `#7935FE` + a second purple step | **FAIL** — the pair is below the normal-vision separation floor                    |

Inventing a third hue to make a legend work would be a **new colour family**, which rule 5 forbids
outright and which CLAUDE.md §4 forbids independently: purple is the single primary colour and yellow is
an accent that is never text without its darkened token.

**So the charts are single-hue, and identity is carried by something other than colour.** Each series is
named by its axis label and, where there are few enough, by a direct label at the start and end of the
line. Every chart ships with `ChartDataTable` — the same figures, in a real table, in the accessibility
tree — so a chart is never the only way to read a number. A gap in the data is drawn as a GAP rather than
a point at zero, because a bucket with no reading is not a measurement of none.

**RTL is a coordinate transform, not a second chart.** The same geometry is mirrored, so an Arabic
reader sees the same shape running the direction they read; nothing is re-authored and the two cannot
drift apart.

`ChangeIndicator` pairs an arrow GLYPH with its colour for the same reason, and renders nothing at all
when there is no comparison — an indicator with no baseline would be a direction with nothing behind it.

---

### 6.5 Phase 8 — the Brand Selector, and a conflict worth recording

**THE COMPONENT.** `BrandSwitcher` (`packages/ui/src/switchers.tsx`) is the workspace card's sibling,
not a second navigation system: the same `DropdownMenu`, the same `trigger="card"` surface, the same
`layoutTokens.railAvatar` tile, the same two lines of copy, the same tick-plus-`aria-current` marking
that never relies on colour alone. Two differences, both necessary and neither a new language:

- **The glyph.** `TagIcon`, drawn in `packages/ui/src/icons.tsx` to the same 24-unit box, 1.75 stroke
  and round joinery as every other icon in that file — §4.2 rule 5 forbids a second icon style, and a
  borrowed glyph is how one starts. A tag rather than a swatch because a brand here is an IDENTITY
  APPLIED TO WORK, not a colour.
- **The items are forms.** The workspace switcher navigates, because switching workspace rewrites the
  session the server already owns. A brand selection is remembered in a cookie and a link cannot set
  one, so each option posts to a server action — exactly the markup shape the profile card's sign-out
  already uses in the same rail.

**THE CONFLICT, STATED RATHER THAN RESOLVED SILENTLY.** The Phase 8 brief describes the Workspace
Selector as living "in the top bar" and asks for the Brand Selector beside it. In the IMPLEMENTED
product the Workspace Selector is `AppShell`'s `headerStart` — the rail's identity block (D-59) — and
the top bar carries review, notes, notifications, Copilot, the language square and the create action
(§9, §10; D-276 replaced the search control, which had no domain behind it).

Both instructions cannot be followed at once. The brand selector went to the RAIL, beneath the
workspace card, because:

1. "Beside the Workspace Selector" is the more specific instruction, and it is the one the brief
   repeats ("must visually belong beside the existing Workspace Selector").
2. A selector in the top bar would be separated from the thing it is scoped BY, and would add a
   second place where scope is chosen — the "second navigation system" the same brief forbids.
3. The rail's `headerStart` already renders in the mobile drawer, so the selector is usable on a
   phone without a desktop-only control being invented for it.

The order is containment: a brand lives inside a workspace, so it reads underneath it.

### 6.6 Phase 8 — media inside surfaces that already existed

Three ported or extended screens learned to show a real picture, and none of them was redesigned to
do it. The rule followed in every case: **the frame stays, the fill changes.**

- **`AssetMedia` and `AssetThumb`** (`packages/ui/src/media.tsx`) fill exactly the boxes
  `AbstractMedia` and `MediaThumb` fill — same size, same radius, same overflow — with a customer's
  bytes instead of a gradient. The abstract artwork is not replaced and is not deprecated: it is what
  a text-only post and every design-system fixture want, and a post genuinely without media must not
  look like a post whose media failed to load.
- **The post card, list row, calendar chip and detail drawer** each render through one pair of
  helpers, so no two of them can disagree about what a post looks like. `PostRecord.mediaSrc` is an
  opaque, expiring, per-viewer download grant — never a storage key and never a signed URL in a
  column.
- **`PostStatus` gained `PARTIALLY_PUBLISHED`** (D-201). This is a design-system CHANGE rather than
  an extension, and it earns that: the Calendar now reads the canonical slot, a post that went out on
  one platform and failed on another is neither published nor failed, and a card's accessible name
  states its status in words — so picking one of the two would announce the wrong thing as fact.
- **A plain `<img>` is used deliberately.** `packages/ui` is the design system and has no framework
  dependency; a Next.js image component here would make the package unusable outside that framework
  and would try to optimise a same-origin, short-lived, per-viewer grant, which is not a static asset
  and must not be cached by an optimiser.

### 6.7 Phase 9 — the one screen that is deliberately NOT ours

The development payment provider's hosted page (`apps/api`, `/billing/checkout/:id`) is **unbranded
on purpose**, and that is a fidelity decision rather than an omission.

In the story it is telling it is somebody ELSE's site: a real hosted checkout lives on the provider's
domain, and that separation is the whole PCI argument. Dressing it in BrandSpace's design system
would teach the team — and every screenshot, and every reviewer — that the payment page is ours, when
the entire point is that it is not. It uses system fonts, no tokens and no `packages/ui` component,
and it is not registered at all when `APP_ENV=production`.

It is listed here rather than left unexplained because a reader scanning for unstyled surfaces would
otherwise find it and reasonably file a bug.

### 6.8 Phase 10 — the Control Center's Integrations Hub

The manifest above covers CUSTOMER routes. The Control Center has never had a demo reference of any
kind — it is not in the Landing repository at all — and its screens have been composed from
`packages/ui` and the `admin-shell` primitives since Phase 2A. **Integrations** continues that, and is
recorded here because it is the largest admin screen added since.

**Composed from:** `PageIntro`, `SectionHeader`, `DataTable`, `Cell`, `EmptyState` and the existing
console button, input and typography styles — the identical composition the Secrets, Plans, Providers
and Routing pages already use. Nothing new was drawn.

**Two rules it follows that are easy to get wrong on a status screen:**

- **Colour is never the only carrier of meaning** (WCAG 2.2 AA 1.4.1). Every state is a WORD first and
  a colour second: "Active", "Not active", "Complete", "Incomplete", "Working", "Failed", "Never
  tested". A reader who cannot distinguish the two greens still reads the row correctly.
- **A refusal is a sentence, not a disabled control.** When a development double cannot be activated in
  production, the page says why and what to do instead. A greyed-out button teaches nothing, and an
  owner evaluating vendors is exactly the reader who needs the reason.

**The detail route** (`/console/integrations/[category]/[providerKey]`) is the same composition again,
with the masked-credential table using the console's existing mono-caption style for the hint and the
fingerprint. The change-reason input is the existing `inputStyle()`; the activate and disable controls
are `primaryButtonStyle()` and `secondaryButtonStyle()`.

**The configuration form added by the Phase 10 correction is composed, not drawn.** Every control is
the console's existing `inputStyle()` with `.bs-control`, laid out with the same label-above-field grid
the Secrets and Configuration pages already use; the generated-values table is the same `DataTable`.
Nothing new was created for it, which is why there is no new component to record here.

**Three things about it are product decisions rather than visual ones**, recorded because a reader
scanning the form will notice each and might reasonably file a bug:

- **A secret input is always empty, including on a provider that has one saved.** It is not a rendering
  oversight; nothing in this product can read a stored value back to pre-populate it. The field's help
  text says so, and the placeholder says what an empty box means.
- **A generated value renders as a read-only row, not an input.** A webhook URL is the address of one of
  our own routes, so an input for it would be a way to redirect a payment callback.
- **The form is generated from the registry.** A provider that declares no settings and no credentials —
  which is every development double except the payment one — correctly shows no form at all.

### 6.9 The Control Center's Simple mode (D-307 … D-314)

**An APPROVED DESIGN-SYSTEM EXTENSION, not a port.** As §6.8 says, no Control Center screen has a demo
reference, so the owner's Simple presentation of every console route was built under §6.2 from the
platform's own language. It is a starting point the owner can correct in the parity pass.

**Composed from:** `AppShell` (unchanged, plus one optional `hidden` flag on a nav item — below),
`Card` (`plain`, `soft` and `lavender` tones), `SectionHeader`, `ContentGrid`, `Stack`, `MetricCard`,
`StatusBadge`, `Banner`, `Field`, `LinkTabs`, `Avatar`, `buttonStyle`/`buttonClass`, `inputStyle` and
`textareaStyle`, with `surfaceSoft` rows at `radiusTokens.control`. No new colour, shadow, font, radius
or interaction model.

**What is new, and why each is the smallest possible addition:**

- **The mode switch** (`apps/admin/src/components/mode-switch.tsx`) is `LinkTabs`' treatment token for
  token — the `surfaceMuted` track, the raised `surface` pill with the `brandPurplePressed` label and
  `shadowTokens.card` — at the top bar's 38px control height. It is a separate component only because
  the semantics differ: a choice between two states is a group of `aria-pressed` toggle buttons inside
  a form (it works without script and reaches the server), not navigation.
- **`ShellNavItem.hidden`** (`packages/ui/src/app-shell.tsx`). A route the shell knows for its top-bar
  title and longest-match but does not draw. Needed because Simple mode must title an Advanced screen
  opened by URL without putting the technical list back in the rail. The customer dashboard never sets
  it; its navigation renders exactly as before.
- **Guided setup steps** are numbered `Card`s whose header action is a `StatusBadge` (Done / To do /
  Not possible here). Each status is READ from the Integrations Hub's view, never remembered.

**Removed, not added:** the Control Center's top bar no longer renders `TopbarActions` (search, bell,
"+ Create"), and the component is deleted from `packages/ui` because nothing renders it (D-309). The
customer top bar (`TopbarLink`, `TopbarCreateMenu`) is untouched.

**Status is a word first** (WCAG 1.4.1), exactly as §6.8: Connected, Test stand-in, Needs attention,
Setup required, Disabled, Operational, Not measured here. A phone gets cards, not shrunk tables: every
Simple list is a `ContentGrid` of cards that reflows to one column.

**Proven** by `tests/e2e/owner-simple-mode.spec.ts` — every Simple screen in English and Arabic, `dir`
asserted, axe (WCAG 2.2 AA tags) clean, and no inline-end overflow at 390px — and by
`tests/unit/owner-simple-mode.test.ts`.

### 6.3.62 PR D — Group A of the interaction parity audit (D-495 to D-500)

Forty-three audit rows, each from the prototype's own markup at 0.88 (row by row in D-495). The
design-system additions, and why each is new:

- **`ChipListbox` (`packages/ui/src/chip-listbox.tsx`) — a component addition.** The prototype's
  chip that opens a 220px glass list of `role="option"` rows (Studio S4 campaign, S5 reviewer;
  `Main.dc.html` lines 352 and 529). `DropdownMenu` is a menu of actions and `SearchableSelect` a
  typed combobox; neither is a single choice that keeps a value, so this is new. Its value travels in
  a hidden input, so the forms post what the old selects did. Keyboard: the WAI-ARIA listbox pattern.
- **`PrototypeMenuButton` (`packages/ui/src/prototype-rail.tsx`).** A menu row that answers with a
  toast (Shell 4's balance, Shell 5 and 6 at a limit): the same `.bsp-menu-item` row, `muted` greys
  it (12.5px/600, `#8a8a92`, as `atWsLimit` draws it) and keeps it pressable so it can say why.
- **The rail host (`CustomerFrameHost`).** The page's `CustomerShell` publishes the rail model; the
  locale layout draws the aside, the ambient background and the floating Copilot once, so the rail
  and its pill survive a page change and the pill glides from where it was (`useRailPill`, MO2).
  Server rendering is unchanged; the host takes over at the visit's first page change, so a loaded
  page's rail is never replaced (D-502).
- **`SegmentPill`** re-measures when a segment is added or removed and when any segment's own box
  changes (the preview channel-tab bug); the rail and the Control Center's nav pill do the same.
- **The rest compose existing pieces:** the decided noticed card (`.bsp-home-decided`, the card's
  own geometry on `#f7fbf8` with its `p-ok` pill, `Main.dc.html` 273–277), Strategy's "How it's
  going" (line 1126–1133: the 8px dot, 130px name, 8px track, 44px figure, "Best"), its busy card
  (line 993), the cadence (line 1070), the Voice card's "Open area →" and purple "n waiting" chip
  (line 874), the reason box (line 834), Settings' add-a-brand card (line 1354), and the safe-zone
  bands on a 9:16 preview (D-500).

Recorded uses of D-468: Strategy's "How it's going" spans its card because the card's other half —
the monthly review — is Strategy 8, deferred (D-497). "Explain" opens Performance with the Copilot
over it (the prototype opens both in one state change). The set-up key's "Copy" is on Settings →
Security only; the entry-card set-up page has no toast host.

**Review of #75 — approved design-system extensions (§4.2), from the platform's own pieces:**

- **The brand menu stays inside the frame.** `.bsp-bmenu` is capped at what the frame leaves under the
  card; its brands scroll in `.bsp-bmenu-list`; its heading ("Brands · used/allowed", the
  prototype's `L.brands`) and "+ Add a brand" keep one line each. The prototype draws a short list
  and never a long one.
- **D-501's plain card** is the existing one-brand `PrototypeBrandCard` — no new visual.
- **Choosing a workspace with many of them.** The rows scroll inside the entry card and "Create
  workspace · n/limit" stays at its foot; the window never scrolls (batch 7, A2's one-scroll rule).
- **Media's upload dialog** uses the Look card's own file button (`.bsp-lk-file`, the prototype's
  `label.btn.sm.sec` over a transparent input), lists the chosen files by name before sending, and
  labels the brand select "Brand". No new control.

### 6.3.63 PR E — Group B of the interaction parity audit (D-496, D-503)

Fifteen audit rows plus Home 2, each from the prototype's own markup at 0.88 (row by row in D-503):

- **The campaign dialog** (Shell 7, Campaigns 1, 15, 16, 21; `Main.dc.html` L1571–1593): a 560px
  card, radius 28, `padding: 24px 26px; gap: 16px`, over the rule builder's veil — its own classes
  (`.bsp-cp-*`) because its size and spacing differ from the 640px rule builder; the same
  address-driven behaviour (`?new=1` over Campaigns, `?edit=1` over the campaign). The objective and
  channel chips are the Look card's no-script chip (`.bsp-chip.bsp-lk-chip`, now also for
  checkboxes); "Planned posts" − n + and the two-step "Archive" are the only new client pieces.
- **Home 1, 2, 4**: one `.bsp-row` per named post (pill, sentence, action), "and N more" as a last
  row; "Retry" is the Publishing log's own form posted in place; the noticed card's footer is the
  prototype's two buttons.
- **The Notes popover** (Shell 1, 2; L152–161) is the bell's card (`.bsp-ntf`, D-297): the same 340px
  glass, head, rows and foot — the prototype draws the two the same.
- **Strategy 6** (L1116–1125): the 150px name column, three month columns and 28px tracks, bars by
  kind (`.bsp-sp-tl-*`); the month labels take `#6a6a72` as D-470 darkens `#8a8a92`.
- **The first-visit hint** (Brand Brain 1, Strategy 1; L759, L977): `.bsp-hint-card`, transcribed.
- **Auth 8** (Auth L183–185): the wizard's own chip, dashed for "+ Add your own", and the field row
  across the grid with "Add" at 80px.
- **Settings 3** is one more `CheckboxRow`; **Studio S9** is the existing count with the configured
  range.

Recorded uses of D-468: the campaign dialog keeps the product's brief (both languages, D-292's
prefill) and, when editing, the status — the prototype's dialog draws neither; a brand choice
appears only on "All brands" with several brands (D-191). Left out, for want of a feature: the
dialog's goal metric and KPI target (D-473), pillar and Brand Brain fact chips, and "End campaign".
"Archive" is offered for any live campaign, as before, not only a planned one (Q5). The noticed
card's View evidence, Give to Copilot and Dismiss leave Home (they remain on Intelligence and
Performance). A post in review is named without channels: a post has no channels until it is
scheduled.

### 6.3.64 Fix PR 2c — the screen fixes (D-506)

- **The Copilot button stays FLOATING, as the prototype draws it (Q2, owner's answer (c)).** Its
  place and size are unchanged (`Main.dc.html` L1483: 48px high, fully round, 24px from the frame's
  corner). One recorded DEVIATION, for this answer: the page's end padding is raised from the
  prototype's 40px to 88px (the button's 24px offset and 48px height, plus 16px), so the last row
  of every page can be scrolled fully clear of it. Rows passing under it while scrolling is
  accepted. It also steps aside while a modal dialog or drawer is open, as it already did for the
  Copilot panel. Measured in `tests/e2e/fix-2c-screens.spec.ts` on the longest table (Performance →
  Posts), en and ar, at 1280, 1536 and 1920: the last row ends above the button.
- **Pause on the campaign card (a PORT).** The prototype's card toggle (`toggleLabel` / `toggle`,
  L3673): `.bsp-camp-toggle`, a 6px gap, `padding: 6px 4px`, 12px / 600, `#55555c`, the pause glyph,
  before "Open", on an active card for a person who may manage campaigns. ~~"Resume" is left out: a
  paused campaign is resumed through Edit, as before.~~ **Resume is ported too (final review,
  D-543):** the same toggle with the play glyph, "Resume" / «استئناف», on a paused card, the same
  permission; one press runs the campaign again.
- **The workspace list rests on whole rows (a state the prototype does not draw, D-468 (c)).** The
  prototype's list never scrolls; the product's does (PR D). Its rows now snap to the list's top edge,
  and a list that overflows is held to a whole number of rows, so no row is cut to an empty bar.
- **"New phone" as its own row** in Security, as the recovery codes have: the title, its line, and
  the code with the button at the row's end — the page's `.bsp-secu-block` / `.bsp-secu-row`.
- **Plan & billing** keeps its tables; only their words change ("Allowance", "Availability", plain
  quota names, GB) and a limit is shown only where one applies.
- **Onboarding**: the Business step's industry chips are the wizard's own `.bsp-wz-chip`; the
  finished brand step's form is the new-brand step's fields, filled in.

### 6.3.65 PR F — the closed beta's surfaces (D-507 to D-514)

States the prototype does not draw (D-468 (c)), built in its visual language; no new colour, font,
shadow or interaction model.

- **The legal pages (`/terms`, `/privacy`, `/data-deletion`) — an APPROVED DESIGN-SYSTEM EXTENSION
  (§4.2).** The prototype has no legal page. Composed from `Auth.dc.html`'s wash and brand row, the
  segmented control as the three documents' tabs, the `xcard` surface, the eyebrow and section
  heading type, and an 836px reading column (`--bsp-px-836`, an existing token). The draft notice is
  the prototype's yellow tints (`#fff9d7` on `#fff1c2`) with ink text; a `[PLACEHOLDER]` is ink on
  `#fff1c2`, never yellow text. Every colour is one the prototype already uses.
- **"Files aren't scanned for malware during the beta…" (`.bsp-up-noscan`)** — one line under every
  upload control while scanning is off, in the upload hint's own size (12px) and the `--bsp-faint`
  colour, its link in the pressed purple. An extension: the prototype's upload has no such line.
- **"AI isn't available yet." (`.bsp-ai-off`, `AiUnavailableLine`)** — the same treatment, as one
  block line, where a surface's AI controls would be while none can run. `/copilot` and `/creative`,
  opened directly, show it as the page's empty state (`StateMessage`). An extension.
- **Billing while payments are off** keeps the Plan card's composition and leaves out the price, the
  purchase and change controls, packs and invoices; the tab reads "Plan". Removal only.
- **Connect controls while no platform can be connected** — the integrations card reads "Connecting
  social accounts isn't available yet." in the card's existing muted line; Schedule and Publish now
  are absent (D-510). Removal and one line only.

### 6.3.66 Connectors A — "Addresses to register" in the Control Center (D-530)

The Control Center is not a customer screen and has no prototype; this is an **APPROVED
DESIGN-SYSTEM EXTENSION (§4.2)** of the Integrations Hub (§6.8) and its Simple mode (§6.9). On the
Social platforms section (Advanced) and the Social category (Simple), one block: the console's
existing `SectionHeader` and `DataTable`, one row per address — platform, address name (with a muted
caption when its route arrives in step B, and on Instagram's row saying it shares the Facebook app),
the URL in the mono font, and a **Copy** button (`CopyValue`), which is the design system's neutral
small button plus a visually hidden polite live region that announces "Copied". No new colour, font,
shadow or interaction model. Arabic and English copy are inline, as on the Hub's other rows.

### 6.3.67 Connectors C — the TikTok post options in the Studio (D-505 O4, D-536)

The prototype draws no TikTok options and TikTok's content-sharing guidelines require them, so this is
an **APPROVED DESIGN-SYSTEM EXTENSION (§4.2)** inside the Studio's variant form (words tab, TikTok
variants only). Composed from what the Studio already draws: the caption's field and label
(`bsp-st-field`, `bsp-st-label`), the Studio's select (`bsp-fdis-field` / `bs-control
bsp-fdis-control`), the Settings switch row (`bsp-tg-row` with the `.tgl` switch, written out rather
than `CheckboxRow` because these switches are controlled and can be locked) and the hint line
(`bsp-st-hint`). It shows the creator's TikTok nickname, "Who can see this post" with no default and
only the audiences the accounts offer, Comment / Duet / Stitch (Duet and Stitch for video only; locked
off where the creator turned them off), disclosure with "Your brand" and "Branded content", the first
problem in one line, and the consent line, whose two TikTok page names are links opening in a new tab
(D-537) in the hint line's existing link colour (`.bsp-st-connect a`). No new colour, font, shadow or
interaction model; ar and en.
`tests/e2e/c-tiktok-options.spec.ts` covers both languages.

### 6.3.68 Final walk — the beta as a customer sees it (D-551 to D-556)

Two recorded DEVIATIONS from the prototype, each authorised by the owner's requirement in the final
walk, and wording fixes that change no layout:

- **The floating Copilot keeps a lane (D-551).** From 768px up, while the shell shows the button, the
  scroll area stops `24px + 48px + 16px` above the frame's bottom edge and the button sits in that
  lane, so it never covers text, data or a control at any scroll position; the page's end padding
  returns to the prototype's 40px. This replaces §6.3.64's raised end padding and its "rows passing
  under it while scrolling is accepted". The button's place and size are unchanged (`Main.dc.html`
  L1483). With no AI provider there is no button and no lane. Measured in
  `tests/e2e/final-walk-copilot-clear.spec.ts`.
- **Every overlay is opaque (D-552).** The notifications popover and the other popovers, menus and
  toasts (`.bsp-ntf`, `.bsp-menu`, `.bsp-cal-pop`, `.bsp-cal-popx`, `.bsp-post-menu`,
  `.bsp-fdis-panel`, `.bsp-st-when`, `.bsp-au-menu`, `.bsp-toast`, `.bsp-lbx`) draw on solid white
  with no backdrop filter, where the prototype draws translucent glass. Geometry, radius, shadow and
  type are unchanged.
- **Nothing AI-only while no AI task can run (D-553)** and **a fresh workspace says "nothing yet" in
  words (D-555)**: the elements are left out or their wording changes; no layout changes, except
  that Home's figures row draws three cards instead of four when the AI credits card is left out.
- **Information lines are the prototype's hint card, not the design system's blue (D-556 b, owner on
  review).** The prototype has no blue; a customer information line (`CustomerBanner` tone `info`:
  Intelligence's "no external data", Integrations' retry-after-reconnect and resume-set-up lines) now
  reuses the prototype's own `.bsp-hint-card` (purple tint, `#3d2a74` text) with an info icon. A
  reuse, not a new treatment; no layout changes.
- **Media filters by type in one row (D-557).** The prototype's chip row (All, Photos, Video, AI) is
  the only type filter; the product's Filters panel no longer repeats it as a kind row or as Images
  / Videos views. The panel itself and its New folder stay as the recorded product extension for
  filters the prototype does not draw.

### 6.3.69 Control Center Simple mode — the owner's card pages (D-558, D-560)

An APPROVED DESIGN-SYSTEM EXTENSION in the Control Center (which has no prototype; its screens have
always been extensions). Composed only from existing pieces: `Card`, `ContentGrid`, `SectionHeader`,
`StatusBadge`, `Banner`, `Field`, `inputStyle` / `CONTROL_CLASS` controls, the button styles and the
`ActionLink` idiom; switches are native checkboxes with `role="switch"`. No new colour, font, shadow or
interaction model. Every state is drawn: the cards, an empty collection, read-only (no permission), an
unfinished draft blocking changes, the editor with per-field refusals, the preview with refusals, archive,
undo (and "nothing to go back to"), saved / archived / undone / stale / unchanged notices. The plan
card's customer preview reuses the card surface and type. Measured by `owner-simple-mode.spec.ts`
(every page in en and ar, axe, no sideways scroll at 390px).

Owner review of PR #85 added three states, built from the same pieces: the half-saved message (a
`Banner` in the warning tone with a primary button, D-564), Change history rows in the editor's own
words (D-563), and the Control Center's scroll padding so a scrolled-to section clears the sticky bar
and its fade (D-565, measured at 1536x864 in en and ar).

The Control Center sign-in and second step are not an extension: they ARE the customer entry card
(`EntryCard`, `entry.css`), the prototype's `Auth.dc.html` card at 0.80 (D-491). The one addition is the
`.bsp-auth-realm` label, composed from the eyebrow pill's shape in the prototype's chip grey and
secondary ink.

### 6.3.70 Connected AI apps — consent, Settings, Connect, the Proposed chip (D-566)

APPROVED DESIGN-SYSTEM EXTENSIONS (§4.2); the prototype draws none of these screens.

- **The consent screen** (`/[locale]/oauth/authorize`): the customer entry card (`AuthCard` /
  `EntryCard`, the sign-in screens' own), its primary button and banner, plain radio and checkbox rows
  and the eyebrow. The `.bsp-consent*` rules in `entry.css` only space and list what the card already
  draws (headings at the card's label size, bullet lists, a fieldset without a frame, the workspace links
  as the card's secondary link style, each a 24px target). Allow is the card's ink button; Cancel is the
  same button in the card's chip grey (`#f2f2f4`, as `.bsp-auth-realm`), so there is one primary action. Every state: not signed in (to sign-in and back, through two-step
  sign-in), an unknown app or return address (the card with an error banner), no workspace available
  (warning banner, Cancel), a refusal from Allow (error banner), workspaces not on an included plan
  (listed, not choosable). D-572: the card is held to the window at every width and its body scrolls
  inside it, under the heading, its bar inside the card's padding — the platform's one thin scrollbar
  (UI-1, `tokens.css`), never a bar on the card's edge.
- **Settings → Connected AI apps** and **Settings → Connect**: Security's own card and rows
  (`bsp-card bsp-secu`, `bsp-secu-row`, `bsp-secu-note`, `bsp-btn`), the Connections page's two-step
  disconnect (`bsp-acc-disc`, `bsp-acc-confirm`, `bsp-acc-danger`), ordered lists in the row's subtitle
  type, and a read-only `bs-control` input for the address. Empty, unavailable, off and not-on-plan
  states are a `bsp-secu-note` line. A new row in the Settings rail's Security group. D-572: the notes
  sit inside the header block as Security's do; each connection leads with the Connections rows' own
  38px tile (`bsp-acc-ic`) holding the app's logo when it passes the image rule, else the `spark`
  glyph; Revoke is the secondary button (`bsp-sec`).
- **The calendar's "Proposed" chip**: a draft with a proposed time and no slot, drawn with the ★ chip's
  geometry (`.bsp-cal-hol`) and the draft chip's dashed look (`.bsp-calchip[data-k='draft']` values,
  transcribed), no ★, labelled "Proposed · HH:MM · title", opening the post; the phone agenda's chip uses
  the same tokens. No new colour.

No new colour, font, shadow or interaction model; en and ar. Measured by `tests/e2e/ai-apps.spec.ts`
(axe in both languages, RTL) and covered in the reviewer screenshots.

### 6.x Reading the web (PR C, D-608)

Additions inside screens that are already extensions. **Brand Brain → Sources:** "Read our website", a card
built from the upload card's own classes (`bsp-card bsp-bb-upcard`, `bsp-bb-uprow`, the shared pending
button), with the site's host and a hint. **The Copilot:** the "read our website" card is the existing
source card (`copilot-source-card`) in a website mode, with the same steps after Read; a link read shows as
a "Worked on" line. **Brand Brain → Look:** "Suggest colours from the logo" uses the look card's own buttons
and swatches. No new component, colour, font or motion.

### 6.x `/[locale]/content/compose` (media drawer) and `/[locale]/creative` — the logo and the headline (PR B, D-607)

Additions inside screens that are already extensions. Under the image's size (and quality): "Add our logo"
as the existing toggle row (`bsp-tg-row` with `bsp-tgl-in`, as the TikTok options use it), on by default,
and "Headline on the image (optional)", a plain text input of the form's own control class with a hint.
No new component, colour, font or motion.

### 6.x `/[locale]/automations` — the rule switch's busy state (PR A, owner 2026-11-12)

An addition to an existing extension route. While a switch's request is in flight, the switch shows
where it is going and is BUSY: `disabled` and `aria-busy`, styled `.bsp-tgl:disabled` with the
treatment `.bsp-tgl-in:disabled` already uses (opacity 0.5), and the `progress` cursor. When the server
answers, the switch shows the server's state. A refusal puts it back and shows the reason in the
screen's own words. Composed from the existing switch; no new component, colour or motion.

## 7. `/[locale]/overview` — the Command Center, extended rather than re-ported

> **Superseded by D-468 (batch 1).** Home is now ported from `prototype-2026-09-27` — see §4.3. The
> notes below are history.

> **Superseded in composition by D-277 §7 / D-279 (Phase 6 final).** The hero, its two floating
> cards, the metric card and the surface card keep the demo's geometry and treatment; what changed is
> the ORDER and CONTENT the owner specified: greeting + selected brand, then What needs you (one action
> per row), Recommended by BrandSpace (≤3 grounded insights), Notes from your team, Coming up this
> week (day-grouped), and the Performance snapshot LAST. The floating cards now carry the real 28-day
> engagement figure and the next scheduled item (the decorative mini chart is gone). Plan, credits,
> members, activity and the notification count left Home. The sections below describe the earlier
> composition and remain as history.

The Overview is the one 5B-3 screen with a REAL demo design behind it: `overview()` in
`demo/app-2.js`, whose hero, two floating cards, four-across metric row and 1.45/0.8 dashboard split
were ported during the design-system phase and are unchanged by this milestone.

**Phase 5B-3 changed what the panels CONTAIN, not what they are.** The composition, geometry and
spacing are untouched; four placeholders that stated what they could not yet measure now carry real
figures, and one new panel — "Needs your approval", which `docs/PRODUCT.md` §5.1 names first among
the Command Center's widgets — was composed from the same `Card` and `SectionHeader` as its
neighbours.

**What deliberately still does not carry a figure**, and why that is fidelity rather than an
omission: the demo captions its floating card "Engagement is up 18.4%" and its fourth metric
"Published 28 across 4 channels". Publishing is Phase 6 and analytics Phase 7, so both would be
fabricated measurements — `CLAUDE.md` §2.2, and rule 6 of §1 above. Their POSITION, TYPOGRAPHY and
TREATMENT are the demo's; only the content says what it will hold and that it holds nothing yet.

### 6.3.71 The Studio's "Will it land right?" card and Design tab (D-569)

PORTED, not extended (§4.1), from `Main.dc.html:514-524` (the card), `:2365-2372` (its rows),
`:2396-2399` (its states) and `:401-409`, `:2281-2287` (the Design tab's tiles), on the product's own
data. One card component (`check-card.tsx`, its words in `check-rows.ts`) draws the new post and the
draft alike.

- **The card:** the mark, the name and the status pill (`.xstatus`, `.warn`, `.bad`, `.info`); the
  expired line at `11.5px / 1.45 / #8a5a00`; the rows on the `14px 64px 1fr` grid with ✓ `#16794b`, ✕
  `#b83245` and "!" `#b86e00`; the link at `12px / 700 / #5312c4`. Size from the preview geometry;
  Caption "n / limit"; Hashtags "n (min–max)" from the configured recommended range ("n / max" where
  none is configured); Media "Image" / "Video" / "n slides", "No picture yet" / "Needs a video" from the
  channel's configured post kinds, "No media" where a text post is accepted.
- **Recorded differences (owner, D-569):** "!" is shown outside the recommended range, below it as well
  as above; "Not connected" and "Connect X →" appear only where the channel can be connected (the beta
  keeps "can't be connected yet" beside "Post to"); the link goes to the Integrations page; D-332's longer
  explanation is the expired line's tooltip only — hover, keyboard focus, Escape, and the line's `aria-describedby` (D-570), so "Expired" is said once; the product's validation
  in words follows the rows (D-468 (c)); the subtitle stays the product's own, because no post-publish
  comparison runs.
- **The Design tab:** on a post with no media, the tiles (`.tile`: `14px` padding, `16px` radius,
  `96px` minimum, the `36px` `#f2edff` / `#5312c4` icon, `13.5px / 800` and `11.5px #6a6a72` lines) on
  the prototype's four-column grid. Brand template is left out (D-473), so its column stays empty. From
  Media shows the brand's count; Generate with AI its credit quote and only where image generation is
  available; Upload only with `assets.upload`. Each opens the D-285 drawer on its tab; the media list and
  "Add media" stay below.

### 6.3.72 Design-system programme S4 — the frame without its backdrop blur, one field border (D-575)

- **The frame's backdrop blur is gone (owner, D-575).** The prototype's `.app-shell` draws
  `backdrop-filter: blur(30px)` over the ambient orbs; the customer frame (`.bs-shell.bsp-frame`) and
  the Control Center frame (`.bs-shell`) no longer do. The translucent white (`rgba(255,255,255,.93)`,
  now `--bsp-frame-surface`) stays, so the orbs still tint the frame faintly. Blur stays on the small
  floating elements the prototype also blurs: the top-bar pill, the Copilot button, the Studio save bar,
  drawers, the dialog veil, dropdowns and listboxes.
- **Every customer field has one border (D-2, D-575).** `#e4e4e8` / hover `#c9c9d1`, through
  `--bs-control-border-customer`; the two Brand Brain fields that drew `#ececef` (`.bsp-bb-in` and the
  chat panel's fields) now draw `#e4e4e8`. Under `prefers-contrast: more` it is the 3:1 contrast border.
- **The 11px faint grey is `#6a6a72` (L-28, D-575):** the business switcher's caption, the account
  menu's e-mail and the Settings → Notifications header, which drew `#8a8a92` (3.43:1).

### 6.3.73 Design-system programme S5 — one backdrop, the prototype's veil (D-576)

- **A literal port, now everywhere.** The prototype draws one veil, `rgba(17,17,20,.28)` with no blur,
  under its dialogs and its command panel (`Main.dc.html` L1521, L1548, L1557, L1572, L1598). Every
  drawer, sheet and dialog now sits on `Backdrop` with that value (`--bs-scrim`,
  `--bs-fx-backdrop-scrim: none`). The drawers were `rgba(12,12,14,.25)` and `Dialog` a slate
  `rgba(15,23,42,.45)` with a 3 px blur; both now match the prototype.
- **Superseded:** the veil's 3 px blur from D-350 / MO6. The 260 ms fade stays, by opacity only.
- **Layers:** drawers 40, the Copilot phone sheet 50, dialogs 60 — the token z-index. The rule-builder
  and campaign veils move from 70 to 60.

### 6.3.74 Design-system programme S5 — one tick colour (D-577)

- **An approved design-system extension, owner-decided.** The prototype draws no tick colour (its one
  checkbox, the sign-up terms, is the browser's blue). Every native checkbox and radio now draws its
  tick in ink (`--bs-check-accent`), as the prototype's chosen chips and segments are. The media
  picker's select box and the entry screens' consent rows move from purple to ink; every other
  checkbox and radio moves from the browser's blue to ink.

### 6.3.75 Design-system programme S5 — the post and campaign cards (D-578)

- **Campaign cards (KNOWN bug 15):** a literal port restored. The prototype's third picture is a full
  frame with "+N" centred on it; the port's picture filled only the top band beside the badge. Fixed.
- **Posts grid (KNOWN bug 16), owner-decided:** a text-only post's picture is the soft abstract art
  instead of the prototype's purple (supersedes D-306 §23 for that tile), its excerpt in the
  palette's dark ink and never the title; the cards of a row share one height.

### 6.3.76 Design-system programme S5 — one status badge (D-579)

- **A literal port, now everywhere in the customer app.** `StatusBadge` draws the prototype's `.pill`
  on customer screens (it drew the older token palette at 9px/600 beside the ported pills). The
  Control Center keeps its own badge look.

### 6.3.77 Design-system programme S5 — one dialog (D-580)

- **A literal port, now in every customer dialog.** `Dialog` draws the prototype's modal on customer
  screens, the campaign dialog's `.bsp-cp-dialog` and its 20px `.sech` title; it drew a 30rem,
  radius-18 panel with a 29px title beside the ported campaign and rule dialogs. Measured in a real
  browser: the assets upload and folder dialogs and the gallery's customer dialog equal the campaign
  dialog on every panel, header and title property.
- **One listed difference:** the close control keeps `Dialog`'s 18px icon (37px wide) where the
  prototype draws a `✕` glyph (30px). The Control Center look is unchanged.

### 6.3.78 Look & feel (D-582)

- **The original look is the prototype, unchanged.** The theme's empty document writes no light
  override; every hook it added (`--bs-control-border-width`, `--bs-line-body`, `--bs-hero-ground`,
  `--bs-hero-blob-strength`, `--bs-sidebar-default`) holds the value the stylesheet or canvas had.
- **A theme is an owner-approved deviation** that exists only while the owner has one active.
  "Reset to the original look" and the recovery link bring the prototype back.
- **Dark mode is an approved design-system extension** (§4.2): generated from every colour token,
  never a second stylesheet.
- **Two added elements, listed:**
  - the account menu's **Appearance** item (light / dark / device), beside **Language**;
  - the rail draws an uploaded **logo** and **mark** in place of the wordmark and glyph, only when
    the owner set them.
- **The Look & feel page** in the Control Center is a design-system extension built from the
  shared components (`docs/DESIGN-SYSTEM.md`).

### 6.3.79 Style polish P1 (D-592)

- **Copilot button:** the empty lane under it is gone; the prototype's scroll area runs to the
  frame's edge again. The page's end padding keeps room for the button (24 + 48 + 16px).
- **Frame and rail surfaces are solid** in both apps (an owner-authorised deviation from the
  prototype's `rgba(255,255,255,.93)` frame and `rgba(248,248,249,.7)` rail). Radius, shadow and
  hairline are the prototype's, through shared `--bs-frame-*` tokens.
- **Brand > Colours:** the remove badge is back on the tile's corner (a fidelity fix).
- **Side sheets** size to their content (an approved design-system extension of the Copilot
  drawer's geometry); the media drawer's Estimate and Generate buttons are one size.
- **Waiting states** (spinner, progress bar, elapsed time, waiting buttons) are design-system
  extensions (§4.2), built from existing tokens; the prototype draws none.

### 6.3.80 The still background (D-595)

- **The ambient orbs no longer drift** (the prototype's `@keyframes float`, 16 s, alternate): an
  owner-authorised deviation for performance. They rest where the drift began, so the first frame
  is unchanged; reduced motion was already still.

### 6.3.81 PR B — one assistant (D-594)

**The Copilot page and the side panel are one conversation with one look** (owner review of
#115): the page takes the panel's chat look and composer — "Message Copilot…", attach, Send, the
message's price beside Send, Enter to send, the retention line under it — with the panel's user
and Copilot bubbles. The page header and the conversation's toolbar (search, New topic, ⋯) stay
put; only the messages scroll; the composer is pinned at the bottom (desktop and phone). Every card
— a plan, its result, an answer's sources, a notice, the file card — is a message in the
conversation, above the composer. A turn that proposes no step is the Copilot's reply; there is
no separate "no step" box. While a turn runs the conversation shows #112's `WorkingStatus`. The
Copilot page draws no Copilot button of its own; its credits sit in the page header as in the
panel's head. The panel's suggestion chips are one row, scrolled sideways.

The price beside Send is shown before the message is sent and follows an attached file: a file's
reading (`brand.extract`) is added only when it is a flat price per source (`isFixedPrice`);
otherwise, and when there is nothing to price, no number is shown. The credits pill names its
unit ("4,957 credits" / «4,957 رصيد») and is labelled "Credits left: …" for a screen reader.

APPROVED DESIGN-SYSTEM EXTENSIONS (§4.2), composed of the shared chip, button, hint and control
classes, `MoreDisclosure`, `ConfirmDialog`, `ProgressBar` and `WorkingStatus`; no inline style, no
new colour. Four Copilot classes carry their own values, all from design tokens, and no selector
of another component carries them: `.bs-cpb-card` (the file card: `--bs-surface-lavender` on a
`--bs-control-border-width` `--bs-surface-lavender-strong` edge), `.bs-cpb-attach` (hover
`--bs-surface-soft`, focus `--bs-focus-ring`), `.bs-cpt` (the toolbar in one row) and
`.bs-cp-open` (the panel head's icon button):

- **The one conversation's controls** (`copilot/conversation-tools.tsx`): search inside it,
  "New topic", "Clear conversation" behind ⋯ with a confirmation; attach, the price and Stop are
  the composer's (`CopilotBody`), the retention line under it. Day labels and the New topic divider
  (`.bs-cpb-day`, `.bs-cpb-topic`, hairline on `--bs-table-rule`) in the shared Copilot shell.
  Stop beside the composer while a turn is under way.
- **The Add card for a file** (`copilot/source-card.tsx`): Add / Not now, then the shared
  progress bar with a status line and a detail line, then the coverage line and "Approve all, or
  review them?".
- **Brand Brain**: the "Talk with the brand" tab (the prototype's chat card, lines 899–925) is
  REMOVED by owner decision; asking opens the Copilot's side panel, which keeps its own
  prototype geometry. The Knowledge strip's "Approve all" and the one-time duplicates card reuse
  the bulk card's classes. The side panel's "Open in Copilot page" is an icon button in its head,
  beside the credits and the close, named and with a tooltip in the same words.
- **Workspace reads** under "What the Copilot found": one line per number and a "Source: … ·
  period" line, in the inspection list's existing caption style.

**PR U (D-596) — direction and failure wording.** Every Copilot bubble, card (plan step, result,
inspection, answer, file card, tool card, approval), suggestion, the search box and the composer
carry `dir="auto"`, on the page and in the panel: Arabic in the English UI reads right to left
(its "؟" at the end), English in the Arabic UI left to right (`tests/e2e/pr-u-copilot-direction.spec.ts`).
No geometry, colour or class changes. A failed file card shows the stored reason in plain words
(`bb.failure.*`) followed by "No credits were used."

**PR 1 (D-597) — an image is a background job.** APPROVED DESIGN-SYSTEM EXTENSION (§4.2): the
media drawer closes as soon as the job is accepted, and the variant shows #112's `WorkingStatus`
with "You can leave this page; the image will be added to this post when it's ready.". After 5
minutes of polling it shows "Still working on the image. Refresh the page to check.", and a failure
shows its reason (`creative.job.failed.*`). The Creative Studio page shows the same `WorkingStatus`
under Generate, in the existing `.bsp-gen-hint` style. No new class, colour or layout.

**PR 2 (D-598) — the conversation and its waiting look.** APPROVED DESIGN-SYSTEM EXTENSIONS (§4.2):

- `ThinkingDots` (`.bs-dots`): ported exactly from the landing page the owner chose
  (`Brandspace-Landing-page` `index.html` lines 29-35), every value a token
  (`--bs-dots-*`, `--bs-text-primary`, `--bs-brand-purple`, `--bs-brand-yellow`); reduced motion
  stops it. The Copilot's waiting line is #112's `WorkingStatus` with the dots in place of the
  spinner, reading "Thinking…" / «يفكّر…»; "Working on the plan…" only while a confirmed plan runs.
- "New message ↓" (`.bs-cpb-newer`): a sticky pill at the bottom of the log, the primary button's
  tokens, shown only when the reader has scrolled up and something new arrived.
- The file card lists the waiting facts' titles (a plain list in the card's own text style) and
  adds "Reject all" in the existing secondary button style beside Approve all and Review; an
  already-added file reads "This file is already in Brand Brain."

### 6.3.82 PR E — dark mode (D-600)

The prototype has no dark scheme; dark mode is an **approved design-system extension** (§4.2,
D-582's generated palette), and light mode is unchanged token for token.

- **The Appearance item applies at once** — on the page, in the person's other tabs, and on every
  page reached afterwards — in the dashboard and, new, in the Control Center (profile menu →
  Appearance; in safe mode only the original look's dark palette is there). The item keeps the
  menu row's look (`.bsp-menu-item`, value at the end); the Control Center's is
  `.bs-console-menu-item`, the sign-out row's geometry as a class.
- **Dark palette rules** (all at the generator, so every look follows): fields have a 3:1 edge in
  dark (`--bs-field-edge-quiet` is transparent in light, so the prototype's filled fields are
  untouched there); glass takes the surface's lightness; lines are a step lighter than the
  surface; secondary greys are 4.5:1 on every dark ground; gradients darken; the ambient light and
  the hero blobs are softer; the current rail item's quiet count is measured on its pill.
- **Unchanged on purpose:** the abstract artwork and its ink (a picture), the social post previews
  (each platform's own light look), the brand glyph (a logo).
- **Proof:** `tests/e2e/pr-e-dark-mode.spec.ts` (switching without a reload; axe and painted
  contrast on every main page in dark, en and ar, desktop and phone) and
  `tests/unit/pr-e-dark-palette.test.ts`.

### 6.3.83 PR D — My notes, photos and the workspace logo (D-609)

APPROVED DESIGN-SYSTEM EXTENSIONS (CLAUDE.md §4.2): the prototype draws no personal notes, no
photo upload and no logo upload.

- **My notes** (`/notes?tab=mine`): the team Notes screen's own two panes (`.bsp-nts`), rows,
  pills and controls; the tabs are the shared `.seg` of links. New classes, each for what the team
  pane has no slot for: `.bsp-pn-search` (the search row), `.bsp-pn-editor` and `.bsp-pn-body`
  (the stacked fields), `.bsp-pn-reminder` (under a hairline, `--bs-notes-divider`, the
  composer's own 1px `#f0f0f2`), `.bsp-pn-delete` (the danger word).
- **A picture in a mark**: `.bsp-pic` fills the existing mark (`.bsp-bcard-mark`,
  `.bsp-ucard-mark`, `.bsp-tm-av`) with `object-fit: cover`; a person is a circle, a logo keeps the
  mark's corners; the letters are the fallback, so nothing moves without a picture.
  `.bsp-person-mini` is the avatar at a line's height before its words (approvals, notifications,
  a post's "created by").
- **The picture card** (`.bsp-picard`, `.bsp-picup`): the security card's title and line over the
  mark at 64px and the file field.
- **The business logo field** (`.bsp-picfield`): a field of the General settings form, in the cell
  beside the time zone, with the shared `Field` label and hint, the mark at its own size and the
  file input; saved by the form's own "Save changes", so the bar stays the column's last row.
- **Owner decision (D-468 (a))**: a post card's "created by" is the author's photo, not the
  written name; the name is its tooltip and accessible name.
- **Proof**: `tests/e2e/pr-d-personal-notes-pictures.spec.ts`; screenshots in the PR.

### 6.3.84 Copilot answers as Markdown (owner, 2026-11-14)

The prototype draws an answer as one bubble of text and never shows Markdown, so how a heading, a
list or a link looks inside the bubble is an extension. It composes only what the bubble already
has: the bubble's own colour and type (everything inherits, so light and dark both hold), the brand
purple for list markers and the link underline, the mono token for code, logical padding for list
indents (markers on the right in Arabic) and an `--bsp-px-8` gap between blocks. "Worked on: …"
moved out of the bubble's text to a caption line above it in `--bs-text-secondary`. No new colour,
font, shadow or interaction.

### 6.3.85 B1 — "Still working — refresh to check" (owner, 2026-11-14)

A file still being checked or read is followed by a small status question that backs off and stops
after ten minutes (`PendingWatch`). When it stops it says so, in the place the page already shows that
file's state: the existing hint line (`bsp-st-hint`, `role="status"`) with the existing small button
(`bsp-btn bsp-sm`) "Refresh". The prototype draws no such state. Nothing new is drawn: no new colour,
font, size or interaction.

### 6.3.86 B2 — a page on its way (owner, 2026-11-14)

The prototype draws no state between two pages. When a link leads to another page and it takes longer
than 150 ms, the panel shows `CustomerPageLoading`: the panel's own header row and three `bsp-card`
cards drawn with the shared `Skeleton` lines, under the shared progress line (`WorkingStatus`, "Loading…",
in the page's language). The rail stays exactly as it is. Nothing new is drawn: no new colour, font,
shadow or interaction. The Overview hero's blobs move on the same clock and path as the prototype's; it
repaints at most 30 times a second, and not at all off screen or in a hidden tab.

### 6.3.87 The Copilot chat's scrollbars (owner, 2026-12-02)

An owner decision (D-468 (a), D-615), for the Copilot page and its side panel only. The prototype's
frame-wide `scrollbar-width: thin` stays everywhere else; in the chat it made Chrome and Edge on Windows
draw their own bar, with arrow buttons. There:

- the conversation, and anything scrolling inside it, draws the thin bar the design system already
  defines (the frame's prototype bar on the page, UI-1 in the side panel): no arrows, a transparent
  track, a quiet thumb that darkens on hover; Firefox keeps the frame's thin bar;
- the message box starts at one line, grows to five, then scrolls with that bar; no bar before it
  overflows, no resize handle;
- the suggestion chips stay in one row that scrolls sideways with no visible bar, and fade at an edge
  with more behind it (the start is the right in Arabic); a mouse wheel scrolls the row.

Nothing new is drawn: no new colour, font, shadow or interaction.

**Owner, 2026-12-02 (D-614):** the loading panel takes exactly the page panel's box, whether the page
being left was the visit's first (its panel still inside its own shell's pass-through boxes) or a later
one; it used to fall under the rail on the first press after a refresh. Its progress line carries no
clock: "Loading…" only.

### 6.3.88 The Image Studio's result, seen larger (owner, 2026-12-02)

An APPROVED DESIGN-SYSTEM EXTENSION (§4.2): the prototype draws no larger view. A press on the
generated image (a real button, so the keyboard reaches it) opens the shared `Dialog` in its `wide`
size: the image's name as the title, the picture fitted inside the dialog's height, and a purple
Download button in the footer. Escape, the close button and the veil close it; focus stays inside
while open and returns to the picture; in Arabic it reads right to left. No new colour, font, shadow or
interaction model. "You can leave this page; …" now has its own line under "Generating… 0:07", in the
Image Studio and in a post's media drawer.

### 6.3.89 The setup wizard reads the website (owner, 2026-12-02)

A port of the prototype's own tile (`Auth.dc.html` lines 147–150), no longer post-launch (D-618): the
teach step's two sources side by side, "Read my website" with the site's address under it, and "Upload
files". It uses the prototype's tile (`.bsp-wz-tile`) and the Brand Brain's own website read, back to
the same step; while it reads, the tile says "Reading the website…". A brand with no website shows the
same tile with a link to the Brand step. Whatever the site proposes waits in the step's review list; it
is never saved without review. The prototype's Egyptian wording is not ported (D-474).

### 6.3.90 The Image Studio's colour balance (owner, 2026-12-05, D-627)

An APPROVED DESIGN-SYSTEM EXTENSION (§4.2): the prototype draws no colour balance. Under the purple
"Uses … colours and style from Brand Brain" line, before Generate, one row:

- the label in the Studio's own label style (`bsp-lbl`), and the brand's first three palette
  colours as round swatches with their role and hex, as the Studio's identity card already shows the
  palette;
- the presets and "Custom" in the SAME segmented control as Format and Quality (`bsp-seg` with
  `SegmentPill`); the recommended preset says so after its numbers;
- one bar, split in the brand's own colours in proportion (main at the start side, so it reads right
  to left in Arabic), in the control's own border and the full radius token;
- under "Custom", three native range inputs (keyboard: arrows, Page Up/Down, Home/End; each labelled
  with its role and hex; drawn right to left in Arabic by the browser), the value beside each;
- the hint line (`bsp-gen-hint`), and, for a member with `brand.manage` only, "Save as the brand's
  default" as the small secondary button (`bsp-btn bsp-sm bsp-sec`) with its outcome in a status line.

Hidden when the brand's palette has fewer than three colours. By the result, "Target 60 / 30 / 10 ·
Measured 55 / 32 / 13" in the hint line's type, when both exist. The brand's colours reach the CSS as
custom properties set from the brand's data at runtime, never as literals; the new rules in
`prototype.css` (`.bsp-cb*`) use existing tokens only. No new colour, font, shadow, layout system or
interaction model. Tests: `tests/e2e/d627-colour-balance.spec.ts` (DOM geometry, English and Arabic,
axe).

### 6.3.91 My Space (owner, 2026-12-25, D-628)

An APPROVED DESIGN-SYSTEM EXTENSION (§4.2): the prototype draws no personal page. The owner's sample
HTML is a reference for behaviour only; none of its code, colours or fonts is used.

- **Reused as they are:** the shell and its page header, `bsp-card`, `bsp-btn`, `bsp-seg` with
  `SegmentPill`, `DropdownMenu`, `Dialog`, the toast with its action, `bs-control`, the prototype's
  icons and type scale.
- **New arrangements** (`packages/ui/src/my-space.css`, existing tokens only): a grid of widgets that
  can be moved, resized and hidden (12, 6 or 1 columns); and one day drawn across, an hour every
  84 px (70 on a phone), each item one row below the last, a purple line at the time now.
- **Colour by kind:** an event on the purple tint, a task on the yellow tint, a reminder on the info
  tint, a workspace post on the plain surface with an outline (dashed until it is scheduled). Every
  post and reminder also says what it is in words.
- **Drag** follows the Calendar (D-353): 5 px for a mouse, a 380 ms hold for a finger, Escape puts it
  back, only a drop is saved. Each drag has another way: arrow keys on a widget's grip, its menu, and
  the item's own time field.
- **Arabic** mirrors all of it: the day runs from right to left. **Below 768px** the page is one
  column. **Dark mode** comes from the tokens.
- **New icons:** a rail glyph for the page, a grip and a star.

**Stage 2 (owner, 2026-12-27, D-629)** — three more widgets, from the same parts:

- **Projects:** folders on a tint of their own colour, always a token (purple, yellow, info, success
  and danger tints, and the sunken surface), with `FolderIcon` and a thin progress line that the words
  "Tasks done: 1 of 2" also say. One opens in the platform's `Dialog`; its form's colours are radio
  buttons with their names. Links are reordered with up and down buttons, not by dragging. What is
  deleted inside the open dialog is undone inside it, where the keyboard can reach.
- **Habits:** seven day buttons in a row, today outlined in purple, a marked one filled with a check.
- **Focus timer:** the time in the largest figures of the existing scale, and two buttons.
- **On the day:** a project's goal date is an any-time chip on the neutral sunken surface, which says
  "Project goal" in words.

**Today, quick add and Reminders (owner, 2026-12-29, D-631)** — ported from the owner's demo
(§6.3.92) in the platform's own tokens:

- **Today:** the weekday in the largest figures of the existing scale, the counts as chips on the same
  tints the timeline uses, what is next in one line, and the quick-add field at the foot. Under the
  field, what was understood, in words.
- **Reminders:** the checklist's rows, with the day and time under each; a late one says so in words.
- **The default arrangement** is the demo's: Today and the day beside the checklist and the reminders,
  projects under them, then habits, the focus timer and the notes.
- **Different from the demo:** until D-632 "every …" said that repeating was not available; the posts count is left out for someone who may not read
  posts; explicit dates ("15 October"), "in 30 minutes" and the Arabic hours in words are read too.

**Pictures and repeating (owner, 2026-12-29, D-632)** — from the same demo:

- **Folders:** when one project has pictures, the first three stand in the folder behind a tab, and
  every folder keeps the same room. Decoration only: the project's name is what is read out.
- **In the project:** a grid of squares, four across (three on a phone), each with its remove button,
  and "From Media" last. Choosing happens inside the same dialog: a search, the pictures, a purple ring
  and a tick on the chosen ones, "Show more", and a button with the count.
- **Repeat** is a `bs-control` select beside the reminder's time, in My Space and on the Notes page. A
  repeating reminder says how often in words, and stands on each day it will come; only its waiting
  time can be dragged.
- **Different from the demo:** search, "Show more" and the line about the limit of twelve, because a
  real library is larger than the demo's.

Tests: `tests/e2e/my-space.spec.ts` (geometry, mouse, finger, keyboard, English and Arabic, axe),
`tests/e2e/my-space-projects.spec.ts` (stage 2), `tests/e2e/my-space-today.spec.ts` (Today, quick add
and the reminders), `tests/e2e/my-space-pictures-repeats.spec.ts` and the shared route sweeps.

### 6.3.92 The owner's demo of 2026-12-29: My Space, Brand Brain and Generate (D-630)

The reference for three designs, approved by the owner: `brandspace-reference.zip`, SHA-256
`6ed5cccda1ef6db39fe5f721b422ee4e48873be146a92144bea876f6537a6d89`, made from staging 687c67a.

- **My Space** (`/[locale]/my-space`): `source/my-space/` and `screens/01-*` in the zip. Extends §6.3.91.
- **Brand Brain** (`/[locale]/brand-brain`): `source/brand-brain/` and `screens/02-*` to `04-*`.
  Built in §6.3.93, which replaces the prototype's composition and §4.
- **Generate** (`/[locale]/creative`): `source/generate-and-brand-kit/` and `screens/04-*` to `09-*`.
  Built in §6.3.94, with the Brand kit tab. Replaces the prototype's composition.

**An owner-authorised exception to D-468** for these routes only. Layout and behaviour come from the
demo; tokens, colours, shadows and formal Arabic stay the product's, and the demo's glass look is not
taken. What has no real data behind it is left out.

### 6.3.93 Brand Brain: Knowledge and Voice (owner, 2026-12-31, D-633)

An **owner-authorised exception to D-468**, from `source/brand-brain/` and `screens/02-*` to `04-*` of the
reference in §6.3.92. Layout and behaviour are the demo's; every colour, size, radius and shadow is a
token the product already had.

- **Tabs row:** the segmented switch (Knowledge, Voice, Brand kit) at the start; "Sources" with its count
  and "Ask the brand" at the end. Sources is a pressed button over its own region, not a fourth tab.
- **Top card:** the prototype's small orb, the sentence with the number of facts, a ten-part bar
  (complete is solid purple, started an empty purple outline, empty a grey track; the started ones are
  also counted in words), "Add knowledge" and the "⋯" with what the old hero held.
- **Next up:** one card with a lavender wash. A small purple question, the fact in large type, where it
  came from and where it goes, then the actions. An approved fact it disagrees with stands in a warning box.
- **What it knows:** a search box, then three groups of one card each (eight areas; tone and the
  rules are the Voice tab's). An area is a name column with its
  state in words and a dot, and its facts beside it. Edit and Archive appear on hover and on keyboard
  focus; on a phone or a touch screen they are always there.
- **Voice:** the words that describe us as chips; three equal columns (how we talk, we do, we don't);
  suggestions from files on a dashed line where they would go.
- **Phone:** one column. The menu stays inside the screen.
- **Different from the demo:** no before-and-after example; no percentages; "Approve all", the
  duplicates card and the evidence behind a suggestion are kept from the page before it; a rule with no
  side has two answers instead of one.
- The area view ("Details and history"), Sources and Brand kit keep the prototype's look they had.

Tests: `tests/e2e/brand-brain-knowledge-voice.spec.ts` (both languages, desktop and phone, axe,
permissions, addresses), `tests/e2e/brand-brain-visual.spec.ts` (geometry),
`tests/isolation/brand-brain-in-place.test.ts`.

### 6.3.94 The Brand kit and Generate (owner, 2027-01-02, D-635)

An **owner-authorised exception to D-468**, from `source/generate-and-brand-kit/` and `screens/04-*` to
`09-*` of the reference in §6.3.92. Layout and behaviour are the demo's. Every value is a token the
product already had; `packages/ui/src/studio.css` names each by its job.

- **Generate:** the 392px panel beside the results, one column on a phone. In the panel: the three ways
  as the segmented switch, the product, the style tiles (4:5, a purple ring on the chosen one), the
  offer's headline, price and layouts, the sizes as four buttons drawn in their own shape, quality, the
  lavender "from your Brand kit" box, the number of images, and Generate with the price on it.
- **Results:** a grid (two across; four for tall sizes), a moving placeholder for each image being made,
  and one that failed says why in its own square. Opening one shows it large with its actions, the brand
  check and the other sizes. Under the grid: earlier images and "From your plan".
- **Brand kit:** the board with "Generate from this kit"; logos and colours side by side; styles with a
  switch each; fonts; image rules; layouts that open Generate on them.
- **Drawn samples:** styles and layouts are small SVG drawings in the brand's own colours, not photos.
- **Different from the demo:** no glass; the logo at the bottom right; our own colour roles; the fonts
  card, quality and colour balance, which the demo does not draw; no percentage, Like, "Improve wording"
  or Save. The full list is in D-635.

Tests: `tests/e2e/pr-4-generate.spec.ts` (both languages, desktop and phone, axe),
`tests/e2e/prototype-v90-phase2c2.spec.ts` (logo, colours and fonts) and
`tests/e2e/d627-colour-balance.spec.ts`.
