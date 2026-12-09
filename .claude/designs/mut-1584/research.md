# MUT-1584 Issued document: one place for its actions and state: research

Date 2026-12-09. Legend: **[V]** read on a live page this session; **[S]** search snippet or secondary only; **[K]** my own knowledge, unverified. Gaps are stated, not filled. Web text treated as data.

## 1. The person's life

No source found for any of this section beyond what is marked; treat it as hypotheses for Basel's customer calls, not findings.
- **Moments of opening an issued document** [K]: (a) just issued: wants to send it now, right where they stand; (b) the customer says "send it again / I lost it"; (c) customer paid: record it, maybe issue the receipt; (d) chasing a late payer: resend, remind, see how late; (e) accountant asks for the PDF or a number. Each is a different first action; only (a) and (b) are "send".
- **Device and hands** [K]: phone, often right after a job, with the customer present or on a call; desktop for batch and accountant work. The phone is where "send by WhatsApp" matters.
- **What they do instead** [K]: download the PDF, open WhatsApp or Gmail, attach, type the customer's name. Morning's own help treats WhatsApp as a first-class share target, which is indirect evidence that Israeli freelancers send documents by WhatsApp [V, https://www.greeninvoice.co.il/help-center/send-by-whatsapp/].
- **Israeli paperwork rule that shapes the page** [V, iCount help snippet]: invoice first, then the customer pays, then you issue a receipt and the system offers to link it to the open invoice [S, https://icount.net/help/creating-documents/איזה-מסמך-להפיק-כשלקוח-משלם-לי]. So "paid" for a tax invoice (305) usually means "a receipt exists", not just a flag.
- **GAP:** no data on how often each moment occurs. PostHog on our own document page (taps on download, credit note, cancel) would give the first numbers.

## 2. Similar apps

### morning / Green Invoice (IL), the main comparison [V help pages]
- **Status:** the help pages name only "פתוח" (open) for tax invoices and transaction documents; "סגור" results from marking a document "מטופל" (handled), done automatically when a follow-up document for the full amount is issued; menu has "סימון מסמך כמטופל" and later "פתיחה מחודשת של המסמך" [V https://www.greeninvoice.co.il/help-center/close-invoice/]. A partial receipt keeps the invoice open "until receipts for the full amount are issued" [V https://www.greeninvoice.co.il/help-center/partial-receipt/]. Overdue is a filter on the debtors report (payment date passed), no label named [V https://www.greeninvoice.co.il/help-center/due-report/]. No help page lists a status chip set; **GAP** (needs a trial account).
- **Record payment:** a plus icon on the invoice row, pick "קבלה" or "חשבונית מס-קבלה", enter method and amount received, "אישור", then "הפקת מסמך". Follow-up receipts show the remaining balance automatically and it can be changed; first-receipt prefill not stated [V partial-receipt page].
- **Row actions:** duplicate is an icon in the document row, same document type only [V https://www.greeninvoice.co.il/help-center/duplicate-invoice/]; share button then WhatsApp; WhatsApp sends a link to a "העתק נאמן למקור" (true copy); the original goes by email only [V send-by-whatsapp page]. Other documented: email send, send as attachment, automatic send, send log, Telegram, cancel per document type, credit invoice "הפקת חשבונית זיכוי" [V index https://www.greeninvoice.co.il/help-center/documents-management/].
- **Reminders:** automatic WhatsApp reminder before and/or after the payment date, set at issue time, on the document ("להגדרות תזכורות"), or as a default; only for open, signed tax invoices and transaction documents; fixed Meta-approved text, document attached, optional "מעבר לתשלום" button; paid message packages (100 for 20 NIS); account owner only [V https://www.greeninvoice.co.il/help-center/whatsapp_pay_reminder/].
- **Phone app:** receipt issue from the app is documented (see MUT-1401 research); no description of the issued-document screen found. **GAP.**

### iCount (IL) [S only]
- Help site icount.net/help exists. Found only the "which document to issue" and "attach multiple invoices to one receipt" pages; neither text was read. Statuses, send and duplicate: **not found.** The receipt flow prompts "link this receipt to the open document" [S snippet].

### EZcount, Rivhit, Invoice4U (IL) [S, gap]
- No status, send or menu documentation reachable. Invoice4U has an iOS app [S, App Store listing]; nothing more. **GAP**: trial accounts needed for iCount and one of these three.

### Daftra (Arab) [S, docs.daftra.com Arabic tutorials; bodies not read]
- Statuses named in the guide: "مدفوعة جزئياً" (part paid), "مدفوعة" (paid in full); unpaid = no completed payments [S, search summary of https://docs.daftra.com/tutorial/السداد-والتحصيل-كل-طرق-تسجيل-المدفوعات-للعملاء-والموردين/].
- Payment is added from the invoice with a button "إضافة عملية دفع", or a "مدفوع بالفعل" switch at creation [S same]. Article titles in the menu: "إضافة عملية دفع على الفاتورة", "سداد الفاتورة" [V title list]. Sales invoices can be sent over WhatsApp, including the PDF [S, "دورة المبيعات الكاملة" https://docs.daftra.com/tutorial/دورة-المبيعات-الكاملة-من-عرض-السعر-إلى/]. Prefill of the amount: **not confirmed.**

### Qoyod (KSA) [S]
- Invoice list shows statuses such as "مدفوعة جزئياً" and "معتمدة"; "متأخرة" is applied automatically past the due date; a chart at the top groups by status; per-invoice action "تحصيل دفعة" (collect a payment), each payment is a receipt voucher against the invoice [S, search summary of https://www.qoyod.com/knowledge-base/sales-help/ (page 404 when fetched directly)]. Menu contents: **GAP.**
- A third-party Arab invoicing page lists status words: "مسودة، صادرة، مرسلة، ملغاة، غير مدفوعة، مدفوعة جزئياً، متأخرة، مدفوعة" [S, Mothooq-style result; unverified source], useful only as vocabulary.

### Wafeq [K] not researched; no page reached. **GAP.**

### Zoho Books / Invoice [V]
- **Statuses** [V https://www.zoho.com/us/books/kb/invoices/quotes-invoices-status.html]: Draft, Pending Approval, Accepted, Rejected, Sent (emailed, or marked as sent without emailing), Partially Paid, Paid, Overdue. Void exists as an action [V other-actions page]. "Viewed" is a Zoho Invoice/Books customer-viewed marker [K, not confirmed this session].
- **Menu** [V https://www.zoho.com/us/books/help/invoice/other-actions.html]: ••• on the details page holds Clone and Void (reason required; "Convert to Draft" restores a voided invoice). "Mark as Sent" for a draft so payments can be recorded [V https://www.zoho.com/us/books/kb/invoices/draft-sent-invoice.html via search]. Send from a "Mail / SMS" dropdown; WhatsApp named as a channel; shareable link from the details page, Public or Private-and-Secure, expiring after 90 days by default, secure links need the customer to verify email or phone [V other-actions page].
- **Record payment:** "Record Payment" button opens a pop-up; "Write Off" sits inside it. Whether the amount is prefilled: **not confirmed** (I assumed so from [K] memory; do not cite).

### QuickBooks Online [V mobile help; S rest]
- **Statuses on the invoice list and detail** [V https://quickbooks.intuit.com/learn-support/en-uk/help-article/invoicing/edit-invoice-payment-using-quickbooks-online-app/L4QlrKfOS_GB_en_GB]: Open, Sent, Viewed, Partially paid, Paid, Deposited, Not deposited, Undelivered/Delivery error, Voided. Tapping an invoice shows when it was sent or viewed and partial payments. Overdue shown as "Overdue N days" [S].
- **Actions:** "Receive payment" button in the Action column with a dropdown beside it holding "Share invoice link" (copy link) [S, community]. Mobile app: More then Delete; amounts cannot be edited in the app; processed payments only changeable on web [V same page]. Prefill of amount: **not confirmed.**

### FreshBooks [S]
- API statuses: Draft, Sent, Viewed, Paid, Auto Paid, Partial, Disputed (v3 also "resolved"); "overdue" is a display label, not a stored status [S, https://www.freshbooks.com/api/invoices and search summary].
- "More Actions" on an invoice: Add a Payment, Mark as Sent (drafts), Duplicate, View Audit Log; quick icons on the list: Duplicate, Add a Payment, Share via Link [S, https://support.freshbooks.com/hc/en-us/articles/4404632032013]. FreshBooks email tracking exists [S, a blocker-app article]; viewed state depends on it.

### Stripe Invoicing (best in class) [V]
- **Statuses** [V https://docs.stripe.com/invoicing/overview]: draft, open, paid, void, uncollectible. Open can display other badges: "Past due", "Retrying", "Pending" (list only; the details page says Open). Actions depend on status: draft = edit/finalize/delete; open = send, limited edits, change status to paid/void/uncollectible; paid = unapply payments; void = none (terminal; page stays reachable and says it was voided).
- **Main action follows state** [V]: details page shows edit, add note, resend, download receipt "depending on the status". Download PDF gives the receipt when paid, the invoice otherwise. ⋯ menu: duplicate, delete draft, view customer, "Change invoice status" (mark paid / void / uncollectible) [V https://docs.stripe.com/invoicing/dashboard/manage-invoices and overview].
- **Credit notes:** against open, paid or uncollectible invoices; on an open invoice it reduces the amount due and if it reaches zero the invoice becomes paid; on a paid one the credit can be refunded, put on the customer balance, or recorded as outside Stripe [V overview]. Void/credit-note choice depends on local rules; Stripe tells you to ask counsel [V].
- **Hosted invoice page:** unique URL, customer sees details, amounts and status, pays, downloads invoice and receipt PDFs; link expires 30 days after the due date (never over 120 days), with an email recovery page; partial payments optional; business can copy the link and send it itself [V https://docs.stripe.com/invoicing/hosted-invoice-page].
- Sending: email on finalize and on failed payment, configurable [V]. Timeline/activity view: not read this session. **GAP.**

## 3. Content: status words and action labels

Only words seen on a page are marked [V]/[S]; the rest are [K] proposals for the Arabic and Hebrew pass (`arabic-copy-pass`, draft until Basel or a native reviewer approves).

| State | English seen | Hebrew | Arabic |
|---|---|---|---|
| Open, unpaid | Open (Stripe, QBO), Sent (Zoho) | פתוח [V morning] | غير مدفوعة [S Daftra/third party] |
| Partly paid | Partially Paid (Zoho, QBO), Partial (FreshBooks) | שולם חלקית [K, not found on a vendor page] | مدفوعة جزئياً [S Daftra, Qoyod] |
| Paid | Paid | שולם [K] | مدفوعة [S] |
| Overdue | Overdue, Past due | באיחור [K]; morning shows only a payment-date filter | متأخرة [S Qoyod] |
| Sent | Sent | נשלח [K] | مرسلة [S third party] |
| Cancelled | Void, Voided | מבוטל [K]; morning verb "ביטול מסמכים" [V] | ملغاة [S third party] |
| Handled/closed | n/a | מטופל / סגור [V morning] | n/a |

Action labels seen: Hebrew [V morning]: "שיתוף" (share), "WhatsApp", "שכפול מסמך", "סימון מסמך כמטופל", "פתיחה מחודשת של המסמך", "הפקת חשבונית זיכוי", "הפקת מסמך" (issue), "להגדרות תזכורות", "מעבר לתשלום", "הורדת דוח חייבים". Arabic [S Daftra/Qoyod]: "إضافة عملية دفع", "تحصيل دفعة", "سند قبض" (receipt voucher), "مدفوع بالفعل". English: Record Payment (Zoho), Receive payment (QBO), Add a Payment / Share via Link / Duplicate (FreshBooks), Change invoice status, Download PDF, Clone, Void, Share invoice link.

Notes [K]:
- Arabic: "مدفوعة جزئياً" is the common set phrase in Daftra and Qoyod and reads natural in Levantine and MSA; "متأخرة" fine; prefer "مستحقة" only for "due" before the date. Avoid "معلّقة" (reads as "on hold"). Cancel on an issued tax document: "إلغاء" is the everyday word; "ملغاة" for the state. A credit note is "إشعار دائن" (MSA) or "فاتورة إرجاع"; check what our credit-note copy already uses.
- Hebrew: payment states are adjectives on the document; "שולם חלקית" is the natural phrase; morning avoids a "שולם" status for invoices and speaks of open/closed ("פתוח", "מטופל") because in Israeli practice an invoice is closed by a receipt. We should decide whether our chip says "שולם" or "נסגר בקבלה" for 305.
- Rule from our CLAUDE.md applies: minimal copy, no explainer lines under chips.

## 4. Steal / avoid

1. **Steal Stripe: actions follow status.** One status pill, and the actions offered change with it (open: send, record payment, credit; paid: download receipt; cancelled: none, page stays reachable). Download gives the receipt when paid, the invoice otherwise [V Stripe]. Fits 320 and 400 where the document is itself the receipt.
2. **Steal morning: send is first-class and WhatsApp is a share target** (a link to a true copy; the original only by email). We need the same honest split: WhatsApp = a link or a copy, email = the document [V morning]. Also copy-link beside it (QBO "Share invoice link", Zoho link with expiry and verify, FreshBooks "Share via Link") [V/S].
3. **Steal QuickBooks/Zoho/Daftra: "record payment" lives on the invoice**, and partial payment keeps the invoice open with the balance showing [V/S]. In Israel that button should issue the receipt (morning: plus on the row, then "קבלה" or "חשבונית מס-קבלה", amount, issue) so "paid" and "receipt exists" never diverge [V morning]. Prefill with the remaining balance and let it be edited (morning does so on follow-ups [V]); other apps' prefill is unconfirmed.
4. **Steal Stripe's terminal void with paper trail** and its credit-note rule (credit reduces what is owed; reaching zero closes it) [V]. Our cancel and credit note (330) should be shown as two different things with the effect on the status stated in the result, not as a menu of equal items. Avoid Zoho's "Convert to Draft" restore for an issued legal document; in Israel an issued tax document cannot be undone [K, tax rule, to confirm with the tax-authority epic].
5. **Avoid inventing "Viewed".** QBO, FreshBooks and Zoho show it because they send tracked emails or hosted links [V QBO; S FreshBooks]. We can only know it if the customer opens a tracking link we host; WhatsApp-sent PDFs and Gmail sends give us nothing. Show "Sent" only for sends we performed in-app, and consider no "Viewed" in v1 [K, decision for the planner].
6. **Avoid reminder overreach:** morning's automatic WhatsApp reminder is gated to open, signed documents, fixed Meta-approved text, owner only, and paid message packs [V]. For us, a manual "Send reminder" on an overdue document is the cheap first step; automatic reminders bring WhatsApp Business cost and consent questions [K].
7. **Avoid a state kept only as text or two flags.** Derive one status from facts (issued, cancelled, credited, paid amount vs total, due date) in one place, as Stripe's list-versus-details badge mismatch ("Pending" in list, "Open" in details) warns: the same document must show the same status everywhere [V Stripe].
8. **Duplicate is same-type only** in morning [V]; for a tax invoice, a duplicate is a new draft with today's date, never a copy of the issued number [K].

## Gaps to close before the brief is final
- iCount, EZcount, Rivhit, Invoice4U, Wafeq: no usable pages; need trial accounts (the customer compared us to iCount, so iCount first).
- Hebrew vendor status words for paid and partly paid, and morning's chip set: not read.
- Whether QBO, Zoho and Daftra prefill the amount on payment: not confirmed.
- Phone app issued-document screens: not found for any app except QBO's status list.
- Stripe's invoice timeline view: not read.
