# MUT-1446 Spike: accountant–client threads and access requests on the support thread model

Epic MUT-1403. Builds: MUT-1427 (two-way messages), MUT-1426 (consented access), MUT-1561 (document inquiries). ADR: ADR-507 (draft).
Written 2026-12-11. Planning only; no product code. Sources read: `server/src/support/*`, `server/prisma/schema.prisma` (`SupportThread`, `SupportMessage`, `AccountantMessage*`, `AccountantGrant`), `server/src/accountant-messages/{rules,dispatch}.ts`, `server/src/reminders/quiet-hours.ts`, ADR-245, 343, 392–394, 395, 424, 470–472, 476, 477, 485; MUT-977 plan; Jira MUT-1403, 1405, 1426, 1427, 1446, 1547, 1550, 1561.

## 1. Answer

**Yes.** Two-way accountant–client threads, document inquiries and access requests are new **thread kinds** on `support_threads` / `support_messages`, not an extension of the one-way `accountant_messages` tables. Reasons, from the code:

- The support model already has what a conversation needs: a thread, ordered messages, per-person seen state, an audited read, push, mail, retention and a purge path. The one-way tables have none of it (a message is a row with `readAt`; there is no reply, no thread, no profile).
- The accountant-messages model is a **broadcast engine** (templates, Who filter, schedule, cap, per-owner fill, deliveries with quiet hours). That part is not a thread and stays. What changes is where its output lands: each message it writes becomes a message in a thread.
- ADR-472 d7 records the gap: an accountant message has no profile. A thread carries one.

**Where the fit is poor, and what we do about it** (so the build does not discover it late):

| Support-desk assumption | Why it breaks for the new kinds | Decision |
|---|---|---|
| Thread belongs to one person (`userId`, ADR-470 d2) | An accountant thread belongs to a profile (its owners) and an accountant | Person-scoped stays for `support`; the other kinds are **profile-scoped** with a participant rule per kind |
| `replyBy`, `priority`, `category`, nudges, ack mail, metrics, retention are the desk's SLA | A conversation with an accountant has no staff promise | `replyBy` becomes nullable, DB CHECK `kind = 'support' OR reply_by IS NULL`; every desk query goes through one `deskWhere` (kind = support); neutral `category = other`, `priority = P3` for other kinds |
| Authors are `person | staff | system`; staff shown as "team" (ADR-470 d10) | The accountant is a named person; the client is a person | New author kind `accountant`; the "team" mask applies to `staff` only; accountant messages carry a name snapshot |
| Operator console reads every thread | An accountant–client thread is private between the two | Operator routes see `kind = support` only; the staff side of an access request is the one exception (§5) |
| `closed` needs an outcome | Nobody "resolves" a conversation | Outcome is required only for `support` |

## 2. Shared tables and new ones

**Shared, with additive columns** (one migration, `expand` step; no data moves yet):

`support_threads` adds:
- `kind` enum `support | accountant | document_inquiry | access_request`, default `support` (so every existing row stays correct).
- `counterpartyUserId` uuid null: the accountant (kind accountant, document_inquiry) or the staff member (access_request, staff side). Null for `support`.
- `subjectType` varchar(24) null, `subjectId` uuid null: the document a `document_inquiry` is about (expense or income id). Null otherwise.
- `parentThreadId` uuid null, self FK `SET NULL`: an access request started from a support thread, or an inquiry that grew out of the pair thread.
- `replyBy` nullable (CHECK above). `organizationId` is **required** for every kind except `support` (CHECK `kind = 'support' OR organization_id IS NOT NULL`).
- Unique partial index: one `accountant` thread per `(organizationId, counterpartyUserId)`.
- Index `(organizationId, kind, lastMessageAt desc)` for the client's list and `(counterpartyUserId, kind, lastMessageAt desc)` for the accountant's inbox.

`support_messages` adds:
- `authorKind` gains `accountant`.
- `authorName` varchar(120) null: snapshot of the accountant's name (the account may be deleted; `authorUserId` then goes null, as `AccountantMessage.accountantName` does today).
- `sendId` uuid null, FK to `accountant_message_sends` `SET NULL`: set when a broadcast produced the message.
- `kind` gains `card` (a system line carrying a grant event, §5; never user text).

**New tables:**

- `support_thread_reads (threadId, userId, seenAt)`, PK `(threadId, userId)`: per-person seen state for the non-support kinds, because a profile's co-owners each have their own unread. `support` keeps `personSeenAt`.
- `support_access_grants` (§5): one row per access request; the card's state.
- No table for blocks: the existing `accountant_message_mutes` row `(recipientUserId, accountantUserId)` gains `blockedAt` (a block is the strongest mute; same key).

**Reused as they are:** `accountant_message_sends` (the broadcast record), `accountant_message_templates*`, `accountant_message_settings`, `accountant_message_deliveries` (repointed, §3), `accountant_message_mutes` (extended), `audit_events`, push kinds `accountant_message` / `support_reply` pattern, the mailer and its one-click unsubscribe.

**Retired after the contract step:** `accountant_messages` (the per-recipient content row).

## 3. Migration of MUT-977 messages (expand → backfill → contract, two releases)

Release A (with MUT-1427):

1. **Expand** (migration): the columns above. Nothing reads them yet.
2. **Backfill** (a Prisma data migration, idempotent, batched by organization): for each distinct `(organizationId, accountantUserId)` in `accountant_messages` create one `accountant` thread (`createdAt` = first message, `lastMessageAt` = last, `status` = `waiting_on_person`, `locale` from the newest message, `channel` = `web`). For each message insert a `support_messages` row with **the same id** as the `accountant_messages` row, `authorKind = accountant`, `kind = message`, `body`, `authorName = accountantName`, `authorUserId = accountantUserId`, `sendId`, `createdAt`. Rows whose `accountantUserId` is null (account deleted) become threads with `counterpartyUserId` null, read-only.
3. **Per-owner read state:** `accountant_messages` is one row **per owner**, so two co-owners of one profile produce two rows for one send. Backfill collapses them to one message (the first by `createdAt`; the sibling's id is recorded in a `legacy_message_map` temp table) and writes one `support_thread_reads` row per owner: `seenAt` = the `createdAt` of the last message before that owner's first unread one (the last message if none unread). This keeps every unread badge correct on the day of the migration.
4. **Repoint deliveries:** because message ids are preserved, `accountant_message_deliveries.messageId` already matches a `support_messages.id`; the migration drops the FK to `accountant_messages` and adds one to `support_messages`. For the collapsed sibling rows, the delivery rows are repointed to the surviving message id (the legacy map) so no row is orphaned. Rows are kept 13 months as today (`SEND_RETENTION_MONTHS`).
5. **Dispatcher** (`dispatch.ts` `materialize`) now writes a `support_messages` row into the pair's thread (creating the thread on first send) instead of an `AccountantMessage`. Cap, cadence, fill, mute, usage unit per client book: unchanged.
6. `AccountantMessagesPage` and `/v1/me.accountantMessages` unread count read the thread tables; the old `GET /v1/accountant-messages` keeps answering from the thread model for one release (the phone's installed versions).

Release B (a follow-up ticket, after the phone minimum build moves): **contract**: drop `accountant_messages`, its relations on `User` and `Organization`, and the old routes.

**Rollback:** Release A is reversible until B: the old table is untouched and the backfill only adds rows; turning `ACCOUNTANT_THREADS` off makes the old list read the old table (kept in step by the dispatcher writing both during release A; the second write is behind the same flag and removed in B). Down migration drops the new columns and threads of the three new kinds.

## 4. Who sees and writes what (permission rules)

One policy object per kind in `server/src/support/kinds/` (`ThreadKindPolicy`: `canRead`, `canWrite`, `participants`, `notifyTargets`, `closeRules`); the service calls the policy, never the kind directly. Another person's thread is **404, never 403** (ADR-470 d2).

| Kind | Client side | Accountant side | Staff / operator |
|---|---|---|---|
| `support` | the requester (person-scoped) | none | desk, as today |
| `accountant` | every owner of the profile (`OWNER` membership), read and write | the accountant while their grant is `ACTIVE` on that profile (`accountantSideOf`, §7) | none |
| `document_inquiry` | as `accountant`, and the document must still exist | as `accountant`; only the accountant opens and closes | none |
| `access_request` | owners: approve, decline, end | the grantee (accountant or staff) | staff only for their own requests |

Rules:

- **Opening.** Only an `ACTIVE` grant opens an `accountant` or `document_inquiry` thread, from `/v1/clients/{profileId}/threads` (ADR-343: an accountant's writes live under `/v1/clients`, never under a profile). A client starts or replies from `/v1/threads?profileId=` and may start only where an `ACTIVE` grant exists. Co-owner reads of each other's replies are intended (they co-own the profile).
- **Grant ends** (revoked, left, owner closing: ADR-249): the accountant loses the thread (404); the client keeps it, read-only, labelled "ended". Nothing is deleted: "it was received".
- **Cross-client privacy.** The accountant's inbox is `counterpartyUserId = me AND grant ACTIVE`; a join on the grant, never a list of ids from the client.
- **One thread per accountant and client pair** (kind `accountant`); inquiries and access requests are one thread each.
- **Abuse controls.** Client messages: 20 an hour per thread; accountant messages in an open conversation: 30 an hour per thread; both 429 with `Retry-After`. The client can **block** an accountant (`blockedAt` on the mute row): the accountant's writes then answer 403 `THREAD_BLOCKED` with no detail, the grant is untouched (ending access is a separate act on Sharing). The accountant cannot block a client (they may mute a thread for themselves, state only they see).
- **Cadence is for broadcasts only.** ADR-393's 1/day and 3/week and the 20-sends-a-day cap apply to messages that start a conversation from the accountant (a broadcast, or a message with no client message since their last). A reply while the client has written since is a conversation and is uncapped by cadence; the rate limits above apply. Document inquiries each count toward the monthly cap (MUT-1561 criterion; plan data, MUT-949).
- **Attachments:** the receipts rules (one file per message, existing attachment pipeline and size limits, ADR on uniform upload MUT-1321); a client's file lands in the thread only.
- **Money in messages:** push and lock-screen text carry no amount and no body (as `accountant_message` today and MUT-614); mail carries the first line only when the client's setting allows (MUT-984), otherwise "New message".

### Audit

All audit rows are `AuditEvent` on the thread's profile (`organizationId`), ids and codes only, never text (ADR-470 d7):

- `thread.created`, `thread.message` (sender kind, no text), `thread.closed`, `thread.blocked`, `thread.unblocked`.
- Accountant reads: the existing `accountant.viewed` (once a UTC day per grant) already records the accountant looking at the client's books; thread reads add no row (a reader of their own conversation is not an access event).
- No operator read: accountant threads are invisible to the desk, so there is no `viewed` row to write.
- The client-visible record of access sessions is in §5.

### Mute and the app

Unchanged rule from ADR-394: **mute stops push and email, never the thread; the app always gets it.** A mute row now also covers replies and inquiries from that accountant. Block is the stronger step (above).

## 5. Access requests (MUT-1426): a thread with a grant card

An `access_request` thread has two or more messages (the plain conversation: "I can't see the March receipts, may I look?") and one **card**, a `support_messages` row of kind `card` whose state lives in `support_access_grants`:

```
support_access_grants
  id, threadId (unique FK, cascade), organizationId (the profile),
  granteeUserId, granteeKind  accountant | staff,
  mode        view | act,
  requestedByUserId, requestedAt,
  hours       int  (what the client approved; ≤ max),
  approvedByUserId, approvedAt,
  expiresAt   (approvedAt + hours; null until approved),
  endedAt, endedBy  client | grantee | expiry | system,
  status      requested | active | declined | cancelled | ended
```

Lifecycle: `requested → active (granted for N hours) → ended (expired | revoked by client | ended by grantee)`, or `requested → declined | cancelled`. **Expiry is computed** (`expiresAt <= now`), never trusted to a job; a sweep only writes `endedAt` and the "access ended" card for the record. **Revoke is immediate**: every request re-reads the session row (no cache), so a tap ends it on the next call.

**Starting it.** The grantee requests (accountant from the Client books corner; staff from a support thread with "Ask for access", which creates the request thread with `parentThreadId`), or the client invites ("Let support look" on their own support thread, "Ask <accountant> to help" in Accountant messages). Either way **the client's approval is the only thing that activates it**; there is no path to `active` that the client does not tap, and a request is void after 7 days unanswered.

**What a session admits.**

- **Accountant:** keeps the standing ADR-245 read grant. A session adds **act** only; a view request from an accountant with an `ACTIVE` grant is refused (nothing to grant).
- **Staff:** no standing access today. `view` or `act`. Entering a session needs a fresh operator passkey step-up (ADR-470 d3 keeps support *replies* exempt, but entering a customer's profile is an account action and is not).
- **Time box:** default **2 hours**, maximum **24 hours**, chosen by the client from fixed steps (30 min, 2 h, 24 h). Constants in `access/session-rules.ts`; a plan-limits row later if Basel wants them tunable (MUT-949 pattern). No standing session, no renewal without a new approval.
- **act = default-deny.** A session's `act` writes pass only an allow-list of route groups (records: entries, customers, categories, projects, receipts upload and edit). Always blocked, in any mode: sign-in and security (password, passkey, 2FA, sessions, email change), billing and plan, payment methods, Tax Authority connect and submit, issuing and signing documents, sharing, invites and grants, access requests, API keys and MCP tokens, account or profile deletion, data export and download packs. Read mode additionally hides the secrets ADR-245/258 already hide from an accountant. `view` is the ADR-245 read surface plus what a support session needs (the person's own screens).
- **Banner.** Client: the shell shows "<name> has access until 14:30 · End" on every page (`/v1/me.accessSession`). Grantee: the profile shows "Acting for <profile> until 14:30" (`viewingAs`). Both until it ends; the client's End is one tap, no confirm.
- **Audit the client can read.** Every request made inside a session writes an `AuditEvent` (`access.read` rolled up once per route group per 10 minutes so a page load is not a hundred rows; `access.write` always, one per write) with `sessionId`, route group, entity type and id. `GET /v1/access-sessions/{id}/events` returns them to the owners of the profile and to the grantee; the thread shows a collapsed "What was done" card. The operator reads the same list on the staff console. Never a body, never an amount.
- **Staff naming:** the client sees the staff member as the team label (ADR-470 d10 "team" mask) in messages; in the session banner and audit it shows the team label too, while the console keeps the real operator. An accountant is shown by name.
- **Security review before build** (criterion kept): the build ticket carries a review checklist against `docs/admin-panel/06-SECURITY.md`; MUT-710's pen-test scope gains "access sessions: approval bypass, expiry, revoke latency, allow-list escape, step-up". `ACCESS_REQUESTS` is its own flag (Terraform `access_requests`), separate from `ACCOUNTANT_THREADS`, and **act ships only after the review**; `view` for staff may ship first.

## 6. Quiet hours (MUT-1405) and notifications

MUT-1405 (done) fixed how a send after 21:00 is shown. The thread model **uses the same engine and the same rule**, so the fix carries over instead of being rebuilt:

- **In-app is immediate, always.** A message is in the thread the moment it is written.
- **Push and email follow `nextSendableAt`** (21:00 to 08:30 Asia/Jerusalem, `reminders/quiet-hours.ts`, shared with the phone's vectors): each thread message of kind accountant, document_inquiry or access_request gets `accountant_message_deliveries` rows (APP sent, PUSH and EMAIL pending with `notBefore`). The dispatcher is the one already there; it claims by `leaseUntil`, never by thread.
- **Both directions.** A client's reply at 23:00 reaches the accountant's thread at once and their push and mail at 08:30. Access **approval or revoke notifications are exempt**: a revoke must reach the grantee now, and an access request to the client follows quiet hours (it is never urgent).
- **The sender is told, in the thread, what waits** (the MUT-1405 rule): the sent message shows one line, "Push and email go at 08:30", with the time; nothing else. A thread whose only remaining rows are deferred is never reclaimed by the minute job (the MUT-1405 fix applies to `sends`; for thread messages there is no `SENDING` state to go stale).
- **Moments budget:** accountant threads are outside the system-reminders cap (MUT-601), as accountant messages are (`rules.ts`). One push per thread per 15 minutes (a burst of replies is one buzz; the rest are in-app) and the catalog moment `push.accountant_message` (ADR-441) gates it. Reply email is per message but capped by the mailer's per-recipient limits.
- **Recipient routing.** Client-to-accountant notifications go through one function, `accountantSideOf(store, organizationId)`, today the grant's accountant; MUT-1550 replaces its body with "account manager, else office owner" without touching threads.
- **Reply by mail: not in v1.** The mail says "New message" with a link; its `Reply-To` stays the accountant (ADR-424's second clause stays, its first, "one-way", is overridden). Reply-by-mail into a thread would need ADR-477's token and sender checks for a second kind and is a separate ticket if wanted.

## 7. Office model interface (MUT-1547) and who receives replies

MUT-1547 is not written yet; this design fixes only the **seam** so it can be:

- The thread's accountant side is `counterpartyUserId` plus the function `accountantSideOf(organizationId): userId[]` (who may read and write: today the one grant holder).
- The unique key is `(organizationId, counterpartyUserId)`. If MUT-1547 moves grants to an office, a migration re-keys this to `(organizationId, officeId)` and `counterpartyUserId` becomes "last writer"; threads and messages do not change.
- "The client owner does not see which staff member has access" (MUT-1547): threads already show the accountant by `authorName`; under an office the name becomes the office's display name. That is a copy decision for that ADR; nothing here blocks it.

## 8. Where it shows

- **Client** (portal and phone): profile chip › This profile › **Accountant messages** becomes the **thread list for that profile**: the accountant thread first, then inquiries (tagged with the document, opening it lands on the document) and access requests (a state chip: Requested, Active until 14:30, Ended). Row, unread dot, last line, time. A thread opens in the existing `?thread=` shell overlay (ADR-485), now resolving `kind` from the id. The row is shown for a profile that has an `ACTIVE` grant or any thread (ADR-472 d7 said "every profile where the person received any"; it becomes profile-scoped). The You › "From your accountant" row (MUT-984) goes; the chip is the one door. Unread: `/v1/me.accountantUnread` (a count per profile), beside the unchanged `supportUnread`.
- **Accountant** (portal; phone later): Client books gets, per client, a **Messages** tab on the desk drawer, plus one inbox corner for all clients (unread first, by last message). Compose reuses the existing send drawer (`?messages=`) for broadcasts; the thread composer is for one client.
- **Support stays under You › Help**: `listMine` filters `kind = support`, so the desk's list never shows an accountant thread, and `supportUnread` is unchanged. A support thread shows its related access request as a card.
- **Operator console:** `kind = support` only, plus access-request threads the staff member started (their own, for the card and the session log).

## 9. API sketch (contract bump, OpenAPI)

Client (person): `GET /v1/threads?profileId=&cursor=`, `GET /v1/threads/{id}`, `GET|POST /v1/threads/{id}/messages`, `POST /v1/threads/{id}/seen`, `POST /v1/threads` (start; accountant kind), `POST /v1/access-requests/{id}/approve|decline`, `POST /v1/access-sessions/{id}/end`, `GET /v1/access-sessions/{id}/events`, `POST|DELETE /v1/accountant-messages/blocks/{accountantUserId}`.
Accountant: `GET /v1/clients/threads` (inbox), `GET|POST /v1/clients/{profileId}/threads`, `.../messages`, `POST /v1/clients/{profileId}/access-requests`, `POST /v1/clients/{profileId}/documents/{docType}/{id}/inquiries`.
Staff: `POST /v1/operator/support/threads/{id}/access-request`, `POST /v1/operator/access-sessions/{id}/end`, step-up on enter.
Errors: 404 (flag off, not a participant), 403 `THREAD_BLOCKED`, 409 `ACCESS_NOT_ACTIVE`, 422 `HOURS_NOT_ALLOWED`, 422 `ACT_NOT_ALLOWED` (mode refused), 429, 402/409 `PLAN_LIMIT` (inquiry cap).

## 10. Reuse and impact

- **Reuse:** `SupportRepository` (extended with kind filters, `listForProfile`, `listForAccountant`, reads), `openThread` / `personWrites` generalised into `threads/service.ts` calling kind policies, `Drawer`, the support thread drawer (`src/hosted/support/`), `PlanLimitNotice`, `ClientPicker`, the dispatcher and delivery rows, `mute-token`, `quiet-hours`, `view-touch`.
- **Impact:** `server/src/support/*` (every desk query gains `deskWhere`: queue, `nudgeCandidates`, `metricRows`, `purgeBefore`, `hasUnreadReply`), `accountant-messages/dispatch.ts` and routes, `routes/me.ts`, `auth/middleware.ts` (session admission beside the grant, in `selectProfile` only, ADR-245), the portal's You and chip pages, the phone's `accountant_messages` screens, `events.json` (events first: `accountant_thread_opened`, `accountant_thread_message` {from}, `access_requested`, `access_granted` {mode, hours}, `access_ended` {by}), `qa/features/**`. Retention: the desk's 24-month purge and the 12-month screenshot rule stay `support` only; accountant threads are kept while the profile exists and go with it (cascade); a closing account is purged by the existing path. Data export (Your data) includes the client's threads.
- **Cost:** none new: Resend and FCM as today.
- **i18n:** Arabic first, en and he; minimal copy; no explanatory lines; icons only from our set (an "access" mark may need Claude Design if the set has none).

## 11. QA scenarios (feature ids in `qa/features/portal/accountant-threads.yaml`, `qa/features/ios/accountant-threads.yaml`)

1. `reply-reaches-accountant`: client opens Accountant messages, writes a reply; the accountant's inbox shows it unread, opens it, answers; the client sees it.
2. `mute-keeps-thread`: client mutes the accountant; a new accountant message arrives in the thread, no push or mail is recorded.
3. `block-stops-writes`: client blocks; the accountant's send answers refused; access on Sharing is still active.
4. `after-21-defers`: accountant sends at 22:00; the thread shows "Push and email go at 08:30"; at 08:30 the delivery is sent.
5. `old-messages-migrated`: seeded MUT-977 messages (read and unread, two co-owners) appear as one thread with the right unread per owner.
6. `grant-ends-client-keeps`: the owner ends the accountant's access; the accountant's inbox loses the thread, the client's list keeps it read-only.
7. `access-approve-expire`: accountant requests act; the client approves for 30 minutes; the banner shows on both sides; after expiry a write is refused.
8. `access-revoke-now`: client taps End mid-session; the grantee's next request is refused.
9. `access-blocked-actions`: in an act session, a billing change and a password change are refused; a receipt edit passes and appears in "What was done".
10. `support-list-clean`: an accountant thread and an access request never appear in You › Help.

## 12. Build order and sizes

1. **MUT-1427 (L):** S1 server foundation: migration, kind policies, backfill, dispatcher write-through, routes, flag (opus: permissions and migration). S2 portal lists and drawer, S3 phone screens (sonnet each, after S1's contract is merged).
2. **MUT-1561 (M, own epic):** inquiry kind and document badge, on the S1 foundation.
3. **MUT-1426 (L):** server session admission, allow-list, audit, banners (opus), portal (sonnet); security review gate before `act`.
4. **Contract step** (S): drop `accountant_messages`, after the phone's minimum build moves.

## 13. Open questions for Basel (short)

1. Access time box: default 2 h, maximum 24 h, steps 30 min / 2 h / 24 h. OK, or other numbers?
2. Support staff `act` in v1, or `view` only first and `act` after the security review? (Recommended: view first.)
3. Accountant reply by mail into the thread: leave out of v1? (Recommended: yes.)
4. A client who blocks an accountant: block only the messages (recommended, grant stays) or also end the grant?
