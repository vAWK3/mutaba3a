# MUT-2105 research: "Page and font" editor for business documents

Date: 2026-12-19. Method: web search plus page fetches. "VERIFIED" = read on the live help page during this run. "SEARCH-ONLY" = seen only in a search snippet. "NOT FOUND" = no public documentation located (not proof it does not exist). Many vendor pages are blocked or login-gated; iCount, Rivhit/EZcount, Invoice4U, FreshBooks and Zoho Books (Arabic UI) could not be verified and are not described as facts.

## The person's life

Who: the owner or freelancer at first setup; the bookkeeper or accountant who says "the PDF looks cramped / runs to a second page"; a clerk printing on paper.

When and why (reasoned from the forum evidence below, not from interviews):
1. First setup. They upload a logo, send a test invoice to themselves and judge it on the phone. The only things they judge are "is it too small to read" and "does it fit one page". Defaults must already look right; most people never open the editor.
2. Pre-printed letterhead paper. The paper already carries the logo and address, so the top margin must be bigger. This is the single most documented need: Qoyod exposes top and bottom distance for exactly this, Wafeq lists "page margins so you can print on your own letterhead" as a delivered feature, QuickBooks has a "use letterhead" print option.
3. Window envelopes and folding. Xero users complain the address block sits too high for a C5 window.
4. Too much white space or too many pages. Xero users complain default line spacing pushes invoices onto a second page. The fix they want is tighter spacing, not a different design.
5. Accountant or authority-facing reports: wants a formal, dense, small-type look (our "Formal" heading preset).
6. Matching Malafat legal documents: the same person may issue legal docs from Malafat and invoices from MTB3A and want the same type scale and margins. A shared set of presets (same font, same heading scale) is the realistic way to give this, not matching pixel by pixel.
7. Device: the decision is made on desktop (portal), but the result is most often checked on a phone as a shared PDF. The phone app should show the effect, but editing margins in cm is a desktop task. (Our decision to take; no app evidence either way.)

Pain that follows: changing the setting after documents were issued. No vendor documents this clearly (see Stripe below: only draft invoices follow changes; finalized ones keep what they had).

## Similar apps

### Zoho Invoice (best-documented settings)
- VERIFIED: https://www.zoho.com/us/invoice/help/settings/templates.md and https://www.zoho.com/us/invoice/kb/templates/pdf-font.md
- Where: Settings > PDF Templates > pick module > hover template > Edit. Preview via the template's settings icon > Preview.
- Controls: Template Properties holds paper size (A5, A4, Letter), orientation (Portrait/Landscape) and one field "Margins (in inches)" (no per-side controls documented). General > Font: "PDF Font" dropdown, label colour, font colour, one "Font Size" that also applies to header, footer, customer name, title, notes, terms, table and totals.
- Per template, not global. One default template per module; templates can be tied to individual customers.
- Reset: only for the logo (icon returns it to default size). No general reset documented.
- Already-issued docs: not covered.
- Font picker shows a pop-up listing which languages each font supports; page names Chinese and Japanese, does not mention Arabic or Hebrew. Spacing/line height: not documented.
- Praise/complaint: SEARCH-ONLY note that changing paper size after uploading a header/footer image can require re-uploading the image.

### Zoho Books / Inventory
- SEARCH-ONLY (https://help.zoho.com/portal/en/kb/commerce/user-guide/settings/store-settings/articles/customize-invoice): Inventory's Customize Invoice has paper size, orientation, separate top/bottom/left/right margins and font size. Zoho Books edit-templates page appears with the same A4/A5/Letter + margin pattern (https://www.zoho.com/ae/books/help/settings/pdf-templates/edit-templates.md, not opened).

### Qoyod (Saudi, Arabic-first)
- VERIFIED: https://www.qoyod.com/knowledge-base/طريقة-تصميم-فاتورة-المبيعات-من/ (percent-encoded form fetched).
- Where: Settings > "إعدادات الطباعة العامة" (global print settings) holds "مسافة الترويسة العليا" (top distance) and "مسافة الهامش السفلي" (bottom distance). Page size lives inside the invoice designer (opened from "إعدادات فواتير المبيعات" > "مصمم الفاتورة"): A4, A5, 80 mm.
- Controls: numeric fields for margins (guide example: top 20, bottom 15, units not stated), font size picked from a list after selecting text, colour via "A" icon. Font family: not described on that page.
- Preview: "معاينة الصفحة وطباعتها" inside the designer; the guide tells users to save, then preview a real invoice, repeat until right. Warning in the guide: a design that looks right in the designer can show big gaps when printed (preview and print can disagree).
- Per type: margins global; designer per document type (sales invoice, simplified tax invoice separate; guide says to copy the design across). Reset: none documented; choose a ready-made template instead.
- SEARCH-ONLY: page settings are per print template (https://www.qoyod.com/releases/multiple-print-templates-business-documents/).

### Wafeq (UAE/KSA, Arabic-first)
- VERIFIED (product update page): https://www.wafeq.com/en-eg/product-updates/product-update-advanced-document-templates-designer. The Advanced Designer is a word-processor-style editor for invoices, quotes, credit notes, POs and delivery notes; insert data fields by typing "/"; a Preview shows the template with real data; paid add-on (99 SAR/AED per month); the basic designer stays free.
- SEARCH-ONLY (help page blocked, 403): basic template has separate "Headings Font Size" and "Text Font Size"; margins and element sizes (logo, title) are dragged in the template; roadmap lists page margins for letterhead as completed (https://help.wafeq.com/hc/en-ae/articles/26042606317596, https://roadmap.wafeq.com/feature-requests/p/customization-of-invoicesquotesposbillscredit-notesdebit-notes). No paper-size setting found; a 58 mm print size was only a feature request.
- Takeaway: two font sizes (headings, text) is the closest existing Arabic-product precedent for a heading scale.

### Daftra (Egypt/KSA)
- VERIFIED (thin): https://docs.daftra.com/en/?p=5264 (purchase invoices page). A "Style" section offers font size, items table style, paper size and paper margin. No labels, units, preview or reset documented. No sales-invoice page found.

### QuickBooks Online
- VERIFIED: https://quickbooks.intuit.com/learn-support/en-us/reports-and-accounting/how-do-i-increase-the-font-size-on-my-estimates-and-invoices/00/1343599 ; margin answer https://quickbooks.intuit.com/learn-support/en-uk/transactions/hi-does-anyone-know-how-to-change-the-margin-size-on-invoices/00/254258 (a 2019 reply, may be dated).
- Where: Gear > Custom form styles > edit style > Design tab: Fonts (family and size from drop-down) and "Edit printer settings" for margins. Make default via the style's drop-down.
- SEARCH-ONLY: font families are a short list (Helvetica, Arial Unicode MS, Courier, Times New Roman); no paper-size choice for Online (a user wanted one); printer settings include letterhead and window-envelope fit; a community post says the Message-to-Customer font size did not save. Forum titles show a recurring complaint that margins were adjustable in Desktop but not Online (https://quickbooks.intuit.com/community/manage-your-account-104/are-the-qb-online-developers-user-friendly-it-seems-not-as-i-am-unable-to-adjust-my-margins-to-my-liking-as-i-could-with-desktop-182147) and that some areas print too small.
- Arabic/Hebrew: not mentioned.

### Xero
- VERIFIED (user forum plus staff replies, not help pages): https://productideas.xero.com/forums/967115-invoices-quotes/suggestions/46226353-invoice-branding-more-customisation-and-font-opt
- New template editor: font choice is limited (Xero staff, 3 Sep 2026: "fonts in this new editor are limited atm"). Users complain: heading sizes too large, cannot enlarge amount due, default line spacing causes extra pages, address box too narrow or too high for C5 window, Word-template fonts silently revert to Times New Roman. Request: "better control of spacing, margins, page breaks and column layouts".
- SEARCH-ONLY: branding themes offer only A4 and US Letter. Arabic/Hebrew: not mentioned.

### Stripe Invoicing
- VERIFIED: https://docs.stripe.com/invoicing/customize
- Page size is the only layout control: "PDF page size" A4 or Letter, in the Invoice editor under Advanced options, set per invoice (also applies to finalized invoices) or via API; default is A4 for Japanese locale, Letter otherwise; setting "auto" restores the default.
- Branding (logo, icon, brand colour, with live preview in Branding settings) is account-wide. No font, margin or spacing controls documented. Customer-language list excludes Arabic and Hebrew. Finalized invoices keep the business name saved at finalization; later changes only affect drafts.

### Green Invoice / Morning (Israel)
- VERIFIED: https://www.greeninvoice.co.il/help-center/set-logo-and-signature/
- Where: ניהול שוטף > הגדרות מסמכים > עיצוב מסמכים. Logo (SVG/PNG/JPEG/GIF, 20 MB; transparent PNG/SVG recommended) and signature; a sample document is shown on the left side while editing; אישור then שמירה. Page covers no fonts, margins, paper or issued-document behaviour. Marketing pages mention choosing a design template. No margin or font-size help page found. iCount, Rivhit/EZcount, Invoice4U: NOT FOUND (searches returned nothing relevant).

### FreshBooks
- NOT FOUND for fonts, margins or sizes; only a generic settings-menu page.

## Content and wording ar/he/en

Labels seen on live pages: Qoyod "إعدادات الطباعة"، "مسافة الترويسة العليا"، "مسافة الهامش السفلي"، "مقاس الصفحة" (as given in the search summary of its page-size page)، "اختر احجام الخطوط"; Wafeq "Headings Font Size / Text Font Size"; Zoho "Template Properties", "Margins", "PDF Font", "Font Size"; Stripe "PDF page size"; Green Invoice "עיצוב מסמכים". No vendor uses preset names for heading scale; "Compact / Standard / Formal" is ours. Hebrew vendor wording for margins/fonts was not found on a live page; the Hebrew below is proposed, using standard Word-Hebrew terms (שוליים, גופן, גודל גופן, מרווח שורות, גודל עמוד).

Proposed wording (for copywriter pass, not final):

| English | Arabic (proposed) | Hebrew (proposed) |
|---|---|---|
| Page and font | الصفحة والخط | עמוד וגופן |
| Page size | حجم الصفحة | גודל עמוד |
| A4 / Letter | A4 / Letter | A4 / Letter |
| Margins | الهوامش | שוליים |
| Top / Bottom | أعلى / أسفل | עליון / תחתון |
| Start / End (RTL aware) | البداية / النهاية | התחלה / סוף |
| Right / Left (physical) | يمين / يسار | ימין / שמאל |
| Body font | خط النص | גופן גוף הטקסט |
| Heading font | خط العناوين | גופן כותרות |
| Font size | حجم الخط | גודל גופן |
| Line spacing | تباعد الأسطر | מרווח שורות |
| Heading size | حجم العناوين | גודל כותרות |
| Compact / Standard / Formal | مدمج / قياسي / رسمي | קומפקטי / רגיל / רשמי |
| Reset to default | إعادة الضبط | איפוס לברירת מחדל |
| cm / pt | سم / pt | ס"מ / pt |

Notes: Qoyod uses "هامش"/"مسافة" (distance) rather than "الأعلى" alone. For a letterhead user, "الأعلى" with a cm hint is enough. On RTL, physical left/right margins on a page do not flip when printed (paper is paper), so labelling by start/end can confuse someone matching a letterhead; recommendation: label physical sides "يمين/يسار" and "أعلى/أسفل" (matches the ruler-in-Word habit and the 2.5/2.5/2.0/2.0 default order), and if the editor mirrors for an LTR English document, keep the labels tied to the page, not the text direction. Decide this with the preview showing the sides labelled.

## Steal / avoid

Steal
1. Live preview with the customer's own sample (Green Invoice: sample document beside the form; Wafeq Preview with real data). Use the business's real letterhead (logo, name, a sample line) as sample data.
2. Page size as a short two-choice control with a documented default (Stripe: A4/Letter only, "auto" fallback). Our A4/Letter matches.
3. Separate heading size and text size (Wafeq) and a single preset for headings (our Compact/Standard/Formal) so nobody sets six numbers.
4. Margins as four numeric fields with units on the field (Zoho Inventory's four margins; Qoyod's numeric distances), plus a visible letterhead use case (QuickBooks "use letterhead", Wafeq's letterhead roadmap item). Offer a small row of quick presets (default / large top for letterhead) as a convenience.
5. Font picker that shows script support per font (Zoho's language pop-up). Hide or flag fonts without Arabic or Hebrew glyphs.

Avoid
1. Setting that only affects drafts versus issued docs (Stripe: finalized invoices keep what they had). State clearly in the editor whether re-sending an old document uses the new layout; do not leave it unsaid as Zoho and Qoyod do.
2. Designer preview that differs from print (Qoyod's own guide warns of this). Preview must use the same engine as the PDF.
3. A tiny font list with silent fallbacks (Xero: fonts reverting to Times New Roman, "limited atm"; QuickBooks four families). Never fall back silently for Arabic/Hebrew glyphs.
4. A single "Font Size" that scales everything including the amount due (Zoho) or no control at all for the total/heading (Xero complaints). Heading scale presets solve this.
5. Margin controls that only exist per template or in a hidden print dialog (QuickBooks "Edit printer settings", Qoyod's split between global margins and per-template page size). Keep everything in one place and one scope (business-wide, as Epic MUT-2105 specifies), and offer a reset (absent in Zoho, Qoyod).

## Sources
- Zoho Invoice template settings (VERIFIED): https://www.zoho.com/us/invoice/help/settings/templates.md
- Zoho PDF font (VERIFIED): https://www.zoho.com/us/invoice/kb/templates/pdf-font.md
- Zoho Inventory customize invoice (SEARCH-ONLY): https://help.zoho.com/portal/en/kb/commerce/user-guide/settings/store-settings/articles/customize-invoice
- Qoyod design guide (VERIFIED): https://www.qoyod.com/knowledge-base/طريقة-تصميم-فاتورة-المبيعات-من/
- Qoyod multiple print templates (SEARCH-ONLY): https://www.qoyod.com/releases/multiple-print-templates-business-documents/
- Wafeq advanced designer (VERIFIED product update): https://www.wafeq.com/en-eg/product-updates/product-update-advanced-document-templates-designer
- Wafeq help (SEARCH-ONLY, 403): https://help.wafeq.com/hc/en-ae/articles/26042606317596
- Wafeq roadmap (SEARCH-ONLY): https://roadmap.wafeq.com/feature-requests/p/customization-of-invoicesquotesposbillscredit-notesdebit-notes
- Daftra (VERIFIED, thin): https://docs.daftra.com/en/?p=5264
- QuickBooks font answer (VERIFIED): https://quickbooks.intuit.com/learn-support/en-us/reports-and-accounting/how-do-i-increase-the-font-size-on-my-estimates-and-invoices/00/1343599
- QuickBooks margin answer (VERIFIED, 2019): https://quickbooks.intuit.com/learn-support/en-uk/transactions/hi-does-anyone-know-how-to-change-the-margin-size-on-invoices/00/254258
- QuickBooks community complaint (SEARCH-ONLY): https://quickbooks.intuit.com/community/manage-your-account-104/are-the-qb-online-developers-user-friendly-it-seems-not-as-i-am-unable-to-adjust-my-margins-to-my-liking-as-i-could-with-desktop-182147
- Xero ideas thread (VERIFIED): https://productideas.xero.com/forums/967115-invoices-quotes/suggestions/46226353-invoice-branding-more-customisation-and-font-opt
- Stripe customize invoices (VERIFIED): https://docs.stripe.com/invoicing/customize
- Green Invoice / Morning logo and design (VERIFIED): https://www.greeninvoice.co.il/help-center/set-logo-and-signature/
