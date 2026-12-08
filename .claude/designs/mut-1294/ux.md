# MUT-1295 · Invoices issued elsewhere · three alternatives

**Picked: B (Basel, 2026-12-05).** A and C are not picked. MUT-1297 keeps a copies address separate from the receipts address (C's single address is dropped).

Epic MUT-1294. Wireframes: `wireframes.html` in this folder (phone 390×844 and portal, Arabic and English, light and dark).
Decisions they follow (Basel, 2026-12-05): ways in are share/scan/upload one at a time, bulk, and email copies; nothing becomes income without review, bulk approve allowed; tax invoice → Owed, invoice-receipt/receipt → Owed paid in full; walk-in POS sales → one Received entry per day per currency; match first (open Owed, Received incl. bank-statement lines); profile switch "We issue invoices in another system"; Business profiles only.

## Sample data used on every screen

Business profile «متجر نور». To review, 8 items:

| # | Document | Client | Total | Read as | Suggested action |
|---|---|---|---|---|---|
| 1 | Tax invoice 3381 | شركة الريان | ₪ 4,680.00 | Owed, due 30 Jan | Attach to the open Owed entry (same client, same amount) |
| 2 | Invoice-receipt 3382 | مكتب حداد | ₪ 1,180.00 | Received | Attach to the Received from the bank statement, 3 Dec |
| 3 | Tax invoice 3383 | نجوم للتجارة (new) | ₪ 9,440.00 | Owed | Add as Owed, create the client |
| 4–6 | Receipts 7710–7712 | Walk-in | ₪ 120.00 · 85.50 · 240.00 | Received | Combine: daily total 3 Dec, ₪ 445.50 |
| 7 | Z report | — | ₪ 3,215.40 | Received | Daily total 2 Dec |
| 8 | Tax invoice 3381 (again) | شركة الريان | ₪ 4,680.00 | — | Duplicate: skip |
| 9 | Bill from בזק | to متجر نور | ₪ 212.40 | Bill to you | Move to Receipts |

## A · In what's already there

The inbox has no page of its own. It shows where the person already looks.
- **Portal:** Home's to-do column gets an «فواتير للمراجعة · N» group (like To review for receipts). Income gets an «من فواتير» button, and files can be dropped anywhere on Income. Review happens in a wide drawer (original | form). «راجِع الكل» opens the bulk table in a full-width drawer.
- **Phone:** the profile's Recent screen gets a lavender strip «فواتير للمراجعة · N». The capture (+) menu gets «فاتورة أصدرتُها». Sharing in uses the receipts flow («1 من N»). Bulk is the list's Select mode.
- **Switch and email:** invoicing setup opens with two choice cards (issue in MTB3A / issue in another system). Choosing "another system" shows the copies address under it.
- **Strength:** nothing new to learn, and it costs least to build. **Risk:** a business with 100+ invoices a month has no "place" for them.

## B · An Invoices page under Income

The inbox is a destination with the table as its main view.
- **Portal:** Income gets tabs «المستحق | الفواتير». The Invoices tab has a drop strip, To review / Registered / All, and the sheet-like table with a suggested action per row, filters and «اعتمِد المحدَّد». A row opens the single-review drawer. Walk-in rows of one day are already grouped into one "daily total" row that can be expanded. With the switch on, Invoices is the first tab and To issue is gone.
- **Phone:** an «الفواتير» screen in the profile (reached from the Recent strip and Income), with a segmented control, an add button (share/scan/pick) and Select mode. Review is a full-height sheet.
- **Switch and email:** a row in the profile's invoicing settings. The copies address sits at the top of the Invoices page as one row with Copy.
- **Strength:** it scales to POS volumes and month-end catch-up, and the bulk table is the default. **Risk:** one more place, and it's heavy for someone with 3 invoices a month.

## C · One door for every document

Receipts (expenses) and invoices (income) come in through the same door, and the reader sorts them using the seller check.
- **Portal:** Home's drop zone becomes «أفلِت المستندات». The To review desk lists both, with a chip «دخل» / «مصروف». The review drawer switches its form by kind. The bulk table has a Kind column.
- **Phone:** one capture and share flow. The Recent strip reads «للمراجعة · 11» with a split «8 دخل · 3 مصروف».
- **Switch and email:** onboarding asks «أين تُصدر فواتيرك؟» (MTB3A / another system / I don't issue invoices). **One** address for everything. This conflicts with MUT-1297, which specifies an address separate from the receipts address, so picking C means changing MUT-1297.
- **Strength:** the fewest decisions for the person, since "just send everything". **Risk:** a wrong sort puts income in expenses. The seller check has to be right, and the person can always flip the chip.

## Shared across all three

- Single review shows the original beside the form. Fields that were read are marked, and Owed/Received follows the document type but can be changed. The match comes first ("Attach to this entry"), then "Add as new". The client picker offers «أضف العميل «…»». A duplicate offers Attach / Register anyway. A bill to you offers Move to Receipts.
- Over the scan allowance: the add step says so and offers the plans (MUT-733).
- Minimal copy, Arabic first, right to left. Hebrew copy follows the picked alternative (copy deck).

## Pick

B, recorded on MUT-1295 (comment 15786) with what it fixes for MUT-509, MUT-510, MUT-1296 and MUT-1297.
