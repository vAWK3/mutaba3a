# Delivery note (תעודת משלוח): the Israeli rules (epic-ops planner research, 2026-12-17)

Feeds MUT-2143 (server), MUT-2171/2172 (portal, phone), MUT-2173 (tax invoice from delivery notes), MUT-2174 (return note, parked). The accountant's review is recorded on MUT-2148. VERIFIED = read in the primary text; NOT VERIFIED = to check.

## Codes (uniform file)
- VERIFIED: 200 תעודת משלוח, 210 תעודת החזרה; also 100 הזמנה, 300, 305. "תעודות משלוח ותעודות החזרה מנוהלות בתוכנה, אך אין בהן ציון סכומים": amounts are 0. Records C100 (header), D110 (lines). Source: Tax Authority, "פלטים לאימות נתונים" (01.08.2019), https://www.gov.il/BlobFolder/generalpage/construction-single-format-generation-module/he/Guides_IncomeTax_Construction-single-format-generation-module-2019.pdf
- NOT VERIFIED: 205 (agent delivery note) and fields 1256/1257 (base document). Check the current "הוראות להפקת קבצים במבנה אחיד" (1.31).

## What a delivery note must carry (Income Tax bookkeeping directives 1973, https://www.nevo.co.il/law_html/Law01/255_179.htm)
- s.8, VERIFIED: one for every shipment of stock goods out of the business, sold or not, unless an invoice is issued at that time. Fields: the taxpayer's name and number; date of shipment; customer name and address (address not needed if known); description of goods (Annex C items: also maker and serial number); unit of measure and quantity; signature of the taxpayer or someone for him. **No price, no VAT.** Goods not yet sold: a separate consecutive series (out of v1).
- The recipient's signature is practice, not law (Morning, Slate).
- s.18, VERIFIED: numbers don't repeat within a tax year; a computerised system must produce a copy marked "העתק"; cancelled documents keep their copy.
- s.17(a), VERIFIED: issued close to the act (at dispatch).
- "Not a tax invoice" printed on it: our choice, no legal text found.

## Allocation number
- VAT Law s.47(a)(2)-(4): tax invoices only. No allocation number on delivery or return notes (inference, no contrary text).

## Invoice after delivery notes (MUT-2173)
- VAT Law s.46(a), VERIFIED: an invoice within 14 days of the tax point.
- Directives s.17(a)(1): a delivery note may be the first record of a sale if the invoice follows by the s.46 deadline.
- Directives s.9(a), VERIFIED: one invoice may cover several sales to one customer; it states each delivery note's number and date.
- Tax Authority circular 30.5.2012 (חשבונית מס מרכזת), VERIFIED: one tax invoice per customer per month listing the month's delivery notes, issued by the last day of that month, in that month's VAT report, used consistently for that customer. "By the 15th of next month" is not supported (the 15th is the VAT filing date). https://cdn-media.web-view.net/i/fzdfa2dp2u/nihul_sfarim.pdf

## Farmers (the pilot)
- Addendum 12, VERIFIED: farmers keep delivery notes at every turnover tier; agricultural produce includes בקר, צאן, עופות. The carrier gets the copy and the farmer marks the exit time. A marketer issuing the note writes the farmer's name, address and number. https://www.pwc.com/il/he/tax-beyond/assets/nihol_sfarim.pdf

## Who must keep them
- Directives s.8: any dealer or manufacturer shipping stock. VAT Regulation 26 (https://www.btl.gov.il/Laws1/02_0022_100000.pdf): goods may travel without a note when the seller is neither maker nor wholesaler, the goods are exempt or zero-rated, or the directives don't require one. VAT Law s.129: an invoice or delivery note with goods moved by vehicle.

## Return note
- Not in the directives; only uniform-file code 210. Returns after invoicing are credited with a credit note. Parked (MUT-2174).

## For the accountant (with Q3)
1. Order delivery note → tax invoice → receipt, and one tax invoice for several notes (monthly summary) for this pilot?
2. Does adding code 200 need the software registration updated (MUT-567)?
3. Return notes needed, or is cancelling the note enough?
4. Is the pilot's sale VAT-exempt or zero-rated in any case (Regulation 26)?
