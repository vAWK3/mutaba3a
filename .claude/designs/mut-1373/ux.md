# MUT-1373 · Dates and marks on Expenses and Income (MUT-1793, MUT-2595)

Wireframes: `dates-and-marks-wireframes.html` (A, B, C; Expenses and Income; list and detail; ar/en/he; light/dark; desktop and narrow). **Basel picked A on 2026-12-27.** B and C stay for the record.

| | List, desktop | Late | Detail |
| --- | --- | --- | --- |
| **A** | Date and Due columns | "10 days late" | Date and Due as facts, Added small under them |
| **B** | One column: the date that matters now, the other under it | "Late" | One line of dates, Added under it |
| **C** | Date column only | "10 days late" / "Due in 5 days" in State | Date and Due as facts, days left under Due |

Why A: both dates can be compared down a column, and nothing changes meaning from row to row.

## Rules in every alternative
- Narrow rows show one date: unpaid shows "Due {date}", paid shows the document date, a receipt its receipt date.
- A missing date leaves its place empty. Never a dash, never "unknown".
- A due date computed from payment terms looks like a printed one.
- The day it entered the app shows on the detail only, and only when it differs from the document date. The receipts table already has it as a column.
- An allocation problem sits beside the state and never replaces it.
- Late filter: hidden on Paid. Empty: "Nothing late".

## States
Loading, error and offline stay as the lists have them today. New: Late filter with no rows.

## Copy
| Use | en | ar | he | Exists today |
| --- | --- | --- | --- | --- |
| Column, fact | Date | التاريخ | תאריך | yes |
| Column, fact | Due | موعد الدفع | לתשלום עד | yes |
| Late, in days | {n} days late | متأخرة {n} أيام | באיחור של {n} ימים | `hosted.bills.due.late` |
| Filter | Late | متأخر | באיחור | `hosted.moneyPages.lateFilter` |
| Entered the app | Added {date} | أُضيف {date} | נוסף {date} | word yes, line new |
| Allocation | No allocation number | بلا رقم تخصيص | בלי מספר הקצאה | `hosted.expenses.allocation.badge` |
| Empty filter | Nothing late | لا توجد متأخرات | אין איחורים | `hosted.remind.noLate` (English after MUT-2581) |

"Added", not "Filed": on the portal "Filed" already means a receipt that was recorded, and the receipts table calls this same date "Added". The phone shipped "Filed {date}" in 0.15.0; its Arabic and Hebrew use other words and don't clash. **Basel, 2026-12-27: "Added" on the portal, and on the phone in English too.**

## MUT-2595: returns or dropped (Basel accepted this set, 2026-12-27)
| Lost | Decision | Why |
| --- | --- | --- |
| Days late, Late filter on Expenses | Return | Income has the filter; the API already supports it |
| Aging groups | Drop | Late filter and days cover it |
| Allocation marks on expense rows | Return | The row data already carries them |
| Late mark on a project's entries | Return | Same meaning everywhere |
| Attach invoice beside Issue | Return, as the quiet button | The invoice may already exist elsewhere |
| Bulk delete of waiting receipts | Drop | One at a time works from Check |
| Income state counts, sort, month picker, previous/next | Drop | Filters, From/To and search cover finding a document |
| "How to issue" on empty Income | Drop | Issue document is there; the guide is on setup and page help |
| Receipts address on the empty state | Nothing to do | Fixed by MUT-2670 |

## Moments
None. These are words, columns and marks on existing lists: no asset, motion, haptics or sound.
