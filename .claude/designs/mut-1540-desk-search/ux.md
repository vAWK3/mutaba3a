# Search in client books (MUT-1837, MUT-1838, MUT-1839)

Page: https://claude.ai/artifact/V7eXzrdobChgZ3W1w4yf2A (`wireframes.html`). Plans are on the tickets. Basel picked A, 2026-12-24.

- **Place:** the search box already on Client books, on every surface. No new screen or shortcut.
- **Finds:** clients as today, and issued documents by number, customer or total. 3 characters or 2 digits.
- **Row:** type and number, customer, client, total, date. A chip only when overdue or cancelled.
- **States:** loading, no documents, error with Try again, offline (clients still filter).

| | Idea | Build |
|---|---|---|
| A (recommended) | Results drop from the box: clients, then documents. In place on the phone | Portal M, phone S to M |
| B | Documents nested under their client in the table | Portal M to L, phone M |
| C | Results beside the document | Portal L, phone M |

A, because numbers repeat across books: "1042" gives one short list where each row names its client, while B repeats a client row for every hit.
Reference: QuickBooks Online search takes a contact, a reference number or an amount (help-centre search result, 2026-12-24). The others are general knowledge.
