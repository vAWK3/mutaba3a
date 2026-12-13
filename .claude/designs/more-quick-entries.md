# More tab: quick entries for the features we already built

Planner session, 2026-12-13. Basel's ask: the phone's More holds one-tap entries for specific features
(cheque in and out, invoice scan or upload then approve and register income), not settings.
Status: **wireframes APPROVED by Basel 2026-12-13** (More: tile grid with row fallback, Open rows, ✦ dot; Capture Issue pill: A). Build may start; nothing is built yet.
Jira: epic and tickets listed at the end. Related bug: MUT-1927 (empty Shortcuts screen has no way to add).


## Revision 2: Basel's answers (2026-12-13), these win over anything below

1. **Layout: C on the phone** (tile grid with icon and illustration), **falling back to A** (rows) when text is large
   or the screen is narrow. Rule: the tile name must fit in two lines at the current text scale; otherwise the block
   renders as rows. Tile text fits by shrinking within a floor (no `auto_size_text` package in pubspec: use `FittedBox`
   or a `LayoutBuilder` check with the floor, no new dependency). Threshold is a unit-tested pure function of text
   scale and tile width, so QA can force it. Illustrations: Claude Design brief for tile art if Basel wants more than the
   custom icons (rule: icons only from our set; missing art goes to Claude Design).
2. **More becomes the home of everything that is not the main loop.** Other screens get lighter; their extras move here.
3. **New entries Basel asked for:** Issue document (a main entry), Cheque in and out (scan), Statement (bank and
   credit card together: one entry, the statement flow already covers both account kinds), Expense (receipts; bills
   come from receipts with a due date or from scanned invoices, there is no add-bill flow, so Bills is a queue below).
4. **Books check can live here**, as a queue (below), not as an entry.

### What else we have: two kinds of thing, two blocks
**Add (entries, start new work, tiles):** Issue document · Invoice (scan or upload) · Cheque in · Cheque out ·
Expense (receipt) · Statement · Shortcuts.
**Open (queues, things waiting, rows with a count that shows only when above zero, "status only when wrong"):**
To review · Books check · Needs receipt · Cheques to clear (out) · Bills · To file · To issue · VAT desk.
Today these are scattered: Expenses' places block (`expenses_places_block.dart`: To review, Books check, Needs receipt,
To clear, Bills), the Recent feed's strips (To file, To issue, Bills, statement rows, Needs receipt) and
`vat_client_card` (To file). Moving them is the declutter Basel asked for. **Risk to decide:** a queue with a count
on a screen gets seen; behind More it does not. Proposal: the ✦ in the bar shows one dot when any Open queue is non-zero
(not a number, nothing else added to the bar). Without the dot, nobody notices a failed Books check.
**Navigation rows (unchanged):** Income, Customers, Reports, Exchange, Groups, Client books.

Resulting More sheet, top to bottom: Add tiles (C) · Open rows with counts · navigation rows. Long: the sheet scrolls,
Add first, so the thumb sees tiles without scrolling.

Not in More (still where they are): Payment received (starts from an Owed row), Add customer or vendor (Capture's
pickers), Documents upload (MUT-1840 standalone app).

Issue document: `IssueDocumentScreen` already opens from Capture's ⋯ menu (MUT-573, route `documents/:profile/issue`
with optional `IssueStart`). The entry opens it for Capture's target profile; where invoicing is off for the profile the
tile is hidden. "A main entry point on the capture screen": that is a separate ask from More (a Capture button);
this epic puts it in More first; whether Capture also gets a button is open question 6.

## Revision 3: Basel's decisions (2026-12-13), all open questions closed

1. Open queues move into More (Books check, Needs receipt, Cheques to clear, Bills), **with one dot on the ✦** when any is non-zero.
2. **Issue document also gets a button on Capture** (not only the More tile).
3. **To review stays on its own Capture button.** To file and To issue: not decided, move with the second batch.
4. Add grid: **all seven tiles** (Issue document, Invoice, Cheque in, Cheque out, Expense, Statement, Shortcuts); cheque in and out are **two tiles**; Shortcuts is **a tile that opens the screen**.
5. Still open: the Arabic/Hebrew/English tile names (arabic-copy-pass in MUT-1929), the Capture button's place and look (needs its own wireframe, MUT-1936).

## 1. What exists today (verified in code, 2026-12-13)

- **Phone ✦ More** is a bottom sheet over Capture (`lib/presentation/screens/shell/special_sheet.dart`, MUT-1441).
  Rows are destinations only: Income and Customers (when the bar gave them up, ADR-532), Reports, Currency exchange,
  Groups. Rows come from `specialItemsFor(profile)`; the sheet already receives Capture's target profile.
- **Portal ✦ More corner** (`src/hosted/shell/SpecialCorner.tsx`, MUT-1430): popover/sheet of links (Reports, Exchange,
  Groups). Also destinations only.
- **Shortcuts** = pinned presets (MUT-263): made from Capture's Details sheet "Pin as shortcut", listed at
  Account › Settings › Shortcuts (`settings/shortcuts_screen.dart`), surfaced as widgets, Siri and app-icon quick actions.
  One-tap income or expense with fixed kind, amount, place. Empty screen has no way to add one (MUT-1927).
- **Capture flows that already exist and are reachable only from inside a page:**

| Flow | Where it starts today | Code |
|---|---|---|
| Scan or choose photo of a receipt → Receipts list → review | Receipts tab ScanBar | `receipts/scan_actions.dart`, `scan_runner.dart`, `receipt_review_sheet.dart` |
| Scan or pick invoice → add sheet → «راجِع 1 من N» → approve → income registered | Invoices screen "+" | `invoices/invoices_screen.dart` `_add`, `invoice_add_sheet.dart`, `invoice_review_sheet.dart` |
| Scan cheque pages → cheque review (client, Owed, maturity) → income | Record payment › Cheque on an Owed row; Scan auto-detects cheques (`ChequeScan.detect`) | `cheques/cheque_scan.dart` `scanChequesFor`, `cheque_review_sheet.dart` (direction hard-coded `received`) |
| Cheque out (ISSUED): "What does it pay?" then the bill or expense | After paying with a cheque | `cheques/what_it_pays_sheet.dart`, `cheque_draft.dart` (`isOwn`), `cheques_to_clear_screen.dart` |
| Upload a bank or card statement | Receipts tab, Statement screen | `statements/statement_screen.dart` `pickAndUploadStatement` |
| Currency conversion | Capture currency sheet; More › Exchange | `capture/convert_sheet.dart` |
| Share-in (file or text shared to the app) | OS share sheet | `capture/share_intake_screen.dart` |
| Voice, keypad income or expense | Capture home | `capture/` |

Server already supports cheque `direction` RECEIVED and ISSUED (`ChequeDirection` in `server/prisma/schema.prisma`).
Phone cheque **scan** is received-only; issued cheques are made only through the "What does it pay?" path.

## 2. The list, ranked ("what else do we have?")

Rank = how often a freelancer or small firm starts here with a document in hand, times how much the existing flow already does.
Every row **launches the existing flow**; the new code is the entry and the profile choice, never a second flow.

| # | Quick entry | One tap does | Reuses | New work |
|---|---|---|---|---|
| 1 | **Invoice** (scan / upload) | Camera or file picker → add sheet → review each → approve → income registered | Invoices `_add`, `InvoiceAddSheet`, `InvoiceReviewSheet` | Extract the `_add` entry into a callable (no screen needed); profile choice |
| 2 | **Cheque in** (scan / upload) | Scanner with every page a cheque → cheque review (client, Owed, maturity) → income | `scanChequesFor(ChequeScan.all)`, `ChequeReviewSheet` | Entry without an Owed row (client picked in review); file upload path |
| 3 | **Cheque out** (scan / upload) | Same scan → review with direction ISSUED → "What does it pay?" → expense or bill | `ChequeReviewSheet`, `WhatItPaysSheet`, `ChequeDraft.isOwn` | Review takes a direction; payee instead of client; server accepts it (verify) |
| 4 | **Receipt** (scan / choose photo) | Scanner → Receipts list row → read → review → expense | `ScanBar` flow, `ScanRunner` | Entry + landing on the Receipts tab with the row |
| 5 | **Statement** (upload) | File picker → reading → rows to profiles | `pickAndUploadStatement` | Entry only |
| 6 | **Shortcuts** (pinned one-taps) | Lists the person's pins; tap saves the pin; "Add" opens Capture's pin maker | `ShortcutsScreen` rows, `pinnedPresetsProvider`, Details sheet "Pin as shortcut" | Host section in More; empty state with Add (this is what MUT-1927 asks for; the bug fix lands in the screen, the section reuses it) |
| 7 | Payment received (against an owed row) | Needs a row first | Record payment sheet | **Not a quick entry**: it starts from the person's Owed list. Stays in Income. |
| 8 | Add customer / vendor | Name dialog | `name_dialog.dart`, pickers | **Skip**: Capture's pickers already add inline; a lone "Add customer" row is a junk drawer entry |
| 9 | Currency exchange | Convert sheet | `convert_sheet.dart` | Already a More row. Stays in the navigation block. |
| 10 | Documents upload | Standalone Documents app (MUT-1840) | n/a | Out of scope until that epic lands |

**Proposed v1 set: rows 1 to 6.** Six rows is the most the sheet should hold above the navigation rows;
rows 7 to 10 stay where they are and are named here so nobody re-asks.

## 3. Design

### Layout (recommended: A, "Add above Go to")
The ✦ More sheet keeps its title and its existing navigation rows and gains a first block of quick entries:

- Block 1, no heading needed beyond one word: the six entries as two-line-free rows (icon, name). Order: Invoice, Cheque in,
  Cheque out, Receipt, Statement, Shortcuts. Each row: one tap to the system scanner or picker.
- Block 2: the existing destination rows (Income, Customers, Reports, Exchange, Groups), unchanged.
- Scan or upload is **not asked in the row**: the system scanner opens (as Scan does today), and its own screen offers
  "Choose file" (same as Receipts' Choose photo). Where the camera is off or no scanner exists, the existing camera-off and
  scanner-unavailable sheets already route to the picker (`showCameraOffSheet`, `showScannerUnavailableSheet`).
- Alternatives shown in the wireframe: **B** two segments (Add | Go to); **C** a 2-column tile grid. B hides the
  destinations behind a tap; C shrinks the tap target and breaks at large text. Recommendation stays A.

### Profile
Entries save to Capture's target profile (the sheet already has it). When the target is Unsorted or the role cannot write
that kind (`profile.canWrite`), the row goes through the existing target picker sheet first; rows a role cannot use are hidden
(same rule as `specialItemsFor`: cheque in and invoice need Received; a firm submitter sees Receipt and Cheque out only).

### Cheque in vs cheque out
Two rows, not one row that asks. Direction is the first thing a person knows; a question after the scan would be a second
step for nothing. Cheque out label wording needs the arabic-copy-pass (chequing words differ in ar/he).

### Shortcuts
Host the person's pins as the sixth row, "Shortcuts", which opens `ShortcutsScreen`. MUT-1927 gives that screen's empty state an
Add. This epic does not fix it; the row's ticket depends on it so More never opens a dead end.

### Portal parity
The portal ✦ corner (popover on desktop, sheet on a narrow screen) gets the same first block, but entries open **drawers**,
not scanners (drawer-first rule): Invoice → income capture drawer with file drop; Cheque in → income drawer's cheque path;
Cheque out → expense drawer's cheque path; Receipt → expense drawer with receipt file; Statement → statement upload;
Shortcuts is phone-only (the portal has no pins), so its row is absent there. Portal ships after the phone.

### Words and icons
Minimal copy: a name per row, no subtitle (MUT-1570 removed them). Icons from the custom set only, all exist:
`MTaxInvoiceIcon` (invoice), `MChequeIcon` (cheque in and out; direction by the name, not a second icon),
`MReceiptIcon`, `MStatementIcon`, `MPinIcon` (shortcuts). No Claude Design brief needed.
Arabic draft, pending `arabic-copy-pass` and Basel's review: فاتورة · شيك وارد · شيك صادر · إيصال · كشف حساب · الاختصارات.
(He and en to follow the same pass; `navSpecial` «المزيد» stays.)

### Analytics (never skipped)
`more_item_opened` already exists with `item`; add the six quick items as values, plus `quick_entry_completed` with `item`
and `outcome` (saved / cancelled), so PostHog shows which entries earn their row.

## 4. Impact and reuse
- No schema change expected. Cheque out scan: verify `POST /cheques` takes ISSUED with a payee and no Owed link (server test first).
- Flutter: extract three entry functions from their screens into `lib/presentation/flows/` (or beside the flow) so a screen
  and the More sheet call the same function. No duplicated review sheets.
- Plan limits and capped plans: each flow already shows its own over-cap sheet; the entry adds nothing.
- Cost: none new (OCR and reads run as today).
- Decisions to log in `.claude/DECISIONS.md` on approval: ADR for "More = quick entries above navigation rows".

## 5. QA scenarios (phone, iOS Simulator; portal on web)
Each becomes a scenario of the existing screen's feature flow, per the Flutter CLAUDE.md (`qa/features/ios/<area>.yaml`).

1. **Invoice from More.** Open ✦ More → tap Invoice → scan (fixture page) → add sheet lists it → «راجِع» → approve →
   expect the invoice under Income and an income entry for its total.
2. **Cheque in from More.** More → Cheque in → scan fixture → review shows amount and maturity → pick client → save →
   expect a received cheque in the to-clear list.
3. **Cheque out from More.** More → Cheque out → scan → review shows payee → "What does it pay?" picks a bill → save →
   expect an issued cheque in Cheques to clear and the bill marked paid.
4. **Receipt from More.** More → Receipt → scan → expect the Receipts tab with a reading row.
5. **Statement from More.** More → Statement → pick fixture PDF → expect the statement reading screen.
6. **Shortcuts from More.** With one pin: More → Shortcuts → tap pin saves one-tap. With none: empty state offers Add (after MUT-1927).
7. **Role gating.** Firm submitter: More shows Receipt and Cheque out only. Profile that takes no Received: no Invoice or Cheque in.
8. **Unsorted target.** Target Unsorted → tapping Invoice opens the profile picker first, then the flow.
9. **Camera off.** Camera permission denied → Choose file route opens (existing sheet), flow continues.
10. **RTL and large text.** Arabic, largest text size: all rows reachable (sheet scrolls), no truncation of names.
11. **Portal.** More corner → Invoice opens the income drawer with file drop; Cheque out opens the expense drawer's cheque path.

QA runs for this epic: new feature "more.quick-entries" in `qa/features/ios/shell.yaml` (paths: `shell/special_*`, the three
extracted entry functions). Indirect changes to the Invoices, Cheques and Receipts screens re-run only their own flows if the
extraction touches their logic (it must not change behaviour; analysis per ticket).

## 6. Order of work (after Basel approves the wireframe)
1. Phone More sheet: quick-entry block, profile rule, analytics (MUT-A)
2. Invoice entry (B) → 3. Cheque in (C) → 4. Receipt and Statement (E) → 5. Cheque out (D, needs server check)
6. Shortcuts row (F, after MUT-1927) → 7. Portal parity (G)

## 7. Open questions for Basel (wireframe approval)
1. Layout A (recommended), B or C?
2. Six rows as listed, or drop any (Statement and Receipt are the least "now" entries)?
3. Cheque in / out as two rows (recommended)?
4. Shortcuts hosted as a row that opens the screen (recommended), or the pins inline as rows in More?
5. Arabic words for the rows after the copy pass.
6. Issue document: only a More tile, or also a button on Capture itself (which is already crowded)?
7. Open block and the ✦ dot: move the queues into More and show one dot on ✦ when any is non-zero?
8. Which queues move first (suggest Books check, Needs receipt, Cheques to clear, Bills) and which stay (To review stays on its own Capture button?)

## Revision 4: Issue document button on Capture (draft, 2026-12-13)
Wireframe: `more-quick-entries/capture-issue-button.html`, three places. Capture today: top bar (Account, streak, plan chip,
To review, profile chip), Expense/Receipt doors, Received/Owed line (income only), amount, chips (fixed 48 pt), keypad, Save,
floating bar.
- **A (recommended): a pill on the Received/Owed line**, shown only while the entry is income and invoicing is on for the
  profile. Nothing moves, no new row, it appears where income is being recorded. Opens `IssueDocumentScreen`
  (`IssueStart` can carry the typed amount and client).
- B: top bar beside To review. Always visible, but the bar is already full (large text or a long profile name squeezes it).
- C: a second wide button under Save. Easiest to see, competes with Save and pushes the keypad on small phones.
Decision needed: A, B or C. Both the pill and the More tile open the same screen; one analytics value `issue_document_opened`
with `from: capture | more`.

**Decided (Basel, 2026-12-13): A.** The Issue document pill sits on Capture's Received/Owed line, shown only while the entry is income and invoicing is on for the profile.

## Revision 5: wireframes approved (Basel, 2026-12-13)
More (C with A fallback, Open rows, ✦ dot) and the Capture Issue pill (A) are approved. Build order: MUT-1929 host first; then 1930, 1931, 1933, 1932 (needs the server check), 1936, 1937; 1934 after MUT-1927; 1935 (portal) last. Arabic/Hebrew/English tile names go through arabic-copy-pass inside MUT-1929 and stay draft until Basel approves them.

