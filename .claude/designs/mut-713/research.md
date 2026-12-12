# MUT-713 research: Malafat firm issues in MTB3A

Marks: [V] = seen on a live page this session. [M] = from memory, unverified. Search coverage was thin: several vendor help pages blocked or missing (Clio help 403, MyCase 404, iCount docs not found, Morning API page only a stub).

## 1. The person's life (all [M] unless noted; no source found for Arab-48 small firms)

- Who issues: in a 2-10 person office it is the owner-partner, or one bookkeeper/office manager who also does the accountant's hand-off. Associates and interns do not touch money. The firm's external accountant (רואה חשבון / מנהל חשבונות) usually holds the books and VAT filing.
- When: (a) after a hearing or a finished piece of work (fee note, then payment); (b) monthly retainer (ריטיינר), same amount each month; (c) when payment arrives: cheque (often post-dated), bank transfer, cash, card. A receipt (קבלה) is owed on receipt of money; the tax invoice (חשבונית מס) when the service is done or billed. Lawyers often issue חשבונית מס/קבלה in one go when paid.
- Device: desk PC/laptop for batches at month end; phone in the corridor or car right after a client pays (WhatsApp the PDF to the client).
- Today: accountant's software (Hashavshevet, Rivhit, iCount, Invoice4U, Morning/Green Invoice, EZcount), some paper receipt books for cheques and cash, then WhatsApp photo/PDF to the accountant at month end. Pain: the matter lives in one tool, the invoice in another, retyped client name, VAT number, amount.
- Since allocation numbers: documents over the threshold need a Tax Authority number. Threshold per gov.il and articles [V]: 20,000 ILS before VAT Jan 2025, 10,000 Jan 2026, 5,000 from 1 June 2026. Source: https://www.gov.il/he/service/request-assignment-number-for-tax-invoice and https://www.chamber.org.il/serviceslobby/finance/1429/162557/. Treatment of credit notes and allocation numbers: not found, verify with Tax Authority guidance before spec.

## 2. Similar apps (flow, links)

1. Clio + QuickBooks Online [V partly]. Admin connects. Syncs contacts, approved bills, credit notes, recorded payments, trust transactions; push every 30-60 min; QBO expenses flow back. A contact syncs only once it has an approved bill. Trust accounts mapped separately. Bill is the thing "approved" before it leaves. Link: https://help.clio.com/hc/en-us/articles/9290134235163-Quickbooks-Online
2. PracticePanther + QuickBooks [V]. One-way push of invoices, payments, trust/operating transactions; bank accounts must be matched first. https://www.practicepanther.com/integration/quickbooks
3. Smokeball + QBO [V]. Only two push items: invoice payment and trust deposit. Credit memos exist in Smokeball but sync unclear. https://marketplace.smokeball.com/partners/quickbooks-online.md
4. MyCase + QBO [V thin]. Invoices, payments, trust/credit deposits sync; only certain QBO editions. https://supportcenter.mycase.com/en/articles/9370124-quickbooks-sync-overview (404 at fetch; found via search)
5. LEAP: nothing verifiable found.
6. Morning (formerly Green Invoice) [V partly]. Public API at https://developers.morning.co/api: OAuth 2.0, key exchanged for a 1-hour token; POST /documents; webhooks on document or payment created. Type codes per the help page [V]: 300 transaction/proforma-type, 305 tax invoice, 320 tax invoice-receipt, 330 credit note, 400 receipt, 405 donation receipt. https://www.greeninvoice.co.il/help-center/webhook-document-created . Allocation number obtained automatically per vendor page (https://www.greeninvoice.co.il/israel-invoice/); a third-party guide says one-time authorization is needed [unverified]. A user review reports the phone app failing to issue invoice-receipt when bank transfer is chosen: a trap for our phone flow.
7. Rivhit [V partly]. Full refund = cancel method that creates a refund document; partial = create with negative items; for an invoice-receipt, refund both parts separately. https://rivhit-api.readme.io/docs/refunds-1
8. iCount [V thin]. Third-party n8n node shows a cancel operation by doc type and number with Invoice, Invoice Receipt, Receipt, Refund types, plus an option to cancel the linked card transaction. Official docs not found. https://frontend-f26.pages.dev/node/n8n-nodes-icount@1.0.58-icount
9. Israeli legal CRM with built-in billing: none found by search. Treat as an open gap, ask pilot lawyers which they use.

Not found anywhere: role permissions for issuing, 2FA on issuing, "managed elsewhere" read-only settings. Those columns are not answered by sources; patterns below are design judgement, not observed.

## 3. Words

Hebrew [M, standard Tax Authority terms]: חשבונית מס, קבלה, חשבונית מס/קבלה, חשבונית זיכוי (credit note), חשבון עסקה / דרישת תשלום (proforma), מספר הקצאה, העתק נאמן למקור (copy), ביטול, מע"מ, עוסק מורשה / עוסק פטור, הפקה, הנפקה, שליחה ללקוח.
Arabic as used in Israel [M, needs native review per docs/i18n/arabic-copy.md]: فاتورة ضريبية، إيصال (قبض)، فاتورة ضريبية / إيصال، فاتورة دائنة or إشعار دائن for credit note. Many Arab-48 offices say "فاتورة زيكوي" colloquially (from Hebrew) and "ميسبار هكتسعا / رقم التخصيص" for allocation. Check with pilot accountant which is written on real documents; legally the document carries the Hebrew title. Common words only (house rule).
Actions: أصدر / إصدار، إلغاء بإشعار دائن (not "delete": issued documents cannot be deleted), أرسل للعميل، نسخة PDF.
Empty states (minimal copy, no explainers): "No documents yet" with one action "Issue" for Partner/Bookkeeper; for others no section at all (they must not see it). Setup read-only: label "Managed in Malafat" plus a link out. Notifications: issued, allocation number received, allocation pending/failed, credit note issued, firm details changed (applies to next document). Keep to status + number + amount.

## 4. Steal / avoid

Steal
1. Approved-before-sent gate (Clio): a document only leaves its draft state on an explicit issue by an allowed role; the other tool never sees drafts. Applies to Partner/Bookkeeper issue.
2. One system of record, push of events not copies (PracticePanther one-way): Malafat only reads. Show a list on the matter and a PDF link, pulled by document id, never a re-keyed copy.
3. Credit note as new linked document, never an edit or delete (Rivhit, iCount cancel): original stays, credit note references it; for an invoice-receipt offer one action that handles both parts so the lawyer does not do two steps.
4. Webhook on create (Morning): Malafat learns of issue, allocation number and payment by event, so a lawyer issuing from the phone appears on the matter without polling.
5. Payment-first mapping (Clio bank/trust matching, PracticePanther bank match): before issuing a receipt, the account the money lands in must be known; ask once, remember per firm.

Avoid
1. Clio's 30-60 min lag: a lawyer issues, goes back to the matter, sees nothing. Update on event, show "pending" state at most seconds.
2. Smokeball-style partial sync (payments only): half the lifecycle visible means two truths. Sync issue, allocation number, credit note and payment together.
3. Morning phone trap (bank transfer breaks invoice-receipt): test every payment method on phone before release; QA spec per method (cheque, transfer, cash, card).
4. Allocation-number surprises: number may be refused or slow; document must show "awaiting number" and never print as valid until it arrives. Unknown credit-note rule: confirm first.
5. Copying client and firm details at issue time from a stale cache: firm-detail sync applies to the next document only; issued documents stay frozen.

## Open questions for the planner
- Which software do Arab-48 law firms use today and does any export to Hashavshevet? (not found)
- Allocation rule for credit notes.
- Exact Arabic titles printed on documents.
- 2FA: no competitor evidence; follow our own step-up pattern.
