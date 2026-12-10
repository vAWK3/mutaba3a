# MUT-1611 competitor research: invoice document design, logo, signature (2026-12-10)

Legend: [V] verified on a fetched live page; [S] from a search snippet only; [I] inferred. Patterns only, nothing copied.
Gaps up front: Rivhit (no page found), EZcount (help site returned 403), Sumit (help page fetch redirected, only a search snippet), QuickBooks and Xero (no signature info found), Xero official help not reached (only forum/third-party). No app was opened with an account, so template counts for the Israeli apps are not verified.

## Israeli apps

### Green Invoice / Morning
- Templates/colour: help page says only that design is in "document design settings" and does not describe templates or colours [V]. The search summary of the vendor's pages mentions a template and colour choice plus a descriptive line under the business name [S]. Count unknown.
- Customise: logo (svg/png/jpeg/gif, max 20 MB, transparent SVG/PNG recommended), signature, tagline under business name [V for logo/signature, S for tagline].
- Preview: a sample document shows on the left of the settings screen with the logo/signature applied [V].
- Signature: two kinds. A digital signature, when the account has one, prints automatically on every document (search summary, [S]). A hand signature is drawn in a box or an uploaded image [V].
- Header/footer details: not on the page.
- Links: https://www.greeninvoice.co.il/help-center/set-logo-and-signature/

### iCount
- Templates: vendor page says design templates, logo, colours, standing notes exist [S]. Help page for design is not detailed.
- Logo: System > Settings > My Company > Logo; JPG only, height max 150 px, width from 300 px, others get distorted; alignment option sets where the logo sits; must delete the old one before uploading; changes affect only documents not yet issued [V].
- Signature: iCount adds a digital signature to every document automatically, no options [V]. No drawn signature found.
- Complaint: a forum thread about a logo looking wrong in size [S].
- Links: https://help.icount.co.il/design/logo/ , https://www.icount.co.il/digital-invoice/ , https://forum.icount.co.il/viewtopic.php?f=8&t=7066

### Invoice4u
- Templates: a document-design template picker, "several designs in a range of colours", no custom colour picker described; plus an optional illustration chosen from a list [V].
- Logo: JPG or GIF, max 250x250. Graphic signature: sign paper, scan, upload as JPG/GIF max 250x250 [V]. No stamp option mentioned [V].
- Fixed note printed on every document, and separate email note [V].
- Preview: only after saving, view a sample document [V]. Not live.
- Link: https://www.invoice4u.co.il/%D7%A2%D7%99%D7%A6%D7%95%D7%91-%D7%94%D7%9E%D7%A1%D7%9E%D7%9A/

### EZcount
- Has an article "how do I design my document" but the fetch failed (403). Nothing verified. Link: https://support.ezcount.co.il/hc/he/articles/115004439674

### Sumit
- Search snippet says logo, signature, business details and template choice live on one design screen [S]. Link: https://help.sumit.co.il/he/articles/5796834

### Rivhit
- Nothing found. Skip or check manually.

## Best in class

### Zoho Invoice [V, official page]
- Each document type has a default template; you clone or create more (count not stated). Per-element colours: header background, footer text, customer name, title, table header/rows, totals, balance due. Font and sizes per element. Logo with a size slider. Header can have a background image or colour, first-page-only option; footer has text, page numbers, tables, links.
- Signature: upload an image plus a name, for all document types. Mobile app also lets you draw it [S].
- Fields: show/hide table columns, rename labels, bank details, QR, amount in words, terms, optional payment stub, A4/A5/Letter, margins.
- Preview: hover a template, Settings icon, Preview (a separate view, not shown as live) [V].
- Links: https://zoho.com/de/invoice/help/settings/templates.html , https://help.zoho.com/portal/en/community/topic/enhance-zoho-invoice-with-new-customization-features

### FreshBooks [V, official help]
- Three templates: Simple (logo top left), Modern (full-width banner image across the top, coloured block above it), Classic (details top left, for window envelopes; PAID stamp on paid PDFs). One accent colour: five presets plus a custom square; applies to lines, text and the banner block. Font: two choices. Per-document override possible. Preview and signature not covered.
- Link: https://support.freshbooks.com/hc/en-us/articles/115001971307

### Stripe invoices [V, official docs]
- Branding is account-wide: icon, logo (JPG/PNG, under 512 KB, at least 128 px), brand colour (prints on invoice PDFs and hosted page), accent colour is not used on PDFs. Header gets up to four custom key/value fields; memo and footer text blocks (footer is for legal registration info); tax IDs print on PDF; default tax ID on all; invoice templates group defaults; customer language drives PDF language (no Arabic/Hebrew in the list). Branding settings let you preview.
- Link: https://docs.stripe.com/invoicing/customize

### QuickBooks Online [V for what's listed]
- Manage > Design / Custom form styles. Modernized template gets font and colour; logo upload; column widths and renaming; choose which columns and custom fields print. No live preview described, no signature or footer described.
- Link: https://quickbooks.intuit.com/learn-support/en-us/customize-forms/customize-invoices-estimates-and-sales-receipts-in-quickbooks/00/291044

### Xero [S, forum and third-party only]
- Branding themes = templates; new editor replaced Word uploads in all regions; preview exists but users report the PDF differs from the preview; limited fonts/sizes. Word-template route is advanced.
- Links: https://productideas.xero.com/forums/967115-invoices-quotes/suggestions/46226353-invoice-branding-more-customisation-and-font-opt , https://productideas.xero.com/forums/967115-invoices-quotes/suggestions/51512624-improve-invoice-template-editing-and-provide-more

### Wave: not researched.

## Steal / avoid
1. Steal (Morning): sample document beside the settings, logo and signature update it. Avoid Invoice4u's save-then-preview.
2. Steal (Morning): two separate things, an automatic digital signature plus a drawn/uploaded image signature box.
3. Steal (FreshBooks): three named layouts that differ in structure (logo position, banner or no banner), not just colour; one accent colour with presets plus custom.
4. Steal (Zoho): show/hide and rename columns and labels, payment/bank block, page numbers in the footer, signature with a name under it.
5. Steal (Stripe): a footer text block for legal and registration details, up to four header key/value fields.
6. Avoid (iCount): JPG-only logo with fixed width/height that distorts other sizes. Accept PNG/SVG, scale proportionally, keep aspect ratio.
7. Avoid (Xero): a preview that differs from the real PDF. Render the preview with the same code as the PDF.
8. Avoid (Invoice4u, iCount): changes apply to future documents only without telling the user; make that explicit once, and never alter an issued document.

## RTL conventions (Israel and Arab business). Only the first two are sourced; others are practice from knowledge and need review by a native reviewer.
1. Required items for a Hebrew tax invoice: business name and address, the title "חשבונית מס", the words "עוסק מורשה", the registration number; the word "מקור" on the original only [S]. https://www.kolzchut.org.il/he/%D7%94%D7%95%D7%A6%D7%90%D7%AA_%D7%97%D7%A9%D7%91%D7%95%D7%A0%D7%99%D7%AA_%D7%9E%D7%A1,_%D7%97%D7%A9%D7%91%D7%95%D7%A0%D7%99%D7%AA_%D7%A2%D7%A1%D7%A7%D7%94_%D7%95%D7%A7%D7%91%D7%9C%D7%94
2. Combined "חשבונית מס/קבלה" exists for immediate full payment; allocation number (מספר הקצאה) is needed above a threshold, and the sources disagreed on the figure, so check the Tax Authority page before showing anything about it [S]. https://www.gov.il/he/service/request-assignment-number-for-tax-invoice
3. [I] Title is large and sits at the start edge (right) with the document number next to it; business identity block at the opposite or same side, mirrored columns in the items table (description rightmost, total leftmost).
4. [I] Latin digits are normal in Israeli Hebrew and Arabic-Israeli documents; dates as dd/mm/yyyy; numbers and amounts are left-to-right runs inside RTL text, so currency and amounts need isolation.
5. [I] Two-language titles (e.g. "חשבונית מס / فاتورة ضريبية") are common for Arab businesses in Israel; the invoice's legal wording must stay in Hebrew. Company stamp plus handwritten signature is customary on printed documents; digital documents rely on the signature image and the system's own digital signature (Morning and iCount treat these as separate things above).
