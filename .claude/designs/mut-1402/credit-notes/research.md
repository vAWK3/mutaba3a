# Supplier credit notes (MUT-1799, MUT-1800), research

epic-ops planner, 2026-12-12. Epic MUT-1402 (Money out). Scope: supplier credit notes only;
client credit notes are MUT-1798 (income side). Basel's decisions so far (2026-12-12): D1 an
unmatched supplier credit stays open on the supplier; D2 a credit reduces input VAT in the period
it is applied, approved as the default but **pending the pilot accountant** (not built until
confirmed); D3 client credit notes fold into MUT-1798.

Marking: **[code]** read on `origin/mac-main` today; **[known]** from product knowledge of the
named app, not re-verified on a live page in this run; no item here is marked verified-live.

## 1. Usage today

- No PostHog event can tell a credit note apart today: `receipt_kind_corrected` (MUT-1421) only
  knows RECEIPT, BILL, TAX_INVOICE, TAX_INVOICE_RECEIPT, CARD_SLIP, OTHER. There is no data on
  how many uploaded documents are credit notes. We don't invent a number; MUT-1799's bench over
  the prod sample set (`server/scripts/bench-document-kind.ts`) is the first measurement.
- Pilot: Basel is the only real user (memory, 2026-11-29); the pilot accountant's samples
  (MUT-1628) are the source of labelled Hebrew credit notes.

## 2. What the code does with a credit note today [code]

| Place | Today | Effect on a credit note |
|---|---|---|
| `receipts/extract/document-kind.ts` | Titles for RECEIPT, BILL, TAX_INVOICE, TAX_INVOICE_RECEIPT; masked card + approval = CARD_SLIP | «חשבונית מס זיכוי» matches TAX_INVOICE (title is in the first rows) → chip says Tax invoice. «חשבונית זיכוי» matches nothing → no chip. «إشعار دائن», "credit note" → no chip |
| `receipts/extract/keywords.ts` | `זיכוי` in REFUND, `credit` in OTHER_TENDER | Only the total's sign/split rules; they can drop or mis-pick the total on a credit note whose total row says «סה"כ זיכוי» |
| `review-actions.ts` confirm | Refuses only BILL (`REVIEW_ITEM_OPENS_ONLY`) | A credit note confirms as a new **expense**: spend goes **up** by the credit |
| `receipts/approve-core.ts` | No kind check | Same: approving files it as an expense |
| `prisma.ts NO_PROOF_RECEIPT` / `memory.ts` | Proof = any READY receipt that is not BILL | A credit note attached to an expense **clears Needs receipt** |
| `books-check/subjects.ts KIND_OF` | Stored kind first, else filename words | An unknown stored kind falls back to filename words: «חשבונית זיכוי.pdf» reads as an invoice |
| `ports.ts receiptShownRank` | proof 0, other 1, bill 2 | A credit note would rank as "other" (fine) |
| Bills (`Bill.paidMinor`, `bills/state.ts`) | Outstanding = gross − paid | No way to lower what is owed except paying |
| Receivables (income) | `ReceivableCredit`, `creditedMinor`, outstanding = gross − paid − credited | The pattern to copy for bills |
| Issuing (MUT-643) | Client credit notes, `credit-split.ts` cap and split | Income side; not reused, but the cap rule (never more than what is left) is the same idea |
| Phone `review_item.dart` | `ReviewKind.parse` knows RECEIPT, BILL, TAX_INVOICE…; anything else → `unknown` | A new CREDIT_NOTE kind shows as unknown until the phone learns it |
| Phone `bill.dart` | Reads `outstanding` from the wire | Picks up credited bills without a phone change |

So today a supplier's credit note **inflates spend and can clear the receipt check**. That is
the bug side of MUT-1799.

## 3. The person's life

- **Who:** a freelancer or small firm owner (Business profile), and their bookkeeper or
  accountant (firm roles, MUT-1428). In Israel a supplier who issued a חשבונית מס and later
  cuts the price, takes goods back or fixes a mistake issues a **חשבונית מס זיכוי** (credit
  tax invoice). Utility companies, telecoms, software subscriptions, wholesalers send them most.
- **When:** it arrives the way bills arrive: an email attachment from the supplier's invoicing
  system (Green Invoice/Morning, iCount, Rivhit, EZcount, Priority), sometimes a paper note in a
  delivery. It often arrives days after the bill, sometimes after the bill is paid.
- **What they do today:** forward it to the accountant, or put it in the same folder as the
  invoices. The accountant nets it against the supplier's card in the books (כרטסת ספק). The
  owner mostly forgets it exists until a supplier statement shows a balance in their favour.
- **What it costs them:** a bill shown as owed in full when part of it is cancelled; paying
  too much; spend reports that count the credit as another purchase; the accountant re-doing it.
- **What it reads like:** title «חשבונית מס זיכוי» / «חשבונית זיכוי» (he), «إشعار دائن» /
  «فاتورة دائنة» (ar, also «إشعار خصم» in some Gulf templates, which is ambiguous), "Credit
  note" / "Credit memo" / "Tax credit note" (en). It usually names the original: «בגין חשבונית
  מס' 12345», «زيادة/تخفيض على الفاتورة رقم», "Ref. invoice INV-1043". Totals print as a positive
  number under a credit title, or as a negative number (−1,170.00) under an invoice-like layout.

## 4. Similar apps [known]

| App | Flow | Notes |
|---|---|---|
| **QuickBooks Online** (vendor credit) | New → Vendor credit: vendor, date, ref no., lines. Then in Pay bills, the credit shows as "Credits available" against that vendor's bills; applied when paying | Unapplied credits sit on the vendor. Complaint in reviews: credits only apply at payment time; people can't see which bill a credit "belongs to" |
| **Xero** (bill credit note) | Purchases → New credit note, or "Add credit note" from the bill itself. Allocate to one or more outstanding bills, or record a cash refund | Allocate screen lists the supplier's outstanding bills with an amount field each; remaining credit stays on the supplier. Strong: "from the bill" entry point |
| **Zoho Books** (vendor credits) | Vendor credit with "Apply to bills" list; Hubdoc/Autoscan reads the document | Also a refund option. Apply amounts per bill, capped at balance due |
| **Green Invoice / Morning (חשבונית ירוקה)** | Issues חשבונית זיכוי from an existing invoice ("הפק זיכוי") | Issuer side, but the doc always references the original's number; that's the match key we can read |
| **iCount / Rivhit** | Expenses module: incoming documents typed by kind including זיכוי; accountant export nets them | Kind is chosen from a list, defaulted from the scan |
| **Dext (Receipt Bank)** | Extraction marks "Credit note" type; publishes to Xero/QBO as a bill credit | Type is a field the person can flip; the amount stays positive and the type carries the sign. Reviewers praise it, complain when it misses the type |
| **Expensify / Ramp** | Negative-amount receipt = refund/credit; matched to the card refund line | Card-centric; matching by merchant and amount |
| **Wave** | No vendor credits; people enter a negative bill line | Reviewers complain: no proper way |

## 5. Content and words

- Kind label: ar «إشعار دائن» (common, understood across Levant; «فاتورة دائنة» less common),
  he «חשבונית זיכוי», en "Credit note". Avoid «مرتجع» (that's a returned item, not the document).
- Action: ar «خصم من فاتورة» / he «קיזוז מחשבונית» / en "Apply to bill"; the line on a bill:
  en "Credit note 1043", ar «إشعار دائن 1043», he «זיכוי 1043». Open balance on a supplier:
  en "Credit left", ar «رصيد لصالحك», he «יתרת זיכוי». (Draft; Arabic goes through
  `arabic-copy-pass` before build, Basel or a native reviewer approves.)

## 6. Steal / avoid

Steal:
1. **Type is a field, amount stays positive** (Dext): the kind says it's a credit; never a
   negative expense. Keeps ADR-004 money simple.
2. **Apply from the bill too** (Xero): a bill with credits available for its supplier shows it.
3. **Match on the referenced number first** (Green Invoice docs always print it); then supplier
   + amount ≤ open + date window.
4. **Credits stay on the supplier** when nothing matches (QBO, Xero; Basel's D1).
5. **Cap at what's left** (Zoho, our own MUT-643 cap): never more than the bill's outstanding.

Avoid:
1. Applying only at payment time (QBO's complaint): apply when the credit arrives.
2. Negative bill lines as the workaround (Wave): breaks per-currency totals and VAT.
3. Auto-applying on a match: never (ticket rule); suggest, the person confirms.
4. A separate "credit notes" page as the main entry: credits are rare; they live on To review,
   the bill and the supplier.
5. Changing VAT silently: VAT effect waits for the accountant (D2) behind one seam.
