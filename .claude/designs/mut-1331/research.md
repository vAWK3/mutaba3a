# Research: Receipts gallery (MUT-1331)

Legend: (verified) = read on a live help page or search result this session; (memory) = from memory or secondary. Most vendor help centres blocked or 404'd, so most is (memory). Re-verify before quoting.

## 1. The person's life
- **Who:** freelancer or small-firm owner (collects), and their bookkeeper/accountant (read-only, asks for the pile).
- **When:** month end; VAT period end (bi-monthly for many, filed by the 15th of the following month: memory); year end / tax-assessment prep; an accountant's WhatsApp "send me the missing receipts for Sept-Oct". Also an audit or bank query months later ("find that receipt from March").
- **Device:** capture on phone (scan, share-to-email); the sorting and handoff on desktop. Bulk work (select 40, download, send) is a desktop job.
- **Today:** WhatsApp photos to the accountant (compressed, no dates, lost in chat), a Gmail folder/label, Drive/Dropbox folder per month, the shoebox photographed at the end of the period.
- **Cost:** hours at period end hunting and renaming; missing receipts mean VAT input credit lost or the accountant billing extra; duplicates; PDFs from email that never get seen; no way to tell "received in October" from "dated in October" (an invoice dated 28 Sep may arrive 5 Oct and belong to the Sep-Oct VAT period by its date, not arrival).
- **Key job:** "everything dated within this VAT period, as one file for my accountant", plus "what arrived but I have not filed yet".

## 2. Similar apps
1. **Expensify** (verified in part). Receipts page was folded into Expenses with a filter for expenses/receipts/documents/all. Classic: Show Filters > date range, then the header checkbox selects all in range. New Expensify: select expenses, bulk "Download receipts" saves a single ZIP; Export > Current view gives CSV matching shown columns; reports can export as PDF with receipts. Dates: expense date (not upload). Praised: strong filtering. Complaints: receipt-only workflows buried, Classic had no bulk image download (users pushed to New). https://help.expensify.com/articles/new-expensify/reports-and-expenses/Search-and-Download-Expenses
2. **Dext (Receipt Bank)** (memory). Inbox of items with statuses (Processing, Review, Published); filter by date, supplier, category, source (email/app/upload); bulk select and publish; export CSV, download original files. Document date vs date added both exist. Praised: email-in, auto-extraction. Complaints: price, slow UI on big inboxes, Excel-style list over gallery. https://help.dext.com
3. **QuickBooks Online receipts** (memory + search result). Receipts page has tabs "For review / Reviewed" (same split as ours); upload date shown, transaction date after match. Community threads confirm no easy "export all attachments" (verified that threads asking for it exist): https://quickbooks.intuit.com/community/reports-and-accounting-5/exporting-receipts-for-project-expenses-49283 . Complaint: no bulk zip.
4. **Xero Hubdoc / Xero Files** (memory; central.xero.com page fetch returned only headings: filters, date fields distinguishing document date from upload date, bulk download, grid vs list: verified that those four features are listed). Hubdoc: document date vs date added, supplier filter, bulk select + download, email-in. Xero Files: folders, grid/list, inbox. Complaint: Hubdoc extraction errors, clunky multi-file download.
5. **Zoho Expense** (memory). Receipts "Documents" library: Unreported / Reported; filter by date added; scan inbox; bulk delete. Praised: simple. Complaint: limited bulk export.
6. **Green Invoice / Morning (IL)** (memory). Expenses with attached documents, filter by date range and supplier, Excel export; accountant access is a first-class role; "export for accountant" pack by period. Hebrew-first. Receipt image browsing weak; list-only.
7. **iCount / Rivhit (IL)** (memory). Document-centric lists with date, supplier, VAT columns, Excel/PDF/accountant export; dense table UI, no gallery, no PDF thumbs.
8. **Shoeboxed / SparkReceipt** (memory). Shoeboxed: receipts list with thumbnails, filter by date/category/tag, bulk export to CSV/PDF/zip of images. SparkReceipt: similar, plus search. Praised: bulk export by date range. Complaint: OCR lag, mailing-in model.
9. **Google Drive** (verified via search). Grid/list toggle in toolbar, list default; list shows modified date and owner, grid shows name/type only. Filter chips: type, people, last modified (presets plus custom range). Ctrl/Cmd click multi-select, Shift click range (verified). Multi-select Download zips (memory, observed behaviour; "too many downloads" quota error verified as a thing). PDF first-page thumbnails (memory). https://support.google.com/drive/answer/2375177
10. **Google/Apple Photos** (memory). Tap Select to enter a mode; drag across to select a run; header shows "N selected"; date-grouped headers with "select all in this day"; Shift-click range on web; Download of many = zip.

## 3. Content (labels)
Terms apps use: receipt/document date, transaction date, expense date; date added, uploaded, received; source (Email, App/Mobile, Upload, Scan); select, selected, download receipts, export, filters, sort by.

| Concept | Arabic | English | Hebrew |
|---|---|---|---|
| Invoice date | تاريخ الفاتورة | Invoice date | תאריך חשבונית |
| Upload/arrival date | تاريخ الرفع (رفع/بريد/مسح)؛ "تاريخ الوصول" for all sources | Added on / Received | תאריך הוספה / התקבל ב |
| Source | المصدر: رفع، بريد، مسح | Source: Upload, Email, Scan | מקור: העלאה, מייל, סריקה |
| Select / selected | تحديد / تم تحديد ٣ | Select / 3 selected | בחירה / נבחרו 3 |
| Select all | تحديد الكل (٤٢ نتيجة) | Select all 42 results | בחר את כל 42 התוצאות |
| Download as zip | تنزيل كملف مضغوط | Download as zip | הורדה כקובץ ZIP |
| File type | نوع الملف: صورة، PDF | File type: Image, PDF | סוג קובץ: תמונה, PDF |
| Vendor | المورّد / البائع | Vendor | ספק |
| Books check flag | (use the existing product term) | (existing term) | (existing term) |
| Sort | ترتيب حسب | Sort by | מיון לפי |
| Date range | من ... إلى | From ... to | מ ... עד |
| Clear filters | مسح الفلاتر | Clear filters | נקה מסננים |
- "الوصول" fits both email and phone, "الرفع" is only right for upload; prefer one label for the field ("تاريخ الإضافة") and show source separately. Use Levantine month names (كانون الثاني) per house rule.
- Times are 24-hour everywhere (e.g. 14:05); dates via the locale helper; Hebrew and Arabic numerals follow the app's existing setting.
- Copy stays minimal: no hints explaining the two dates; the labels alone must be unambiguous.

## 4. Steal / avoid
**Steal**
1. **Explicit selection mode with count bar** (Photos): checkbox appears on hover/in mode, sticky bar "3 selected - Download - Clear".
2. **Shift-click range + Ctrl/Cmd-click toggle** (Drive); also Esc to clear.
3. **Select all = matching the filter**, saying the number ("Select all 42") and distinguishing from visible 24 (Gmail pattern); zip covers the whole filter.
4. **Filter chips with removable state, mirrored in the URL** (Drive chips): one chip per active filter, "Clear all"; shareable link for an accountant.
5. **Date presets plus custom range** (Drive): This month, Last month, Last VAT period (bi-monthly, from the profile's VAT cycle), This year, Custom; do it for both date fields, separately labelled.
6. **List layout with sortable date columns** (Drive/Dext/Iccount): thumbnail, vendor, invoice date, added date, source, type, status; the column header is the sort control; grid/list toggle remembered per user.
7. **Zip as one file named by the filter** (Expensify): e.g. receipts-2026-09-01_2026-10-31.zip, plus an optional index CSV (Expensify "Current view" CSV idea).

**Avoid**
1. **One ambiguous "date"** (Dext/Hubdoc show both and users confuse them): always label which date; show both in list.
2. **Selection that silently covers only the loaded page** (infinite scroll) and zip that is truncated.
3. **Zip with no size/progress**: Drive-like huge zips fail at "too many" or time out; cap count/size, show progress and a clear failure message, build server-side and stream; no silent partial zip.
4. **Buried bulk export** (QuickBooks: users ask on forums how to export all attachments; Expensify Classic lacked it): put Download in the selection bar, not in a menu.
5. **PDF with generic icon, or blank grey thumbnail** (Drive grid shows name/type only in some views); generate first-page thumbs, with a fallback icon plus filename for encrypted/failed PDFs.
6. Gallery-less dense tables (iCount/Rivhit): bad for scanning images; keep the grid as default.
- Also: an empty-state for "no matches" must offer Clear filters, not a blank page; duplicate filenames inside the zip need unique names (vendor-date-n).

## Summary
