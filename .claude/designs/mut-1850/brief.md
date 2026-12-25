# MUT-1850: an accountant asks a client for documents (portal)

Epic MUT-1840. Server: MUT-2398 (ADR-774), MUT-2400 (ADR-766). Drawing approved by Basel, 2026-12-25 ("build as drawn"):
`epic-ops/state/wireframes-mut-1850`. Criteria: the ticket.

## Parts

| Part | Where |
|---|---|
| Documents tab (`?view=documents`), list of requests | `pages/client-books/requests/RequestsTab.tsx` |
| Ask drawer (`&docRequest=new`), then link and code | `AskDocumentsDrawer.tsx`, `LinkAndCode.tsx` |
| Request drawer (`&docRequest=<id>`), replace warning | `RequestDrawer.tsx`, `ReplacePaper.tsx` |
| Desk counts and "Request documents" row action | `DeskRequests.tsx` |
| Rules (no React) / hooks | `requestRules.ts` / `data/requestQueries.ts` |

`ClientDocumentsGallery` is the book's receipts and invoices; these are "requests".

## Decisions

- The tab shows when the client has a request, or `/options` says `canSend`. Server not configured: 404, nothing.
- The link and code live in component state only: no URL, storage, query or mutation cache, log or event.
- WhatsApp: the client's international number; a local number opens the chat picker (`wa.me/?text=`), as the
  server's `whatsappDigits` rule can't dial it. The message is in the client's language and never has the code.
- A typed name is ticked at once and saved by the server with the request (`savesNewTypes`).
- Events `doc_request_sent`, `doc_request_completed {source_app}` are the server's (contract 2.287.0).
- Phone: MUT-1851 (client side). Accountant's side on the phone: a parity gap, listed in `docs/surface-parity.md`.

## QA scenarios (portal)

1. Ask by email with a saved and a new document → the request is listed as asked.
2. Ask by link and code → shown once, WhatsApp without the code; a new one ends the old.
3. Open what arrived → view, send back, add, add all, replace with the warning.
4. Read-only accountant → opens files, changes nothing.
5. Desk → counts per client; a problem state is coloured.

## The monthly limit (MUT-2591)

Drawing: Makhzan's `docs/wireframes/makh-73`, side A (Basel's pick, 2026-12-25). In the ask drawer:

| State | Shown | Button |
|---|---|---|
| Below the limit | "Requests left this month: 8" | Send |
| Used up, nothing typed | Used up, the day the next month starts; no form | Choose a bigger Makhzan plan (owner, and Makhzan named a page) |
| Refused, or used up after something was typed | The same as a message above the button; the form stays | the same |
| Refused, and the month can't be read | The message, with the day | Send |
| No limit, no answer, older Makhzan | As before | Send |

QA scenarios: refused while sending, a bigger plan, sent; a colleague at the limit. Phone: none, as for asking itself (`docs/surface-parity.md`).
