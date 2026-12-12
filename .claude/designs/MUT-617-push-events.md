# MUT-617: push for the server events the phone can't know offline (epic MUT-1222)

**Problem.** The phone's local reminders are planned from the last sync. They can't react to a receipt that finished reading, an accountant who accepted or asked, or a period an owner marked ready, and they go stale when the person works in the portal. Basel chose local first, push later (2026-11-14); phase 1 shipped.

**Already built (MUT-780, ADR-350..352, MUT-1247):** `push_devices` (one row per signed-in phone session, never read back, deleted on sign-out, cascade on account close, dropped when the platform reports the token invalid), the FCM v1 sender (APNs is FCM's transport on iOS, ADR-350: the APNs auth keys sit in the Firebase project), `PushService.notifyUser`, the moments ledger row per send, the push budget. Nothing in this ticket changes the registry or the sender.

**Acceptance criteria → how.**
1. Tokens per device, deleted on sign-out, account close, invalid feedback: already true; held by `routes-push-devices.test.ts`, `prisma-account-purge-catalog.test.ts`, `push.test.ts`. No change.
2. Pushes only for the four events, under the local reminders' caps, quiet times, learned slot, lock-screen rules: **new `push/event-push.ts`** (one door in front of `notifyUser`). Events: `receipts_ready` (reader finished, to the uploader), `accountant_accepted` and `receipts_asked` (to each owner of the profile), `period_ready` (to each accountant with an active grant: the owner's Done is the only "period ready" event the server has; there is no separate acknowledgement step).
3. A push replaces the local reminder: the push carries `data.replaces` and `GET /v1/me/moments/push-plan` lists `serverPushesSent` (last 48 h, moment id and time). The phone drops its own reminder for the same thing when the push was sent.
4. Telemetry release-only (ADR-236): untouched, the server sends no analytics (ADR-090); counts only in logs. No content stored: the only record is the moments ledger's `sent` row (moment id, time).

**Gate order (first match skips; a skipped event is not sent later, the phone's local reminder still covers it):** push off; operator switch for the moment off; person gone; person's own switch (receipts: Reminders › Receipts; the three accountant events: the accountant-notices mail category); quiet hours 21:00–08:30 in the person's zone; receipts only: a day off, outside a fixed best time (or the learned push hour when MOMENTS_LEARNING gives one); the push budget's per-day cap (local and server pushes count together).

**Why no queue.** Holding a push until the slot needs a table and a sweep (a migration, a scheduler job). Local reminders already fire at the person's slot, so a skipped push loses nothing the person had. Revisit if the skip counts in the logs show most receipts pushes skipped.

**Catalog 1.10.0:** `push.receipts_ready` (service), `push.accountant_accepted`, `push.receipts_asked`, `push.period_ready` (accountant). The phone's copy must be re-synced.

**Lock screen.** Title MTB3A / متابعة; the body says what happened, no name, count, amount or text, ar/en/he.

**Privacy.** The policy gains one device-token line (what is stored, why, deleted on sign-out, on account close and when the OS reports it invalid). Wording on the Review Desk for Basel; the policy page versions and re-accepts per `mut-732-legal-publish-state`.

**Operator steps** (`docs/operations/before-release.md`): APNs auth keys uploaded to the Firebase project; the API's service account holds `roles/firebasecloudmessaging.admin` on `mtb3a-barmajiyat`; no secret in the repo.

## QA scenarios
1. An owner's accountant accepts the invite: the owner's phone shows «محاسبك قبل الدعوة»; tapping opens Sharing.
2. The accountant asks for missing receipts: the owner's phone says so; tapping opens the receipts to review.
3. The owner taps Send to my accountant: the accountant's phone says a period is ready; tapping opens that client's books.
4. A receipt finishes reading: the uploader's phone says the receipts are ready; the phone's own receipts reminder for that day does not also fire.
Push needs a real phone and APNs/FCM: these four are `manual: true` in the QA catalog; the server and phone logic are covered by tests.
