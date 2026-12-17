# MUT-1402 rest: VAT at risk (MUT-1796 portal, MUT-1797 phone) and suggestions on To review (MUT-1804 entry point 1). UX

ux-architect, 2026-12-17. Status: **wireframes for Basel's pick**, with no code before he picks (see feedback-ui-approval-before-code). Page: `wireframes.html` in this folder. Research: `research.md`.
All Arabic and Hebrew below is a **draft for `arabic-copy-pass`** and the Review Desk.

---

## 0. Rules this design keeps (from memory and the brief)

| Rule | Where it bites |
|---|---|
| The VAT figure only, never the expense total (vat-missing-receipt-nudge) | Q1 shows ₪ VAT. Needs receipt rows keep each expense's own amount, which is single-record detail, as today. |
| Hedge with "might" (claimability is the accountant's call) | Q1 headline verb. |
| Never on Home (feedback-no-totals-on-home) | Q1 appears only on Expenses › Needs receipt, the phone's Out › Needs receipt, and Books check. |
| Current VAT period, monthly or bimonthly | Q1 period label from the server's `period` (key, start, end). |
| No new intake | Q1 actions are the existing Attach per row, the upload, the scan, the email-in address, and the share sheet. |
| Minimal copy, no explainers (feedback-minimal-ui-copy, no-explainer-hints) | Each line is a status, a number and an action. There's no "why" text anywhere. |
| Status only when wrong (feedback-status-only-when-wrong) | Q2 shows nothing when no suggestion exists. Q1 shows nothing when N = 0. |
| No clutter, grouping over per-row chips (feedback-no-clutter) | Q1 C and Q2 C are the grouped options. No alternative puts a new chip on every row. |
| Levantine months, 24-hour times | تشرين الثاني–كانون الأول; no times are shown. |
| Card last 4 only (ADR-482) | «بطاقة ··4821», "Card ··4821", «כרטיס ··4821». Bank accounts show their label only, never a number. |
| Glossary | Needs receipt / ينقصها إيصال / חסרה קבלה (not "No document", which is the income side's بلا مستند). Books check / فحص الدفاتر / בדיקת הספרים. To review / للمراجعة / לבדיקה. Statement / كشف حساب / דף חשבון. Card / بطاقة / כרטיס. Cheque / شيك / שיק. Later / لاحقًا / אחר כך. Scan / مسح / סריקה. Upload / رفع / העלאה. Share / مشاركة / שיתוף. VAT short form inside a VAT line: الضريبة / מע״מ. |
| Books check pane is being redesigned (MUT-2091, wireframes pending) | The Q1 finding and the Q2 findings (R13–R17) in Books check **use whatever finding row MUT-2091 picks**. This design draws only a stand-in row and does **not** redesign the pane. |

---

## 1. Information architecture

### Objects and names

| Object | en | ar (draft) | he (draft) | Source |
|---|---|---|---|---|
| VAT at risk (the figure) | VAT you might miss | ضريبة قد تفوتك | מע״מ שעלול להתפספס | New. Server MUT-1795 `vatMinor` |
| The expenses behind it | Needs receipt | ينقصها إيصال | חסרה קבלה | Glossary `needs-receipt` |
| The period | VAT period (label only: "Nov–Dec") | فترة التقرير (label: تشرين الثاني–كانون الأول) | תקופת מע״מ (label: נובמבר–דצמבר) | Glossary `vat-period`. The word itself is never shown, only the months |
| A reconciliation suggestion | (no noun shown, just the line) | — | — | Books check finding R13–R17, SUGGESTED |
| Ignore a suggestion | Ignore | تجاهل | התעלמות | Same action and dismissal as Books check (AC11) |

### Where it lives

| Surface | Q1 VAT at risk | Q2 suggestions |
|---|---|---|
| Portal Home `/p/$id/` | **never** | never |
| Portal Expenses `?view=needs` | **yes** (A/B/C differ in where) | — |
| Portal Expenses `?view=review` | — | **yes**, on the item: on its tile and in its review drawer |
| Portal Books check `/p/$id/check` | one finding: "You might miss ₪X VAT · N · period" → Open | the same R13–R17 findings, shared keys |
| Phone Out › Needs receipt | **yes** | — |
| Phone Out › To review | — | **yes**, on the item and its review sheet |
| Phone Books check (MUT-2094) | one finding row (MUT-2091/2094 row) | R13–R17 rows |
| Push, mail | none. This epic adds no new reminder; Books check already has its cadence | none |

### Entry points and links

- Q1 headline tap → Needs receipt **filtered to the period** (`?view=needs&from=<start>&to=<end>`; the existing `SupplierDateBar` VAT-period preset). The filter chip shows the period and can be cleared as today.
- Q1 Books check finding → the same filtered view.
- Q1 **Later** → hidden on Needs receipt for this period on this profile (stored per profile and period key). The Books check finding stays until N = 0. A new period shows the line again.
- Q2 fix button → the Books check action (`LINK`, `SET_FIELD paidWith/paymentAccountId`, `REVIEW_STATEMENT_ROW` opens the statement read, `REVIEW_CHEQUE`, `ADD_CHEQUE_IMAGE` opens scan/upload for the cheque). Ignore → dismissal shared with Books check.

---

## 2. Journeys

**Rana (graphic studio, VAT-registered, bimonthly), the first time.** On 17 Dec she opens Expenses because the Needs receipt chip reads 7. The top of the list says she might miss ₪779 VAT on 7 expenses in Nov–Dec. She taps it, and the list narrows to Nov–Dec. Two receipts are in WhatsApp. On the phone she shares them into MTB3A (an existing channel: they land in To review and match), and she scans the Paz receipt that's in her wallet. Each match drops the figure: ₪779 → ₪419 → ₪372. The rest are in the accountant's hands, so she taps Later. The line leaves Needs receipt, and Books check still lists it.

**The hundredth time.** The line is a habit check at the end of the period. When Needs receipt is empty, the chip is gone and so is the line: no "all done" banner.

**Q2, Yossi files a receipt.** He uploads the Office Depot receipt. It sits in To review matched to his ₪642 expense. Under the payment method the item says "The statement says Card ··4821" with [Set to Card ··4821]. He taps it, the method changes, and the line leaves with Undo in the toast. Nothing else appears on the item. Another receipt with no suggestion looks exactly as To review looks today.

---

## 3. Flows and states

### Q1 states (server `state`, `count`, `vatMinor`)

| # | Condition | Shows | Wireframe state |
|---|---|---|---|
| S1 | OK, count ≥ 2 | figure + count + period + action | "Many (7)" |
| S2 | OK, count = 1 | figure + "1 expense" | "One" |
| S3 | after a receipt is attached or matched | the figure and count update in place; the number rolls down (150 ms, reduced motion = cross-fade); the row leaves; existing toast + Undo | "Receipt added" |
| S4 | the last one cleared (count = 0) | the line is **gone**, the Needs receipt chip hides (existing rule), the page shows its existing empty text | "Last one cleared" |
| S5 | RATE_MISSING (no VAT rate for the period, MUT-1778) | **count only**: "7 expenses need a receipt · Nov–Dec". Never ₪0 | "Rate missing" |
| S6 | OK but `vatMinor` = 0 (e.g. all foreign currency with no VAT recorded) | treated like S5: count only, never ₪0 | (same as S5) |
| S7 | NOT_REGISTERED (exempt dealer, personal profile) | nothing; Needs receipt as today | "Exempt / personal" |
| S8 | NO_PERIOD (no VAT period known) | nothing; Needs receipt as today | (same as S7) |
| S9 | Later tapped | hidden on Needs receipt until the next period; Books check finding remains | "Later → Books check" |
| S10 | monthly filer | period label is one month: "Dec" / «كانون الأول» / «דצמבר» | "Monthly" toggle |
| S11 | offline (phone) | last known figure, unchanged; actions that need the network say "Offline" (existing banner) | phone "Offline" |
| S12 | accountant viewing client books (read-only) | figure shown, no actions except Open | noted |

The figure is shown in **whole shekels** (`₪779`): it's an estimate, hedged, and the rows keep exact amounts. One figure, no split. The server's `recordedMinor` / `estimatedMinor` split goes to analytics and is an open question for Basel (whether to mark the estimate, see §7).

### Q2 states (per To review item)

| # | Condition | Shows |
|---|---|---|
| T1 | no suggestion | **nothing** (no panel, no "all clear", no icon) |
| T2 | one suggestion | one line + fix + Ignore |
| T3 | two or more | one line each (max 3 visible; a fourth folds under "+1") |
| T4 | the engine is still running after filing | nothing yet; the line fades in when ready (never a spinner on the item) |
| T5 | fix tapped | line leaves on the press frame, toast "Updated" + Undo; any record the fix opens (a statement read) opens over the page |
| T6 | Ignore | line leaves, toast + Undo; Books check shows it dismissed (shared) |
| T7 | read-only (accountant, closed month) | lines without fix buttons; closed month: fix disabled with the existing closed-month note |
| T8 | offline (phone) | lines shown from cache; fix buttons disabled |

Suggestion lines (what each rule says on the item):

| Rule | Line | Fix |
|---|---|---|
| R16 method/account disagrees | The statement says Card ··4821 | Set to Card ··4821 |
| R15 card/bank expense not on its statement | Not on the Nov statement · Card ··4821 | Open statement |
| R14 statement row with no books record (the filed receipt's likely row) | On the Nov statement · no expense | Link |
| R17 cheque cleared, no bank row | Cheque 004812 · not on the bank statement | Open statement |
| R13 cheque with no photo | Cheque 004812 · no photo | Add photo |

---

## 4. The alternatives

### Q1: VAT at risk line

**A. One quiet line atop the list.** *Thesis: the figure is a status of the list, so it sits at the top of the list.* Portal: a single line above the month groups. It holds the figure (semibold), "7 expenses · Nov–Dec" muted, an **Add receipts** button that opens the existing upload picker (multi-file; files match like To review) with Email in and Share list in its menu, and **Later**. Tapping the figure filters to the period. Phone: the same line under the Needs receipt chip. Add receipts opens the existing Add sheet: Scan · Upload · Email in · Share list.
- *Best at:* calm. One line, one action, the rows below unchanged. Fits Purpose and Simplicity (apple-design §16): the list is the work, and the line only says what it costs.
- *Costs:* small, so it's easy to scroll past on a long list (it isn't sticky).
- *Learns from:* Xero's status line on a bank line, Expensify's one-line violation.

**B. Summary card with the intake actions inline.** *Thesis: the moment of seeing the figure is the moment to act, so the three ways in are right there.* Portal: a card above the list with the figure large, count and period, and three buttons: Upload · Email in (copies the address) · Share list. Later sits in the card's corner. Phone: a card at the top of Needs receipt with Scan · Email in · Share list as three equal tiles (44 pt+).
- *Best at:* conversion. Every channel is one tap away, and it teaches the email-in address without a sentence.
- *Costs:* heavier. A card with a big number reads like a dashboard total and draws the eye more than the list does, and it repeats actions the rows already have. Simplicity: an extra surface. Risk: drifts toward the "total" feeling Basel dislikes.
- *Learns from:* Dext's Missing Paperwork report and Request paperwork (bulk ask).

**C. Folded into the period group header.** *Thesis: group by what the return counts.* Needs receipt groups by **VAT period** instead of statement month while VAT-registered. The current period's group header carries the figure: "Nov–Dec · 7 · ₪779 VAT you might miss". Rows keep their own Attach. Older periods' headers show their count only. Later collapses the group header's figure. Phone: a sticky section header with the same text, and rows with Scan per row.
- *Best at:* organisation (feedback-no-clutter): no new element, and the grouping does the work. The figure is plainly tied to the rows under it (grouping and mapping, §16).
- *Costs:* changes the list's grouping, which is shared with statements' Needs receipt (MUT-794), from statement month to VAT period. It's a bigger change and touches the waive-month action (MUT-1652 waives a *month*, so a bimonthly group needs two month waives or a period waive). The channels other than Attach are less visible.
- *Learns from:* QBO's grouped For review, the Israeli bookkeeper's period view.

**Recommendation: A.** It answers the ticket with the least new surface. The figure stays a status of the list, not a dashboard number, and the actions are the existing ones behind one button (one obvious next step, *Simplicity*). B's card is the closest to a "total" and the loudest. C is the most organised but reshapes a list other tickets own (MUT-794, MUT-1652). Take C only if Basel wants the list to group by VAT period anyway.

### Q2: suggestion on a To review item

**A. Inline line under the field it concerns.** *Thesis: put the suggestion where the mismatch is.* In the review drawer (portal) and the review sheet (phone), each suggestion is a butter line right under the field it's about (Method for R16, Amount/date for R15/R14, the cheque block for R13/R17), with the fix button at the end of the line and Ignore as a small text button. The gallery tile and the phone list row show a **small icon only** when the item has a suggestion (`needs suggestion icon`), with its tooltip or long-press label "1 to check".
- *Best at:* mapping. The line sits next to the control it changes (*grouping and mapping*, §16), and the fix is one tap. Nothing when fine.
- *Costs:* with three suggestions the drawer's field area gets busier. Lines spread across the form, so they don't read as one list.
- *Learns from:* Xero and QBO suggestions beside the line. Expensify's icon on the row with words on hover.

**B. A chip that expands.** *Thesis: one quiet marker, the detail on demand.* The tile/row and the drawer header carry a chip "2 to check". Tapping it expands a small list under the header (spring from the chip, back into it, §7), one line per suggestion with its fix.
- *Best at:* the quietest drawer when closed. One marker for any number of suggestions.
- *Costs:* one extra tap on every item that has one. It's a chip whose meaning the person must learn (Basel asked "what's مؤكد?" about a chip once; feedback-minimal-ui-copy). Hidden behind a disclosure, which is what research.md lists under Avoid (QBO's expand row).
- *Learns from:* QBO's expandable row.

**C. A grouped "Check" section at the bottom of the drawer.** *Thesis: one place, like Books check, in the item.* A section above the drawer's footer, headed "Check" with its count, lists the suggestions, one line each with fix and Ignore. Phone: the same section at the bottom of the sheet, above Save. The tile and row show the same small icon as in A.
- *Best at:* organisation (feedback-no-clutter). One grouped list that reads like a mini Books check. Easy to scan.
- *Costs:* far from the field it changes. On the phone it's below the fold, after the form, so the person may Save before seeing it. It adds a section header ("Check"), a new word on the item.
- *Learns from:* Expensify's detail block below the expense list. Dext's Paperwork column.

**Recommendation: A.** The suggestion is about one field. Putting it under that field makes the fix obvious without a heading (*Familiarity*, *Simplicity*), and it costs no tap. It's visible on the phone without scrolling past the form. Rows stay bare apart from one small icon (status-only-when-wrong). C is the fallback if Basel prefers one grouped block (feedback-no-clutter), but put it **above** the form on the phone, not under Save.

---

## 5. apple-design pass (all alternatives)

- **Response (§1):** fix buttons and Later act on press; the line leaves on the same frame, and Undo is in the toast (*Agency*: undo instead of "are you sure?").
- **Spatial consistency (§7):** Add receipts' menu (A) and the phone sheet come from the button and return to it. B's expanded list grows from the chip and folds back into it. A removed line collapses in place (height spring, damping 1.0) and doesn't fade elsewhere.
- **Feedback kinds (§16):** Q1 is a *warning* (butter tone, never rose); a dropping figure is *status*; the line leaving is *completion*. Q2 lines are *warnings*, one tone. No *error* styling for a SUGGESTED finding.
- **Haptics (§13):** phone, lightImpact on a fix applying, on the same frame as the line leaving; nothing on the figure changing (*Utility*).
- **Reduced motion (§14):** number roll → cross-fade; collapses → fade.
- **Accessibility:** the figure's accessible label reads the whole status ("You might miss 779 shekels VAT on 7 expenses, November to December"); targets are 44 pt on the phone; the icon on tiles has an accessible label; Dynamic Type wraps the line onto two lines (figure first) instead of truncating.
- **Arabic first (§7 of human-usable):** the figure is LTR-isolated inside RTL; period months are Levantine; the line reads right to left with the action at the inline end.

---

## 6. Copy deck (draft; ar for arabic-copy-pass, en for /slopmonster)

### Q1

| Key | en | ar | he |
|---|---|---|---|
| vatRisk.line | You might miss {amount} VAT | قد يفوتك {amount} من الضريبة | ייתכן שיתפספס לך מע״מ של {amount} |
| vatRisk.meta | {count, plural, one {1 expense} other {# expenses}} · {period} | {count, plural, one {مصروف واحد} two {مصروفان} few {# مصاريف} many {# مصروفًا} other {# مصروف}} · {period} | {count, plural, one {הוצאה אחת} other {# הוצאות}} · {period} |
| vatRisk.countOnly (RATE_MISSING) | {count, plural, one {1 expense needs a receipt} other {# expenses need a receipt}} · {period} | {count, plural, one {مصروف واحد ينقصه إيصال} other {# مصاريف ينقصها إيصال}} · {period} | {count, plural, one {להוצאה אחת חסרה קבלה} other {ל-# הוצאות חסרה קבלה}} · {period} |
| vatRisk.add | Add receipts | إضافة إيصالات | הוספת קבלות |
| vatRisk.later | Later | لاحقًا | אחר כך |
| vatRisk.upload | Upload | رفع | העלאה |
| vatRisk.scan | Scan | مسح | סריקה |
| vatRisk.email | Email in | إرسال بالبريد | שליחה במייל |
| vatRisk.emailCopied | Address copied | نُسخ العنوان | הכתובת הועתקה |
| vatRisk.share | Share list | مشاركة القائمة | שיתוף הרשימה |
| vatRisk.check.finding (Books check) | You might miss {amount} VAT · {count} · {period} | قد يفوتك {amount} من الضريبة · {count} · {period} | ייתכן שיתפספס לך מע״מ של {amount} · {count} · {period} |
| vatRisk.check.open | Open | فتح | פתיחה |
| period (bimonthly) | Nov–Dec | تشرين الثاني–كانون الأول | נובמבר–דצמבר |
| period (monthly) | Dec | كانون الأول | דצמבר |
| shareList.title (share sheet text) | Receipts needed · {period} | إيصالات مطلوبة · {period} | קבלות חסרות · {period} |
| shareList.row | {supplier} · {date} · {amount} | same order | same order |

The shared list carries supplier, date and amount per expense: no account numbers, no card tails, no VAT figure.

### Q2

| Key | en | ar | he |
|---|---|---|---|
| recon.r16 | The statement says {account} | في الكشف: {account} | בדף החשבון: {account} |
| recon.r16.fix | Set to {account} | تغيير إلى {account} | שינוי ל{account} |
| recon.r15 | Not on the {month} statement · {account} | غير موجود في كشف {month} · {account} | לא מופיע בדף החשבון של {month} · {account} |
| recon.r14 | On the {month} statement · no expense | في كشف {month} · بلا مصروف | בדף החשבון של {month} · אין הוצאה |
| recon.r14.fix | Link | ربط | קישור |
| recon.r17 | Cheque {no} · not on the bank statement | شيك {no} · غير موجود في كشف البنك | שיק {no} · לא מופיע בדף חשבון הבנק |
| recon.r13 | Cheque {no} · no photo | شيك {no} · بلا صورة | שיק {no} · אין צילום |
| recon.r13.fix | Add photo | إضافة صورة | הוספת צילום |
| recon.openStatement | Open statement | فتح الكشف | פתיחת דף החשבון |
| recon.ignore | Ignore | تجاهل | התעלמות |
| recon.updated (toast) | Updated | تم التحديث | עודכן |
| recon.undo | Undo | تراجع | ביטול |
| recon.count (B chip, icon label) | {count} to check | {count} للفحص | {count} לבדיקה |
| recon.section (C only) | Check | فحص | בדיקה |
| account.card | Card ··{last4} | بطاقة ··{last4} | כרטיס ··{last4} |

---

## 7. Open questions for Basel (product, through the planner)

1. **Pick Q1 A / B / C** (recommended A) and **Q2 A / B / C** (recommended A).
2. **Mark the estimate?** Part of the figure is estimated at the standard rate (expenses with no VAT recorded). Recommended: no mark, since "might" already hedges. The alternative is a "≈" before the figure when `estimatedMinor > 0`.
3. **After the period ends:** 1–15 January is when the Nov–Dec return is filed. Recommended: the server keeps the **just-ended** period until its filing day (15th), then moves on. That matches "to match the return". It's a server choice (MUT-1795) that changes what the person sees.
4. **"Share" on the phone** is read here as **Share list** (send the period's missing receipts through the system share sheet to whoever holds the paper, after Dext's Request paperwork). Sharing receipts *into* MTB3A from WhatsApp or Photos already works and needs no button. Confirm the reading.
5. **Later's duration:** recommended until the next VAT period starts. Books check keeps it meanwhile.

## 8. Technical defaults taken (no question needed)

- Later is stored per profile and period key on the server (profile preference), so it holds across devices. A local-only Later would reappear on the other device (*Survives interruptions*).
- Expenses marked No receipt (waived, MUT-1652) are **not** counted. They've left Needs receipt, so the figure matches the list.
- Q1 refetches with Needs receipt (same query invalidation as Attach and No receipt), so the figure drops in the same frame the row leaves.
- Q2 lines come from the same `GET /v1/books-check` findings, filtered to the item's record ids. There's no second engine (AC11).
- Analytics (feedback-never-skip-analytics-events): `vat_risk_shown {state, count_bucket, period_kind}`, `vat_risk_opened`, `vat_risk_later`, `vat_risk_add {channel}`, `recon_suggestion_shown {rule}`, `recon_suggestion_fixed {rule}`, `recon_suggestion_ignored {rule}`. No amounts, no tails.

## 9. Flows that would break a memory rule (checked)

- **Q1 B** comes closest to *no totals on Home* in spirit: a big ₪ card. It isn't on Home, so it doesn't break the rule, but it's the riskiest. Never port it to Home or to a widget.
- **Q2 B** adds a chip with a learned meaning ("2 to check"), which is the pattern Basel rejected in MUT-1400 (feedback-minimal-ui-copy, "No status states a person can't read at a glance"). It's flagged in the alternative's costs.
- **Q2 C** adds a section header word ("Check"). It's minor, but it's new copy on the item.
- No alternative shows the expense total, a Home figure, an explainer sentence, a full account number, or an "all clear" state.

## 10. QA scenarios (for release-QA, portal and phone)

1. `portal.expenses.vat-risk-shown`: a VAT-registered profile with 7 ILS expenses without a receipt in Nov–Dec → Needs receipt shows "You might miss ₪779 VAT · 7 expenses · Nov–Dec".
2. `portal.expenses.vat-risk-drops`: attach a receipt to the ₪2,360 expense → the figure reads ₪419 and the count 6.
3. `portal.expenses.vat-risk-cleared`: attach the last → the line and the chip are gone.
4. `portal.expenses.vat-risk-rate-missing`: no rate for the period → count only, no ₪.
5. `portal.expenses.vat-risk-exempt`: an exempt dealer → no line.
6. `portal.expenses.vat-risk-later`: Later → the line is gone and Books check lists the finding; it opens the filtered view.
7. `portal.expenses.vat-risk-never-home`: Home shows no VAT figure.
8. `portal.expenses.review-suggestion-shown`, `…-none` (no line, no panel), `…-fix-undo`, `…-ignore-shared` (dismissed in Books check too). These are the brief's scenarios 8–10, placed on the chosen layout.
9. Phone twins under the Flutter repo's QA kit (MUT-1797 and the MUT-1804 phone part).
