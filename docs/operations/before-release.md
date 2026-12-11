# Before release: operator steps not done yet

`make release web` and `make release server` print the open items for their target here, just
before they ask to deploy. One item per line, starting with `- `. Delete an item once it's done, and
record the date where the item says.

## Basel's checklist

What only Basel can do, in order. Tick a line with its date when it's done. Each line points to the item below
that has the detail. `make release` doesn't print this section.

### Every shell

From `mini-crm/`: `source scripts/prod-env.sh`. It exports `GCP_PROJECT_ID`, `CLOUDSDK_CORE_ACCOUNT`, `URL`,
`MUTABA3A_ADMIN_TOKEN`, `STRIPE_SECRET_KEY` and `MUTABA3A_JOB_TOKEN` from Secret Manager (the project production runs
in, from `config/gcp.json`: `mtb3a-production` until the me-west1 move's C3, then `mtb3a-production-il`)
and prints ✓ or ✗ per name, never a value. Then run the scripts from `server/`. The `users` scripts
(`billing:*`, `signups:*`, `users`) talk to localhost unless you pass `--url "$URL"`.

Any other secret: `gcloud secrets versions access latest --secret=<name> --project=mtb3a-production`.
The names are `mutaba3a-api-` + `admin-token`, `database-url`, `forwarder-token`, `front-door-token`, `job-token`,
`oauth-derive-key`, `resend-api-key`, `resend-webhook-secret`, `sentry-dsn`, `session-pepper`, `stripe-secret-key`,
`stripe-webhook-secret`, `turnstile-secret`, `two-factor-seal-key`, `inbound-hmac-secret`. A `gcloud` "permission denied" means sign in
again: `gcloud auth login barmajiyatltd@gmail.com`.

### Done

- [x] 2026-11-26: the auth-events sink checked (MUT-710).
- [x] 2026-11-26: `software_house_vat_id` and `software_house_name` in `production.tfvars` (MUT-569).
- [x] 2026-11-27: the live catalog, `billing:plans -- --apply --live`: nothing to change (Stage 1, step 3).
- [x] 2026-11-28: `billing:product-tiers`: 4 live products, each with its tier (business, solo, firm, freelancer), 0 subscriptions.

### Before the next release (Stage 1)

- [ ] **MUT-1239 (epic MUT-1238): the shared support mailbox, the one-working-day rule and the contact log. No code, nothing in the
      release.** Basel's steps, in order, are in `docs/operations/support-mailbox.md` §6: share `info@mtb3a.com` with the assistant (Read
      and manage + Send as), create the P1/P2/P3/Owner/Done categories, add the four saved replies
      (`support-saved-replies.md`; approve the Arabic and Hebrew first) as My Templates on both accounts and, once `support_desk`
      is on, in the desk's saved replies, create the contact log sheet from `support-contact-log-template.csv` and back-fill it
      from the start date, agree the assistant's sweep days (Tue/Thu proposed). The internal pilot offer now says one working
      day; the terms and the privacy policy still say 2 working days and change only on his word (a new terms version is a
      re-accept). After ten log rows, share the sheet in MUT-1238.
- [ ] **MUT-832 (TD-251, ADR-194 amendment): a device session always rotates its token on a password change. At the release that ships it, raise the production phone floors first.**
      Set `ios_min_build` and `android_min_build` in `production.tfvars` to the new phone release's build (known only at release;
      today they are 27, set for MUT-850), and run `make release server` with `ALLOW_MIN_BUILD_CHANGE=IOS_MIN_BUILD,ANDROID_MIN_BUILD`
      (MUT-850's guard). Until the floor is at or above the first build that reads the 200 `{ token }` (MUT-262), a phone below it
      that changes its password is signed out once and signs in again. Undo: DEPLOYMENT.md "Undo a bad floor". No migration.
- [ ] **MUT-1642 (API 1.363.0-mut1642, contract 2.87.0), pilot: keep `TAX_AUTHORITY_ENV` unset on the production API**
      until the software registration (MUT-567) and SHAAM production (MUT-638) are done. Unset = every ₪5,000+ tax invoice
      takes a typed allocation number, the setup's Tax Authority step offers no Connect, and the issue panel says automatic
      numbers are coming. No migration, no flag.
- [ ] **MUT-1436 (API 1.357.0-mut1436, ADR-493), dark: flag `document_sms` (Terraform), needs `document_send`. No migration.**
      Before turning it on: open the SMS provider account (Israeli provider) and register sender id `MTB3A`; add a version to
      the secrets `mutaba3a-api-sms-provider-api-key` and `mutaba3a-api-sms-dlr-secret`; set `sms_provider_url`; give the
      provider the receipt URL `https://<api origin>/v1/sms/dlr` (signature header `x-sms-signature`, hex HMAC-SHA256 of the
      body); route `/d/*` on the portal origin to the API (the short link in the text). `SMS_PROVIDER=http` expects
      `POST {url}` with a bearer key and `{ to, text, sender }`, answering `{ id }`: confirm the chosen provider's API matches
      or adapt `server/src/sms/transports/http.ts`. Allowances are plan data (`documentSmsPerMonth`: Business 50, Firm 200).
- [ ] **MUT-1633 (API 1.361.0-mut1633, ADR-495): migration `20261210200000_mut1633_letterhead_sign`.** Additive only:
      `issuer_details.accent` (null), `signLine` (default false), `signerName` (null); `issuing_setup.signatureId` and
      `stampId` (null); new table `issuer_sign_images`. Nothing to run by hand; merging it restarts the main dev server. No
      flag for the data; printing it waits for `DOCUMENT_LOOK_V2` (MUT-1614).
- [ ] **MUT-1621 (API 1.353.0-mut1621, ADR-492): migration `20261210120000_mut1621_customer_kind`.** Additive (a `CustomerKind`
      enum, `customers.kind` default PERSON, `customers.contactName`, `issuer_details.offerSendAfterIssue` default false) and
      a backfill UPDATE: customers whose tax number starts 51, 52 or 58 become BUSINESS. Nothing to run by hand; merging it
      restarts the main dev server. No flag: the setting is exposed only with `DOCUMENT_SEND`.
- [ ] **MUT-1456 (API 1.329.0-mut1456, ADR-475), partial and dark: migration `20261208120000_mut1456_project_fields`.**
      Additive only (project dates and notes, an empty map table, a list index); nothing to run. Keep `PROJECTS_V2`
      (Terraform `projects_v2`, default false) off: the data migration it needs (nullable customer, groups → projects)
      is on branch `feature/mut-1456-projects-full`, not released.
- [x] 2026-11-28: **Stripe › Developers › API keys › the API's restricted live key, in one edit.** Write on Products, Prices,
      Tax Rates, Coupons, Subscription Schedules, Invoices and Invoice items; Write on Subscriptions, Customers (with
      search), Checkout Sessions and Customer portal kept. (MUT-702 B, 703, 734, 532, 531, 764.)
- [x] 2026-11-28: Stripe Tax head office: Barmajiyat's UK address (Stage 1, step 2).
- [x] 2026-11-28: Stripe › Customer Portal: customers can edit their billing address (Stage 1, step 5).
- [x] 2026-11-28: the plans' offer coupons (MUT-703): `mtb3a_launch_yearly_plans_2026` (50% once, until 2027-02-21),
      `mtb3a_stay_monthly_plans_50` (50% for 2 months), `mtb3a_comeback_first_month_plans_67` (67% once), on Solo,
      Business and Firm; the dry run after says "nothing to do". (npm passes flags only after `--`:
      `npm run billing:plans -- --apply --live`.)
- [x] 2026-11-28: the Tax Authority guide's copy signed off by Basel (MUT-674).
- [x] 2026-11-28: the revised Tax Authority guide copy (MUT-679) signed off by Basel, after the first sign-off on the MUT-674 draft. The Arabic native read is not recorded.
- [x] 2026-11-28: the privacy policy's 7-year deletion wording approved by Basel (MUT-644).
- [x] 2026-11-28: phone 0.2.1+25 (it parses `PLAN_LIMIT`) is the live version (Basel).
- [x] 2026-11-28: Apple Developer › the MTB3A App ID: Push Notifications on. No SSL certificate: push uses the auth keys below.
- [x] 2026-11-28: two APNs auth keys, Sandbox and Production, team scoped, saved as `~/Work/_keys/apple/Barmajiyat_{Sandbox,Prod}_AuthKey_….p8`.
- [x] 2026-11-28: Firebase project `mtb3a-barmajiyat` (FCM v1 on), with apps MTB3A Web, iOS and Android (`com.barmajiyat.mutaba3a`).
      Its config files and admin SDK key are in `~/Work/_keys/barmajiyat/firebase/`, never in a repo.
- [x] 2026-11-28: Firebase › Cloud Messaging › MTB3A iOS: the Sandbox `.p8` as the Development APNs auth key, the Prod `.p8` as the Production one.
- [ ] Later: move Malafat's Firebase to the Barmajiyat APNs keys, send a test push, then revoke the three Malafat keys.

### Then: release, and one switch stage per release

- [x] 2026-11-29 (api-v0.23.0 + web-v0.6.0, then the switch stages): `make release server` and `make release web`, with every switch off.
- [ ] After that API is live (they read MUT-731's fields), from `server/`: `npm run billing:reconcile -- --url "$URL"` (Stage 1, step 6),
      then `npm run billing:uncovered -- --url "$URL"` and Operator › Usage: who moves to Starter and who must pick a business (step 7).
- [ ] Stages 1–5 together in one switch release (Basel, 2026-11-28), once "Before flipping 1–5" in "Switch rollout" is all ticked. Stage 6 later.
- [x] (2026-12-05: Cloudflare Email Routing on `mtb3a.cloud` live, `receipts@` rule to the `mtb3a-inbound` Worker, `email_receipts = true`; stage 3 `email_receipts_all_paid = true` 2026-12-06) Receipts by email, stage 1: the MUT-1080 item (Cloudflare Worker, Email Routing on the domain `mtb3a.cloud` with its own MX/SPF; `mtb3a.com`'s MX/SPF are Microsoft 365's and stay untouched), then `email_receipts = true`. The Cloudflare side can then move into Terraform (MUT-1186, its own section below).
- [x] (2026-12-07 release, migrations, the three inbox/copies switches, the Worker redeploy; catch-all to the Worker 2026-12-10) Next web + API release (prepared 2026-12-07, epic MUT-1331 receipts library, MUT-1339 inbox switch): `npm ci` in the main checkout (root and `server/`), migrations `20261206230000_mut1335_receipt_invoice_on` and `20261206240000_mut1332_receipt_thumbnails`, watch the first `deploy.sh` build (`thumbnail-smoke.mjs`) and API memory; at the release `invoice_inbox_enabled = true`, `invoice_inbox_for_all = true`, `invoice_copies = true`; before the Terraform apply the Cloudflare Worker redeploy, then the catch-all Drop to Worker (the MUT-1297 item under "server"). Attachment scan is already on (2026-12-06).
- [x] (2026-12-07, Basel: `receipt_ai_enabled = true`, key in `mutaba3a-api-anthropic-api-key`; MUT-1319 and MUT-1320 Done) Receipt AI on Anthropic (MUT-1319, ADR-464), before `receipt_ai_enabled = true`: approve the privacy and agreement wording (Review Desk), create the Anthropic API key and put it in Secret Manager, ship the phone with consent catalog 1.3.0 (MUT-1320): the MUT-1319 item below.
- [ ] Invoice copies by email: the MUT-1297 item under "server" (migration, Worker redeploy, the catch-all to the Worker, then `invoice_copies = true`). Done: migration (2026-12-07 release), Worker redeploy (Basel), `invoice_copies = true`, catch-all to the Worker (2026-12-10). **Open: step 4's check** (a mail to `nobody@mtb3a.cloud` bounces 550; `receipts@` still files; `info@mtb3a.com` still reaches Microsoft 365).
- [ ] Books check, stage 1: the MUT-1064 item below (migrations live, `books_check = true`, PostHog dashboard, usability test), then stage 2 (`books_check_public = true`, the website block, store, notes). The MUT-1092 hash backfill is done (2026-12-06).

### The me-west1 move (MUT-1212, server/DEPLOYMENT.md §6i), in order

- [ ] C0: `mtb3a-production-il` created on Barmajiyat Ltd's billing account, its state bucket in me-west1; then
      `server/scripts/move-config.sh c0 --write`, committed through the merge lock.
- [ ] C1: MUT-1119's stack applied beside the live one (tfvars, front-door state, `secrets`, images,
      `secret-values`, the closed stack), then `project-move.sh pre-check`.
- [ ] MUT-1211 applied (the second Israeli backup place, AWS il-central-1; the account owner is Basel's pick), one
      export taken and one restored: the MUT-1211 item below, server/DEPLOYMENT.md §6j.
- [ ] MUT-1213's policy and forms live on the web: Basel approves the wording; then in the web release right before the cutover, set `LIVE_HOSTING_PLACE = 'israel'` in `src/content/legal/hostingPlace.ts`, set `updatedIsrael` (en, ar) to that release's date, update the `PrivacyPolicyPage` live-text test, and file form 511 and the notice letters (`docs/operations/tax-authority/registration/`) only after the move. Until then the live policy still says europe-west1 (ADR-454).
- [ ] C2: `rehearse` timed (timing record in §6i), signing rehearsed, the restore drill.
- [ ] The move email's words approved (`MOVE_NOTICE_APPROVED`), then `npm run move:notice -- … --send --yes`, at
      least 72 hours before C3.
- [ ] Basel's yes on §6i's summary (counts, measured minutes, rollback).
- [ ] C3 (freeze → copy → auth-log → signing → open → forward, then the front door, the old forwarder, the smoke),
      C4 (`malafat-url`, webhooks), C5 evidence on MUT-1212. C6: MUT-1214 fourteen days later.

### Waiting on someone else

- [ ] Barmajiyat's Israeli VAT file open, before the first Israeli charge (MUT-749).
- [x] Barmajiyat opens the AWS account for the Israeli backup (decided by Basel 2026-12-06; MUT-1174, MUT-1211).
- [ ] The Tax Authority's registration number → `uniform_file_registration_number` (MUT-567, the MUT-569 item).
- [ ] The signing certificate, three releases (the MUT-641 item).
- [ ] Malafat's MAL-1539 and MAL-1541, then Stage 6.
- [ ] MUT-780's server push values (FCM_PROJECT_ID = mtb3a-barmajiyat, and the API's access to it): the exact steps come with MUT-780's merge.
- [x] The AI fallback on invoices (MUT-507), decided: Basel, 2026-12-06: invoices reuse the receipts AI consent wording, with no new consent version and no new privacy text; the existing `receipt_ai` agreement and its `RECEIPT_AI_CONSENT_VERSION` opt-in cover the AI fallback on invoices.

### Later, by date

- [ ] From 2026-12-26 (a month of checked logs): `auth_log_bucket_locked = true`. This can't be undone (MUT-710).
      If the me-west1 move (MUT-1212) is still ahead, wait for it and lock `mtb3a-production-il`'s bucket: a locked
      bucket stays behind in the project it was locked in.
- [ ] 2027-12-03: the annual review and tabletop drill of `docs/operations/incident-procedure.md` (MUT-1154, privacy regulation 11(c)).
- [ ] The move's C5: record the IAM policy, the copy output, the downtime and the cost, then revoke the old Stripe,
      Resend, webhook and Turnstile keys (MUT-487).

### Not confirmed done (tick or keep)

- [ ] The Stripe dashboard steps from older releases: the come-back coupons (MUT-534), the retry window and Stripe's
      failed-payment email off (MUT-533), the stay coupon (MUT-532), the launch coupon and its end date (MUT-525).
- [ ] The hand checks: the MCP connectors in Claude.ai and Claude Code (MUT-434/436), the mail preview across clients
      (MUT-484/468), the attachments-bucket CORS (portal receipt uploads), and a real-iPhone accountant invite (MUT-558).

## MUT-1211: the Israeli backup in AWS il-central-1 (ADR-453; nothing applied by the merge)

Both Terraform stacks are off (`israel_backup_enabled = false`); a release changes nothing. Basel, in order
(server/DEPLOYMENT.md §6j has every command):

- [ ] Open Barmajiyat's AWS account (decided 2026-12-06, MUT-1174) with IAM Identity Center
      sign-in; no IAM user, no access key.
- [ ] Generate the two age keys and fill in `docs/operations/israel-backup-keys.md` (who holds each, where).
- [ ] Build and push the `mutaba3a-israel-backup` image; set the six `israel_backup_*` values in `production.tfvars`
      (`alert_email` already set) and apply; read `israel_backup_service_account_unique_id`.
- [ ] Apply `server/infrastructure/israel-backup` with the account id and that unique id (AWS SSO session).
- [ ] One run (`gcloud run jobs execute mutaba3a-israel-backup --wait`), then `npm run backup:restore-drill`; paste the
      table into `.claude/INFRA.md` "Israeli backup drills" and on MUT-1211.
- [ ] The quarterly drill in the pilot runbook's calendar (§8), alternating the two keys.

## MUT-1234: privacy policy for the moments ledger and the product-news email (epic MUT-1222)

Wording draft in `landing.privacyPolicy.moments` and `landing.privacyPolicy.email` (en, ar): Basel approves it
before `MOMENTS_LEARNING` (MUT-1230) or `PRODUCT_NEWS_MAIL` (MUT-1233) is turned on. The website policy has no Hebrew source.

## MUT-1238: privacy policy for the support desk (epic MUT-1238)

Wording draft in `landing.privacyPolicy.support` (en, ar; the website policy has no Hebrew source, the he draft is on the Review Desk): Basel approves it before `support_desk` is turned on, and the website release carries it. Before the section goes live, the desk must do what it says: screenshots are kept 12 months (the setting exists, no sweep purges them yet and the desk stores none), threads 24 months (the sweep does this), everything goes with the account (purge catalog does this for threads and messages).

## server

- **MUT-725 (API 1.389.0-mut725, ADR-513, epic MUT-713, analytics 2.111.0): issuing on Malafat firms for Partners and Bookkeepers, dark behind `MALAFAT_FIRM_ISSUING`.** One migration, additive: `20261212010000_mut725_issued_document_project` (`issued_documents.projectId`, nullable, no FK, plus an index; no rewrite, no backfill). New Terraform variable `malafat_firm_issuing` (default false) sets `MALAFAT_FIRM_ISSUING`. **Keep it off until MUT-727 (portal) and MUT-728 (phone) ship:** the phone keys its issue offer on the server's answers and would start offering issuing on Malafat firms. Off, every issuing route answers 404 on a Malafat firm, as before. Delete this item when the switch is on, and record the date on MUT-713.
- **MUT-1724 (epic MUT-1368, ADR-512): the Accountant plan at 0 (API 1.385.0-mut1724, analytics 2.110.0).** No migration. Before the server release, in Stripe **test and live**, on the product tagged `tier = accountant` (pilot-runbook "Accountant plan"): add two monthly prices of **0**, `tax_behavior: exclusive`, active, lookup keys `accountant_pilot_monthly_ils` (ILS) and `accountant_pilot_monthly_usd` (USD). Without them the offer says the price could not load (`PRICES_NOT_SET`), never mischarges. Also in the QA Stripe test account. Remove `ACCOUNTANT_PLAN`, `ACCOUNTANT_FREE_CLIENTS` and `ACCOUNTANT_PLAN_MAX_CLIENTS` from any env (Terraform has none; production had it off). Behaviour change on release: with `ACCOUNTANT_ACCESS` on, an approved accountant sees the Accountant plan in Billing and can subscribe with no card; it covers their own Business profiles at Firm's limits. The phone app reads the plan as unknown until it learns `accountant` (follow-up).
- **MUT-1722 (epic MUT-1368, ADR-512): Malafat covers only its connected profile, at Firm's limits.** No migration, no env var. Behaviour change on release: Malafat profiles get AI receipt reads (up to Firm's monthly number), and their emailed receipts, accountant messages and SMS refuse at Firm's caps (emailed receipts were at Business's). Tell Malafat (MAL) before the release.
- **MUT-962 (epic MUT-1368, ADR-512): the Firm plan is the person's.** Migration `20261211210000_mut962_firm_person_plan` (data only: records, then clears, every subscription tie to an owned profile; idempotent), applied by the release's migrate step. **Before the release:** run `TF_STATE_BUCKET=<bucket> npm run db:run -- scripts/firm-bindings.sh` against production and attach the output to MUT-962 (AC1); every row must show `covered_before = covered_after`. Exit 3 means an operator firm still holds a tie: it stays covered through the compat branch; give it an owner when convenient. Run it again after the release: no `cleared` rows should remain. No env var, no contract change.
- **MUT-1547 (epic MUT-1368, ADR-512): the office key, dark behind `accountant_office`.** Migration `20261211230000_mut1547_accountant_office` (expand + idempotent backfill: each accountant with an active grant or an unexpired pending invite gets an office profile; may create Business profiles). Apply before the API image; the old image ignores the new columns. New Terraform variable `accountant_office` (default false) sets `ACCOUNTANT_OFFICE`; leave it off until MUT-1548 (office set-up) ships. Check after the migration: `SELECT count(*) FROM accountant_grants WHERE status IN ('ACTIVE','PENDING') AND "officeOrganizationId" IS NULL` is 0 for active grants.
- **MUT-1549 (epic MUT-1368, ADR-512 d4): account managers, dark behind `accountant_office`.** Migration `20261212000000_mut1549_client_managers` (additive: a manager column and `office_member_scopes`; nothing to backfill). Apply with or after MUT-1547's; the old image ignores both.
- **MUT-1547 (epic MUT-1368, ADR-512): the office key, dark behind `accountant_office`.** Migration `20261211230000_mut1547_accountant_office` (expand + idempotent backfill: each accountant with an active grant or an unexpired pending invite gets an office profile; may create Business profiles). Apply before the API image; the old image ignores the new columns. New Terraform variable `accountant_office` (default false) sets `ACCOUNTANT_OFFICE`; leave it off until MUT-1548 (office set-up, API 1.386.0-mut1548, no migration) and the portal's office pages ship. Check after the migration: `SELECT count(*) FROM accountant_grants WHERE status IN ('ACTIVE','PENDING') AND "officeOrganizationId" IS NULL` is 0 for active grants.
- **MUT-1732 (API 1.382.0-mut1732, analytics 2.108.0, epic MUT-1403): the client starts a conversation; the accountant gets push and mail for a client's message (once per 15 minutes per conversation, held 21:00–08:30); conversations in Your data.** No migration, no new env var; dark behind `accountant_threads` like MUT-1711. Ships with or after MUT-1711 and MUT-1712. The phone (MUT-1713) handles the new push kind `accountant_thread_reply`. The `client-message` mail and the push line are drafts until Basel approves the Arabic.
- **MUT-1711 (API 1.381.0-mut1711, ADR-508, epic MUT-1403): accountant-client conversations on the support thread model, dark behind `accountant_threads`.** Two migrations, in order: `20261211160000_mut1711_accountant_threads` (expand; re-keys `accountant_message_deliveries` to `(messageId, recipientUserId, channel)` and drops its foreign key to `accountant_messages`) and `20261211160100_mut1711_accountant_threads_backfill` (moves MUT-977's messages onto threads; idempotent). Apply before the API image; the old image keeps working on the new schema only if it does not write deliveries, so deploy the API right after the migrations (the dispatcher job is the only writer). New Terraform variable `accountant_threads` (default false) sets `ACCOUNTANT_THREADS`; it needs `accountant_messages` on. Leave it off until MUT-1712 (portal) and MUT-1713 (phone) ship; turning it on needs no manual step (the dispatcher moves what was written while it was off, once per instance). Analytics contract 2.107.0.
- **MUT-1614 (API, epic MUT-1611): issued documents in the second look (direction B, colour band), dark behind `document_look_v2`.** No migration. New Terraform variable `document_look_v2` (default false) sets `DOCUMENT_LOOK_V2`: on, every issued-document PDF (new ones and every re-print of an old one) prints in its accent with the signature area and the footer band; off, the first look. Turn on after QA of MUT-1614, MUT-1615 (picker and preview) and MUT-1616 (visual tests). New PDF label `continued` (ar «تابع» is a draft for the copy pass).
- **MUT-1651 (API 1.363.0-mut1651, ADR-497, epic MUT-1650 under MUT-1402): document-first money pages, server.** No migration, no flag. `NEEDS_RECEIPT_SINCE` is gone end to end: delete `needs_receipt_since = "2026-12-08T22:00:00Z"` from `server/infrastructure/terraform/production.tfvars` (line 186) before the plan, or Terraform warns about an undeclared variable. From this release, Needs receipt and Books check R4 list every direct business expense without a receipt, however old, so first-time counts can jump; the month "No receipt" clears a backlog. Profiles that issue elsewhere now get To attach on documents due, so their Home count changes.
- **MUT-1422 (API 1.356.0-mut1422, epic MUT-1402): the Books check covers expenses: R10 How was it paid? left open, R11 bill past due, R12 paid bill with no קבלה (R13 cheque with no image stays dark until the cheque model).** No migration. New Terraform variable `books_check_paid_with_since` (YYYY-MM-DD, default null = R10 off) sets `BOOKS_CHECK_PAID_WITH_SINCE`: set it to the release day that shipped MUT-1420 so older expenses never flood the report. The engine version moves to 3, so the next run re-emits findings (dismissals hold). Contract 2.77.0 (`books_check_fix_opened` rule enum gains r10-r13).
- **MUT-1490 (API 1.349.0-mut1490, ADR-489, epic MUT-1402): To review's re-route and bulk confirm, behind the same `review_inbox`.** No migration, no new env var; they switch on with MUT-1489's flag.
- **MUT-1489 (API 1.345.0-mut1489, ADR-489, epic MUT-1402): To review, one list and one count over every intake source, dark behind `review_inbox`.** No migration. New Terraform variable `review_inbox` (default false) sets `REVIEW_INBOX`; `/v1/me` then names `review_inbox` in features and `/v1/review`, `/v1/review/counts` answer (off: 404 before auth). Switch on after QA of the portal and phone To review tickets (MUT-1491, MUT-1492); flipping it before them changes nothing visible. Contract 2.65.0 (six `review_*` events).
- **MUT-1443 (API 1.353.0-mut1443, ADR-493, epic MUT-1401): cheques received and paid with, dark behind `cheques`.** Migration `20261210000000_mut1443_cheques` (additive: two enums, table `cheques`, nullable `receivables.bouncedChequeId`; no backfill), applied by the release's migrate step; it restarts the main dev server locally. **Terraform:** new `cheques` (default false) sets `CHEQUES`; turn it on only after QA, with the portal (MUT-1415) and phone (MUT-1480) cheque tickets. Contract 2.74.0 (four client events). PDF cheque labels (ar/he) are drafts for the Arabic copy pass. Once on, the Books check rule R13 (cheque with no photo, MUT-1422) can be switched on.
- **MUT-1606 (API 1.344.0-mut1606, ADR-488, plan mut-1580-1578): the business's printed receiving account and "customers pay by transfer", dark behind `business_details`.** Migration `20261209200000_mut1606_business_details` (additive: six columns on `payment_accounts` with CHECKs and the partial unique index `payment_accounts_on_documents_key`, `organizations.customersPayByTransfer` with a BUSINESS-only CHECK; no backfill), applied by the release's migrate step; it restarts the main dev server locally. **Terraform:** new `business_details` (default false) sets `BUSINESS_DETAILS`; leave it off until the portal and phone tickets (MUT-1578, MUT-1580, MUT-1608, MUT-1609) and MUT-1607 ship. Overrides ADR-482's last-4-only rule for the one printed account (Basel, 2026-12-09). The Israeli bank names in `server/src/banking/israeli-banks.ts` are drafts for the Arabic copy pass.
- **MUT-1607 (API 1.345.0-mut1607, ADR-488, plan mut-1580-1578): issue with transfer details and a printed due date.** Migration `20261209230000_mut1607_issued_due_date` (additive: one nullable `dueDate` column on `issued_documents`; no backfill), applied by the release's migrate step; it restarts the main dev server locally. The due date prints on every tax invoice and payment request that has one, with or without `business_details`; the transfer block and the `transfer` field stay behind `business_details` (off by default). Arabic and Hebrew transfer labels are drafts for the copy pass.
- **MUT-1468 (API 1.331.0-mut1468, ADR-481, epic MUT-1402): how an expense was paid, make-bill, bill due days.** Migration `20261208160000_mut1468_paid_with_bill_term_days` (additive: `expenses.paidWith`, `organizations.billTermDays` default 30 with CHECK 0..365, `bills.allocationNumber` with CHECK; one backfill `UPDATE` sets `paidWith` on bill payments' expenses from their payment's method), applied by the release's migrate step; it restarts the main dev server locally. No switch, no env var, no infra. Check after: `SELECT count(*) FROM expenses WHERE "billPaymentId" IS NOT NULL AND "paidWith" IS NULL;` should be 0.
- **MUT-1472 (API 1.337.0-mut1472, ADR-482, epic MUT-1402): payment accounts (cards and bank accounts by their last 4 digits).** Migration `20261208180000_mut1472_payment_accounts` (additive: enum `PaymentAccountKind`, table `payment_accounts` with CHECKs and two partial unique indexes, nullable RESTRICT `paymentAccountId` on `expenses`, `bill_payments`, `payments`, `bank_statement_reads`, `bank_statement_confirms`; no backfill), applied by the release's migrate step; it restarts the main dev server locally. No switch, no env var, no infra. Ship before or with the portal (MUT-1473) and phone (MUT-1474) account tickets.
- **MUT-1448 (API 1.330.0-mut1448, ADR-480, epic MUT-1404): bills on every business profile, CARD and CHEQUE, Needs receipt widened.** Migration `20261208140000_mut1448_card_cheque_methods` (additive: `PaymentMethod` gains `CARD` and `CHEQUE`), applied by the release's migrate step; it restarts the main dev server locally. **Terraform:** new `needs_receipt_since` (default empty) sets `NEEDS_RECEIPT_SINCE`: set it in `production.tfvars` to the release's own date (RFC 3339, e.g. `2026-12-15T00:00:00Z`) so Needs receipt lists direct expenses entered from then on and never the old ones; empty = only a statement's and a bill payment's expenses list. Needs receipt is now mounted whatever `BANK_STATEMENTS` says (accountants read it). **Phone before release:** the Flutter `PaymentMethod` decoder must accept unknown values (CARD/CHEQUE arrive on income and bill payments once any client sends them); check before this API ships. **Release note for accountants:** bills now appear for non-firm business clients.
- **MUT-1589 (API, epic MUT-1584): the issued document's new page, dark behind `document_actions`.** No migration. New Terraform variable `document_actions` (default false) sets `DOCUMENT_ACTIONS`; `/v1/me` then names `document_actions` in features and the portal shows the PDF as the page with a status line. The release also carries MUT-1605 (state fields on every issued document, additive) and MUT-1610 (`pdfjs-dist`, lazy chunk). Turn it on after QA of the whole epic (MUT-1590 bar, MUT-1591 Record payment) and, for the phone, MUT-1592.
- **MUT-1416 (API 1.350.0-mut1416, ADR-490, epic MUT-1401): a business profile's line of business (Services | Liberal profession).** Migration `20261209240000_mut1416_line_of_business` (additive: enum `ProfileActivity`, `profile_tax_identities.activity` NOT NULL DEFAULT SERVICES), applied by the release's migrate step. No env var or secret; the field shows only with `client_identity` on. Contract 2.67.0 (`tax_identity_answered.field`): the Flutter copy needs the same bump before the phone sends it (MUT-1479). ar/he strings are drafts for the copy pass.
- **MUT-1408 (API 1.343.0-mut1408, epic MUT-1400): find a client by any detail; `GET /v1/clients?idNumber=` (30 a minute per person).** No migration, no env var; the new fields stay dark behind `client_identity`. Contract 2.59.0 (`client_search_used`).
- **MUT-1402 needs-receipt paging (API 1.342.0-mut1402): `GET /v1/expenses/needs-receipt` answers `counts`.** No migration, no env var. The phone's paging fix ships in phone 0.8.0.
- **MUT-1209 / MUT-1220 (API 1.341.0-mut1209, ADR-483, epic MUT-1222): six catalog tips and the voice moment.** No migration, no env var. Moments catalog 1.7.0 (MUT-1209's tips and MUT-1409's ask.business_type) and analytics contract 2.58.0; the phone 0.8.0 carries byte copies of both.
- **MUT-1409 (API 1.340.0-mut1409, ADR-474, epic MUT-1400): business type at setup, Business details, the Home card and Books check R9, portal + server, dark behind `client_identity` (stacked on MUT-1406: merge it first).** No migration, no new env var or secret. Moments catalog 1.6.0 (`ask.business_type`) ships with the server. Analytics contract 2.57.0: the Flutter copy needs the same bump before the phone sends `tax_identity_*`. Nothing to run; with `client_identity = false` none of it shows. At release Basel sets `client_identity = true` (Terraform) after the QA of MUT-1406..1412 and runs the one-time ID backfill (item MUT-1406 above) right after.
- **MUT-1410 (API 1.331.0-mut1410, ADR-474 amendment, epic MUT-1400): the accountant edits a client's tax identity; owners get the `tax-identity-changed` mail, dark behind `client_identity` (stacked on MUT-1407 and MUT-1406: merge them first).** No migration, no new env var, secret or job. Nothing to run after the deploy; the routes stay 404 until `client_identity = true`.
- **MUT-1407 (API 1.328.0-mut1407, ADR-474, epic MUT-1400): accountant client numbers, notes and ranges, dark behind `client_identity` (stacked on MUT-1406: merge it first).** Migration `20261208120000_mut1407_client_records` (additive: `accountant_client_records`, `accountant_numbering_ranges`, a partial unique index), applied by the release's migrate step. No new env var, secret or job. Nothing to run after the deploy; the routes stay 404 until MUT-1406's `client_identity = true`.
- **MUT-1406 (API 1.327.0-mut1406, ADR-474, epic MUT-1400): a business profile's tax identity, dark.** Migration `20261208100000_mut1406_tax_identity` (additive: enums `BusinessType`, `IncomeTaxTrack`, table `profile_tax_identities`, and a backfill: one row per business profile with issuer details, legal name and business type copied, the company number for 51/52/58 numbers), applied by the release's migrate step. Issuer saves keep the table in step from then on, flag or not. Terraform creates the secret `mutaba3a-api-profile-pii-key` (`client_identity.tf`, `PROFILE_PII_KEY`, always mounted). **After the deploy, once:** seal the individual numbers: `curl -X POST -H "x-job-token: $MUTABA3A_JOB_TOKEN" "$URL/jobs/v1/tax-identity/backfill-ids"` (needs `client_identity = true`, so run it right after turning it on; safe to repeat; it answers counts only). Turn `client_identity = true` on only after QA of MUT-1406 and the screens that use it (MUT-1409, MUT-1437); until then every route answers 404 and /v1/me is unchanged. Dev and QA: `CLIENT_IDENTITY=true` in `server/.env`.
- **MUT-1510 / MUT-1511 (API 1.339.0-mut1511, ADR-484, epic MUT-1238): support desk security fixes.** No migration. Optional env vars with safe defaults: `SUPPORT_THREADS_PER_PERSON_PER_HOUR` (5), `SUPPORT_THREADS_PER_PERSON_PER_DAY` (20), `SUPPORT_P1_ALERTS_PER_REQUESTER_PER_HOUR` (1), `SUPPORT_MAIL_PER_SENDER_PER_HOUR` (10), `SUPPORT_UNVERIFIED_MAIL_PER_HOUR` (30), `SUPPORT_ACKS_PER_HOUR` (100); nothing to set in Terraform unless Basel wants other numbers. Changing the desk's retention now needs a passkey step-up and is at least 6 months.
- **MUT-1242 (API 1.330.0-mut1242, ADR-477, epic MUT-1238): reply by email for the support desk, dark.** Migration `20261208120000_mut1242_support_reply_mail` (additive: `support_threads.unverifiedSender`, `support_messages.externalId` + unique index), applied by the release's migrate step. No new variable; it follows `support_desk`. **Before turning `support_desk` on:** (1) redeploy the Worker `mtb3a-inbound` from `server/infrastructure/frontdoor/worker/inbound-mail.js` (it now also sends on `support@mtb3a.cloud` and `reply+<32 hex>@mtb3a.cloud`; the same `wrangler deploy` as MUT-1080/MUT-1297); (2) no new Email Routing rule: the catch-all already sends to the Worker (MUT-1297 step 3), so `reply+…@` and `support@` need nothing in Cloudflare beyond the Worker. **Follow-up for the MUT-1186 Terraform (`infra/mut-1186-inbound-mail-cloud`, not edited here):** its catch-all to the Worker must be in place, and the tftest/comment that says the Worker sends on only `receipts@` and `inv-…` should add `support@` and `reply+…@`. Check after: a mail to `support@mtb3a.cloud` from an unknown address opens a thread and gets the acknowledgement; answering a staff reply mail lands in that thread; `nobody@mtb3a.cloud` still bounces with 550. While `support_desk` is off both addresses are refused with 550.
- **MUT-1246 (API 1.332.0-mut1246, ADR-478, epic MUT-1238): support numbers and the Monday mail, dark.** No migration, no new variable. With `support_desk` on, Terraform also creates the Cloud Scheduler job `mutaba3a-support-weekly` (Monday 08:00 Asia/Jerusalem, `POST /jobs/v1/support/weekly`, the job token) and every operator gets last week's numbers by mail; with it off the job route answers 404. `GET /v1/operator/support/metrics` is always on for operators. **Before relying on the cost line:** Basel sets the real hourly cost (`PUT /v1/operator/support/settings`, default ₪60); staff minutes are a fixed 10 per reply until time tracking exists.
- **MUT-1374 (API 1.327.0-mut1374, ADR-476, epic MUT-1238): support mail, P1 alerts and the reply-clock sweep, dark.** No migration, no new variable. With `support_desk` on, Terraform also creates the Cloud Scheduler job `mutaba3a-support-sweep` (every 10 minutes, `POST /jobs/v1/support/sweep`, the job token) and the API sends the acknowledgement, the reply mail and the P1 and nudge mails and pushes; with it off the sweep answers 404 and nothing is sent. **Before turning `support_desk` on:** (1) S1c and S1d must register the portal routes the mails link to, `/support/{threadId}` for a person and `/operator/support/{threadId}` for operators; (2) at least one operator account has a phone or an address that is read (alerts go to every operator, or the owner when assigned); (3) retention is the setting's 24 months until Basel decides (`PUT /v1/operator/support/settings`).
- **MUT-1244 (API 1.326.0-mut1244, ADR-471, epic MUT-1238): AI drafts of support replies, dark.** No migration. Terraform `support_ai_drafts` (default false) sets `SUPPORT_AI_DRAFTS_ENABLED` and `SUPPORT_AI_MODEL` (`claude-sonnet-5-5`) on the API, using `receipt_ai_provider`: on `anthropic` it mounts the existing `mutaba3a-api-anthropic-api-key` secret (it must hold a version), on `vertex` it adds `roles/aiplatform.user`. **Before turning it on:** run `ANTHROPIC_API_KEY=… npm --prefix server run eval:support` and keep it off unless must-refuse is 10/10 and must-answer at least 16/20. After a guide changes, run `npm --prefix server run guides:sync` (a unit test fails while the copy is stale).
- **MUT-1240 (API 1.325.0-mut1240, ADR-470, epic MUT-1238): the support desk's API, dark.** Migration `20261207180000_mut1240_support_desk` (additive: seven enums, `support_threads`, `support_messages`, `support_thread_views`, `support_saved_replies`, `support_settings`, `users.supportName`), applied by the release's migrate step. Terraform `support_desk` (default false) sets `SUPPORT_DESK_ENABLED`; leave it off until S1a-S1d are merged and the security review (QA's `/cso` pass) is done. While off, the person and public routes answer 404 and the operator console's desk works, so staff can test. The signed-out Ask uses the existing Turnstile secret with the new action `support`: the portal widget (S1c) must render with that action. Desk defaults (Basel, 2026-12-07): Mon-Fri 09:00-17:00 Asia/Jerusalem with holidays skipped, the team's name on every reply (`replyName: team`), threads kept 24 months and screenshots 12; the migration includes `support_settings.screenshotRetentionMonths`.
- **MUT-1352 (API 1.324.0-mut1352, ADR-469, epic MUT-1351): accountant-given trials, dark.** Migration `20261207120000_mut1352_accountant_trials` (additive: `entitlement_grants.givenByUserId`, FK, index, CHECK), applied by the release's migrate step. **`accountant_trials = true` is set in `production.tfvars` (Basel, 2026-12-07, "set it now before next release")**, so the next release's deploy turns trials on together with the code; it needs `accountant_provisioning = true` (on). Turn it on only once the portal (MUT-1353), the operator switch (MUT-1354) and the after-pilot mail (MUT-1355) are live, and Basel approved the MUT-1355 copy on the Review Desk. `accountant_trials = true` also creates the daily scheduler job `mutaba3a-accountant-trial-mail` (09:40 Jerusalem). The window's end stays 2027-02-01 unless `ACCOUNTANT_TRIAL_PILOT_ENDS_AT` is set.

- **MUT-1332 (API 1.321.0-mut1332, ADR-462, epic MUT-1331): receipt thumbnails.** Migration `20261206240000_mut1332_receipt_thumbnails` (additive: `expense_receipts.thumbnailKey`, `thumbnailStatus`, `thumbnailAt`, one partial index), applied by the release's migrate step after MUT-1335's. **Image change:** three runtime npm dependencies with native musl binaries (`sharp` 0.34.5 with its bundled libvips, `@napi-rs/canvas` 0.1.100, `pdfjs-dist` 5.4.624); no `apk add`, no Dockerfile base change. The runtime stage now runs `scripts/thumbnail-smoke.mjs` (renders a PDF and a PNG in the worker sandbox) and fails the build if either fails: watch the first `scripts/deploy.sh` build. Memory: one render at a time per request, in a worker capped at 256 MB heap and 10 s; the API's Cloud Run memory limit is unchanged (check the first days' memory graph). **No infra or Terraform change:** thumbnails ride the existing read queue and the existing 5-minute read-sweep Cloud Scheduler job, and live beside the originals in the attachments bucket (`<key>.thumb.webp`). **Switch:** `RECEIPT_THUMBNAILS` defaults on; nothing happens until `attachment_scan_enabled = true` (MUT-1301), since only CLEAN files are rendered; the sweep then backfills ~600 receipts an hour. Off: set `RECEIPT_THUMBNAILS=off` on the API (cards fall back to originals / the PDF tile).
- **MUT-1335 (API 1.320.0-mut1335, ADR-463, epic MUT-1331): receipt library date filters.** Migration `20261206230000_mut1335_receipt_invoice_on`, applied by the release's migrate step like any other: additive column `expense_receipts.invoiceOn`, two plpgsql functions and three triggers (on `expense_receipts`, `expenses`, `bills`), one index, and a backfill `UPDATE` of every receipt row in the same transaction (production holds hundreds of rows: well under a second). No switch, no env var, no infra. Check after: `SELECT count(*) FROM expense_receipts WHERE "invoiceOn" IS NULL AND "expenseId" IS NOT NULL AND "deletedAt" IS NULL;` should be 0 unless an expense is deleted. Rollback: `DROP TRIGGER "expense_receipts_invoice_on" ON "expense_receipts"; DROP TRIGGER "expenses_receipt_invoice_on" ON "expenses"; DROP TRIGGER "bills_receipt_invoice_on" ON "bills"; DROP FUNCTION "receipt_invoice_on_follow"(); DROP FUNCTION "receipt_invoice_on"();` then drop the index and column (an older revision ignores them, so they can also stay).
- **MUT-1297 (API 1.317.0-mut1297, ADR-458, epic MUT-1294): invoice copies by email, dark.** Nothing receives mail until every step below is done, in this order. Never touches the `mtb3a.com` zone (Microsoft 365's).
  **Order, by the state of MUT-1080's Cloudflare setup (below, "Cloudflare"):**
  - **Not done yet** (no `mtb3a.cloud` zone, Worker or `receipts@` rule): do MUT-1080's Cloudflare steps 1, 2, 3, 4 and 6 first (the zone, the Worker with `API_URL` and its `INBOUND_HMAC_SECRET` secret, the Email Routing records, the `receipts@` rule, the DNS checks). **Skip its step 5 (the catch-all Drop).** Then MUT-1297 steps 1-6; step 2's redeploy is then the deploy just done, so skip it if this branch's `inbound-mail.js` was the one deployed.
  - **Done** (the catch-all is Drop today): MUT-1297 steps 1-6 as written; step 3 switches the catch-all from Drop to the Worker.

  `INVOICE_COPIES` can be switched on with `email_receipts` off or on: the Worker's secret is the one Secret Manager secret Terraform always creates (`email_receipts.tf`, no switch), `invoice_copies = true` mounts it on the API by itself, and the Terraform check asks only for `invoice_inbox_enabled` and `server_ocr_enabled` (the inbound task rides the OCR read queue). `email_receipts` can be switched on later without touching the catch-all again: the Worker already sends `receipts@` on, and the API decides. While `email_receipts` is off, mail to `receipts@` is refused and counted (log `receipt_email_received`, outcome `refused`, reason `off`).
  1. ✅ (2026-12-07) **Release with the migration** `20261206210000_mut1297_invoice_copies` (additive: tables `invoice_copy_addresses` and `invoice_copy_emails`, columns `income_invoices.copyEmailId`, `readNumber`, `discardReason` and their indexes). Merging it restarts the main dev server. `INVOICE_COPIES` defaults to false: the settings routes answer 404 and every copies address is refused.
  2. ✅ (Basel) **Redeploy the Worker `mtb3a-inbound`** (the same `wrangler deploy` command as the MUT-1080 Cloudflare steps). The new Worker sends on only `receipts@` and `inv-` + 12 characters, refuses anything else at SMTP (550 5.1.1) without calling the API, and turns the API's 410 into the same refusal.
  3. ✅ (Basel, 2026-12-10: catch-all → Worker `mtb3a-inbound`, Active) **Cloudflare › mtb3a.cloud › Email Routing › Catch-all address:** action **Send to a Worker** › `mtb3a-inbound` (it replaces MUT-1080's Drop). The `receipts@` rule stays as it is.
  4. ⬜ (2026-12-10: `nobody@mtb3a.cloud` is rejected by mtb3a.cloud ✅; `receipts@` and `info@` still to check) **Check:** a mail to `nobody@mtb3a.cloud` bounces with 550; a receipt forwarded to `receipts@` still files (if receipts by email is on); `info@mtb3a.com` still reaches Microsoft 365.
  5. ✅ (2026-12-07, Basel) **`invoice_copies = true`** in `production.tfvars` (needs `invoice_inbox_enabled`), plan and apply. The plan must change only `google_cloud_run_v2_service.api`: env `INVOICE_COPIES=true`, plus the `INBOUND_HMAC_SECRET` mount if `email_receipts` is still off.
  6. **Check it works:** as a person with the inbox, open Income › Invoices (the copies row appears), copy the address, email a PDF invoice to it from a mailbox whose domain authenticates (DKIM or SPF): within a minute it is To review with the email icon, and the drawer's Recent emails says To review. Cloud Logging `jsonPayload.event="invoice_copy_received"` shows the outcome.
- **MUT-507 (API 1.305.0-mut507, ADR-448, epic MUT-1294): the invoice inbox, dark.** Hosted only; nothing writes until `INVOICE_INBOX` is on.
  1. **Migrations**, in order, before the API: `20261206150000_mut507_income_invoices` (table `income_invoices`, columns `part` and `docType` on `external_invoices`, the one-live-per-entry index narrowed to `part = false`, a number index, a `customers` tax-id index), `20261206160000_mut507_walk_in_customers` (table `walk_in_customers`), `20261206170000_mut507_ai_read_pending_idx` (partial index for the AI sweep), `20261206180000_mut507_approved_number` (column `income_invoices.approvedNumber` and its index), and MUT-509's `20261206190000_mut509_income_invoice_duplicate_of` (nullable column `income_invoices.duplicateOf`; API 1.306.0-mut509). All additive. Merging them restarts the main dev server.
  2. **Terraform**, from `server/infrastructure/terraform`: with `server_ocr_enabled = true` already, set `invoice_inbox_enabled = true`, run `terraform plan` and read it. It must show only the Cloud Scheduler job `invoice-read-sweep` (`POST /jobs/v1/income-invoices/read`, every 5 minutes, OIDC as `receipt-sweep-invoker`) and the API's `INVOICE_INBOX` env going from `false` to `true`. It reuses the `receipt-reads` queue and the OCR service. Without `server_ocr_enabled` the variable does nothing.
  3. **Env:** `INVOICE_INBOX=true` needs `SERVER_OCR=true`; the API refuses to start otherwise. Terraform sets it from the variable.
  3a. **Who gets it (API 1.309.0-mut1294, ADR-448 decision 29):** with `invoice_inbox_for_all` false (default), only people granted `invoice_inbox` in Operator › account › Features see the inbox. Grant it there per person. To open it to every Business owner, set `invoice_inbox_for_all = true` and plan: only the API's `INVOICE_INBOX_FOR_ALL=true` should change.
  3b. **Switching one person off (MUT-1339, ADR-466):** with `invoice_inbox_for_all = true`, open Operator › account › Features and turn **Invoice inbox off** on for that person: their inbox and invoice-copies address close on the next request (mail to the address is refused like an unknown one). Turn it off again to restore; items stay stored. No Terraform, env or migration.
  4. **Decided (Basel, 2026-12-06, MUT-1294):** invoices reuse the receipts' AI agreement. MUT-1319's agreement v2 and the privacy policy name receipts and invoices, so no separate consent is needed.
- **MUT-1233 (API 1.304.0-mut1233, ADR-446, epic MUT-1222): the monthly product-news email, dark.** Apply migration `20261206140000_mut1233_product_news` first (additive: enum `ProductNewsStatus` and table `product_news_issues`; merging it restarts the main dev server). New env `PRODUCT_NEWS_MAIL` and `PRODUCT_NEWS_HEBREW`, both default `false`. Terraform: variable `product_news_mail` (default false, `moments.tf`) sets `PRODUCT_NEWS_MAIL`; `PRODUCT_NEWS_HEBREW` has no variable and stays off. MUT-1234's privacy text is approved (Basel, 2026-12-05), so Basel turns `product_news_mail` on at the release (MUT-1222), with the migration applied; each month's issue still needs his Approve. The send skips accountants (anyone with an accepted accountant grant or the provisioning approval): the issue is written for owners. There is no scheduler job: Basel sends each month from Operator > Product news (Approve, then Send); the release scribe pastes that month's draft (Arabic and English required, Hebrew optional) into the console first. The phone's `assets/moments/catalog.json` needs the re-sync with catalog 1.4.0 (`newsHoldDays`).
- **MUT-1230 (API 1.303.0-mut1230, ADR-445, epic MUT-1222): the learned moments rhythm and budget multiplier, dark.** Apply migration `20261206130000_mut1230_moment_profile` first (additive: two nullable columns `users.momentProfile` and `users.momentProfileAt` and an index; merging it restarts the shared dev API). Terraform apply creates the Cloud Scheduler job `moments_learn` (`POST /jobs/v1/moments/learn`, daily 04:40 Asia/Jerusalem, job token, paused with the other jobs until Basel resumes them). `MOMENTS_LEARNING` defaults to false: while off the job answers `enabled: false` and writes nothing, no profile is read, and the multiplier is 1. Terraform: variable `moments_learning` (default false, `moments.tf`) sets it. MUT-1234's privacy text is approved (Basel, 2026-12-05); Basel turns `moments_learning` on at the release (MUT-1222), with the migration applied and the job resumed. It acts only with `moments_engine` on.
- **MUT-1232 (API 1.302.0-mut1232, ADR-444, epic MUT-1222): the moments holdout, goal events and Operator > Moments, dark.** No migration. Terraform apply creates the Cloud Scheduler job `moments_goals` (`POST /jobs/v1/moments/goals`, daily 04:10 Asia/Jerusalem, job token, paused with the other jobs until Basel resumes them). Optional env `MOMENTS_HOLDOUT_PCT` (default 10) and `MOMENTS_HOLDOUT_SALT`: Terraform generates the salt once (`random_password.moments_holdout_salt` in `moments.tf`, Secret Manager `mutaba3a-api-moments-holdout-salt`, `prevent_destroy`) and always mounts it, so it is set before the engine goes on and never changes (changing it would reshuffle who is held out). Both act only with `MOMENTS_ENGINE` on. Catalog is 1.3.0: re-sync the phone's `assets/moments/catalog.json` before the next iPhone release. The portal tab appears for operators at once.
- **MUT-1212 (ADR-433): the me-west1 move's tooling, code only.** Nothing to apply for a normal release; every move step is Basel's (server/DEPLOYMENT.md §6i, the checklist above). New: `project-move.sh` steps `pre-check`, `auth-log`, `signing`, `malafat-url`, `secrets` also carries the two-step seal key, payroll PII key, inbound HMAC and the previous project's forwarder token; `scripts/move-config.sh` (the config commits); `npm run move:notice` (draft words, refuses to send until approved); `npm run signing:check`; Terraform `previous_stack` and `auth_log_archive` (both default false: a release plans no change). `scripts/prod-env.sh` now reads its project from `config/gcp.json`.
- **MUT-1119 (ADR-433): `config/gcp.json`'s `legacy` list, and the Tel Aviv stack in code.** Nothing to apply for a normal release: production is still `mtb3a-production` (europe-west1) and `LEGACY_STACK=1` still means `malafat-production`. A checkout with an older `config/gcp.json` (`legacyProject`) still reads the same. New: `PREVIOUS_STACK=1` and `previous.tfvars`, used only once the me-west1 move's C0 commit names `mtb3a-production` as the `previous` project (server/DEPLOYMENT.md §6i). The stack itself (`production-il.tfvars.example`) is applied by Basel at MUT-1212 C1, never by a release.
- **MUT-1224 (API 1.300.0-mut1224, ADR-441/442, epic MUT-1222): the moments ledger, budget and arbiter, dark.** Apply migration `20261206010000_mut1224_moments_ledger` first (additive: three new tables; merging it restarts the shared dev API). No env needed: `MOMENTS_ENGINE` defaults to false, so `GET /v1/me/moments/next` answers what the old rules would and `/v1/me` names no `moments`; the ledger starts filling from the legacy routes at once. The budget env (`MOMENTS_INAPP_PER_WEEK=2`, `MOMENTS_INAPP_PER_DAY=1`, `MOMENTS_PUSH_PER_WEEK=3`, `MOMENTS_PUSH_PER_DAY=1`, `MOMENTS_ACCOUNTANT_SPENDS=true`, `MOMENTS_TIPS_MORE_PER_WEEK=2`, `MOMENTS_TIPS_NORMAL_PER_WEEK=1`, `MOMENTS_TIPS_FEWER_EVERY_DAYS=14`) defaults to Basel's values (2026-12-04); Terraform variable `moments_engine` (default false, `moments.tf`) sets `MOMENTS_ENGINE`; the clients (MUT-1225/1226) ship with the MUT-1222 release, and Basel turns it on at that release. Turning `MOMENTS_ENGINE` on also moves period-status `reminderDefaults.caps` from `REMINDER_CAP_PER_*` (1/2) to the push budget (1/3).
- **MUT-1229 (catalog 1.2.0, epic MUT-1222): the feature ladder.** No migration. `MOMENTS_LADDER_OVERRIDE` is optional JSON (order and prerequisites of the feature tips, `docs/moments/README.md`); unset = the catalog's ladder, a bad value is logged and ignored. It acts only with `MOMENTS_ENGINE` on. The phone's `assets/moments/catalog.json` must be re-synced to catalog 1.2.0 (sha in `scripts/__tests__/moments-catalog.test.ts`) in the same release.
- **MUT-1251 (API 1.298.0-mut1251, ADR-352 amendment): the operator's test push.** No migration, no env, no switch. After the deploy, from `mini-crm/`: `source scripts/prod-env.sh`, then from `server/`: `npm run push:test -- <email> --url "$URL"`, once for an accountant who allowed notifications on the phone and once for an owner who allowed them through the reminders ask (phone 0.6.0). Each phone prints one line: `sent` and the phone shows «إشعار تجريبي» / “Test notification”; `failed PERMISSION_DENIED` means the API's service account still lacks `roles/firebasecloudmessaging.admin` on `mtb3a-barmajiyat` (the MUT-780 item's grant); `token gone UNREGISTERED` means the app was removed or reinstalled (the row is deleted; open the app signed in and allow again). `404 No phone registered`: that person has no live phone session with notifications allowed. `409 Push is off`: `fcm_project_id` is not set on the API. Delete this item once both phones showed the push.
- **MUT-1098 (API 1.253.0-mut1098, ADR-387): co-owner invites, dark.** Apply migration `20261203160000_mut1098_owner_invites` first (additive: two enums, one table, two partial unique indexes; merging it restarts the shared dev API). Nothing else for a normal release: Terraform's `owner_invites_enabled` defaults to false, so every owner-invite route answers 404. The AASA now lists `/owner-invite*`: deploy this API at least a day before the phone release that opens the link (MUT-1100). Turn `owner_invites_enabled = true` with the release that ships MUT-1099/1100.
- **MUT-1099 (portal): co-owners in Owners and `/owner-invite`.** Ships with the API above; nothing shows until `owner_invites_enabled = true` (the portal reads `ownerInvites: null`). Analytics contract 2.26.0 (11 `co_owner_*` / `handover_*` / `profile_handed_over` events, shared with the phone's MUT-1100).
- **MUT-834 (API 1.284.0-mut834, ADR-387 amendment): handover, dark with OWNER_INVITES.** No migration. The session routes answer 404 until `owner_invites_enabled = true`. The operator's `npm run transfer:owner` (`POST /admin/v1/organizations/{id}/handover`) works at once, flag or not.
- **MUT-1112 (API 1.250.0-mut1112, ADR-386, epic MUT-1110): the consent catalog, answers kept with the account, anonymous counts.** Apply migration `20261203150000_mut1112_consent` first (additive: one enum and two tables; merging it restarts the shared dev API). No env, no switch: the routes are additive and no client calls them yet. **Before this reaches production: MUT-1116 must be merged and its privacy policy wording live on the website** (the policy says today that the usage answer is kept only on the device; ADR-386 §3 keeps it with the account). The server deploys before any phone or portal build that sends v2 answers (MUT-1113, MUT-1115). **Open with Basel (doesn't block the deploy):** Q1, one answer per person across phone and portal, built as recommended (A).
- **MUT-1045 (API 1.243.0-mut1045, ADR-378 §9): captcha on the phone's Create an account, dark.** No migration. Nothing changes until Terraform `device_signup_captcha = true` (needs `device_signup`; the API also refuses `DEVICE_SIGNUP_CAPTCHA` without an explicit `TURNSTILE_SECRET`). The portal release carrying `/device-check` must be live first, then the phone 0.5.1 build that opens it; turn the switch on only once `ios_min_build` / `android_min_build` are at that build (older builds would get 403 CHECK_FAILED on Create an account). After turning it on, watch `sign_in_code.requested` with `create: true` and the 403 rate on `/v1/device-sign-in-codes`.

- **MUT-1044 (API 1.239.0-partner, ADR-378): Create an account from the phone, dark.** Apply migration `20261202160000_mut1044_device_signup` first (additive: one nullable column on `users`; merging it restarts the shared dev API). Nothing changes until Terraform `device_signup = true` (needs `self_signup_enabled` and `open_signup`; the API refuses `DEVICE_SIGNUP` without them). Turn it on only with a phone build carrying MUT-584 (Flutter `feature/mut-584-join-link`). After turning it on, watch the logs for `device_signup.mail_cap_reached` and `device_signup.create_limited`, and `sign_in_code.requested` with `create: true` from many networks (ADR-378 §7: the signal to add App Attest / Play Integrity).

- **MUT-581 (API 1.239.0-mut581, ADR-375): paid-invoice mirror and the partner report.** Apply migration `20261202150000_mut581_billing_invoices` first (additive: one table; merging it restarts the shared dev API). **Stripe dashboard (Basel), before the deploy:** ✅ done (Basel, 2026-12-10): add `charge.refunded` and `charge.dispute.created` to the webhook endpoint's events (pilot-runbook §1.7 step 4 now lists 11); the restricted key needs read on Invoices, Payment Intents and Charges. **After the deploy, once:** `DATABASE_URL=… STRIPE_SECRET_KEY=<rk_…> npm --prefix server run billing:invoices-backfill` (dry run: counts), then the same with `-- --apply` to mirror invoices paid before this release. The report routes stay 404 until `partner_program` (MUT-580's switch).
- **MUT-580 (API 1.238.0-mut580, ADR-374): partner attribution, dark.** Apply migration `20261202140000_mut580_partner_referrals` first (additive: two new tables and one nullable column on `account_setup_tokens`; merging it restarts the shared dev API). Terraform's `partner_program` defaults to false, so the API gets `PARTNER_PROGRAM=false`: every partner route answers 404, `/v1/join` answers `{valid:false}`, nothing is attributed and no sweep job exists. `PARTNER_ATTRIBUTE_PROVISIONED` and `PARTNER_ATTRIBUTE_PILOT` default true (Basel D-1 = A); set either to false for "link only". **To turn it on:** after the partner pages ship (MUT-1019, MUT-583) and MUT-585's terms, set `partner_program = true` and apply (it adds the env and the daily `partner-referral-sweep` job); then grant `partner_program` to each approved partner (Operator › account › features). No cash before MUT-585 is Done.
- **MUT-1015 (API 1.235.0-mut1015, ADR-373): apply received money to Owed entries.** Apply migration `20261202130000_mut1015_apply_request_key` first, after MUT-85's (additive: one nullable column and an index on `payment_allocations`; merging it restarts the shared dev API). No env, no operator step. Nothing is user-visible until the portal (MUT-412) and phone (MUT-1016) call `POST /v1/payments/{paymentId}/apply`.
- **MUT-85 (API 1.234.0-mut85, ADR-372): one payment over several Owed entries, one document per entry.** Apply migration `20261202123000_mut85_share_documents` first (additive: one nullable column on `issued_documents` and a partial unique index; merging it restarts the shared dev API). No env, no operator step. Nothing is user-visible until the portal drawer (MUT-85, after Basel's pick) and the phone (MUT-411) call `POST /v1/receivables/settle`.
- **MUT-1008 (epic MUT-1006, ADR-371): privacy policy wording for AI receipt reading, waiting on Basel.** The English and Arabic are in `src/lib/i18n/translations/{en,ar}/landing.json` on `feature/mut-1008-ai-adr-privacy`; all three languages with the reasoning are in `.claude/designs/mut-1006/privacy-copy.md`. **Before the web release that carries it:** Basel approves the wording (legal copy, as ADR-220's AC9 did); the web release must be live **before** `receipt_ai_enabled` is applied (MUT-1014's steps). **Open, to confirm with Google Cloud before go-live** (ADR-371's DPA check): what Google retains or shares for Haiku 5.5 and Sonnet 5.5 for abuse monitoring, and whether Anthropic is a Google sub-processor for Vertex partner models. The website has no Hebrew yet; the Hebrew wording goes in with it (MUT-686).
- **MUT-1009 (API 1.233.0-mut1009, epic MUT-1006): the receipt AI fallback reader and totals re-check, dark.** Apply migration `20261202120000_mut1009_receipt_ai_read` first (additive: six columns and a partial index on `expense_receipts`; merging it restarts the shared dev API). Deploy the API and the `receipt-ocr` service together (the AI image is `X-Ai-Image: only`; an older OCR service answers an ordinary read, and AI reads fail `image` until it is deployed). Nothing reads with AI while `RECEIPT_AI` is false: it stays off until MUT-1008 is Done (privacy policy live) and Basel has enabled Claude Haiku 5.5 and Sonnet 5.5 on Vertex in `mtb3a-production` (planned Friday 2026-12-04; the MUT-1014 steps below). `RECEIPT_AI_RECHECK_THRESHOLD` (0.85) is provisional until MUT-1007's spike sets it.
- **MUT-1013 (API 1.232.0-mut1013, epic MUT-1006): AI receipt reading opt-in, AI-read cap and meter, dark.** Apply migration `20261202090000_mut1013_receipt_ai_opt_in` first (additive: four nullable columns on `users`; merging it restarts the shared dev API). No env of its own: the switch routes answer 404 and `/v1/me` `receiptAi.available` stays false until `RECEIPT_AI` (MUT-1014) is on, and that waits for MUT-1008 (privacy policy live) and MUT-1009 (the reader). New plan limit `aiReadsPerMonth` (Starter 0, Solo 100, Business 500, Firm 2,000, provisional until MUT-1007's spike; change them with `PUT /admin/v1/plan-limits`).
- **MUT-1253 (API 1.299.0-mut1253, catalog 1.2.0, ADR-386/ADR-371 amendments): AI reading needs the `receipt_ai` agreement.** No migration, no env. Ship the API and the portal together (the portal asks the agreement before turning on; an older portal's switch gets 409 `AI_AGREEMENT_REQUIRED` and says "Couldn't save"). The live phone 0.5.0 has no agreement screen, so its AI switch and offer fail the same way until phone 0.6.0 (same branch name in `mutaba3a-flutter`). Anyone who turned AI reading on before this stays on (the reader's gate does not check the agreement): decide whether to switch them off. The Terms of Service are unchanged; see the MUT-1253 report for whether a terms change would make everyone accept again. MUT-1052 waits for this on the portal and in phone 0.6.0.
- **MUT-1319 (epic MUT-1006, ADR-464): receipt AI on Anthropic's own API, dark.** No migration, no API surface change. A normal release applies only an empty secret: Terraform's new `receipt_ai_provider` defaults to `anthropic`, so `terraform plan` adds `google_secret_manager_secret.anthropic_api_key` (`mutaba3a-api-anthropic-api-key`, no version) and its `secretAccessor` member for the API's service account, and nothing else while `receipt_ai_enabled = false`. The `receipt_ai` agreement goes to version 2 (catalog 1.3.0) and `RECEIPT_AI_CONSENT_VERSION` to `2026-12-06`: anyone who agreed to v1 reads as off and is asked again. **Before turning receipt AI on**, in order:
  1. ✅ **Wording approved:** the privacy policy (en, ar), the MUT-732 drafts and the agreement's first point (ar, en, he), on the Review Desk (`~/Work/tools/epic-ops/state/review/mut-1319-anthropic-ai-text.md`). The web release carries the policy; the API and the portal carry the agreement v2 together.
  2. ✅ **Basel creates the Anthropic API key** (console.anthropic.com › the Barmajiyat organization › API keys, one key named `mtb3a-receipt-ai`, with a monthly spend limit) and puts it in Secret Manager, never in a file or a chat: from `mini-crm/`, `source scripts/prod-env.sh`, then
     `read -rs KEY && printf '%s' "$KEY" | gcloud secrets versions add mutaba3a-api-anthropic-api-key --data-file=- --project=$GCP_PROJECT_ID; unset KEY`.
  3. ✅ (MUT-1320 Done) **The phone** with consent catalog 1.3.0 and the new agreement string is live (MUT-1320 in mutaba3a-flutter); an older phone answers v1, which no longer turns AI reading on.
  4. ✅ (2026-12-07) **Terraform:** set `receipt_ai_enabled = true` in `production.tfvars`, `terraform plan`: it must show only the API revision's new env (`RECEIPT_AI=true`, `RECEIPT_AI_PROVIDER=anthropic`, the two model ids, and `RECEIPT_AI_ANTHROPIC_API_KEY` from the secret) and no Vertex API or role. Apply.
  The API refuses to start with `RECEIPT_AI=true`, the anthropic provider and no key. To switch it off: `receipt_ai_enabled = false` and apply. To go back to Vertex instead: `receipt_ai_provider = "vertex"` and the MUT-1014 steps below (the policy would then need its Vertex wording back and a new agreement version).
- **MUT-1014 (epic MUT-1006): Vertex AI access for the receipt AI fallback, dark. Superseded as the default by MUT-1319 (ADR-464): these steps apply only with `receipt_ai_provider = "vertex"`.** Nothing to apply for a normal release: Terraform's `receipt_ai_enabled` defaults to false, so the API gets `RECEIPT_AI=false` and no API, role or env is added. **Before turning it on** (all three, in order; none of them is a code change):
  1. **Privacy policy live** with Google Cloud (Vertex AI, EU) as an optional sub-processor (MUT-1008), and the ADR accepted. Basel's call.
  2. **Model Garden** (console, project `mtb3a-production`, as `barmajiyatltd@`): enable **Claude Haiku 5.5** and **Claude Sonnet 5.5** (Vertex AI › Model Garden › Claude; accepting Anthropic's terms there is Basel's act). Note the exact model ids Model Garden shows and put them in `production.tfvars` as `receipt_ai_model` and `receipt_ai_escalation_model` if they differ from the defaults (`claude-haiku-5-5`, `claude-sonnet-5-5`). Check the `eu` multi-region quota for both (Vertex AI › Quotas, filter "claude"); raise it if the per-minute limit is under the expected burst (the 5-minute sweep plus the opt-in backfill, MUT-1013).
  3. **Terraform**, from `server/infrastructure/terraform`: with `server_ocr_enabled = true` already, set `receipt_ai_enabled = true`, run `terraform plan` and read it: it must show only `aiplatform.googleapis.com` enabled, one `roles/aiplatform.user` member for the API's service account (`google_project_iam_member.api_calls_vertex`), and the API revision's new env (`RECEIPT_AI`, `VERTEX_PROJECT`, `VERTEX_LOCATION=eu`, `RECEIPT_AI_MODEL`, `RECEIPT_AI_ESCALATION_MODEL`). Nothing on the receipt-ocr service or its network changes. Then apply through `deploy.sh`.
  The API refuses to start with `RECEIPT_AI=true` and no `SERVER_OCR` or `VERTEX_PROJECT`, and with `RECEIPT_AI_FAKE=true` or a non-`eu` `VERTEX_LOCATION` on production or staging. To switch it off again: `receipt_ai_enabled = false` and apply (the role and the API enablement go away; reads fall back to OCR alone).
- **MUT-950 (API 1.226.0-mut950, ADR-366): plan limits as data.** Apply migration `20261129150000_mut950_plan_limits` first (additive: one new table and one nullable column on `users`; merging it restarts the shared dev API). No env. With no rows every limit is today's value, so nothing changes until the operator writes one: `PUT /admin/v1/plan-limits` with the admin token (`{ "limits": { "solo": { "documentsPerMonth": 80 } } }`; an increase is effective at once, a decrease from the first of next month). Other instances see a change within a minute.
- **MUT-791 (API 1.221.0-mut791, ADR-362): bank and card statements read into transactions, dark.** Apply migration `20261129120000_mut791_bank_statement_reads` first (additive: one new table; merging it restarts the shared dev API). The deploy adds no env: Terraform's `bank_statements_enabled` defaults to false, so the API gets `BANK_STATEMENTS=false` and the routes are not mounted. **To turn it on:** (1) redeploy the receipt-ocr image from this commit (it learns `X-First-Page`; an older one reads only the first two pages); (2) `server_ocr_enabled` must already be on; (3) set `bank_statements_enabled = true` and apply: it adds the API env and the `statement-read-sweep` Scheduler job. Nothing is user-visible until MUT-793's review table ships.
- **MUT-792 (API 1.263.0-mut792, ADR-362 amended): statement suggestions and choices, dark.** Apply migration `20261203200000_mut792_statement_choices` first (additive: two new tables, nothing reads them until `BANK_STATEMENTS` is on). No env, no flag. A statement read stored before this has no `undecided` list; a read is deleted after 7 days anyway.
- **MUT-1075 (API 1.266.0-mut1075): receipts carry `source`.** Additive field on every receipt (`upload` or `email`); no migration, no env. The portal's email-in strip and drawer stay hidden until `EMAIL_RECEIPTS` is on (MUT-1072/1073 flags).
- **MUT-1135 (API 1.265.0-mut1135, ADR-391): statement Confirm, Undo and Needs receipt, dark.** Apply migration `20261203220000_mut1135_statement_confirm` after MUT-792's (additive: one new table, nullable columns and a defaulted boolean; nothing writes them until `BANK_STATEMENTS` is on; merging it restarts the shared dev API). No env, no flag of its own: the routes mount with `BANK_STATEMENTS`. Analytics contract 2.24.0 (three new events, sent by the portal and phone tickets).
- **MUT-1077 (API 1.269.0-mut1077): the receipts-by-email first-run card.** Apply migration `20261204000000_mut1077_receipt_email_intro` first (additive: one nullable column on `users`; merging it restarts the shared dev API). No env. `GET /v1/receipt-email` gains `introSeen`; `POST /v1/receipt-email/intro-seen` is new; both stay 404 while `EMAIL_RECEIPTS` is off. Analytics contract 2.25.0 (five `receipt_email_*` events, sent by the portal; the phone adds its own).
- **MUT-1141/1142 (API 1.270.0-mut1141): receipts by email switch and the first-emailed-approval flag.** Apply migration `20261204010000_mut1141_1142_receipt_email_switch` first (additive: two nullable columns on `users`; merging it restarts the shared dev API). No env. `PUT /v1/receipt-email/enabled {enabled}` is new and `GET /v1/receipt-email` gains `enabled`; the approve answer gains `firstEmailApproval`. Switched off, mail from the account's addresses is refused with nothing stored (log outcome `turned_off`); held mail waits and files when it is on again. Stacked on MUT-1077 (QA merges 1075, 1077, then this).
- **Switch rollout (Basel, 2026-11-27):** the feature switches go on one stage per release, in the order of the "Switch rollout" section at the end of this file. Before each server release, check which stage is next and whether everything it needs is live. Delete this item when stage 6 is done.
- **MUT-1102 (API 1.255.0-mut1102, ADR-388): the pilot grace and stages, dark.** Apply migration `20261203170000_mut1102_pilot_end_notices` first (additive: one new table; merging it restarts the shared dev API). The deploy adds no env: Terraform `pilot_end` defaults off, so pilots end exactly as today. Turn on with the rest of the pilot-end epic (MUT-1101) in the release before 28 Jan 2027, after the production dry run (MUT-1104): `pilot_end = true` in `production.tfvars`, `make release server`; the plan must change only the service env (`PILOT_END=true`). To undo: `pilot_end = false` (the grace is computed; nothing to migrate back). Check one tester with `npm --prefix server run billing:status -- --email <addr>` during a grace (`PILOT_GRACE until …`). Delete this item after the release.
- **MUT-1103 (API 1.257.0-mut1103, ADR-388): the pilot recap, dark.** No migration. With `PILOT_END` on, GET /v1/billing carries `pilotRecap` for a tester. Before switching the flag on, read `server/src/billing/manual-minutes.json` with Basel: its numbers are estimates and change with a server deploy.
- **MUT-1105 (API 1.258.0-mut1105, ADR-388): the pilot offer, dark.** No migration, no new env in production. **Basel, before the release that turns `PILOT_END` on:** create the live coupon `mtb3a_pilot_yearly_plans_50` (50% once, Solo, Business and Firm, redeemable until 31 Dec 2027 23:59 Jerusalem) with `npm --prefix server run billing:plans -- --apply --live` (dry run first: it should list only "create coupon mtb3a_pilot_yearly_plans_50"; the run after says "nothing to do"). Without it the offer stays hidden and testers pay the full price (or the launch's while it runs). Then, with the flag on, check one tester: GET /v1/billing `plans[].pilotOffer.endsAt` is 22:59:59 Jerusalem on their last day. Never set `BILLING_PILOT_COUPON_ID` on a live server (it refuses to start). Delete this item after the release.
- **MUT-780 (API 1.216.0-mut780, ADR-350..352): phone push for the accountant desk, dark until `FCM_PROJECT_ID` is set.** Migration `20261128150000_mut780_push_devices` (additive: one new table, `push_devices`; merging it restarts the shared dev API). Without `FCM_PROJECT_ID` the register routes answer 404 and the sweep sends nothing, so the deploy is safe before the keys. The Firebase project is `mtb3a-barmajiyat` (apps: iOS `1:823127926717:ios:00f4482fea8a68bdeb94d4`, Android `1:823127926717:android:73fd8b37cc0a7352eb94d4`, bundle and package `com.barmajiyat.mutaba3a`, sender id `823127926717`); FCM v1 is enabled. **To turn it on (Basel):** (1) Firebase console › Project settings › Cloud Messaging › Apple app: the Sandbox and Production APNs auth keys (`.p8`, Key ID, Team ID `4LCWA596X7`) are uploaded (done by Basel; check both show). (2) Apple Developer: Push Notifications is enabled on the App ID `com.barmajiyat.mutaba3a` (the phone's entitlement needs it, or signing fails). (3) **Server identity, preferred (no key):** let the API's Cloud Run service account send as itself: `gcloud projects add-iam-policy-binding mtb3a-barmajiyat --member=serviceAccount:<api-run-sa>@mtb3a-production.iam.gserviceaccount.com --role=roles/firebasecloudmessaging.admin` (Terraform, in `server/infrastructure/terraform`: a `google_project_iam_member` with `project = "mtb3a-barmajiyat"`, `role = "roles/firebasecloudmessaging.admin"`, `member = "serviceAccount:${google_service_account.api.email}"`; TD-380). Then set one plain env on the Cloud Run service: `FCM_PROJECT_ID=mtb3a-barmajiyat` (Terraform: `fcm_project_id = "mtb3a-barmajiyat"` in `production.tfvars`, set 2026-11-28 and in the first release; sends are refused and logged until the role below is granted). **Open 2026-11-28: the role grant was not done (the automated session was refused); Basel runs the `gcloud projects add-iam-policy-binding` above once.** No secret. **Fallback with a key (local runs, or if the cross-project grant is refused):** put the service-account JSON (`~/Work/_keys/barmajiyat/firebase/mtb3a-barmajiyat-firebase-adminsdk-*.json`) in Secret Manager as `mutaba3a-api-fcm-service-account` and mount it as `FCM_SERVICE_ACCOUNT_JSON` beside `FCM_PROJECT_ID`; never in a repo or `.env`. (4) Phone release: the six `FIREBASE_*` values (an API key per platform: `FIREBASE_API_KEY_IOS`, `FIREBASE_API_KEY_ANDROID`; Firebase's iOS and Android keys each refuse the other platform) are in the git-ignored `.env`/`.env.local` of `mutaba3a-flutter` (names in its `.env.example`; the release lanes must pass the same `--dart-define-from-file`). The `GoogleService-Info.plist` and `google-services.json` are not used and stay out of both repos. Check after deploy: sign in on a phone as an approved accountant, add a first customer, Allow; send a test message to the registered token from Firebase console › Messaging. Delete this item after the release.
- **Switch rollout (Basel, 2026-11-28):** stages 1–5 go on together in one server release, after the release that ships their code with every switch off; stage 6 waits for Malafat. Before that release, check the "Before flipping 1–5" list in the "Switch rollout" section at the end of this file. Delete this item when stage 6 is done.
- **MUT-675 (API 1.217.0-mut675, ADR-344): the Get started state.** Apply migration `20261128160000_mut675_get_started_dismissed` first (additive: one nullable column on `users`, no default, no backfill; merging it restarts the shared dev API). No env, no operator step. The routes are read-only apart from the person's own dismissal; nothing shows until the portal and phone cards (MUT-676, MUT-677) read them.
- **MUT-1104 (API 1.289.0-mut1104, ADR-388): the pilot-end mails, dark.** No migration, no new env in production (defaults: budget 30, headroom 20). Terraform creates the `mutaba3a-pilot-end` Scheduler job only with `pilot_end = true`. **Before switching `PILOT_END` on (by ~20 Jan 2027):** (1) Basel approves the mail copy (ar/en/he, `server/src/email/templates/pilot-end-copy.ts`; `scripts/mail-preview.sh`) and the lawyer's line on §30A is in; (2) dry run against production: `npm --prefix server run billing:pilot-end-mail -- --dry-run --url "$URL"` must list each dec-2026 tester and co-owner with their stage and no surprise; (3) `pilot_end = true`, `make release server`. First real mail: d30 on 28 Jan 2027. MUT-837 is closed as a duplicate. Delete this item after the release.
- **MUT-752 (API 1.162.0-mut752, ADR-296): pilot grants and `pilot` on Billing.** Migration `20261127210000_mut752_pilot_grants` (additive: three nullable columns, one key, two CHECKs every old row passes; merging it restarts the shared dev API). No new env. After the deploy, a pilot is `npm run billing:grant -- --email <tester> --tier BUSINESS --reason "pilot <accountant>" --cohort <slug> --accountant <accountant email>` (runbook `docs/operations/pilot-runbook.md`). Delete this item after the release.
- **MUT-733 (API 1.159.0-mut733, ADR-293): paid plans' monthly caps after one gift, dark.** No migration. The deploy adds no env: `paid_hard_caps` defaults off (Solo and Business are counted, never refused, as today). **Turn it on only after:** `plan_checkout` on, MUT-734's plan change live (a subscriber at the cap must be able to upgrade), and the phone build that shows the gift live in both stores. To undo: `paid_hard_caps = false`. Delete this item after the release.
- **MUT-782 (API 1.215.0-mut782, ADR-343): VAT period reminders, dark.** Apply migration `20261128120000_mut782_vat_periods` first (additive: two tables, two enums). Basel confirmed on 2026-11-28 the 15th as the filing day and 31 March as a yearly period's due date, and set `vat_period_reminders = true` in `production.tfvars`; the portal desk (MUT-783) shipped in web 0.5.0. Apply the migration, then the Terraform change. Turning it on also creates `google_cloud_scheduler_job.vat_period_sweep` (`mutaba3a-vat-period-sweep`, daily 08:00 Jerusalem, `POST /jobs/v1/vat-periods/sweep` with the job token); it needs the mailer on. Only a period that ended in the last 10 days is announced, so nothing goes out about older ones. Check with `gcloud scheduler jobs run mutaba3a-vat-period-sweep --location=europe-west1` (200, counts only). Delete this item after the release.
- **MUT-764 (API 1.158.0-mut764, ADR-292): an accountant creates a customer's account, dark.** No migration of its own (MUT-763's `20261127150000_mut763_accountant_provisioning` must be applied first). Leave `ACCOUNTANT_PROVISIONING` off in production until "Switch rollout" stage 5 (Terraform `accountant_provisioning`, default false). The operator can approve the partner ahead of time (Operator console, `PUT /v1/operator/accounts/{id}/accountant-provisioning`). **MUT-765/766 (API 1.160.0, 1.161.0; ADR-294, ADR-295), same switch:** the claim code, fresh links and the activation Checkout (also needs `plan_checkout`). Before turning the switch on: one activation in Stripe test mode to settle TD-361 (does Checkout store an email on a customer with none?), and the restricted key must allow Customers search. **MUT-767 (API 1.170.0, ADR-300):** the daily Cloud Scheduler job `POST /jobs/v1/accountants/unclaimed-sweep` comes with `accountant_provisioning = true` (Terraform creates it only then); the hourly account purge must be running. **MUT-769 (API 1.211.0-mut769, ADR-320):** the setup-link check adds `provisioned: true` on a dead accountant's link (additive; the claim page ships with it); nothing to set. Delete this item after the release.
- **MUT-734 (API 1.157.0-mut734, ADR-291): change plan, dark.** Migration `20261127180000_mut734_plan_changes` (additive: one new table; merging it restarts the shared dev API). The deploy adds no env: plan changes need `plan_checkout`, and `paid_business_caps` defaults off. **Before turning `paid_business_caps` on** (with the pricing release): `billing:uncovered` and Operator › Usage for Solo/Business/Firm payers over their count (they will be asked to pick). The restricted live key needs Write on Subscription Schedules. To undo: `paid_business_caps = false`. Delete this item after the release.
- **MUT-750 slice A (API 1.156.0-mut750, ADR-290): the Israeli VAT follows plan changes and address moves.** No migration, no new env. Nothing changes for anyone until plan Checkouts sell (`plan_checkout`): only Solo/Business/Firm subscriptions are re-taxed, and the legacy Freelancer plan keeps Stripe Tax. The webhook endpoint already receives `customer.updated`. Delete this item after the release.
- **MUT-737 (API 1.155.0-mut737, ADR-289): open sign-up, dark.** No migration. The deploy adds no env: `open_signup` defaults to false (and Terraform refuses it without `starter_plan`). **Order to turn it on:** (1) `starter_plan = true` (the MUT-731 item), released; (2) `npm --prefix server run signups:release` (dry run: who is still waiting), then `-- --apply` (each opens on Starter and gets the ready mail once; exit 1 lists failures, re-run is safe); (3) with `plan_checkout` and the portal's `SOLO_TRIAL_CHECKOUT` (plan Q2: all together), `open_signup = true` in `production.tfvars`, `make release server`; (4) run `signups:release -- --apply` once more for any sign-up redeemed between (2) and (3). To undo: `open_signup = false` (new webmail sign-ups wait for review again). Delete this item after the release.
- **MUT-742 (API 1.148.0-mut742, ADR-287): jurisdiction and pack version on every issued document.** Migration `20261127140000_mut742_issuing_jurisdiction` (additive: two columns on `issued_documents` with constant defaults `IL` and `1.0.0`, a CHECK added `NOT VALID` then validated, `issuer_details.vatIdScheme`, `vatId` and `customers.taxId` widened to 32; no row of any table is rewritten and no INSERT-only trigger fires; merging it restarts the shared dev API and needs one `prisma generate`). The deploy adds no env. **Rollback hazard (read before rolling the API back past it):** the columns stay and keep their defaults, so an older API image still issues, stamped `IL` and `1.0.0`; that is correct only while Israel is the only live country (`INVOICING_JURISDICTIONS=IL`), so never roll back past this migration once a second country has issued a document. Nothing else needs undoing: no table was added, so the retention sweep and erase of an older image miss nothing. Delete this item after the release.
- **MUT-740 (API 1.147.0-mut740, ADR-287 D1/D4): the issuer's country.** Migration `20261127130000_mut740_issuer_country` (additive: `issuer_details.country` NOT NULL DEFAULT 'IL' with a CHECK; merging it restarts the shared dev API; a rollback leaves the column). The deploy adds no env: `invoicing_jurisdictions` defaults to `"IL"`, so nothing changes today. Before turning `invoicing_for_all` on, deploy this and the web with it (the portal's Business details asks for the country). A shipped phone build sends no country: the server keeps `IL`, so it still saves. An Israeli issuer re-saving details now needs a number with a valid check digit (a legacy invalid one is refused until corrected). Delete this item after the release.
- **The three plans, in order (MUT-701, MUT-708): the checklist the items below spread out.** (1) Live products and prices: `STRIPE_SECRET_KEY=<rk_live_…> npm --prefix server run billing:plans -- --apply --live` (Basel's; dry run first and again after: nothing to do; done 2026-11-27); the old `freelancer_list_*` prices stay active (legacy, ₪29 / $9) until MUT-707 has moved every subscription. (2) The API release with `PLAN_CHECKOUT`, `STARTER_PLAN` and the stage switches off (MUT-702 B, MUT-731 below). (3) The coupons: made by the same script (MUT-703: launch, stay, come-back on Solo, Business and Firm). (4) MUT-707's migration dry run, before anyone is moved off Freelancer. (5) Switch the notices on, stage by stage (Switch rollout below). Nothing in QA writes to live Stripe: `qa/support/billing-live.mjs` is sandbox-only (it refuses a key that is not `sk_test_`/`rk_test_`).
- **MUT-702 Part B (API 1.146.0-mut702b, ADR-288): buying Solo, Business and Firm, dark.** Migration `20261127120000_mut702b_provider` (two columns with defaults, additive; merging it restarts the shared dev API). The deploy adds no env: `plan_checkout` defaults to false, so only the Freelancer Checkout sells. **Before turning it on (Basel):** (1) the live Stripe key's scopes add Write on Products, Prices and Tax Rates (and keep Customers, Checkout Sessions and Customer portal); (2) Stripe Tax's head office in the live account (Barmajiyat's UK address), and Barmajiyat's Israeli VAT file open (ADR-286, MUT-749) before the first Israeli charge; (3) the catalog: `STRIPE_SECRET_KEY=<rk_live_…> npm --prefix server run billing:plans` (dry run), then `-- --apply --live`, then the dry run again must say nothing to do (**done 2026-11-27: the live catalog was already right, nothing changed**); then `npm --prefix server run billing:product-tiers`; (4) in the Customer Portal settings, let customers edit their billing address; (5) with MUT-703 (offers per plan): `plan_checkout = true` in `production.tfvars`, `make release server`; the plan changes only the service env (`PLAN_CHECKOUT=true`). Then Starter (the MUT-731 item) and the Solo trial (`solo_trial_offer_since`, the portal's `SOLO_TRIAL_CHECKOUT`). To undo: `plan_checkout = false`. Delete this item after the release.
- **MUT-731 (API 1.145.0-mut731, ADR-284): the free Starter plan, dark.** Migration `20261126120000_mut731_starter` (additive, nullable; merging it restarts the shared dev API). The deploy adds no env: `starter_plan` and `solo_trial_offer_since` default off, so nothing changes. **Order to turn Starter on (brief §5):** (1) this API with both off; (2) the web release (it reads only additive fields); (3) the phone build that parses `PLAN_LIMIT` live in both stores (released phones treat an unknown 409 as terminal); (4) `npm --prefix server run billing:reconcile` so every lapsed subscription has `endedReason` and `trialEnd` (a null reason reads as a deliberate cancel: read-only); (5) a dry look: `billing:uncovered` and Operator › Usage for who moves to Starter and who will be asked to pick a business; check `MONTHLY_SUMMARY_DAILY_SENDS` against the Starter people the summary now reaches (Q8); (6) with MUT-702 Part B and MUT-705: `starter_plan = true` in `production.tfvars`, `make release server`, plan changes only the service env (`STARTER_PLAN=true`). The Solo trial: set `solo_trial_offer_since` to the release instant only once Checkout sells Solo with `trial: true` (TD-344) and the portal's `SOLO_TRIAL_CHECKOUT` is on. To undo: `starter_plan = false` (everyone returns to today's states; nothing to migrate back). Delete this item after the release.
- **MUT-736 (API 1.143.0-mut736, ADR-282): invoicing for everyone; the Tax Authority connection on paid plans.** No migration, nothing refused today (no plan resolves to Starter before MUT-731). The deploy adds no env: `invoicing_for_all` defaults to false, so issuing still follows the operator's per-person grant. **To open invoicing to everyone (Basel's call; Q6: before Starter):** set `invoicing_for_all = true` in `production.tfvars` and `make release server`; check the plan changes only `google_cloud_run_v2_service.api` (new env `INVOICING_FOR_ALL=true`). Check after: a person with no grant sees Invoicing under You › Profiles on a business profile, and `/v1/me` lists `invoicing` (a shipped phone build then shows issuing). MUT-710's two-step gate still applies where it is on. To undo (the kill switch): set it back to false and apply; people with the grant keep issuing. Release the web with it (step 5's Upgrade reads only additive fields). Delete this item after the release.

- **MUT-735 (API 1.142.0-mut735, ADR-281): usage metering and Operator › Usage.** The release migrates `20261125230000_mut735_usage_metering` (three new tables and three nullable `users` columns, additive; it backfills this Jerusalem month's document and scan counters; merging it restarts the shared dev API). `make release server` applies one Terraform change: the daily `usage_prune` Cloud Scheduler job (03:40 Jerusalem, `/jobs/v1/usage/prune`, the job token): check the plan adds only `google_cloud_scheduler_job.usage_prune` besides the image. No variable to set. After the first deploy: open Operator › Usage (this month by plan, People, Routes about a minute after traffic), and run the job once by hand (`gcloud scheduler jobs run mutaba3a-usage-prune --location=europe-west1`); its log line `usage pruned` shows zeros. Nothing is refused yet (caps are MUT-731). The retention periods (events 13 months, counters 25, route statistics 90 days) go into the privacy text with MUT-732. Delete this item after the release.

- **MUT-710 (ADR-274): two-step sign-in and the 12-month authentication log.** Live since api-v0.21.0; the auth-events sink was checked on 2026-11-26 (a `sign_in.succeeded` line landed). Still to do:
  1. **After a month of checked logs:** set `auth_log_bucket_locked = true` in `production.tfvars` and apply. Locking can't be undone.
  2. **The issuing gate ships off.** `TWO_FACTOR_ISSUING_GATE_ENABLED` is unset (Terraform `two_factor_issuing_gate_enabled = false`, the default), so issuing, `PUT /v1/issuer`, the Tax Authority connect and allocation decisions work as before. The second step at sign-in is always on for people who turned two-step sign-in on. Turn the gate on (`two_factor_issuing_gate_enabled = true` in `production.tfvars`, apply) only after the portal and phone screens that turn it on are live **and** every person who issues (sader@, review@) has turned it on; otherwise they get 403 `TWO_FACTOR_SETUP_REQUIRED`.
  3. Runbook: a person who lost every factor → check who they are, then `npm --prefix server run users -- two-factor-reset --email …`. A suspected takeover → `rotate --lock` **and** `two-factor-reset`.

- **MUT-569 (API 1.134.0-mut569, ADR-272): the uniform file names the software house from config.** No migration. With nothing set, the file's A000 carries placeholders (`00000000`, `000000000`, "MTB3A"). The registering owner is Narabnd Studio Ltd (MUT-700). `software_house_vat_id` and `software_house_name` are in `production.tfvars` (checked 2026-11-26). Still to add:
  - once MUT-567 issues the certificate, `uniform_file_registration_number = "<8 digits>"`.

  Check: download a uniform file from You › Invoicing; `INI.TXT` positions 105–113 read 517108775. Delete this item when the registration number is set, and record the date on MUT-567.

- **MUT-711 (API 1.133.0-mut711, ADR-273): where the portal and phone send a person to request an allocation number by hand.** No operator step yet. `TAX_AUTHORITY_MANUAL_ALLOCATION_URL` is unset in production, so `requestUrl` is the Tax Authority's gov.il landing page (`DEFAULT_MANUAL_ALLOCATION_URL`). The exact request page is unconfirmed; once it is, set the variable (https only) on the service. Terraform has no variable for it yet, so that needs one first. Delete this item when the page is confirmed, and record the date on MUT-711.

- **MUT-571 AC3 (API 1.130.0-followups): the Tax Authority re-consent reminder ships dark.** No migration. The release adds `POST /jobs/v1/issuing/tax-authority-reminders` (and the operator's `POST /admin/v1/issuing/tax-authority-reminders`); the `tax_authority_reminders` Cloud Scheduler job (daily, 09:00 Jerusalem) is created only with `mailer = "resend"` and `tax_authority_reminders_enabled = true` (default false). Production has no Tax Authority connection yet (MUT-638/567), so leave it off. **When `TAX_AUTHORITY_ENV` is set on the service:** (1) read who the next run would mail: `curl -sX POST "$URL/admin/v1/issuing/tax-authority-reminders" -H "x-admin-token: $MUTABA3A_ADMIN_TOKEN" -H 'content-type: application/json' -d '{"dryRun":true}'` (one row per connected profile whose consent ends within 10 days or ended within 7; no addresses); (2) add `tax_authority_reminders_enabled = true` to `production.tfvars` and `make release server`. Each owner gets at most two mails per consent. Delete this item when the job is on, and record the date on MUT-571.

- **MUT-641 (API 1.124.0-mut641, ADR-265): issued-document PDFs are signed, and production refuses them until a certificate is in place.** The release migrates `20261122200000_mut641_issued_document_originals` (additive, INSERT-only table). With nothing set, `ISSUING_SIGNER` is off in production: `GET`/`POST /v1/issued-documents/{id}/pdf` answer 503 `SIGNING_NOT_CONFIGURED` and the draft preview still prints (issuing is behind the operator's `invoicing` feature anyway).
  **Turning signing on (interim v1, Basel 2026-11-22: sign before a certifying authority does).** Project `mtb3a-production`, region `europe-west1` (config/gcp.json). `production.tfvars` is the git-ignored file at `server/infrastructure/terraform/production.tfvars` in the checkout you release from. Three steps, each its own release:
  1. **Create the key.** Add `issuing_signing_key = true` to `production.tfvars`, then `make release server`. Terraform enables the Cloud KMS API and creates key ring `mutaba3a-issuing` with the HSM key `issued-documents` (RSA_SIGN_PKCS1_3072_SHA256, about $2.50 a month). It gives the API's service account `roles/cloudkms.signer` on that key only. Nothing signs yet: no `ISSUING_` variable reaches Cloud Run. Check: `gcloud kms keys versions list --project mtb3a-production --location europe-west1 --keyring mutaba3a-issuing --key issued-documents` lists version 1 as ENABLED. Leave the line in `production.tfvars` from now on: a release whose file lacks it fails, because Terraform refuses to destroy the key (`prevent_destroy`).
  2. **Make the interim certificate.** Run this once on your Mac, signed in as a project owner:
     - `gcloud auth application-default login` and `gcloud auth application-default set-quota-project mtb3a-production`.
     - Then, from `server/`: `npm run signing:interim-cert -- --key projects/mtb3a-production/locations/europe-west1/keyRings/mutaba3a-issuing/cryptoKeys/issued-documents/cryptoKeyVersions/1 --organization "Narabnd Studio Ltd" --years 2 --out interim.pem`.
     - The same key path is also `terraform -chdir=infrastructure/terraform output -raw issuing_signing_key_version`.
     - KMS signs the certificate inside the HSM; no key is read or written. The script prints the certificate's SHA-256 fingerprint and end date. `interim.pem` is public: keep it with the release notes.
     - If it says permission denied, give yourself `roles/cloudkms.signerVerifier` and `roles/cloudkms.publicKeyViewer` on that key.
  3. **Sign.** Paste `interim.pem` into `production.tfvars` as `issuing_signing_cert_chain = <<-EOT` (the PEM lines) `EOT`, then `make release server`. `issuing_tsa_url` defaults to Sectigo's public time-stamps over https. The API's start log names the signer, its fingerprint and its end date. Check:
     - Issue a test document and produce its PDF (Download).
     - Open it in Acrobat: "document has not been modified", the time-stamp shown, the signer "not trusted" (self-issued, until an authority certifies the key).
     - Or run `pdfsig <file>`: "Signature is Valid", "Total document signed".
  **To switch signing off:** delete the `issuing_signing_cert_chain` line and release (the PDF routes answer 503). Never remove `issuing_signing_key`: the key's certificate would become useless. **Renewal:** the API logs the certificate's end date at every start and warns 30 days before it. Make a new certificate (step 2) before then, or new originals can't be signed (503, `details.reason` CERTIFICATE_NOT_VALID).
  **When the authority's deal closes:** ask them which subject fields they want (CN, O, serialNumber).
  - Then `npm run signing:interim-cert -- --csr --key <the same key path> --organization "Narabnd Studio Ltd" --company-number 517108775 --out request.csr`. KMS signs the request; `openssl req -in request.csr -verify -noout` checks it.
  - Send `request.csr` to them. Put the certificate they return, then their chain, in `issuing_signing_cert_chain`, and their time-stamp URL (https) in `issuing_tsa_url`. Release.
  Delete this item when production signs, and record the date on MUT-641.

- **MUT-630/631 (reader generation 5): re-read the To-review receipts, then check vendors for the buyer's contact.** No migration. After every API instance runs the new reader: (1) `DATABASE_URL=… npm run receipts:reread -- --reader-below 5` (dry run) and, once the list looks right, the same with `--apply`; (2) once the sweep has read them (about 10 minutes), `DATABASE_URL=… npm run receipts:reread -- --buyer-contacts` lists vendors and To-review receipts whose phone or email is the buyer's (ids and field names only). It clears nothing: a listed vendor's detail is changed only with Basel's OK. (3) Look at the next few reads by eye. Delete this item when done, and record the date on MUT-630.

- **MUT-595 (API 1.112.0-mut595): Sign in with Malafat ships dark.** api-v0.17.0 (2026-11-13) migrated `20261112160000_mut595_malafat_sign_in` (additive); it is off in production (`GET /v1/self-service` answers `malafatSignIn: false`). To open it: Malafat lists `https://app.mtb3a.com/v1/auth/malafat/callback` in `MTB3A_SIGN_IN_REDIRECT_URIS` and releases (MAL-1539), then set `MALAFAT_SIGN_IN=true` here and release; the portal (MUT-596) and phone (MUT-597) doors follow `GET /v1/self-service`.malafatSignIn. Delete this item when it's open, and record the date on MUT-595.

- **MUT-596 (API 1.113.0-mut596, ADR-254): the portal's Malafat screens follow the switches, with nothing to set.** api-v0.17.0 (2026-11-13) migrated `20261112180000_mut596_password_chosen` (additive: `users.passwordChosen`, no backfill: existing accounts read as having chosen theirs). The portal's Sign in with Malafat button shows only while `MALAFAT_SIGN_IN=true` (the MUT-595 item), Connected apps and a firm's members only where Malafat access is on (the MUT-593 item). Left from the deploy check: confirm in the live portal that Change password still asks for the current one (the switch itself reads off). Delete this item when Sign in with Malafat is open, and record the date on MUT-596.
- **The Malafat switches are Terraform variables now:** `malafat_sign_in` and `malafat_delegation` (default false) in `production.tfvars` send `MALAFAT_SIGN_IN=true` / `MALAFAT_DELEGATION=true` to Cloud Run, so "set it here" in the MUT-595 and MUT-593 items is a tfvars line. When to set them: "Switch rollout", stage 6, below.
- **MUT-593 (API 1.109.0-mut593, ADR-254): Malafat's delegated access ships dark.** api-v0.17.0 (2026-11-13) migrated `20261112120000_mut593_delegated_access` (additive). Leave `MALAFAT_DELEGATION` unset (off) in production until the pilot. For the pilot with Sader's office: (1) once Malafat publishes its JWKS (MAL-1541), register it with `MUTABA3A_ADMIN_TOKEN=… npm run oauth:client -- register --url "$URL" --name Malafat --jwks-uri <https URL> --redirect-uri <Malafat's callback>` and give Malafat the `clientId`; (2) set `MALAFAT_DELEGATION=true` and release; (3) turn the firm's switch on in the operator console (`POST /v1/operator/organizations/{id}/malafat-delegation`). If Malafat's key is ever compromised: `npm run oauth:client -- disable --url "$URL" --client-id <id>`. Delete this item when the pilot firm is on, and record the date on MUT-593.

- **MUT-558 (0.1.20): accountant access is live with the global switches on** since api-v0.16.0 (2026-11-07; `ACCOUNTANT_ACCESS`, `SHARE_LINKS`, `PERIOD_DOWNLOADS` = `true`; `ACCOUNTANT_PLAN` stays off, accountants are free). The privacy policy that covers it (MUT-382, Last updated November 7, 2026) is live since web-v0.3.4 (2026-11-13), so `accountant_access` may now be granted beyond Basel's own account. Delete this item once the first grant to someone else is made, and record the date on MUT-558.
- **MUT-558: after the deploy, Apple's AASA cache can take ~24 h before `/accountant-invite` links open the app** (the smoke checks the service's own `/.well-known/apple-app-site-association` lists `/accountant-invite*`; Apple's CDN serves it later). Until then an invite opens in Safari, which still works. Delete this item once an invite link opens the app on a real iPhone.
- **MUT-558 / MUT-565: check the API error logs for `stripe sync` mirror errors after the deploy** (`severity>=ERROR`, e.g. `stripe subscription not mirrored`): one names the product to tag (pilot runbook §1.12), then `npm run billing:reconcile -- --url "$URL"`. The release already ran the read-only product-tier check before it deployed (`SKIP_PRODUCT_TIERS=1` skips it). Delete this item after the first clean day, and record the date on MUT-558.

- **MUT-535 (ADR-259): the monthly summary mail, ships dark.** The release migrates `20261121120000_mut535_monthly_summary_mail` (a nullable `users.monthlySummaryMail`; additive). The `monthly_summary_mail` Cloud Scheduler job (days 1-7, 14:00 Jerusalem) stays off until step 4. **In this order:**
  1. Release the API (`make release server`). Nothing is mailed yet.
  2. Release the web (`## web` below): the privacy policy that names this mail (Last updated 21 November 2026) must be live before any summary goes out.
  3. Read who the next run would mail: `npm run billing:monthly-summary-mail -- --dry-run --url "$URL"` (any day; it reports last month and writes nothing, so owed may lag by installments not yet posted). Every `would send` row should be a real paying or trialling person (operator-made accounts included); check that none is an internal or test account. Count the people it would mail: each run sends at most 40 (`monthly_summary_daily_sends`), on days 1-7, so up to ~280 a month fit Resend's free plan (`mail_daily_cap` 90, shared with Malafat). Nearing 250, move Resend to a paid plan and raise `mail_daily_cap` and `monthly_summary_daily_sends` together.
  4. Set `monthly_summary_mail_enabled = true` in `production.tfvars` and apply. The first mails go on the next 1st at 14:00 Jerusalem.
  Delete this item when the first month has gone out, and record the date on MUT-535.

- **MUT-534 (API 1.99.0-mut534, ADR-243): the come-back offer, ₪9 / $3 for the first month back.** The release migrates `20261104120000_mut534_comeback` and `20261104120100_mut534_comeback_stage_index` (a nullable `billing_subscriptions.endedAt` and its index, a `BillingRetentionKind` value, a partial unique index; additive). The `comeback_mail` Cloud Scheduler job stays off until step 4. **In this order:**
  1. **Before the API deploy:** in the live Stripe dashboard, create **two** coupons (Products › Coupons › New), each **Duration** Once, **Apply to specific products:** the Freelancer product only, no date range, no usage limit (the server enforces once per person), **Name** `Welcome back · عرض العودة`: **ID** `mtb3a_comeback_first_month_ils` with **Amount off** ₪20.00 (ILS), and **ID** `mtb3a_comeback_first_month_usd` with **Amount off** $6.00 (USD). Don't use one coupon with a second currency: Stripe's Checkout refuses it for the other currency. Read on Coupons is already on the key (MUT-525). Until they exist nothing is offered and nothing breaks.
  2. Release the API (`make release server`). The nightly reconcile fills `endedAt` for subscriptions that already ended; if its summary says `TIME_BUDGET`, run `npm run billing:reconcile -- --url "$URL"` again.
  3. **The day after**, read who the first run would mail: `npm run billing:comeback-mail -- --dry-run --url "$URL"`. Every row should be a real person whose paid plan ended 30–44 or 90–104 days ago (no internal or test accounts); skips name their reason.
  4. Then set `comeback_mail_enabled = true` in `production.tfvars` and apply: the daily job (10:30 Jerusalem) starts.
  5. Then the web half (`## web` below). Delete this item when both halves are done, and record the dates on MUT-534.

- **MUT-534 (ADR-243): the welcome-back line.** Release the server first (its MUT-534 item above). Nothing to set: Billing's Subscribe step shows the come-back price to someone the mail offered it to. Check: in the sandbox, after a dry-run-reviewed mail, Subscribe says "Welcome back: your first month is ₪9.00, then ₪29.00 a month (the legacy Freelancer figures; per plan since MUT-703)." Delete this item and record the date on MUT-534.

- **MUT-533 (API 1.98.0-mut533, ADR-242): MTB3A's own failed-card mail, ar + en.** No migration. The release adds the hourly `card_failed_mail` Cloud Scheduler job (minute 7; created only where `mailer = "resend"` and `stripe_enabled`). **In this order:**
  1. **Before the API deploy:** in the live Stripe dashboard, Settings › Billing › Revenue recovery: read the Smart Retries policy and set `billing_retry_window_days` in `production.tfvars` to its window (7, 14, 21 or 28 days; Stripe's default "8 tries within 2 weeks" is 14, the variable's default). If the dashboard's window is "1 month", choose 28: the send log keeps 30 days, so nothing longer is allowed, and the reminder's "within N days at most" then reads 2–3 days short. Confirm "If all retries for a payment fail" is **Cancel the subscription** (MUT-534 counts only cancelled subscriptions as lapsed). Confirm the Customer Portal allows updating the payment method (it does today). The restricted key already has what the job reads (Read on Subscriptions and Invoices; the invoice's payment intent, which MUT-531 reads too).
  2. Release the API (`make release server`, Terraform applies the job).
  3. **After the first hourly run** (check `npm run billing:card-failed-mail -- --dry-run --url "$URL"` answers): Settings › Billing › Subscriptions and emails › Manage failed payments: turn **off** the customer email for failed card payments. Keep **on** the email that asks customers to confirm a payment (3-D Secure): MTB3A doesn't send that one. Check in the sandbox: a declined renewal sends one MTB3A mail and nothing from Stripe.
  4. Then the web half (`## web` below). Delete this item when both halves are done, and record the dates on MUT-533.

- **MUT-533 (ADR-242): a past-due plan's Update card.** Release the server first (its MUT-533 item above). Nothing to set: Billing's past-due panel opens Stripe's card form directly. Check: in the sandbox, a past-due plan's Billing shows Update card and it lands on Stripe's card form. Delete this item and record the date on MUT-533.

- **MUT-532 (API 1.97.0-mut532, ADR-240): pause instead of cancel, the stay offer and MTB3A's own cancel.** The release migrates `20261103120000_mut532_pause_retention` (two nullable `billing_subscriptions` columns and the `billing_retention_events` table; additive). No new job. **In this order:**
  1. **Before the API deploy:** on the live restricted key, confirm **Write on Subscriptions** (MUT-333 added it) and add **Write on Invoices** (and **Invoice items**, where Stripe lists them apart): Resume now charges the month as its own invoice. Without them pause and cancel still work, but Resume now answers 409 BILLING_ACCOUNT_NEEDS_HELP and logs a permission error. **Read on Coupons** (MUT-525) serves the stay coupon.
  2. Release the server (`make release server`).
  3. **Before the web release:** create the live stay coupon exactly as pilot runbook §1.9 says (`mtb3a_stay_monthly_50`, 50%, repeating 2 months, Freelancer product only, no end date). Until it exists the cancel flow has no stay step; nothing breaks.
  4. Then the web half (`## web` below). Delete this item when both halves are done, and record the dates on MUT-532.
- **MUT-531 (API 1.95.0-mut531, ADR-238): switch from monthly to yearly in Billing.** No migration and no new job. **Before the API deploy:** check the live restricted key has **Write on Subscriptions** (MUT-333 added it for closing accounts; without it the switch answers 409 BILLING_ACCOUNT_NEEDS_HELP and logs a permission error) and that a switch preview works with it in test mode (`invoices.createPreview`; if Stripe refuses it, add **Write on Invoices**). Runbook 3a's "no plan switching" in Stripe's Customer Portal stays: the switch is MTB3A's own.
- **MUT-525 (API 1.94.0-mut525, ADR-237): the launch offer, 50% off a yearly plan's first year.** Merged; it shows nothing until the live coupon exists. The release migrates `billing_subscriptions.offerId` (additive, nullable) and adds the `renewal_mail` Cloud Scheduler job (10:15 Jerusalem; created only where `mailer = "resend"` and `stripe_enabled`). **In this order:**
  1. **Before the API deploy:** add **Read** on **Coupons** to the live restricted key (Stripe › Developers › API keys › the key › Edit). Without it nothing breaks (every Checkout is full price and the API logs `launch offer coupon could not be read`), but the offer never shows.
  2. Release the server (`make release server`); its plan shows the new `google_cloud_scheduler_job.renewal_mail` and nothing else new.
  3. `npm --prefix server run billing:unlinked -- --url "$URL"` must list **nothing** (an unlinked pilot customer would look new and get the offer); link any it lists first (pilot runbook §1.5).
  4. **Basel sets the end date**, then create the live coupon exactly as pilot runbook §1.8 says (`mtb3a_launch_yearly_2026`, 50%, once, Freelancer product only, `redeem_by` = 00:59 Jerusalem the day after the last day). Turn off Stripe's own "upcoming renewal" emails (Settings › Billing › Subscriptions and emails) so the renewal notice is the only one.
  5. Within 10 minutes `curl -s -H "cookie: <a trialist's session>" https://<api host>/v1/billing | jq .offer` shows the offer with `eligible: true` and `firstYear` `{ ILS: 14500, USD: 4500 }`; a yearly Checkout from the portal shows "Launch offer · عرض الإطلاق" and −₪145.00 on Stripe's page.
  6. Still owed by Basel, not blocking: counsel's read on a terms line for promotional first-year prices and on the 30-day renewal notice (MUT-324's text).
  Delete this item and record the dates on MUT-525.

- **MUT-487 / MUT-511: the move to `mtb3a-production` is done up to C4** (cutover 2026-10-30, `config/gcp.json` `"cutover": "done"`; releases now go to `mtb3a-production` in europe-west1 as `barmajiyatltd@gmail.com`, MUT-523). **Left: C5** (`server/DEPLOYMENT.md` §6d): record the IAM policy, the `copy` output, the measured downtime and the cost before and after (next month's billing export) in pilot runbook §10; revoke the old provider keys (Stripe restricted key, Resend key, the old webhook secrets, the old Turnstile secret); close TD-195; comment the results on MUT-487, MUT-511 and MAL-1465. The old project's teardown is MUT-520, then MUT-521. Delete this item once C5 is recorded.

- MUT-483 (API 1.90.0-mut483) adds `GET /v1/summaries/period` (a read; no migration, no config). Release order: roll the API fully, then tell Malafat to re-vendor 1.90.0-mut483; MAL-1428 (Month summary) ships only after both. After the roll, set up a log-based metric on `summaries.period` (`rows`, `readMs`, `sumMs`) for TD-291's trigger. Delete this item once MAL-1428 is live, and record the date on MUT-483.
- Portal receipt uploads (CORS on the attachments bucket, 2026-10-29): the server release's plan shows `google_storage_bucket.attachments` **updated in place** (a `cors` block for the portal's origins, `PUT` only). Afterwards `curl -si -X OPTIONS "https://storage.googleapis.com/<attachments bucket>/probe" -H "Origin: https://<portal host>" -H "Access-Control-Request-Method: PUT" -H "Access-Control-Request-Headers: content-type,x-goog-content-length-range" | grep -i access-control-allow-origin` names the portal, and a PDF uploads from the portal's Receipts tab and from an expense drawer. Delete this item once checked.
- MUT-444 (API 1.89.0-mut444) adds the `CORRECTION` supplement value (migration `20261029100000`, on its own) and `payment_allocations.releasedAt` (`20261029100100`, nullable). Release order: migrate, roll the API fully, then tell Malafat to re-vendor 1.89.0-mut444; MAL-1368 ships only after both (an old instance during the roll would release a moved payment twice on a reverse, TD-288). The integration key needs `payments:read` and `payments:write` too. Rolling back past it is refused once a correction ran (`rollback:check`). Delete this item once MAL-1368 is live, and record the date on MUT-444.
- MUT-484/468 mail art: `/mail/v1` and `/mail/v2` verified live on 2026-10-29 (200, `image/png`, `immutable`). Left: `server/scripts/mail-preview.sh --send <your inbox> --yes`, then check Gmail web and app, Outlook for Mac and web, Apple Mail, each in dark and light mode, images on and off. Expected in dark mode: no pale squares; headers carry a thin pale halo (by design), chips show as small pastel circles; Apple Mail and iOS Mail stay light (MUT-468). If a client renders a mail broken, roll the server back (`server/DEPLOYMENT.md`, MUT-347). Record the date on MUT-484 and MUT-468, then delete this item.
- MUT-150's landing error reports are merged and stay off until Netlify's production context has `MUTABA3A_LANDING_SENTRY_DSN` and `SENTRY_AUTH_TOKEN` (`server/DEPLOYMENT.md` §1.5 step 9): first the local dry run with the real values, then the two variables, then `make release web`, the console smoke on `/` (an issue in `mutaba3a-landing` with a readable stack) and a check that `/app` sends nothing. Record the date in INFRA's "Error reporting" Status row. Not blocking: without the variables the web release ships exactly as before.

- MUT-262 (password change rotates the session, ADR-194, API 1.72.0-mut262): no migration, no config. Server and phone ship in any order. **Before the release (no deploy needed):** run the Flutter repo's `ios.settings.change-password` flow (`release-qa release --only ios.settings.change-password --wait` on the Mutaba3a QA simulator). It runs against the local API on `:8787`, which must serve mini-crm main at 1.72.0-mut262 or later (restart `npm run dev` in `server/` after this merge): it needs a server that rotates. On the portal, change a password and confirm you stay signed in. Delete this item and record the date on MUT-262.

- MUT-434's OAuth for MCP agents is **on** since api-v0.16.0 (2026-11-07, `oauth_enabled = true`; it also created the nightly `oauth_cleanup` job). Left: with `agent_access` granted to sader@basel.ps (done for MUT-433), run the hand checks in `qa/features/portal-selfservice/connect.yaml` → `real-clients`: add `https://<portal host>/mcp` as a custom connector in Claude.ai and approve it; run `claude mcp add --transport http mtb3a https://<portal host>/mcp` and approve it; both show MTB3A connected with no tools. Record which registration path each used (DCR or CIMD, visible as the client id in Connected apps' audit row) on MUT-434 and in TD-255. Delete this item and record the date on MUT-434.
- MUT-382 (privacy policy truth-up), the server half. In order:
  - **Backups pinned to me-west1** (B4): the release sets `backup_configuration.location = "me-west1"` on `mutaba3a-pg`. Its plan must show an **update in-place**. Afterwards run `gcloud sql backups list --instance=mutaba3a-pg --project=$GCP_PROJECT_ID --format='value(id,location,type)'` and record the locations on MUT-382. Older backups age out within 14 days, and the web half (the policy that says "Tel Aviv") ships after that.
  - **Mail replies**: set `mail_reply_to = "info@mtb3a.com"` in `production.tfvars`. The file is git-ignored, so a commit doesn't carry it. Before that release, info@mtb3a.com must receive mail (send it a test), and info@malafat.app must keep forwarding for older builds.
  - **Minimum phone build** (B5): at the server release that ships the new terms (`CURRENT_TERMS`), raise the floor in `production.tfvars` (`android_min_build` / `ios_min_build`, MUT-457) to the phone build that carries info@mtb3a.com (`legal_links.dart`). Do it **only once that build is live in that store** (§6 rule). Android 0.1.14 is versionCode 12. iOS builds before MUT-457 repeat 1–7 across versions, so the first iOS floor is 8 (the first build after MUT-457), and it makes every older iPhone update.
  - Delete this item and record the dates on MUT-382.

- MUT-435/436's MCP tools are live with OAuth (api-v0.16.0, 2026-11-07), and **inbox writes are on** (`mcp_inbox_writes_enabled = true`) with the floors raised to builds that carry the MUT-436 tolerant decode (`ios_min_build = 8`, `android_min_build = 12`). Left: the real-client hand check above also covers Claude listing profiles, finding a look-alike, adding an expense to a profile (the portal drawer says "Added by Claude") and Claude Code uploading one receipt. Delete this item and record the date on MUT-436.

- **MUT-441's server receipt reading is on** in `mtb3a-production` since the first OCR apply on 2026-10-30 (`server_ocr_enabled = true`; the `receipt-ocr` service, the `receipt-reads` queue and the 5-minute `receipt-read-sweep` job exist). Since MUT-659 it reads **every** uploader's receipts (no per-person grant). Read its log as `barmajiyatltd@gmail.com` (`--account=`), filtering on `jsonPayload.msg="receipt read"`. **Left:** measure a production read's p95 and cold start (TD-278).
  - **MUT-659, once after its API release:** `DATABASE_URL=… npm run receipts:reread -- --backlog --apply` asks for every never-read To-review receipt; the 5-minute sweep reads them. Record the count on MUT-659.
  - A rollback (`make rollback-server`) pins `receipt-ocr` to the target commit's image, or keeps the running one when that commit has none (F6). To switch reading off, set `server_ocr_enabled = false` and release: the service, queue and job are destroyed and receipts stay unread (`readStatus` untouched). `ocr_min_instances = 1` keeps one warm (about $50–70 a month) if pilots find the first read slow (R4).
  - **Rolling back to an API from before MUT-441** (one with no `/jobs/v1/receipts/read`): first switch reading off, set `server_ocr_enabled = false` and apply, or at least pause the sweep, `gcloud scheduler jobs pause receipt-read-sweep --location=europe-west1`. Otherwise the older API answers the 5-minute sweep (and any queued `receipt-reads` task) with 401/404/503 every time, Cloud Tasks retries, and the MUT-328 error alerts fire for nothing. Resume it (`gcloud scheduler jobs resume receipt-read-sweep --location=europe-west1`) once an API with MUT-441 is back.
  - Delete this item once TD-278 is measured, and record the date on MUT-441.

## web

- **MUT-691 (ADR-377): the website is prerendered and unknown paths are a real 404.** `make release web` builds with headless Chromium (Playwright's browser must be installed on the release Mac: `npx playwright install chromium` if the prerender says it is missing). Check after the release: `curl -sI https://mtb3a.com/no-such-page` answers 404; `https://mtb3a.com/en/` shows English with JavaScript off; `/robots.txt` names `/sitemap.xml`. **Then, Basel:** verify `mtb3a.com` as a Domain property in Google Search Console (a DNS TXT record at the registrar) and submit `https://mtb3a.com/sitemap.xml`. Delete this item and record the date on MUT-691.

- **MUT-693: the monthly Search Console report needs a service account (Basel).** In Google Cloud (project `mtb3a-production`) create a service account with no roles, make a JSON key, save it as `~/Work/_keys/barmajiyat/search-console.json` (never in the repo), enable the Search Console API on the project, then in Search Console › Settings › Users and permissions add the account's `client_email` as a **Restricted** user on the `mtb3a.com` property. Check: `npm run seo:report -- --month <last month>` writes `docs/seo/reports/YYYY-MM.md`; until then `npm run seo:report -- --dry-run` prints a sample. Also by hand after the release: run one help page and the home page through Google's Rich Results Test (Article, Breadcrumb, Organization found; no errors). Delete this item and record the date on MUT-693.

- **ADR-283: the landing and its FAQ catch up with the month** (trying it without an account, receipts read, the accountant and share links). The Starter and invoicing copy stays hidden until the API says `starterPlan: true`, so this release can go before or after the API one. The live privacy policy still says the home page asks "whether sign-up is open"; the drafts held for MUT-732 say "sign-up and the free plan", so that wording lands when MUT-732 publishes. Delete this item after the release.

- **MUT-1043: the website hydrates its prerendered pages, and the old Netlify host is noindex.** Nothing to set: `make release web` builds the server render itself, and `netlify deploy` from the checkout ships `netlify/edge-functions/legacy-noindex.ts` with the site. Check after the release: `curl -sI <legacy.landing from config/hosts.json>/ | grep -i x-robots-tag` answers `noindex`, and `curl -sI https://mtb3a.com/ | grep -i x-robots-tag` answers nothing. Delete this item and record the date on MUT-1043.
- **MUT-732 (ADR-468): the rewritten privacy policy and terms 2026-12-07 are published; everyone accepts the terms again.** Order: `make release web` first (it serves `/terms/2026-12-07` and the new `/legal/terms-versions.json`; the web preflight refuses any `[TODO`), then `make release server`, whose `check-terms-live` refuses until the new text is live. After the server release every person is asked to accept 2026-12-07 on their next sign-in (Basel approved the re-accept). Filing MUT-567 can follow once both are live. Delete this item after the release.

- **MUT-535 (ADR-259): the privacy policy names the monthly summary; You › Account gets its switch and `/mail-off` its page.** Release after the server's MUT-535 step 1 (the switch reads `GET /v1/me/monthly-summary-mail`; on an older API the row stays hidden). Nothing to set. Check: You › Account shows "Monthly summary email" for a paying or trialling account, and `https://mtb3a.com/privacy` says "Last updated November 21, 2026" (adjust the date in `landing.json` en + ar if the policy ships later). Delete this item and record the date on MUT-535.

- **MUT-532 (ADR-240): Billing's own cancel flow.** Release the server first (its MUT-532 item above, steps 1–3). **After `make release web`:** in the live Stripe Customer Portal settings turn **off** "Cancel subscriptions" (pilot runbook §1.7 step 3a); keep the payment method, invoice history and business details, and still no plan switching or pausing. Doing it before the release would leave nobody able to cancel in between. Check: a portal session from Billing shows no cancel, and Billing › Cancel plan opens the Why? step. Delete this item and record the date on MUT-532.
- MUT-291's carry-over is merged and `config/hosts.json` is at stage `live`, so the next `make release web` turns on the old app's carry-over screen. **Release the server first**: `/carry-over/receive` ships in the API image. With web first, every carry-over falls back to the file after 10 s (TD-232). Then `DEPLOYMENT.md` §5a step 6 (the day-7 check, then stage `redirect`). The same order holds for any later change to the free app's Dexie version. Keep the `mutaba3a.netlify.app` site name reserved for as long as a build trusts it (TD-231). Delete this item once the day-7 check passes, and record the date on MUT-291.
- MUT-402 ships the outlined MTB3A logotype (`src/assets/brand/wordmark.svg`). Attach Thmanyah's written OK for the outlined logotype to MUT-401 (Basel reports they confirmed it on 2026-10-22; brand-v2 decision 4 keeps this a guardrail, not a blocker). Delete this item and record the date on MUT-402.
- MUT-387 moves the Malafat OAuth client identity to `https://mtb3a.com/.well-known/oauth-client.json`. `make release web` now waits for the live document and checks it (`npm run release:oauth-client`); it printed ✓ for web-v0.3.4 on 2026-11-13. Left: in Malafat, list `oauth_clients` rows with `client_id = 'https://mutaba3a.app/.well-known/oauth-client.json'` in each tenant schema and report the counts before deleting any. Delete this item and record the date on MUT-387.

## Switch rollout (Basel, 2026-11-27; one release for stages 1–5, 2026-11-28)

Target: **on** `STARTER_PLAN`, `PLAN_CHECKOUT`, `OPEN_SIGNUP`, `PAID_BUSINESS_CAPS`, `PAID_HARD_CAPS`, `ACCOUNTANT_PROVISIONING`, `TWO_FACTOR_ISSUING_GATE_ENABLED`, `MALAFAT_SIGN_IN`, `MALAFAT_DELEGATION`; **off** `INVOICING_FOR_ALL` and `ACCOUNTANT_PLAN` (until MUT-747); **removed** `PORTAL_LEGACY_REDIRECT` (its own ticket). **Stages 1–5 go on together, in one server release** (Basel, 2026-11-28: it replaces one stage per release); stage 6 follows when Malafat is ready. Each switch is one line in the git-ignored `server/infrastructure/terraform/production.tfvars`, then `make release server`; the plan must change only `google_cloud_run_v2_service.api`'s env, plus stage 5's one Scheduler job. To undo a stage, set its lines back to `false` and release; each stage's own rollback still works alone.

This section isn't printed by `make release` (only `## server` and `## web` are); the first item under `## server` points here. The facts below come from the items above, ADR-284, 288, 289, 291–300 and the plans in `.claude/designs` and `docs/designs`. As of 2026-11-27 production runs API 1.141.0 (`api-v0.21.0`) and web `web-v0.4.0`: none of the code these switches turn on is released yet.

**Status, 2026-11-28 night (release run while Basel was away):** api-v0.22.0 and web-v0.5.0 are live. Stages 1 and 5 went on in that one release (`starter_plan`, `plan_checkout`, `accountant_provisioning`, plus `fcm_project_id = "mtb3a-barmajiyat"`); stage 2 (`open_signup`), stage 3 (the two-step issuing gate) and stage 4 (`paid_*_caps`) stay off. Phone 0.3.0 (build 27) is in App Store review (manual release, phased) and at 20% on Play production. **Still open for Basel:** (1) the Firebase role grant in the MUT-780 item above (push sends are refused and logged until then); (2) approve each accountant in the Operator console (passkey step-up), then send their setup links; (3) before anyone pays in Israel: the Customer Portal address setting, Stripe Tax's head office and the Israeli VAT file (MUT-749), because `plan_checkout` is on for everyone; (4) the App Privacy answers in App Store Connect for the push token (docs/privacy/store-privacy-answers.md in the Flutter repo has the wording); (5) press Release in App Store Connect after Apple approves, and `promote_production` on Play after 24 h at 20%. **Lesson:** `make release server` with no terminal stops at Terraform's own approval prompt after the migrations; finish with `AUTO_APPROVE=1 ./scripts/deploy.sh` (it reuses the pushed image and re-runs migrations idempotently), then `scripts/tag-release.sh api <version> --push`.

### Before flipping 1–5 (one release)

- [ ] **Their code is live, switches off:** api-v0.22.0 and web-v0.5.0 (main, with MUT-780, 782–786), and phone 0.3.0 **live in both stores** (it carries the gift sheet, MUT-706; stage 4 needs it, and stage 1 needs `PLAN_LIMIT` parsing, which 0.2.1+25 already has).
- [ ] **Stage 2's Solo trial (TD-344):** a live-API QA flow of the trial Checkout, then the portal's `SOLO_TRIAL_CHECKOUT = true` (a code change in `SoloTrialStep.tsx`, so it ships in the web release) and `solo_trial_offer_since` in tfvars. Or Basel decides open sign-up goes on without the trial (the MUT-737 item's "all together", plan Q2).
- [ ] **Stage 3:** every person who issues (sader@, review@) has turned two-step sign-in on.
- [x] 2026-11-28: **Stage 4:** the restricted key has Write on Subscription Schedules. Its UI is built: Change plan (MUT-734) and the gift notice (MUT-733) in the portal, the gift sheet in the phone (MUT-706).
- [ ] **Stage 4:** `npm run billing:uncovered -- --url "$URL"` and Operator › Usage for Solo, Business and Firm payers over their count, on the released API.
- [x] 2026-11-28: **Stage 5:** one activation in Stripe test mode to settle TD-361 (done: Checkout saved the typed email, now cleared by the webhook, see CHANGELOG); the partner accountant approved in the Operator console.
- [x] 2026-11-28: **Stage 5:** the restricted key allows Customers search; `mutaba3a-account-purge` is ENABLED in production.
- [ ] **Before the first Israeli charge:** Barmajiyat's Israeli VAT file open (MUT-749, ADR-286).
- Stage 6 waits for Malafat's MAL-1539 and MAL-1541.

### Stage 1: `STARTER_PLAN` + `PLAN_CHECKOUT` (MUT-731, MUT-702 Part B; ADR-284, ADR-288)

- **Live first:**
  - The API with MUT-731 (1.145.0), MUT-702 Part B (1.146.0) and MUT-750 slice A (1.156.0), released with both switches off. Their migrations: `20261126120000_mut731_starter` and `20261127120000_mut702b_provider`.
  - The web release with the portal's Starter notices, business pick and plan Subscribe step. These are built on main but not in `web-v0.4.0`.
  - The phone build that parses `PLAN_LIMIT`, live in both stores. Released phones treat an unknown 409 as terminal. 0.2.1+25 handles it: **live, confirmed by Basel 2026-11-28.**
  - **MUT-703 (API `1.210.0-mut703`, ADR-340): offers on Solo, Business and Firm.** No migration, no new env. `offers.json` names three new coupons on the plans' products: launch 50% off the first year until 21 Feb 2027, stay 50% for 2 months, come-back 67% off the first month (monthly only). The legacy Freelancer coupons stay as they are. Until the coupons exist the plans simply have no offer (warned), so the API can go out before step 1–2 below, but all of it comes before `plan_checkout = true`.
    1. ~~The live restricted key adds **Write on Coupons**~~ **Done 2026-11-28.**
    2. ~~`billing:plans -- --apply --live`~~ **Done 2026-11-28:** the three coupons created; the dry run after says "nothing to do". A coupon of another shape already under one of the ids stops the run (exit 2, "give the spec a new id"); nothing is written.
    3. Release the web with the picker's offer lines (MUT-705 + MUT-703's UI half).
    4. Check: `GET /v1/billing` for a never-subscribed account lists `plans[].launch` with the first-year amounts (Solo ₪195 / $60, Business ₪445 / $135, Firm ₪1,245 / $375); a yearly Business Checkout in the sandbox reaches Stripe's page with the launch line; `npm --prefix server run billing:renewal-mail -- --dry-run` counts plan subscriptions.
    5. Before 21 Feb 2027 nothing to do: the coupon stops on its own. To end it early, list it in `RETIRED_COUPON_IDS` (`server/src/scripts/stripe-plans.ts`) and run the script.
  - MUT-705 (the portal's plan picker): the MUT-702 Part B and MUT-731 items above turn the switches on "with" it. Backlog in Jira.
- **Operator steps (Basel):**
  1. The live restricted key adds Write on Products, Prices and Tax Rates, and keeps Customers, Checkout Sessions and Customer portal.
  2. Stripe Tax's head office in the live account is Barmajiyat's UK address. Barmajiyat's Israeli VAT file must be open before the first Israeli charge (ADR-286, MUT-749; Backlog).
  3. ~~The catalog: `npm --prefix server run billing:plans -- --apply --live`~~ **Done 2026-11-27, nothing to change.** The run found the Israeli VAT rate, the 3 products and all 12 prices already right.
  4. ~~`npm --prefix server run billing:product-tiers`~~ **Done 2026-11-28:** 4 live products, each with its tier, 0 subscriptions.
  5. In the Customer Portal settings, let customers edit their billing address.
  6. `npm --prefix server run billing:reconcile`, so every lapsed subscription has `endedReason` and `trialEnd`. A null reason reads as a deliberate cancel, which stays read-only.
  7. A dry look: run `npm run billing:uncovered` and open Operator › Usage to see who moves to Starter and who will be asked to pick a business. Check `monthly_summary_daily_sends` against the Starter people the summary now reaches.
- **tfvars:** `plan_checkout = true` and `starter_plan = true`. Leave `solo_trial_offer_since` unset. The Solo trial waits until Checkout sells Solo with `trial: true` (TD-344) and the portal's `SOLO_TRIAL_CHECKOUT` is on. It is `false` in `SoloTrialStep.tsx` today.
- **Check:**
  - `GET /v1/billing` lists the Solo, Business and Firm `plans`.
  - `GET /v1/self-service` says `starterPlan: true`.
  - An account with nothing covering it reads ACTIVE on Starter (`/v1/me` `plan.current`).
  - A fourth document in a month on Starter answers 409 `PLAN_LIMIT`.
  - A Subscribe from the portal reaches Stripe's page in the address's currency. An Israeli address shows VAT on top.

### Stage 2: `OPEN_SIGNUP` (MUT-737, ADR-289)

- **Live first:**
  - Stage 1 released. Terraform and the server refuse `open_signup` without `starter_plan`.
  - The API with MUT-737 (1.155.0).
  - The MUT-737 item above turns it on with `plan_checkout` and the portal's `SOLO_TRIAL_CHECKOUT` (plan Q2: all together), so the Solo trial in stage 1 is its prerequisite.
- **Operator steps:**
  1. `npm --prefix server run signups:release` (dry run: who is still waiting).
  2. `npm --prefix server run signups:release -- --apply`. Each person opens on Starter and gets the ready mail once. Exit 1 lists failures; a re-run is safe.
  3. After the release, run `signups:release -- --apply` once more for any sign-up redeemed in between.
- **tfvars:** `open_signup = true`.
- **Check:**
  - A new webmail sign-up opens ACTIVE on Starter with no review.
  - The operator's approve and decline answer 409 `SIGNUP_REVIEW_RETIRED`.
  - No hourly review digest arrives.

### Stage 3: `TWO_FACTOR_ISSUING_GATE_ENABLED` (MUT-710, ADR-274 D10)

- **Live first:**
  - The portal screens that turn two-step sign-in on. They are built on main but not in `web-v0.4.0`, so the next web release carries them.
  - The phone build that turns it on, live in both stores. The Flutter checkout has it; confirm that build is live.
  - Every person who issues (sader@, review@) has turned two-step sign-in on. Otherwise they get 403 `TWO_FACTOR_SETUP_REQUIRED`. `npm run two-factor:coverage -- --url "$URL"` (MUT-1151) lists every owner of an issuing profile who still has it off; it must print nobody.
  - The phone floor at the first build with two-step sign-in, 0.3.0+27 (MUT-850): **set** in `production.tfvars` on 2026-12-06 (`ios_min_build = 27`, `android_min_build = 27`; 0.3.0 is 100% in both stores). The gate is already on in production, so this is the remaining step: the next `make release server` needs `ALLOW_MIN_BUILD_CHANGE=IOS_MIN_BUILD,ANDROID_MIN_BUILD`. From then on a build below 27 that signs in to an account with two-step on gets 426 (the update screen) instead of a 403 it can't read. If it locks out more phones than expected (watch the `APP_UPDATE_REQUIRED` warn lines), use the kill switch in DEPLOYMENT.md "Undo a bad floor".
  - MUT-835 (a Malafat-only issuer can link with two-step sign-in on) and MUT-854 (the phone hides the password field for them).
- **Operator steps:** none besides the checks above (see the MUT-710 item, point 2).
- **tfvars:** `two_factor_issuing_gate_enabled = true`.
- **Check:**
  - sader@ issues a document after signing in with the second step.
  - An issuer without two-step sign-in gets 403 `TWO_FACTOR_SETUP_REQUIRED` on `PUT /v1/issuer` and sees the portal's prompt.

### Stage 4: `PAID_BUSINESS_CAPS` + `PAID_HARD_CAPS` (MUT-734, MUT-733; ADR-291, ADR-293)

- **Live first:**
  - Stage 1 (`plan_checkout`).
  - The API with MUT-734 (1.157.0; migration `20261127180000_mut734_plan_changes`) and MUT-733 (1.159.0).
  - **Change plan in the portal:** the Change-plan pane, the scheduled line with Undo, and "Move to Starter instead": built (MUT-734 portal, merged 2026-11-28). A subscriber at the cap must be able to upgrade.
  - **The gift screens:** the portal's gift notice and held-request retry (MUT-733 portal, merged 2026-11-28), and phone 0.3.0 with the gift sheet (MUT-706, merged) **live in both stores**. Older phone builds would show a hard cap where a gift was due.
- **Operator steps:**
  1. The live restricted key adds Write on Subscription Schedules.
  2. Before `paid_business_caps`: `npm run billing:uncovered` and Operator › Usage for Solo, Business and Firm payers over their count. They will be asked to pick.
- **tfvars:** `paid_business_caps = true` and `paid_hard_caps = true`.
- **Check:**
  - A Solo payer's second business answers 409 `PLAN_LIMIT` `businesses`.
  - A Solo or Business payer at the document cap gets 409 `PLAN_LIMIT` with `gift: 'available'` once. After the gift the meter lifts until the 1st.
  - Firm is never refused.

### Stage 5: `ACCOUNTANT_PROVISIONING` (MUT-763..772; ADR-292 and its MUT-772 amendment, 294, 295, 300, 320, 325)

- **Live first:**
  - Stage 1 (`plan_checkout`, for the activation Checkout).
  - The API with MUT-764..767 (1.158.0 to 1.170.0) and MUT-769's dead-link flag (1.211.0: `provisioned` on the setup-link check), and MUT-763's migration `20261127150000_mut763_accountant_provisioning`. No migration since.
  - **The accountant screens, in the same API image (the portal ships in it):** the desk with Add customer, the Customer drawer and Take card (MUT-768), CodeReveal and Activating (MUT-770), and `/setup`'s claim branch with the code step (MUT-769). Release QA: `portal.accountant-desk.{add,code,take-card,claimed,a11y}` and `portal.setup.{claim-code,claim-refused}`. The plan's order is migrate → server (switch off) → portal → switch on for the partner → widen. Phone surfaces are a later follow-up (plan T10/DT8), not part of this stage.
- **Operator steps:**
  1. ~~One activation in Stripe test mode to settle TD-361~~ **Done 2026-11-28:** Checkout does store the typed email (and the cardholder name); the `checkout.session.completed` handler now clears the email of an unclaimed account.
  2. The live restricted key allows Customers search.
  3. The hourly account purge is running. It deletes what the sweep expires at day 60.
  4. Approve the partner accountant ahead in the Operator console (`PUT /v1/operator/accounts/{id}/accountant-provisioning`; this works while the switch is off).
- **tfvars:** `accountant_provisioning = true`. The plan also adds `google_cloud_scheduler_job.accountant_unclaimed_sweep` (`mutaba3a-accountant-unclaimed-sweep`, daily 10:00 Jerusalem, `POST /jobs/v1/accountants/unclaimed-sweep` with the job token).
- **Check:**
  - The approved accountant's Add customer creates an account and shows the code once.
  - The customer gets the `customer-setup` mail; its link opens `/setup` naming the accountant and the business, takes the code, then the password, and ends on Billing › Subscribe on the business (or the app when the card was taken in the room).
  - Take card on the desk returns from Stripe to Activating, then Active within 2 minutes.
  - `gcloud scheduler jobs run mutaba3a-accountant-unclaimed-sweep --location=europe-west1` answers 200.
- **Rollback:** `accountant_provisioning = false` and `make release server`. The accountant routes answer 404 and the sweep job goes; created accounts, grants and subscriptions stay, and a customer can still claim with a link already mailed (ADR-292 amendment).

### Stage 6: `MALAFAT_SIGN_IN` + `MALAFAT_DELEGATION` (MUT-595, MUT-593; ADR-254)

- **Malafat's side is still "Idea" in Jira:** MAL-1539 (the tenant OAuth server's userinfo and MTB3A's redirect URIs) and MAL-1541 (each lawyer's connection: the token store, `private_key_jwt`, the generated MTB3A client). This stage waits for both.
- **Live first:**
  - Malafat lists `https://app.mtb3a.com/v1/auth/malafat/callback` in `MTB3A_SIGN_IN_REDIRECT_URIS` and releases it (MAL-1539).
  - Malafat publishes its JWKS (MAL-1541).
  - The portal's Malafat screens are in the API image already (MUT-596).
  - The phone's Sign in with Malafat and Connected apps (MUT-597, In Review), live in both stores.
- **Operator steps:**
  1. Register Malafat's client: `MUTABA3A_ADMIN_TOKEN=… npm run oauth:client -- register --url "$URL" --name Malafat --jwks-uri <https URL> --redirect-uri <Malafat's callback>`, and give Malafat the `clientId`.
  2. After the release, turn the pilot firm (Sader's office) on in the operator console (`POST /v1/operator/organizations/{id}/malafat-delegation`).
- **tfvars:** `malafat_sign_in = true` and `malafat_delegation = true`.
- **Check:**
  - `GET /v1/self-service` says `malafatSignIn: true`, and the portal shows Sign in with Malafat.
  - A lawyer of the pilot firm signs in through Malafat.
  - Connected apps lists Malafat.
  - Change password still asks for the current password (MUT-596 item).
  - If Malafat's key is ever compromised: `npm run oauth:client -- disable --url "$URL" --client-id <id>`.

### MUT-712: Malafat firm money by role (API 1.217.0-mut712)
- **Release scope:** API and portal; the phone ships from the Flutter repo (MUT-720).
- **Operator steps, in this order:**
  1. Malafat re-issues the firm's key with the optional scope `expenses:read` (`GET /v1/integration` lists it under `missingOptionalScopes` until then); without it Malafat shows no expenses.
  2. Malafat sends the full member list again with its new `BOOKKEEPER` role. Until it does, an office admin is still a BOOKKEEPER here and can record received payments.
  3. Only after Malafat writes money as the person for every route (MAL-1604, and the server routes in the contract notes marked follow-up) turn on `MALAFAT_REFUSE_KEY_MONEY_WRITES=true`. Leave it off before then.
- **Check:** a Partner records Owed on a matter from the portal and sees it in Malafat; a Bookkeeper records a payment; an associate cannot; `GET /v1/expenses?projectId=…` with the key lists a matter's expenses.

## MUT-585: partner terms (API 1.241.0-mut585, with MUT-580)
- **Migration** `20261202150500_mut585_partner_terms` (additive, `partner_terms_acceptances`); deploys with the API. Dark behind `PARTNER_PROGRAM`.
- **Web first:** `/partner-terms` lives on the website, which must be live before a partner can accept (the API names the version and its text fingerprints; `scripts/__tests__/partner-terms.test.ts` keeps them in step).
- **Before any partner is paid:** `docs/commercial/partner-program.md` holds Basel's answers (all three questions, 2026-12-08; Barmajiyat Ltd pays partners) and his approval of the terms 2026-12-08, and the draft terms and privacy paragraph are reviewed (Basel). The page shows the draft line until the operator marks the terms final (MUT-1065).

## MUT-585: partner terms 2026-12-08 (follows Basel's answers; web + API together)
- New version, no migration: files `src/content/legal/partner-terms/2026-12-08.{ar,en,he}.json` and new pins in `CURRENT_PARTNER_TERMS`. DRAFT until the operator marks it final; every partner accepts it again (MUT-1065 rules).
- **After this release deploys:** mark partner terms 2026-12-08 final in Operator › Partners (MUT-1065). Basel approved 2026-12-08. Final can only be set once this version is live.
- Basel's review before marking final: own-profession standards, 10% withholding without a certificate, consent to "Your accountant is an MTB3A partner", liability limited to software and technology. The privacy paragraph's new sentence goes in with MUT-732's policy.

## MUT-1065: the operator makes the partner terms final, no deploy (API 1.240.0-partner, with MUT-585)
- **Migration** `20261202170000_mut1065_partner_terms_status` (additive, `partner_terms_status_changes`; merging it restarts the shared dev API). Deploys with the API.
- **Web + API together:** the draft line left the hashed texts (new sha256 pins in `server/src/partners/terms.ts`); `/partner-terms` now renders it from the public `GET /v1/partner-terms`. A website without this change still shows the old draft line from its own file, which is safe; a website with it and an older API reads DRAFT (the request fails), also safe.
- **The program can ship ON:** while the terms are DRAFT, `POST /v1/partner/terms` answers 409 TERMS_NOT_FINAL and the Partner tab shows "Not in force yet" with no Accept, so no one accepts a "not in force" text.
- **After the adviser approves (Basel, on the spot):** Operator › Partners › "Mark the partner terms final" (passkey). It records who, when, the version and its sha256 per locale (`partner_terms_status_changes` + an audit row on the operator's profile); `/partner-terms` then says "In force from <date>". Back to draft is possible until the first partner accepts. The admin twin is `PUT /admin/v1/partner-terms/status {"state":"FINAL"}`.
- **If the adviser changes the wording:** that is a normal release, never this switch. Write new files `src/content/legal/partner-terms/<new date>.{ar,en,he}.json`, point `CURRENT_PARTNER_TERMS` at the new version with its new pins (`scripts/__tests__/partner-terms.test.ts` keeps them in step), release web + API; the new version starts as DRAFT and every partner accepts it again once the operator marks it final. A FINAL row only counts for the fingerprints it recorded, so editing a file under the same version reads as DRAFT again.

## MUT-583: the Partner tab in Client books (API 1.239.0-partner, analytics 2.19.0, with MUT-580..585, 1019, 1020)
- **No migration.** Dark behind `PARTNER_PROGRAM` and the per-user `partner_program` feature.
- **Portal + API ship together:** the Partner tab reads the new `GET /v1/partner` shape (`counts` changed from by-status to the five chips; counts hidden until the terms are accepted). Nothing else reads `/v1/partner`.
- **Analytics 2.19.0:** the Flutter copy of `events.json` follows when the phone emits `download` (it does not today).
- **Art:** `partner-empty` (+ `-rtl`) from Claude Design is wired (generated scene, off the placeholder list).
- **Check:** a partner opens Client books › Partner, accepts the terms, copies the link and downloads the QR; a client signs up through it; the tab shows Signed up 1 and "1 other"; a client who shares a book with him is named.

## MUT-1019, MUT-1020: /join page and the operator's Partners report (API 1.242.0-mut1020, with MUT-580..585)
- **No migration.** Dark behind `PARTNER_PROGRAM`: with it off `/v1/join/{code}` answers `{valid:false}` (the page is the plain sign-up) and Operator › Partners reads a 404.
- **Portal + API ship together:** the Partners page sends `source` on the report routes; an older API ignores it.
- **Universal link:** `/join/*` must be served by the portal's SPA fallback on `app.mtb3a.com` (it is one more client route; nothing to configure if the fallback serves every path).
- **Check:** open `/join/<code>` signed out (the chip shows), sign up, finish the setup link, then Operator › Partners shows the person under the partner (Link source); an old or rotated code shows the plain sign-up.

## MUT-1080: receipts by email go live (Basel's checklist, stage 1 to 3)

Prepared by epic-ops on 2026-12-06; **nothing here is applied**: every step below is Basel's, on his command, in this
order. Receipts by email ships dark (`EMAIL_RECEIPTS` unset) and opens in three stages; each stage gets **one week with
no blocking issue** before the next. Everything the checklist points at is in the repo: Terraform
(`server/infrastructure/terraform/email_receipts.tf`), the Worker (`server/infrastructure/frontdoor/worker/inbound-mail.js`),
the dashboard spec (`docs/analytics/receipts-by-email-dashboard.md`), the usability script
(`docs/operations/receipts-by-email-usability-test.md`) and the copy (`docs/marketing/receipts-by-email-launch.md`).

### Before stage 1: approvals and checks outside production

- [ ] **A1. Approve the privacy paragraph with its new address.** The policy (en, ar) again has its "Receipts by email"
  section, naming `receipts@mtb3a.cloud` and Cloudflare (the text Basel approved on 2026-12-03; only the address changed,
  `.com` to `.cloud`), and "Last updated 6 December 2026" (MUT-732's process: an edit plus a new date, the policy is
  ordinary copy, not a frozen accepted text). Hebrew readers get the English policy until MUT-686.
- [ ] **A2. Look at the landing art** in the QA run's screenshots (`just-forward-en`, `just-forward-ar`,
  `just-forward-ar-375`). The block stays invisible until stage 3, so this blocks nothing.
- [ ] **A3. Analytics contract 2.40.0** (`expense_recorded` gains `source`, `edited`, `hours_to_approval`): the Flutter
  copy of `events.json` follows with the phone release; the dashboard reads portal data until then.
- [ ] **B1. The 25 MiB check, outside production** (below, "The 25 MiB check").
- [ ] **B2. Real samples instead of synthetic fixtures.** Forward one real Gmail filter forward and one real Gmail
  confirmation (en, plus the ar and he subjects) to a local API through `POST /admin/v1/dev-inbound` and check the
  parser (MUT-1088, MUT-1073, spike §7); replace the synthetic fixtures with them.
- [ ] **B3. Memory and deadline (MUT-1148, MUT-1139):** Terraform already sets the API to 1 GiB and the inbound task has
  its own 180 s deadline in code. Confirm the plan in step 1 below shows the memory change, and nothing else but the image.

### Stage 1: Basel and the testers (by operator grant)

- [x] (2026-12-05) **1. Release the API and the web together, with the Terraform apply.** The API carries the intake and its
  migrations (the sections above: MUT-1072, 1073, 1077, 1141 and the rest), the web carries the portal surfaces and the
  privacy paragraph. The apply creates the HMAC secret `mutaba3a-api-inbound-hmac-secret` (it exists from the first
  apply, switch on or off) and raises the API's memory; check the plan shows only `google_cloud_run_v2_service.api` (image,
  memory) and the secret and its access, not the job, the metric or the dashboard (they wait for `email_receipts`).
  With the web live, the policy names an address that does not receive mail yet until step 2 is done: do steps 1 to 3 in
  one sitting.
- [x] (2026-12-05, per `production.tfvars`: routing live, `receipts@` rule, catch-all Drop) **2. Cloudflare** (the account that holds `mtb3a.cloud` and the Workers), all of it below under "Cloudflare steps".
  The DNS checks must hold before step 3.
- [x] (2026-12-05) **3. `email_receipts = true` in `production.tfvars`, apply.** The plan adds the daily job
  `mutaba3a-receipt-email-maintenance`, the log metric `receipt_email_received`, the dashboard "Receipts by email", and
  changes only `google_cloud_run_v2_service.api` (env `EMAIL_RECEIPTS`, `INBOUND_HMAC_SECRET`). It needs
  `server_ocr_enabled` (already true: the inbound task rides `READ_QUEUE`, with `API_ORIGIN` and `READ_INVOKER_SA`).
- [ ] **4. Grant `email_receipts`** to Basel and each tester: Operator › account › features (or
  `PUT /v1/operator/accounts/{id}/features/email_receipts`).
- [ ] **5. Check it works (the Cloudflare step 7 below):** forward a receipt from a verified sender; it shows under
  Expenses › Receipts with its email icon within a minute; Cloud Logging `jsonPayload.event="receipt_email_received"`
  shows an `outcome` other than `refused`; `info@mtb3a.com` still arrives in Microsoft 365.
- [ ] **6. Build the dashboards** (no PostHog or Monitoring change is made by the ticket): the PostHog insights from
  `docs/analytics/receipts-by-email-dashboard.md` in the Mutaba3a project (304889), and open Monitoring › Dashboards ›
  "Receipts by email" (Terraform made it). Link both on the epic MUT-1067.
- [ ] **7. A clean week.** Blocking = a wrong receipt filed, mail lost, a `refused` that is not zero, or anyone seeing
  another account's mail. Watch the outcome chart and the setup funnel.

### Stage 2: selected paid accounts (by grant)

- [ ] **Gate: the privacy paragraph is live** on `mtb3a.com/privacy` (step 1 of stage 1 put it there).
- [ ] **8. Run the usability test** with at least 5 people (`docs/operations/receipts-by-email-usability-test.md`):
  4 of 5 finish tasks T1 to T5 without help; every problem is fixed or filed.
- [ ] **9. Grant `email_receipts`** to the chosen paid accounts (the same Operator screen).
- [ ] **10. A clean week** by the same measure.

### Stage 3: every paid plan

- [ ] **Gate:** stage 2's week is clean and the usability bar is met with its findings fixed or filed.
- [x] (2026-12-06) **11. `email_receipts_all_paid = true`, apply.** The API gets `EMAIL_RECEIPTS_ALL_PAID=true`; `/v1/self-service`
  says `emailReceipts: true`, so the phone and portal show the feature to every paid plan, and the website's
  "Just forward." block appears by itself (no web release needed for it).
- [ ] **12. Landing and store, on Basel's command:** the marketing lines still waiting on a native-briefed author and his
  yes (`docs/marketing/receipts-by-email-launch.md` §2), the store screenshot slide and "What's new" with the phone
  release that carries receipts by email. Netlify and the stores change only then.
- [ ] **13. Release notes** through the release scribe.
- [ ] **14. The 30-day review:** post it on the epic MUT-1067 against the epic's success measures (from the dashboard,
  the outcome chart and the operator's grant list).

### Turning it off

- **Everything:** `email_receipts = false`, apply: `/v1/receipt-email` answers 404, the webhook 503; the Worker treats
  5xx as a temporary failure, so the sender retries. Disable the `receipts` rule in Cloudflare as well if it stays off
  for more than a day. Keep the secret: replacing it means `wrangler secret put` again.
- **Back to stage 2:** `email_receipts_all_paid = false`, apply (the grants keep working).
- **Gmail automatic forwards only:** `email_receipts_auto_forward = false`, apply.

### Cloudflare steps (step 2)

- **Cloudflare (Basel, account that holds `mtb3a.com` and the Workers).** The address is `receipts@mtb3a.cloud` (MUT-1257, ADR-390 amendments): `mtb3a.cloud` is its own zone on this account, bought at Namecheap, and Email Routing runs on it. Cloudflare could not route a subdomain of `mtb3a.com` without enabling Email Routing on the apex, which would stop Microsoft 365. From `mini-crm/`, `source scripts/prod-env.sh` first.

  > **Warning: never change the apex `mtb3a.com` MX or SPF.** They are Microsoft 365's (MX `mtb3a-com.mail.protection.outlook.com`, SPF `include:spf.protection.outlook.com`) and carry every `@mtb3a.com` mailbox, `info@` included. Nothing below touches the `mtb3a.com` zone. If a step ever shows the `mtb3a.com` zone, stop.

  1. Add `mtb3a.cloud` to Cloudflare (Add a domain, Free plan); it imports no records (none exist). At Namecheap: Domain List › Manage › Nameservers › Custom DNS, paste Cloudflare's two nameservers (DNSSEC off at Namecheap first). Wait until the zone is Active.
  2. Deploy the Worker (`npx wrangler login` once, or `CLOUDFLARE_API_TOKEN` with Workers Scripts: Edit). The Worker belongs to the account, not to a zone:
     ```bash
     API_URL=$(gcloud run services describe mutaba3a-api --region=europe-west1 --project=mtb3a-production --format='value(status.url)')
     cd server/infrastructure/frontdoor/worker
     npx wrangler deploy inbound-mail.js --name mtb3a-inbound --compatibility-date 2026-12-01 --var "API_URL:$API_URL"
     gcloud secrets versions access latest --secret=mutaba3a-api-inbound-hmac-secret --project=mtb3a-production | npx wrangler secret put INBOUND_HMAC_SECRET --name mtb3a-inbound
     ```
     `API_URL` is the Cloud Run URL, not `app.mtb3a.com` (no hop through the front door Worker). Check: Workers › `mtb3a-inbound` › Settings shows `API_URL` (text) and `INBOUND_HMAC_SECRET` (secret).
  3. `mtb3a.cloud` › Email › Email Routing › Get started. Accept the records it proposes, all on `mtb3a.cloud`:
     | Name | Type | Value |
     |---|---|---|
     | `mtb3a.cloud` | MX | `route1.mx.cloudflare.net`, `route2.mx.cloudflare.net`, `route3.mx.cloudflare.net` (the dashboard's priorities) |
     | `mtb3a.cloud` | TXT | `v=spf1 include:_spf.mx.cloudflare.net ~all` |
     Plus any DKIM record it proposes. Then add `_dmarc.mtb3a.cloud` TXT `v=DMARC1; p=reject` (nothing is ever sent from this domain).
  4. Email Routing › Routing rules › Custom addresses › Create: `receipts@mtb3a.cloud` › action **Send to a Worker** › `mtb3a-inbound` › Save.
  5. Routing rules › Catch-all address: action **Drop**, status **Active**. Mail to any other `@mtb3a.cloud` address is dropped.
     When MUT-1297 ships in the same or an earlier release, skip this Drop: MUT-1297 step 3 sets the catch-all to Send to a Worker › `mtb3a-inbound` instead, and the Worker refuses every other address with 550 itself. (Step 7's "dropped" then reads "bounced with 550".)
  6. DNS checks (they should hold before step 3):
     ```bash
     dig +short MX mtb3a.cloud       # route1/2/3.mx.cloudflare.net, and nothing else
     dig +short TXT mtb3a.cloud      # "v=spf1 include:_spf.mx.cloudflare.net ~all"
     dig +short MX mtb3a.com         # still mtb3a-com.mail.protection.outlook.com
     dig +short TXT mtb3a.com | grep spf1   # still Outlook's SPF
     ```
     If the `mtb3a.com` answers are not Microsoft 365's, put its records back at once (Microsoft 365 admin › Settings › Domains › `mtb3a.com` lists them) and stop.
  7. Check, after step 3: forward a receipt from Basel's verified sender address to `receipts@mtb3a.cloud`; it shows under Expenses › Receipts with source email within a minute. Cloud Logging: `jsonPayload.event="receipt_email_received"` shows `outcome` other than `refused` (a `refused` with a signature reason means the Worker's secret or `API_URL` is wrong). A mail to any other `@mtb3a.cloud` address is dropped (Email Routing › Activity log). Send one mail to `info@mtb3a.com` and confirm it still arrives in Microsoft 365.

### The 25 MiB check (B1)

Outside production, before step 3. On a local API with `EMAIL_RECEIPTS=true` (`NODE_ENV=development`, attachments storage set), send a ~24 MiB `.eml` (a 10 MB PDF plus photos) from a verified sender:
  ```bash
  curl -sS -X POST "http://localhost:8787/admin/v1/dev-inbound?from=<verified sender>" -H "X-Admin-Token: $MUTABA3A_ADMIN_TOKEN" -H 'Content-Type: message/rfc822' --data-binary @big.eml
  ```
  Expect `200` with `status: "done"` and the attachments filed; the API process's peak memory stays under 400 MiB (budget ~300 MiB per 25 MiB message; production has 1 GiB, MUT-1148). A body over 25 MiB answers `VALIDATION_FAILED`.

## MUT-1186: the receipts domain's Cloudflare side in Terraform (frontdoor stack; nothing applied by the merge)

Optional, replaces the by-hand Cloudflare steps of MUT-1080 (step 2 above). Basel decided on 2026-12-08: the address is `receipts@mtb3a.cloud` (MUT-1257); `in.mtb3a.com` is dropped. The merge changes nothing: `inbound_mail_enabled` defaults to false. The Terraform builds only on the `mtb3a.cloud` zone; the `mtb3a.com` zone (Microsoft 365's MX and SPF) is never in it. Do this only after the by-hand steps are done and checked, so the Worker, zone and Email Routing already exist and are imported, never recreated.

Always as `barmajiyatltd@gmail.com`, never `bsader@`; from `mini-crm/` after `source scripts/prod-env.sh`:

```bash
gcloud auth list --filter=status:ACTIVE --format='value(account)'   # must print barmajiyatltd@gmail.com
export CLOUDFLARE_API_TOKEN=...   # add Email Routing Rules: Edit to the token's scopes (server/DEPLOYMENT.md section 5a)
export NETLIFY_API_TOKEN=...
cd server/infrastructure/frontdoor
cat >> production.tfvars <<'TFV'
inbound_mail_enabled = true
inbound_mail_domain  = "mtb3a.cloud"
TFV
terraform init -backend-config="bucket=${TF_STATE_BUCKET}" -backend-config="prefix=mutaba3a-frontdoor/production"
```

1. **Import what exists** (ids: Cloudflare dashboard, or `curl -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" https://api.cloudflare.com/client/v4/zones?name=mtb3a.cloud`). `$ZONE` = the `mtb3a.cloud` zone id, `$ACCT` = `cloudflare_account_id`:
   ```bash
   terraform import -var-file=production.tfvars 'cloudflare_zone.inbound_mail[0]' "$ZONE"
   terraform import -var-file=production.tfvars 'cloudflare_workers_script.inbound_mail[0]' "$ACCT/mtb3a-inbound"
   terraform import -var-file=production.tfvars 'cloudflare_email_routing_dns.inbound_mail[0]' "$ZONE"
   RULE=$(curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "https://api.cloudflare.com/client/v4/zones/$ZONE/email/routing/rules" | jq -r '.result[] | select(.matchers[0].value=="receipts@mtb3a.cloud") | .id')
   terraform import -var-file=production.tfvars 'cloudflare_email_routing_rule.receipts[0]' "$ZONE/$RULE"
   terraform import -var-file=production.tfvars 'cloudflare_email_routing_catch_all.inbound_mail[0]' "$ZONE"
   ```
   The `_dmarc` record: `terraform import -var-file=production.tfvars 'cloudflare_dns_record.inbound_mail_dmarc[0]' "$ZONE/<record id>"` if you added it by hand (record id from `.../zones/$ZONE/dns_records?name=_dmarc.mtb3a.cloud`); otherwise leave it and the plan creates it.
2. **Plan, read it, never apply a surprise** (the API stack must already be applied: the Worker reads `mutaba3a-api-inbound-hmac-secret`):
   ```bash
   terraform plan -var-file=production.tfvars -out=frontdoor.plan
   terraform show -json frontdoor.plan | jq -r '.resource_changes[] | select(.change.actions != ["no-op"]) | "\(.change.actions) \(.address)"'
   ```
   Expected: nothing on `cloudflare_zone.this`, the apex records, the front-door Worker or Netlify. On the imported resources only in-place updates are fine: the Worker's bindings (the imported secret binding is re-set from Secret Manager, same value), the catch-all changing from Drop to Send to a Worker `mtb3a-inbound` (that is MUT-1297 step 3), the rule's name. The DMARC record may be created. Any `destroy` or `replace`, or any address under `mtb3a.com`: stop, do not apply.
3. `terraform apply frontdoor.plan`, then the MUT-1080 checks (step 6 DNS checks, step 7 forward a receipt).
4. Turning off: set `inbound_mail_enabled = false` only after `email_receipts = false` is applied on the API stack. The zone has `prevent_destroy`, so the plan fails on the zone; `terraform state rm 'cloudflare_zone.inbound_mail[0]'` first.

## MUT-1064: Books check goes live (Basel's checklist, stage 1 and 2)

Prepared by epic-ops on 2026-12-06; **nothing here is applied**: every step below is Basel's, on his command, in this
order. The Books check ships dark (`BOOKS_CHECK` unset) and opens in two stages. It is one global switch, not a grant
per account, because the only people on the product today are Basel and the testers; plan gating does the rest (paid
plans get the report and the fixes, Starter and trials get counts and the teaser). The website block has its own switch,
so the feature can run for the testers while the website says nothing. Everything the checklist points at is in the repo:
Terraform (`books_check`, `books_check_public` in `variables.tf`, tested by `tests/books_check.tftest.hcl`), the
dashboard spec (`docs/analytics/books-check-dashboard.md`), the usability script
(`docs/operations/books-check-usability-test.md`) and the copy (`docs/marketing/books-check-launch.md`).

### Before stage 1: what must already be true

- [x] **MUT-1092 hash backfill, run on production by Basel on 2026-12-06** (`npm --prefix server run receipts:hash-backfill`,
  see the MUT-1092 item). No rerun: the read job hashes every receipt uploaded since, so the copies rule sees all of them.
- [ ] **A1. The migrations are live.** The API image that goes out carries MUT-1092 (hash and batch columns), MUT-1093
  (`fx_daily_rates`), MUT-1060 (the four `books_check_*` tables) and MUT-1094 (`purgeAfter`); check
  `npm --prefix server run db:migrate:status` against the production database shows none pending (their items are above, each
  additive and `IF NOT EXISTS`).
- [ ] **A2. The API can reach the FX provider** (`FX_RATES_URL`, the same Frankfurter host as `/v1/fx-rates`): past rates feed
  the dollar-against-shekel matches. A failed provider only drops those suggestions.
- [ ] **A3. The real-data check, once, read-only** (epic AC1, the MUT-1060 item): the bench pulls the نال profile and prints
  counts per rule; the expected shape is the 2026-12-02 batch (copies, the invoice and receipt pair, the conversions, one
  unmatched, 153.00 against 153.03). Nothing is written.
- [ ] **A4. The phone.** The phone's Books check merged after `v0.6.0+31` (MUT-1063 is not in that tag): until a phone
  release carries it, the portal is the whole product. The stages below do not wait for it; the store lines do.

### Stage 1: Basel and the testers, the website quiet

- [x] (2026-12-06) **1. `books_check = true` in `production.tfvars`, apply** (with the web and API release that carries the portal
  views, MUT-1062). `books_check_public` stays false. Check the plan shows only `google_cloud_run_v2_service.api` (image,
  env `BOOKS_CHECK`). `/v1/me` now has `booksCheck` and the portal shows the Books check tab, the batch bar and, on Starter,
  the teaser.
- [ ] **2. Check it works:** upload a batch of 3 or more receipts on Basel's own profile; the bar appears; View opens the
  report; Cloud Logging `jsonPayload.code="books_check_run"` shows a run and `books_check_failed` is absent.
- [ ] **3. Build the dashboard** from `docs/analytics/books-check-dashboard.md` in the Mutaba3a PostHog project (304889); link
  it on MUT-1055 and MUT-1064.
- [ ] **4. Run the usability test** with at least 5 people (`docs/operations/books-check-usability-test.md`): 4 of 5 finish
  a batch review without help; every problem is fixed or filed.
- [ ] **5. A clean week.** Blocking = a wrong fix applied that Undo cannot reverse, a record deleted that was not a copy,
  `books_check_failed` above zero, or anyone seeing another account's findings. Watch the Fix all undo rate (tile 3) and the
  dismiss rate by rule (tile 5).

### Stage 2: everyone, the website says it

- [ ] **Gate:** stage 1's week is clean and the usability bar is met with its findings fixed or filed.
- [x] (2026-12-06) **6. `books_check_public = true`, apply.** `/v1/self-service` says `booksCheck: true`; the website's Books check block
  appears by itself (the block is already in the web release: no Netlify deploy for it).
- [ ] **7. Landing and store, on Basel's command:** the marketing lines still waiting on a native-briefed author and his yes
  (`docs/marketing/books-check-launch.md` §2), the store screenshot slide and "What's new" with the first phone release that
  carries the Books check. Netlify and the stores change only then.
- [ ] **8. Help centre:** the housekeeper publishes the Confluence guide (§4 of the marketing doc); after Basel signs it and
  Claude Design delivers the art, promote `src/content/guide-drafts/books-check-after-upload.json` (steps in that doc).
- [ ] **9. Release notes** through the release scribe (the draft lines are in the marketing doc, §5).
- [ ] **10. The 30-day review:** post it on MUT-1055 against the epic's success measures (the dashboard and the logs).

### Turning it off

- **The website block only:** `books_check_public = false`, apply. The block disappears at the next page load; the feature
  keeps working.
- **Everything:** `books_check = false`, apply: every `/v1/books-check/*` route answers 404, `/v1/me` has no `booksCheck`,
  receipts carry no `checks`, the portal and the phone hide every entry point. Nothing is deleted: runs and findings stay
  (pruned after 90 days), copies the check deleted stay recoverable for 30 days, but **Undo is unavailable while it is off**,
  so turn it off only after telling a tester who just pressed Fix exact.
- A bad fix that already happened is repaired from the report's Undo while the switch is on; with it off, from the 30-day
  soft delete by a database restore of the receipt's `deletedAt` (ask for it, do not improvise).

## MUT-1139, MUT-1140: inbound mail hardening, and the Cloud Task budget (before `EMAIL_RECEIPTS` goes on)
- **No migration, no env.** Merge order: MUT-1129, MUT-1088, then this branch (stacked on both). `htmlToText` is now one linear pass (a 280 KB hostile body took 8.7 s); a header block over 300 fields or 128 KiB is refused before anything is read (`REFUSED`, reason `headers_too_many` / `headers_too_large`, counted in the log line, nothing stored).
- **Release step (Basel, before `EMAIL_RECEIPTS` is turned on in production): size the inbound task's budget.** One 25 MiB message needs about 300 MiB of instance memory (spike §5: the stored bytes, their latin1 copy, the decoded parts). Check, and set on the API service in `main.tf`, before the flag:
  - **Memory:** the API container is `memory = "512Mi"` (`resources.limits`, main.tf ~L562) with the default request concurrency. Two big messages at once on one instance exceed it. Raise it (1 GiB holds three at once with the API's own ~150 MiB) or cap the instance's concurrent requests, then `terraform apply`.
  - **Dispatch deadline:** the inbound task is created by `CloudTasksDispatcher` with `READ_DISPATCH_DEADLINE_SECONDS` = 60 s (the OCR read's), not a deadline of its own. A 25 MiB message with several attachments, a body render and the virus scan can pass 60 s; Cloud Tasks then retries and the pipeline's idempotency makes the retry safe but wasteful. Give the inbound path its own deadline of 180 s (the AI read's) or confirm from a 25 MiB QA message that it finishes well under 60 s; the Cloud Run request timeout is 900 s (main.tf ~L544), so the task's deadline is the binding one.
  - **Check:** send a 25 MiB message (a PDF of 10 MB plus photos) through `POST /admin/v1/dev-inbound` outside production; watch the instance's memory in Cloud Monitoring (peak under 80% of the limit) and that the task finishes once, with no retry in the queue.

## MUT-1088: Gmail automatic forwards and Gmail's forwarding confirmation (API 1.265.0-mut1088, with MUT-1073 and MUT-1129)
- **No migration** (`inbound_emails.gmailConfirmUrlEnc` and `expiresAt` came with MUT-1073). Merge MUT-1129 first: this branch is stacked on it.
- **Behind `EMAIL_RECEIPTS`** like the rest of the intake. Gmail automatic forwards (`+caf_` envelope, Cloudflare SPF pass for that domain, ARC sealed by google.com, the user a verified sender) file as AUTO by default; `EMAIL_RECEIPTS_AUTO_FORWARD=false` is the kill switch. Before stage 1, check one real Gmail filter forward (spike §7 sample 7) and one real Gmail confirmation (en, plus the ar/he subjects) against the parser; replace the synthetic fixtures with them.
- **No new secret:** the confirmation link and code are sealed with a key derived from `SESSION_TOKEN_PEPPER` (own HKDF context). Rotating the pepper hides confirmations still waiting (the person asks Gmail again).
- **New mail template** `receipt-email-gmail-confirm` to the account email (needs `PORTAL_ORIGIN`; without it no notice is sent). The button opens `/expenses/receipts`; MUT-1075 may point it at the receipts-by-email sheet.
- **Contract (additive):** `gmailConfirmations[].id`; `DELETE /v1/receipt-email/gmail-confirmations/{id}` (the portal/phone call it after the tap: MUT-1075, MUT-1076). Outlook Redirect and iCloud stay AUTO_UNATTRIBUTABLE (v1).
- **The daily maintenance job** now also deletes confirmations past 7 days (`rowsDeleted` counts them).
- **Check (QA, outside production):** `POST /admin/v1/dev-inbound` with `gmail-confirmation-en.eml` for a verified alice@gmail.com → `GET /v1/receipt-email` lists it with code and link, one notice mail; DELETE it → gone. `?from=alice+caf_=receipts=mtb3a.cloud@gmail.com` with `gmail-filter-forward.eml` → an arrival with mode `auto`.

## MUT-1073: receipts-by-email intake (API 1.262.0-mut1073, ADR-390)
- Migration `20261203190000_mut1073_inbound_emails` (additive: `inbound_emails`; `expense_receipts.source` default UPLOAD, `inboundEmailId`). Runs with the server deploy.
- Nothing is reachable while `EMAIL_RECEIPTS` is off. To go live (MUT-1080, on Basel's go): Secret Manager `mutaba3a-api-inbound-hmac-secret` → env `INBOUND_HMAC_SECRET` (and the Worker's secret binding, same value); the Worker `inbound-mail.js` with `API_URL`; Email Routing rule receipts@ → Worker, catch-all drop (the Worker instead once MUT-1297 ships); the MX/SPF of spike-1068.md §3, on the domain `mtb3a.cloud` since MUT-1257 (`receipts@mtb3a.cloud`; `mtb3a.com`'s are Microsoft 365's, never changed).
- Cloud Scheduler: `POST /jobs/v1/receipt-email/maintenance` daily (X-Job-Token), e.g. 00:10 Asia/Jerusalem so held mail files right after the month turns.
- The inbound task rides `READ_QUEUE` (needs `API_ORIGIN`, `READ_INVOKER_SA`); config refuses `EMAIL_RECEIPTS` + `INBOUND_HMAC_SECRET` on production/staging without it. Instance memory: budget ~300 MiB per 25 MiB message (spike §5). **MUT-1148:** Terraform raises the API's Cloud Run memory 512Mi -> 1Gi (two concurrent messages fit); the inbound task's own 180 s dispatch deadline is in code. The `terraform apply` is Basel's, on his yes, with the release: the plan must show only `google_cloud_run_v2_service.api` (memory limit, plus the image).
- Replace the synthetic fixtures with the live samples (spike §7) before release.

## MUT-1072: receipts-by-email senders (API 1.260.0-mut1072, epic MUT-1067)

- Migration `20261203180000_mut1072_receipt_email_senders` (one new table, additive). Runs with the server deploy.
- `EMAIL_RECEIPTS` stays unset (off) in production until MUT-1080 stage 1; with it off every `/v1/receipt-email` route answers 404. `EMAIL_RECEIPTS_ALL_PAID` is stage 3 only.
- New plan-limit field `emailReceiptsPerMonth` (code defaults Starter 0, Solo 50, Business 200, Firm 1000); the operator console's plan-limits table needs its label (portal follow-up with MUT-1075).
- No DNS, Cloudflare or mail-route change here: those are MUT-1073 / MUT-1080, on Basel's go.

## MUT-312: month close (API 1.291.0-mut312, ADR-099 amendment "close")
- **Migration** `20261205100000_mut312_month_close` (additive: nullable `organizations.closedThroughMonth` and a shape CHECK). Nothing is closed until someone closes a month. Deploys with the API, after MUT-307's.
- **New error code `PERIOD_CLOSED` (409)**: tell Malafat (its error mapping) and the phone (outbox sentence, Flutter follow-up). No flag, no env. Analytics contract 2.31.0.

## MUT-307: expense approval (API 1.290.0-mut307, ADR-099 amendment "approval")
- **Migration** `20261205090000_mut307_expense_approval` (additive: enum `ExpenseApproval`, four `expenses` columns with a CHECK, `organizations.requireApproval` default false, one index). Every existing row reads APPROVED and every firm starts with approval off, so totals don't move. Deploys with the API.
- **No flag, no env.** An owner turns it on per firm (Firm › Members). Analytics contract 2.30.0 (`expense_decided`, portal).
- **Phone:** the pills, the reason and resubmit on Recent are the Flutter follow-up; until it ships, a phone submitter's rejected row shows no reason there (the portal shows it).

## MUT-306: firm invitations, members and roles (API 1.261.0-mut306, ADR-099 amendment "invites")
- **Migration** `20261203180000_mut306_firm_invitations` (additive: enum `FirmInvitationStatus`, table `firm_invitations`). Deploys with the API; an old revision never reads it.
- **Portal route** `/firm-invite#<token>` is the invite mail's link; the page is MUT-1130. Until it ships, a mailed invite opens the portal's not-found page: ship the server and MUT-1130 together, or invite nobody before it.
- **No flag, no env var.** `PLAN_LIMITS.members` (firm 5) is the code default; the operator can change it in Plan limits.

## MUT-1060: the books check's engine and report (API 1.286.0-mut1060, ADR-432, epic MUT-1055)
- **Migration** `20261205010000_mut1060_books_check` (additive: four new tables `books_check_runs`, `books_check_findings`, `books_check_dismissals`, `books_check_fix_alls`, a partial unique index and CHECKs on them only). Deploys with the API; an old revision ignores them. Needs MUT-1092 and MUT-1093 deployed first (the hash column, the FX table).
- **Switch `BOOKS_CHECK`, default off** (no Terraform variable yet: add one like `payroll` when Basel turns it on). Off: `/v1/books-check/*` answer 404, `/v1/me` has no `booksCheck`, receipts carry no `checks`. Dev and QA turn it on (`server/.env.example`).
- **Real-data check (epic AC1), once, read-only:** `npm --prefix server run db:run -- npx tsx src/scripts/books-check-bench.ts pull <نال profile id> ~/Work/Barmajiyat/Mutaba3a/receipt-bench/books-check` (a READ ONLY session), then `npx tsx src/scripts/books-check-bench.ts run ~/Work/Barmajiyat/Mutaba3a/receipt-bench/books-check` prints counts and each finding's rule, confidence and match kind (no amounts or names). Expect 19/19 matches, 2 copies (needs the MUT-1092 hash backfill), 1 pair, 1 unmatched and the 153.03 slip. Never commit the rows.
- **Clients:** `Me.booksCheck {access}`, `checks` on `GET /v1/receipts/{id}` and the library list (additive). Analytics contract 2.26.0 (`books_check_*`; the Flutter copy follows in MUT-1063).

## MUT-1061: the books check after a batch finishes reading (API 1.287.0-mut1061, epic MUT-1055)
- **No migration.** Behind `BOOKS_CHECK` like MUT-1060.
- **Infra: none to apply.** The batch job `POST /jobs/v1/books-check/run` is a task on the receipt-read queue (`READ_QUEUE`) with the same invoker (`READ_INVOKER_SA`) and OIDC audience as the read job, on the same API service, so the queue and the invoker's `run.invoker` already cover it. Without `READ_QUEUE` (dev, QA) it runs in process.
- **Needs the reader:** batches are checked only where receipts are read (`SERVER_OCR` on). A batch whose trigger was missed is closed by the read sweep (every 5 minutes) for 2 days.
- **Clients:** send one `batchId` per batch on `POST /v1/receipts/uploads` (portal multi-drop MUT-1062; phone scan batch and multi-share MUT-1063), then read `GET /v1/books-check/batches/{batchId}`.

## MUT-1094: the books check's fixes, Fix all and Undo (API 1.288.0-mut1094, epic MUT-1055)
- **Migration** `20261205020000_mut1094_receipt_purge_after` (additive: nullable `expense_receipts.purgeAfter` and a partial index). Deploys with the API; an old revision ignores it. Merge after MUT-1060 and MUT-1061 (stacked).
- **The daily usage prune** (`/jobs/v1/usage/prune`, Cloud Scheduler, unchanged schedule) now also removes the kept files of receipts the books check deleted more than 30 days ago (`booksCheckReceiptFiles` in its answer). Needs `ATTACHMENTS_BUCKET` on the API, as today.
- **Clients:** `POST /v1/books-check/findings/{id}/apply|dismiss|undo`, `/runs/{id}/fix-all`, `/fix-alls/{id}/undo` (Idempotency-Key); new error codes `BOOKS_CHECK_STALE`, `BOOKS_CHECK_UNDO_EXPIRED` (portal list updated; the phone's in MUT-1063).

## MUT-1092: receipt content hash and upload batch id (API 1.245.0-mut1092, epic MUT-1055)
- **Migration** `20261203090000_mut1092_receipt_hash_batch` (additive: `expense_receipts.contentSha256` CHAR(64), `uploadBatchId` UUID, two indexes; `IF NOT EXISTS`). It shares `contentSha256` with MUT-1067: whichever lands second keeps the other's column and drops that line. Deploys with the API; an old revision ignores both columns.
- **Backfill (DONE on production by Basel, 2026-12-06; kept for dev or a restored copy)** (hashes receipts uploaded before it; the books check's copies rule needs it): `DATABASE_URL=… ATTACHMENTS_BUCKET=… npm --prefix server run receipts:hash-backfill -- --dry-run`, then without `--dry-run` (add `--limit 500` to go in steps). Idempotent; logs counts only.
- **Read job:** a new `phase: 'hash'` on `/jobs/v1/receipts/read` (the same Cloud Tasks queue and invoker, nothing to configure). Receipts no OCR read is coming for are hashed by it. With `SERVER_OCR` off (dev/QA only) nothing hashes new uploads: run the backfill.
- **Clients:** `batchId` (uuid) is optional on `POST /v1/receipts/uploads`; receipts carry `uploadBatchId`.

## MUT-1059: the reader reads the printed time and the document number (API 1.247.0-mut1059, epic MUT-1055)
- **Migration** `20261203101000_mut1059_expense_occurred_time` (additive: nullable `expenses.occurredTime` VARCHAR(5) and a shape CHECK, `HH:MM` 24h or NULL). Deploys with the API; an old revision neither reads nor writes it.
- **Reader:** `ReceiptSuggestion` gains `time` and `documentNumber` (fill-absent, like every field); the OCR extractor and the AI fallback both fill them. Receipts read before the deploy keep none: they are not re-read automatically. A re-read of a chosen set is `npm --prefix server run receipts:reread` (it only fills absent fields).
- **Approve** copies the read time into `expense.occurredTime` when the body sends none and the suggestion's date is the expense's date; changing an expense's date without a new time clears it.
- **Exports:** the period pack's Expenses sheet gains a `Receipt time` column before `Id`.
- **Clients:** `Expense.occurredTime` (nullable, always present) and `occurredTime` on create, update and approve; the phone model is MUT-1063.

## MUT-1093: past ECB rates for the books check (API 1.246.0-mut1093, epic MUT-1055)
- **Migration** `20261203100000_mut1093_fx_daily_rate` (additive: one new table `fx_daily_rates`, no profile or person columns). Deploys with the API; an old revision ignores it. Stacked on MUT-1092's branch (the API version pins): merge 1092 first.
- **No route, no flag, no env.** `server/src/fx-history.ts` is internal to the books check (MUT-1060); it reads the same provider as `/v1/fx-rates` (`FX_RATES_URL`, its `…/latest` path becomes `…/{date}`), so the API must be able to reach it. A failed or slow provider only means no FX-based suggestions.

## MUT-56: every stored file is scanned for malware before it can be served (API 1.242.0-mut56, ADR-381)
- **DONE 2026-12-06:** `attachment_scan_enabled = true` is applied in production (MUT-1301 closed, mirror filling every 2 h). Steps 1-5 below are history.
- **Production infrastructure, in this order (code and Terraform only here; nothing was applied):**
  1. `scripts/deploy.sh` builds and pushes `mutaba3a-scanner:<sha>` from `server/scanner` (step 2c) before the apply.
  2. `terraform apply` (Basel): the scanner Cloud Run service (ingress ALL, IAM only: the API's account and `scheduler-invoker`), the `scanner` and `scheduler-invoker` service accounts, the quarantine and ClamAV-mirror buckets, the two Scheduler jobs (`attachment-scan-sweep` every minute, `clamav-mirror-update` every 2 h), two alerts, and `SCANNER_URL`, `QUARANTINE_BUCKET`, `SCAN_TIMEOUT_MS` on the API.
  3. **Fill the signature mirror before the first scan:** `gcloud scheduler jobs run mutaba3a-clamav-mirror-update --location=<region>`. The scanner starts from the mirror; on an empty mirror it cannot load signatures and `/healthz` stays 503 (the sweep then retries, files stay "Checking"). Check the mirror bucket holds `main.cvd`, `daily.cvd`, `bytecode.cvd`.
  4. Roll the API. **The scan is behind `ATTACHMENT_SCAN`, default off** (Terraform `attachment_scan_enabled = false`): with it off the API serves files exactly as before, reports no `scanStatus` (the portal shows Download), the sweep route answers 404 and there is no boot check. Releasing the code needs none of steps 1-3.
  5. **Turn the scan on only after steps 1-3 have run:** set `attachment_scan_enabled = true` in the tfvars and apply (the API then gets `ATTACHMENT_SCAN=true`). **With it on, the API refuses to start on production and staging with `ATTACHMENTS_BUCKET` set and no `SCANNER_URL`/`QUARANTINE_BUCKET`, and every file is non-downloadable until scanned.** The sweep's scan clock starts at a row's first claim, so enabling weeks after the migration fails nothing as too old.
- **Migration** `20261203100000_mut56_scan_status` (additive: enum `ScanStatus`, seven columns and one index on `attachments` and on `expense_receipts`). It starts **every existing file PENDING**: **once ATTACHMENT_SCAN is on**, until the sweep has scanned it, a file cannot be downloaded (flag off: the column is ignored and nothing changes) (Malafat documents, expense receipts, the records export, share-link receipts, the period zip). At pilot volume the backlog drains in minutes. Old code ignores the columns (rolling deploy safe).
- **Check, in this order:** `npm run attachments:scan-report -- --url <origin>` shows PENDING falling to 0 and CLEAN rising (post the output on MUT-56: it is the proof for "every pilot attachment was scanned"); upload an EICAR test file as a receipt and see it read "Blocked: this file may be harmful", with the object gone from the attachments bucket and present in the quarantine bucket; an earlier signed URL answers 404; stop the scanner service (deny the invoker) and see a new upload stay "Checking" and then "We couldn't check this file" after 30 minutes, never downloadable; `attachments:rescan` puts it back.
- **Portal + API ship together:** the portal reads `scanStatus` (additive; an older portal's Download answers 422 until it updates). Malafat (MAL-939) can ship before or after.
- **Cost:** estimates only (about $2 a month at pilot volume, $10-40 at GA, scale to zero). Confirm against the project's region price sheet after the first month.
- **Not in this release:** the phone's receipt states (a follow-up blocked by this ticket: opening an original during PENDING gets a 422 the phone must treat as "checking").


## MUT-616: privacy policy for reminders (Basel approves the wording)

- [ ] Basel's approval comment on MUT-616 before `web-v*` carries the new "Reminders and the daily check-in" section and the longer email section. The email text says people choose mails in You › Notifications with one-click unsubscribe (MUT-615): release the policy with or after MUT-615, and before any reminder, new mail or check-in ships.

## MUT-1005: daily check-in dashboard

- [ ] After the first release that sends the daily check-in events (MUT-1003, MUT-1004): build the "MTB3A daily check-in" dashboard in the MTB3A PostHog project from `docs/analytics/daily-checkin-dashboard.md` and link it on MUT-1005. Nothing is created in PostHog before then.

## MUT-1116: privacy policy for the consent engine

- [x] 2026-12-03: approved by Basel (merged with MUT-1116). The new `usageAnalytics` paragraph, the push-token lines (`mobile`, `sharing`) and the "Last updated December 3, 2026" date wait for Basel's approval (Epic Inbox, MUT-1116). Web release first: this must be live (`web-v*`) before MUT-1112's API deploy (`GET/PUT /v1/me/consents`) reaches production.

## MUT-603: reporting rhythm, period status, soft asks, reminder preferences (API 1.244.0-mut603, ADR-382, ADR-383)

- Migration `20261203120000_mut603_reporting_rhythm` (additive: `vat_period_settings.setBy` default ACCOUNTANT + `recordsDueDay`, `users.prompts`, `users.reminderPrefs`, `organizations.prompts`). Applied by the deploy's migrate step.
- New env (all optional): `REMINDERS_ENABLED` (default false; keep off until the privacy policy MUT-616 is approved and the MUT-602 copy is signed off), `REMINDER_DEFAULT_SLOT` (morning), `REMINDER_CAP_PER_DAY` (1), `REMINDER_CAP_PER_WEEK` (2).
- Owner-set rhythms get period records only while `VAT_PERIOD_REMINDERS` is on (the existing daily sweep); with no accountant nothing is mailed.

## MUT-615: mail preferences (API 1.248.0-mut615)

- [ ] Server release applies migration `20261203130000_mut615_mail_prefs` (additive: `users.mailPrefs jsonb`). No flag, no new env var; nothing sends a categorised mail until MUT-612, 613, 614 or 1002 ship. The monthly summary's switch moved from You › Account to You › Notifications; its mail footer says so. Release the privacy policy (MUT-616) with or after this.

## MUT-1002: the opt-in daily check-in (API 1.249.0-mut1002, ADR-385)

## MUT-1002: the opt-in daily check-in (API 1.249.0-mut1002, ADR-385)

- Migration `20261203140000_mut1002_daily_checkin` (additive: one enum, one table `daily_checkin_sends`). Needs MUT-603's migration first.
- Terraform `daily_checkin` (default false) sets `DAILY_CHECKIN_ENABLED` and creates `google_cloud_scheduler_job.daily_checkin_sweep` (`mutaba3a-daily-checkin-sweep`, every 15 minutes, `POST /jobs/v1/daily-checkin/sweep`). Keep it off until the privacy policy (MUT-616) is approved and the MUT-602 copy is signed off. Push needs `fcm_project_id`.
- The mail channel stays off until MUT-615's unsubscribe is wired into `createApp({ dailyCheckinUnsubscribe })` (category `dailyCheckin`); until then mail rows read MAIL_UNAVAILABLE and nothing is mailed.
- Check after turning it on: `gcloud scheduler jobs run mutaba3a-daily-checkin-sweep --location=europe-west1` (200, counts only).

## MUT-613: period ready (API 1.252.0-mut613)

- [ ] No migration, flag or env var. "Send to my accountant" is the existing Done: it now mails every accountant with an ACTIVE grant once a day at most, and answers 409 NO_ACCOUNTANT when there is none (the owner-side Send button arrives with MUT-604/607; until then nothing in the apps calls Done for a profile without an accountant). The desk chip for a sent period reads Ready (portal and phone). Release after MUT-615, with the MUT-616 and MUT-602 sign-offs.

## MUT-614: ask for missing receipts (API 1.254.0-mut614)

- [ ] Server release applies migration `20261203160000_mut614_ask_receipts` (additive: `vat_period_records.askedCount` default 0, `missingCount`). No flag or env var. The desk's "Ask for more" is now "Ask for missing receipts": a count (default read from `GET /v1/clients/{id}/vat-periods/{key}/missing-receipts`), a preview, two asks at most per period (409 ASK_LIMIT), and one mail per ask to every owner from the accountant's name; the owner's in-app card (`period-status` carries `askedCount`, `missingCount`, `note`) renders with MUT-604/607. A MORE_NEEDED row from before this release reads 0 asks. Release after MUT-615, with the MUT-616 and MUT-602 sign-offs.

## MUT-615: mail preferences (API 1.248.0-mut615)

- [ ] Server release applies migration `20261203130000_mut615_mail_prefs` (additive: `users.mailPrefs jsonb`). No flag, no new env var; nothing sends a categorised mail until MUT-612, 613, 614 or 1002 ship. The monthly summary's switch moved from You › Account to You › Notifications; its mail footer says so. Release the privacy policy (MUT-616) with or after this.

## MUT-1004: daily check-in on the portal (API 1.256.0-mut1004)

- [ ] No migration, flag or env var of its own: it follows `DAILY_CHECKIN_ENABLED` (off until MUT-616 is approved): with it off the You › Notifications group and the Home card draw nothing. `GET|PUT /v1/me/reminders/daily-checkin` now also answer `enabled`, `phones` (live phones) and `offerDue` (the portal's one-time offer: both channels off, the soft ask due, 3 days with an expense). The daily check-in mail now carries the `daily-checkin` category's one-click unsubscribe (MUT-615 wired in: `categoryCheckinUnsubscribe`) and is not sent once the person turned that category off (`MAIL_UNAVAILABLE` in the send log). Release after MUT-615, MUT-1002, MUT-616 and the MUT-602 sign-off.

## MUT-986: Meta Tech Provider for accountant WhatsApp (no release step; Basel, in order, after the go)

Report: `docs/whatsapp/meta-tech-provider.md`. None of this ships with a release; MUT-987 and MUT-1081 wait on it.

- [ ] Basel: create (or pick) Barmajiyat's Meta business portfolio and start Business verification (name, address, phone, email, website, documents). Meta states no time; do this first.
- [ ] Basel: once the app exists (engineering creates it, MUT-987), accept the Tech Provider terms in the portfolio, and submit App Review for `whatsapp_business_management` and `whatsapp_business_messaging` with one screen recording each (engineering records them).
- [ ] Basel: optionally request access verification (raises the onboarding limit from 10 to 200 new accounts per week; not needed for a pilot).
- [ ] Basel: before the first accountant connects, read Israel's and Palestine's utility and marketing prices from Meta's CSV rate card and put them in the accountant guide.
- [ ] Engineering (MUT-987): check coexistence on one Israeli and one Palestinian test number, and keep the app secret and the webhook verify token in Secret Manager (never in tfvars).

## MUT-1000: payroll release checklist (epic MUT-989, ADR-395, ADR-396)

Payroll ships dark. Nothing here is done by the build; the release is Basel's command. The flag is `PAYROLL` (config default false, Terraform `payroll`, default false; dev and QA set it on in `server/.env.example`). Turning it on needs no code change: every payroll route, the portal's Employees and Payroll screens, the desk's Payslips column, the public `/u` page's API and the phone's Employees row follow it (each answers 404 or stays hidden while it is off).

- [ ] Server release first: applies migrations `20261204020000_mut992_payroll_enums`, `20261204020100_mut992_payroll_employees`, `20261204030000_mut993_upload_links`, `20261204040000_mut994_payslips` (all additive; QA may have renumbered, apply what the release carries). The migrations go out with `payroll = false`.
- [ ] Terraform apply creates the `PAYROLL_PII_KEY` secret (`payroll.tf`: generated 32 random bytes, `prevent_destroy`, accessor bound to the API service account, mounted in Cloud Run). Check the secret has a version in Secret Manager before turning the flag on: the API refuses to start on production or staging with `PAYROLL` on and no key. Never put the key in tfvars. Losing it makes every stored ID number unreadable: note where the key is backed up.
- [ ] Retention (Basel, 2026-12-03: delete 7 years after the end day, ADR-396 d7; MUT-1147): nothing to set. The Cloud Scheduler job `payroll-retention-sweep` (daily 01:40 Asia/Jerusalem, `payroll.tf`) is created only while `payroll = true`. After the first run check Cloud Run logs for the sweep's counts (no names or IDs are logged). **Basel:** the 7-year figure has not been checked with an accountant or a lawyer; confirm it before the flag goes on, since a sweep deletes for good.
- [ ] Portal, website and phone: the portal ships inside the API image (`api-v*`); the phone needs the build that carries MUT-999 (Employees row). Both read the flag from the server, so ship them before or with the flip; an older phone simply never shows the row.
- [ ] Hebrew strings (AC 4, ADR-376 d7): `npm run i18n:glossary` reports no payroll key (employees, payroll, upload page). Basel reads the Hebrew checklist and upload-page copy once before the flip (MUT-991 signed the checklist names).
- [x] (2026-12-05, Basel) Turn it on: Terraform `payroll = true` in `production.tfvars`, apply. The flag turns on the retention job at the same time. Then: sign in as an owner of a Business profile and see Employees under You > Profiles; as an accountant with an active grant see Payroll in the client's book and the Payslips column on the desk; open an upload link on a phone.
- [ ] Back out: `payroll = false` and apply. Routes answer 404 again, the scheduler job is removed, data stays (the sweep only runs while on).
- [ ] Not in this release: bulk payslips by ID (MUT-997, not built; the server's `match-ids` is unused by any screen).
- [ ] Release QA: `portal.payroll.*` and `portal.payroll-guest.*` (specs in `qa/specs/portal/payroll*.spec.ts`) and, in the phone repo, `ios.profiles.employees` (automated by MUT-1207's seed `qa/scripts/qa-payroll-state.sh` + `npm run qa:payroll-seed` here).

## MUT-992: payroll, server (API 1.271.0-mut992, epic MUT-989, ADR-395, ADR-396)

## MUT-994: payroll payslips and the desk's month status (API 1.273.0-mut994, epic MUT-989)

- [ ] Server release applies migration `20261204040000_mut994_payslips` (additive: `payslips`, a partial unique index and a month CHECK). Same `PAYROLL` switch as MUT-992; the accountant's and the owner's screens are MUT-996 and MUT-995.

## MUT-993: payroll upload links (API 1.272.0-mut993, epic MUT-989)

- [ ] Server release applies migration `20261204030000_mut993_upload_links` (additive: `employee_upload_links` and its partial unique index). Same `PAYROLL` switch as MUT-992; the public page is MUT-998.

## MUT-992: payroll, server (API 1.269.0-mut992, epic MUT-989, ADR-395, ADR-396)

- [ ] Server release applies migrations `20261204020000_mut992_payroll_enums` (enum values alone) then `20261204020100_mut992_payroll_employees` (additive: `employees`, `employee_checklist_items`, `attachments.employeeId`). QA may renumber both (MUT-981 also took `20261203230000`).
- [ ] Terraform creates the `PAYROLL_PII_KEY` secret (`payroll.tf`, generated, `prevent_destroy`) and mounts it; the API refuses to start on production or staging with `PAYROLL` on and no key.
- [ ] Dark: Terraform `payroll` (env `PAYROLL`), default false, every payroll route 404 before authentication. Basel turns it on at the release (see the MUT-1000 checklist above).

## MUT-980: accountant message templates (API 1.264.0-mut980, epic MUT-977)

- [ ] Server release applies migration `20261203210000_mut980_message_templates` (additive: `accountant_message_templates`, `accountant_message_template_bodies`, `accountant_message_settings`). Dark: Terraform `accountant_messages` (env `ACCOUNTANT_MESSAGES`), default false, every route 404. Turn it on only after Basel signs off the starter copy (MUT-979, `docs/accountant-messages/starters.md`) and the sending story (MUT-981) is released.

## MUT-981: sending accountant messages (API 1.266.0-mut981, epic MUT-977)

- [ ] Server release applies migration `20261203230000_mut981_accountant_messages` (additive: `accountant_message_sends`, `accountant_messages`, `accountant_message_deliveries`, `accountant_message_mutes`; `plan_limit_changes.field` widened to VARCHAR(40), metadata only). Apply after MUT-980's.
- [ ] Same switch as MUT-980: Terraform `accountant_messages` (env `ACCOUNTANT_MESSAGES`), default false. On, it also creates the every-minute Cloud Scheduler job `accountant_message_dispatch` (`POST /jobs/v1/accountant-messages/dispatch`, job token). Push needs `fcm_project_id`; without it the push channel is skipped and email covers those clients.
- [ ] Basel: answer decision mut-977-1203092751-mac-2 (cadence 1/day 3/week, quiet hours, caps Starter 100 / Solo 300 / Business 1,000 / Firm 3,000) before turning it on. Changing the caps is a plan-limits change in the operator console; the cadence is `accountant-messages/rules.ts`.
- [ ] Dev and QA: there is no local scheduler. A send-now dispatches at once; a scheduled send or a quiet-hours delivery needs `POST /jobs/v1/accountant-messages/dispatch` with the job token (or a later send-now).
- **MUT-1215 (API 1.301.0-mut1215, ADR-440): pilot-end follow-ups, dark.** Apply migration `20261206120000_mut1215_pilot_dropped_seen` first (additive: one nullable `users` column; merging it restarts the shared dev API). No new env or Terraform: everything is behind `PILOT_END`, which stays off until the pilot-end release. The pilot_end push rides the existing 09:30 `pilot-end` job and needs FCM (`FCM_PROJECT_ID`) like every push; the production dry run (`billing:pilot-end-mail -- --dry-run`) now also prints a `push` block (due, noDevice, skipped). Delete this item after the release.

- **MUT-1143/MUT-1144 (API 1.313.0-mut1143, ADR-450): original email viewer and the welcome/upgrade mails.** No migration, no new env var or Terraform: both ride EMAIL_RECEIPTS (the route joins the dark-launch table; the two mails are sent only while it is on). The API serves four new PNGs from the portal build (`/mail/v2/mail-band-receipts*`): they must be live before the first mail that names them goes out, so release web with or before the API. Basel: look at the two new mails' subject and headline (not in the copy deck) and at the band in Gmail, Outlook (Mac, web) and Apple Mail in light and dark: `server/scripts/mail-preview.ts`.
- **MUT-1336 (API 1.322.0-mut1336, ADR-248 addendum, epic MUT-1331): receipts selection zip.** No migration, no new env var or Terraform: it rides PERIOD_DOWNLOADS and RECEIPTS_LIBRARY and the period download's limits (`PERIOD_PACK_MAX_RECEIPT_BYTES`, `PERIOD_PACK_CONCURRENCY`). The API renumbers at merge if another branch took 1.322.0.

- **MUT-1018: PostHog for `receipt_ai_read`.** No migration. Basel: set `posthog_project_key` (the Mutaba3a project key, `phc_…`, project 304889) in production.tfvars and apply; empty keeps the event a log line. Also fix the stale line in production.tfvars that says `receipt_ai_enabled` "stays off" (it is on since 2026-12-07).

- **MUT-1578 (plan mut-1580-1578): the business's details in the portal.** The (i) and the relabelled issues-elsewhere switch ship unflagged. The sign-up transfer step, New profile's question and Business details' Bank transfer group follow `business_details` (MUT-1606's Terraform flag). Build the portal with `VITE_BUSINESS_DETAILS=true` in the same release that turns `business_details` on, so the signed-out mode matches. Contract 2.66.0 (three events). The guide invoices-issued-elsewhere names the new label (2026-12-10).

- **MUT-1245 (API 1.366.0-mut1245, ADR-500, epic MUT-1238): calls from a support thread.** Migration `20261210220000_mut1245_support_calls` (additive: table `support_calls`, column `support_settings.call_allowance`; runs with the API deploy). No new env var, flag or Terraform: it follows `support_desk`. Contract 2.90.0 (two events). The defaults (starter 0, solo by exception, business 1, firm 4 a quarter) are in code until Desk settings saves its own; decide the numbers with the contact log. ar and he copy are drafts for the Arabic pass. Nothing about calls appears on the landing or plan pages and a test keeps it so.

- **MUT-1615 (API 1.377.0-mut1615, epic MUT-1611): the letterhead picker.** No migration. `/v1/me` gains the feature `document_look` and the API a `POST /v1/issuing/letterhead/preview/pdf`, both only while `DOCUMENT_LOOK_V2` is on (it stays off until the epic's QA passes). Analytics contract 2.98.0 (four `letterhead_*` portal events). Web before server is not required: the portal shows the picker only when `/v1/me` names `document_look`.

- **MUT-1495 (API 1.378.0-mut1495, ADR-510, epic MUT-1493): statements archive API.** Apply migration `20261211120000_mut1495_statement_archive` (makes `bank_statement_reads.expires_at` nullable, adds `period_from`, `period_to`, `total_minor`, `summary_currency`, sets confirmed reads to no expiry; merging it restarts the shared dev API). Reads confirmed before this release lose their file at Confirm, so they show `hasFile: false`. Thumbnails need the receipt thumbnail renderer on (`RECEIPT_THUMBNAILS`). Basel: read the new privacy section (Review Desk `mut-1494`) before this release ships; "no other company reads it" must change if statement rows ever go to an AI model (MUT-1358/1359).
