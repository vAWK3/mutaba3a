# MUT-1853 · Research

2026-12-12, epic-ops planner. About 14 web searches and fetches. Gov.il and EZcount help pages refused automated
fetches, so only their search snippets were read. Flows come from help text; no live app was tried.

## The person's life

An owner of a small Israeli business (a design studio, a contractor, a printer) issues most invoices from the
phone, right after the job or a WhatsApp from the customer asking for a חשבונית. A business buyer needs the
seller's invoice to carry its number, and above the threshold also an allocation number, or it can't deduct input
VAT. Today such buyers send the invoice back, the owner calls them for the ח.פ., cancels with a credit note and
issues again. Bookkeepers issue on the owner's behalf but can't change the business's registration. An accountant
office may add or fix a client's customers.

Usage: the pilot has two real users (memory `project-no-payers-yet`, `release-flags-decisions-2026-12-12`), so
PostHog has no meaningful counts. Before the flag goes on, the operator runs the read-only count query
(plan D5), which gives the real numbers. None are invented here.

## The Israeli rule (Israel Invoices, מספר הקצאה)

- Applies to tax invoices whose amount before VAT is above the threshold: 10,000 ₪ from 1 Jan 2026, 5,000 ₪ from
  1 Jun 2026. Sources: gov.il service page (snippet), iCount and Morning articles.
- The request carries the buyer's authorised-dealer number. Without the allocation number the buyer can't deduct
  input VAT.
- Dealer to dealer only. Exempt dealers' documents and credit notes get no allocation number. Rivhit keeps the field
  optional because the buyer may be a private person.
- EZcount accepts a ת.ז. as the buyer's number (snippet).
- MTB3A today skips the request when `customer.taxId` is null (`routes/issuing.ts` ~857), so the document goes out
  without a number and nobody is told. MUT-1853 closes that gap for business customers.

## Similar apps

| App | Customer: business vs person | Customer's number required? | Issuer's registration | When it's missing | Verified |
|---|---|---|---|---|---|
| Morning (Green Invoice) | per document | "mandatory" to get an allocation number | Tax Authority connection (3 months) | the invoice issues without the allocation number; request it again from the document's actions | fetched help pages |
| iCount | not addressed | no: the invoice "won't receive an allocation number" | Settings › Accounting › Israel Invoices | nothing blocks | fetched |
| EZcount | not addressed | above 5k ₪, ת.ז./ח.פ. needed | connection | retry the request; numbering can be affected if the PDF isn't saved | snippet |
| Rivhit | not addressed | optional (private buyers) | 4-step registration guide | bulk fix: filter documents missing an allocation, send them again | fetched |
| Wafeq (KSA, ZATCA) | VAT-registered buyer vs consumer decides the invoice kind | yes for B2B: 15 digits, plus legal name and address | org setup | the invoice fails clearance; advice: validate on the customer record before issuing | fetched article |
| Zoho Invoice/Books | tax treatment dropdown (business / consumer / overseas) | the ID field sits beside the treatment, shown for business | org tax settings | not verified | snippets |
| Xero, QuickBooks, Stripe | none | optional "tax number" printed if present | own number in settings | nothing | search only |

Reviewer complaints about these flows: none found in the time spent.

## Content

The Israeli apps use the buyer's "מספר עוסק / ח.פ." as one label, which MTB3A already uses
(«رقم المشتغل أو رقم الشركة» / «מספר עוסק או ח.פ.»). Zoho and Wafeq name the classification (business /
consumer) once on the customer and derive everything else from it. MTB3A's Person | Business switch is that
classification already (MUT-1621, ADR-492).

## Steal

1. **Classify once, derive the rest** (Wafeq, Zoho): the Business kind is what makes the number required. Never ask
   per document.
2. **Number beside the kind** (Zoho): the field shows and is required only for Business.
3. **Require it only where the document needs it** (Morning, iCount): tax invoice, invoice-receipt, credit note.
   Receipts to a business stay free (plan Q2).
4. **Validate before issue, on the customer record** (Wafeq): check digit on save, never at the Tax Authority.
5. **Bulk fix for old records** (Rivhit): a filtered list of what's missing (alternative C draws one for customers).

## Avoid

1. **Silent downstream failure** (Morning, iCount): the invoice goes out and only the allocation number is missing,
   so the buyer finds out. Stop at the issue moment instead.
2. **A refusal that costs a number** (EZcount): a refused issue must never take the next document number (plan
   review: the refusal comes before numbering).
3. **Optional tax fields** (Xero, QuickBooks, Stripe): fine abroad, wrong for Israeli B2B.
4. **Two sources that can disagree** (Wafeq): the customer's kind decides; documents never ask again.
