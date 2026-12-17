# MUT-2132 "Issue first" research

Legend: **[V]** read on a live help page in this session. **[S]** seen only in a search snippet. **[I]** inferred or general knowledge, not checked. Patterns only, no copied text. Hebrew labels are the labels as they appear on the cited pages.

Coverage limit: Morning (Green Invoice), iCount (English help page), Zoho, QuickBooks were readable. Rivhit, Invoice4u, EZcount (now Hyp Invoice) and Sumit returned no help-centre pages from search, so they are marked unverified. Xero's help page returned empty. FreshBooks only partially. No app was opened live (no accounts), so UI start-of-flow for most is from help text, not screens. Reviews are thin; the sources found had few ratings.

## The person's life

[I] for the whole section: no source found on sheep-farmer invoicing. Treat as hypotheses to confirm with the pilot.

A sheep farm owner sells live animals to butchers. Sales happen at the pen or yard, on the phone, or in a short rush before a feast or holiday, when many butchers buy in a few days. The owner is standing, hands dirty, often outdoors, with a phone in one hand; the laptop or desktop sits in the house or office and is used in the evening or when the accountant asks. Documents are issued at two moments: at the sale (a butcher takes animals, pays part now or later) and at the end of the day or week (catching up). What interrupts: animals, deliveries, a butcher on the phone, bad signal, a buyer who wants to leave now. Today the likely routine is a paper delivery or receipt book at the pen, a WhatsApp message with a number ("he owes 4,000"), a notebook of who owes what, and the accountant or an invoicing app doing the legal tax invoice later, often from a photo or a list. Money arrives as cash, bank transfer or cheques, often partly and later, so one sale becomes several payments. Regular butchers repeat: the same few clients, same kind of document each time (a client who always gets a tax invoice with payment later, another who pays on the spot and wants a receipt). Law facts that shape this: cash between businesses is capped and cheques must name the payee (Reduction of Cash Use law, source in Sources) [S], so more bank transfers and cheques than before, which makes "payment arrives after the document" the normal case, not the exception. Also: livestock moves need a vet-service sale/transfer procedure (gov.il title only seen) [S], a possible extra document, not an invoicing one.

Implication for the epic: the first screen must work one-handed on a phone and also on the web portal; the type should be pre-chosen for the regular butcher; "payment later, in parts" is the main path.

## Similar apps

### 1. Morning (formerly Green Invoice / חשבונית ירוקה) — Israeli, closest to our chain
URL: https://www.greeninvoice.co.il/help-center/ (pages below)

- **Start of flow [V]:** a green plus button in one of three places (the Lobby, Incomes > Income documents, Current management documents). Then pick the type. The page says nothing about a default type or remembering by customer. Issue button reads "הפקת מסמך". Type picker content is on a separate page.
- **Type list [V]:** accounting documents (receipt, tax invoice, tax invoice-receipt, credit invoice) vs non-accounting (חשבון עסקה, quote, order, delivery note). The help text names the typical chains: quote → חשבון עסקה → receipt (exempt dealer); quote → חשבון עסקה → tax invoice-receipt (licensed); tax invoice → credit → corrected tax invoice; order → delivery note or invoice → payment. Exempt dealer: receipt is the only accounting document; exempt uses חשבון עסקה as a formal request.
- **Next step [V]:** in the document list, a plus-in-circle icon on the source row opens a panel to choose the follow-on type, details are carried over, then "הפקת מסמך". Also reachable from the document's actions menu. Phone app: swipe the row right, tap the plus-document icon, or actions icon then "issue a new document from this document" [V].
- **Linked documents [V]:** actions menu > "מסמכים מקושרים". It is hidden behind an unlabelled actions icon, not on the face of the document.
- **Closing / partial [V]:** same amount as source closes the source automatically. Partial receipt from a tax invoice or חשבון עסקה: the source stays open until receipts total the full amount; the next follow-on document pre-fills the remaining balance, editable. One receipt can be issued from several open documents of the same type [V via search snippet + page title].
- **Duplicate vs follow-on [S]:** a separate "duplicate document" action exists that does not link.
- **Empty states / reviews:** nothing found. App Store reviews sparse [S].
- Verdict: the best direct model for the chain; weak in showing the chain on the document itself.

### 2. iCount (Israeli)
URL: https://www.icount.net/help/invoicing/change-your-document-type-but-maintain-data-hygiene

- **Start [V]:** Documents > New, a pop-up to choose the type, then pick the customer and the transaction to base on.
- **Next step [V]:** when creating a new document the system asks whether to attach existing documents of that customer; on confirm, the linked records update. So linking is chosen at creation, from the new document side, not from a button on the old one.
- **Partial conversion [V]:** the original's balance drops by the amount allocated to each new document (example in the page: a 100 proforma, 25 issued as a tax invoice-receipt, proforma now 75). Several partial conversions allowed.
- **Close [V]:** when covered in full, the original is hidden from the main list (not deleted).
- **Default type / per-customer memory:** not found. Hebrew-only UI is a recurring complaint in marketplace reviews [S]. Pricing from about 17 ILS a month [S].
- Verdict: the balance-reduces model is the cleanest partial logic; hiding the closed document can confuse people looking for it.

### 3. EZcount / Hyp Invoice, Rivhit (רווחית), Invoice4u, Sumit (סאמיט)
- **Not verified.** No help pages surfaced; only store listings. Sumit is described as for exempt dealers, licensed dealers and companies, issuing delivery notes, receipts and tax invoices [S, App Store listing]. Invoice4u has a companion phone app for issuing all documents [S]. EZcount's visible integrations mainly auto-issue a tax invoice or receipt after an online payment [S], which is the "issue after payment" pattern, not "issue first". One EZcount marketplace review complains of no company-name field [S].
- Do not rely on any behaviour claim for these four. Worth one hands-on trial each with free trials if we need them.

### 4. Zoho Invoice / Books
URLs: https://www.zoho.com/books/help/quote/convert-to-inv.html , https://www.zoho.com/invoice/help/estimate/estimate-invoice.html

- **Start / next step [V]:** on the quote's detail page a Convert menu > "Convert to Invoice"; opens the new-invoice form pre-filled (customer, number, date), save as draft or save and send.
- **Status [V]:** the quote becomes "Invoiced" after the invoice is saved.
- **Partial [V Books, S Invoice]:** with Progress Invoice on, Convert opens a popup to bill the entire amount or part. Partial billing is Books-only, not in Zoho Invoice.
- **Auto-convert [S]:** a preference converts an accepted quote to an invoice automatically, as draft or sent.
- **Related documents [not shown on the pages read]:** the pages say nothing on a related-documents panel. Changing the customer after conversion means deleting the invoice first [S], an example of a rigid link.
- Verdict: clear one-button conversion plus a visible status on the source; rigid when you need to fix something.

### 5. QuickBooks Online
URLs: https://quickbooks.intuit.com/learn-support/en-us/help-article/invoicing/convert-estimate-invoice-quickbooks-online/L2dAsWOiq_US_en_US , https://quickbooks.intuit.com/learn-support/en-us/help-article/invoicing/set-send-progress-invoices-quickbooks-online/L0Ymm6WjR_US_en_US

- **Start / next step [V]:** in the sales list, an Action column on each estimate offers "convert to invoice". Estimate must be Accepted first.
- **Linking [V/S]:** conversion links the two; the invoice has a "Linked transactions" section from which a link can be removed [S]. The estimate shows linked invoices in a progress summary [S].
- **Partial [V/S]:** progress invoicing is a setting you switch on; then a "how much do you want to invoice" window lets you pick a percentage or an amount, repeat until fully billed [S]. Changes belong on the estimate, not the invoices [S]. A paid deposit applies as a partial payment on conversion [S].
- Verdict: the best "ask how much" step; but the feature is hidden behind a setting.

### 6. Xero
- **Unverified.** Help page returned empty. From the idea forum [S]: users convert manually with a convert button after acceptance; an automatic invoice-on-acceptance beta exists; users have asked for a visible link between a quote and its invoice and for copying part of a quote, implying neither exists fully. Treat as a gap competitors leave open.

### 7. FreshBooks
- **Partly verified [S]:** Estimates list > select > More Actions > "Convert to Invoice"; the new invoice can then be edited and sent. Nothing found on linked-document display or partial conversion.

## Content and words

Hebrew (as used by Morning [V] unless marked): הפקת מסמך = issue document. הפקת מסמך חדש מתוך מסמך זה = issue a new document from this one. מסמכים מקושרים = linked documents. חשבון עסקה, הצעת מחיר, חשבונית מס, חשבונית מס-קבלה, קבלה, חשבונית זיכוי, תעודת משלוח, הזמנה. Closed/open are described as a state of the source, not a user action ("closes automatically").
English patterns: "Convert to invoice" (Zoho, QuickBooks, FreshBooks), "Invoiced" (Zoho status on quote), "Linked transactions" (QuickBooks), "Create invoice" [I for Xero].
Arabic: no Arabic-language competitor pages found. Candidates [I], to run through arabic-copy-pass and the glossary before use: إصدار مستند (issue document), المستند التالي or الخطوة التالية (next step), مستندات مرتبطة (linked), مغلق / مفتوح (closed / open), تحويل إلى فاتورة (convert). The Arabic legal names must match the Tax Authority's own names per the glossary.
Style note: competitors label the action by the target ("receipt", "convert to invoice"), not by "next step". Consider verb + document name ("Issue a receipt") over a generic "next".

## Steal / avoid

1. **Steal (Morning): the plus-on-row follow-on action and the swipe on phone.** One tap from any document row to the legal next document, details carried over. Avoid its hiding of the chain: linked documents sit behind an unlabelled actions icon.
2. **Steal (Morning): same amount closes the source automatically; partial leaves it open with the remaining balance pre-filled.** Matches the butcher paying in parts.
3. **Steal (iCount): balance reduces as parts are issued.** Show "remaining" on the open document. Avoid hiding a closed document from the list; keep it findable and marked closed.
4. **Steal (QuickBooks): a "how much" step with percent or amount**, and applying an earlier deposit as a payment. Avoid putting it behind a settings switch; make it the default when the next document is a receipt.
5. **Steal (Zoho): a visible status on the source after conversion** ("Invoiced"). Avoid the rigid link (cannot change customer without deleting the invoice).
6. **Steal (Morning docs): one receipt for several open invoices of the same client**, key for a butcher with several open sales. Avoid Xero's gap: no visible quote-invoice link that users have asked for.
7. **Avoid (all found): the type picker starts blank every time.** None of the pages read mention a default or per-customer memory; that is our differentiator (saved client preference, then last type issued). Show the suggestion as a pre-selected, one-tap-changeable choice, with the type name stated in plain words.
8. **Avoid (EZcount): issue only after online payment.** It does not fit "issue first".
9. **Exempt dealer:** show the offered steps filtered by the dealer type so tax invoice is never offered (Morning's own typical chains already do this).

## Sources

- Morning follow-on: https://www.greeninvoice.co.il/help-center/follow-up-invoice/
- Morning new document: https://www.greeninvoice.co.il/help-center/issue-new-invoice/
- Morning partial receipt: https://www.greeninvoice.co.il/help-center/partial-receipt/
- Morning document types: https://www.greeninvoice.co.il/help-center/all-documents-types/
- Morning app follow-on: https://www.greeninvoice.co.il/help-center/morningapp-follow-up-invoice/
- Morning multi follow-on (title only): https://www.greeninvoice.co.il/help-center/multi-follow-up-invoice/
- iCount: https://www.icount.net/help/invoicing/change-your-document-type-but-maintain-data-hygiene
- iCount marketplace reviews: https://www.wix.com/app-market/icount
- Zoho Books convert: https://www.zoho.com/books/help/quote/convert-to-inv.html
- Zoho Invoice convert: https://www.zoho.com/invoice/help/estimate/estimate-invoice.html
- QuickBooks convert: https://quickbooks.intuit.com/learn-support/en-us/help-article/invoicing/convert-estimate-invoice-quickbooks-online/L2dAsWOiq_US_en_US
- QuickBooks progress invoicing: https://quickbooks.intuit.com/learn-support/en-us/help-article/invoicing/set-send-progress-invoices-quickbooks-online/L0Ymm6WjR_US_en_US
- Xero idea forum: https://productideas.xero.com/forums/967115-invoices-quotes/suggestions/45241183-invoice-automatically-generate-invoices-on-quote
- FreshBooks: https://www.freshbooks.com/hub/estimates/create-an-invoice-from-an-estimate
- Sumit App Store: https://apps.apple.com/app/id1596271370
- Invoice4u App Store: https://apps.apple.com/dk/app/invoice4u/id1329666907
- Hyp Invoice (EZcount): https://developers.hyp.co.il/pay/invoicing/basic-invoicing
- Cash-use law: https://www.fbclawyers.com/news/law-for-the-reduction-of-cash-use-introduced/
- Sheep sale procedure (title only): https://www.gov.il/BlobFolder/policy/moag-pro-104/he/procedure_knya_mechira_hovala_tzon.pdf
