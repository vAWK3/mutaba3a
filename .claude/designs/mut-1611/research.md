# MUT-1611 research: issued documents that look professional

2026-12-10, epic-ops planner. Sources:
- `spike.md` (MUT-1612): the current styles rendered in Hebrew and Arabic, with 13 ranked gaps.
- `competitors.md`: per-app notes, with links and verified/snippet/inferred marks.
- The code at mac-main e6614ea1a.

## The person's life

There are two readers.

**1. The business (the issuer).** A freelancer or a small firm in the Galilee, the Triangle, Jerusalem or Haifa: a designer, a contractor, a clinic, an accountant's client. They set the letterhead up once, usually on the desktop portal and sometimes in the portal on a phone. After that they issue documents from the portal or the phone without thinking about the look again. They decide whether the product looks serious in the first minutes of a demo or a trial, and the complaint that started this epic came from exactly that moment.

What they use today instead:
- Green Invoice / Morning or iCount, whose documents look "finished".
- A Word template with their logo.
- A printed receipt book (פנקס קבלות) that they stamp and sign by hand.

The stamp and the handwritten signature are part of how a document "counts" in many Arab and Israeli small businesses. That is my inference, to be confirmed by Basel or a native reviewer.

**2. The customer's client (the reader).** This is a bakery owner, a company's bookkeeper, or a government supplier desk. They read the document as a PDF attachment on WhatsApp or by email, often on a phone, and sometimes print it to file or to sign. Within seconds they need to find:
- who sent it
- what the document is (a tax invoice, a receipt)
- its number and date
- how much and by when
- how to pay

A bookkeeper also needs the VAT and ID numbers and the allocation number (מספר הקצאה). Some suppliers' desks want a signature or a stamp before they pay.

## Current state (from the spike)

- **No colour.** The three styles are monochrome by rule: ADR-261 / MUT-640 AC3, "black or blue ink only", enforced in `gate.test.ts:120`.
- **Weak structure and alignment bugs.** The tables are unstyled. Number-column headers are misaligned in RTL. Transfer values sit 15 cm from their labels. The title and number are split apart. In Minimal, the logo overlaps the title.
- **No signature.** Nothing visible marks one: the digital signature is an invisible PAdES field (ADR-265, `sign/pdf.ts:47`, a zero-size rect). There is no signature line.
- **Modern and Minimal drop the business's contact details.** Minimal reduces the business to one 8 pt line.
- **The letterhead preview is an HTML mock**, not the PDF (ADR-263 item 6, `src/hosted/pages/invoicing/Letterhead.tsx`). It cannot "match the PDF" except by hand-kept CSS.
- **No setting for brand colour, signature image or stamp.**

## Similar apps

Marks: [V] verified on a live page, [S] from a search snippet only, [I] inferred.

- **Morning / Green Invoice (IL).** A logo, plus a signature that is drawn or uploaded, with a sample document beside the settings [V]. A digital signature prints automatically on every document [S].
- **iCount (IL).** One logo (JPG only, distorts at other sizes), with alignment [V]. A digital signature is added automatically with no options [V]. Changes apply only to documents not yet issued, the same snapshot rule as ours [V].
- **Invoice4u (IL).** Templates in several fixed colours, with no custom colour. A scanned signature image (max 250×250). The sample is visible only after saving [V].
- **Zoho Invoice.** Colour, font, logo size and header/footer per element. A signature image plus a name. Columns can be shown, hidden or renamed. The preview is a separate screen [V].
- **FreshBooks.** Three layouts that differ in structure (Simple, Modern with a full-width banner, Classic), plus one accent colour with five presets or a custom colour [V].
- **Stripe invoices.** An account-wide logo and brand colour, a footer block for registration text, and up to 4 custom header fields [V].
- **Xero.** Users complain the PDF differs from the preview [S]. This is the trap to avoid.
- **QuickBooks.** Font and colour on one template [V].

## Content and conventions (IL, RTL)

- **The tax invoice's legal content** (kolzchut, gov.il):
  - the title «חשבונית מס»
  - «עוסק מורשה» and its number
  - «מקור» on the original only
  - the combined «חשבונית מס/קבלה»
  - Our D-PDF1 already keeps the Hebrew legal title on Arabic and English documents.
- **Numbers and dates.** Latin digits and DD/MM/YYYY in all three languages (D-PDF4). ₪ goes after the number in Hebrew and Arabic.
- **Column order mirrors in RTL.** # · description · quantity · price · amount, starting from the right.
- **Signatures in practice.** A handwritten signature line, often with «חתימה וחותמת» / «التوقيع والختم» (signature and stamp), at the bottom of the document, at the start side in RTL [I].
- **The thank-you line** is a free note the business writes. We already have `notes` and `footerNote`.

## Steal / avoid

| Take | From |
|---|---|
| The preview *is* the PDF: render it with the same code, so preview and print can never drift | Xero's complaint is the lesson; Morning's sample beside the settings is the shape |
| Three styles that differ in structure, plus one accent colour from a short preset list (no free colour wheel at first) | FreshBooks |
| A digital signature that marks itself on every document automatically, plus an optional signature image and a line to sign by hand | Morning, iCount |
| A footer band for the registration and contact details | Stripe |
| Optional fields print only when filled; empty ones leave no gaps | Zoho (show/hide), Stripe (custom fields) |

| Avoid | From |
|---|---|
| Logo rules that distort the logo (one fixed size, JPG only) | iCount |
| Save first, then see the sample | Invoice4u |
| A separate preview screen away from the controls | Zoho |
| Per-element colour and font pickers: too many decisions, conflicts with "fewest decisions" | Zoho, QuickBooks |

## What this means for the plan

1. **Colour becomes part of the style.** Each style has its own default accent, and the business may pick one accent from a short preset list. Text stays near-black for legibility and print. This overrides ADR-261's "black or blue ink only" and needs a new ADR. The BLUE ink maps to the blue accent.
2. **One heading block**: the title and number together, the original/copy tag beside them. Plus a filled table header, aligned number columns, a totals panel, a transfer panel, and a footer band with the business's details in every style.
3. **A signature area in every style:**
   - a visible digital-signature mark (the date and "signed digitally by MTB3A for <business>"), matching the PAdES signature already applied
   - an optional signature image the business uploads
   - an optional line to sign by hand, with «חתימה» / «التوقيع»
4. **The letterhead preview renders the real PDF** (a draft over sample data with the unsaved settings, shown through `pdfjs-dist`, which the portal already ships), instead of the HTML mock.
5. **Bidi punctuation fix** in `fontRuns` / the text kit.
