# MUT-790 research: statement rows → income and expenses, then chase the receipt

ux-architect, 2026-12-03. Web time used: about 12 minutes. Patterns only, no copied text.
**Verified live** = I read the vendor's own help page today. **Search summary** = seen in search results only, not opened. **From memory** = known product behaviour, not re-checked today.

## Apps looked at

| # | App | What it does with a statement / feed | Evidence |
|---|---|---|---|
| 1 | **QuickBooks Online** (Banking › For review) | Every downloaded line waits in a *For review* tab and changes nothing until acted on. Per line: **Add** (accept the suggested category), **Match** (to an existing invoice, bill or receipt), **Exclude** (moves to an *Excluded* tab, undoable). Bulk select + Accept/Exclude. Their own rule: match only when a record already exists; otherwise add. Mistakes are undone from the posted tab. | Search summary of Intuit help pages (several regions) |
| 2 | **Xero** (Reconcile) | Two-column card per bank line: statement on one side, suggested match or "create" on the other, one **OK** per line. Users have asked for years for a bulk OK (one thread: thousands of clicks); transfers between own accounts need manual handling; a wrong auto-selected match can slip through. | Search summary (Xero product-ideas forum, user-reported) |
| 3 | **Wave** | Statement upload (OFX/QFX/QBO/CSV) under Transactions; lines then categorised in the transactions list. Receipts come by phone photo, desktop upload or a forwarding address; the phone filter shows transactions with or without a receipt. | Search summary of Wave help |
| 4 | **Dext** (Request paperwork) | Bank lines with no document are filterable ("no document, no open request"). Select lines → send a request to someone who uses the phone app → they upload or dismiss. Status column tracks it; an uploaded document is auto-matched to the line; a dismissed one shows as "paperwork unavailable". | **Verified live** (help.dext.com, requesting paperwork) |
| 5 | **Qoyod** (Saudi, Arabic-first) | Upload a statement into an "audit operation", map file columns to fields, then reconcile values against the books. No create-entry-from-row step in that flow: it's an accountant's reconciliation, not a capture tool. | **Verified live** (qoyod.com knowledge base) |
| 6 | **Daftra** (Egypt/Gulf, Arabic) | Reconciliation requires equal amounts on both sides; a difference becomes an adjusting deposit/withdrawal. Accountant-shaped. | Search summary of docs.daftra.com |
| 7 | **Morning / Green Invoice** (Israel) | Expense capture is photo / upload / WhatsApp with auto-scan and send-to-accountant; reports for the accountant. I found no public bank-statement review flow. | Search summary (greeninvoice.co.il pages) |
| 8 | **QuickBooks Self-Employed / Monzo / Revolut** | Phone: one transaction at a time, swipe or tap "business / personal"; card apps ask for a receipt on each card payment right after it happens. | From memory |

iCount and Rivhit: no time left in the cap; not checked. Both are accountant-facing Israeli suites; I expect Qoyod-like reconciliation screens.

## Patterns

1. **A holding area that changes nothing until confirmed** (QBO For review). Everyone keeps imported lines out of the books until a person acts. → our review is a draft; Confirm writes.
2. **Three verbs, not one form**: add / match / exclude (QBO), create / match (Xero). → Expense · Income · Link to existing · Skip. Income is ours because a freelancer's bank credit is income, not an accountant's "receive money".
3. **Suggestions preselected, person corrects the exceptions** (QBO "Add" on suggested category; Xero OK). The pain is clicking OK per line (Xero thread). → preselect everything we can; **one Confirm for the whole statement**.
4. **Transfers between own accounts are the classic trap** (Xero users). → recognise them and preselect Skip; also the card's monthly total on the bank statement (double counting against the card statement itself).
5. **The missing document is a list with a status, not a nag** (Dext request paperwork, Wave receipt filter). Dismiss = "no receipt exists" is a valid end state. → "Needs receipt" list with Attach and "No receipt"; attaching updates the existing entry.
6. **The phone is where the receipt is** (Dext asks in the phone app; Monzo asks after the card tap; Morning WhatsApp). → camera attach from the phone list.
7. **Arabic-region tools are reconciliation-for-accountants** (Qoyod, Daftra): column mapping, equal-amount rules. Nobody in the region does capture-from-statement for freelancers. → an opening; and avoid their mapping step entirely (MUT-791 reads columns itself).

## Steal

- QBO's *nothing counts until you act* and undo for Skip.
- Xero's side-by-side line ↔ suggestion (B uses it on the portal).
- Dext's "no document" filter, dismiss state and auto-match when the document arrives.
- Monzo-style ask on the phone, with the camera one tap away.

## Avoid

- Xero's OK-per-line; QBO's three tabs of the same list (For review / Categorised / Excluded) as separate pages.
- Qoyod/Daftra column mapping and accountant vocabulary (reconcile, audit operation, adjusting entry).
- Auto-posting without review (out of scope by Shape, and Xero's wrong auto-match complaints show why).
- Nagging push for each missing receipt (calm; reminder caps).
