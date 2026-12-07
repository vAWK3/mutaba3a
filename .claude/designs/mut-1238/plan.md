# MUT-1238 support desk: technical plan (epic-ops planner, 2026-12-07)

Source of truth is Jira (epic Shape, ticket descriptions, "Plan (epic-ops planner)" comments). This file is the long form those comments point to. Design doc: `docs/designs/support-system.md` (approved 2026-12-04). Research: `research.md`. UX: `ux.md` and `wireframes.html` (after Basel's pick).

## Build order

1. **MUT-1240 S1a** API and data model (server). Opus.
2. **S1b** mail, alerts, sweep (server). Sonnet. After S1a.
3. **S1c** portal Ask drawer and Your messages. Waits for the wireframe pick. After S1a.
4. **S1d** operator console desk. Waits for the pick. After S1a.
   S1a-S1d (plus S1b) are the launch cut. Ship behind `SUPPORT_DESK_ENABLED` (off) until all four are merged and the security review is done.
5. **MUT-1242 S3** reply by email (server). After S1b.
6. **MUT-1246 S7** support numbers: server endpoint and weekly mail (server). After S1a.
7. **MUT-1244 S5a** AI draft endpoint (server). Opus. After S1a.
8. **S5b** console AI draft button. Waits for the pick. After S5a and S1d.
9. **MUT-1241 S2** phone (Flutter). Waits for the pick. After S1a.
10. **MUT-1243 S4** Help per feature (portal); **S4 phone** after MUT-677. Wait for the pick.
11. **MUT-1245 S6** calls. Waits for the pick and the calendar decision.

## Technical decisions (planner, RULES §3)

D1. **Own tables, not accountant-messages.** `support_threads`, `support_messages`, `support_saved_replies`, `support_settings` (a singleton row). UUID ids, snake_case `@@map`, as everywhere in `schema.prisma`. One migration in S1a: `YYYYMMDDHHMMSS_mut1240_support_desk`.

D2. **Staff are operators.** A support owner is a `User` with `operatorAt` set. The name a person sees on a reply comes from a new nullable `users.support_name` column (edited at `/operator/you`). If it is empty, the user's first name is used (pending Basel's answer on the name).

D3. **Step-up.** Support writes are not account actions: reply, note, assign, status, priority and saved-reply CRUD under `/v1/operator/support/*` are exempt from the passkey step-up. `operator-gate.ts` gets an exempt **prefix** list beside `OPERATOR_STEP_UP_EXEMPT`. Every account action launched from a thread still goes through its own step-up route. This needs an ADR, and it is why S1a builds on Opus.

D4. **Audit.** Operator reads of a thread that belongs to a profile write an `AuditEvent` (`entityType: 'support_thread'`, action `support.thread.viewed`, at most one per operator, thread and hour). Writes always audit: `support.reply`, `support.note`, `support.assign`, `support.status`. `AuditEvent.organizationId` is required. Threads without a profile (signed-out, or account-level) use the requester's personal organization when there is one. If there is none, the event is skipped, and a comment in code says why.

D5. **Context pack.** It is stored in a `jsonb` column `context` and validated by a strict zod schema (`server/src/support/context-pack.ts`). Allowed keys: `plan, locale, platform ('web'|'ios'|'android'), appVersion, route, screen, lastErrorId, lastRequestIds (max 5), guideId`. Unknown keys are dropped, and strings are capped at 200 characters. The server adds `plan` and `locale` from its own data rather than trusting the client. `null` means the person removed the line. The fields never hold amounts, names or document text.

D6. **Categories and priority.** `SupportCategory` enum: `signin, money, tax_authority, security, how_to, billing, idea, other`. P1 = signin, money, tax_authority, security. P2 = how_to, billing, other. P3 = idea. Priority is derived on create and an operator can change it. Security threads carry `incidentLink` = the incident-procedure doc URL, shown in the console.

D7. **Clock.** `server/src/support/clock.ts` is a pure function: `replyBy(openedAt, priority, settings)` and `workingMinutesBetween(a, b, settings)`. Settings: timezone `Asia/Jerusalem`, working days, start and end times, and a holiday date list, all in `support_settings` with the defaults pending Basel (Mon-Fri 09:00-17:00). Budgets: P1 = 4 working hours, P2 and P3 = 1 working day (= the day's working minutes). It is stored on the thread as `reply_by` (timestamptz) and recomputed only when the priority changes. `first_reply_at` is set by the first staff reply that is not a note. Thread states derived for the UI: `on_time`, `due_soon` (<25% of the budget left), `late`.

D8. **Statuses.** `open`, `waiting_on_person`, `closed`. A person's message on a closed thread reopens it and starts a new reply-by. Closing needs an outcome: `product_fix | guide | answer`.

D9. **Endpoints (OpenAPI, `@hono/zod-openapi`).** Person (session auth): `POST /v1/support/threads` (category, body, context, profileId?; Idempotency-Key), `GET /v1/support/threads` (mine, paginated by `pagination.ts`), `GET /v1/support/threads/{id}` (notes excluded), `POST /v1/support/threads/{id}/messages`, `POST /v1/support/threads/{id}/seen`. Public: `POST /v1/support/public` (email, category, body, Turnstile token, ip rate limit). It creates a thread with `requesterEmail` and no user, and the local-mode portal calls it over the network rather than the local Hono app. Operator: `GET /v1/operator/support/threads` (filter: mine, unassigned, p1, status; sort: reply_by asc), `GET …/{id}` (with context and the requester's account summary: plan, created, profile count, no money), `POST …/{id}/messages` (kind `reply | note`), `POST …/{id}/assign`, `POST …/{id}/status`, `POST …/{id}/priority`, `GET/POST/DELETE /v1/operator/support/saved-replies`, `GET/PUT /v1/operator/support/settings`. Errors: 404 on someone else's thread (never 403), 409 on closing without an outcome, 422 on validation, 429 on rate limits.

D10. **Switch.** Config `SUPPORT_DESK_ENABLED` (env, Terraform variable `support_desk`, default false in `production.tfvars.example`, the same pattern as `accountant_trials`). When it is off, the person-facing and public routes answer 404 and `/v1/me` leaves `support` out of `capabilities`. Operator routes stay on, so staff can test.

D11. **Mail.** New `MailTemplateId`s in `templates/copy.ts`, ar/en/he: `support_received` (the reply-by time in the person's locale, 24-hour, Levantine months), `support_reply` (the staff name, the reply text, a link to the thread or, for signed-out people, the text only), `support_alert_p1` (to operators), `support_nudge` (to operators). They are transactional and not opt-out categories. They go through the existing `createMailer` caps.

D12. **Sweep job.** `POST /jobs/v1/support/sweep` (`jobAuth`), every 10 minutes from Cloud Scheduler (Terraform in `server/infrastructure/terraform`). It nudges the owner, or all operators when nobody owns the thread, once per thread when it enters `due_soon` (`nudged_at`), and again once when it goes `late`. In the same job it purges per retention (default pending Basel: 24 months after `last_message_at`). Account erasure deletes threads through the existing purge path (cascade on user and organization; `requesterEmail` threads stay until retention).

D13. **Push.** It adds `PushKind` `'support_reply'` (to the person, used by S2) and `'support_alert'` (to operators' own devices for P1 and nudges). `PushService.notifyUser` is reused.

D14. **Telemetry.** Server PostHog events through `telemetry-gate.ts`: `support_thread_opened {channel, category, has_context}`, `support_first_reply {working_minutes, within_promise, priority}`, `support_thread_closed {outcome}`. They carry no message text and no email.

D15. **Inbound mail (S3).** It reuses the Cloudflare Email Worker, the HMAC envelope and the Cloud Task pipeline (`email/inbound/`). A new address `support@mtb3a.cloud` and replies addressed `reply+<threadToken>@mtb3a.cloud`. The token is 128-bit random, stored hashed on the thread, and set as `Reply-To` on `support_reply` mail. `classify.ts` routes `reply+*` and `support@` to `server/src/support/inbound.ts`. It strips quoted history (a reply-parser util), keeps text only (attachments are dropped and noted in the thread), and checks that the sender's address matches the thread's requester. A mismatch becomes a new thread flagged `unverified_sender`. A known sender writing to `support@` with no token opens a new thread under that user. Worker routes go in `docs/operations/before-release.md`.

D16. **AI drafts (S5a).** It reuses `server/src/receipts/ai/provider.ts` (Anthropic or Vertex Claude, chosen by config). `POST /v1/operator/support/threads/{id}/draft` returns `{text, sources[], refused?: reason}`. The input is the thread text, the context pack and published guide JSON (`src/content/guides`, copied into the server build as data). It never includes the person's account data. A refusal list (money amounts, tax advice, refunds, account changes, legal) returns `refused` with a reason and no text. Kill switch: `SUPPORT_AI_DRAFTS_ENABLED`. An eval set of 20 must-answer and 10 must-refuse questions sits in `server/src/support/__evals__`, run by `npm --prefix server run eval:support` (not in CI, because it calls the model). Drafts are never sent automatically, and a draft used in a reply is logged with `draftUsed: true` on the message.

D17. **Metrics (S7).** `GET /v1/operator/support/metrics?from&to`: first-reply-within-promise %, P1 median working minutes, threads per active customer per month, the outcome mix, and the top categories. Plus a Monday 08:00 `support_weekly` mail to operators. `support_settings.hourly_cost_minor` (₪60 = 6000 agorot until Basel sets it) gives a cost per customer.

## Security review before S1 ships
It covers the public endpoint (Turnstile, ip limit, body size cap of 5,000 characters, no HTML; text is rendered as plain text everywhere), IDOR on thread ids (404), the D3 exemption, the D5 allow-list, and mail-header injection (no person-supplied text in headers). The reviewer is the QA agent's `/cso` pass on S1a.

## Adversarial review (planner, 2026-12-07)
- Public ask could turn the acknowledgement into a spam relay: `support_received` never echoes the person's text; at most 3 acknowledgements per address per hour (MUT-1374 AC 9).
- Operator alert mail and push carry no message text (MUT-1374 AC 10).
- Spoofed From on inbound mail: a token plus a sender match, and a mismatch opens a flagged new thread (MUT-1242).
- AI drafts: the human always sends; a refusal list; evals gate done (MUT-1244).
- The step-up exemption is limited to the `/v1/operator/support/` prefix; account actions keep step-up (MUT-1240 AC 8).

## Ticket map
| Slice | Ticket | State after planning |
|---|---|---|
| S1a API | MUT-1240 | Planned (opus, M) |
| S1b mail and sweep | MUT-1374 | Planned (sonnet, S) |
| S1c portal Ask | MUT-1384 | Backlog, waits for the pick |
| S1d console desk | MUT-1385 | Backlog, waits for the pick |
| S2 phone | MUT-1241 | Backlog, waits for the pick |
| S3 reply by email | MUT-1242 | Planned (sonnet, M) |
| S4 portal | MUT-1243 | Backlog, waits for the pick |
| S4 phone | MUT-1387 | Backlog, waits for the pick and MUT-677 |
| S5a AI draft API | MUT-1244 | Planned (opus, M) |
| S5b console Draft | MUT-1386 | Backlog, waits for the pick |
| S6 calls | MUT-1245 | Backlog, waits for the pick and the calendar answer |
| S7 numbers | MUT-1246 | Planned (sonnet, S) |
| S0 | MUT-1239 | Basel's task; nothing depends on it in code, but the copy says "one working day" only once it is live |
