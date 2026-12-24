# Statements on phone and iPad (MUT-1497, MUT-2347)

Page: https://claude.ai/artifact/Moodu7cPPypiMSRAwdv3Wy (`wireframes.html`). The plan is on MUT-1497. Pick pending.

- **Place:** Expenses > Statements, a row in the page's places. The phone has no statements list today.
- **Objects:** a statement (كشف حساب / Statement / דף חשבון), its file, its entries. Words are the portal's.
- **First time:** empty list with Add statement. **Later:** find a month, look at the page, open the file.
- **Row:** page thumbnail, account, total, period, issued. A chip replaces nothing and shows only when reading, failed or needs review.
- **Preview:** larger page, the three facts, Open statement, Open file, Delete.
- **Delete:** one confirmation in place; the entries stay; needs a connection.
- **States:** empty, loading, error, offline (last list, plain tiles, file and delete off), no file.

| | Idea | Build |
|---|---|---|
| A (recommended) | List with thumbnails, or a grid; list beside preview on iPad | M |
| B | A shelf of pages for each card and account | M to L |
| C | One large page, swipe to the next | L |

A, because it is what Basel picked on the portal, totals can be compared, and it uses parts the app has.
References (patterns from general knowledge, not checked on a live page): Apple Files, Books, Photos.
