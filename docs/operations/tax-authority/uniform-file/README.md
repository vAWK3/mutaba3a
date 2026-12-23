# Uniform file (מבנה אחיד 1.31): the simulator check for the registration (MUT-569 → MUT-567)

The Instruction 36 registration (MUT-567) declares MTB3A's uniform-file module, version 1.31, and attaches the result
file from the Tax Authority's simulator. This folder holds what you upload and, once you've run it, what you save.

## What's here

| Path | What it is |
|---|---|
| `fixture/INI.TXT` | the file's summary record (A000) and counts, ISO-8859-8 |
| `fixture/BKMVDATA.TXT` | 5,538 records: A100, 839 documents (C100) of every type (300, 305, 320, 330, 400), 1,407 lines (D110), 331 payments (D120), 1,650 journal lines (B100), 16 accounts (B110), 1,293 items (M100), Z900. 1805 KB. Double entry, cash basis (MUT-1156). |
| `fixture/OPENFRMT-fixture.zip` | the same export as the portal downloads it (OPENFRMT folder + report) |
| `fixture/report.html` | the summary MTB3A prints after producing the file |
| `simulator-report-<date>.*` | **you add this:** the simulator's result file |

The fixture is a made-up business, "סטודיו לדוגמה בע״מ", VAT 515151512, with a year of documents. Its software house (A000 1009/1010) is made-up test data (517108775 is Narabnd Studio Ltd's number from before the 2026-12-08 decision; Narabnd is no longer the software house), passed in through config. It covers:

- customers and lines in Hebrew, Arabic and English (Arabic is written in Hebrew letters, decision D2);
- discounts, VAT-inclusive prices and exempt lines;
- cash and bank payments, and receipts with no customer;
- credit notes;
- payment requests (300), half of them paid later by an invoice-receipt that refers to them (MUT-662).

To make it again:

```bash
cd server && UNIFORM_FILE_FIXTURE_OUT="$PWD/../docs/operations/tax-authority/uniform-file/fixture" SOFTWARE_HOUSE_VAT_ID=517108775 SOFTWARE_HOUSE_NAME='נאראבנד סטודיו בע"מ' npx vitest run src/__tests__/uniform-file-fixture.test.ts
```

Add `UNIFORM_FILE_REGISTRATION_NUMBER=<8 digits>` once MUT-567 issues the certificate.

## Run the simulator (you, about 5 minutes)

1. Open https://www.misim.gov.il/TmbakmmsmlNew/frmCheckFiles.aspx (from gov.il › "סימולטור לבדיקת קובץ במבנה אחיד לרישום תוכנה במס הכנסה" › למעבר לסימולטור).
2. In **סט תוים**, choose **Windows (ANSI) ISO-8859-8-I**.
3. In **INI.TXT**, choose `fixture/INI.TXT`. In **BKMVDATA.TXT**, choose `fixture/BKMVDATA.TXT`. Use the plain `.TXT` files, not the zip.
4. Press the check button and wait for the result.
5. Save the file the simulator produces here as `simulator-report-YYYY-MM-DD.<ext>`, using its own extension. That's the file MUT-567 attaches.
6. If it reports errors, send the screen or the file to the MUT-569 session. The fix and a new fixture go in the same ticket.

## Before the real registration

- **The registration number (A000 1006)** is `00000000` in the fixture. Set `UNIFORM_FILE_REGISTRATION_NUMBER` once MUT-567 issues the certificate.
- **The software house (A000 1009/1010)** is the registering owner, Basel Sader personally (MUT-700): in production once `production.tfvars` sets `software_house_vat_id` (his ID number) and `software_house_name` (`production.tfvars` still carries Narabnd's values and must change, MUT-1885); the fixture and tests keep the old made-up value. See `docs/operations/before-release.md`.
- **Simulator re-run, 2026-12-03 12:30 (receipt 031220261230):** every check passes (structure, BKMVDATA, completeness, totals) except A000 1006, the registration number, which only the registration gives. Screens: `simulator-report-2026-12-03-*.png`.
- **Simulator, 2026-12-03 (receipt 031220261216):** לקוי with three errors: no B110, no M100 (fixed in MUT-1155: B110 per customer, M100 per item with D110 1259 pointing to it) and A000 1006 zero (needs the registration number, or the Tax Authority's word on testing before one exists).
- **MUT-1156 (ADR-422):** the file now carries the B100 journal (double entry, cash basis), B110 balances and the trial balance in `report.html`.
- **Simulator run, 2026-12-04 01:10 (receipt 041220260110), on the B100 fixture:** every record count matches (B100 1,650, B110 16, M100 1,293; 5,538 records), completeness and totals checks pass; the only error is A000 1006, the registration number. Screens: `simulator-report-2026-12-04-*.png`.
- **Open questions for the accountant** are in the MUT-567 and MUT-1156 tickets: account codes (1405), form 6111 codes (1417), opening balances and the 1 January reset, foreign-currency expenses, undocumented income, one expense-payments account or one per supplier, what 1419 carries for a customer with no tax number, and whether Arabic written in Hebrew letters is acceptable (D2).

## From the stored books (MUT-1289)

`fixture-ledger/` is a year of the same kind of business with its books open: B100 is the journal as posted (accrual basis), B110 the
chart of accounts with form 6111 codes in 1417, one row per customer. **Not yet checked in the simulator.** Check it before
`general_ledger` goes on in production: same steps as above, with the two files of that folder. To make it again:

```bash
cd server && UNIFORM_FILE_FIXTURE_OUT="$PWD/../docs/operations/tax-authority/uniform-file/fixture-ledger" SOFTWARE_HOUSE_VAT_ID=517108775 SOFTWARE_HOUSE_NAME='נאראבנד סטודיו בע"מ' npx vitest run src/__tests__/uniform-file-ledger.test.ts
```

## Foreign currency and export (MUT-1867, MUT-667/MUT-1866)

`fixture-fx/` holds a small month (2026-11) of the same sample business with: an ILS tax invoice, a USD tax invoice to an
Israeli dealer (₪7,402 at 3.701, with an allocation number), a USD zero-rated export to a client in Germany, a JOD
invoice-receipt and a JOD receipt to a client in Jordan, and an ILS cash receipt. Every amount field holds shekels (the
document's frozen figures); C100 1217/1218 hold the document's own total and its ISO code, 1212/1213 a client abroad's
country. **1217/1218 and 1212/1213 are written from the field list in `layout.ts`; their meaning is not yet checked
against the official 1.31 PDF: the simulator run is the proof.**

C100 carries no allocation number: spec 1.31 has no field for it (1233 is the producing user, 1234 the linking field, 1235 reserved), and the 3.2026 addendum adds the API upload only. The number goes to the Tax Authority through the allocation API and the PCN874 VAT file (MUT-1925).

To make it again:

```bash
cd server && UNIFORM_FILE_FIXTURE_FX_OUT="$PWD/../docs/operations/tax-authority/uniform-file/fixture-fx" SOFTWARE_HOUSE_VAT_ID=517108775 SOFTWARE_HOUSE_NAME='נאראבנד סטודיו בע"מ' npx vitest run src/__tests__/uniform-file-fixture-fx.test.ts
```

Run the simulator as above with `fixture-fx/INI.TXT` and `fixture-fx/BKMVDATA.TXT`, and save its result here as
`simulator-report-fx-YYYY-MM-DD.<ext>`.


## Withholding tax (MUT-1322, ADR-705)

`fixture-withholding/` holds a small month (2026-11) of the same sample business with withholding tax (ניכוי במקור): a
₪10,000 tax invoice paid by a receipt of ₪9,500 by bank with ₪500 withheld (5%), an invoice-receipt of ₪2,360 with 10%
withheld (paid in cash and by bank), a USD invoice-receipt with 5% withheld, and a plain cash receipt.

- **C100 1224** (סכום הניכוי במקור) holds what was withheld, in shekels; **1223** stays the document's total.
- **D120** lists the money (9,500 by bank for the receipt) and then **the withholding as a line of its own**, 1306 = 9
  (אחר, "other": the 1.31 payment-means table has no code for ניכוי במקור), 1312 = what was withheld (500), 1311 the
  date of the last money line. The D120 lines of a 320 or 400 therefore add up to its 1223 (MUT-2306, ADR-713).
- **B100**: the withheld part is debited to **WHTREC "ניכוי במקור מלקוחות"** (trial-balance group 130 "מקדמות וניכויים")
  beside the money; the credit side is the document's total as before. The account key and group are the documented
  default until the accountant confirms them (MUT-2306).

To make it again:

```bash
cd server && UNIFORM_FILE_FIXTURE_WHT_OUT="$PWD/../docs/operations/tax-authority/uniform-file/fixture-withholding" SOFTWARE_HOUSE_VAT_ID=517108775 SOFTWARE_HOUSE_NAME='נאראבנד סטודיו בע"מ' npx vitest run src/__tests__/uniform-file-fixture-withholding.test.ts
```

Run the simulator as above with `fixture-withholding/INI.TXT` and `fixture-withholding/BKMVDATA.TXT`, and save its result
here as `simulator-report-withholding-YYYY-MM-DD.<ext>`.

### Simulator runs on this fixture (MUT-2306)

- **2026-12-19 18:56 (receipt 191220261856), D120 money only:** לקוי. Record counts match (C100 5, D110 3, D120 5,
  B100 17, B110 8, M100 3), BKMVDATA and completeness pass. Errors: fewer than 2,000 records (expected for a small
  fixture), A000 1006 zero (the registration number, MUT-567), and **בדיקת סיכומים: type 400 receipts, C100 1223 total
  10,350.00 against D120 1312 total 9,850.00, אין התאמה** (the 500 difference is the withholding; 1224 is not part of
  the check). Screens: `simulator-report-withholding-2026-12-19-{summary,totals,ini}.png`.
- **What the totals check compares** (seen on its screen, both runs): for 305 and 320 it sums C100 1219 (before
  discount) against D110 1267; **for 400 it sums C100 1223 against D120 1312**, and nothing else (1224 is not
  deducted). A 320 is never compared with its D120. So a receipt's D120 lines must add up to the receipt's total.
- **The fix (ADR-713):** the withholding is written as its own D120 line, 1306 = 9 (other), on every 320 and 400 that
  has one. It is true to the document: the receipt acknowledges the whole 10,000 settled, 9,500 in money and 500 by the
  withholding the client pays the Tax Authority for the business (the same way the printed receipt shows gross, withheld,
  net). 1224 still names the withholding; the B100 journal (Dr bank 9,500 + Dr WHTREC 500 / Cr customer 10,000) and the
  withholding report are unchanged, because they read the money lines and `withheldMinor`, not D120.
- **2026-12-19 19:04 (receipt 191220261904), with the withholding line:** בדיקת סיכומים **תקין**: 305 8,474.58 =
  8,474.58; 320 5,701.00 = 5,701.00; **400 10,350.00 (2 headers) = 10,350.00 (3 D120 lines)**. Record counts match
  (C100 5, D110 3, D120 8, B100 17, B110 8, M100 3; 46 records), BKMVDATA and completeness תקין. The only two errors are
  the expected ones: fewer than 2,000 records and A000 1006 zero. Screens:
  `simulator-report-withholding-2026-12-19-final-{summary,checks,totals,ini}.png`. (A run at 19:03, receipt
  191220261903, gave the same result; it was re-run once only to capture the totals screen.)
