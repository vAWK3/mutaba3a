# MUT-1027 UX: suggestions that learn (vendor, category, amount)

ux-architect (epic-ops), 2026-12-12. Read with `research.md` and ADR-525. Wireframes: `wireframes.html` (this folder): three alternatives, phone, iPad and portal, ar/en, light/dark, personal/business, every state below.

Basel's v1 calls are fixed and not reopened here: logging only; Capture keypad unchanged; suggestions only in the Details sheet ("Anything to add?"), the phone expense edit sheet and the portal Add expense drawer; one tap to accept; nothing saved automatically; a field the person set is never changed; per-profile; every plan; no LLM; minimal copy, no explainer hints; icons only from our set.

## 1. Information architecture

**No new object and no new noun.** A suggestion is a vendor the profile already has. There is no "Suggested" label, no "learned" badge, no settings, no onboarding (principles 2 and 8). The feature is visible only as *which vendors show first* and *what fills when one is tapped*.

| Thing | ar | en | he (portal) | Where it already lives |
|---|---|---|---|---|
| Vendor | المورّد | Vendor | ספק | phone ARB `vendor`; portal `hosted.expenses.drawer.vendor` |
| Category | التصنيف (phone) / الفئة (portal) | Category | קטגוריה | existing keys, unchanged |
| No vendor | بلا مورّد | No vendor | — | phone `vendorNone` |

Entry points (all existing; nothing new in navigation):
1. **Phone, Capture › Save › Details sheet** ("تودّ إضافة شيء؟"), offer mode. The main moment: right after paying, amount already typed on the keypad.
2. **Phone, Recent › edit sheet** (`expense_form_sheet.dart`). The only phone expense form; it edits a saved expense.
3. **Phone, the vendor picker sheet** opened from either of the above: its list with nothing typed is now ranked.
4. **iPad**: the same Details sheet as a centred form sheet (560 pt). Same behaviour.
5. **Portal, Expenses › Record expense drawer** (`?newExpense`), and the vendor typeahead inside it, signed in and signed out (local mode runs the same server routes).

What links to what: a vendor brings its category (2-of-3 rule, else last; none if archived), its currency and, on a business profile, its VAT, and on the portal drawer only, its usual amount when stable. Each fills only a field that is still empty and that the person has not touched.

## 2. Journey

- **First time (cold start, under 8 vendor-linked expenses):** nothing changes from today. The list is today's most-recent list; in A the chips are the three most recent vendors, in B the ghost is the most recent one. Same look, same words, same events (`mode: recent`). No "we're learning" moment (principle 2).
- **The hundredth time, weekday 08:12 at the café:** keypad, ₪18, Save. The Details sheet rises; under the empty Vendor row sit Aroma · مقهى رُكب · Pango (A). One tap: Vendor = Aroma, Category = Coffee & food (it was empty), VAT 18% included on a business profile. Save. Two taps after the amount, no typing.
- **Same person, a Friday evening entry for yesterday's groceries** (date changed to yesterday): the hour stops counting, weekday and amount still do; رامي ليفي rises.
- **Desk, end of month, a pile of bills (portal):** Record expense, amount still empty. The chips read Bezeq ₪119.90 · Figma $15.00 · Aroma ₪18.00. Tapping Bezeq fills vendor, category, amount and VAT; Figma also switches the untouched currency to USD. The person types the next receipt's amount first and the list re-ranks by amount closeness.
- **Recent › edit an expense saved without a vendor:** chips under the Vendor field; a tap fills the vendor and, only if empty, its category. Never amount, currency or VAT (ADR-239 R4: vendor defaults never run in an edit).
- **Interrupted** (queue moves, sheet swiped away): the draft keeps what was accepted, as today (principle 4). Reopening Details shows the same chips if Vendor is still empty.

## 3. Flows

### F1. Phone Details sheet, vendor empty (main flow)
1. Capture › Save opens the sheet. The ranking request starts as the sheet starts rising (prefetch with profile, date, amount, currency), timeout 800 ms.
2. Answer in time and Vendor empty → A: a 48 pt chip row under the Vendor row, up to 3 chips (ShortcutChip style: tonal 36 pt in a 44 pt hit area, 14-character ellipsis). B: the top vendor as a dashed ghost value in the Vendor row. C: nothing at rest.
   - Emit `suggestion_shown {place: details_sheet, count, mode}` once per sheet opening (A: chips appear; B: ghost appears; C: the picker opens with nothing typed).
3. Tap a chip (A) / the ghost (B) / a picker row with nothing typed (A, B, C):
   - Vendor = that vendor. Category, currency, VAT fill only where empty and untouched (a category picked from Capture's chip stays). Haptic: selection click on the same frame as the chip lighting (moments pass decides any more).
   - Emit `suggestion_accepted {place, rank, field: vendor}` (rank 1-based in the list the person saw).
4. Undo: A: tap the lit chip again, the vendor and exactly the fields that tap filled go back to empty. B and C: Vendor row › picker › «بلا مورّد» (today's path). No confirm dialog anywhere (principle 3).
5. Save: `expense_recorded.vendor_source = suggestion`.
- Edges:
  - **Slow or failed (> 800 ms):** no chips, no ghost, no late insertion (the row never jumps in after the sheet settled). The sheet is today's. The picker still shows today's recent list.
  - **Offline:** no chips; picker shows its cached recent list as today. Nothing new says "offline".
  - **Profile switched in the sheet:** request again for the new profile; chips cross-fade (reduce-motion: instant). An accepted vendor stays as today's profile-switch rule handles it.
  - **Date or amount changed while open:** re-rank only while Vendor is empty; never reorder chips under a finger (ignore answers that arrive while a press is down).
  - **Unsorted target:** no vendor row today (MUT-254 A4), so no suggestions.
  - **Income:** no vendor, no suggestions.
  - **Large text:** A drops chips from the end down to one, never wraps (ShortcutChipRow rule). B: the ghost moves under the label. C: unchanged.

### F2. Vendor set, category empty
Happens when the vendor was typed in full or "Use «…»" was picked (no defaults travel with typed text), or on an edit of an expense with a vendor and no category.
- A: one chip under the Category row with that vendor's category. B: that category as a ghost in the Category row. C: the category picker opens with it first.
- Accept emits `suggestion_accepted {field: category, rank: 1}`. A vendor whose category is archived offers nothing.

### F3. Phone edit sheet (Recent)
Only when the saved expense has no vendor. Fills the vendor and its category if empty; never currency, VAT or amount (amount always exists). `place: expense_form`. Everything else as F1. A shows the chip row under the Vendor field; B the ghost in the Vendor field; C the picker.

### F4. Portal Record expense drawer
1. The drawer opens; the ranking loads with date (today unless changed), amount and currency if typed.
2. A: up to 3 chips under the Vendor input; a chip shows the vendor's usual amount in mono only while Amount is empty and the vendor's amount is stable. B: the top vendor as a ghost inside the empty input (with its usual amount when Amount is empty); a click or Tab while it is focused accepts. C: nothing at rest.
3. Focus on the Vendor input (all alternatives) opens the typeahead with the ranked list: name, category as the second line, usual amount at the end when stable. Typing switches to today's fuzzy search over all vendors (MUT-869).
4. Accept fills vendor, then only-empty-and-untouched category, currency, VAT (business) and **amount** (stable usual only). Emit `suggestion_accepted {place: expense_drawer, rank, field: vendor}`.
5. Undo: A, click the lit chip; all, clear the input (today's behaviour). Escape closes the list.
- Keyboard: arrow keys walk the list, Enter picks the highlighted row (today's EntityTypeahead rule: Enter keeps typed text unless a row is highlighted).
- Failed request: the list is today's recent list; no chips, no ghost.

### Analytics (exact contract; no vendor names, no amounts)
| Event | Props | When |
|---|---|---|
| `suggestion_shown` | `place: details_sheet\|expense_form\|expense_drawer`, `count`, `mode: ranked\|recent` | once per form opening per place, the first time suggestions are visible (inline in A/B, or the list opened with nothing typed) |
| `suggestion_accepted` | `place`, `rank` (1-based), `field: vendor\|category\|amount` | one event per tap; `field` is what was tapped. Fields filled along with a vendor are not separate events |
| `expense_recorded.vendor_source` | `suggestion\|picked\|typed\|none` | on save. `suggestion` = tapped with nothing typed (chip, ghost or list); `picked` = picked from the list after typing; `typed` = typed text used as is; `none` = no vendor |

`field: amount` is reserved for a future standalone amount offer; v1 never emits it (the usual amount only travels with a vendor tap). Planner: keep it in the enum or drop it, your call.

## 4. State inventory

| Surface | States |
|---|---|
| Details sheet, Vendor row | empty+ranked; empty+recent (identical look); accepted (chip lit in A); vendor typed (no vendor offers); slow/failed (today's); offline (today's); unsorted (no row); income (no row); large text |
| Details sheet, Category row | person-set (never changed); filled by a vendor tap; empty with vendor set (category offer, F2); empty, no vendor (Capture's chips already serve it, no new offer) |
| Details sheet, VAT row (business only) | empty → filled by vendor; person-set (untouched) |
| Edit sheet | saved vendor (no offers); no vendor (offers); vendor without category (F2) |
| Vendor picker (phone) | nothing typed: ranked or recent; typing: fuzzy (MUT-869); offline: cached recent |
| Portal drawer | amount empty (chips show usual amounts); amount typed (re-ranked by closeness, amounts still shown on list rows only); accepted; list open; failed (recent list); signed out (local mode, same) |

## 5. Copy deck

**No new strings in A or C.** B adds none visible either. Only accessibility labels are new:

| Key (proposed) | ar | en | he |
|---|---|---|---|
| `vendorSuggestionSemantics` (chip/ghost/list row) | المورّد: {name} | Vendor: {name} | ספק: {name} |
| `vendorSuggestionAmountSemantics` (portal, with amount) | المورّد: {name}، {amount} | Vendor: {name}, {amount} | ספק: {name}, {amount} |
| `vendorSuggestionSelectedSemantics` (A, lit chip) | {name}، محدّد | {name}, selected | {name}, נבחר |

Existing strings reused unchanged: `vendor`, `category`, `vendorNone`, `vendorSearchHint`, `hosted.expenses.drawer.vendor*`. Amounts use the field's own money format (₪ / $ first, Plex Mono, tabular). Arabic strings go through `arabic-copy-pass` before build (they are labels only).

## 6. Decisions

| # | Decision | Principle | From |
|---|---|---|---|
| D1 | No label, header or badge on suggestions; cold start looks identical | 8 Says only what's needed; 2 Nothing to set up | research §4-5; every competitor hides the magic |
| D2 | The picker list with nothing typed is ranked in **every** alternative; A and B add an inline offer on top | 1 Starts where they are | research §3 (payee list on focus everywhere) |
| D3 | Fill only empty, untouched fields, only for this entry; undo = the same chip | 3 Fewest decisions (undo, no confirm) | YNAB, Expensify; ADR-239 |
| D4 | Category: 2-of-3 rule, else last; archived → nothing | 2 | YNAB |
| D5 | **Phone shows no usual amount in v1.** On Capture the amount is always typed first on the keypad, and the edit sheet always has an amount (ADR-239 R4 forbids filling it anyway). An amount on a phone chip would be noise | 8, 5 Calm | Basel's keypad-first Capture |
| D6 | Portal shows the usual amount (stable only) on chips/ghost/list rows while Amount is empty, and fills it on accept | 3 | desk job in Shape ("regular bills take one tap") |
| D7 | No late chips: answers after 800 ms are dropped on the phone, the sheet stays as today | 5 Calm; 6 Feels physical (nothing jumps) | — |
| D8 | Max 3 inline (A), drop at large text, never wrap | 9 Accessible | ShortcutChipRow (MUT-263) |
| D9 | No icon in any alternative | icon rule | `assets/icons/source` has nothing that means "suggested", and none is needed |
| D10 | Hour counts only for today's date; nothing in the UI says so | 8 | ADR-525 |

## 7. The three alternatives

**A. Chips under the empty Vendor row** (recommended)
- Thesis: up to three vendors as one-tap chips under the empty Vendor row (phone, iPad, edit sheet) and under the Vendor input (portal, with usual amounts). Tap the lit chip to undo.
- Best at: the counter moment: one tap, top 3 visible, the same chip people already tap under the amount on Capture, so nothing new to learn.
- Costs: a 48 pt row appears while Vendor is empty (must land before the sheet settles or is skipped); one chip at the largest text sizes.
- Learns from: YNAB mobile (next categories as chips), Capture's own ShortcutChipRow.

**B. The top vendor waits in the Vendor row**
- Thesis: the empty Vendor row shows the single most likely vendor as a dashed ghost value; one tap accepts, the rest of the row opens the ranked picker. Portal: ghost inside the input, click or Tab accepts.
- Best at: zero added height; feels like the form already knows when top-1 is right.
- Costs: only one candidate is one tap; a ghost can read as already set and be skipped; undo goes through the picker; a new visual pattern on the phone.
- Learns from: inline completion, QuickBooks' vendor default, YNAB's 2-of-3 for the category ghost.

**C. Only the picker list learns**
- Thesis: nothing new at rest; opening Vendor shows the ranked list (category on each row; portal adds the usual amount).
- Best at: calmest and cheapest: no new chrome, no layout shift, one component.
- Costs: always two taps on the phone; invisible until opened, so the 40 % suggestion target leans on habit.
- Learns from: every app researched (payee list on focus), Toshl's conditional ranking.

**Recommendation: A.** One tap at the moment of paying with a pattern people already use on Capture, and it includes C's ranked list for free. It best serves the epic's success metric (≥ 40 % of vendors from a suggestion, rank ≤ 3).

## 8. Notes for the planner (technical, not for Basel)

- Phone: start the ranking request when Capture's Save opens the sheet (or earlier, debounced on amount), so the 800 ms budget overlaps the sheet's spring. Cache the answer per draft; don't re-request on every rebuild.
- A's chip row on the phone is a new small widget reusing ShortcutChip's chip (extract it rather than copy: same height, ellipsis and drop-at-large-text logic). Selected = lavender pair, as the shortcut chip.
- Portal A: the chips are buttons under the input (a `role="group"` labelled by the Vendor label); Tab order: input → chips → Category.
- Existing "from this vendor" lines (`recordFill`/`VendorFilled` hints on the portal) stay exactly as today; this epic adds no source note (Basel 2026-12-06: source notes go behind an icon, and none is needed here).
- `vendor_source` classification needs the picker to report whether the query was empty at pick time.
- Placeholders: none. No illustration, icon or motion asset is needed; the moments pass may still decide on haptics (A: selection click on accept, a light tick on undo).
