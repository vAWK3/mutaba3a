# MUT-1402 rest: VAT at risk (MUT-1796 portal, MUT-1797 phone) and suggestions on To review (MUT-2117 portal, MUT-2118 phone; engine MUT-1804). UX

ux-architect, 2026-12-17. **Status: Basel picked Q1 = A and Q2 = A (2026-12-17 08:55) and "go with recommendations on all".** This file is the refined A for both questions. B and C stay below as *not chosen*. Page: `wireframes.html` (A is the default; B and C are still reachable). Research: `research.md`. Plan: `plan.md`.
All Arabic and Hebrew is a **draft for `arabic-copy-pass`** and the Review Desk.

Basel's answers applied here:
- **D1:** the figure includes the 18% estimate on ILS expenses with no VAT recorded. It's one figure with no "≈".
- **D2:** the five MUT-1804 constants as recommended (plan.md).
- **Share** is Share list: the period's missing-receipt list, sent through the share sheet.
- **Period:** the just-ended VAT period is shown until its filing due day, then the current one.
- **Later:** lasts until the next VAT period. Books check keeps the finding meanwhile.

Rule ids follow plan.md T5/T7. **R17** is VAT at risk (one Books check finding per profile and period). Reconciliation is **R18** (statement row with no books record), **R19** (card or bank expense not on its statement), **R20** (method or account disagrees with its statement row) and **R21** (cheque cleared, no bank row), plus **R13** revised (cheque with no photo).

---

## 0. Rules this design keeps

| Rule | Where it bites |
|---|---|
| VAT figure only, never the expense total | The line shows ₪ VAT. Needs receipt rows keep each expense's own amount (single-record detail, as today). |
| Hedge with "might" | The headline verb. There's no "≈" (D1). |
| Never on Home | The line appears only on Expenses › Needs receipt (portal), Out › Needs receipt (phone) and Books check (R17). Home's sources don't read R17 (plan T5). |
| VAT period that the return counts | Server `period`: the just-ended period until its due day, then the current one. Monthly → "Dec"; bimonthly → "Nov–Dec". |
| No new intake | Add receipts opens the existing channels: upload, scan, email-in address, plus Share list. Row Attach is unchanged. |
| Minimal copy | A status, a number, an action. No sentence explains anything. |
| Status only when wrong | No line at N = 0. No suggestion line, no icon and no panel when an item has no finding. |
| No clutter | One line above the list. On a To review item, one line per finding under its field. Tiles carry one small icon at most. |
| Levantine months, Latin digits, 24-hour | «تشرين الثاني–كانون الأول». No times shown. |
| Card last 4 only (ADR-482) | «بطاقة ··4821», "Card ··4821", «כרטיס ··4821». A bank account shows its label only. The shared list carries no account data. |
| Glossary | Needs receipt / ينقصها إيصال / חסרה קבלה. "Without receipt" (person-marked, MUT-1651) is not counted. Books check / فحص الدفاتر / בדיקת הספרים. To review / للمراجعة / לבדיקה. Statement / كشف حساب / דף חשבון. Card / بطاقة / כרטיס. Cheque / شيك / שיק. Later / لاحقًا / אחר כך. Scan / مسح / סריקה. Upload / رفع / העלאה. Share / مشاركة / שיתוף. VAT inside a VAT line: الضريبة / מע״מ. |
| **Books check pane is MUT-2091's** (wireframes pending) | The R17 finding and the R13/R18–R21 findings in Books check use **whatever finding row MUT-2091 picks**. This design draws only a labelled stand-in row and does not redesign the pane. |

---

## 1. Information architecture

| Object | en | ar (draft) | he (draft) |
|---|---|---|---|
| VAT at risk | You might miss ₪X VAT | قد يفوتك ₪X من الضريبة | ייתכן שיתפספס לך מע״מ של ₪X |
| Its expenses | Needs receipt | ينقصها إيصال | חסרה קבלה |
| Period label | Nov–Dec / Dec | تشرين الثاني–كانون الأول / كانون الأول | נובמבר–דצמבר / דצמבר |
| A suggestion on an item | (no noun, only the line) | — | — |
| Dismiss a suggestion | Ignore | تجاهل | התעלמות |

| Surface | Q1 VAT line (A) | Q2 suggestions (A) |
|---|---|---|
| Portal Home | never | never |
| Portal Expenses `?view=needs` | the line above the list | — |
| Portal Expenses `?view=review` | — | a small icon on the tile; lines under fields in the review drawer |
| Portal Books check | R17 finding (MUT-2091 row) → Open → Needs receipt filtered | R13/R18–R21 findings, the same keys and dismissals (AC11) |
| Phone Out › Needs receipt | the line under the view chips | — |
| Phone Out › To review | — | a small icon on the row; lines under fields in the review sheet |
| Phone Books check (MUT-2094) | R17 row | R13/R18–R21 rows |
| Push / mail | none | none |

Links:
- Figure → `?view=needs&from=<start>&to=<end>` (the existing Dates filter, VAT-period preset).
- R17 Open → the same place.
- Fix → the Books check action (`SET_FIELD`, `LINK`, `REVIEW_STATEMENT_ROW`, `REVIEW_EXPENSE_STATEMENT`, `REVIEW_CHEQUE`, `ADD_CHEQUE_IMAGE`).
- Ignore → the shared dismissal.

---

## 2. Refined A: Q1, the VAT line

### Anatomy (portal and phone)

`[figure button: "You might miss ₪779 VAT"] [meta: "7 expenses · Nov–Dec"] ··· [Add receipts ▾] [Later]`

- **Figure button:** the whole headline is one target. It sets the Dates filter to the period, and the filter chip shows "Nov–Dec" with Clear (existing). Once filtered, the line stays, since it already describes these rows.
- **Add receipts:**
  - Portal: a menu anchored under the button, with Upload, Email in and Share list.
  - Phone: a sheet from the bottom with Scan, Upload, Email in and Share list. Each row is 52 pt.
  - What each channel does:
    - **Upload:** the existing multi-file picker. Files land in To review and match as today.
    - **Scan (phone):** the existing system scanner. Same path.
    - **Email in:** copies the profile's receipts address. Toast: "Address copied".
    - **Share list:** the period's rows as plain text (title line, then "supplier · date · amount" per row). Phone: the system share sheet. Portal: the Web Share API where the browser has it, otherwise copy, with the toast "List copied". No account data, no VAT figure, no profile id.
- **Later:** hides the line for this profile and period (server preference, so all devices agree). The toast says "Later" with Undo. The R17 finding stays in Books check until N = 0. A new period shows the line again.
- **Tone:** butter (warning). Never rose (it isn't an error) and never mint.

### How the figure moves
- It drops only when an expense leaves Needs receipt: Attach on a row, or a receipt from To review filed against it. A file uploaded from the menu sits in To review until it's filed, so the figure doesn't move on upload alone. That's on purpose: the figure always equals the rows shown.
- On the drop, the number rolls to the new value (150 ms, critically damped). The row collapses in place, and the existing "Receipt attached" toast shows with Undo. Undo rolls it back up.
- At N = 0 the line collapses away. If Needs receipt has nothing else, the chip hides (existing rule) and the page shows its existing empty text. There's no "all done" message.

### State inventory (final)

| # | Server / context | Portal shows | Phone shows |
|---|---|---|---|
| S1 | OK, N ≥ 2 | full line | full line (wraps: figure / meta / actions) |
| S2 | OK, N = 1 | "1 expense" | same |
| S3 | an expense leaves the list | figure rolls down, row collapses, toast + Undo | same + lightImpact on the row leaving (existing Attach haptic) |
| S4 | N = 0 in period | line gone; older rows still listed | same |
| S5 | RATE_MISSING, or OK with a ₪0 figure (only foreign or unknown) | count only: "7 expenses need a receipt · Nov–Dec". Never ₪0 | same |
| S6 | NOT_REGISTERED / NO_PERIOD | nothing | nothing |
| S7 | Later set for this period | nothing on Needs receipt; R17 in Books check | same |
| S8 | monthly filer | period "Dec" | same |
| S9 | the 1st to the due day after a period ends | the just-ended period ("Nov–Dec" on 9 Jan) | same |
| S10 | accountant in client books / bookkeeper without write | figure button only (filtering is fine). No Add receipts, no Later (Later is the owner's preference) | (accountant desk on the phone: same) |
| S11 | offline (phone) | — | last known line from cache. Scan and Upload queue as today. Email in and Share list work. **Later disabled** (a server preference) |
| S12 | loading | nothing until the answer arrives. No skeleton line, no layout jump: the line slides the list down (height spring) | same |
| S13 | request failed | nothing (the list still works). Retry on next visit | same |
| S14 | flag `VAT_AT_RISK_ENABLED` off | nothing | nothing |

---

## 3. Refined A: Q2, suggestions on a To review item

### Anatomy
- **Tile (portal gallery) and row (phone list):** one small icon (`needs suggestion icon`) at the tile's top end when the item has ≥ 1 finding. Its label, on hover or long-press and for VoiceOver, is "{n} to check". No chip, no text on the tile.
- **Review drawer (portal) and review sheet (phone):** each finding is one butter line **directly under the field it concerns**:

| Rule | Under | Line | Fix | Fix does |
|---|---|---|---|---|
| R20 method or account disagrees | Paid with | The statement says Card ··4821 | Set to Card ··4821 | `SET_FIELD paidWith + paymentAccountId`, applied at once |
| R19 not on its statement | Amount | Not on the Nov statement · Card ··4821 | Open statement | opens the statement read over the drawer |
| R18 statement row, no expense | Amount | On the Nov statement · no expense | Link | `LINK` the item's expense to that row, applied at once |
| R21 cheque cleared, no bank row | Cheque block | Cheque 004812 · not on the bank statement | Open statement | opens the bank statement read |
| R13 cheque with no photo | Cheque block | Cheque 004812 · no photo | Add photo | the cheque block's existing scan/upload slot |

- Every line ends with **Ignore** (a text button), which is the shared dismissal.
- **At most 3 lines** per item. A fourth or more shows "+1" / "+2" after the last line, opening Books check filtered to this item's records. It's rare: the engine runs only on the item's records.

### Behaviour
- **Fixes apply at once**, the same call as Books check (`POST /v1/books-check/apply`), not on the drawer's Save. The field updates in the same frame, flashes mint for 600 ms (*status* feedback), and the line collapses in place. The toast says "Updated" with Undo. Unsaved edits in other fields of the drawer are kept. If the person had edited *the same* field, the fix replaces that draft value, and Undo restores the draft.
- **Open statement** stacks the statement read over the drawer (portal: a second drawer from the same edge, parent dimmed; phone: a pushed sheet). Closing it returns to the item where it was.
- **The engine runs after filing** (scoped run, plan MUT-1804). Lines that arrive while the drawer is open fade in under their field (200 ms). There's no spinner and no placeholder, and the drawer doesn't jump: the space opens with a height spring.
- **No finding:** the item is exactly as To review is today.

### State inventory (final)

| # | Condition | Shows |
|---|---|---|
| T1 | no finding | nothing |
| T2 | one | one line under its field + icon on the tile/row |
| T3 | two or three | one line each, under their fields |
| T4 | four or more | three lines + "+N" |
| T5 | engine still running | nothing; lines fade in when ready |
| T6 | fix applied | field updates + mint flash; line collapses; toast Updated + Undo; phone lightImpact on the same frame |
| T7 | Ignore | line collapses; toast Ignored + Undo; dismissed in Books check too |
| T8 | fix failed (version conflict, closed month) | line stays; the existing error toast; closed month disables the fix with the existing closed-month mark |
| T9 | accountant / no write | lines without Fix and Ignore |
| T10 | offline (phone) | lines from cache; Fix and Ignore disabled |
| T11 | flag `BOOKS_RECONCILE_ENABLED` off | nothing |

---

## 4. apple-design pass on the refined A (each finding names its principle)

| # | Finding | Principle | Done in the refinement |
|---|---|---|---|
| 1 | The Add receipts menu floated at a fixed spot | Spatial consistency (§7): anchor to the trigger | Menu anchored under the button, scaling from it. The phone sheet rises from the bottom and returns there. |
| 2 | Changing the figure only at the end of a refetch felt like a jump | Response (§1), continuous feedback | The number rolls on the same frame the row leaves, critically damped (damping 1.0, response 0.3). Reduced motion: cross-fade. |
| 3 | A fix changed a value with no sign of what changed | Feedback, *status* kind (§16) | The changed field flashes mint for 600 ms. VoiceOver announces "Paid with: Card ··4821". |
| 4 | The suggestion's relation to its field was visual only | Grouping and mapping (§16); Accessibility | The line sits under its field, and the field gets `aria-describedby` to the line, so VoiceOver reads field then suggestion. |
| 5 | Lines arriving after filing would push content | Interruptibility (§3); Craft | Space opens with a height spring from the current layout. Nothing is locked while it animates. |
| 6 | "Are you sure?" on Later or Ignore would be friction | Agency (§16): undo over confirmation | No dialog anywhere. Undo in the toast. |
| 7 | Butter vs rose | Feedback kinds: warning, not error | All lines and the VAT line are butter. Rose is kept for real errors. |
| 8 | Phone fix buttons were 32 pt | Flexibility / Accessibility: 44 pt targets | Phone fix, Ignore, Add receipts and Later are 44 pt. |
| 9 | Haptics on every update would be noise | Multimodal Utility and Harmony (§13) | lightImpact only on a fix applying and a row leaving, on the same frame. Nothing on the figure rolling or on Later. |
| 10 | Opening a statement from the drawer lost the item | Wayfinding (§16); Spatial consistency | Stacked drawer or pushed sheet; closing returns to the item. |
| 11 | Long Arabic period label on a 375 pt phone | Arabic first; size-specific typography (§15) | The line wraps into figure / meta / actions. The figure stays first and is never truncated. Months are full Levantine names. |
| 12 | A dashboard-like figure risks becoming a "total" | Purpose (§16); Basel's no-totals rule | One line, body size + semibold, no big numerals, never sticky, never on Home. |

---

## 5. Changes from the A that Basel saw (go back to him once, together)

1. **Q2: a fix applies at once, with Undo**, instead of waiting for the drawer's Save. The wireframe didn't say either way; this matches Books check (one engine, AC11).
2. **Q2: the changed field flashes mint** after a fix (new feedback, 600 ms).
3. **Q2: two more line placements shown**: R19 and R18 under Amount (the page showed only Paid with and the cheque block). Also a "+N" link when an item has more than 3 findings (new string).
4. **Q1: accountant and read-only view** shows the figure only, with no Add receipts and no Later (new state).
5. **Q1: Later is disabled offline on the phone** (new state).
6. **Q1: Share list on the portal** uses the browser's share or copies the list, toast "List copied" (new string).
7. **Q1: the figure drops only when an expense leaves the list.** An upload waits in To review until it's filed (behaviour clarification).
8. Visual only: the menu is anchored under Add receipts, and phone buttons are 44 pt.

None of these changes the layout or the place he picked.

---

## 6. Copy deck (final draft; ar/he for arabic-copy-pass, en for /slopmonster)

### Q1 (keys under `hosted.expenses.vatRisk.*` portal; ARB `vatRisk*` phone)

| Key | en | ar | he |
|---|---|---|---|
| line | You might miss {amount} VAT | قد يفوتك {amount} من الضريبة | ייתכן שיתפספס לך מע״מ של {amount} |
| meta | {count, plural, one {1 expense} other {# expenses}} · {period} | {count, plural, one {مصروف واحد} two {مصروفان} few {# مصاريف} many {# مصروفًا} other {# مصروف}} · {period} | {count, plural, one {הוצאה אחת} other {# הוצאות}} · {period} |
| countOnly | {count, plural, one {1 expense needs a receipt} other {# expenses need a receipt}} · {period} | {count, plural, one {مصروف واحد ينقصه إيصال} two {مصروفان ينقصهما إيصال} few {# مصاريف ينقصها إيصال} many {# مصروفًا ينقصه إيصال} other {# مصروف ينقصه إيصال}} · {period} | {count, plural, one {להוצאה אחת חסרה קבלה} other {ל-# הוצאות חסרה קבלה}} · {period} |
| a11y | You might miss {amount} VAT on {count} expenses, {periodLong} | قد يفوتك {amount} من الضريبة على {count} مصاريف، {periodLong} | ייתכן שיתפספס לך מע״מ של {amount} על {count} הוצאות, {periodLong} |
| add | Add receipts | إضافة إيصالات | הוספת קבלות |
| upload | Upload | رفع | העלאה |
| scan | Scan | مسح | סריקה |
| email | Email in | إرسال بالبريد | שליחה במייל |
| share | Share list | مشاركة القائمة | שיתוף הרשימה |
| later | Later | لاحقًا | אחר כך |
| toast.copied | Address copied | نُسخ العنوان | הכתובת הועתקה |
| toast.listCopied | List copied | نُسخت القائمة | הרשימה הועתקה |
| toast.later | Later | لاحقًا | אחר כך |
| shareList.title | Receipts needed · {period} | إيصالات مطلوبة · {period} | קבלות חסרות · {period} |
| shareList.row | {supplier} · {date} · {amount} | {supplier} · {date} · {amount} | {supplier} · {date} · {amount} |
| period.two | {from}–{to} (Nov–Dec) | تشرين الثاني–كانون الأول | נובמבר–דצמבר |
| period.one | {month} (Dec) | كانون الأول | דצמבר |
| check.r17 (Books check finding) | You might miss {amount} VAT · {count} · {period} | قد يفوتك {amount} من الضريبة · {count} · {period} | ייתכן שיתפספס לך מע״מ של {amount} · {count} · {period} |
| check.r17.countOnly | {count} need a receipt · {period} | {count} ينقصها إيصال · {period} | ל-{count} חסרה קבלה · {period} |
| check.open | Open | فتح | פתיחה |

### Q2 (keys under `hosted.booksCheck.onItem.*`; ARB `reconOnItem*`)

| Key | en | ar | he |
|---|---|---|---|
| r20 | The statement says {account} | في الكشف: {account} | בדף החשבון: {account} |
| r20.fix | Set to {account} | تغيير إلى {account} | שינוי ל{account} |
| r19 | Not on the {month} statement · {account} | غير موجود في كشف {month} · {account} | לא מופיע בדף החשבון של {month} · {account} |
| r18 | On the {month} statement · no expense | في كشف {month} · بلا مصروف | בדף החשבון של {month} · אין הוצאה |
| r18.fix | Link | ربط | קישור |
| r21 | Cheque {no} · not on the bank statement | شيك {no} · غير موجود في كشف البنك | שיק {no} · לא מופיע בדף חשבון הבנק |
| r13 | Cheque {no} · no photo | شيك {no} · بلا صورة | שיק {no} · אין צילום |
| r13.fix | Add photo | إضافة صورة | הוספת צילום |
| openStatement | Open statement | فتح الكشف | פתיחת דף החשבון |
| ignore | Ignore | تجاهل | התעלמות |
| more | +{count} | +{count} | +{count} |
| iconLabel | {count} to check | {count} للفحص | {count} לבדיקה |
| toast.updated | Updated | تم التحديث | עודכן |
| toast.ignored | Ignored | تم التجاهل | ההצעה הוסרה |
| undo | Undo (existing key) | تراجع | ביטול |
| account.card | Card ··{last4} (existing) | بطاقة ··{last4} | כרטיס ··{last4} |

`{month}` is the statement's month, in Levantine form in Arabic («تشرين الثاني»).

---

## 7. Analytics events (docs/analytics/events.json; contract bump in each ticket)

None carries an amount, vendor, account, tail or month. Each fires once the server has confirmed it, where there's a write.

| Event | Emitters | Properties | Fires | Ticket |
|---|---|---|---|---|
| `vat_at_risk_shown` | portal, ios, android | `state` enum ok, count_only · `count_bucket` enum one, two_to_five, six_to_twenty, over_twenty · `period_kind` enum monthly, bimonthly | once per Needs receipt page view or screen visit when the line shows | 1796 / 1797 |
| `vat_at_risk_opened` | portal, ios, android | `place` enum line, books_check | figure tapped, or R17's Open | 1796 / 1797 |
| `vat_at_risk_add` | portal, ios, android | `channel` enum upload, scan, email, share_list | a channel chosen from Add receipts | 1796 / 1797 |
| `vat_at_risk_later` | portal, ios, android | — | Later confirmed by the server | 1796 / 1797 |
| `vat_at_risk_cleared` | portal, ios, android | — | the last expense of the period left the list while the line was on screen | 1796 / 1797 |
| `review_suggestion_shown` | portal, ios, android | `rule` enum r13, r18, r19, r20, r21 | once per item open per rule shown | 2117 / 2118 |
| `books_check_finding_applied` (existing) | portal, ios, android | `rule` gains r17–r21 (and r14–r16 if absent) · **new** `place` enum report, review | a fix applied | 1795 adds r17; 1804 adds r18–r21; 2117 adds `place` |
| `books_check_finding_dismissed` (existing) | portal, ios, android | same additions | Ignore / Later via R17 | same |

R17's Later is the same dismissal (plan T5), so `vat_at_risk_later` and `books_check_finding_dismissed{rule:r17, place:review}` would double count. **Decision:** the line sends only `vat_at_risk_later`, and Books check's dismiss of R17 sends `books_check_finding_dismissed{rule:r17, place:report}`.

---

## 8. QA scenarios (ids, steps)

### Portal (release-QA; `qa/features/portal/<area>.yaml`, specs `qa/specs/portal/<area>.spec.ts`, tag `@portal.<area>.<id>`)

Seed: business profile "Rana Studio", VAT-registered, bimonthly; Nov–Dec 2026 expenses without a receipt:

| Supplier | Date | Amount |
|---|---|---|
| Nazareth Paper | 5 Dec | ₪2,360 |
| Partner | 10 Dec | ₪129 |
| Paz Yellow | 3 Dec | ₪310 |
| Office Depot | 28 Nov | ₪642 |
| ACE | 21 Nov | ₪1,180 |
| Bezeq | 15 Nov | ₪389 |
| Cellcom | 2 Nov | ₪99 |

Also HOT (18 Oct, ₪249) and Super-Pharm (9 Oct, ₪87.90) outside the period.

| Area file | id | Steps | Expect |
|---|---|---|---|
| expenses | `vat-at-risk-line` | open Expenses › Needs receipt | line "You might miss ₪779 VAT · 7 expenses · Nov–Dec"; no expense total anywhere on the line |
| expenses | `vat-at-risk-filter` | tap the figure | Dates filter = Nov–Dec; the October rows are gone; the line stays |
| expenses | `vat-at-risk-drops` | Attach a receipt to Nazareth Paper | figure ₪419, count 6, toast with Undo; Undo restores ₪779 |
| expenses | `vat-at-risk-cleared` | attach receipts to all 7 | line gone; October rows remain; no "all done" text |
| expenses | `vat-at-risk-count-only` | profile with no VAT rate for the period | "7 expenses need a receipt · Nov–Dec"; no ₪ |
| expenses | `vat-at-risk-exempt` | exempt-dealer profile with the same expenses | no line |
| expenses | `vat-at-risk-add` | Add receipts › Email in; then Share list | toast "Address copied"; then share or "List copied" |
| expenses | `vat-at-risk-later` | Later | line gone, toast Later + Undo; Books check lists R17; its Open lands on Needs receipt filtered to Nov–Dec |
| expenses | `vat-at-risk-read-only` | accountant opens the client's Needs receipt | figure only; no Add receipts, no Later |
| home | `no-vat-at-risk` | open Home with the same seed | no VAT figure, no R17 text |
| books-check | `r17-vat-at-risk` | open Books check | one R17 finding with ₪779 · 7 · Nov–Dec (MUT-2091 row) |
| receipts | `review-suggestion-method` | upload the Office Depot receipt (card slip ··4821) for the Cash expense, open it in To review | under Paid with: "The statement says Card ··4821" with Set to Card ··4821 |
| receipts | `review-suggestion-fix-undo` | tap Set to Card ··4821, then Undo | Paid with = Card ··4821, line gone, toast Updated; Undo restores Cash and the line |
| receipts | `review-suggestion-none` | file the Partner receipt that matches its statement row | no line, no icon on the tile |
| receipts | `review-suggestion-cheque` | file the Nazareth Paper cheque payment with no photo, cleared with no bank row | two lines under the cheque block: no photo (Add photo), not on the bank statement (Open statement) |
| receipts | `review-suggestion-ignore-shared` | Ignore a suggestion, then open Books check | the finding is dismissed there too |
| books-check | `reconcile-same-as-review` | run Books check by hand on the same seed | the same finding keys as To review showed (brief scenario 10) |

### Phone (Flutter release-QA; `mutaba3a/qa/features/ios/<area>.yaml`, scenarios `mutaba3a/integration_test/qa/<area>_<id>_scenario.dart`)

| Area file | id | Steps | Expect |
|---|---|---|---|
| expenses | `vat-at-risk-line` | Out › Needs receipt (same seed) | the line with ₪779 · 7 expenses · Nov–Dec, wrapped onto lines, 44 pt actions |
| expenses | `vat-at-risk-add-sheet` | Add receipts | sheet: Scan, Upload, Email in, Share list; Share list opens the system share sheet with the list text |
| expenses | `vat-at-risk-drops` | Attach on Nazareth Paper | ₪419 · 6 |
| expenses | `vat-at-risk-later` | Later | line gone; Books check shows R17 |
| expenses | `vat-at-risk-offline` | airplane mode | line from cache; Later disabled; Scan queues |
| expenses | `vat-at-risk-arabic` | Arabic | «قد يفوتك ‎₪779 من الضريبة» · «7 مصاريف · تشرين الثاني–كانون الأول» |
| review | `suggestion-method` | open the Office Depot item in To review | line under Paid with with Set to Card ··4821 (44 pt) |
| review | `suggestion-fix-undo` | fix, then Undo | as portal; lightImpact on the fix |
| review | `suggestion-none` | open the Partner item | no line, no icon |
| review | `suggestion-offline` | offline | lines shown, fix disabled |

---

## 9. Technical defaults taken

- Later is a server profile preference keyed by period (`vatRiskLaterPeriodKey`), the same as R17's dismissal (plan T5). One record, both surfaces.
- "Without receipt" expenses are not counted (plan T1).
- The figure is in whole shekels (`Math.round(vatMinor / 100)`), shown LTR-isolated in RTL.
- Q1 refetches with the Needs receipt list (same invalidation as Attach / No receipt / filing), so the figure and the rows never disagree.
- Q2 lines read `findings` on the To review read model (plan MUT-1804). The fix goes through `POST /v1/books-check/apply`, and Ignore through the dismiss endpoint. There's no new endpoint.
- The Share list text is built on the device from the rows already loaded, with no server call.

## 10. Memory-rule check on the refined A

The refined A shows no expense total, nothing on Home, no explainer sentence, no "all clear", no account number beyond the last 4 digits, and no new chip with a learned meaning. The tile icon is a status-when-wrong mark, with its words on hover or long-press.

---

## Appendix: the alternatives as offered (B and C not chosen)

### Q1
- **A. One quiet line atop the list. CHOSEN** (refined in §2).
- **B. Summary card with the intake actions inline. NOT CHOSEN.** A card with a large figure and Upload (or Scan) · Email in · Share list, with Later in a corner. Best at conversion. It was the heaviest option and read like a dashboard total.
- **C. Folded into the VAT-period group header. NOT CHOSEN.** Needs receipt regrouped by VAT period, with the figure in the current period's header. Best at organisation. It would have changed grouping that MUT-794 and MUT-1652 own.

### Q2
- **A. Inline line under the field it concerns. CHOSEN** (refined in §3).
- **B. A chip that expands. NOT CHOSEN.** "2 to check" on the tile and the drawer header, expanding to the lines. It cost a tap every time and added a chip whose meaning had to be learned.
- **C. A grouped "Check" section at the bottom. NOT CHOSEN.** One section above the footer. It was organised, but far from the field it changes and below Save on the phone.
