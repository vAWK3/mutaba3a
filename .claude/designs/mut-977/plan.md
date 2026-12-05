# MUT-977 Accountant messages: technical plan

epic-ops planner plan-mut-977-mac2, 2026-12-03. Branch `plan/mut-977` (local only). Every technical choice below is
the planner's (RULES §3). Items marked *pending Basel* are in his decision inbox.

## 1. Build order

```
979 copy deck ─┐
980 templates ─┼─> 981 send/schedule/deliver ─┬─> 983 portal send + lists ─┐
               └─> 982 portal library/editor  │   984 portal client side   ├─ (pick A/B/C gates the UI tickets)
                                              └─> 985 phone client side ───┘
986 spike (Meta) ─> Basel go/no-go ─> 987 connect WhatsApp (shared with MUT-1081) ─> 988 WhatsApp templates + send
978 = this plan + ADRs + lawyer question (closes on Basel's pick)
```
Server flag: `ACCOUNTANT_MESSAGES` (Terraform `accountant_messages`, default off; off → every route and job 404).
WhatsApp flag: `ACCOUNTANT_WHATSAPP` (default off). Portal and phone show the entry only when `/v1/me.features.accountantMessages`.

## 2. Data model (migrations additive, in MUT-980 / MUT-981)

```prisma
model AccountantMessageTemplate {      // MUT-980
  id               String   @id @db.Uuid
  accountantUserId String   @db.Uuid          // owner; cascade with the user
  name             String   @db.VarChar(80)
  currentVersion   Int
  copiedFromStarter String? @db.VarChar(40)   // starter key, for analytics only
  archivedAt       DateTime?
  createdAt        DateTime
  updatedAt        DateTime
  @@index([accountantUserId, archivedAt])
  @@map("accountant_message_templates")
}
model AccountantMessageTemplateBody {  // one row per version × language
  templateId String @db.Uuid
  version    Int
  locale     String @db.VarChar(5)    // ar | en | he
  body       String @db.VarChar(1000) // tokens {{clientName}} … ; never logged
  createdAt  DateTime
  createdByUserId String? @db.Uuid
  @@id([templateId, version, locale])
  @@map("accountant_message_template_bodies")
}
model AccountantMessageSettings { accountantUserId String @id @db.Uuid; officeName String? @db.VarChar(80); updatedAt DateTime; @@map("accountant_message_settings") }

model AccountantMessageSend {          // MUT-981
  id               String @id @db.Uuid
  accountantUserId String @db.Uuid
  templateId       String? @db.Uuid
  templateVersion  Int?
  bodies           Json                 // {ar?,en?,he?} snapshot with tokens (one-off messages have no template)
  filter           Json                 // the original Who choice, stored as given
  status           String @db.VarChar(16) // SCHEDULED | SENDING | SENT | CANCELLED (CHECK)
  scheduledFor     DateTime
  whatsapp         Boolean @default(false)
  recipientCount   Int
  idempotencyKeyDigest String @unique @db.VarChar(64)
  createdAt DateTime; sentAt DateTime?; cancelledAt DateTime?
  @@index([status, scheduledFor])
  @@index([accountantUserId, createdAt])
  @@map("accountant_message_sends")
}
model AccountantMessage {              // one per send × client book × owner: what the client reads
  id             String @id @db.Uuid
  sendId         String @db.Uuid
  organizationId String @db.Uuid       // the client book
  recipientUserId String @db.Uuid      // the owner who reads it
  accountantUserId String @db.Uuid
  locale         String @db.VarChar(5)
  body           String @db.VarChar(1200) // filled text
  missingVars    String[]               // what fill() dropped (accountant's view only)
  readAt         DateTime?
  createdAt      DateTime
  @@unique([sendId, organizationId, recipientUserId])
  @@index([recipientUserId, createdAt])
  @@map("accountant_messages")
}
model AccountantMessageDelivery {
  messageId String @db.Uuid
  channel   String @db.VarChar(10)   // APP | PUSH | EMAIL | WHATSAPP (CHECK)
  status    String @db.VarChar(10)   // PENDING | SENT | FAILED | SKIPPED (CHECK)
  reason    String? @db.VarChar(32)  // closed list: MUTED, NO_DEVICE, NO_EMAIL, CLAIMED_WITH_PUSH, CADENCE, QUIET_HOURS_DEFERRED, NO_OPT_IN, NO_NUMBER, TEMPLATE_NOT_APPROVED, PROVIDER_ERROR, CAPPED …
  notBefore DateTime?                // quiet-hours deferral
  attempts  Int @default(0)
  providerRef String? @db.VarChar(128) // FCM / Resend / Meta id
  updatedAt DateTime
  @@id([messageId, channel])
  @@index([status, notBefore])
  @@map("accountant_message_deliveries")
}
model AccountantMessageMute { recipientUserId String @db.Uuid; accountantUserId String @db.Uuid; source String @db.VarChar(16); createdAt DateTime; @@id([recipientUserId, accountantUserId]); @@map("accountant_message_mutes") }
```
All of these go in the purge catalog (`PURGE_*`). Retention: sends and deliveries 13 months (the daily prune job, ADR-281 d12).
Client messages stay until the recipient's account closes, and also after the grant ends. They were received.

## 3. API (OpenAPI, additive; contract bump `-mut980`, `-mut981`, `-mut984`)

Accountant: session-only, under `/v1/clients` (ADR-343 d1), and each one checks the Accountant plan (`assertClientReadable`):
- `GET|POST /v1/clients/message-templates`, `GET|PATCH /v1/clients/message-templates/{id}` (PATCH needs
  `If-Match: <version>` and writes version+1), `POST …/{id}/archive`, `GET /v1/clients/message-templates/starters`,
  `POST /v1/clients/message-templates/starters/{key}/copy`.
- `GET|PUT /v1/clients/message-settings` `{officeName}`.
- `POST /v1/clients/messages/preview` `{bodies|templateId, profileId, locale?}` → `{text, missing[]}`.
- `POST /v1/clients/messages/recipients` `{filter}` → `{count, recipients[{profileId, name, locale, missing[], channels, excluded?}], cap{used, limit, after}}`.
  This is the **one** resolver (`resolveRecipients`) that the send also calls.
- `POST /v1/clients/messages/test` → to the accountant (app row, plus push or email).
- `POST /v1/clients/messages` `{message, filter, confirmedIds[], sendAnyway[], scheduledFor?, whatsapp?}` with `Idempotency-Key`.
  If the resolver's ids at commit ≠ `confirmedIds`, it returns 409 `RECIPIENTS_CHANGED`. Over the cap it returns 402 with the MUT-733 body.
  A time 21:00–08:30 or in the past gives 422 `QUIET_HOURS` or `PAST`.
- `GET /v1/clients/messages?state=scheduled|sent`, `GET /v1/clients/messages/{id}`, `POST …/{id}/cancel`,
  `POST …/{id}/messages/{messageId}/retry`.

Client: person-level, independent of the organization:
- `GET /v1/me/accountant-messages?cursor=`, `GET /v1/me/accountant-messages/{id}`, `POST …/{id}/read`,
  `unreadAccountantMessages` on `GET /v1/me`.
- `GET /v1/me/accountant-message-mutes`, `PUT /v1/me/accountant-message-mutes/{accountantUserId}` `{muted}`.
- One-click: `OPT_OUT_MAILS` gains `accountant-messages`, with a token signed for **(person, accountant)**
  (extends ADR-384's per-mail HMAC with a scope), at `/mail-off?mail=accountant-messages&a=<accountantUserId>`.

Jobs (ADR-184 pattern): `POST /jobs/v1/accountant-messages/dispatch` every minute. It claims due SCHEDULED sends
(a guarded `updateMany` SCHEDULED→SENDING) and PENDING deliveries whose `notBefore` has passed, up to 200 a run. "Send now" also
starts a dispatch in-process after commit (fire and forget). The minute job is the backstop. A send stuck in SENDING for 10 minutes
is picked up again; deliveries are idempotent per (messageId, channel).

## 4. Rules in code

- **fill(body, vars)** (`server/src/accountant-messages/fill.ts`, pure, ported from Malafat `saved-reply.ts`): it replaces
  the known tokens and drops an unknown or empty token along with the space or punctuation glued to it, so the text never shows `{{ }}`. It returns
  `{text, missing[]}`. Bidi: each filled value is wrapped in FSI…PDI (U+2068/2069), so a Latin business name inside
  Arabic text doesn't flip the sentence. Unit-tested: all present, missing, unknown, Arabic+Latin, a body that is only a variable.
- **Variables** (closed list): `clientName` (owner displayName), `businessName` (organization name), `accountantName`,
  `officeName` (settings; dropped when empty), `vatPeriod` (Levantine month range from the IL pack via `getLocale`),
  `vatDueDate` (pack `IL_VAT_FILING_DUE_DAY`, the current or next period; dropped for a yearly period without a date).
- **No amounts** (ADR-159 §5): save and send refuse a body with a currency sign or code (₪ $ € JD ILS USD EUR JOD
  شيكل دينار دولار) beside a number, returning 422 `AMOUNT_NOT_ALLOWED`. This is a light guard, not a classifier.
- **Language per recipient**: the owner's locale, then ar, en, he, using the first that has a body.
- **Channels** (ADR draft C below): APP always. PUSH when the owner has a live `PushDevice`. EMAIL when the owner has no
  live device or hasn't claimed the account, and isn't muted. WHATSAPP when the send ticks it, the accountant is connected,
  the template is approved, and the client has a number, has opted in and isn't muted (MUT-988).
- **Cadence (ADR draft D, *pending Basel*)**: an accountant can message a given client book at most **once a
  day and 3 times a week** (Jerusalem days; the week runs Sunday to Saturday). Clients over that are listed in Check as "Already messaged today" or "this week"
  and left out. Accountant messages are a person's own accountant speaking. **Amended by Basel 2026-12-04 (MUT-1222 Q2):**
  they **spend from the shared moments budget** (catalog class `accountant`, MUT-1247: each push send writes a
  `moment_events` row, so a week with an accountant message gets fewer tips) but are **never blocked or delayed by it**;
  this cadence cap stays their only limit. They no longer sit outside the budget as ADR-385's opt-in does. Push and email never go out 21:00–08:30. They wait until 08:30
  (`notBefore`) while the app row lands at once. Scheduling is offered 08:30–20:30 only.
- **Abuse caps**: 20 sends a day per accountant, and the mailer's per-recipient cap (ADR-174 d3) still applies.
- **Monthly cap (*values pending Basel*)**: a new `LIMIT_FIELDS` entry `accountantMessagesPerMonth` and meter
  `ACCOUNTANT_MESSAGES` (ADR-281). One unit = one client book that receives the send (40 clients = 40, however many owners).
  Counted at **dispatch**, in the dispatch transaction (`recordUsageManyTx`: n events, one conditional `count + n <= cap`).
  Check and schedule validate `used + scheduled-this-month + n <= cap`. The plan is the accountant's payer plan (`payerPlanOf`);
  while `ACCOUNTANT_PLAN` is off, that's their Starter/Solo/Business/Firm plan. Over the cap follows MUT-733 (one gift
  per account per meter, then hard). Proposed starting values: Starter 100, Solo 300, Business 1,000, Firm 3,000.
- **Lock screen**: the push never carries text, names or amounts. `PushKind` gets `accountant_message`, the body is the
  deck line, and the data is `{messageId}`. With App Lock on, the phone already swaps to generic text.
- **Never logged**: bodies and filled text are never logged or put in Sentry breadcrumbs. Structured logs carry ids,
  counts and outcomes only.

## 5. Telemetry (portal and phone, opted in, release-only; contract in `docs/analytics/events.json` first)

`acct_msg_send_started {entry}`, `acct_msg_step_viewed {step}`, `acct_msg_sent {recipients_bucket, scheduled, used_template, channels}`,
`acct_msg_scheduled_cancelled`, `acct_msg_template_saved {from_starter}`, `acct_msg_test_sent`,
`client_acct_msg_opened {source: push|email|list}`, `client_acct_msg_muted {source: settings|email}`.
Success = share of desk-active accountants with ≥1 send a month; median client open within 24 h; mute rate < 5%.
The server sends no analytics (ADR-090). Send counts come from the sends table.

## 6. ADR drafts (to DECISIONS.md in MUT-978; numbers taken at merge)

- **A · Accountant-written templates are data.** Templates the accountant writes are versioned rows, one per language. This revisits
  ADR-174 d2 ("templates are server-rendered records") **for this channel only**: the mail frame stays a code template
  (`accountant-message`) that wraps the filled text, escaped, with no HTML from the accountant. Starters are code data
  (`server/src/accountant-messages/starters.json`), copied into a row when used or copied.
- **B · One-way.** No replies or threads. The email's Reply-To is the accountant's own address (ADR-174 d6 allows it). A WhatsApp
  reply isn't shown in MTB3A. STOP sets the mute (MUT-988). MUT-1081 owns inbound WhatsApp receipts.
- **C · Channel rules** as in §4, with the per-message, per-channel delivery row and retry for one row.
- **D · Accountant-message cadence** (*pending Basel*): 1 a day and 3 a week per accountant per client book, outside the
  MUT-601 system cap, quiet hours deferred to 08:30, a generic lock screen.
- **E · Mute** per (client person, accountant) on email and WhatsApp. The app always gets the message. A one-click scoped token
  (extends ADR-384). The mute is also the s.30A unsubscribe if the lawyer calls these messages commercial, so the build
  doesn't wait for the answer.
- **F · WhatsApp connection is one per accountant, shared with MUT-1081.** MUT-987 builds the Embedded Signup
  connection (WABA id, phone number id, token encrypted on the CMEK pattern, ADR on MUT-381) once. MUT-1081's inbound receipts
  reuse it and add only the webhook subscription and the number-to-profile map. The spike MUT-986 also answers 1081's
  coexistence question.

## 7. Review (`/plan-eng-review` checklist, done by the planner)

| Finding | Fix taken |
|---|---|
| The preview count and the send could drift (a grant ends between Check and Send) | `confirmedIds` + 409 `RECIPIENTS_CHANGED`; a scheduled send keeps its snapshot minus grants no longer ACTIVE at dispatch (SKIPPED `GRANT_ENDED`) |
| Double send on a retry or two dispatchers | guarded status claim + unique (send, org, owner) + (message, channel) PK + mailer idempotency key `acct-msg:<messageId>:EMAIL` |
| Cap race on two parallel sends | conditional counter upsert in the dispatch transaction (ADR-281 d6) |
| The text could leak via logs or Sentry | a log redaction test asserts no body field reaches the logger; Sentry `beforeSend` already strips request bodies (MUT-148) |
| Cross-client leak | a client reads only rows where `recipientUserId = me`; the client read API has no recipient list; a test pins the serializer keys (Malafat MAL-468 lesson) |
| A huge send blocks the request | send-now only creates rows (n ≤ 400 client books, batched inserts); delivery happens in the dispatcher, 200 per run |
| HTML injection in email | the body is plain text, escaped into the frame, with line breaks → `<br>` only |
| Quiet hours across DST | `reminders/quiet-hours.ts` vectors reused |
| Hebrew behind the build flag (ADR-376) | a he body is only offered when the accountant's portal has Hebrew on; a recipient with locale he and no he body falls back (§4) |
| Unclaimed client and email | the provisioned address is the one the claim link went to; a bounce suppresses it (ADR-174 d4) and the delivery is FAILED `SUPPRESSED`, with no retry |
