# MUT-1288 · Alternative B, refined (2026-12-22)

Basel picked **B, "Trial balance first, everything drills"** on 2026-12-15 (inbox `mut-1288-1214180901`). This file is what gets built. `ux.md` still holds the objects, flows F1-F9, state inventory and copy deck; where the two differ, this file wins. Nothing here changes what he picked, so nothing went back to him.

## 1. The picked layout, settled

- **Ledger** is the last view in the client book's switch (Entries · Invoices · Payroll · Customers · Ledger), text only like its siblings: **no icon in the switch** (the wireframe's D1 slot there is dropped). The icon is used once, on the Bookkeeper's ✦ menu row, where every row has one.
- The ledger's own switch (Trial balance · Profit and loss · Balance sheet · Journal) sits under it and must read as one level down: the portal's quieter section tabs (`SectionTabs`), not a second identical pill. Selecting changes the table in place, no slide.
- **Side pane** while Ledger is open: period, basis, downloads (the open report's), then two rows, Chart of accounts and Close. The book's type filter, totals, receivables, payables and without-receipt blocks belong to Entries and are not shown.
- **Toolbar:** New journal entry replaces Record expense / Record income while Ledger is open.
- **One drawer at a time.** Account card → journal entry are panes of one `document` drawer (760 px). Chart of accounts and Posts to use `wide`; held events, Close and New journal entry use `document`.

## 2. Decisions the wireframe left open

| Question | Decision |
|---|---|
| Source record from a journal entry | The record's existing drawer **replaces** the ledger drawer (never a drawer on a drawer); closing it reopens the journal entry, on the source line. Expense and income open for a writing grant; a read-only grant opens the receipt pane for an expense. Where the client book has no drawer for that source kind, the source is plain text, not a dead link. |
| After fixing the source | Back on the entry, it is reversed and a new one exists: show "Reversed by {n}" as a link. The table behind refetches; the selected row stays selected. |
| Period | The book's own period control and URL keys (`preset`, `from`, `to`), not a new `period` key. A period already chosen in the book is kept. With none chosen, the last ended VAT period. The table's head names the period, so a download and a screenshot can't be misread. |
| URL | `view=ledger`, `lv=pl\|bs\|journal` (absent = trial balance), `basis=cash` (absent = accrual), `account`, `gl`, `newEntry`, `ledger=accounts\|held\|close`. `account` + `gl` together = entry with the card behind it. |
| History | Each drill pushes one history entry, so browser Back, the drawer's back arrow and Escape all go up exactly one level. ✕ closes the whole drawer. Period, basis and switch changes replace. |
| Stepping ‹ › to the next client | Keeps `view`, `lv`, period and basis; drops `account`, `gl`, `newEntry`, `ledger` (they belong to the client left behind). |
| ↑ ↓ in the drawer | On a card: previous / next account in the trial balance. On an entry opened from a card or the journal: the next line there. |
| `/` | Focuses the account picker in the table head; picking opens that account's card. Ignored while typing in a field. |
| New journal entry, unsaved | Closing with anything typed keeps the draft for the session per client, and reopening restores it. No "discard?" dialog. Posting or clearing every line removes it. |
| Narrow windows | Desktop only (P6). Below 760 px the table scrolls inside its own box with the account column pinned; no phone layout. |
| Long tables | Header row and totals row stay in view; the difference chip is in the totals row, so it is never below the fold. |

## 3. apple-design pass

- **Response:** rows, account codes and links press on pointer-down (`press`). The drawer opens on the click's frame with the numbers the row already has (code, name, closing balance); lines fill in under a skeleton.
- **Spatial consistency:** the drawer enters from the edge the portal's drawers use and leaves the same way. A deeper pane enters from the inline end and Back returns it there; RTL reverses the direction. The row stays marked while its card is open and takes focus on return.
- **Interruptible:** the drawer is the existing spring, damping 1.0. Panes can be reversed mid-way; input is never locked.
- **Restraint:** no count-up numbers, no animated totals, no success moment for a balanced table. Posting is the row tint and the toast, nothing louder.
- **Hierarchy:** group headings by weight, not colour. Rose only for a difference, butter only for held events and a stale rate.
- **Forgiveness:** mappings save with Undo. Post, Reverse, Close and Reopen can't be undone; Post is guarded by the zero difference, the rest by the in-place confirm.
- **Reduced motion:** panes and drawer cross-fade in 150 ms; the progress bar steps without a transition.
- **Accessibility:** each clickable row holds one real link on the account name (the row is a larger target, not a `role="button"`); focus moves to the pane's title on drill and to the row on return; `aria-live="polite"` for the difference and for replay progress at most every 10%.

## 4. Moments

| State | Gets | Why |
|---|---|---|
| Bookkeeper's ✦ row | **D1** `general-ledger` icon (still) | Every row there has an icon, and the set has none for this; `StatementIcon` is the customer statement. |
| Books aren't open (also the dry run and replaying) | **D2** `books-not-open` scene (still) | First time for each client. `ledger-empty` can't be reused: it is an open book, and it means a customer with no movements. |
| Replaying | the existing `hp-progress` bar, "{a} of {b}", D2 unchanged above it | **No D3.** The wait has a real number, and the person is told they can leave; a loop would compete with it. |
| Replay finished | the trial balance replaces the scene (150 ms fade) | The books are the reward. |
| Posted, reversed, year closed | row tint + toast / the new state in place | Everyday or formal acts in a firm tone. |
| Empty period, filtered empty, unreachable, failed | one line of text | Nothing to celebrate or explain. |

No haptics (desktop portal) and no sound. Brief: `~/Work/tools/epic-ops/state/claude-design/MUT-1277-general-ledger/`.
