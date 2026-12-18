# MUT-2086 research: finding → open the record → fix → resolved

Scope: how comparable apps take a person from "something is wrong" to "it's fixed", and what MTB3A's Books check should learn. Patterns only. **V** = checked on the vendor's own help pages on 2026-12-18 (standard web search). **M** = from memory of the product, not re-checked; treat as likely, not certain.

## 1. QuickBooks Online: Banking › For review (V, partly M)
- A queue of rows. Each row expands in place (M) to show the suggested match, a category, and the actions Add / Match / Exclude.
- **Exclude** moves a row to an Excluded tab, and **Undo** there puts it back in For review (V). Intuit steers people to Exclude rather than Delete for duplicates, because a delete can come back on the next feed (V).
- After an action the row leaves the queue and goes to Reviewed, where Undo is available (V).
- On the phone app: swipe a row left, then tap Exclude (V).
- **Steal:** the row expands in place, and a set-aside thing stays one tab away with Undo. **Avoid:** batch checkboxes on every row (clutter). The expanded row in QBO also packs too many fields inline.

## 2. Xero: Bank reconciliation (M)
- Two columns: the statement line on the left and the books' suggestion on the right, with **OK** between them. "Find & match" opens a picker where lines can be added to or taken out of the set until the totals agree. "Create" makes a new transaction inline.
- **Steal:** both sides shown together, with the one action between them. Building a set by adding and removing lines is the model for R2's "take a record out of the group". **Avoid:** accounting words (reconcile, spend money) and an extra sum-must-match step.

## 3. Dext Prepare: suspected duplicates (V)
- Settings choose whether duplicates are deleted automatically, flagged for review, or ignored. Flagged items show an amber marker in the inbox (V).
- The review screen shows the two items **side by side**. If they are the same purchase, the person deletes the second image or attaches it to the original (V).
- Merge and Unmerge are separate tools, and an unmerge reverses a merge (V). Only users with access to all documents see the review option (V). That is a permission gate on the action, while the person can still see the item.
- **Steal:** side by side, "same purchase" as the question, a reversible merge, and the permission hiding the action but not the finding. **Avoid:** a setting for how to treat duplicates. Nothing to set up (principle 2).

## 4. Expensify: duplicate detection (V)
- A duplicate is matched on amount, currency and date. The expense gets a **Fix** badge and a hold (V).
- The person opens the expense and taps **Review duplicates**. Where the copies differ, they pick which values to keep, then **Keep selected** (the others are discarded) or **Keep all** (V).
- A flag the system is clearly wrong about is cleared on its own (V).
- **Steal:** the finding opens the record itself, and two plain outcomes (keep this one / both are right). MTB3A's R8 already has this shape ("Keep in {p}" / "Both are right"). **Avoid:** a field-by-field merge picker. It is too much for a freelancer.

## 5. Ramp / Brex: missing receipts and matching (M)
- A missing receipt shows as a status on the transaction. Tapping the transaction opens a **side panel over the list** (desktop) or a sheet (phone), with the receipt slot, the fields to edit, and the policy flag at the top. Nothing navigates away.
- A matched receipt lands in the slot; an unmatched one goes to a receipts inbox to attach later.
- **Steal:** the record opens over the list in a panel, and the flag sits at the top of that panel. Close it and you are back on the same row. **Avoid:** policy and compliance language.

## 6. Green Invoice (חשבונית ירוקה) / iCount (M)
- Neither has a findings report. Expenses are edited and deleted from the record's own page. iCount's import screen flags a suspected duplicate row inline, and the person chooses whether to skip it.
- **Learn:** Israeli bookkeeping tools have nothing like Books check. MTB3A's version is an advantage, but people will also expect "open the record and edit it like anywhere else". That is the decision already taken: reuse the existing drawer.

## What MTB3A takes
1. **The record opens over the page, never away from it** (Ramp, QBO). Today the Check page navigates to `/expenses?expense=` or to the receipt's review page, so the person loses their place. That is Basel's first complaint.
2. **Both sides together, the one action between them** (Xero, Dext). The pane already shows sides. Each side becomes a record you can open.
3. **Set aside is reversible and kept one step away** (QBO Excluded tab). The report already has Dismiss → Restore. It is renamed Ignore, keeps its list, and Undo stays in the toast.
4. **Take out of the group** (Xero find & match): a record can leave a same-number group before Record as one.
5. **Permission hides the action, not the finding** (Dext). Read-only profiles and accountants see the same rows and records, with no edit or delete.
6. **No per-row badges or batch checkboxes** (QBO is cluttered). Groups carry the meaning (Basel's no-clutter rule).

Sources (V): help.dext.com "How does Dext Prepare handle duplicate documents", "How to merge items", "How to unmerge items"; help.expensify.com "How to Find and Resolve Flagged Duplicate Expenses"; quickbooks.intuit.com "Exclude a bank transaction you downloaded into QuickBooks Online", community "excluding vs deleting unmatched bank feed transactions".
