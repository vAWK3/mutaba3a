# Supplier credit notes UX: MUT-1799 (recognise) and MUT-1800 (apply)

epic-ops ux-architect, 2026-12-12. Epic MUT-1402 (Money out). Inputs: `research.md` (this folder), the epic's
`ux.md` / `plan.md` / `wireframes-a.html` (To review drawer, Bills view, BillDrawer and its panes), DESIGN.md, portal
code on `origin/mac-main` (`ReviewDrawer.tsx`, `ReviewRow.tsx`, `DocumentKindChip.tsx`, `data/reviewRows.ts`,
`components/bills/BillDrawer.tsx` + `BillAmounts` + `BillPayPane`, `pages/views/BillsList.tsx`), phone on
`origin/mac-main` (`review_item.dart`, `bills_screen.dart`, `bill_payment_sheet.dart`, `bill.dart`).
Wireframes: `wireframes.html` (A, B, C). **Recommended: A.** Nothing here is built before Basel picks.

## 0. What is decided (not re-asked)

- CREDIT_NOTE is one more value of `documentKind` (MUT-1421). Same chip, same one-tap menu; no new layout for MUT-1799.
- A credit note can't be confirmed as an expense (opens only, like BILL). It never adds to spend, never clears
  Needs receipt, never counts as a payment.
- MUT-1800 is portal first. The phone shows credits read-only through the bill's outstanding; phone apply is a follow-up.
- Suggest, never auto-apply. Match on the referenced document number first, else same supplier + amount ≤ the bill's
  outstanding + a date window. Applied credit lowers the bill's outstanding per currency; more than outstanding is refused.
  Undo unlinks and keeps the record. No match → the credit stays open on the supplier (D1) and can be applied to a
  later bill, also from the bill's side.
- VAT effect is out (D2, pending the accountant).

## 1. Information architecture

### Objects and names (Arabic is draft until `arabic-copy-pass` and Basel or a native reviewer)

| Object | ar (draft) | en | he | What it is |
|---|---|---|---|---|
| Credit note (document kind) | إشعار دائن | Credit note | חשבונית זיכוי | The scanned/emailed document. Amount stays positive; the kind carries the sign (research §6 steal 1) |
| Credit left on a supplier | رصيد لصالحك | Credit left | יתרת זיכוי | The unapplied part of a supplier's credit notes, per currency |
| Applied credit (line on a bill / expense) | إشعار دائن 1043 | Credit note 1043 | זיכוי 1043 | One application: credit → bill/expense, an amount, a date. Undo removes it |
| The action | خصم من الفاتورة | Apply to bill | קיזוז מהחשבון | Confirming a suggestion |
| Keep it on the supplier | يبقى رصيدًا لصالحك | Keep as credit | השארה כזיכוי | File the credit with no bill (D1) |
| Bill (existing) | فاتورة صفقة (kind chip) / فاتورة (Bills view) | Bill | חשבון (never חשבונית) | Unchanged from MUT-1420/1423 |

Kind chip menu order becomes: Receipt · Bill · Tax invoice · Tax invoice receipt · Card slip · **Credit note** · Other.
Credit note goes before Other so Other stays last (DESIGN.md: "none of these" last).

Words to avoid: «مرتجع» (a returned item, not the document); «فاتورة دائنة» (less common, Basel's common-words rule);
"refund" anywhere in the UI (a refund is money back, a credit note is not money).

### Where it lives

There is **no supplier/vendor detail page** in the portal today (router has none; suppliers are a filter on Bills,
Receipts and Needs receipt). So "credit left on a supplier" has no page of its own and none is added (research avoid 4:
credits are rare). It shows where the supplier already shows:

| Surface | MUT-1799 | MUT-1800 |
|---|---|---|
| Expenses › To review row (portal) | Credit note chip; row action "Open" (never Confirm); excluded from bulk Confirm | A row with a strong match carries a small "Matches bill 4471" note (C only) |
| To review drawer (portal, MUT-1630) | Chip + menu; footer: **Keep** (file it) · chip to change kind · Delete in the overflow | A: suggested bills list + Apply. B: File as credit only. C: one match card |
| Expenses › Receipts (portal) | A filed credit note lists with its chip, counts nothing, never in Needs receipt | Applied credit shows "Applied · bill 4471" in the row's sub-line |
| Bills view (portal) | — | Row's Left already net of credit. B adds a **Credits** filter beside Open · Overdue · Paid |
| Bill drawer (portal) | — | Amounts: Total · Credit · Paid · Left. A "Credit note 1043" line under Payments with Undo. When the supplier has credit left in the bill's currency: one quiet line "Credit left ₪ 300 · Apply" |
| Expense / receipt detail (portal) | — | Same credit line (paid-expense case, pending Basel Q1) |
| Phone To review | Row shows "Credit note" kind (new `ReviewKind.creditNote`); tapping opens its sheet with no Add button, only Delete (and the kind chip once the phone has it) | Same (apply is the follow-up ticket) |
| Phone Bills | — | Tile's Left already net (server `outstanding`); payment sheet header reads Total · Credit · Paid · Left. Read-only |
| Home | Nothing | Nothing (no totals on home; credits are not a to-do) |
| Books check | Credit notes never in "Needs receipt" | An unapplied credit older than 60 days could be a check rule later (not in scope; Q5) |

### Links

Credit note → its applied bill(s) (line links to `?bill=<id>`). Bill's credit line → the credit note's original
(`/expenses/receipts/<id>`). Credit left line on a bill → the apply pane listing that supplier's open credits.

## 2. Journey

- **Rana, designer (Business profile), first time.** Bezeq emails a «חשבונית מס זיכוי» for an overcharge on last
  month's bill 4471 (₪ 1,170 bill, ₪ 234 credit). It lands in To review with the **Credit note** chip. Today it would
  have confirmed as a ₪ 234 expense; now the row says Open, not Confirm. She opens it: the drawer shows the original on
  one side and, on the other, "Bill 4471 · Bezeq · ₪ 1,170 · Left ₪ 1,170" already selected (it printed "בגין חשבונית
  4471"). She taps **Apply ₪ 234**. Toast "Applied to bill 4471 · Undo". The row leaves To review; the bill now reads
  Left ₪ 936. Two taps from email to a corrected bill (A).
- **Rana, the hundredth time.** Office supplier credit with no number; three open bills from the same supplier fit.
  The drawer lists the three (newest due first), none pre-selected because the match isn't certain; she picks one.
  When nothing fits (bill already paid in full), the drawer offers only **Keep as credit**; next month the new bill
  from that supplier shows "Credit left ₪ 180 · Apply" in its drawer.
- **On the phone, at a café.** The credit arrives by email forward; To review on the phone shows it with its kind and
  no Add button. Bills on the phone already shows Left ₪ 936 after she applied it on the web. Nothing to learn.
- **The bookkeeper (firm role with bills write)** works the same drawer at month end; J/K walks the list. A read-only
  role sees chips, lines and Left, and no Apply or Undo.
- **The accountant** sees credit lines on the bill and the expense; the export nets them (MUT-1629 follow-up, not here).

## 3. Flows (A, recommended; B and C differences after each)

### F1 Read and show (MUT-1799, all alternatives)
1. A scan/email/upload is read. Title «חשבונית מס זיכוי», «חשבונית זיכוי», «إشعار دائن», "Credit note"/"Credit memo"
   → `documentKind` CREDIT_NOTE. An unsure read shows no chip (ADR-220 fill-absent).
2. To review row: the chip reads Credit note; the row's action is **Open** (never Confirm); bulk Confirm skips it, the
   same way it skips BILL (`actionOf` gains CREDIT_NOTE → `open`).
3. Wrong kind? One tap on the chip menu, pick another; the person's pick is never overwritten by a re-read.
   Credit note → Receipt makes the row confirmable again; Receipt → Credit note removes Confirm.

### F2 Drawer for a credit note before MUT-1800 ships
Footer: **Keep** (files it: leaves To review, appears in Receipts with its chip, attached to nothing, counts nothing).
The chip changes kind. Delete stays where delete is today (overflow). No Confirm.

### F3 Apply from To review (MUT-1800)
**A: inside the drawer.**
1. Drawer opens wide, original beside the read (MUT-1630 layout). Under the route strip: **"Apply to"** with up to 3
   suggested bills (then "Other bill…", a supplier-filtered picker of open bills in the credit's currency).
2. Order: referenced number match (tagged "Ref 4471") → same supplier, amount ≤ Left, issued within 120 days before
   the credit (newest first). Only a number match is pre-selected; otherwise nothing is chosen.
3. Amount field under the chosen bill, filled with min(credit left on this note, bill's Left). Editable down, never up
   (inline error "No more than ₪ 936").
4. Footer: primary **Apply ₪ 234** (enabled once a bill is chosen); secondary **Keep as credit**.
5. Apply → toast "Applied to bill 4471" with **Undo**; the walk moves to the next row (MUT-1630). If part of the note
   is left (note ₪ 500 > Left ₪ 300), the row stays in To review showing "Credit left ₪ 200" and the list refreshes its
   suggestions; Keep as credit files the rest to the supplier.
6. No suggestions → the "Apply to" block reads "No open bill from Bezeq" with "Other bill…"; footer shows **Keep as
   credit** as primary.

**B: file first, apply from the bill (Xero-like).** The drawer has one primary, **File as credit** (no list). Filed
credits sit on the supplier. The Bills view gains a **Credits** filter (per currency, a row per open credit note) and
each bill drawer whose supplier has credit left shows "Credit left ₪ 234 · Apply", which swaps the drawer to an
**Apply credit** pane (DESIGN.md panes inside a drawer, like Record payment). Matching only decides the order of the
credits listed in that pane and the "matches this bill" tag.

**C: one match card in both places.** The system computes the single best match. The To review row shows a slim card
"Matches bill 4471 · ₪ 234 · Apply" (Apply right on the row, no drawer needed) and the same card sits at the top of the
bill drawer. "Not this bill" opens a picker; no card when nothing matches (Keep as credit on the row instead).

### F4 Apply from the bill (A and C have it as the secondary path; B's main path)
1. Bill drawer, supplier has credit left in the bill's currency and the bill's Left > 0: a quiet line under Amounts,
   "Credit left ₪ 300 · Apply". No line when there's none (status only when it matters).
2. Apply → the drawer swaps to the **Apply credit** pane: the supplier's open credits in this currency (date, number,
   credit left), the referenced-number match first and pre-selected, amount = min(credit left, bill Left).
3. **Apply** → back to details: Left counts down to its new value (same motion as after Record payment), a credit line
   appears under Payments, toast with Undo.

### F5 Undo
- Toast Undo (8 s) reverses at once.
- Later: the credit line on the bill (and on the credit note's receipt detail) has **Undo** (portal wording "Remove",
  see copy deck). It unlinks; both records stay; the bill's Left goes back up; the credit goes back to credit left.
  No "are you sure" (principle 3, undo instead of confirm).

### F6 Paid expense (pending Basel, Q1)
On a credit note whose supplier has no open bill but a recent **paid expense** (direct expense or a bill's posted
expense) the "Apply to" list also shows expenses, tagged "Paid". Applying lowers that expense's spend, counted on the
credit note's date (planner's recommendation). The expense shows the credit line; its Needs receipt state is untouched.

## 4. Edges

| Edge | Behaviour |
|---|---|
| Credit bigger than the bill's Left | Amount defaults to Left; typing more shows inline "No more than ₪ 936"; Apply disabled. The rest stays as credit left (no extra step) |
| Bill in another currency | Never suggested; not in "Other bill…"; the bill drawer's "Credit left" line counts only credits in the bill's currency. No conversion (ADR-004). Seed: Figma USD credit vs. Figma USD bill only |
| Bill already settled (Left 0) | Not suggested. If its number matched, the block reads "Bill 4471 is paid" with Keep as credit primary (and, if Q1 = yes, its posted expense offered) |
| Bill deleted after a credit was applied | Delete is refused while a credit is applied, same rule as payments ("Remove the credit first"), keeping "no delete, corrections are recorded" (MUT-566) |
| Bill deleted before applying | Drops out of suggestions on the next read; a stale Apply gets a refusal toast "This bill is gone" and the list refreshes |
| Credit already applied (two tabs / two people) | Server refuses (version); toast "Already applied"; the drawer refreshes to show where |
| Two bills match equally (same supplier, both fit, no number) | Both listed, none pre-selected; the person picks. Never guess (principle 3) |
| Referenced number matches a bill of another supplier | Not pre-selected; listed with the supplier name so the mismatch is visible |
| No supplier read | The drawer's route strip asks Supplier first (existing missing-field pattern); Apply/Keep enabled once set |
| Credit note in a closed month | Kept/applied as usual for bills (no spend change). Applying to a paid expense whose month is closed → ClosedMonthNotice, refused (Q3) |
| Read-only firm role / lapsed profile | Chips, lines, Left and credit left visible; no Apply, Keep, Undo. Footer empty except Close |
| Firm submitter without bills write | Can Keep (file it); cannot apply. The owner/bookkeeper sees "Credit left" on the bill later |
| Personal profile | No Bills: the kind still shows and protects spend; footer only Keep |
| Signed-out local mode | Kind and Keep only (no bills or apply; server views) |
| Offline (portal) | Apply disabled with "Offline" on the button; Keep queues as today's file action does |
| Phone offline | Read-only anyway: last read list |
| A re-read after a correction | Never overwrites the person's kind (MUT-1421 rule) |
| Credit note confirmed as an expense before this ships | No backfill (AC). Changing its kind later from the receipt detail removes it from spend going forward (Q4) |

## 5. State inventory

**To review row (portal):** reading (no chip) · credit note read (chip, Open) · credit note + strong match (C: match
card) · partly applied (chip + "Credit left ₪ 200") · wrong kind corrected (chip shows the person's pick) · busy.

**To review drawer, credit note (portal):** loading · match by number (pre-selected) · several candidates (none chosen)
· none (No open bill + Keep as credit primary) · matched bill paid · amount over Left (inline error) · applying (button
busy) · applied (toast + walk on) · partly applied (stays, refreshed list) · refused (already applied / bill gone) ·
read-only · offline · no supplier.

**Bill drawer:** no credit (unchanged) · supplier has credit left (quiet line) · credit applied (Credit in Amounts + line
under Payments) · fully settled by credit (pill Paid, "bill-paid" spot plays only if the person's own action settled
it now) · apply pane: list / one match pre-selected / amount error / busy · read-only (lines only).

**Bills view:** Left net of credit · B only: Credits filter (rows, empty "No credit left") .

**Phone To review:** credit note row (kind label, no Add) · unknown kind fallback for old app versions (as today).
**Phone Bills:** tile Left net · payment sheet header with Credit row when credited · offline last read.

## 6. Copy deck (ar first, draft pending `arabic-copy-pass`; en; he)

| Key (proposed) | ar (draft) | en | he |
|---|---|---|---|
| receipts.kind.CREDIT_NOTE | إشعار دائن | Credit note | חשבונית זיכוי |
| review.creditNote.applyTo | خصم من | Apply to | קיזוז מ |
| review.creditNote.otherBill | فاتورة أخرى… | Other bill… | חשבון אחר… |
| review.creditNote.refTag | مرجع {n} | Ref {n} | אסמכתא {n} |
| review.creditNote.apply | خصم {amount} | Apply {amount} | קיזוז {amount} |
| review.creditNote.keep | يبقى رصيدًا لصالحك | Keep as credit | השארה כזיכוי |
| review.creditNote.keepPlain (pre-1800) | حفظ | Keep | שמירה |
| review.creditNote.fileAsCredit (B) | حفظ كرصيد | File as credit | תיוק כזיכוי |
| review.creditNote.noBill | لا فاتورة مفتوحة من {s} | No open bill from {s} | אין חשבון פתוח מ{s} |
| review.creditNote.billPaid | الفاتورة {n} مدفوعة | Bill {n} is paid | חשבון {n} שולם |
| review.creditNote.left | باقي الرصيد {amount} | Credit left {amount} | יתרת זיכוי {amount} |
| review.creditNote.max | لا أكثر من {amount} | No more than {amount} | לא יותר מ־{amount} |
| review.creditNote.paidTag | مدفوعة | Paid | שולם |
| review.creditNote.matches (C) | تطابق الفاتورة {n} | Matches bill {n} | תואם לחשבון {n} |
| review.creditNote.notThis (C) | ليست هذه | Not this bill | לא החשבון הזה |
| toast.applied | خُصم من الفاتورة {n} | Applied to bill {n} | קוזז מחשבון {n} |
| toast.kept | بقي رصيدًا لصالحك | Kept as credit | נשמר כזיכוי |
| toast.undo | تراجع | Undo | ביטול |
| toast.alreadyApplied | خُصم من قبل | Already applied | כבר קוזז |
| toast.billGone | الفاتورة لم تعد موجودة | This bill is gone | החשבון כבר לא קיים |
| bills.amounts.credit | إشعارات دائنة | Credit | זיכוי |
| bills.creditLine | إشعار دائن {n} | Credit note {n} | זיכוי {n} |
| bills.creditLine.remove | إزالة | Remove | הסרה |
| bills.creditLeftLine | رصيد لصالحك {amount} | Credit left {amount} | יתרת זיכוי {amount} |
| bills.creditLeftLine.apply | خصم | Apply | קיזוז |
| bills.applyPane.title | خصم إشعار دائن | Apply credit | קיזוז זיכוי |
| bills.deleteRefused.credit | أزل الإشعار الدائن أولًا | Remove the credit first | יש להסיר את הזיכוי קודם |
| bills.filter.credits (B) | أرصدة لصالحك | Credits | זיכויים |
| bills.credits.empty (B) | لا رصيد لصالحك | No credit left | אין יתרת זיכוי |
| receipts.appliedTo | خُصم من الفاتورة {n} | Applied · bill {n} | קוזז · חשבון {n} |
| common.offline | بلا اتصال | Offline | אין חיבור |

Hebrew: a bill is חשבון in every string (epic §0.4); the document kind is חשבונית זיכוי because that's what the paper says.

## 7. Analytics (names + props; amounts, names and file text never sent)

| Event | Emitters | Props | When |
|---|---|---|---|
| `receipt_kind_corrected` (existing) | portal (+ phone when its chip lands) | `from`, `to` gain `credit_note` | A person changes the chip |
| `review_item_opened` (existing) | portal, ios, android | `kind` gains `credit_note` | Opening a credit-note row |
| `credit_note_kept` | portal | `source`, `currency`, `had_suggestions` (bool), `partial` (bool) | Keep / File as credit |
| `supplier_credit_suggested` | portal | `match` (`reference` \| `supplier_amount` \| `none`), `candidates` (int, capped 5), `surface` (`review` \| `bill`) | Suggestions shown for a credit note (once per open) |
| `supplier_credit_applied` | portal | `match` (`reference` \| `supplier_amount` \| `picked`), `target` (`bill` \| `expense`), `surface` (`review` \| `bill` \| `review_row`), `currency`, `partial` (bool), `settled` (bool: bill Left reached 0) | Server confirms Apply |
| `supplier_credit_unapplied` | portal | `via` (`toast` \| `line`), `target`, `age_days` (int, bucketed 0/1/7/30+) | Undo / Remove confirmed |
| `supplier_credit_refused` | portal | `reason` (`over_outstanding` \| `currency` \| `already_applied` \| `bill_gone` \| `closed_month`) | Server refuses an apply |
| `credit_note_read` | server | `kind_source` (`title` \| `negative_total` \| `none`), `lang` (`he` \| `ar` \| `en`) | Reader classifies a document CREDIT_NOTE (bench + live precision) |

All go into `docs/analytics/events.json` with the contract bump in the build tickets; the phone's `ReviewKind`
`eventValue` gains `credit_note`.

## 8. Decisions and principles

| # | Choice | Principle | Research |
|---|---|---|---|
| U1 | Credit note is a kind, not a page or a negative expense | 2 Nothing to set up; Familiarity | Dext; avoid Wave's negative lines |
| U2 | Apply where the credit arrives (To review drawer) | 1 Starts where they already are | Avoid QBO's apply-only-at-payment |
| U3 | Also apply from the bill, shown only when the supplier has credit left | 5 Calm; status only when it matters | Xero's "from the bill" |
| U4 | Pre-select only on a referenced-number match | 3 Fewest decisions, but never a silent guess | Green Invoice prints the original number |
| U5 | Amount defaults to min(note left, bill Left); over is an inline error | Feedback inline, not on submit | Zoho cap; MUT-643 cap |
| U6 | Undo in the toast and on the line; no confirm dialog | Agency + forgiveness | MUT-1630 walk |
| U7 | No supplier page; credit left lives on bills | Purpose: credits are rare | Research avoid 4 |
| U8 | Phone read-only via `outstanding` | Flexibility; ship web first | bill.dart reads `outstanding` |

## 9. /apple-design pass (on A)

- **Purpose:** no new page, no new nav item; the only new UI is a list inside a drawer that already exists and one
  quiet line on the bill. Kept.
- **Agency:** Apply is never automatic; Undo on toast and line; the person can always Keep as credit instead.
- **Responsibility:** money changes only after a tap; the over-Left case is blocked before submit; another currency is
  never offered (no silent conversion).
- **Familiarity:** Apply credit is a pane in BillDrawer exactly like Record payment; the credit line sits with payments
  and has the same Remove placement as Reverse. Kind chip menu is the MUT-1421 menu.
- **Simplicity:** one primary per footer (Apply when a bill is chosen, else Keep as credit).
- **Craft / Response:** Left counts down to its new value after Apply (reuse the Record payment motion, critically
  damped, response ~0.35 s); press state on Apply on pointer-down; reduced motion = cross-fade the number.
- **Spatial consistency:** the Apply credit pane enters and leaves the same way Record payment does (pane swap inside
  the drawer, never a drawer on a drawer).
- **Feedback (completion / error):** quiet toast on success; inline error for the amount; refusals as toasts naming
  the reason; the walk moves on so the next row is already there.
- **Accessibility:** suggestions are a radio group (arrow keys, VoiceOver reads "Bill 4471, Bezeq, left 1,170 shekels,
  reference match"); 44 px targets; amounts in `<bdi>` so RTL keeps ₪ and digits together.

## 10. Open product questions (each with a recommendation)

1. **Credit on an already-paid expense lowers spend?** Recommend **yes, counted on the credit note's date** (planner's
   view): the purchase really cost less; dating it on the note keeps closed months closed.
2. **One credit note across several bills?** Recommend **yes, one bill at a time**: after a partial apply the rest
   stays as credit left and the drawer offers the next bill. No multi-bill allocate table in v1.
3. **Closed month and credits:** recommend applying to a **bill** is always allowed (no spend change); applying to a
   **paid expense** whose credit-note date is in a closed month is refused with the existing ClosedMonthNotice.
4. **Old credit notes already confirmed as expenses:** recommend no backfill (AC), but changing the kind from the
   receipt detail to Credit note takes it out of spend and offers Apply.
5. **Stale credit left:** recommend no reminder now (calm). Revisit as a Books check rule ("Credit left over 90 days")
   once there's PostHog data from `credit_note_kept`.
6. **Refund in cash for a credit** (supplier pays the money back): out of scope; recommend a later ticket matching a
   statement income row to the credit (Xero's "cash refund"). Until then it stays as credit left.
