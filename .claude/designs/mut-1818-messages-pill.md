# MUT-1818 — Portal: Messages is its own entry in the accountant desk's pill

Status: **BUILT, QA passing (2026-12-12)**, branch `claude/mut-1818-messages-pill-667144`. Epic MUT-1403 (accountant and client work together), under MUT-1817 (wireframes, approved by Basel 2026-12-12: **portal option B**). Phone counterpart: MUT-1819 (separate session).
Wireframe: https://claude.ai/artifact/JQcu5vEdELCqoBMDxp7b2E (Main artboard, B). Reads: ADR-508 (threads), MUT-982/983 (Messages tab), MUT-1712 (Conversations), MUT-562 (the desk's pill).

## 1. Problem and acceptance criteria

The accountant's conversations are a tab inside Client books, marked by a dot only. B moves Messages next to Client books in the desk's pill.

| # | AC | Proved by |
|---|---|---|
| A1 | The desk pill reads **Client books · Messages [n] · My books**; n = unread conversations, no badge at 0 (cap 99+) | `DeskPill` test; `unreadBadge` rule test |
| A2 | Messages is its own page: title Messages, the Send button, subtabs **Conversations [n] · Scheduled [n] · Sent · Templates**, same content as today | `MessagesPage` test |
| A3 | Client books no longer carries a Messages tab or its dot (Clients · Fees · Partner stay) | `Messages.test.tsx` updated; `ClientBooks.test.tsx` |
| A4 | A thread still opens in the existing drawer (`?talk=`); the thread and the send flow do not change | existing `ConversationDeepLink`, `MessagesSend` tests pass |
| A5 | A mail or push link to a thread (`/client-books?talk=<id>`) lands on the Messages page with the thread open | redirect test |
| A6 | `?view=messages…` URLs keep working (same address) | existing specs/tests that use them pass unchanged |
| A7 | Shown only where the Messages tab is shown today: accountant role and `ACCOUNTANT_MESSAGES` on | pill test (flag off, non-accountant) |
| A8 | Arabic, English, Hebrew, RTL; no new strings | all labels reuse `hosted.msg.*`, `hosted.clientBooks.*` |
| A9 | Analytics ships with the ticket | `accountant_messages_pill_tapped` in events.json (contract 2.128.0) |
| A10 | Release-QA scenario with a passing spec | `qa/features/portal/accountant-messages.yaml` + spec |

Scope out (as the ticket): the client side of messages, the thread, the send flow.

## 2. Decisions

- **D1 — The address stays `/client-books?view=messages&tab=…`.** The wireframe changes the pill and the page, not the address. Every mail link, QA spec and bookmark already uses it, so `?view=messages` needs no redirect; the page just draws as its own page. A new path (`/client-books/messages`) was rejected: it shares a prefix with `/client-books/$profileId` and would orphan the existing links for no visible gain.
- **D2 — Only one redirect: `/client-books?talk=<id>` (no `view`) → `?view=messages&tab=conversations&talk=<id>`**, `replace`, once the Messages flag is known to be on. That is the shape of the mail link (`server/src/accountant-messages/dispatch.ts`) and of every older mail in inboxes. It applies only to a talk that arrived **from an address**: a conversation opened from a client's drawer on the desk (`openTalk(…, 'client_books')`) still opens over Client books as today. The server's mail link (`/client-books?talk=<id>`) is **not** changed: the redirect carries it, so no API release is needed for this ticket and every mail already sent lands in the same place.
- **D3 — Unread count = unread conversations (threads with `unread`) in the loaded inbox**, the same data the Conversations tab shows. The inbox is unread-first, so the first page holds the unreads. One query (`useConversationInbox`, shared cache, 60 s poll) feeds the pill, the Conversations subtab and the page; Scheduled's count is `useMessageSends('scheduled')`'s length (shared cache). With `ACCOUNTANT_THREADS` off there is no Conversations subtab and no unread count (as today: no dot).
- **D4 — One shared hook, `useUnreadConversations()`**, in `pages/client-books/messages/`, so the pill and the Conversations subtab can't disagree (Scheduled's count is `useMessageSends('scheduled')` in `MessagesTab`); the badge text rule (`unreadBadge`) is pure, in `messageRules.ts`.
- **D5 — The page is a component, `MessagesPage`**, taken out of `ClientBooksPage` (926 lines). It owns the header (title, Send), `MessagesTab` and the drawers it opens (send flow, send detail, template editor). `ClientBooksPage` keeps the Clients and Fees/Partner views and the send drawer opened from them.
- **D6 — Pill badge look:** the wireframe's filled count (accent ground, `--on-accent` ink, `--text-micro`, 20 px high, pill radius), class `.hp-count-badge`, shared by the pill and the subtabs. Accessible name of the pill link: «Messages, n Unread» built from existing strings. The lit state follows the page (`?view=messages`); Client books is lit on every other desk page.
- **D7 — Not drawn, not built:** the filter chips under the subtabs are today's `ConversationsTab` chips (unchanged); no new empty state, no "mark all read".

## 3. Reuse analysis (COMPONENT_REGISTRY, PATTERNS)

| Need | Reused |
|---|---|
| Pill | `DeskPill` extended (a third `Link` in `.hp-pill`) |
| Page chrome | `PageHeader`, `.hp-desk` |
| Subtabs | `MessagesTab`'s `.hp-tabs` + `hp-tab` + `aria-selected` |
| Conversations, Scheduled, Sent, Templates, drawers | unchanged components |
| Unread data | `useConversationInbox`, `inboxCounts` |
| Flag | `useAccountantMessagesOn`, `isAccountantRole` |
| Strings | `hosted.msg.title`, `hosted.msg.tabs.*`, `hosted.msg.client.unread`, `hosted.clientBooks.title`, `.myBooks`, `.deskNav` |

New: `MessagesPage`, `useUnreadConversations`, `unreadBadge`, `.hp-count-badge`, the redirect effect. Nothing duplicated (the old Messages tab button and its dot are removed).

## 4. Impact

`ClientBooksPage.tsx` (tab removal, `MessagesPage` mount, redirect), `DeskPill.tsx`, `MessagesTab.tsx` (counts), `hosted.css`, no server file, `docs/analytics/events.json` + the pinned hash. Specs that click `messages-tab-button` now click the pill entry (`desk-pill-messages`). No API, DB or flag change. No new Arabic.

Cost: no new request (the inbox and the scheduled list were already fetched on the page; the pill now fetches the inbox on every desk page for an accountant with the flag on, one cached 50-row request every 60 s).

## 5. Analytics

`accountant_messages_pill_tapped` (portal): the accountant tapped Messages in the desk's pill. `unread` (boolean): there was an unread conversation. Never a count, a name or a client. Contract 2.127.0 → 2.128.0 (2.126.0 is MUT-1819's, 2.127.0 MUT-1826's). The phone session (MUT-1819) adds its own emitter or event on rebase.

## 6. QA scenarios (release-QA, `portal`)

Feature `portal.accountant-messages.messages-pill` (tier secondary; `paths`: `DeskPill.tsx`, `messages/MessagesPage.tsx`, `messages/MessagesTab.tsx`, `messages/useUnreadConversations.ts`, `ClientBooksPage.tsx`):
1. The accountant opens the desk: the pill reads Client books · Messages 2 · My books.
2. They tap Messages: the page title is Messages, Conversations shows 2, Scheduled shows its count, the pill entry is lit and Client books is not.
3. They open a conversation: the thread opens in the drawer; closing it returns to the Messages page.
4. They follow a mail link (`/client-books?talk=<id>`): it lands on Messages with the thread open.
5. They tap Client books: the clients table shows and there is no Messages tab in it.

Skipped flows and why: see the test plan.
