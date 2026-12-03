# Help pages: editor notes (MUT-695, 696, 697)

Not built, not shown. Open points for the accountant review (MUT-698) and the editor. Every page is `draft`.

## Threshold (allocation-number-when-required, dated rule 2026-12-02)
- [verify on gov.il] The 1 June 2026 step to 5,000 is disputed. The page cites it as a dated rule; confirm the date and the figure on the Authority's page before publishing.
- The page says the amount "exceeds" 5,000. The code (server/src/jurisdictions/il/allocation-number.ts, R1) treats "at or above" as needing a number. Settle which wording is right.
- gov.il returned 403 to an automated fetch: the service URL used as the page source (https://www.gov.il/en/service/request-assignment-number-for-tax-invoice) is unconfirmed, and so are the ar and he equivalents.

## Wording the code settled
- credit-note: MTB3A requests no allocation number for a credit note (needsAllocation only covers TAX_INVOICE and TAX_INVOICE_RECEIPT). Whether the law requires one is for the accountant.
- which-document-when: an exempt dealer issues receipts and payment requests only (dealers.ts, MUT-662).
- tax-invoice-receipt: MTB3A records payment method (bank transfer or cash), reference and received-on date.
- Hebrew labels quoted from the Hebrew portal dictionary on feature/mut-1033-portal-he (not on mac-main yet): הפקת חשבונית זיכוי, בוטל בחשבונית זיכוי. Re-check after that merges.
- Hebrew uses ח״פ for "company number" (the glossary rules out חברה).

## For the accountant (MUT-698)
- tax-invoice: the mandatory content list (seller and client details, date, number, lines, VAT, total) against the Authority's list.
- vat-on-expenses: the conditions for deducting input VAT.
- All pages with citesRule true: the sentences about who needs a number and when.

## Not converted: the three how-tos that are guides (MUT-678)
connect-tax-authority = guide `tax-authority`; issue-first-invoice = guide `issue-first-invoice`; share-period-with-accountant = guide `accountant-access`. A guide is the page (a page file with the same slug is a catalog clash). The drafts hold more than the published guides: the 90-day reconnect explanation, "Before you issue", the Hebrew steps; and for accountant-access, "Download a period" and the PIN-protected link, which the guide does not cover. Extending a live guide changes a published page: Basel decides.
