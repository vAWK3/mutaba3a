# MUT-1403 plan: accountant and client work together

Planner: epic-ops plan-mut-1403, 2026-12-11. Basel picked the epic on 2026-12-11: "plan all of mut-1403, but i want to focus on building only 1427 for now, templates and temporary access for later, see how 1427 can leverage existing support system since it already has 2 way messaging".

Starts from the spike MUT-1446 (`.claude/designs/mut-1446-accountant-threads.md`, ADR-508 draft). It is not redone here; this plan checks it against the code on `mac-main` 25eddfd02, records what the code changes, and splits MUT-1427 into buildable tickets.

Companion files: `research.md` (similar apps), `ux.md` and `wireframes.html` (the ux-architect's), this `plan.md`.

## 1. Build order for the epic

| Order | Ticket | State after planning | Build |
|---|---|---|---|
| 1 | MUT-1427 S1 server foundation (new child) | Planned | opus |
| 2 | MUT-1427 S2 portal (new child) | Backlog until Basel picks the wireframe | sonnet |
| 3 | MUT-1427 S3 phone (new child, Flutter) | Backlog until the pick and S1's contract is merged | sonnet |
| 4 | MUT-1427 S4 attachments in threads (new child) | Backlog, after S2 | sonnet |
| 5 | MUT-1425 invites from either side (Highest) | Backlog, planned, not scheduled (Basel did not name it) | opus server, sonnet portal/phone |
| 6 | MUT-1426 temporary access | Backlog, planned, parked by Basel 2026-12-11 | opus server, sonnet portal |
| 7 | MUT-1453 the 20th-payments template | Backlog, planned, parked by Basel 2026-12-11 | sonnet |
| later | contract step: drop `accountant_messages` (S5, new child) | Backlog, the release after S3 ships and the phone minimum build moves | sonnet |

MUT-1425 sits **after MUT-1427 S1-S3 and before MUT-1426**: it touches the grant lifecycle (invite → grant) that the thread rules read (`ACTIVE` grant opens a thread), so building it on top of S1 avoids reworking the grant checks twice, and it does not depend on threads. It can start in parallel with S2/S3 the day Basel schedules it, because it touches `accountants`/`co-owner-invites` routes and the Sharing/desk pages, not `support/*`.

## 1b. Usage today (PostHog project 304889, last 60 days, test traffic dropped)

- No `accountant_msg*` / `accountant_message*` client events in 60 days; `client_acct_msg_opened` 7 events from 2 people. Accountant messaging is barely used yet: the pilot has one or two accountants.
- Support desk (live since web 0.13.0): `support_ask_opened` 4 events / 2 people, `support_message_sent` 1.
- Accountant area: `accountant_invited` 1, `accountant_accepted` 2, `client_created` 1, books check events 3-13.
- So: no live volume to protect beyond a handful of MUT-977 rows; the backfill still has to be exact (the pilot accountant's messages), but there is no scale risk. No Sentry issues read for this area (no errors reported on accountant messages after MUT-1405).

## 2. MUT-1427 reuse map (checked in the code, mac-main 25eddfd02)

### Reused as it is
- **Tables**: `support_threads`, `support_messages` (the conversation), `audit_events`, `accountant_message_sends`, `accountant_message_templates*`, `accountant_message_settings`, `accountant_message_deliveries` (channel rows with `notBefore`, lease, attempts: the quiet-hours engine of MUT-981/MUT-1405), `accountant_message_mutes`.
- **Server**: `support/service.ts` `openThread`/`personWrites` shape and `auditSupport` (ids and codes only); `accountant-messages/rules.ts` `nextSendableAt` (21:00-08:30 Asia/Jerusalem) and the dispatcher's delivery claim (`dispatch.ts`, `leaseUntil`); `accountant-messages/recipients.ts` `readableBooksOf` (the same readable-books gate for who an accountant may write to); `mute-token.ts` (one-click mail-off); push kind `accountant_message` (`push/ports.ts`) and the `push.accountant_message` moment (ADR-441); the mailer; idempotency keys on writes (`idempotency.ts`, as the support composer already sends).
- **Portal**: `Drawer`, the `?thread=` shell overlay and `useSupportDrawers().openThread` (ADR-485), the support thread look (`support.css` bubbles: you at the reading start, the other side across; "new" rise-in; poll every minute and on focus; seen once per opening), the composer with retry and offline banner, `QueryView`, `RowNavLink`, the desk's Messages tab (`client-books/messages/MessagesTab.tsx`) and its send flow for broadcasts (`?messages=` stays).
- **Phone**: `support_thread_screen.dart` (bubbles, composer, "waiting to send" offline queue, seen once), `support_repository.dart` / `support_providers.dart` patterns, `support_dot.dart` (unread dot), the push router.

### Generalised (one change each, all in S1 unless noted)
- **Kind on the thread**: `support_threads.kind` (default `support`), `counterpartyUserId`, `subjectType/subjectId`, `parentThreadId`; `replyBy` nullable with CHECK `kind <> 'support' OR reply_by IS NOT NULL` (support keeps its promise; the spike's ADR text also forbids a reply-by on other kinds: CHECK `kind = 'support' OR reply_by IS NULL`, both apply); `organizationId` required unless `support`; `userId` null for non-support kinds (CHECK). `category`/`priority` take neutral `other`/`P3` for other kinds.
- **`deskWhere`**: one helper (`kind = 'support'`) applied to every desk query in `prisma-support.ts` and `memory-support.ts`: `listMine`, `hasUnreadReply`, `queue`, `nudgeCandidates`, `metricRows`, `purgeBefore`, `countCallsOffered`, `byReplyTokenHash`, and `getThread` when called from a support or operator route (`getSupportThread` wrapper). One test seeds one thread of each kind and asserts every desk query ignores the others.
- **Message authors**: `SupportAuthorKind` gains `accountant`; `SupportMessageKind` gains `card` (reserved for MUT-1426, not written in 1427); `authorName` snapshot; `sendId` FK.
- **Seen state**: `support` keeps `personSeenAt`; the new kinds use `support_thread_reads (threadId, userId, seenAt)` because co-owners each have their own unread.
- **Service**: `support/service.ts` `openThread`/`personWrites` move behind `support/kinds/` policies (`ThreadKindPolicy { canRead, canWrite, participants, notifyTargets, closeRules }`); support's policy is today's behaviour, unchanged.
- **Deliveries**: `accountant_message_deliveries.messageId` FK moves from `accountant_messages` to `support_messages` (ids preserved by the backfill); the dispatcher writes thread messages.
- **Mutes**: `accountant_message_mutes.blockedAt` (block = the strongest mute, same key).
- **`/v1/me`**: `accountantUnread` (per profile counts) next to the unchanged boolean `supportUnread`.

### Truly new
- Kind policy for `accountant` (`support/kinds/accountant.ts`): owners of the profile read/write; the accountant while their grant is `ACTIVE` and the book is readable; ended grant → 404 for the accountant, read-only for the client.
- `accountantSideOf(store, organizationId)` seam (MUT-1550).
- Routes: client `/v1/threads?profileId=`, `/v1/threads/{id}`, `/v1/threads/{id}/messages`, `/v1/threads/{id}/seen`; accountant `/v1/clients/threads` (inbox), `/v1/clients/{profileId}/threads`, `/v1/clients/{profileId}/threads/{id}/messages`, `/seen`; block `POST|DELETE /v1/me/accountant-message-blocks/{accountantUserId}`.
- Rate limits per thread (client 20/h, accountant 30/h), cadence only for conversation-starting accountant messages.
- Client reply notifications to the accountant (push + mail through the delivery rows, quiet hours both ways, one push per thread per 15 minutes).
- The backfill (data migration) and the dispatcher write-through behind `ACCOUNTANT_THREADS`.
- Attachments on thread messages (S4): **the support desk has none today** (inbound mail drops them, `support/inbound.ts`; `screenshotRetentionMonths` is a setting with no storage). S4 reuses the generic `server/src/attachments/` pipeline (signed upload, verify, malware scan gate, one file per message, 10 MB, pdf/jpeg/png) with a `support_message_attachments` link table.

### Dropped because the support stack already does it
- A new conversation table, a new message list endpoint shape, a new drawer, a new composer, a new polling/seen mechanism, a new offline queue on the phone, a new push kind, a new quiet-hours engine, a new mail-off page.

### Where the code differs from the spike (recorded so the builder does not trip)
1. The client's old routes are `/v1/me/accountant-messages[/{id}[/read]]` (not `/v1/accountant-messages`). S1 keeps them answering from threads for one release (installed phone builds).
2. `supportUnread` is a boolean (`hasUnreadReply`), not a count; `accountantUnread` is a new per-profile count.
3. The chip sheet has no «This profile» group any more (MUT-1657/1658 moved it to the profile's settings page, which has an Accountant section). Where the client opens the conversation is therefore a wireframe question for Basel (below), not the spike's path.
4. Support messages carry no attachments today (see S4).
5. The accountant's readable set is capped by plan (`readableBooksOf`, `billing/accountant-plan.ts readableClientIds`): the accountant side of a thread follows the same readable gate as the broadcast's Who step; a client over the cap keeps their thread and can still write (the accountant sees it once the book is readable again). Technical call, recorded in S1.

## 3. MUT-1427 child tickets

### S1 server foundation (Build: opus: permissions, live-data migration)
MUT-1711. See the ticket's plan comment and its amendment. **Basel's rule (2026-12-11): S1 carries nothing a person sees.** No new copy, no i18n keys, no push or mail text, no screens, no You-row removal. Accountant→client push and mail keep today's shipped templates byte for byte (snapshot test). S1 writes only the APP delivery row for client replies. The client→accountant push and mail, the 15-minute coalescing, the «08:30» line and error copy move to S2 (MUT-1712) and wait for the pick. Planned at once. Flag `ACCOUNTANT_THREADS` (Terraform `accountant_threads`, default false). Contract bump; `docs/analytics/events.json` first.

### S2 portal (Build: sonnet), waits for Basel's pick
Client door + thread list + thread in the `?thread=` overlay, accountant inbox + per-client Messages, remove the You row (MUT-984), mute and block controls, the "Push and email go at 08:30" line.

### S3 phone (Build: sonnet), waits for the pick and S1's merged contract
Client side on the phone (the accountant's phone desk later), push opens the thread.

### S4 attachments in threads (Build: sonnet)
Server link table on the attachments pipeline + portal and phone pick/preview; after S2.

### S5 contract step (Build: sonnet), next release
Drop `accountant_messages`, the old routes and the dispatcher's second write, after the phone minimum build moves past S3.

## 4. Open product questions

Settled, not asked again: Q3 (no reply by email in v1), Q4 (block stops messages only; the grant stays). Q1 and Q2 belong to MUT-1426 and are parked with it.

For Basel (one `pick` item): which of the three wireframe alternatives for where the conversation lives on both sides.

## 5. Adversarial review (plan-eng-review checklist, done by the planner)

- Desk leak: every desk query through `deskWhere`, plus an operator-route test (`operator-support.ts`) that a non-support id is 404. Fixed in S1 ACs.
- Unread drift at migration: per-owner `seenAt` computed from the first unread row; a before/after count test over seeded co-owners. In S1.
- Double notifications during release A (dispatcher writes both tables): only the thread write creates delivery rows; the legacy row is content only. In S1.
- Grant ends mid-conversation: accountant 404 on the next call, client read-only; covered by a route test and QA `grant-ends-client-keeps`.
- Accountant with many clients: inbox query uses `(counterpartyUserId, kind, lastMessageAt desc)` index joined to `ACTIVE` grants; keyset pagination; no N+1 for unread (one grouped query over `support_thread_reads`).
- Flag off: every new route 404 before auth; `/v1/me` has no `accountant_threads` feature; dispatcher writes only the old table. In S1.
- Local (signed-out) mode: accountants do not exist there; the routes are 404 in local mode (as support's are); `memory-support.ts` still implements the new methods for tests.
- Money in push/lock screen: body never in push; mail first line only when the client's setting allows. In S1.
