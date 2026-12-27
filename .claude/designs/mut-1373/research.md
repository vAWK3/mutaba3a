# MUT-1373 · Research (five small tickets)

## Who and when
An owner or bookkeeper at a desk, going through Expenses and Income to answer: what is late, what is due next, which invoice has a problem.

## Use today
PostHog project Mutaba3a, last 30 days to 2026-12-27, raw event counts by HogQL. Test accounts are **not** filtered out, so read them as upper bounds.

| Event | Page | Count | People |
| --- | --- | --- | --- |
| `money_list_viewed` | Income, all | 49 | 7 |
| `money_list_viewed` | Expenses, all | 26 | 6 |
| `money_list_viewed` | Income, to collect | 7 | 3 |
| `money_list_viewed` | Expenses, to pay | 3 | 1 |
| `list_filtered` | Expenses / Income | 10 / 1 | 1 / 1 |

No `receipt_deleted` event has arrived in the project. That is too little data to decide what to drop, so the return/drop list below rests on what the screens can already do.

## Similar apps
From search result summaries only; no product was opened.

- **Xero**: bills carry a due date, and the aged payables report has separate due and overdue figures. Users ask for overdue ranges (0-30, 31-90, 90+) as a feature.
  [Aged payables fields](https://cdn.cdata.com/help/DXM/py/pg_accountingtable-agedpayablesbycontact.htm)
- **Wave**: aging lives in a report, by vendor, not in the bills list.
  [Aged payables report](https://support.waveapps.com/hc/en-us/articles/38972078551444)
- **Zoho Books**: the bills list has columns the person can rearrange, and a calendar of overdue bills.
  [Manage bills](https://www.zoho.com/en-ng/books/help/bills/manage-bills.html)

QuickBooks, FreshBooks, Odoo, iCount and Morning: nothing usable found. This is short of the planner's usual 5 to 8 apps, on purpose for a polish batch.

**Take:** aging belongs in a report, not in the list. **Avoid:** making the person compute lateness from a date.
