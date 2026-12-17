# MUT-2132 Issue first: layout A, refined

ux-architect (epic-ops), after the pick, 2026-12-17. Reads with `ux.md` (IA, journey, flows, copy deck), `flow-map.md`, `plan.md`, `wireframes.html` (A, marked picked), `DESIGN.md` (portal), `mutaba3a-flutter/mutaba3a/DESIGN.md` (phone), `mut-1584/ux.md` (document page B, its bar and reading order).

**Basel's pick** (inbox `mut-2140-1217181854`, 2026-12-17 19:30): **A**. One Issue button with type chips, the suggested type already chosen; the next step is the document's main button in the bottom bar; linked documents are one bare list.
**Approved with it:** the words Next step / الخطوة التالية / השלב הבא and Linked documents / مستندات مرتبطة / מסמכים קשורים, and four defaults:
- **D-1** A type you tap stays when you change the customer.
- **D-2** "Why suggested" is an icon only (tooltip on the portal, long-press on the phone).
- **D-3** On the phone customer page, Issue document comes first, Record payment second, and New Owed moves into the menu.
- **D-4** Personal profiles keep money first (the capture keypad stays money-first).

**Facts since `ux.md`:**
- **Five suggestion sources (MUT-2151).** In order: client preference, last opening document to that client, the profile's last, the profile's default documents preference (`PROFILE_PREFERENCE`), the pack default (`DEFAULT`).
- **Server steps and chain (MUT-2152).** `nextSteps {main, others}` and `chain[]` come from the server, behind `DOCUMENT_FLOW`.
- **Two flow-map rows are not offered.** A tax invoice after a transaction invoice, and a tax invoice after a registered business's receipt, both wait on the accountant's Q1/Q2.
- **Analytics contract 2.181.0.** `buyer_step` replaces `customer_step`.

Rule for every client: **render what the server sends; decide no step on the device.**

---

## 0. Words, sources and icons used below

### The suggestion icon (decision)
| `source` | Icon | Tooltip / long-press (ar · en · he) | Why |
|---|---|---|---|
| `PREFERENCE` | `suggested` | تفضيل الزبون · Customer's preference · העדפת הלקוח | learned from this customer |
| `LAST_TO_CLIENT` | `suggested` | آخر مستند لهذا الزبون · Last for this customer · האחרון ללקוח הזה | learned |
| `LAST_BY_BUSINESS` | `suggested` | آخر مستند أصدرته · Your last document · המסמך האחרון שלכם | learned |
| `PROFILE_PREFERENCE` | **none** | none | The business's own setting, so it works like a default. An icon would explain the person's own choice back to them. The server's doc already says clients mark only the first three. |
| `DEFAULT` | none | none | a default is not a suggestion |
| preset (a next step, a To issue item, a Received row) | none | none | the step chose it |
| after a tap (`chosen`) | none | none | the person chose it |

Analytics still records `profile_preference` as the source (`suggested_source`, `type_source`), so we can see how often the business default is kept.

### Icons (our set only; RULES §4)
In the set and used here: `tax-invoice`, `tax-invoice-receipt`, `receipt`, `credit-note`, `search` (customer step), `add` (Add customer), `cheque` (recorded-payment source on the document facts, as today), `link` (not used in A's list; kept for B/C history).

| Missing icon | Where its slot is | What the builder does until it arrives |
|---|---|---|
| `issue-document` | the Issue document button on the Income header, client page, Record sheet first row, Home quick action and ✦ tile | Text-only button. The ✦ tile and the phone quick action already ship with their own icons: keep those and don't swap them. Handoff: "needs issue-document icon". |
| `quote` | Linked documents row leading icon (quote rows); the quote chip has no icon (chips are text) | **All** Linked documents rows render without a leading icon until `quote` and `transaction-invoice` both arrive, so rows stay aligned. No empty placeholder box. Handoff: "needs quote, transaction-invoice icons". |
| `transaction-invoice` | Linked documents row leading icon (300 rows) | as above |
| `suggested` | the why-icon inside the selected chip | Ship the chip preselected with no icon and no tooltip; the strings land unused, and `suggested_source` is still sent. Handoff: "needs suggested icon". |

**`tip` does not fit "suggested".** In our set `tip` means a hint or guidance (guides, Get started), something to read and learn. "Suggested" means the app picked this value from your history. If one glyph meant both, a person would expect the chip's icon to open a tip. **Order a dedicated `suggested` icon** through the moments pass.

`issued-receipt` and `convert` exist in the set but mean other things: a receipt you issued, and the retired Convert wording. Don't use them here.

---

## 1. Portal (mini-crm, `src/hosted/**`), 1280 and 375 px

`canIssue` = role may issue, business profile, invoicing on, and not `issuesElsewhere`. Wherever `canIssue` is false, a surface stays exactly as today. The same applies when `issue_first` is off, for the entry points (§1.1–1.6). `document_flow` gates §1.8–1.9.

### 1.1 Income header (`IncomePage.tsx` L60-85)
- **Components:** `Button` (primary) **Issue document**, then `.hp-link-button` **Record without document** (with `press`). Inline-end of the page header, primary first in DOM and focus order.
- **375 px:** the two stay on one line while they fit; at ≤ 400 px the text button wraps under the primary (existing `.hp-locked-actions`-style stacking, no new breakpoint). Both are 44 px tall.
- **States:** can issue (as above) · issues elsewhere (today: Add income primary, To attach) · staff without issuing (today's Add income) · `/v1/me` loading (two button skeletons, no guessed label).
- **a11y:** native buttons; names are the visible labels. Issue document has no icon until `issue-document` lands.
- **Analytics:** `issue_document_started {from: income_header, suggested_source}` when the drawer opens; `record_without_document_tapped {from: income_header}`.

### 1.2 Client page (`ClientDetailPage.tsx` header)
- Same pair as 1.1. Issue document opens the drawer **with the customer already chosen** (the customer step is skipped), suggestion asked for this customer. The Documents tab's "Issue for this client" stays and uses the same start (`from: customer_page`).
- Focus order: page title → Issue document → Record without document → tabs.

### 1.3 Owed row (`ReceivablesList.tsx:150-168`)
- Row text button `.hp-link-button` **Issue document**, replacing "Issue tax invoice" (always TAX_INVOICE today, a bug for exempt dealers). It is visible, 44 px, and wraps under the meta at 375 px (DESIGN.md rows rule). The drawer opens on the Owed's customer, with the suggestion limited to the business's `entryTypes.owed`. An exempt dealer only ever gets a transaction invoice.
- One label for every row: no per-row suggestion request (no N requests per list). The type is shown in the drawer, where it can be changed.
- `from: owed_row`.

### 1.4 Received row (`PaymentsList.tsx:136-149`) and To issue (`DocumentsDuePage.tsx`)
- Unchanged routes (`issueStartForDue`). The type is **preset** by the due item (`type_source: preset`, no icon). "No customer" rows open the customer step. `from: received_row` / `to_issue`.

### 1.5 ✦ corner (`SpecialCorner.tsx`, `quickEntries.ts`)
- The Issue tile stays first with its current icon. It now opens the drawer **on the customer step** (no blank start). `from: special_corner`.

### 1.6 Issue drawer (`IssueDocumentDrawer.tsx`)
`Drawer` 480 px (full screen at 375), inline end, title **Issue document** (إصدار مستند / הפקת מסמך).

**Body order:** banner slot (top of body, DESIGN.md) → Customer → Document type → lines, payment and details as today.

**Customer step (when the customer isn't known)**
- The MUT-1956 step: search field (`search` icon), **Recent** (3 rows, the `.hp-profile-row` choice recipe, names `dir="auto"` with an ellipsis), Add customer (`add` icon, a `RowButton tone="action"`), and Skip (private sale) only where the type allows it.
- Choosing a customer swaps the pane (the "panes inside a drawer" rule), and the customer folds into a chip line with **Change**.
- Focus: the search field gets focus on open; Escape closes the drawer (not the step); after a pick, focus goes to the first type chip.

**Document type: chips**
- **Component:** extend `SegmentedControl` with `layout="chips"`. It already is a `role="radiogroup"`, so this is ≥ 70% overlap: extend, don't add.
- **Look:** chips wrap onto as many lines as needed. At rest a chip is `--surface` with a `--border-control` edge. Selected is the Selected role (`--accent-subtle` / `--on-accent-subtle`) with no tick. `--text-body` 16, `--radius-pill`, at least 44 px tall. Labels are never truncated ("Tax invoice/receipt", «فاتورة ضريبية/إيصال»).
- **Which types:** only the business's types (`/v1/issuing/rules` `issues`, minus credit note, which only starts from a document). Licensed dealer, company and nonprofit get 5 chips; exempt gets 3; Skip gets the types that allow no customer.
- **Keyboard:** roving tabindex. Tab enters the selected chip, arrow keys move the selection (mirrored in RTL), Tab leaves.
- **Why icon (when the `suggested` icon has landed):** a 16 px icon inside the selected chip, at its inline end. The visible tooltip is a new `.hp-tip` (`role="tooltip"`, linked by `aria-describedby`). It shows on hover and on keyboard focus of the chip, after a 400 ms hover delay (0 ms on focus), and Escape hides it. The icon itself is `aria-hidden`; the chip's accessible name becomes "Transaction invoice, suggested: Customer's preference". Register `.hp-tip` in COMPONENT_REGISTRY: no tooltip component exists today.
- **Suggestion rules:**
  - Before a customer is chosen, the drawer asks with no `customerId`, so the source is the business's last, the profile preference or the default.
  - After each customer pick it asks again, **until the person taps a chip** (D-1).
  - A preset `docType` wins and is never re-asked.
- **Loading:** the chips render at once from the cached `/v1/issuing/rules` with `defaultType` selected and no icon. When the suggestion arrives and nothing has been tapped, the selection moves (150 ms background cross-fade, instant under reduced motion). Same chips, so the layout doesn't jump.
- **Error:** the suggestion call fails → stay on `defaultType`, no icon, `suggested_source: none`. No banner, because the person can still issue.

**Footer**
- `drawer-footer-right`: Cancel (secondary), then the primary **Issue {type}** («إصدار {type}»), which follows the selected chip.
- Busy keeps its label (`keepLabelWhileLoading`). A refusal goes in the banner at the top of the body, never a toast.

**Other drawer states**
- **Over the allocation threshold with no customer:** the MUT-1951 approved line.
- **Starter cap:** the existing notice; quotes are still allowed.
- **Offline (shell offline state):** Issue is disabled; nothing else is new.

**Analytics**
- `issue_document_started {from, suggested_source}`: once per opening.
- `issue_type_changed {suggested_type, to_type, type_source}`: on each tap that changes the type.
- `document_issued {…, type_source, type_kept, suggested_type, buyer_step}`: `buyer_step` is chosen, added, skipped or preset.

**RTL:** chips flow from the inline start, and the drawer edge and its spring follow DESIGN.md. Amounts are `<bdi>` (`DecimalAmount`).

**Light/dark:** only semantic tokens. The Selected pair is checked AA in both themes (`brand.test.ts`).

### 1.7 Record without document
`.hp-link-button` → today's Add income drawer (`?newIncome=`). No confirm. The MUT-1957 result card still offers a document after saving. The income waits in To issue.

### 1.8 Document page: bar, rail, Actions (`IssuedDocuments.tsx` new layout, MUT-1584 B)

**Main button: the server's `nextSteps.main`**
The bar's main button is a `Button` primary, labelled by the step's action:

| Step | Button (ar · en · he) | Second line under the rail's **Next step** heading |
|---|---|---|
| `ISSUE_FROM_QUOTE` | إصدار من عرض السعر · Issue from quote · הפקה מהצעת המחיר | {type} · {amount} |
| `RECORD_PAYMENT` | تسجيل دفعة · Record payment · רישום תשלום | {type} · {amount} (the document the payment issues, for the open amount) |
| `ISSUE` with `fromEntry` | إصدار للدفعة المسجّلة · Issue for the recorded payment · הפקה לתשלום שנרשם | {type} · {amount} |
| `ISSUE` with `docType: CREDIT_NOTE` | إصدار إشعار دائن · Issue credit note · הפקת חשבונית מס זיכוי | none |
| `ISSUE`, any other type (future rows, e.g. MUT-2143) | إصدار {type} · Issue {type} · הפקת {type} | {amount} |

This mapping is **presentation only**: label from `action` + `docType` + `fromEntry`. Which step, its amount and its order always come from the server.

**Precedence with MUT-1584's main-button rule**
- While the document has not gone out, **Send** stays the main button (MUT-1584 §5). The next step then leads the Actions menu, and the rail still shows the Next step heading and line.
- After that, `nextSteps.main` is the main button.
- No `main` → MUT-1584's fallback (Download; phone: Share).

**Rail (≥ 760 px, 320 px, sticky)**
- Order: back link, h1 (type + number), status line, facts, **Next step** (an `h2` at `--text-body` weight 700 per the app scale; the second line in `--text-label` `--muted`, amount in Plex inside `<bdi>`), then **Linked documents**.
- No heading at all when `main` is null.

**Actions menu (`MoreActionsMenu`, text-only, opens upward from its button)**
- **First group:** each of `nextSteps.others`, label as in the table above, with its {type} · {amount} as a second `--text-label` line (credit note: no second line). A divider follows.
- Then today's items, hiding whichever is already the main button.
- **Cancel quote / Cancel transaction invoice** stay last in danger ink. They are not server steps: they are today's `menuOf` items.

**What the server returns for the scenes Basel saw**

| Document | Main | Others (menu, first group) |
|---|---|---|
| Quote, partly issued (`doc-quote`) | Issue from quote → the customer's preferred target, remainder | the other targets |
| Quote, expired | **none** (MUT-1975 D-B4: nothing pressed) | the targets (Issue from quote is still allowed) |
| Transaction invoice, part paid (`doc-ti`) | Record payment → Tax invoice/receipt, open amount | **none** (the "Issue tax invoice for the open amount" step is not offered: accountant Q2) |
| Tax invoice, something to collect (`doc-credit`) | Record payment → Receipt | Issue credit note |
| Tax invoice, payment recorded elsewhere (`doc-elsewhere`) | Issue for the recorded payment (each recorded payment's step first) | Record payment for what is still open (only if something is), then Issue credit note |
| Tax invoice collected in full, 320, 400, credit note | none | none |
| Receipt of a registered business with no tax document | none (accountant Q1: not offered) | none |
| Exempt transaction invoice (`doc-exempt`) | Record payment → Receipt | none |

**Taking a step**
- `RECORD_PAYMENT` opens the existing Record payment drawer for `appliesToDocumentId`, with the step's amount.
- The others open the issue drawer through the Step → `IssueStart` mapper (`issued/stepStart.ts`): customer, lines or the share line, the amount, `originalId`/`appliesToDocumentId`, `quote`, `fromEntry {received, shareOf}`, the type preset (no icon, `type_source: next_step`).
- `document_next_step_taken {from_type, to_type, action, main, via: bar|menu}`.

**Loading, errors and access**
- **Loading:** the Next step heading, its line and the bar's main button are skeletons of their final size. Never a guessed label.
- **Error:** the steps or the chain fail to read → their sections are hidden and the bar falls back as for "none". The page still works.
- **Offline:** bar buttons are disabled (MUT-1584).
- **Staff without issuing, accountant:** no Next step section, no steps in Actions; Linked documents still shown.

**Just issued (from a step)**
The new document's page opens with MUT-1584's just-issued ring on its main button. If the new document has its own next step, that is what the ring sits on.

**Analytics**
`document_next_step_shown {from_type, to_type, others_count, business_type}` once per view while `main` is present.

### 1.9 Linked documents (`views/issued/LinkedDocuments.tsx`)
**Component:** `RowGroup` with `RowButton` rows (one bordered box, `--divider` lines, rows at least 56 px), under an `h2` **Linked documents**.

**Each row**
- Leading type icon, omitted for now (see §0).
- Title: type name + number. The number is Plex `displayNumber` in `<bdi>`.
- Second line `--text-label` `--muted`: date (Levantine months) · amount in `<bdi>`. No time.
- A mirrored ›.

**States on the rows**
- **Current row:** the `current` style (Selected lavender), not a button (`aria-current="page"`, inert, still focusable for the reader).
- **`CANCELLED`:** title struck through plus the neutral `Badge` «ملغى / Cancelled / בוטל».
- **`CREDITED`:** the same neutral badge and strike, with the accessible name using the shipped words "Cancelled by credit note" (the credit note is its own row right after it).
- **Every other state** (open, partly collected, collected, partly issued, issued, expired) shows no chip: status only when wrong.

**Order and visibility**
- Server order, root first, then issue order.
- Hidden when `chain` has fewer than 2 items. At most 50 (the server's limit); no paging needed.

**Opening a row**
- In the document panel (`hp-drawer-document`) the row replaces the panel's document and pushes a history entry, so Back returns. On the deep-link page it navigates.
- `document_chain_opened {from_type, to_type, position}`.

**Placement**
- ≥ 760 px: in the rail, after Next step.
- **< 760 px: after the PDF**, not in the rail-first block. On a phone browser the rail sits above the PDF, and a 6-row list there would push the document itself off the first screen. This matches the phone app (Linked documents below the PDF).

**Reading order (extends MUT-1584 §11d)**
back → just-issued line → h1 → status → facts → Next step (heading + line) → PDF pages → Linked documents → bar (Actions, main).

---

## 2. Phone (mutaba3a-flutter): iPhone 16, iPhone SE 375×667, iPad

### 2.1 Record sheet (`record_entries.dart:36-40`)
- **Business that can issue, on Home and Income:** first row **Issue document**, then Scan, then the others. **Record without document** is the last row, plain (no fill).
- **Issue document row:** the sheet's primary entry style, `primary` fill. No leading icon until `issue-document` lands; keep the row height.
- **Personal profile, issues elsewhere, or staff without rights:** today's order (D-4).
- **SE 375×667:** the keypad takes most of the sheet, so Issue document must sit above the fold. Check it is the first visible row at default text size and at AX3.
- **Semantics:** a button labelled "Issue document"; `record_without_document_tapped {from: record_sheet}`.

### 2.2 Home quick actions (`quick_actions_section.dart`)
- Position unchanged (first). Opens the issue screen **on the customer step**. `from: home_quick_action`.

### 2.3 Customer page bar (`customer_actions_bar.dart:37-41`) (D-3)
- **Order (leading → trailing):**
  - **Issue document**: `FilledButton`, takes the free width, ≥ 52 pt.
  - **Record payment**: tonal (`surfaceContainerHigh` fill, 1 px `outline`).
  - a 48 pt `IconButton` (overflow menu, semantics "More actions") whose `MenuAnchor` holds **New Owed** and anything that was there.
- Issue opens with the customer preset (customer card answered, type asked for this customer). `from: customer_page`.
- **Large text:** at `textScaler ≥ 1.6`, Record payment moves under Issue as a full-width row. Issue stays first.
- **Can't issue:** today's bar.

### 2.4 Issue screen (`issue_document_screen.dart`, `issue_cards.dart`)

**Card order** stays: Customer → Type → Lines → Payment → Details.

**Type card**
- **Chip group:** a wrapping group of choice chips with the Chip recipe's colours (`surface` + 1 px `outline` at rest; chosen = `primaryContainer`, no tick; `MText.body` w500, w600 chosen; 44 pt hit area). It differs from MUT-263's shortcut chip on purpose: labels are **never cut** and the group **wraps**, because it is a choice of document, not a shortcut row.
- **Large text:** at `textScaler ≥ 1.6` the chips become a radio list (`AdaptiveChoice`, DESIGN.md).
- **Why icon (when it lands):** `suggested`, 16 pt, inside the chosen chip at its trailing edge. A long-press on the chip shows the source as a tooltip (`Tooltip` with `triggerMode: longPress`).
- **VoiceOver:** the chip's label reads "Transaction invoice, selected, suggested: Customer's preference", and the long-press hint is not announced: the label already says it.
- **Suggestion:** `IssueDraftController.open()` asks `typeSuggestionProvider(customerId)` when no preset, and again on `_pick` of a customer until the person taps a chip (D-1). It shows the same type as the portal for the same customer (parity test).

**Loading and offline**
- **Loading:** the cached `defaultType` is selected without the icon. When the suggestion arrives and nothing has been tapped, the selection cross-fades (`toggle` 350 ms; `reduceMotionFade` under Reduce Motion).
- **Offline:** the suggestion uses the cached customer preference, then the last cached document, then `defaultType`. The source is computed the same way, and the server re-checks on send: a refusal shows in the banner slot above Issue. No silent change.

**Primary action:** pinned `FilledButton` **Issue {type}** (≥ 52 pt, `ProfileActionBar`); the banner slot sits just above it.

**Analytics:** as the portal, `surface` is the emitter (ios/android). `buyer_step` from the customer card.

### 2.5 Document screen (`issued_document_screen.dart`, layout B)

**Bottom bar** (`SafeArea(top:false)`, 10 pt above the buttons, the home-indicator inset below)
- Actions (`OutlinedButton`, natural width), then the main `FilledButton` filling the rest.
- Labels per §1.8's table, from `nextSteps.main`, with Send/Share precedence as on the portal.

**Under the PDF**
- **Next step:** caption heading (`MText.caption`), then one line `{type} · {amount}` (type `MText.body`, amount `MText.label` mono), only when `main` exists.
- **Linked documents:** headline `MText.headline`, then a grouped list (rounded `surface`, 1 px `outline` dividers, no per-row cards).
  - Rows are ≥ 56 pt: title (type + number, number in a mono span), caption (date · amount), trailing chevron that mirrors in RTL.
  - The current row has the `primaryContainer` fill and the semantics "current", and is not tappable.
  - Cancelled and credited rows use the `MBadge` neutral recipe «ملغى» (credited reads "Cancelled by credit note" to VoiceOver).
  - A tap pushes the document screen (`nav` 420 ms; Reduce Motion: `reduceMotionFade`).
  - `linked_documents_group.dart` generalises `quote_conversions.dart` and replaces the scattered link blocks (credit note → invoice, converted doc → quote, request → receipts).

**Actions popup:** `nextSteps.others` first (title + caption line), a divider, then today's items, cancel last in the error role.

**Rule:** the screen stops deciding steps. `_paymentStart` and `_creditStart` become Step → `IssueStart` mappers. An old server (no `nextSteps`) means today's behaviour.

**Loading, offline, empty**
- **Loading:** the main button shows the bloom loader inside the button and no label guess. Linked documents is hidden until the read arrives (no skeleton list on the phone: the bloom loader is the only loader).
- **Offline:** bar disabled (offline bar says why). Linked documents from the cached document.
- **Single document:** no Linked documents section.

**SE 375×667**
- The bar's two buttons must fit at default text size in Arabic: «الإجراءات» + «إصدار للدفعة المسجّلة».
- When the main label doesn't fit on one line at the current text size, the bar stacks: main on top, full width, Actions under it. Never truncate the main label.

### 2.6 iPad
- **Issue screen:** the 560 pt column (`ProfileColumn`), chips wrap inside it.
- **Document screen:** MUT-1584's layout. The PDF, Next step and Linked documents sit in the same column, and the bar spans the column.
- **Recent two-pane (≥ 700 pt):** opening a linked document replaces the details pane (no push). Back in the pane returns to the previous document.
- **Customer page bar:** as on the phone, inside the column.
- **Portrait and landscape:** same order. Recorded for QA in both (QA standard).

### 2.7 Cross-cutting (both surfaces)
- **RTL:** designed, not mirrored after. Chips start at the inline start and chevrons mirror; number, amount and type icons never mirror. Amounts and numbers are `<bdi>` on the portal and `TextDirection` spans on the phone. Western digits; Levantine months; no times on rows (none shown, so 24 h is moot).
- **Light/dark:** only roles (portal semantic tokens, phone `MColors`/`MColorsDark`). The Selected pair and the neutral badge pass AA in both themes.
- **Dynamic Type:** the portal scales with rem; the phone forms don't clamp (DESIGN.md). Chips become radios at ≥ 1.6, and the bars stack before they truncate.
- **Copy:** only the words in `ux.md` §6. No explainer lines.

---

## 3. /apple-design pass (each finding names its principle)

**F1 · Response (§1).**
- The chip changes on press, not on release: portal `press` on chips, phone `pressScale` 0.96 on `press` 120 ms.
- The bar's main button already presses.
- The suggestion arriving late must never move a chip the person is touching. Ignore the arrival if a pointer is down on the group, the same rule as "only if untouched".

**F2 · Interruptibility (§3).**
- The drawer and the phone push already follow drag and reverse (DrawerFrame, platform nav).
- The customer-step pane swap inside the drawer is a cross-fade (opacity only, 150 ms), never a slide that locks input. The search field takes typing from the first frame.

**F3 · Spatial consistency (§7).**
- Actions opens upward from its button and returns to it (existing `hp-grow-from-end`).
- A linked document opened in the panel replaces content in place, and Back restores the previous document at its scroll position.
- On the phone a linked row pushes from the trailing edge and pops back the same way.

**F4 · Feedback, four kinds (§16).**
- **Status:** the Next step line.
- **Completion:** the just-issued ring on the new document's main button (no toast, no extra copy).
- **Warning:** none new.
- **Error:** the banner slot, unchanged.

Quiet success (ux-architect principle 5): after taking a step, the person lands on the new document with its next step ready. That is the confirmation.

**F5 · Restraint / Simplicity (§16.6).**
- One filled button per surface. A step that isn't main lives one level down (Actions).
- The why-icon carries no text until asked.
- Linked documents rows are bare: a chip only on cancelled or credited.
- `PROFILE_PREFERENCE` gets no icon, so the icon keeps its meaning ("learned from you").

**F6 · Wayfinding (§16).**
- The page title says where I am, Linked documents says what it connects to, and Next step says where I go.
- The current row in Linked documents is marked, so the list reads as a map, not a menu.

**F7 · Materials (§12).**
- The bar's translucency under the scrolling PDF is MUT-1584's (solid under reduced transparency or more contrast).
- Nothing new floats. The tooltip is a solid `--bg` surface with `--border-strong`, not glass on glass.

**F8 · Reduced motion (§14).**
- The suggestion's selection change and the pane swap become instant or a 150 ms fade.
- The just-issued ring appears without its pulse.
- The phone push becomes `reduceMotionFade`.

**F9 · Familiarity (§16.4).**
- Chips as a radio group behave like every OS segmented choice: arrow keys and a VoiceOver "selected".
- Long-press for "why" matches iOS context hints.
- The portal tooltip also opens on keyboard focus (pointer-only tooltips are a trap).

**F10 · Flexibility (§16.5).**
- At AX sizes the chips become radios and the bars stack. On SE the Issue row stays above the keypad fold.

### Haptic candidates (decided by the moments pass, not here)
| Moment | Candidate | Note |
|---|---|---|
| Tapping a type chip (phone) | selection tick | same frame as the chip fill |
| Document issued (phone) | success notification | on the frame the document screen appears; may already exist from MUT-1584's just-issued moment: don't double it |
| Next step taken from the bar (phone) | none, or light impact | it only opens a screen; probably none (Utility rule) |
| Suggestion arrives and changes the chip | **none** | not caused by the person (Causality rule) |
| Long-press reveals "why" | the system's own long-press haptic only | |

Motion or stills for the moments pass to consider: the just-issued moment already has `[D? still: doc issued]` (MUT-1584). No new art is needed for A beyond the four icons in §0.

---

## 4. Changes vs what Basel picked

| # | Change | What a person sees differently | Back to Basel? |
|---|---|---|---|
| C1 | `doc-ti`: the other step "Issue tax invoice for the open amount" is removed (accountant Q2), and the tax invoice after a registered receipt is not offered (Q1) | On a transaction invoice, Actions no longer lists that item; the receipt shows no next step | **No.** It removes an option, adds nothing new, and follows a legal hold he already knows about (flow-map questions). If the accountant later says yes, the server adds the row and the UI shows it with no client change. |
| C2 | The 5th suggestion source, `PROFILE_PREFERENCE`, with **no** why-icon | For a customer with no history on a business that has issued nothing yet, the chip may be the business's preferred type instead of the pack default. Still no icon, as with the default he saw (`issue-company`) | **No.** Same look as the default case he saw. It only makes the preselected type more often right. |
| C3 | Send stays the main button until the document has gone out; the step then leads Actions and shows under Next step | A just-issued transaction invoice shows Send in the bar first, Record payment after sending. The wireframe showed the step in the bar straight away | **No.** This is MUT-1584's rule, which he already picked (B), and the just-issued moment is built on it. Recorded here so the builder doesn't regress it. |
| C4 | A credited-in-full row also gets the neutral Cancelled badge (the server's `CREDITED`); expired quotes get none | One more case shows the badge he saw. The wireframe thesis already said "cancelled or credited" | No |
| C5 | Portal under 760 px: Linked documents sits after the PDF, not in the rail-first block | Only on a phone browser; matches the phone app he saw | No |
| C6 | Linked documents rows have no leading type icon until `quote` and `transaction-invoice` icons arrive; the why-icon is absent until `suggested` arrives; Issue document is text-only until `issue-document` arrives | Placeholders he saw become nothing until Claude Design delivers | **No.** RULES §4 (no stand-ins); the moments pass orders them through his inbox anyway. |
| C7 | `doc-elsewhere`: when money is still open after the recorded payment, Actions also lists Record payment for it, before Issue credit note | One more item in the menu, only in that case | No (server order; it is the same action he saw on `doc-credit`) |
| C8 | Phone type chips wrap and are never truncated (not the MUT-263 shortcut chip), and become radios at large text | Same chips he saw; long names wrap | No |

**Nothing needs to go back to Basel.** Every change removes an option under a known legal hold, keeps what he saw, or follows a rule he has already set.

---

## 5. Contract for MUT-2085 (portal Home Add lane). MUT-2141 keeps this stable

MUT-2141 exports, and MUT-2085 may rely on:

1. **`useIssueStart()`**, a portal hook exported from `src/hosted/data/issuingQueries.ts` (plan P1). It returns:
   - **`canIssue: boolean`:** the rule in §1: role may issue, business profile, invoicing on, not issues elsewhere. While `/v1/me` loads it is `false` with `loading: true`. Home shows Issue only when `canIssue`.
   - **`loading: boolean`.**
   - **`start(opts: { from: IssueFrom; customerId?: string; docType?: IssuedDocType }): void`:** opens the issue drawer.
     - Without `customerId`, the drawer opens **on the customer step**.
     - With `customerId`, it opens past the step with that customer chosen and the type suggested for them.
     - With `docType`, that type is preset (`type_source: preset`, no icon).
     - Fires `issue_document_started {from, suggested_source}` itself.
   - **`recordWithoutDocument(opts: { from: IssueFrom; customerId?: string }): void`:** opens today's Add income drawer and fires `record_without_document_tapped {from}`.
2. **`IssueFrom`** is the contract's `from` enum (events.json 2.181.0). **Home passes `'home'`** and nothing else. The other values belong to their own surfaces.
3. **Home never builds the drawer's URL keys or fires these two events itself.** It goes through the hook, so the key names can change without breaking Home.
4. **With `issue_first` off,** `start()` opens the drawer as the ✦ corner does today (blank start), and `canIssue` still answers. Home's button works before and after the flag.
5. **Words:** Home uses the i18n keys `hosted.issueFirst.issueDocument` and `hosted.issueFirst.recordWithoutDocument` (ar/en/he from `ux.md` §6). It must not compose its own.
6. **Icons:** no `issue-document` icon until Claude Design delivers it. Home leaves the slot out too, or, if its lane rows need an icon, asks the moments pass for the same `issue-document` icon (one asset, both epics).
7. **Not in the contract** (may change without notice): the drawer's internals, the suggestion endpoint's caching, and the chip component.

A change to items 1–5 needs a note to the MUT-2085 planner first.

---

## 6. UI acceptance deltas per ticket (add to the tickets' AC)

### MUT-2141: portal, issue first
1. Income header and client page show **Issue document** (primary `Button`), then **Record without document** (`.hp-link-button`). At 375 px they wrap without horizontal scroll, and both are ≥ 44 px.
2. The Owed row's action reads **Issue document**, and the drawer opens on that customer with a type from `entryTypes.owed`. With an exempt fixture, a tax invoice is never selected or offered.
3. The ✦ Issue tile and Income's Issue document open the drawer **on the customer step**. From the client page, the step is already answered.
4. Type chips: `SegmentedControl layout="chips"`, `role="radiogroup"`, arrow keys move the selection (mirrored in RTL), labels never truncated, wrapping at 375 px.
5. The suggestion re-asks on each customer change **until a chip is tapped**; after a tap, changing the customer keeps the tapped type (test).
6. The why-icon shows only for `PREFERENCE`, `LAST_TO_CLIENT` and `LAST_BY_BUSINESS`. Never for `PROFILE_PREFERENCE`, `DEFAULT`, preset, next step or chosen. Until the `suggested` icon exists, no icon renders (the handoff says "needs suggested icon").
7. The selected chip's accessible name includes the source when the icon shows. The tooltip opens on hover and keyboard focus and closes on Escape.
8. When the suggestion fails, `defaultType` stays selected with no icon and no banner, and `suggested_source: none`.
9. Events: `issue_document_started {from, suggested_source}` (from ∈ income_header, customer_page, owed_row, received_row, to_issue, special_corner); `issue_type_changed`; `document_issued` with `type_source`, `type_kept`, `suggested_type`, `buyer_step`; `record_without_document_tapped`.
10. `useIssueStart()` is exported with the §5 contract and has its own unit test (customer-less start, customer start, preset type, flag off).

### MUT-2142: portal, next step and linked documents
1. The bar's main button comes from `nextSteps.main`, labelled per §1.8's table. Send keeps precedence until the document has gone out.
2. The rail shows **Next step** + "{type} · {amount}" only when `main` exists (no line for a credit note).
3. `nextSteps.others` are the first group of Actions, each with its second line, then a divider. Cancel stays last in danger ink.
4. A transaction invoice never offers "Issue tax invoice", and a registered receipt shows no step (fixtures). The UI holds no step logic: a test feeds a made-up server step and it renders.
5. Linked documents: a `RowGroup` of `RowButton`s in server order. The current row is `aria-current` and inert. Cancelled and credited rows show the neutral Cancelled badge with a struck title; no other state chip. Hidden when the chain is under 2.
6. No leading row icons until the `quote` and `transaction-invoice` icons exist (handoff note).
7. Below 760 px, Linked documents renders after the PDF. The reading order matches §1.9.
8. Loading: skeletons of final size for Next step and the main button. Error: sections hidden, the page works. Staff and accountant: no Next step and no steps in Actions.
9. Events: `document_next_step_shown`, `document_next_step_taken {via: bar|menu}`, `document_chain_opened {position}`.

### MUT-2155: phone, issue first
1. **Record sheet** (business that can issue): Issue document is the first row, filled; Record without document is the last row, plain. On SE 375×667, Issue is visible without scrolling at default size and at AX3.
2. **Customer page:** Issue document (`FilledButton`, flex), then Record payment (tonal), then an overflow menu holding New Owed. At `textScaler ≥ 1.6`, Record payment moves under Issue.
3. **Home quick action** opens the issue screen on the customer step.
4. **Type card:** wrapping choice chips, never truncated; a radio list at `textScaler ≥ 1.6`.
5. Same re-ask and keep-after-tap rule as MUT-2141 #5. The same type as the portal for the same customer (parity fixture).
6. The why-icon shows only for the three learned sources. Long-press shows the source, and the VoiceOver label includes it. Until the `suggested` icon exists, there is no icon.
7. **Offline:** the suggestion comes from the cached preference, then the last cached document, then the default. A server refusal shows in the banner slot above Issue.
8. **Personal profile, issues elsewhere, staff:** today's order everywhere; the capture keypad stays money-first.
9. Events as MUT-2141 #9, with from ∈ record_sheet, home_quick_action, customer_page, capture_keypad, result_card.

### MUT-2156: phone, next step and linked documents
1. The main button comes from `nextSteps.main` with §1.8's labels and Send/Share precedence. `_paymentStart` and `_creditStart` decide nothing any more; an old server means today's behaviour.
2. Under the PDF: the Next step caption + line, then **Linked documents** as a grouped list. The current row has a `primaryContainer` fill and "current" semantics; cancelled and credited rows have the neutral `MBadge`.
3. A linked row pushes its document (Reduce Motion: a fade). On iPad two-pane it replaces the details pane.
4. The Actions popup lists `others` first with caption lines, then a divider, then today's items.
5. On SE in Arabic, the bar stacks (main on top) rather than truncating «إصدار للدفعة المسجّلة».
6. The parity fixture shows the same steps and chain as the portal for the same document. Neither the Q1 nor the Q2 step appears.
7. Loading: the bloom loader in the main button; Linked documents hidden until loaded. Offline: bar disabled, list from cache.
8. Events: `document_next_step_shown`, `document_next_step_taken {via: bar|menu}`, `document_chain_opened {position}`.

---

## 7. Notes for the planner
- **Contract version clash.** Both MUT-2151 and MUT-2152 bump `docs/analytics/events.json` to **2.181.0** (each worktree says 2.181.0 with different events). Whichever merges second must rebase to 2.182.0 and re-sync the phone's sha fixture. A technical item, not Basel's.
- **No `surface` property.** The emitter (portal, ios, android) carries the surface, so `ux.md` §5 drops it.
