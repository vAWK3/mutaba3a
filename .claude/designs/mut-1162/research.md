# MUT-1162 research: accounting-software export

Epic: hand the accountant a file their accounting software imports, so they stop retyping a client's expenses and issued documents. Planner, 2026-12-17.

Verification marks: **[live]** = read on the vendor's own page or PDF in this run. **[known]** = from earlier tickets or general knowledge, not re-checked live in this run (usage was at 84% weekly; one research pass only).

## 1. The person's life

- **Who:** the accountant (or their bookkeeper) at a desk in the office, on a Windows PC with חשבשבת installed locally (desktop, not cloud). They work client by client, usually once a month for VAT (bi-monthly for many עוסקים) and once a year for the annual report.
- **What they have in hand today:** our Excel report and receipts zip from the period download (MUT-314). They open the Excel on one screen and type each line into חשבשבת's journal entry screen (פקודת יומן) on the other, picking the card (כרטיס חשבון) for each line from memory or from their own client sheet.
- **What it costs:** minutes per line, typing errors, and the mapping lives in the accountant's head. A client with 60 expenses a month is an hour of typing.
- **Interruptions:** phone calls from clients, VAT deadlines (the 15th), several clients' batches open at once. An export has to be resumable: same period, same file, any time.
- **Annual report:** a different moment. In the spring the accountant prepares the annual report (1301/1214) and form 6111 in a tax-return program. That is where חיסולית sits (below).

## 2. The target programs

### חשבשבת (H-ERP / Wizsoft) — the journal import

- **Text import (`movein`)** [live, H-ERP PDFs]: a fixed-width data file plus a parameters file. The `.prm` file's first line is the record length; each following line names a field and its start and end positions. So the layout is something we write, not something we guess. The H-ERP stock and bank imports use the same pair (IMOVEIN.DOC + IMOVEIN.PRM; Bankin.dat + Bankin.prm). Sources: https://downloads.h-erp.co.il/files/mimshak/stockfromtext.pdf, https://downloads.h-erp.co.il/files/mimshak/hashbank.pdf, https://h-erp.co/?p=3607
- **Open:** the data file's extension (`.dat` vs `.doc` differ between sources), the encoding (Windows-1255 is likely), and the movement-type code (סוג תנועה) values, which are set up per חשבשבת installation. Those go to the pilot accountant (MUT-1163). Our plan treats movement-type codes as the accountant's own data, entered once per client in the card map, like cards; nothing is guessed.
- **Excel import (`JournalTransactions`)** [known, MUT-1629 attachments]: the pilot accountant's two templates (one-sided, double). Values per column are open in MUT-1628.

### רווחית (Rivhit) [known]

Invoicing plus bookkeeping in one product. No public import spec was found earlier (MUT-1163). Open in the spike: does it import the uniform file (מבנה אחיד), its own format, or Excel?

### חיסולית (Tamal / ט.מ.ל) [live]

Product page: https://www.tamal.co.il/products/חיסולית/ · User manual (162 pages): https://www.tamal.co.il/wp-content/uploads/2024/02/מדריך-למשתמש-חיסולית.pdf

- **Not a journal program.** It is a tax-professional's program for depreciation (פחת), capital gains, securities, the **6111** profit-and-loss form, and the annual returns (1301 individuals, 1214 companies). It doesn't keep books and has no journal import.
- **Its imports** (manual): fixed assets from Excel; securities buys/sells from Excel or ASCII; depreciation files from ASCII or from חשבשבת; data from Tamal's own bookkeeping product עצמאית; and **form 6111 from an Excel file**.
- **6111 Excel layout** (manual p.57, "יבוא מקובץ אקסל"): column A = the 6111 code, column B = the line's description, column C = the line's amount. Amounts must match the field's sign rules; a negative value in a positive-only field is not imported and is reported at the end of the import. Reached from "פעולות נוספות" in the 6111 entry screen.
- **What fits us:** a yearly 6111 file for a business profile: one row per 6111 code with the year's total. This needs a 6111 code on every account the year touches. The general ledger already plans that: `gl_accounts.form6111Code`, set per template and editable (MUT-1280 AC 2 and 4). So the חיסולית export reads the ledger (MUT-1289's reader) and sums by 6111 code. Profiles without books open have no 6111 codes, so they get no חיסולית export (refuse and say so) unless Basel decides otherwise.
- **Open, for the pilot accountant:** do they use חיסולית for their clients' 6111? Do they import the Excel, or the עצמאית link? Do they want depreciation/assets too (we don't hold fixed assets today)? One real 6111 Excel they imported, with fake numbers.

## 3. Similar apps (how they hand books to the accountant)

| App | How the export works | Steal / avoid |
|---|---|---|
| Morning (Green Invoice) [known] | Accountant-facing export to חשבשבת via H-ERP's import; the accountant sets card numbers per income type, VAT and customers in settings; output is a file the accountant imports. Guide: https://www.greeninvoice.co.il/help-center/connect-to-h-erp | Steal: cards set once in settings. Avoid: settings buried far from the export button; reviewers complain they discover unmapped items only after import. |
| iCount [known] | "Export to accounting software" with a list of target programs; per-business account mapping; monthly range picker. | Steal: target-program picker remembered per business. |
| Rivhit [known] | Bookkeeping built in, so the accountant often works inside Rivhit; exports uniform file. | Avoid: assuming the accountant will move programs. |
| Xero / QuickBooks Online [known] | Account codes mapped per item category; export blocks or flags uncoded lines before the file is made. | Steal: block-and-list unmapped before generating, link straight to the fix. |
| Dext (Receipt Bank) [known] | Per-client "publish" to the accountant's software with supplier → account rules learned once and reused. | Steal: per-client rules that persist; bulk mapping of many items in one table. |
| Hubdoc [known] | Per-supplier account defaults; bulk "publish". | Avoid: silent fallback to a "suspense" account (we refuse instead; Basel 2026-12-03). |

## 4. Content

- The accountant's words: **כרטיס** (card) / **מפתח חשבון** (account key), **פקודת יומן**, **מנה** (batch), **אסמכתא**, **סוג תנועה**. Arabic UI: «بطاقة» for card, «تصدير لـ חשבשבת» with the program name kept in Hebrew (product names aren't translated). English: "card", "Export for Hashavshevet".
- Program names stay as the vendor writes them in every locale: חשבשבת, רווחית, חיסולית.
- Copy stays minimal: a period, a format, a button, and on refusal the list of unmapped cards with a link to the map. No explanation of what a card is.

## 5. Steal / avoid (summary)

1. Map once per client, reuse every month (Morning, Dext).
2. Refuse before generating and list exactly what's missing, each with a direct link to fix it (Xero).
3. Remember the chosen format per client (iCount).
4. Codes the accountant owns (cards, movement types) are their data, entered by them, never guessed by us.
5. Avoid a fallback card; avoid settings far from the export; avoid explaining accounting in the UI.

## 6. Usage data

No PostHog data for this flow yet: the feature doesn't exist. The nearest signal is the period download (MUT-314) and uniform file (`UNIFORM_FILE` usage kind). Not pulled in this run; the success events in the Shape will measure the new flow from day one.
