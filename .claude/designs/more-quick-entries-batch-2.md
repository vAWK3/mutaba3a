# More quick entries, batch 2: allocation check, portal corner, what joins later

Planner (UX/IA) session, 2026-12-13. Status: **draft, awaiting Basel's pick (A, B or C)**. No UI code.
Wireframes: `.claude/designs/more-quick-entries-batch-2/index.html` (links `option-a.html`, `option-b.html`, `option-c.html`, `flows.html`).

## 0. Relation to the approved design (read first)

Basel already approved the first batch today: epic **MUT-1928**, brief `.claude/designs/more-quick-entries.md` and
wireframes `more-quick-entries/wireframes.html` (commits up to `5f63abddf`, branch `claude/inspiring-panini-08cd17`,
not yet on mac-main). Decided there, and **not reopened here**:

- Phone More = **Add tiles** (2 columns, row fallback at large text) · **Open** rows (counts only above 0, ✦ dot) · navigation rows.
- Add tiles: Issue document, Invoice, Cheque in, Cheque out, Expense, Statement, Shortcuts. Cheque in and out are two tiles.
- Issue document also gets a pill on Capture (placement A). To review stays on Capture.
- Tickets MUT-1929 (In Progress) to MUT-1937; MUT-1935 is the portal, last.

This brief is named `-batch-2` so it does not collide with that file when both branches merge. It answers what batch 1
left open:
1. Where **Check an allocation number** (MUT-574, server merged, UI waiting) sits in the approved More, on phone and portal.
2. What the **portal ✦ corner** looks like with quick entries (MUT-1935 has no wireframe).
3. "What else do we have?": the full inventory, and which items join More later and which never do.
4. The **Shortcuts** gap (MUT-1938 / MUT-1927 duplicate).

## 1. Problem

More is becoming the home of single-purpose entries. Batch 1 placed seven. The allocation check was decided as "a
standalone row in More" on MUT-574 before More's new layout existed, so its place in the tile/Open/navigation layout is
undecided; the portal corner has only three link rows and no drawer entries; and other flows (payslip, Form 101, voice,
Issue all) need a yes or no so nobody re-asks.

## 2. Acceptance criteria (for the epic once picked)

- More (phone) and ✦ corner (portal) show the allocation check on Israeli business profiles; on a profile not connected
  to the Tax Authority it opens the Connect step, with no explanation text.
- It is hidden on personal profiles and non-Israeli profiles, never greyed out.
- Every portal quick entry opens a **drawer** over the current page (URL key), never a create page.
- Each entry starts the existing flow with the profile (and cheque direction) set. No second review flow is built.
- `more_item_opened.item` and `quick_entry_completed {item, outcome}` cover every entry on both surfaces; `allocation_number_checked`
  / `allocation_number_filled` send `entry: more`.
- Names only, no sub-lines, in ar / en / he; Arabic through arabic-copy-pass, draft until Basel approves.

## 3. Inventory (verified in code 2026-12-13)

| Entry | Phone today | Portal today | Ends in | Gate | Decision |
|---|---|---|---|---|---|
| Issue document | Capture ⋯, Income, To issue | Income › To issue, client page | Issued document | `invoicing` | Batch 1 tile (MUT-1936) |
| Invoice: scan/upload → approve → income | Invoices "+" (`invoice_add_menu.dart`) → `InvoiceAddSheet` → `InvoiceReviewSheet` → approve; share-in | `/p/$id/owed/invoices` (`InvoicesPage`, `useInvoiceFiles`) → wide `InvoiceReviewDrawer`; To review | Owed or Received income | `invoice_inbox`, owned business not in Malafat, SERVER_OCR | Batch 1 tile (MUT-1930). **Exists end to end on both surfaces**; only the entry is new |
| Cheque in | Scan auto-detect; Record payment › Cheque (needs an Owed row) | `ChequeBlock` + `ChequeDropZone` in `IncomeCaptureDrawer`, `RecordPaymentDrawer`; email intake | Received payment + cheque, receipt offer | `cheques`, takes Received | Batch 1 tile (MUT-1931). Gap: review without an Owed row (customer picked in review) |
| Cheque out | Own-cheque scan → `WhatItPaysSheet`; bill pay | `ChequeBlock` (ISSUED) in expense fields, `BillPayPane` | Expense or bill paid + cheque | `cheques` | Batch 1 tile (MUT-1932). Gap: review takes a direction; server check for ISSUED without Owed |
| Expense (receipt) | Capture Receipt mode, Receipts scan bar | Home `ReceiptDropZone`, Receipts gallery | To review → expense | — | Batch 1 tile (MUT-1933) |
| Statement (bank + card) | Expenses bar file icon (`pickAndUploadStatement`) | `/expenses/statements` | Rows to profiles (MUT-1358) → entries | BANK_STATEMENTS | Batch 1 tile (MUT-1933) |
| Shortcuts | Account › Ways to log › Shortcuts; empty state has no Add | none | One-tap entry | — | Batch 1 tile, phone only (MUT-1934 after MUT-1927) |
| **Allocation number check** | none (MUT-557 field only; `manual_allocation_card.dart` is issuing) | none; `POST /v1/allocation-numbers/check` merged | Expense prefilled | Israel; Tax Authority connected, else Connect step | **This brief** |
| Currency exchange | More row → Convert sheet | ✦ row → `/conversions`, `?newConversion=1` | Conversion | not submitter | Stays a navigation row (A, C) or moves to Tools (B) |
| Payslip → salary expense | not built (MUT-1575 backlog) | payslip file stored only (MUT-994) | — | PAYROLL | **Later tile** for payroll profiles, when MUT-1575 ships |
| Form 101 | no UI (events only) | Employees drawer `Form101Part`, public `/101` | Signed form | FORM_101 | **Not in More**: per employee, belongs in Employees |
| Talk to MTB3A (voice) | iOS: Capture card, Shortcuts screen top row | — | Siri phrases set up | iOS only | **Not in More**: a setup, reached from the Shortcuts tile |
| Documents due / Issue all | To issue, one row at a time; no Issue all | Documents due page | Documents issued | `invoicing` | Open queue (To issue), batch 1 left it undecided; no Issue all exists to link |
| Payment received | Owed row | Owed row | Payment | — | **Not in More**: starts from a row |
| Add customer / vendor | Capture pickers | Clients `?newClient` | — | — | Not in More (batch 1) |
| Books check, Needs receipt, Cheques to clear, Bills | Expenses places, Recent strips | Home lanes, Expenses | — | various | Batch 1 Open rows (MUT-1937) |

Not found: MUT-1872 is a copy bug (عميل → زبون on cheques), not a feature. MUT-1798 is client credit notes, not bulk
invoice import (bulk import exists already as the invoice inbox, MUT-1294).

## 4. Research (short)

- **Morning (Green Invoice):** no global "+"; each area has its own "+" (Expenses › + → camera / file). Scanned expenses
  land as drafts to approve. Allocation numbers are requested per issued document; no check of a received invoice's number.
  [help-center/new-expense-app](https://www.greeninvoice.co.il/help-center/new-expense-app/), [app-number-request](https://www.greeninvoice.co.il/help-center/app-number-request/)
- **iCount** splits expense capture into a separate app; reviews of split capture apps (Xero's Hubdoc / Xero Me) say capture is hard to find.
  [App Store](https://apps.apple.com/il/app/icount-business-management/id583446351)
- **Tax Authority**: the received-invoice check exists only as the gov.il service "אימות פרטי חשבונית הספק"; needed to deduct input VAT
  above ₪10k (2026) then ₪5k. No competitor found offers it in-app. [gov.il](https://www.gov.il/he/service/verify-vendor-invoice-information) (page 403 to the fetcher; from the search summary)
- **QuickBooks** puts Receipt snap under both "+" and Menu; **Expensify** a global "+" with a scan button beside it.
  [QuickBooks community](https://quickbooks.intuit.com/community/banking-50/hey-all-i-can-t-find-where-to-snap-receipts-on-this-new-version-of-the-app-on-my-phone-can-anyone-help-the-ai-bot-was-not-useful-cheers-125597), [Expensify](https://help.expensify.com/articles/new-expensify/expenses/Create-an-expense)
- **Israeli banks' cheque deposit** (Leumi, Mizrahi, Hapoalim): Actions/"+" › Cheques › Deposit → amount → front and back → approve.
  Banks handle incoming only. [Mizrahi](https://www.mizrahi-tefahot.co.il/our-academy/check-deposit), [Leumi](https://www.leumi.co.il/he/leumi-digital/mobile-check-deposit)

What it means here: an entry that ends in a record belongs with the other "start something" entries (Add); OCR results
land in a review, never post silently (already true of every flow we reuse); the allocation check is our differentiator,
so it should be visible, not buried in a sub-chooser.

## 5. IA decision

Rules that hold in every option:
- **More vs Capture vs Shortcuts.** Capture = the keypad loop (amount, kind, save) plus To review and the Issue pill.
  More = everything that starts from a paper or a number (Add), what is waiting (Open) and where to go. Shortcuts = the
  person's own pinned one-taps, a list reached from its Add tile (phone only).
- **Availability:** hidden, never greyed. Allocation check: Israeli jurisdiction, business profile (VAT dealer), not a
  firm submitter; shown on a non-connected profile, where it opens the Connect step. Payslip (later): PAYROLL and the
  profile has employees.
- **Hand-off:** phone tiles close the sheet then open the existing sheet or scanner; portal entries open a drawer by URL
  key over the current page (`ProfileDrawerSearch` + `SHELL_OVERLAY_KEYS` for the two new ones, `?addInvoices=1` and
  `?allocationCheck=1`; the others reuse `?newIncome=received&by=cheque`, `?newExpense=1&paidBy=cheque`, `?newExpense=1`,
  and the statements upload).

| | A · One Add grid (**recommended**) | B · Add + Tools block | C · Inside Expense |
|---|---|---|---|
| Phone | Allocation number = 8th Add tile (2 × 4, even) | New "Tools" rows block: Allocation check + Currency exchange | Expense tile opens Scan · File · From an allocation number |
| Portal ✦ | Add tiles 3 across above the 3 existing rows | Two-column popover: Add · Tools + Go to (rows) | Rows only; check lives in the expense drawer |
| Change to approved | +1 tile | +1 block, Exchange moves | Expense tile gains a step |
| Conflict | none | reorders approved rows | contradicts MUT-574's "standalone row in More" |

**Recommendation: A.** The allocation check ends in an expense, so by the approved rule it is an entry, and Add is where a
person with a supplier invoice in hand already looks. Eight tiles fill the grid evenly, so it adds no block, heading or
sub-chooser (Basel: grouping over clutter). The portal gets the same tiles, so both surfaces teach one idea. B is right
only if more question-shaped tools are coming soon. C saves a tile but costs a tap on the most-used entry and goes back on
Basel's MUT-574 decision.

MUT-574's own phase-1 pick (A answer below, B straight to the draft, C scan first) is independent of this choice: the
tile opens whichever Basel picks there. Flows: `flows.html` (cheque in, cheque out, invoice, allocation check; phone and portal).

## 6. Reuse (COMPONENT_REGISTRY, DESIGN.md)

- Portal: `SpecialCorner` / `specialItems.ts` (gains a kind: entry vs link), `Drawer` and `Drawer size="wide"`
  (`InvoiceReviewDrawer`), `IncomeCaptureDrawer` + `ChequeBlock` + `ChequeDropZone`, `HostedExpenseFields` cheque block,
  `InvoiceUploadList` / `useInvoiceFiles`, `ExpenseDrawer` (prefill from the check), `ProfileDrawers` for the overlay keys,
  `RowGroup`/`RowButton` rows for B and C.
- Phone: `special_sheet.dart`, `special_items.dart` (`quickEntriesFor`, MUT-1929), `scanChequesFor`, `ChequeReviewSheet`,
  `WhatItPaysSheet`, `InvoiceAddSheet`, `InvoiceReviewSheet`, `pickAndUploadStatement`, `ShortcutsScreen`.
- New: the allocation check screen/drawer itself (MUT-574 UI), and on the portal `AddInvoicesDrawer` (a host for the
  existing upload list) and `AllocationCheckDrawer`. Nothing else.

## 7. Icons

From the custom set: `tax_invoice` (Invoice, Issue document), `cheque` (in and out), `receipt` / `expense`, `statement`,
`pin` (Shortcuts), `convert`, `employees` (payslip later). **Missing: an allocation-check icon** (no shield or verified
mark; `check`, `privacy` and `lock` mean other things). Claude Design brief needed: "allocation number check", a document
with a check seal, same stroke and grid as `tax_invoice`, mark only (does not mirror in RTL). The portal's
`Icons.tsx` → generated set move (DESIGN.md open item) is needed for the portal tiles to use the same icons.

## 8. i18n (drafts; arabic-copy-pass and Basel)

| Key | ar | en | he |
|---|---|---|---|
| more.quick.allocationCheck (tile) | رقم تخصيص | Allocation number | מספר הקצאה |
| (row form, B) | تحقّق من رقم تخصيص | Check an allocation number | בדיקת מספר הקצאה |
| more.tools (B only) | أدوات | Tools | כלים |
| expense.fromAllocation (C only) | من رقم تخصيص | From an allocation number | ממספר הקצאה |

Batch 1's names stay as drafted there. Portal keys under `hosted.special.*`; drop the existing `.sub` lines.

## 9. Analytics

- `more_item_opened.item` (phone and portal): add `issue_document, invoice, cheque_in, cheque_out, expense, statement,
  shortcuts, allocation_check`. The portal contract today allows only `client_books, reports, exchange, groups, customers, income`.
- `quick_entry_completed {item, outcome: saved | cancelled, surface}` (batch 1 defines it on the phone; the portal sends the same).
- `allocation_number_checked` / `allocation_number_filled` with `entry: more` (contract 2.148.0, already there).
- No amounts, numbers or names in any property.

## 10. QA scenarios

Portal (`qa/features/portal/shell.yaml`, feature `special.quick-entries`):
1. ✦ → Cheque in → income drawer on the cheque method; drop a cheque image → amount and date read → pick customer → Save → the cheque is in To clear.
2. ✦ → Cheque out → expense drawer paid by cheque; drop → payee → Save → expense + issued cheque in To clear.
3. ✦ → Invoice → drop 2 PDFs → wide review 1 of 2 → Approve and next ×2 → 2 income rows.
4. ✦ → Allocation number (199999996, connected) → type a known number → details → Add as expense → expense drawer filled → Save.
5. ✦ → Allocation number (199999988, not connected) → Connect to the Tax Authority step.
6. Personal profile → no Issue document, Invoice, Cheque in or Allocation number; Esc closes the menu and focus returns to ✦.
7. Phone width (375): the corner opens as the bottom sheet with the same entries.

Phone (Flutter repo, `qa/features/ios/shell.yaml`, extends batch 1's `more.quick-entries`):
8. Israeli business, connected: Allocation tile → check → Add as expense → saved.
9. Not connected: tile → Connect step. Personal profile: no tile.
10. Largest text in Arabic: row fallback shows the allocation row in the same position.

## 11. Impact, cost, infra

No schema change. No new env vars. One Tax Authority call per check (existing route). Portal bundle: two small drawers,
lazy with their pages. Decision to log on approval: ADR "More's Add holds every entry that ends in a record, including
the allocation check" (amends MUT-1928's ADR).

## 12. Draft tickets (not created in Jira)

Batch 1 tickets stay as they are. New or changed:

| # | Title | Surface | Size | Build |
|---|---|---|---|---|
| — | **Epic: keep MUT-1928** (add the children below to it; no new epic) | — | — | — |
| 1 | Phone: Allocation number tile in More (profile rule, Connect fallback, analytics `entry: more`); hosts MUT-574's phone UI | phone | M | sonnet |
| 2 | Phone: MUT-574 check screen (option per Basel's MUT-574 pick), Add as expense → prefilled expense sheet | phone | M | opus |
| 3 | Portal: ✦ corner gains Add tiles; `specialItems` entry kind; drop sub-lines; overlay keys; analytics values (**replaces MUT-1935's scope**) | portal | M | opus |
| 4 | Portal: `AddInvoicesDrawer` (`?addInvoices=1`) hosting the invoice upload list, handing to `InvoiceReviewDrawer` / To review | portal | S | sonnet |
| 5 | Portal: cheque in / out entries open the income and expense drawers on the cheque method (`by=cheque`, `paidBy=cheque`) | portal | S | sonnet |
| 6 | Portal: `AllocationCheckDrawer` (`?allocationCheck=1`), Add as expense → `?newExpense=1` prefilled; not connected → Connect step | portal | M | opus |
| 7 | Server: analytics contract, new `more_item_opened.item` values, `quick_entry_completed` on the portal | server | S | sonnet |
| 8 | Claude Design: allocation-check icon in the custom set (phone + portal generated sets) | design | S | — |
| 9 | Later: Payslip tile (after MUT-1575), payroll profiles only | phone, portal | S | sonnet |
| 10 | Close MUT-1938 as a duplicate of MUT-1927 | — | — | — |

Order: 8 (icon, parallel) → 1 + 2 after MUT-1929 → 7 → 3 → 4, 5, 6 → 9 later.

## 13. Open questions for Basel

1. A, B or C for the allocation check (and the portal corner's shape)?
2. MUT-574 phase 1: A (answer below), B (straight to the draft) or C (scan first)? Still open on MUT-574.
3. Portal Open queues: stay on their pages (proposed), or a ✦ dot on the portal too?
4. Payslip as a later tile for payroll profiles: yes?
5. MUT-1938 duplicates MUT-1927: close one?

**Decided 2026-12-13 (Basel): option A.** Tickets MUT-1939 to MUT-1945 under MUT-1928; MUT-1935 takes the portal corner. Questions 2 to 4 are still open.
