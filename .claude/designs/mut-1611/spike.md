# MUT-1612 spike: what makes the issued documents look basic

2026-12-10, epic-ops planner. The current three styles (`server/src/issuing/pdf/styles.ts` at mac-main e6614ea1a) were rendered in Hebrew and Arabic from a realistic tax invoice: a design studio in Nazareth billing a Haifa bakery, four lines, VAT 18%, a due date, an allocation number, the contact line «לידי / لعناية» (MUT-1621), bank transfer details (MUT-1607), a note, with and without a logo. The script is `spike/render-current.mts`. The strips are `spike/he-row-s.png` and `spike/ar-row-s.png`, in the order Professional, Modern, Minimal. The data is invented; no customer data was used.

## Ranked gaps

Each gap lists the styles it affects (P = Professional, Mo = Modern, Mi = Minimal) and what a customer's own client expects to see instead.

| # | Gap | Styles | What a reader expects |
|---|---|---|---|
| 1 | **Nothing on the page has colour.** Only black or blue ink is allowed (MUT-640 AC3, enforced by the colour assertion in `gate.test.ts`). The logo is the only colour on the page. | all | One accent colour taken from the business or the style: a header band or rule, the table header, the total. |
| 2 | **The table has no visual structure.** Header cells have no fill. Professional draws a full black grid that looks like a spreadsheet. Modern and Minimal use hairlines only. Rows have no zebra striping. | all | A filled header row, light row separators or zebra stripes, and enough padding. |
| 3 | **Column headers and values don't line up in RTL.** The quantity, price and amount headers sit at one edge of their column and the numbers at the other. In Hebrew and Arabic the headers are right-aligned and the values left-aligned. | all | Each number column aligns its header and its values on the same edge. |
| 4 | **Transfer details are split apart.** Values such as the branch (614) and account number are printed at the far opposite edge of the page, 15 cm from their labels (`pair()` with a `*` column). The bank name and holder are placed differently again. | all | A compact labelled block, inside a box or panel, with each value next to its label. |
| 5 | **The document title and number don't read as one heading.** Professional prints «חשבונית מס מס׳» on one line and the number alone on the next line in a different font. Modern puts the label «מס׳» after the number. Minimal stacks a 15 pt title, a number and a tiny mark. | all | One heading, «חשבונית מס 1042», prominent, near the top, with the original/copy mark next to it. |
| 6 | **In Minimal, the logo overlaps the title.** Arabic and Hebrew: «فاتورة ضريبية» runs into the logo. | Mi | Fix the layout bug regardless of direction. |
| 7 | **The bottom half of the page is empty, with no closing.** There's no signature, no place to sign, and the footer is a single "Issued with MTB3A" line in 8 pt. | all | A signature area (digital signature mark and a line to sign by hand), plus a footer band with the business's contact details. |
| 8 | **The original/copy mark looks like an empty form field.** It is a bordered box at the far edge (P, Mo) or plain 8 pt text (Mi). | P, Mo, Mi | A small filled tag («מקור» / «أصل») next to the title. |
| 9 | **Business details are incomplete or hard to read.** Modern leaves out phone, email and website altogether (`partiesStack` gets no contact). Minimal reduces the business to one 8 pt line at the bottom. | Mo, Mi | The business's name, ID, address and contact details as a clear "from" block or letterhead in every style. |
| 10 | **Bidi slips in mixed text.** An en dash followed by a comma («לוגו –, צבעים») moves position in Hebrew. In Arabic, «7، حيفا» prints as «.7 حيفا». Both are neutral punctuation next to a run of digits or Latin text. | all | Punctuation stays where it was typed (a `fontRuns`/bidi fix, MUT-1614). |
| 11 | **The three styles are not clearly different.** They differ in font and in where the boxes sit, not in character. Side by side, Modern and Minimal read as the same document. | all | Three distinct identities: classic letterhead, bold colour band, airy minimal. |
| 12 | **Totals are weak.** The grand total is bold text over a rule. It has no panel or fill, and the line amounts carry no currency sign, so the currency appears only in the totals. | all | The grand total in a highlighted panel, with the currency sign on the total (line amounts can stay bare under a "₪" column header). |
| 13 | **Professional's serif type reads as old-fashioned.** Frank Ruhl for Hebrew and Thmanyah Serif for Arabic, with old-style digits, at 10 pt across the whole table. | P | Serif for the headings only; numbers in a lining, tabular face. |

## Constraints the redesign must keep

- **D-PDF5.** In pdfmake-rtl, right-to-left text holds to its start edge, so an end-aligned RTL block drifts. Business details stay at the start side and the logo at the end side, unless a layout puts RTL text in its own fixed-width column.
- **D-PDF6.** Arabic is Thmanyah in every style. Other Arabic faces failed the extraction gate.
- **The three-script gate** (`gate.test.ts`) must keep passing: zero `.notdef` glyphs, every word extractable, RTL reading order. Its assertion that only the ink colour appears is replaced (see ADR in the plan).
- **MUT-1621.** The «לידי / لعناية / Attn» contact line stays under the customer's name.
- **MUT-1607.** The transfer block for tax invoices and payment requests stays unbreakable.
- **MUT-1443** (cheques, in progress). Leave a row in the payment block for cheque number, bank, branch, account and maturity date.
- **MUT-662.** The payment request's framed notice sits under the header.
- **MUT-641.** Signing: every issued PDF is signed digitally (PAdES). A visible mark is new.
- **Snapshots.** A document prints in the style it was issued in (its `style`/`ink`/colour snapshot), never in the profile's current style.

## Usage

No PostHog event covers the letterhead or style choice today (`docs/analytics/events.json`). The only real user is Basel; payers are not live yet (memory, 2026-11-29). There is no usage to weigh, so the complaint from the demo is the evidence.
