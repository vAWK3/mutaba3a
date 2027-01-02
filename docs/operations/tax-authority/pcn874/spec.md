# PCN874 (detailed VAT report): field table

MUT-1323. Source: the Tax Authority's circular to software houses, "Update: Deployment for PCN874 File Generation based
on PC874 file structure" (English, 7 pages, saved here as `IncomeTax_IncomeTaxSoftwareHousesInfo_874-eng.pdf`, from
gov.il `generalpage/tax-vat-online-invoice-reporting`). Appendix A is the record layout, Appendix C the values per entry
type. Every width in `server/src/jurisdictions/il/pcn874/layout.ts` cites a field number below (H = header, T =
transaction, X = closing; numbers are the row order in Appendix A).

File: `PCN874.TXT`, fixed width, ASCII only (digits, `+`/`-`, the entry-type letters), one record per line, CRLF.
Numeric fields are right-aligned and zero-padded (§2 "add preliminary zeros"). Amounts are whole shekels, rounded to the
nearest shekel (Appendix A, transaction rows 6 and 8). In a `+/-` field a zero amount takes `+` (Appendix A remarks).

## Header (O), 131 characters

| # | Field | Width | Notes |
|---|---|---|---|
| H1 | Entry type | A1 | `O` |
| H2 | Dealer's VAT number | N9 | |
| H3 | Report month | N6 | YYYYMM; a bimonthly period is reported under its first month (see "Open points") |
| H4 | Report type | N1 | `1` |
| H5 | File generation date | N8 | YYYYMMDD (the table's "Yyyymm form" is a typo: the width is 8) |
| H6, H7 | Taxable sales before VAT | ±, N11 | sum of the S/L/M/Y/I lines with VAT |
| H8, H9 | VAT on taxable sales | ±, N9 | |
| H10, H11 | Sales at a different rate | ±, N11 | `+` and zeros (future use) |
| H12, H13 | VAT on sales at a different rate | ±, N9 | `+` and zeros (future use) |
| H14 | Number of sales records | N9 | taxable and zero/exempt |
| H15, H16 | Zero-rated and exempt sales | ±, N11 | sum of the sales lines without VAT |
| H17, H18 | VAT on "other" inputs | ±, N9 | |
| H19, H20 | VAT on equipment (capital) inputs | ±, N9 | MTB3A records no capital flag: `+` and zeros |
| H21 | Number of input records | N9 | |
| H22, H23 | VAT to pay (+) or receive (-) | ±, N11 | H9 − H18 − H20 |

## Transaction, 60 characters

| # | Field | Width | Notes |
|---|---|---|---|
| T1 | Entry type | A1 | table below |
| T2 | Counter party's VAT number | N9 | the customer (sales) or the supplier (inputs); zeros for L |
| T3 | Invoice date | N8 | YYYYMMDD |
| T4 | Reference group | A4 | `0000` |
| T5 | Reference number | N9 | first 9 positions from the right |
| T6 | VAT in the invoice / VAT allowed | N9 | whole shekels, always positive |
| T7 | Sign | A1 | `-` for a credit (from the customer's or the supplier's side), else `+` |
| T8 | Total before VAT | N10 | whole shekels, always positive |
| T9 | Allocation number | N9 | the "space for future data" Sha'am allocates; the last 9 digits of the invoice's allocation number, given at issue or added afterwards (MUT-2799), zeros when none |

Entry types used: `S` sale to an identified customer, `L` sale to an unidentified (private) customer, `T` input from an
Israeli supplier. Not produced yet (MTB3A has no data for them): `M`, `Y`, `I` sales; `K`, `R`, `P`, `H`, `C` inputs.

## Closing (X), 10 characters

| # | Field | Width |
|---|---|---|
| X1 | Entry type | A1 `X` |
| X2 | Submitter's VAT number | N9 |

## How MTB3A fills it

- Sales: issued tax invoices (305), invoice-receipts (320) and credit notes (330, sign `-`) dated in the period. Receipts
  (400) and payment requests (300) never appear. Customer tax id of nine digits → `S`, else `L` with zeros, one line per
  document (Appendix C allows the number of the invoice in the reference field instead of an aggregate).
- A number added after issuing (MUT-2799): where the document prints no customer tax id, that line takes the customer card's (`S`).
- A period already submitted and downloaded again after a number was added differs on that line. MTB3A makes no reversing lines for a correction (the circular's last page); see the accountant questions.
- A client abroad (a country other than IL on the document) is `L` with zeros: their number is never written as an Israeli one (MUT-2874).
- A document in a foreign currency is written in the shekel figures frozen on it at issue (`legalAmountsOf`), never at a rate read at download time. One with no shekel figures stops the whole file (MUT-2870).
- Inputs: approved expenses dated in the period, in ILS, with VAT above zero, as `T`. The counter party is the vendor's
  registration number. An expense without one is left out and counted (not deductible without it). The supplier's
  invoice number isn't recorded in MTB3A, so T5 is zeros (Appendix C note F allows zeros when unknown).
- A supplier whose country is set and isn't IL is never a `T` line: the expense is left out and counted with those without a number (MUT-2890). A supplier with no country is written as before.
- Rounding: each line's VAT and net are rounded from the stored agorot to whole shekels (half up); the header sums the
  rounded lines, so the header always equals the lines.

## Open points (checked by the Tax Authority's checker, not by us)

- Bimonthly report month (H3): the first month of the period. The circular doesn't say; change `reportMonth` in
  `export.ts` if the checker refuses it.
- Allocation number placement (T9): the circular names the field "reference number to be allocated by Sha'am"; vendors
  (Hashavshevet's 874 guidance) write the last 9 digits of the allocation number there.
- The checker (Sha'am's simulator) result goes next to the fixture as `checker-result-<date>.*`. Until it passes,
  `VAT_DETAILED_REPORT` stays off in production.
