# MUT-1561 Document inquiries — Shape (epic-ops planner, 2026-12-23)

Sources: Jira MUT-1561 and children 1562-1565, Basel's comments (2026-12-09 decisions, 2026-12-10 "a thread kind on ADR-470"), MUT-1446 spike and ADR-508, MUT-1427/1711-1715 (shipped conversations), MUT-2086 books check, MUT-614, MUT-1850, MUT-2041 Home, MUT-2250 review desk, memory (mini-crm + flutter), `research.md` (this folder), `code-today.md` (this folder), PostHog project 304889.

## Problem

Reviewing a client's books, the accountant finds one record that needs an answer: an expense with an unreadable or missing receipt, an income with no document, an amount that doesn't add up, a vendor nobody recognises, a category that looks wrong. Today they write a general conversation message and describe the record in words ("the 340 on the 12th…"), or they go to WhatsApp. The client then hunts for the record and answers away from it, so the answer never lands where the books are.

## Who

- **The accountant**: desktop portal, Client books, at month-end or before the bi-monthly VAT report, dozens of clients. Writes in Arabic or Hebrew.
- **The client**: a small business owner on the phone, between jobs; the receipt is in a WhatsApp chat, a glovebox or an email. Answers in seconds if the question opens on the record; never if they have to search.

## Jobs

- When a record in a client's books is unclear, I (accountant) want to ask about *that record* in two taps, so the client sees exactly what I mean.
- When my accountant asks me about something, I (client) want to land on the record and answer with a line or a photo, so it's done and I don't hear about it again.
- When I go through a client's books, I (accountant) want to see which questions are still open and which are answered, so I can finish the period.

## What exists (no second thread system)

- **Inquiries are a thread kind**, `document_inquiry`, on `support_threads` / `support_messages` (ADR-508, decided by Basel 2026-12-10/11). The enum value, `subjectType`/`subjectId`/`parentThreadId` columns, per-owner reads, files on messages (MUT-1999/2000), push, quiet hours, mute/block, `accountantSideOf`/routing (MUT-1550), Home `openInquiries` (MUT-2043/2045) and the bell's `inquiry` row (MUT-2083, ADR-631) are already on mac-main. What's missing is the policy, routes, subject validation, cap counting, close, and every screen.
- **MUT-2250 (accountant review desk, being built now)** is a separate, internal tool: our own tax questions to a reviewer, `review` kind on the same thread model (ADR-649). It shares the model, not the feature; nothing in MUT-1561 waits for it or duplicates it.
- **MUT-1850 (document requests, Makhzan)** asks for papers that aren't in the books yet (ID card, registration) by link and code. MUT-1561 asks about a record that is already there. Boundary: if the accountant needs a *new* document type collected, that's 1850; a question about *this* expense or income, including "the receipt is missing/unreadable", is 1561.
- **MUT-614** asks for missing receipts as a per-period count. MUT-1561 is the one-record version; both stay.
- **Books check (MUT-1055/2086)** finds records with problems; the accountant is read-only there. It gets an "Ask the client" entry point (one ticket) so a finding becomes a question without retyping.

## Usage today (PostHog 304889, last 30 days, raw, no test filter set in repos.json)

`accountant_thread_opened` 30 events / 5 people, `accountant_thread_message_sent` 16 / 2, `accountant_thread_started` 1 / 1. Conversations shipped on 2026-12-11 and are in pilot use only; there is no inquiry usage to measure yet. No numbers beyond these.

## Success and events

- Share of inquiries answered by the client within 3 days; median time to first answer; share of answers that carry a file; inquiries per active accountant per month; closes without an answer.
- Events (added to `docs/analytics/events.json` before the code, in the server ticket): client `document_inquiry_composer_opened {place: record|books_check|gallery}`, `document_inquiry_sent {reasons[], has_line, place}`, `document_inquiry_opened {side, place: push|email|bell|home|record|list}`, `document_inquiry_replied {side, has_file, filed_as_receipt}`, `document_inquiry_closed {answered}`; server `document_inquiry_created {reasons[], subject_type}`, `document_inquiry_capped`.

## v1 scope

1. Server: `document_inquiry` kind policy, ask / list-by-record / list-for-client-book / reply / close, record validation through the accountant's read guard (ADR-258/512), one open inquiry per record per accountant, state Open/Answered/Closed, monthly cap counting, push + email through the existing delivery rows, flag `document_inquiries`, events.
2. Portal, accountant: "Ask about this record" on the client-books expense pane, income preview and gallery; composer with reason chips + optional line; the thread on the record; open/answered marks in the client-book lists; inquiries in the desk Conversations subtab tagged with the record.
3. Portal, client: the inquiry on the record's drawer with reply (line + one file); «من محاسبك» list shows inquiries tagged with the record; opening lands on the record; mark on the record row while waiting for the client.
4. Phone, client: push opens the record with the thread; reply with line, photo or file; Home/bell rows open it (they 404 today); Messages list shows inquiries.
5. Books check: "Ask the client" on a finding, reason prefilled from the rule.
6. Phone, accountant: ask from the read-only client entry sheet (lower priority; Basel 2026-12-11: accountants work on the web for now).

## Later

WhatsApp delivery (accountant's own WABA, MUT-987/988); asking about several records in one go (a batch of questions to one client); automatic reminders; payments, statements, cheques; iPad-specific layout; reply by email.

## Out of scope

Free chat (that's the `accountant` conversation); inquiries on payments/statements/cheques; more than one file per reply; WhatsApp in v1.

## Risks

- **Cadence vs. questions.** ADR-393's starter cadence (1/day, 3/week per book) would block a second question on the same day. Inquiries are exempt from starter cadence and pay into the monthly cap instead; pushes to one client coalesce (one per 15 min). Recorded as an ADR.
- **Read guard.** A read-only accountant doesn't see expenses without a receipt (ADR-258), so they can't ask about them; a writing office can (ADR-512). The server validates the record through the same guard; no new visibility.
- **Record deleted or changed** while a question is open: the thread keeps a snapshot label of the record (kind, date, counterparty name) and stays readable and answerable; the record link says it's gone.
- **Grant ends**: as for conversations: the accountant loses it (404), the client keeps it read-only.
- **Home/bell rows already link to inquiry threads** that 404 today; harmless while nothing creates inquiries, fixed by the server ticket.
- **Release freeze** on both repos now: plan only; builds go on in worktrees, merges wait.

## Open product questions (Epic Inbox; recommendations marked *pending Basel*)

1. **Wireframe pick** A / B / C (portal + phone, both sides).
2. **A photo sent in answer to a "missing receipt" question**: also file it as the record's receipt? *Recommended: yes, an "Add as receipt" choice on by default in the client's reply (the client files it; the accountant stays read-only).*
3. **Reminders**: *recommended: none automatic in v1*; the accountant sees how long a question has waited and can write again (calm rule, reminder caps).
4. **One open question per record**: a second question on the same record goes into the same thread and reopens it. *Recommended: yes* (research: several parallel questions on one record overwhelm clients).
5. **Client's quick answers**: besides a line or a file, one tap "I don't have it" on a missing-receipt question. *Recommended: yes* (Ramp pattern).

Settled, not asked again: thread on the record, client replies with a line and one file, Open/Answered + Close by the accountant, mark on the row while open, push/in-app with email fallback as MUT-977, counts toward the monthly cap (MUT-949 plan data), no amounts on push or lock screen, names on push both sides (ADR-548), mute stops push and email (ADR-394/MUT-1427), dark flag, ar/en/he Arabic first, only ACTIVE grants ask.
