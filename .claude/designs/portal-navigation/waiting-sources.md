# Waiting for you: every source (MUT-2542)

Each list that waits on a person, against what `GET /v1/review` (To review) already returned when this ticket started.
"Covered" = the review registry (`server/src/review/sources`) has it. "Missing" = only another read, or no read, had it.
The page reads all of them from one place: `server/src/waiting/`, `GET /v1/waiting` (a profile) and
`GET /v1/clients/waiting` (the accountant's desk). `/v1/review` and `/v1/review/counts` answer exactly as before.

Filters are the phone's (MUT-2515): Check, Approve, Documents, Pay, Messages, News. The desk adds VAT and Clients (the design).

## On a profile

| # | Source (`id`) | Filter | Next action | Who sees it | In `/v1/review`? |
|---|---|---|---|---|---|
| 1 | Receipts to check (`review`) | Check | Confirm, or open | Everyone who may read expenses, by the review's own rules | Covered |
| 2 | Invoice copies to check (`review`) | Check | Confirm, or open | Where the invoice inbox is open for the person | Covered |
| 3 | Statements to match (`review`) | Check | Open | Where statements are on | Covered |
| 4 | Unsorted entries (`review`) | Check | File here | The person who typed them | Covered |
| 5 | Expenses an agent added (`review`) | Check | Confirm | Their person | Covered |
| 6 | What Claude sent for review (`review`) | Check | Open | The sender | Covered |
| 7 | Files with no known customer or direction (`review`) | Check | Income or expense? | As 1 and 2 | Covered |
| 8 | Cheques to confirm (`cheque_intake`) | Check | Check | Business, cheques on, not a submitter | Missing |
| 9 | Books check findings (`books_check`) | Check | Open | Business or Personal (MUT-2678), books check on, not a submitter; only with findings | Missing |
| 10 | Form 101s to check (`form_101`) | Check | Check | Owner and co-owner, Form 101 on | Missing |
| 11 | Own expenses sent back (`sent_back`) | Check | Fix | The submitter who sent them | Missing |
| 12 | Expenses to approve (`expense_approval`) | Approve | Approve | Owner, co-owner, bookkeeper of a firm | Missing |
| 13 | A takeover offer (`handover`) | Approve | Open | The co-owner it names | Missing |
| 14 | An accountant's request to connect (`accountant_request`) | Approve | Open | The person it names, on every profile they own | Missing |
| 15 | A budget prepared for the owner (`budget`) | Approve | Open | Owner and co-owner, budgets on, when someone else prepared it | Missing |
| 16 | Documents to issue (`to_issue`) | Documents | Invoice | Whoever may issue | Missing |
| 17 | Documents to attach (`to_attach`) | Documents | Attach | Same, when the business issues elsewhere | Missing |
| 17b | Quotes whose customer asked for changes, until a new round, a yes or closing (`quote_changes_asked`, MUT-2572) | Documents | Answer | Whoever may issue, quotes and acceptance on | New |
| 18 | Accepted quotes with no invoice (`quote_accepted`) | Documents | Invoice | Whoever may issue, quotes and acceptance on | Missing |
| 19 | Expenses that need a receipt (`needs_receipt`) | Documents | Attach | Business, not a submitter | Missing |
| 19b | What an accountant's office asks the owner to send or sign (`document_request`, MUT-2687, `CLIENT_ANSWERS`) | Documents | Open | Owner and co-owner, on a business or their Personal | New |
| 20 | VAT period to send (`vat_period`) | Documents | Open | Owner and co-owner | Missing |
| 21 | What the accountant asked for (`period_request`) | Documents | Open | Owner and co-owner | Missing |
| 22 | A month not closed (`month_not_closed`) | Documents | Open | Owner, co-owner, bookkeeper of a firm | Missing |
| 23 | Bills due within 7 days or late (`bill`) | Pay | Pay | Business, not a submitter | Missing |
| 24 | Cheques we gave, due (`cheque_out`) | Pay | Open | As 8 | Missing |
| 25 | Cheques from customers, due (`cheque_in`) | Pay | Deposit | As 8 | Missing |
| 26 | Messages from the accountant (`conversation`) | Messages | Answer | Owner and co-owner | Missing |
| 27 | Questions about a document (`inquiry`) | Messages | Answer | Owner and co-owner | Missing |
| 28 | News: the bell's items | News | none, no count | The person | Not a waiting source: the bell's own read |

## On the accountant's desk

Only clients the desk itself lists as active and readable (`clientBooksOf`): an ended grant, a closing owner, a book past
the plan and a client that office staff don't manage are never read, shown or counted.

| # | Source (`id`) | Filter | Next action | In `/v1/review`? |
|---|---|---|---|---|
| D1 | Clients' unanswered messages (`conversation`) | Messages | Answer | Missing |
| D2 | VAT periods the client finished (`vat_ready`) | VAT | Open the client's period | Missing |
| D3 | VAT periods past their day with records missing (`vat_missing`) | VAT | Ask | Missing |
| D4 | Invoices held by the Tax Authority (`allocation_hold`) | Documents | Decide | Missing |
| D5 | Form 101s to check (`form_101`) | Check | Check | Missing |
| D7 | A client's month of hours with an employee who has no payslip, or one older than the hours (`payroll_hours`, MUT-2575). One row per client and month, counting employees; only for who may read those hours (ADR-780 d2), behind `PAYROLL_HOURS` | Documents | Open the client's Payroll on that month | New |
| D6 | Invited clients who have not signed in (`client_invite`) | Clients | Resend link | Missing |
| D8 | A request the office made that needs it (`document_request`, MUT-2694). One row per request, with `params.reason`: `TO_REVIEW` (`count` documents came and nobody of the office opened, added or sent them back; an infected one is not among them), `DECLINED` (until someone opens the request or the office asks this client again), `NOT_DELIVERED` (until a reminder arrives or it is cancelled). Only requests of the office the person's grant goes through. The portal opens it on the client's page | Documents | Check, else Open the request | New |

Confirming a VAT period inside the client's book is MUT-2543; D2 opens today's period drawer.

## One thing, counted once (MUT-2767)

The total leaves out rows another group already holds: a Books check finding about something in To review, To issue, To attach,
Needs receipt or Bills; a Needs receipt row that also waits for approval or, for statement income, in To attach. Each group keeps
its own count. `GET /v1/waiting/{to_issue|to_attach|needs_receipt}` reads one of those whole.

## Left out, and why

- **Delivery notes not invoiced** (in the design). Nothing stored links an invoice to a delivery note, so the server cannot
  tell which ones wait. Needs that link first.
- **Late customers and reminders to send.** They wait on the customer. They stay on Home and in Income, and are not among
  the phone's lists.
- **Customers without a tax ID.** A calm line on Home (ADR-662), not work that waits.
- **Files already looked at and still unknown.** The Unassigned page's (MUT-2547).

## How Unassigned (MUT-2547) takes over

"I don't know this one" sets `unknownAt` on the receipt or the invoice copy. The review registry's sources leave those out, so
the row, the count and the badge here follow from the same read. A file that is assigned but lacks a detail comes back here with
its customer or supplier filled in (ADR-762).
