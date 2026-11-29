# Before release: operator steps not done yet

`make release web` and `make release server` print the open items for their target here, just
before they ask to deploy. One item per line, starting with `- `. Delete an item once it's done, and
record the date where the item says.

## Basel's checklist

What only Basel can do, in order. Tick a line with its date when it's done. Each line points to the item below
that has the detail. `make release` doesn't print this section.

### Every shell

From `mini-crm/`: `source scripts/prod-env.sh`. It exports `GCP_PROJECT_ID`, `CLOUDSDK_CORE_ACCOUNT`, `URL`,
`MUTABA3A_ADMIN_TOKEN`, `STRIPE_SECRET_KEY` and `MUTABA3A_JOB_TOKEN` from Secret Manager (`mtb3a-production`)
and prints ✓ or ✗ per name, never a value. Then run the scripts from `server/`. The `users` scripts
(`billing:*`, `signups:*`, `users`) talk to localhost unless you pass `--url "$URL"`.

Any other secret: `gcloud secrets versions access latest --secret=<name> --project=mtb3a-production`.
The names are `mutaba3a-api-` + `admin-token`, `database-url`, `forwarder-token`, `front-door-token`, `job-token`,
`oauth-derive-key`, `resend-api-key`, `resend-webhook-secret`, `sentry-dsn`, `session-pepper`, `stripe-secret-key`,
`stripe-webhook-secret`, `turnstile-secret`, `two-factor-seal-key`. A `gcloud` "permission denied" means sign in
again: `gcloud auth login barmajiyatltd@gmail.com`.

### Done

- [x] 2026-11-26: the auth-events sink checked (MUT-710).
- [x] 2026-11-26: `software_house_vat_id` and `software_house_name` in `production.tfvars` (MUT-569).
- [x] 2026-11-27: the live catalog, `billing:plans -- --apply --live`: nothing to change (Stage 1, step 3).
- [x] 2026-11-28: `billing:product-tiers`: 4 live products, each with its tier (business, solo, firm, freelancer), 0 subscriptions.

### Before the next release (Stage 1)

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

- [ ] `make release server` and `make release web`, with every switch off.
- [ ] After that API is live (they read MUT-731's fields), from `server/`: `npm run billing:reconcile -- --url "$URL"` (Stage 1, step 6),
      then `npm run billing:uncovered -- --url "$URL"` and Operator › Usage: who moves to Starter and who must pick a business (step 7).
- [ ] Stages 1–5 together in one switch release (Basel, 2026-11-28), once "Before flipping 1–5" in "Switch rollout" is all ticked. Stage 6 later.

### Waiting on someone else

- [ ] Barmajiyat's Israeli VAT file open, before the first Israeli charge (MUT-749).
- [ ] The Tax Authority's registration number → `uniform_file_registration_number` (MUT-567, the MUT-569 item).
- [ ] The signing certificate, three releases (the MUT-641 item).
- [ ] Malafat's MAL-1539 and MAL-1541, then Stage 6.
- [ ] MUT-780's server push values (FCM_PROJECT_ID = mtb3a-barmajiyat, and the API's access to it): the exact steps come with MUT-780's merge.

### Later, by date

- [ ] From 2026-12-26 (a month of checked logs): `auth_log_bucket_locked = true`. This can't be undone (MUT-710).
- [ ] The move's C5: record the IAM policy, the copy output, the downtime and the cost, then revoke the old Stripe,
      Resend, webhook and Turnstile keys (MUT-487).

### Not confirmed done (tick or keep)

- [ ] The Stripe dashboard steps from older releases: the come-back coupons (MUT-534), the retry window and Stripe's
      failed-payment email off (MUT-533), the stay coupon (MUT-532), the launch coupon and its end date (MUT-525).
- [ ] The hand checks: the MCP connectors in Claude.ai and Claude Code (MUT-434/436), the mail preview across clients
      (MUT-484/468), the attachments-bucket CORS (portal receipt uploads), and a real-iPhone accountant invite (MUT-558).

## server

- **Switch rollout (Basel, 2026-11-27):** the feature switches go on one stage per release, in the order of the "Switch rollout" section at the end of this file. Before each server release, check which stage is next and whether everything it needs is live. Delete this item when stage 6 is done.
- **MUT-780 (API 1.216.0-mut780, ADR-350..352): phone push for the accountant desk, dark until `FCM_PROJECT_ID` is set.** Migration `20261128150000_mut780_push_devices` (additive: one new table, `push_devices`; merging it restarts the shared dev API). Without `FCM_PROJECT_ID` the register routes answer 404 and the sweep sends nothing, so the deploy is safe before the keys. The Firebase project is `mtb3a-barmajiyat` (apps: iOS `1:823127926717:ios:00f4482fea8a68bdeb94d4`, Android `1:823127926717:android:73fd8b37cc0a7352eb94d4`, bundle and package `com.barmajiyat.mutaba3a`, sender id `823127926717`); FCM v1 is enabled. **To turn it on (Basel):** (1) Firebase console › Project settings › Cloud Messaging › Apple app: the Sandbox and Production APNs auth keys (`.p8`, Key ID, Team ID `4LCWA596X7`) are uploaded (done by Basel; check both show). (2) Apple Developer: Push Notifications is enabled on the App ID `com.barmajiyat.mutaba3a` (the phone's entitlement needs it, or signing fails). (3) **Server identity, preferred (no key):** let the API's Cloud Run service account send as itself: `gcloud projects add-iam-policy-binding mtb3a-barmajiyat --member=serviceAccount:<api-run-sa>@mtb3a-production.iam.gserviceaccount.com --role=roles/firebasecloudmessaging.admin` (Terraform, in `server/infrastructure/terraform`: a `google_project_iam_member` with `project = "mtb3a-barmajiyat"`, `role = "roles/firebasecloudmessaging.admin"`, `member = "serviceAccount:${google_service_account.api.email}"`; TD-380). Then set one plain env on the Cloud Run service: `FCM_PROJECT_ID=mtb3a-barmajiyat` (Terraform: `fcm_project_id = "mtb3a-barmajiyat"` in `production.tfvars`, set 2026-11-28 and in the first release; sends are refused and logged until the role below is granted). **Open 2026-11-28: the role grant was not done (the automated session was refused); Basel runs the `gcloud projects add-iam-policy-binding` above once.** No secret. **Fallback with a key (local runs, or if the cross-project grant is refused):** put the service-account JSON (`~/Work/_keys/barmajiyat/firebase/mtb3a-barmajiyat-firebase-adminsdk-*.json`) in Secret Manager as `mutaba3a-api-fcm-service-account` and mount it as `FCM_SERVICE_ACCOUNT_JSON` beside `FCM_PROJECT_ID`; never in a repo or `.env`. (4) Phone release: the six `FIREBASE_*` values (an API key per platform: `FIREBASE_API_KEY_IOS`, `FIREBASE_API_KEY_ANDROID`; Firebase's iOS and Android keys each refuse the other platform) are in the git-ignored `.env`/`.env.local` of `mutaba3a-flutter` (names in its `.env.example`; the release lanes must pass the same `--dart-define-from-file`). The `GoogleService-Info.plist` and `google-services.json` are not used and stay out of both repos. Check after deploy: sign in on a phone as an approved accountant, add a first customer, Allow; send a test message to the registered token from Firebase console › Messaging. Delete this item after the release.
- **Switch rollout (Basel, 2026-11-28):** stages 1–5 go on together in one server release, after the release that ships their code with every switch off; stage 6 waits for Malafat. Before that release, check the "Before flipping 1–5" list in the "Switch rollout" section at the end of this file. Delete this item when stage 6 is done.
- **MUT-752 (API 1.162.0-mut752, ADR-296): pilot grants and `pilot` on Billing.** Migration `20261127210000_mut752_pilot_grants` (additive: three nullable columns, one key, two CHECKs every old row passes; merging it restarts the shared dev API). No new env. After the deploy, a pilot is `npm run billing:grant -- --email <tester> --tier BUSINESS --reason "pilot <accountant>" --cohort <slug> --accountant <accountant email>` (runbook `docs/operations/pilot-runbook.md`). Delete this item after the release.
- **MUT-733 (API 1.159.0-mut733, ADR-293): paid plans' monthly caps after one gift, dark.** No migration. The deploy adds no env: `paid_hard_caps` defaults off (Solo and Business are counted, never refused, as today). **Turn it on only after:** `plan_checkout` on, MUT-734's plan change live (a subscriber at the cap must be able to upgrade), and the phone build that shows the gift live in both stores. To undo: `paid_hard_caps = false`. Delete this item after the release.
- **MUT-782 (API 1.215.0-mut782, ADR-343): VAT period reminders, dark.** Apply migration `20261128120000_mut782_vat_periods` first (additive: two tables, two enums). Leave `VAT_PERIOD_REMINDERS` off in production (Terraform `vat_period_reminders`, default false) until the portal desk (MUT-783) ships and two facts are confirmed with an accountant: the 15th as the filing day, and the yearly period's due date (the mail names none until then). Turning it on also creates `google_cloud_scheduler_job.vat_period_sweep` (`mutaba3a-vat-period-sweep`, daily 08:00 Jerusalem, `POST /jobs/v1/vat-periods/sweep` with the job token); it needs the mailer on. Only a period that ended in the last 10 days is announced, so nothing goes out about older ones. Check with `gcloud scheduler jobs run mutaba3a-vat-period-sweep --location=europe-west1` (200, counts only). Delete this item after the release.
- **MUT-764 (API 1.158.0-mut764, ADR-292): an accountant creates a customer's account, dark.** No migration of its own (MUT-763's `20261127150000_mut763_accountant_provisioning` must be applied first). Leave `ACCOUNTANT_PROVISIONING` off in production until "Switch rollout" stage 5 (Terraform `accountant_provisioning`, default false). The operator can approve the partner ahead of time (Operator console, `PUT /v1/operator/accounts/{id}/accountant-provisioning`). **MUT-765/766 (API 1.160.0, 1.161.0; ADR-294, ADR-295), same switch:** the claim code, fresh links and the activation Checkout (also needs `plan_checkout`). Before turning the switch on: one activation in Stripe test mode to settle TD-361 (does Checkout store an email on a customer with none?), and the restricted key must allow Customers search. **MUT-767 (API 1.170.0, ADR-300):** the daily Cloud Scheduler job `POST /jobs/v1/accountants/unclaimed-sweep` comes with `accountant_provisioning = true` (Terraform creates it only then); the hourly account purge must be running. **MUT-769 (API 1.211.0-mut769, ADR-320):** the setup-link check adds `provisioned: true` on a dead accountant's link (additive; the claim page ships with it); nothing to set. Delete this item after the release.
- **MUT-734 (API 1.157.0-mut734, ADR-291): change plan, dark.** Migration `20261127180000_mut734_plan_changes` (additive: one new table; merging it restarts the shared dev API). The deploy adds no env: plan changes need `plan_checkout`, and `paid_business_caps` defaults off. **Before turning `paid_business_caps` on** (with the pricing release): `billing:uncovered` and Operator › Usage for Solo/Business/Firm payers over their count (they will be asked to pick). The restricted live key needs Write on Subscription Schedules. To undo: `paid_business_caps = false`. Delete this item after the release.
- **MUT-750 slice A (API 1.156.0-mut750, ADR-290): the Israeli VAT follows plan changes and address moves.** No migration, no new env. Nothing changes for anyone until plan Checkouts sell (`plan_checkout`): only Solo/Business/Firm subscriptions are re-taxed, and the legacy Freelancer plan keeps Stripe Tax. The webhook endpoint already receives `customer.updated`. Delete this item after the release.
- **MUT-737 (API 1.155.0-mut737, ADR-289): open sign-up, dark.** No migration. The deploy adds no env: `open_signup` defaults to false (and Terraform refuses it without `starter_plan`). **Order to turn it on:** (1) `starter_plan = true` (the MUT-731 item), released; (2) `npm --prefix server run signups:release` (dry run: who is still waiting), then `-- --apply` (each opens on Starter and gets the ready mail once; exit 1 lists failures, re-run is safe); (3) with `plan_checkout` and the portal's `SOLO_TRIAL_CHECKOUT` (plan Q2: all together), `open_signup = true` in `production.tfvars`, `make release server`; (4) run `signups:release -- --apply` once more for any sign-up redeemed between (2) and (3). To undo: `open_signup = false` (new webmail sign-ups wait for review again). Delete this item after the release.
- **MUT-742 (API 1.148.0-mut742, ADR-287): jurisdiction and pack version on every issued document.** Migration `20261127140000_mut742_issuing_jurisdiction` (additive: two columns on `issued_documents` with constant defaults `IL` and `1.0.0`, a CHECK added `NOT VALID` then validated, `issuer_details.vatIdScheme`, `vatId` and `customers.taxId` widened to 32; no row of any table is rewritten and no INSERT-only trigger fires; merging it restarts the shared dev API and needs one `prisma generate`). The deploy adds no env. **Rollback hazard (read before rolling the API back past it):** the columns stay and keep their defaults, so an older API image still issues, stamped `IL` and `1.0.0`; that is correct only while Israel is the only live country (`INVOICING_JURISDICTIONS=IL`), so never roll back past this migration once a second country has issued a document. Nothing else needs undoing: no table was added, so the retention sweep and erase of an older image miss nothing. Delete this item after the release.
- **MUT-740 (API 1.147.0-mut740, ADR-287 D1/D4): the issuer's country.** Migration `20261127130000_mut740_issuer_country` (additive: `issuer_details.country` NOT NULL DEFAULT 'IL' with a CHECK; merging it restarts the shared dev API; a rollback leaves the column). The deploy adds no env: `invoicing_jurisdictions` defaults to `"IL"`, so nothing changes today. Before turning `invoicing_for_all` on, deploy this and the web with it (the portal's Business details asks for the country). A shipped phone build sends no country: the server keeps `IL`, so it still saves. An Israeli issuer re-saving details now needs a number with a valid check digit (a legacy invalid one is refused until corrected). Delete this item after the release.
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

- **MUT-534 (ADR-243): the welcome-back line.** Release the server first (its MUT-534 item above). Nothing to set: Billing's Subscribe step shows the come-back price to someone the mail offered it to. Check: in the sandbox, after a dry-run-reviewed mail, Subscribe says "Welcome back: your first month is ₪9.00, then ₪29.00 a month." Delete this item and record the date on MUT-534.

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

- **ADR-283: the landing and its FAQ catch up with the month** (trying it without an account, receipts read, the accountant and share links). The Starter and invoicing copy stays hidden until the API says `starterPlan: true`, so this release can go before or after the API one. The live privacy policy still says the home page asks "whether sign-up is open"; the drafts held for MUT-732 say "sign-up and the free plan", so that wording lands when MUT-732 publishes. Delete this item after the release.

- **The legal pages rewrite (privacy policy + terms 2026-11-25) is HELD BACK from this release (Basel, 2026-11-25): no terms re-acceptance, no wording approval step.** The live terms stay 2026-10-26 (`CURRENT_TERMS`), the live privacy page is the one from before the rewrite plus one factual addition (the come-back offer is labelled «פרסומת», names the sender and carries an Unsubscribe link that also works with the email app's own button). The rewritten texts sit unpublished, with their remaining `[TODO(...)]` lawyer notes (terms: VAT file / payment provider / consumer VAT / price-change notice, IP assignment to Narabnd; privacy: data outside Israel and a copy in Israel), in `docs/legal/drafts/` (`terms-2026-11-25.{en,ar}.json`, `privacy-policy-2026-11-25.{en,ar}.json`); neither the site nor the server loads them and the web preflight's `[TODO` guard does not scan them. Publishing them is tracked in **the legal publication ticket** (also: the Tax Authority registration number from MUT-567 goes into the terms' Tax Authority section, and the sha256 rows in `server/src/legal.ts` and `scripts/__tests__/legal-terms.test.ts` are recomputed from the published files). Nothing to do for this release; `make release web` still refuses any published legal text that carries a `[TODO`.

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
  - Every person who issues (sader@, review@) has turned two-step sign-in on. Otherwise they get 403 `TWO_FACTOR_SETUP_REQUIRED`.
- **Operator steps:** none besides the check above (see the MUT-710 item, point 2).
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
