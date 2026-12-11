# MUT-1417: the bookkeeping directives and what MTB3A does about them

epic-ops planner, 2026-12-08 (spike started by Basel the same day). Research and decisions only; no
app code. **Not legal advice:** every "must" below is our reading of the sources in §1, to be
confirmed by the pilot accountant (Narabnd's) and, where marked, the legal advisor.

Inputs read: nav-shell plan (`plan/nav-shell`, `.claude/designs/nav-shell/plan.md`, D1–D20 and
revisions 2–3), general-ledger intake drafts (G1–G5, P1–P8), ADR-260 (issuing core), ADR-261
(copies), ADR-272 / ADR-422 (uniform file, B100 on a cash basis), ADR-246 (allocation number on a
received invoice), ADR-360/361 (bills), MUT-644 / `server/src/issuing/retention.ts`, ADR-433 (books
in Israel), `server/src/issuing/payment-request.ts` (MUT-662), `documents-due.ts` (MUT-660), the
uniform-file exporter (`server/src/jurisdictions/il/uniform-file/export.ts`), MUT-566, MUT-1162,
MUT-1277/1279, MUT-1406/1409, MUT-1414/1415/1416, MUT-1420–1424, MUT-1443, MUT-1448.

---

## 1. Sources: what we read, and what we couldn't

| Source | Reached? | Used for |
|---|---|---|
| **Nevo, full text of הוראות מס הכנסה (ניהול פנקסי חשבונות), התשל"ג-1973** — https://www.nevo.co.il/law_html/law01/255_179.htm | **Yes** (primary text; main body, §1–§36, the computerised-systems appendix and part of Appendix א'). The service-provider and free-profession appendices were **not** in the part we could read. Latest amendment visible: 1.1.2015. | §5 receipts, §12 cash book, §18 numbering/copies, §19א cheques, §25 retention and backups, §2/§2א who keeps what, the "permanent file" definition |
| kolzchut, ניהול ספרי החשבונות של העסק — https://www.kolzchut.org.il/he/ניהול_ספרי_החשבונות_של_העסק (updated 1.1.2026) | Yes | exempt dealer's duty, cash book is the basis of taxable income, cheques recorded on receipt |
| kolzchut, הוצאת חשבונית מס, חשבונית עסקה וקבלה — https://www.kolzchut.org.il/he/הוצאת_חשבונית_מס,_חשבונית_עסקה_וקבלה | Yes | document types, who may issue which, מקור/העתק |
| oritax (tax adviser), ניהול ספרים נותני שירותים ואחרים — https://oritax.co.il/ניהול-ספרים-נותני-שירותים-ואחרים/ | Yes (secondary) | Appendix יא' tiers: 820,000 / 2,150,000 ₪ and 5 employees |
| BSH CPA — https://www.bshcpa.co.il/הוראות-ניהול-ספרים/ and /חשבונית-מס/ | Yes (secondary) | which appendix covers whom; §46 tax-invoice timing |
| Morning (Green Invoice), חשבוניות ישראל — https://www.greeninvoice.co.il/israel-invoice/ | Yes (secondary) | allocation-number threshold 5,000 ₪ before VAT from 1.6.2026 |
| protocol.co.il — https://protocol.co.il/account-bookkeeping-management/ | Yes (secondary) | withholding exemption, retention |
| zcpa.co.il (2026) — https://zcpa.co.il/Article/nihul-sfarim-esek-katan-2026 | Yes (secondary, thin) | exempt dealer is not bound to an appendix |
| Bizportal (2012) — https://www.bizportal.co.il/general/news/article/313453 | Yes (old) | §47 invoice-after-payment relief; **status today unverified** |
| gov.il (Tax Authority pages, software registry, uniform-format guide 2019 PDF) | **No**: fetches refused or returned compressed binaries | — |
| Wayback Machine | **No**: our fetcher can't reach web.archive.org | — |
| PwC "ניהול ספרים" guide (pwc.com/il/…/nihol_sfarim.pdf) | **No**: HTTP 403 | — |
| capitax.co.il/Attachments/494-87.pdf | **No**: scanned images, no text layer | — |
| Uniform-format spec 1.31 | Already in the repo's design notes (MUT-569, Basel's local PDF); not re-read | D120 field numbers |

**Not verified anywhere we could read (ask the accountant):** the exact current thresholds of the
free-profession appendix; whether the 2,150,000 / 820,000 ₪ service-provider tiers are this year's
figures; whether a cheque register beyond the cash book's cheque details is required; the current
status of §47 (tax invoice after payment) and the VAT liability date for services.

## 2. What the directives require (our reading)

### 2.1 Who keeps which books

- **Everyone with business income keeps books** per the appendix of their main activity (§2(א),
  §2(ב)). Exceptions: income withheld at 40%+ (30% with approval) where no expenses are claimed,
  and similar (§2(א)).
- **עוסק פטור is not exempt from income-tax books** unless the assessing officer exempts in writing
  (kolzchut). An **עוסק זעיר** keeps at least receipts *or* a daily cash book, plus an external
  documents file, תיק תיעוד חוץ (§2א).
- **Service providers (Appendix יא', the "basket" appendix)**, per oritax, unverified against the
  primary text:
  - turnover ≤ 820,000 ₪ and < 5 employees: single entry (ספר תקבולים ותשלומים), receipts,
    invoices, year-end lists of customer and supplier balances, תיק תיעוד חוץ;
  - 820,000–2,150,000 ₪, or ≥ 5 employees: the same plus a purchases book and an inventory list
    when material;
  - > 2,150,000 ₪: **double entry**.
  Turnover includes VAT (BSH CPA).
- **Free professions** (lawyers, accountants, engineers and so on) add a **customer ledger, ספר
  לקוחות** (BSH CPA). Their double-entry trigger was not found.
- **Companies keep double-entry books whatever their size** (secondary sources; consistent with the
  Companies Law's audited statements).

### 2.2 The records

- **Receipt (§5).** One receipt per payment, with a serial number, the issuer's name and number,
  the date, the payer's name and address (not needed for a retail cash sale), the amount, and what
  the payment is for. **For a cheque or note: its number, bank, branch and maturity date
  (§5(ב)).** An invoice stamped "נפרע", paid in full on delivery, may serve as the receipt when it
  carries the same cheque details, in its own number series (§5(ג)).
- **Cash book, ספר תקבולים ותשלומים (§12).** Every receipt and payment of the business, with the
  document's reference and date, and cheque identifiers (number, bank). A receipt with tax
  withheld at source is recorded gross. A double-entry business need not record cheques drawn on
  its own account. kolzchut: this book "is the basis for the taxable income".
- **Post-dated cheques (§19א).** Every amount received, post-dated cheques included, is recorded
  **when received**. A business whose books don't track post-dated cheques systematically records
  them as cash received and doesn't record them again when they clear (§19א(א)). There is **no
  separate statutory cheque register** in the text we read; the cheque details live on the receipt
  and in the cash book.
- **Credit note (§9(ה)).** Refers to the invoices it corrects, the reason, and the VAT.
- **Numbering and copies (§18).** Numbers run on without repeating within a tax year, with a
  separate series where the text says so (paid invoices, delivery notes). A computerised system
  prints an identical, legible copy marked "העתק"; the first print is "מקור"; a draft is "טיוטה"
  (computerised-systems appendix, §1). A cancelled document's copy is kept (§18(ג)).
- **Computerised system.** A "permanent file" (קובץ קבוע) can't have records deleted and numbers
  records automatically and continuously through the tax year (§1 definitions). Software sold or
  rented to others is registered with the Tax Authority, for three tax years at a time
  (computerised-systems appendix). Digital documents need prior notice to the assessing officer,
  the recipient's consent, and the words "מסמך ממוחשב" (§18ב).
- **Retention and place (§25).** **7 years from the end of the tax year, or 6 years from filing
  that year's report, whichever is later** (§25(ג)(1)), at the business address or another place
  notified in writing (§25(א)); a quarterly backup in the first week of each quarter at a separate
  notified place, in Israel or the Area (§25(ו)(2); ADR-433 already rests on this).

### 2.3 The documents (kolzchut, BSH CPA)

| Document | Code | Who | What it is |
|---|---|---|---|
| קבלה | 400 | everyone | proof of payment; issued when the payment arrives, one per payment |
| חשבונית מס | 305 | licensed dealers and companies | the VAT document; lets the buyer deduct input VAT (with an allocation number at or above 5,000 ₪ before VAT since 1.6.2026, Morning) |
| חשבונית מס קבלה | 320 | licensed dealers | both at once, when payment arrives with the transaction |
| חשבונית עסקה / חשבון עסקה | 300 | licensed dealers (optional) | **not a tax document**: no VAT liability, no input-VAT credit for the buyer; a demand for payment. A tax invoice follows the payment (14 days per kolzchut; §46/§47 wording differs between sources) |
| הודעת זיכוי | 330 | licensed dealers | corrects a 305/320 |

An עוסק פטור issues receipts only.

### 2.4 What the accountant expects from the export (MUT-1162)

Secondary sources and our own designs, not a primary text: the uniform-format files (INI.TXT,
BKMVDATA.TXT, spec 1.31; ADR-272/422 build them), the cash book for single-entry clients, the
income list (documents with receipts) and the expense list with each document attached, the
open customer and supplier balances at year end, and, for double-entry clients, a journal their
own software imports (חשבשבת `movein.dat`; MUT-1162). The PCN874 VAT file is the business's (or
the accountant's) VAT report and is out of scope here.

## 3. Against MTB3A as built: the gap list

| # | Requirement | MTB3A today | Gap → where it goes |
|---|---|---|---|
| G1 | Receipt and cash book carry cheque number, bank, branch, maturity date (§5(ב), §12) | `PaymentMethod` is CASH/BANK; the uniform file's D120 writes only 1306 (method) and 1311; fields 1307–1310 (bank, branch, account, cheque number) are empty | MUT-1448 adds CARD and CHEQUE; **the cheque model (MUT-1443) adds the fields to the income Payment and the BillPayment, the issue request's payment line and D120**. A receipt for a cheque payment can't be issued without them once CHEQUE exists |
| G2 | Post-dated cheque recorded when received (§19א) | no cheque concept | MUT-1443 / MUT-1415: a received cheque is a payment received on the day it is handed over (decision D3) |
| G3 | Cash book = every receipt and payment with document reference | Received + paid expenses exist; the period pack and B100 (cash basis) already list them with document references | none for income; for expenses, Needs receipt (MUT-1448) closes "paid without a document" |
| G4 | Receipt with tax withheld at source recorded gross | no withholding on a Received | **new tech-debt/feature ticket** (withholding certificate, ניכוי במקור): needs the accountant |
| G5 | Year-end customer and supplier balances | Owed per customer exists; supplier balances only for firms (bills firm-only) | MUT-1448 opens bills to every business profile → open bills per vendor = supplier balances |
| G6 | Customer ledger for free professions | customer statement (MUT-9, ADR-355) | none; activity type (MUT-1416) can surface it |
| G7 | Retention 7 years from end of tax year or 6 from filing, whichever later (§25(ג)(1)) | issued documents kept **7 years from each document's own date** (`retention.ts`, Basel's amendment 2026-11-25) — up to a year and a half short | **Basel's call** (D9), production data |
| G8 | Numbering continuous and never repeated (§18(א)); permanent file can't delete | ADR-260: gap-free per profile and type, never per year; INSERT-only tables | none |
| G9 | מקור / העתק / טיוטה | ADR-261 | none |
| G10 | Expense VAT needs a tax invoice with allocation number above 5,000 ₪ | ADR-246 reads and flags the allocation number | MUT-1421's classes must distinguish 305 (VAT document) from 400 (proof of payment); see D5 |
| G11 | Double-entry books for companies and large service providers | ADR-422 B100 is derived, cash basis; the ledger (MUT-1277) is accrual, later | D8: until the ledger, MTB3A is the documents and subsidiary records, the accountant's software keeps the double entry (MUT-1162) |

## 4. Decisions

Status: **decided** (technical or already settled by Basel; reason given), **Basel** (in the Epic
Inbox), **accountant** (asked through the pilot accountant; MTB3A builds the recommendation
meanwhile).

| # | Topic | Decision | Status |
|---|---|---|---|
| D1 | **Receivables (AR)** | An Owed is the receivable. It starts when income is billed: a 305 tax invoice or a 300 payment request issued (both post an Owed today, ADR-260 d4, MUT-662), or income recorded as owed. A 300 is a demand only: it posts nothing to the cash-basis journal (ADR-422) and creates no VAT; the 320/400 that pays it is the income. Same rule for the ledger later: a 300 is a memo receivable, a 305 is accrual AR. | decided (matches §2.3 and the code) |
| D2 | **Payables (AP)** | A Bill is the payable (Basel's pick 1). It starts when the supplier's demand is recorded: their חשבון עסקה, a tax invoice not yet paid, or "not paid yet / due in N days" (MUT-1420). A supplier's חשבון עסקה never proves payment or entitles input VAT. Paying posts the expense on the payment date (cash basis, ADR-360/422) and asks for the receipt. | decided |
| D3 | **Cheques, one model (MUT-1443)** | A cheque is a payment instrument with a direction, on the payment itself. **Received:** recorded when it is handed over, as money received with method CHEQUE (§19א), so its receipt is issued then and carries number, bank, branch, account and maturity date (§5(ב)); its state then runs received → deposited → cleared, or bounced. **Issued:** the bill is paid when the cheque is handed to the supplier (that is when the supplier's receipt comes); state issued → cleared, or returned. A "Cheques to clear" filter (both directions, by maturity date) shows money not yet in the bank. A bounced or returned cheque reverses its payment and reopens the Owed or the bill. This **differs from the nav-shell map D13 / MUT-1415** (a post-dated cheque sitting in Owed until it clears), because the directives record the cheque, and issue the receipt, on receipt. | **Basel** (where a person sees a post-dated cheque: Received with a "to clear" mark, recommended; or Owed until it clears) |
| D4 | Bounced cheque after its receipt was issued | A receipt is never credited (issuing core). Recommended: the payment is reversed in MTB3A and the Owed reopens; the issued receipt stays as issued and the reversal is a journal fact; ask whether the accountant expects a cancelling document. | accountant |
| D5 | **Receipt vs tax invoice vs חשבונית עסקה on the expense side** | Three classes on an expense document (MUT-1421): *demand* (חשבון עסקה, quote, payment request) → Bill; *VAT document* (חשבונית מס 305) → entitles input VAT, not proof of payment; *proof of payment* (קבלה 400, חשבונית מס קבלה 320, card slip). **Needs receipt** = a paid expense with no proof-of-payment document, not waived (unchanged from MUT-1448). For a licensed dealer, an expense with VAT claimed and no VAT document (or no allocation number above the threshold, ADR-246) is a **separate Books check finding** (MUT-1422), not part of Needs receipt. | decided (keeps one meaning per list) |
| D6 | **Document before or after income (MUT-1414)** | Both orders already exist in the server: document first (305 → Owed; 320 → Owed + Received; 400 → Received; 300 → Owed), income first (`fromEntry`, ADR-260 d9; To issue, MUT-660). The directives want the receipt when the money arrives, so income first leaves a gap that To issue already lists; no change to the rule. A document never creates income twice: linking goes through `fromEntry` only. Documents with no money (quote, delivery note) are not in the issuing set and stay out. MUT-1414 shrinks to the Income section's two entry points and the prompt. | decided |
| D7 | **Business type per profile (MUT-1416)** | Two separate answers. (a) **Legal and VAT form** (licensed, exempt, company, partnership, nonprofit): MUT-1406 built it; it sets the document set (exempt → 400 only) and VAT. (b) **Activity** (services, free profession, retail, wholesale or goods, other): decides the appendix (§2(ב)), so the accountant and the ledger's chart template (MUT-1279 Q1) need it. v1: activity is a Business details field (default services), no setup question, no change to the document set. Retail allows nameless receipts (§5 retail cash sale); free profession shows the customer ledger. Goods businesses (delivery notes, inventory, order book) are out. | **Basel** (whether MTB3A serves goods businesses now; recommended: no, services first) |
| D8 | **VAT and income-tax status (MUT-1409)** | Built as planned on MUT-1406: the form drives documents and VAT periods. No new status field from this spike. "Double entry required" is derived, never asked: company, or turnover above the service-provider ceiling (2,150,000 ₪, to confirm). When it holds, the accountant export (MUT-1162) is where the books live until the ledger. | decided; ceiling = accountant |
| D9 | **Retention of issued documents (G7)** | Recommended: keep each document **through 31 December of the 8th tax year after its year** (covers 7 years from the end of the tax year, and 6 years from a report filed in the following year), replacing "7 years from the document's own date". Archive + notice rule stays. | **Basel** (production data; legal advisor confirms) |
| D10 | Withholding at source (G4) | A Received may carry tax withheld (amount, certificate); the cash book records gross. New ticket in Money in, after the accountant confirms the fields. | accountant |
| D11 | Numbering, copies, permanent file | Already compliant (ADR-260, ADR-261). The ledger keeps entry numbers gap-free per profile per year (P5), consistent with the permanent-file rule. | decided |
| D12 | Expense documents' retention | An expense document is part of the business's תיק תיעוד חוץ. Today it goes with the account purge. Recommended: same keep rule as issued documents once the ledger is the books of record (MUT-1277); until then, close-account offers the archive. | decided now (no change), revisit in MUT-1279 |

### 4.1 Now vs. the ledger

**MTB3A does now (before MUT-1277):**
1. Bills on every business profile; CARD and CHEQUE methods; the receipt ask on payment; Needs
   receipt widened (MUT-1448).
2. The cheque model with §5(ב) fields on both payment kinds, on the issue request's payment line
   and in D120 (MUT-1443 → MUT-1415, MUT-1424).
3. The expense document classes (MUT-1421) and the VAT-document finding (MUT-1422).
4. Income entry points both ways (MUT-1414), activity field (MUT-1416), tax identity (MUT-1406/1409).
5. Retention fix (D9) if Basel agrees.

**The ledger does later (MUT-1277):** accrual AR/AP accounts, the cheques-in-hand and
cheques-payable accounts, the chart per activity and form, closing balances per customer and
supplier as ledger accounts, the double-entry books for companies and large service providers,
withholding as its own account. The views built now (Owed, To pay, Cheques to clear, Needs
receipt) become read models over the ledger without a UI change (nav-shell D20).

**Can MUT-1448 start before the ledger? Yes.** It changes who may hold bills, the payment methods
and the Needs receipt rule; each is a business event the ledger will post from later (P7). The
spike adds one thing to it: the CHEQUE method arrives without cheque fields until MUT-1443's model
lands, so MUT-1448 must not let a receipt (400/320) be issued for a CHEQUE payment until then
(the issue request refuses CHEQUE on its payment line, 422), and its OpenAPI keeps the cheque
fields for MUT-1443.

## 5. Questions for the pilot accountant

1. Service-provider tiers this year (820,000 / 2,150,000 ₪, 5 employees) and the free-profession trigger for double entry.
2. Bounced cheque after a receipt was issued: what document or entry do you expect? (D4)
3. Do you keep a cheque register beyond the cash book's cheque details? Which fields? (Bring the real cheque samples promised on 2026-12-07.)
4. Withholding at source on receipts: which fields and certificate do you need? (D10)
5. Is a supplier's חשבון עסקה with no later receipt or tax invoice ever acceptable as the expense's document for income tax?
6. §47: may your service-provider clients issue the tax invoice only after payment, and from which date does VAT fall due for services?
7. Default "due in N days" for bills: 45? (MUT-1420)

## 6. For the legal advisor

- D9 retention start and length; whether MTB3A, as registered software, must keep expense documents too.
- §18ב digital documents: who gives the assessing officer the prior notice when MTB3A emails a document, the business or us.
