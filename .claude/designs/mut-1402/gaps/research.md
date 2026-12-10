# MUT-1424 research: cheques I pay with (issued cheques)

epic-ops ux-architect, 2026-12-09. Short note on top of `plan/mut-1401` `.claude/designs/mut-1401/research.md`
(cheques received: morning, Daftra, Qoyod, Zoho, QuickBooks, bank deposit-by-photo). That file is not repeated here.
Legend: **[V]** read on a live page or a help article this session or in the MUT-1401 run; **[S]** search snippet or
secondary; **[K]** my own knowledge, unverified. Gaps are stated, not filled.

## 1. The person's life (issued side)

- Paying suppliers with post-dated cheques at 30/60/90 days ("שוטף + 60") is ordinary practice for Israeli small
  businesses. A supplier often gets a series of monthly cheques for one bill [S, kipa.co.il commercial-cheques article].
- The money stays in the business's account until the maturity date, so the owner has to keep enough there on each
  maturity date. Qoyod's template says "for outgoing, check the balance 7 days ahead" [V, MUT-1401 research §2].
- A cheque the bank refuses (no cover, or a stop) comes back to the supplier, who then asks for cash. Ten refused
  cheques in 12 months restricts the account for a year [S, Bank of Israel, MUT-1401 research §1]. For our owner, a
  returned cheque they wrote means the bill is unpaid again, and it is urgent.
- Since 2026-09 suppliers can deposit a post-dated cheque by photo early, and the bank presents it on the maturity date
  [V, MUT-1401 research §1]. So "cleared" happens on or after the date on the cheque, never before. Nothing for the
  owner to do until then.
- The owner's own bank statement shows a cleared cheque as a line with the cheque number (e.g. "שיק 004812") [K].
  MTB3A already reads statements (MUT-791) and links them to the account (ADR-482, D16). That is the cheapest
  "cleared" signal we have.
- **GAP:** no source on how many cheques a small business writes per month, or whether owners photograph a cheque
  before handing it over. The ticket's AC needs the accountant's real samples (MUT-1478 AC5). Ask in the same request:
  do people photograph the cheque, the stub (ספח), or nothing?

## 2. Apps

| App | What it does for issued cheques | Source |
|---|---|---|
| **Rivhit (רווחית)** | Supplier payment ("תשלום לספק") takes payment lines; a cheque line has number, bank, maturity date. Reports list future-dated cheques to suppliers by date. Accountant-grade forms, typed only. | [K] (no help page reached this session; MUT-1401 also found none) |
| **iCount** | Expenses record a payment method; supplier payments with cheques are typed lines. No reading, no clearing step I could confirm. | [K], gap |
| **Hashavshevet (חשבשבת)** | Supplier payment vouchers with cheque lines; cheque printing; clearing happens through bank reconciliation (התאמת בנקים), where the statement line closes the open cheque. Register of post-dated cheques payable. | [K] (not reached) |
| **morning / Green Invoice** | Cheques documented on the income side only (one line per cheque, own maturity date). Expenses: photo upload, method; nothing found on issued cheques or their clearing. | [V] income help pages; [S] expenses (search found no issued-cheque flow) |
| **Daftra** | Payable cheques: a chequebook linked to a bank account, cheque number per book; states Issued → Delivered → Collected / Rejected / Cancelled; editable until delivered. | [V] (MUT-1401 research §2) |
| **BILL (Bill.com), best-in-class bill pay** | A paid-by-check payment shows status Sent → Cleared (also Uncashed after 20 days, Expired after 90). Once cashed, the payment record shows the **cleared date and the check image** (front and back) next to the check number. A Bill Payments report lists check numbers. | [V] support.bill.com "Understand bill and payment statuses", "Status of a payment that has already cleared", vendorpayhelp "Paper check payments" |
| **QuickBooks Online** | "Write check"; the bank feed matches the cleared check by number and amount; uncleared checks wait in reconciliation. Users ask in the community how to know whether a vendor cashed a check, which shows the state is hard to find. | [S] QuickBooks community threads |

## 3. Steal / avoid

**Steal**
1. **The cheque sits on the payment, with its image and state, in one place** (BILL's payment record: number, cleared
   date, image). Our bill's payment row shows "Cheque 004812 · Due 15 Jan · To clear" and opens the photo.
2. **One line per cheque, its own maturity date** (morning income, Rivhit supplier payment). A bill paid with 3
   monthly cheques is 3 lines.
3. **The statement clears the cheque** (Hashavshevet reconciliation, QuickBooks bank feed): a confirmed statement row
   whose cheque number and amount match an issued cheque suggests Cleared in one tap. It needs no new upload.
4. **The next number comes from the last cheque on the same account** (Daftra's chequebook, without asking anyone to
   register a book): number + 1, same bank, branch and account.
5. **Sort by maturity, today first** (Qoyod), so the owner sees what will leave the account this week.
6. **Uncashed after N days** (BILL): a cheque still To clear long after its date is worth a quiet "Cleared?" ask.

**Avoid**
1. **Typing every field** (Rivhit, iCount, Hashavshevet). Basel: camera first, automatic as much as possible, typing last.
2. **A chequebook to register before the first cheque** (Daftra). That is set-up. We infer it from the first cheque instead.
3. **Accounting words on screen**: "cheques payable", "uncleared", "reconcile". People see To clear, Cleared and Returned.
4. **The cheque image counted as the supplier's receipt.** The decision says it is the payment's proof. The receipt
   (קבלה) slot stays separate, and the reader must never file a cheque photo as the receipt.
5. **Status hidden in a report** (QuickBooks community: "how do I know if the vendor cashed it?"). The state belongs
   on the bill's payment row and in the To clear filter.

Sources: [BILL statuses](https://vendorpayhelp.bill.com/hc/en-us/articles/360007135852),
[BILL cleared payment](https://support.bill.com/hc/en-us/articles/204377515-Status-of-a-payment-that-has-already-cleared),
[BILL paper checks](https://vendorpayhelp.bill.com/hc/en-us/articles/360007136472),
[QuickBooks community: vendor cashed check](https://quickbooks.intuit.com/community/payments-3/how-do-i-know-if-a-vendor-cashed-a-quickbooks-generated-bill-pay-check-19737),
[morning cheques receipt](https://www.greeninvoice.co.il/help-center/receipt-checks/),
[kipa: commercial cheques](https://www.kipa.co.il/כדאי-לדעת/1115890-עובדים-עם-צקים-מסחריים-אתם-חייבים-לשים-לב-לדברים-הבאים/),
[Daftra cheque cycle](https://www.daftra.com/en/cheque-cycle).
