# TECH_DEBT.md — Technical Debt Registry

> **Purpose**: Track known technical debt, workarounds, and areas needing improvement.
> **Rule**: Add debt when introduced; mark resolved when fixed.

---

## Debt Status Legend

| Status | Description |
|--------|-------------|
| **Open** | Needs attention |
| **In Progress** | Being addressed |
| **Resolved** | Fixed (move to Resolved section) |
| **Accepted** | Intentional trade-off, no action needed |

---

## Open Debt

### TD-393: The bill form reuses the expense VAT row through a cast (MUT-309, 2026-11-29)

`BillFields` passes its form to `ExpenseVatRow` as `HostedExpenseForm['form']` (`form as unknown as …`). It works because the bill form's `amount`, `currency`, `vatTreatment` and `vatRate` have the expense form's names and types, but the compiler can't hold that. Fix: type `ExpenseVatRow`'s `form` as a `UseFormReturn` over just those four fields (a shared `VatFormFields` type) and drop the cast.

### TD-392: Bill writes don't check the month close yet (MUT-308, 2026-11-29; fix: MUT-800)

firm-books §9.2 refuses bill creates, edits, deletes, payments and reversals dated in a closed month with `PERIOD_CLOSED`. Month close is MUT-312, not built; when it lands, its check goes into `bills.create/update/softDelete/recordPayment/reversePayment` in both stores, in the transaction (§9.3).

### TD-391: Bills ignore firm roles until MUT-305 (MUT-308, 2026-11-29; fix: MUT-801)

The firm role matrix gives SUBMITTER no access to `bills`; until MUT-305 narrows the session column by role, every member of a firm can read and write bills.

### TD-390: Accountants can't read a client's bills (MUT-308, 2026-11-29; fix: MUT-799)

`bills` is not in `ACCOUNTANT_DOMAINS`, so `/v1/bills*` and `/v1/summaries/payables` are refused to an accountant. Decide with the accountant pack (MUT-314) whether payables belong in what an accountant reads; adding the domain opens the GETs (accountant-route-matrix lists them).

### TD-378: A confirmed VAT period leaves the client's home 30 days after the announcement, not the confirmation (MUT-783, 2026-11-28)

`clientVatVisible` counts `VAT_CONFIRMED_SHOWN_DAYS` from `announcedAt` because `VatPeriodView` carries no confirmation time. An accountant who confirms more than 30 days after the announcement makes the group vanish at once, so the client never reads "Confirmed by your accountant". Add `reviewedAt` to the server's `VatPeriodView` and count from it.

### TD-377: The VAT period motions are not built (MUT-783, 2026-11-28)

Claude Design delivered three motions (Done 680 ms, Confirm 420 ms, More needed 600 ms; `docs/design/vat-period/SPEC.md`). The portal swaps the state chip and the scene without the choreography (the end poses, the chip fades), which is also what reduced motion shows. Build them in CSS from the spec, with its numbers pinned in a test, as MUT-770's motion was.

### TD-376: The VAT period sweep ignores the Accountant plan lock (MUT-782, 2026-11-28)

The routes honour ADR-251 (a client past the free books of a lapsed accountant is 402, and left off the desk list), but `vatPeriods.sweepTargets` still mails that client's owners and counts it in the lapsed accountant's digest. Dark while `VAT_PERIOD_REMINDERS` and `ACCOUNTANT_PLAN` are off (the plan is off until MUT-747). Before the plan goes on, give the sweep the same rule (`readableClientIds` per accountant) or drop locked grants from `accountants`.

### TD-375: The VAT period sweep cannot resume past its per-run cap (MUT-782, 2026-11-28)

`VAT_PERIOD_POLICY.maxPerRun` (5000 profiles) stops the run and logs `vat_period_sweep_incomplete`, but there is no cursor, so the next day starts again from the first profile id and the profiles past the cap are never reached. The unclaimed sweep (MUT-767) has the same shape. Far above today's volume; persist a cursor (or skip profiles with nothing due) before accountants reach that scale.

### TD-374: A VAT period's announcement mail is not retried (MUT-782, 2026-11-28)

`announce` inserts the period before the mail goes, so a failed send is not retried that day; the client's follow-up 5 days later covers it, and the accountant's digest is its own mail. If real send failures show up, record the mail status on `vat_period_records` and retry the unsent ones in the next run.

### TD-372: Pilot watched-session consent has no withdrawal in the product (MUT-777, 2026-11-27)

The yes is stored once (`users.pilotWatchConsentAt`); there is no "take it back" control. A tester who withdraws tells us and the operator stops watching; clearing the column needs a script. Add a You › Account switch if a tester asks. Recording retention is a [TODO] in the privacy draft.

### TD-371: The portal-selfservice QA API keeps STARTER_PLAN and OPEN_SIGNUP off (Switch rollout, 2026-11-27)
**Status**: Resolved (2026-11-28): both switches on in `selfservice-live.mjs`; `signup.create` and `signup.375` expect Home with no trial; `signup.review-webmail` became `signup.webmail-starter`; `signup.review-declined` retired (no review exists); `operator.signups-approve` / `-decline` became `operator.signups-history` / `-arabic` (MUT-737); `operator.step-up-passkey` steps up on Sign out everywhere; `mail.mail-directional-art` reads the account-closing mail's mirrored bin; `malafat-delegation` and `passkeys.suggest-first-sign-in` expect no trial step. The operator account page names a Starter profile's source (it showed the raw key).
- **What:** dev (`server/.env.example`) runs the production target with every switch on. `qa/support/selfservice-live.mjs` turns on all of them except `STARTER_PLAN` and `OPEN_SIGNUP`. Several recorded flows still expect the 14-day trial step or a waiting sign-up: `signup.create`, `signup.review-declined`, `operator.signups-approve` and `-decline`, `mail.mail-directional-art`, and the two `malafat-delegation` sign-ins (`passTrialWelcome`).
- **Why it's acceptable:** both switches have their own unit and route tests, and the portal's Starter states run on the FakeApi (`portal/starter.spec.ts`). The QA API just doesn't cover them end to end yet.
- **Fix:** with or before stage 2 of the Switch rollout (`docs/operations/before-release.md`), re-spec those flows for Starter: no trial step, signup opens at once, and approve and decline answer `SIGNUP_REVIEW_RETIRED`. Then turn both switches on in `selfservice-live.mjs`.

### TD-370: Pilot: no reminder before the end, no "last step reached" (MUT-752, MUT-757)
**Status**: Open (2026-11-27)
- **What:** nothing mails a pilot tester before the grant ends (eng review D3 deferred the day-45 and day-55 mails), and plan slice S5's "last step reached" is not recorded (only first scan and first invoice, from usage events).
- **Why it's acceptable:** a cohort of 5 to 8 testers, watched by the founder; the Pilot panel shows the end date and the operator list shows each tester's end.
- **Fix:** a daily job like `trial-mail.ts` over live pilot grants (minimal copy), and a closed list of onboarding steps if the watched sessions show it is needed.
### TD-361: The claim's Stripe email has no retry, and Checkout's email field is unverified for a customer with none (MUT-766)
**Status**: Part 2 resolved 2026-11-28 (the sandbox activation showed Checkout saves the typed email and the cardholder name on a customer with none; the `checkout.session.completed` handler now clears the email of an unclaimed account's customer, see CHANGELOG). Part 1 (no retry for the claim's email) stays open. Still open: the first Stripe receipt can go out before the clear, and the cardholder name is still saved (`customer_update.name: 'auto'`).
- **What:** (1) if Stripe fails when a customer claims, the verified address is not set on their Stripe customer (a `claim_stripe_email_failed` log line), so Stripe receipts and invoices have no address until someone sets it. (2) Stripe's hosted Checkout may ask for an email when the customer has none and save it, which would put the address typed in the room on the customer before the claim (R5's intent).
- **Why it's acceptable:** dark behind `ACCOUNTANT_PROVISIONING`; no customer pays this way yet.
- **Fix:** before the pilot, run one activation in Stripe test mode and look at the customer; if Checkout stores an email, pass `customer_update` or set the email from the claim only and document it. Add the email to the Stripe sync (set it when the mirror links a customer whose person has a verified address and Stripe has none).

### TD-360: Accountant channel: no alerts yet (MUT-765)
**Status**: Open (2026-11-27)
- **What:** a claim-code lock and creation spikes are only log lines (`claim_code_locked`); no alert fires (plan T9). (`src/hosted/api/schema.d.ts` was regenerated with the merge of MUT-733, 2026-11-27.)
- **Why it's acceptable:** everything is dark behind `ACCOUNTANT_PROVISIONING`.
- **Fix:** the observability task (T9) adds the alert on the log line before the flag is turned on.

### TD-307: Vendor-made invoice PDFs read 70% of their printed fields, against a 95% bar
**Status**: Open (MUT-590, 2026-11-12; ADR-252; the work is MUT-591)
- **What:** on Basel's 14 vendor-made invoices in receipt-bench, 57/82 printed fields are read right (total/date/currency 34/40, 0 confidently wrong; vendor, VAT, registration, allocation 23/42, 4 confidently wrong). One field reads worse than main: a registration number when the bill-to's ח.פ/ת.ז and the vendor's ח.פ/ע.מ share one printed line and the buyer's number isn't learned yet. The bench truth has no phone or email for these invoices, so a filled phone or email scores as wrong.
- **Why it's acceptable:** Basel chose to land MUT-590 (2026-11-12): it reads more than main on every field group, with no new confidently wrong total, date or currency.
- **Fix:** MUT-591: rank date labels (invoice date over the others), vendor name on invoices, a signal for the two-column registration row, phone/email truth.

### TD-306: The same allocation number on two expenses is not flagged
**Status**: Accepted (MUT-557, 2026-11-06; ADR-246, Basel's R2)
- **What:** an allocation number belongs to one invoice, so the same number on two expenses is a duplicate or a typo. Nothing warns about it yet.
- **Why it's acceptable:** the invoice inbox (MUT-506) brings a duplicate guard for received invoices; the warning belongs there rather than in a second check now.
- **Fix:** in MUT-506, match on the allocation number first (with the vendor's registration no.), then amount and date.

### TD-303: A split payment whose other half OCR lost can fill the card slip as the total
**Status**: Accepted (MUT-540, 2026-11-03; ADR-244 decision 4, Basel's D6/D8)
- **What:** a card slip printed once is the total when nothing on the receipt shows a split (another slip, cash, change, another tender or a balance with another amount, a deposit, a refund). The receipts that need the rule are the ones whose own total lines OCR garbled, so a split payment whose other tender line OCR also lost reads its card part as the whole, at about 0.76.
- **Why it's acceptable:** Basel chose it over leaving every garbled card-slip receipt empty (D6, kept in D8). Synthetic rows cover every split sign the reviews found; the real bench has no split payment, so it can't measure this.
- **Fix:** watch it in MUT-514's D12 production check and MUT-541's approval counts; once approvals show a case, require positive confirmation (litres × price per litre, VAT at the rate).

### TD-304: Orientation thresholds and the torn-outline rule are tuned on a small set
**Status**: Open (MUT-540, 2026-11-03; ADR-244)
- **What:** `min_confident_chars` 80, `turn_gain` 1.25, `min_turn_gain_chars` 20, `sideways_keep` 0.8, and the 6°/2° torn-edge rule were set on the synthetic photos turned four ways and one real sideways photo (Maxi), the same receipts the bench then checks: nothing held out. An upside-down page whose first read still scores 80 confident characters or more is never turned.
- **Fix:** recheck them on MUT-541's approved receipts once there are some, and on any new sideways or upside-down production photo.

### TD-316: Signed PDFs are PAdES B-T, not long-term validated (B-LT)
**Status**: Open (2026-11-22, MUT-641 S1)
- **What:** the signature carries a time-stamp but no revocation data (no DSS dictionary with OCSP/CRL), so once the certificate expires a validator can't prove it was valid at signing without the CA's online services. Add the DSS (and a document time-stamp for B-LTA) once the production CA, its OCSP responder and TSA are known.

### TD-317: The customer's consent to receive documents digitally isn't recorded yet
**Status**: Open (2026-11-22, MUT-641 S4)
- **What:** Instruction 18B wants the recipient's prior agreement to digital documents. Its shape and retention wait for the accountant's answer (MUT-567 Q3); the field and UI belong to MUT-570/573, which send documents. Until then nothing records it.

### TD-318: Signing errors reach Sentry as one group, and the off switch is reported too
**Status**: Open (2026-11-22, MUT-641 review)
- **What:** SIGNING_UNAVAILABLE is reported without its root cause (that lives in the `issued document could not be signed` log line, with the document), and SIGNING_NOT_CONFIGURED (503) is reported on every PDF request while production is deliberately off. Fine while issuing is behind the `invoicing` feature; before it opens, report the cause and exempt the deliberate off state (app-shell's onError reports every status >= 500).

### TD-320: Payment requests are listed but can't be issued (MUT-660)
**Status**: Open (2026-11-22, ADR-270)
- **What:** PAYMENT_REQUEST_FIRST clients' Owed entries show in To issue with "can't be issued here yet"; the person attaches one or marks it.
- **Fix:** MUT-662 adds the payment request type; `documentsDue` then marks those items issuable.

### TD-321: A held allocation number in Issue all resumes only through the single issue (MUT-660)
**Status**: Open (2026-11-22, ADR-270)
- **What:** Issue all reports a held item (MUT-572) and leaves it in the list; the person issues it on its own to choose CANCEL/CONTINUE. The batch can't resume it itself.
- **Fix:** return the held key per item and let the page offer the four choices inline.

### TD-322: Documents due are read whole for the count (MUT-660)
**Status**: Open (2026-11-22, ADR-270)
- **What:** GET /v1/documents-due/count runs the same reads as the list (open and undocumented receivables, undocumented payments, their allocations). Indexed, but not measured on a 5k-payment profile.
- **Fix:** measure; if slow, a COUNT-only SQL path, or cache per profile until a write.

### TD-319: The view-copy cache is per instance
**Status**: Open (2026-11-22, MUT-641 review)
- **What:** each Cloud Run instance signs a document's view copy once per 10 minutes, so N instances can each sign it. Fine at today's 1-3 instances; a shared cache (or storing view copies) if signing volume grows.

### TD-310: Malafat's connect and revoke are audited as an agent's
**Status**: Open (MUT-593, 2026-11-12; ADR-254)
- **What:** consenting to Malafat and revoking it in Connected apps write `user.agent_connected` / `user.agent_disconnected` (with `clientKind: CONFIDENTIAL`, `tenantId`), the actions MCP agents use, so an audit feed that names the action reads "connected an agent".
- **Fix:** with MUT-596's Connected apps screen, give the confidential client its own actions (`user.app_connected`, `user.app_disconnected`) and copy.

### TD-313: A Malafat-made account can't add a passkey after its sign-in grows old
**Status**: Accepted (MUT-596, 2026-11-12; ADR-254)
- **What:** adding a passkey needs a sign-in under 10 minutes old or the current password. An account Sign in with Malafat created has no password of its own, so past 10 minutes the second-way-in card asks the person to sign in with Malafat again.
- **Fix (if it bites):** let a fresh Malafat round trip stand in as the step-up, or set the password first.

### TD-312: The `via: malafat` audit stamp is tested on one write
**Status**: Open (MUT-593, 2026-11-12; ADR-254 AC9)
- **What:** `stampDelegatedAudit` (store-guard) marks every audit row that reaches the store as an argument, up to three levels deep. A repository that builds its audit row itself from plain inputs would write it without `via`. Only the expense create is tested.
- **Fix:** a test that runs each opted-in write route under a delegated token and checks every audit row it writes carries `via`.

### TD-311: A confidential client's JWKS fetch trusts the operator's URL
**Status**: Accepted (MUT-593, 2026-11-12; ADR-254 R7)
- **What:** `remoteKeys` fetches only https and only the URL the operator registered, but doesn't run the CIMD fetch's private-address guard.
- **Why it's acceptable:** only the admin token registers a confidential client, and there is one (Malafat).
- **Fix:** route `createRemoteJWKSet` through `trust.ts`'s guarded fetch before a second confidential client is registered.

### TD-305: A turned photo pays two full reads
**Status**: Open (MUT-540, 2026-11-03; ADR-244)
- **What:** a sideways photo is read once as it is, then turned, prepared again and read again: about 9 s for the 4032×3024 Maxi photo on this Mac, against about 2 s for an upright one. The deadline guard skips the retry rather than time out, so the worst case is the first read.
- **Fix:** if production reads show it (`turned`, `orientMs`, `orientSkipped` in the sidecar log), read a downscaled probe first, or run OSD before the first read when the page is a photo whose lines are tall.

### TD-299: Resume now is three Stripe writes, not one
**Status**: Accepted (MUT-532, 2026-11-02; ADR-240 decision 6)
- **What:** Resume now restarts the cycle (and clears the pause), then adds the month's invoice item, then creates, finalizes and pays the invoice. If Stripe fails after the first write, the person is unpaused and writable with the month uncharged until the next cycle; their retry answers NOT_PAUSED. The idempotency keys make a retry within the minute safe, not a later one.
- **Why it's acceptable:** Stripe has no single call that restarts a voided cycle with a charge (the spike), the failure window is a Stripe outage between two calls a second apart, and it costs us at most one month, never the person.
- **Fix:** if it shows up, look for a paused-then-active subscription with no `manual` invoice that day in the nightly reconcile and invoice it there.

### TD-300: Founders can't cancel in MTB3A
**Status**: Open (MUT-532, 2026-11-02; ADR-240 decision 10)
- **What:** a founder price runs on a subscription schedule; Stripe refuses `cancel_at_period_end` on it, and its Customer Portal can't cancel a schedule's subscription either. Billing shows founders no Cancel plan; the operator cancels one by hand (pilot runbook §1.7 3a).
- **Fix:** a schedule-aware cancel (end the schedule's current phase at the period end with `end_behavior: cancel`, and restore its phases on Keep my plan), with its own spike. Same family as ▲D5's founder switch.

### TD-301: Lapse copy outside the paused banner still says "Subscribe" or "Manage billing"
**Status**: Open (MUT-532, 2026-11-02)
- **What:** a write refused during a pause shows `hosted.billing.gate.refused` ("…Subscribe to add or change records"); New profile while every profile is paused shows `gate.newProfileBlocked` ("your plan has ended"); the activeTrial line still says "Cancel any time before it from Manage billing", where cancelling now lives in Billing itself. The banner above the page says the right thing.
- **Fix:** paused variants of the first two and a new activeTrial line, ar + en, once Basel approves the words.

### TD-302: The phone shows a paused plan as a generic read-only profile
**Status**: Open (MUT-532, 2026-11-02; plan §8)
- **What:** `/v1/me` sends `paused: true` additively; the Flutter app doesn't read it yet, so a paused person sees the read-only wording for an ended plan.
- **Fix:** a Flutter ticket: "Paused until <date>", Resume now opening the web Billing.


### TD-298: The legacy hosts send no telemetry while people still use them
**Status**: Accepted (ADR-236, 2026-10-31)
- **What:** the website build sends only on the apex and the portal only on `app.<apex>`. Until the legacy landing redirects and MUT-521 retires the run.app portal, a visitor or signed-in person on an old address sends no PostHog events and no Sentry reports.
- **Why it's acceptable:** the legacy landing traffic was mostly single direct `/privacy` loads (likely store reviews or old links), and the carry-over moves people to the new portal address.
- **Fix:** none needed once the redirect stage lands; if a real gap shows first, add the legacy host to `productionHosts` for that build only, tagged `environment: production`.

### TD-297: The operator's account list scans every user
**Status**: Accepted (MUT-527, 2026-10-31; ADR-234)
- **What:** `users.listForOperator` orders by `lastSignInAt DESC NULLS LAST, createdAt DESC, id DESC` and filters `q` with `ILIKE '%q%'` on the email and display name, with no index for either: Postgres reads the whole `users` table each time. Production has 13 accounts, and only operators call it.
- **Fix:** past a few thousand accounts, add `@@index([lastSignInAt(sort: Desc), createdAt(sort: Desc), id(sort: Desc)])` for the order and a `pg_trgm` GIN index on `lower(email)` and `lower("displayName")` for `q` (a migration each).

### TD-296: The credentials-file check and the cross-region copy are unproven against real GCP
**Status**: Open (MUT-523, 2026-10-30; ADR-232 amendment)
- **What:** preflight reads which account `GCP_ADC_FILE` signs in as by running `gcloud auth application-default print-access-token` with `GOOGLE_APPLICATION_CREDENTIALS` pointing at it, then Google's tokeninfo (`lib/gcp-identity.sh`). The tests fake both. That gcloud honours the variable for this command, and that `gcloud container images add-tag` copies between registries in different regions, are expected but not yet seen; the cross-region Cloud SQL restore is MUT-523 AC5.
- **Fix:** the first `make doctor` with the pair set (it must name barmajiyatltd@gmail.com, and fail on purpose with another account's file), and C1 step 6 / the C2 rehearsal. If add-tag can't cross regions, copy with `gcrane cp` or a pull and push. Close this when C2 is recorded.

### TD-295: barmajiyatltd@gmail.com holds broad roles on malafat-production until MUT-521
**Status**: Open (MUT-523, 2026-10-30; ADR-232 amendment)
- **What:** so one account runs the legacy releases, the move, a rollback and the teardown, `bsader@gmail.com` grants it `editor`, `secretmanager.admin`, `resourcemanager.projectIamAdmin`, `run.admin`, `iam.serviceAccountAdmin` and `storage.admin` on Malafat's production project (DEPLOYMENT.md §6d C0). That is more than MTB3A's resources need, in a project that also holds Malafat's.
- **Fix:** remove all six bindings when MUT-521 retires the forwarder and the project holds nothing of MTB3A's (`gcloud projects remove-iam-policy-binding malafat-production --member=user:barmajiyatltd@gmail.com --role=… --account=bsader@gmail.com`).

### TD-294: A Kvish 6 bill's registration number and a government document's vendor can be wrong
**Status**: Open (MUT-504, 2026-10-29; ADR-229; MUT-514 2026-11-02, ADR-241)
- **What:** an Israeli toll bill prints its issuer's ח"פ (512475203) beside a sister company's (513927285); the reader takes the first valid one after a label, which can be the sister's. A Jordanian eVisa's vendor is read as its header ("The Hashemite Kingdom of Jordan") rather than the issuing directorate. Neither is an AC1 field. MUT-514 adds one OCR limit: a single misread digit on a clean, labelled date (bench 3-p31, an Arabic `2026/09/13` read as `08`) that nothing on the receipt can check; a 0.9 confidence floor on Arabic dates would have emptied a correct one (D7), so it is accepted here.
- **Fix:** prefer the registration number on the same row as the vendor's name (or a "בע"מ" line), and score vendor candidates against a learned vendor (MUT-254) before suggesting one.

### TD-293: The real-receipt bench is one person's eye-read of 54 receipts
**Status**: Open (MUT-504, 2026-10-29; ADR-229; MUT-514 2026-11-02; MUT-540 2026-11-03; MUT-630 2026-11-21)
- **MUT-630/631 (2026-11-21):** `prod-8285ca9d.pdf` (a Partner mobile bill with a text layer, `receivedOn` 2026-11-20 assumed: the upload day was not checked) added with truth read by eye; its read is from the local sidecar of 2026-11-21 (`mut630-new-reads.json`), appended to `reads.json`. Vendor, phone and email truth checked by eye on it and on `prod-5e132120` (header cut off: no vendor), `prod-a9c80dc0` and `prod-68422cb9` (no email printed). Backup `manifest.before-mut630.json`. Basel's OK to add them came with the plan; for Basel to confirm the truth.
- **MUT-540:** the 6 production receipts not on disk were copied read-only from the production bucket (Basel's D3) as `prod-<id>` with truth read by eye (`receivedOn` 2026-10-31; the Abu Shukri and Beit Jala images as `scanned`, the phone's Scans). Paz Afek was already 2026-10-29-p07. 3-p15 gains the corporation number it prints (the same pharmacy's as the Maxi photo). Backups in `receipt-bench/.mut540/`. For Basel to confirm.
- **What:** `receipt-bench/manifest.json` (out of every repo) was read off the scans by Claude and not yet checked by Basel; 48 receipts since MUT-514. MUT-514 changed it three ways, for Basel to confirm: `receivedOn` (the scan day, 2026-10-29) on every receipt; 3-p35's phone accepts either of the vendor's two printed numbers (R6); p02 gains the dealer number it prints (the same vendor's as 3-p21). Truth values may now be lists. The three production Paz receipts the plan meant to add are not in the folder yet.
- **Fix:** Basel checks the manifest and adds receipts (more Arabic ones especially); raise AC2's bar as the set grows.

### TD-292: A summary block can name a retired currency
**Status**: Open (MUT-483 pre-landing review, 2026-10-29; ADR-227)
- **What:** `/v1/summaries/period` and `/v1/summaries/organization`, called without `currency`, return a block for every currency with rows, including a retired one (AED, SAR, QAR, BHD, OMR), whose code is outside the published `Currency` enum. A strict generated client could reject the response.
- **Fix:** widen the response's currency to every code the ledger can hold, or drop retired-currency blocks from both summaries together.

### TD-291: The period read loads the organization's whole ledger history per request
**Status**: Open (MUT-483, 2026-10-29; ADR-227)
- **What:** `GET /v1/summaries/period` reads every live receivable, credit and payment of the organization (three narrow selects in one snapshot) and sums them in one pass, because the opening balance needs every line before `from`. The range doesn't change the cost. Rows are Prisma objects with BigInt fields (~0.5–1 KB of heap each): roughly 20–50 ms at ~1k lines, 100–250 ms and 10–20 MB at ~10k, 1–2.5 s and 100–200 MB at ~100k, where a few concurrent requests on a 512 Mi Cloud Run instance are the limit, not CPU.
- **Trigger:** the `summaries.period` log line (rows per organization, `readMs`, `sumMs`; a log-based metric): p95 of `readMs + sumMs` over 500 ms, or `rows` totalling over 50k for any organization. (No Sentry span: the API's Sentry is errors only, ADR-091; plan build note B2.)
- **Fix:** one Postgres aggregate per currency: `SUM(...) FILTER (WHERE date < $from)` for the opening and, per kind, `FILTER (WHERE date BETWEEN $from AND $to)`. Both rules are plain SQL: `countsOn` is `origin <> 'ADJUSTMENT' OR "postingDate" <= $asOf OR "paidMinor" > 0 OR "creditedMinor" > 0`, and a reversal's day is `(COALESCE("reversedAt", "updatedAt") AT TIME ZONE $tz)::date`. Prove it equal to the JS path with `statements/__tests__/period.test.ts`'s property test; the JS path stays for local mode. Alternative: a cached opening balance per (organization, currency, month) keyed on a ledger version.

### TD-287: The records file drops released allocation rows
**Status**: Accepted (MUT-444, 2026-10-29; ADR-226)
- **What:** the hosted records export (Prisma and memory) leaves out `payment_allocations` rows a terms correction released, and never carries `releasedAt`. A restored file holds the live ledger only: the history of where a moved payment's money sat before the correction is not in it (the audit's `agreement.corrected` keeps it on the server).
- **Why it's acceptable:** a device never releases a row (correction is API-key only), and a released row read by a device as live would double the money; the live ledger reconciles exactly.
- **Fix:** if a file must carry the history, add `releasedAt` to the local format (a snapshot migration) and teach every local reader to count live rows only.

### TD-288: A reversal on an old instance during the roll could release a moved payment twice
**Status**: Accepted (MUT-444, 2026-10-29; ADR-226 R1)
- **What:** while a rolling deploy serves both revisions, an old instance answering `POST /v1/payments/{id}/reverse` for a payment a new instance has just moved would also release its released rows (it doesn't know `releasedAt`).
- **Why it's acceptable:** only the new revision releases rows, and Malafat calls `/correct` only after re-vendoring 1.89.0-mut444, after the roll completes; the rollback gate (R1) refuses going back once a row is released.
- **Fix:** none planned; keep the release order in `docs/operations/before-release.md`.

### TD-289: A repost into an earlier year takes a CHG number out of issue order
**Status**: Accepted (MUT-444, 2026-10-29; ADR-217 §1)
- **What:** a correction reposts a charge on its original posting date, so a charge first posted in December 2025 and corrected in 2026 takes the next CHG-2025 number. Numbers stay gap-free per year, but the 2025 sequence then holds a number issued in 2026.
- **Why it's acceptable:** numbers are per posting year by design (ADR-217); the statement sorts by date, and the audit records when it was issued.
- **Fix:** if an accountant needs issue order, add an `issuedAt` column to the statement line.

### TD-290: A billed line's trigger can't be corrected yet
**Status**: Open (MUT-444, 2026-10-29; Basel's D2 answer)
- **What:** `/correct` refuses a change to a posted line's trigger, or the removal of a posted line (422 `POSTED_INSTALLMENT_CHANGED`). A fee billed "on signing" that should have waited for "on judgment" still needs a manual path.
- **Fix:** the follow-up ticket for posted-line trigger fixes (un-billing a line: credit it and leave the new line unposted).

### TD-284: The plain reverse route still takes a free-text reason only
**Status**: Accepted (MUT-443, 2026-10-28; ADR-225 D8)
- **What:** `POST /v1/payments/{id}/reverse` stores `reversalReason` text and never a `reversalReasonCode`; only a correction (`POST /v1/payments/{id}/correct`) sets the code. A statement's PAYMENT_REVERSAL line from a plain reversal has `reasonCode: null`.
- **Why it's acceptable:** the ticket scopes the code to the correction; a plain reversal (a bounced cheque) has no list of reasons agreed with Malafat yet.
- **Fix:** take an optional `reasonCode` on reverse too, stored the same way, when Malafat asks for it.

### TD-286: A reversed payment can be replaced twice through the two-call path
**Status**: Accepted (MUT-443 pre-landing review, 2026-10-28; existed before MUT-443)
- **What:** after a correction (or a reverse plus a record), `POST /v1/payments` with `replacesPaymentId` naming the same reversed original is still accepted; it only loses the ADR-086 floor exemption. Two POSTED payments then replace one, and `findReplacedBy` / `replacedByPaymentId` / the 409 `PAYMENT_NOT_POSTED` recovery details name one of them arbitrarily.
- **Why it's acceptable:** the create route allows it deliberately today ("the one correction, not a standing licence"), e.g. one wrong payment split into two right ones; Malafat's one-step correction never sends it.
- **Fix:** if a split is not wanted, refuse 422 when `findReplacedBy` already returns a payment, or make `replacedBy` a list.

### TD-285: A correction's stale state can answer 422 before it answers 409
**Status**: Accepted (MUT-443, 2026-10-28; ADR-225)
- **What:** `correct` recomposes the plan before checking the token, as `POST /v1/payments` does. When what moved since the preview makes the allocations invalid (another payment took the receivable), the answer is the allocation's 422 (e.g. `ALLOCATION_EXCEEDS_OUTSTANDING`) rather than 409 `PREVIEW_STALE`.
- **Why it's acceptable:** both mean "preview again", the 422 names the receivable, and it matches the create and allocate routes.
- **Fix:** if Malafat needs one answer, check the token against a pool read before validation and answer 409 first, in all three routes together.

### TD-283: A legacy-revision contingency proposal reads FIXED after a rolling deploy
**Status**: Accepted (MUT-479, 2026-10-28; ADR-224)
- **What:** `fee_proposals.agreementType` defaults to FIXED. A contingency proposal an old revision creates while MUT-479's revision rolls out gets FIXED, because the backfill ran before it.
- **Why it's acceptable:** the legacy approve still decides the agreement from the contingency columns, so the agreement is right; only `agreementType` on reads and summaries is wrong, and only for that window. `docs/operations/before-release.md` says to re-run the backfill after the roll.
- **Fix:** none needed once the release has rolled and the backfill re-run.

### TD-282: A proposal's stored draft can't be edited in place
**Status**: Accepted (MUT-479, 2026-10-28; ADR-224 D6)
- **What:** no `PATCH /v1/fee-proposals/{id}`. Changing an open proposal's draft is withdraw-and-repropose, or an edit at approval (the approve body is the agreement made).
- **Why it's acceptable:** the ticket asks for a stored draft that "Client agreed" reopens; nothing needs in-place edits yet.
- **Fix:** if MAL-1414 asks for it, add `PATCH` with `If-Match`, composing the new draft on proposedOn as create does.

### TD-281: A null from postInstallment still means three things
**Status**: Accepted (MUT-480, 2026-10-28; ADR-222)
- **What:** `postInstallment` returns null for "no such line", "voided under us" and (since MUT-480) "changed under us, claim lost". The manual trigger tells them apart by re-reading the line and its agreement; the lazy poster just skips.
- **Why it's acceptable:** the answers are right (404, `INSTALLMENT_VOIDED` / `AGREEMENT_CANCELLED`, `VERSION_MISMATCH`), and a typed result would change a return type about 30 callers and tests read.
- **Fix:** when `postInstallment` is next touched, return `{ kind: 'posted' | 'already_posted' | 'voided' | 'raced' | 'not_found' }` and drop the trigger's re-read.

### TD-280: The read-pending partial index is built non-concurrently
**Status**: Open (MUT-441, 2026-10-28; ADR-220)
- **What:** migration `20261028090000_mut441_receipt_reading` creates `expense_receipts_read_pending_idx` with a plain `CREATE INDEX`, which locks `expense_receipts` against writes while it builds.
- **Why it's acceptable:** the table is small today, so the build takes moments; Prisma runs each migration in a transaction, where `CONCURRENTLY` isn't allowed.
- **Fix:** if `expense_receipts` grows large before this migration is applied in production, move the index into its own migration that runs `CREATE INDEX CONCURRENTLY` outside a transaction.

### TD-279: A cold read can spend an attempt on the client's 35 s timeout
**Status**: Accepted (MUT-441, 2026-10-28; ADR-220)
- **What:** with `ocr_min_instances = 0`, the first read after scale-to-zero waits for `receipt-ocr` to start and load its models; if that plus the read passes the API client's 35 s timeout, the read answers `timeout` and uses one of its 3 attempts.
- **Why it's acceptable:** a cold start is estimated at 12–18 s with `startup_cpu_boost` (TD-278), well inside the timeout; the next attempt finds the instance warm, and the person can always type the fields.
- **Fix:** set `ocr_min_instances = 1` (about $50–70 a month), or don't count a timeout against the attempts when the sidecar was cold.

### TD-278: Server receipt reading's speed and cold start are unmeasured on Cloud Run
**Status**: Open (MUT-441, 2026-10-28; ADR-220)
- **What:** AC6's warm p95 (about 1.1–1.35 s) and the cold start (1.5 s to ready) were measured on a shared Mac, not on `receipt-ocr`'s 4 vCPU / 4 GiB Cloud Run instances. The plan's cold-start estimate (12–18 s with `startup_cpu_boost`) and the cost per 1,000 reads (`.claude/designs/mut-441-bench.md`) are estimates until then.
- **Why it's acceptable:** the service ships dark, and its first production apply waits for MUT-487 (D6).
- **Fix:** after MUT-487, measure warm p50/p95 from the sidecar's `totalMs` logs and the first read after scale-to-zero; try `OCR_THREADS=4`; quote the matching cost row; set `min_instances = 1` if pilots complain about the wait (R4).

### TD-277: The receipt extractor's rule weights are untuned on real receipts; the Hebrew bar is provisional
**Status**: Open (MUT-441, 2026-10-28; ADR-220)
- **What:** `server/src/receipts/extract/**` was tuned on the 50 synthetic MUT-253 fixtures only (Hebrew photos n=12). `~/Work/Barmajiyat/Mutaba3a/receipt-bench/` has no real receipts yet, so AC1's Hebrew result, the 0.6 field threshold and the keyword and arithmetic weights are unproven on real paper.
- **Why it's acceptable:** wrong-and-confident is 0 on the set, and a field below the threshold stays empty for the person to type.
- **Fix:** drop real receipts in `receipt-bench/`, run `server/ocr/bench/run.py`, correct `manifest.draft.json`, re-score (`--rescore`) and tune with tests first.

### TD-276: The receipts gallery doesn't poll; a card says "Reading…" until the list refetches
**Status**: Open (MUT-441, 2026-10-28; ADR-220)
- **What:** only the review page polls (`useReceipt`, 3 s, at most 2 minutes). A gallery card's "Reading…" stays until the list is refetched (focus, a new upload, or the review page seeing the read finish).
- **Why it's acceptable:** the card is a hint; opening it shows the current state and fills the form.
- **Fix:** poll the list while any loaded item is `pending` (same 3 s / 2 minute bounds), or invalidate it from the review page's poll only.

### TD-275: A client adding a field over a server read takes over the suggestion's readerVersion
**Status**: Open (MUT-441, 2026-10-28; ADR-220 R7)
- **What:** `readerVersion` belongs to the whole `ReceiptSuggestion`. When approve, file or `PATCH …/suggestion` fills a field the server's read left absent (fill-absent both ways), the stored version becomes the client's, though most fields came from `server-ocr-*`. Each field keeps its own `source`, but edit-rate reports that group by `readerVersion` would count those receipts under the client's reader.
- **Why it's acceptable:** no client reader writes suggestions in production yet (MUT-256 and MUT-304 are decided after this ships, D7), and the fields' `source` keeps the truth.
- **Fix:** a per-field `readerVersion`, or keep the first reader's version and add `alsoReadBy`, before a device reader ships beside the server.

### TD-273: The project summary leaves out a matter's Owed in another currency
**Status**: Open (MUT-488, 2026-10-27, ADR-218)
- **What:** `GET /v1/summaries/projects/{id}` and the customer summary's project rows count only receivables in the project's currency. A USD Owed on an ILS matter shows in the customer's USD block but on no project row, and the matter's status ignores it.
- **Why it's acceptable:** only an Owed can differ from its matter's currency, and the customer summary, the organization summary and the statement all show it in its own currency.
- **Fix:** if people need it on the matter, add an additive `otherCurrencies: [{currency, outstanding, overdue, dueToday, notYetDue}]` to the project wire, and decide whether it moves the matter's status.

### TD-270: Enabling a firm request checks it is pending, then switches, in two steps
- **Where:** `server/src/operator/actions/firms.ts` `enableRequest` (MUT-462, ADR-216).
- **What:** the console's Enable reads the organization (pending?) and then calls `setFirm`. A decline that lands between the two (the CLI, another tab) is followed by an enable anyway.
- **Why it's small:** both are the operator's own actions, seconds apart, and the result is a legal state (firm on, audited). Fix by letting `setFirm` take a "only while requested" condition under its row lock.
- **Added:** 2026-10-27.

### TD-272: A database trigger numbers receivables the previous API revision inserts
**Status**: Open (MUT-478, 2026-10-27; ADR-217)
- **What:** migration `20261027160000_mut478_receivable_numbers` adds `receivables_assign_number`, a BEFORE INSERT trigger that numbers a receivable inserted without a number from `receivable_counters`. It exists only so the revision still serving during the roll (which knows nothing of numbers) can keep inserting under the new NOT NULL. The new revision always sends a number, so the trigger stands down.
- **Why it's acceptable:** both paths take the same counter row under its lock, so numbers stay gap-free and unique; the migration test proves an old-shape insert gets the next number.
- **Fix:** once the release that ships MUT-478 has fully rolled, a migration drops the trigger and its function (`DROP TRIGGER receivables_assign_number ON receivables; DROP FUNCTION receivables_assign_number();`).

### TD-271: The customer statement recomputes the whole ledger on every page
**Status**: Open (MUT-478, 2026-10-27; ADR-217)
- **What:** `GET /v1/customers/{id}/statement` reads all of a customer's rows in one currency and orders them in memory on every request, so each page costs the whole ledger.
- **Why it's acceptable:** the customer summary already loads the same rows; 1,000 lines is a few queries and well under a second. A law firm's client rarely passes a few hundred lines.
- **Fix:** when one customer passes ~20k lines, compute the running balance with SQL window functions on Postgres (keep the JavaScript builder for local mode), or cache the period's opening balance per (customer, currency, from).

### TD-269: The operator's account page can't say when an account was disabled
**Status**: Open (MUT-461, 2026-10-27)
- **What:** design 5A's banner reads "Disabled ‹date›", but no column records when an account was disabled (`users.status` only; `updatedAt` moves on any change). The banner says "This account is disabled" with no date.
- **Why it's acceptable:** the operator acts on the state, not its date; the audit trail (`user.disabled`, per profile) has the time for anyone who needs it.
- **Fix:** a `users.disabledAt` column set by `setStatus`, or read the latest `user.disabled` audit row in the account view.

### TD-268: The operator step-up asks the server for its challenge after the tap (iOS Safari gesture window)
**Status**: Open (MUT-460, 2026-10-27; pre-merge review, Basel's choice: ship as is, check on a real iPhone after deploy)
- **What:** "Approve with passkey" fetches `/v1/operator/step-up/options`, then calls `navigator.credentials.get`. WebKit keeps a tap's activation only briefly; a slow answer (a Cloud Run cold start) can let it lapse, and Safari then refuses with NotAllowedError, which the portal treats as a cancel (no message). The passkey sign-in button (MUT-115) has the same shape.
- **Why it's acceptable:** same pattern as the live passkey sign-in; a second tap works once the server is warm; one operator.
- **Fix:** if the iPhone check shows it, fetch the options when a stale confirm opens (single use, 5 minutes) so the tap goes straight to the sheet; same for the sign-in button.

### TD-267: OperatorConfirm duplicates InPlaceConfirm
**Status**: Resolved (MUT-461, 2026-10-27): `InPlaceConfirm` gained `variant`, a ReactNode message, a slot, `appearance="row"`, `keepLabelWhileLoading` and `cancelWhileBusy`; `OperatorConfirm` is a thin wrapper over it. (Opened MUT-460, 2026-10-27; pre-merge review, Basel's choice: fold in with MUT-461.)
- **What:** `src/hosted/operator/OperatorStepUp.tsx` `OperatorConfirm` repeats `src/hosted/components/InPlaceConfirm.tsx` (Cancel focused, Escape cancels, `role="group"`), adding a rich message, an error slot, primary/danger and a busy label; `SignupRow.cancel` repeats `useConfirmStep`'s focus return.
- **Why it's acceptable:** changing the shared confirm on the release's critical path risked the expense and conversion drawers' delete confirms.
- **Fix:** MUT-461 extends `InPlaceConfirm` (variant, ReactNode message, children/error slot, keepLabelWhileLoading) and builds `OperatorConfirm` on it.

### TD-266: An operator can't add or remove a passkey from the phone, or from a password-only portal session
**Status**: Open (MUT-459, 2026-10-27; pre-merge review, Basel's choice: the portal now, the phone later)
- **What:** for an operator, adding, renaming or removing a passkey needs a passkey step-up (ADR-212 D7, review findings 2 and A).
  - **Portal:** says so ("confirm with one of your passkeys first") instead of asking for the password. It offers no one-tap step-up yet.
  - **Phone:** gets 403 `RECENT_SIGN_IN_REQUIRED {method:'passkey'}` and shows its password form. The phone can't step up, because `/v1/operator` refuses device sessions.
  - **Removing the last passkey:** answers 409 `OPERATOR_NEEDS_PASSKEY`, and the drawer shows only its generic "couldn't remove".
- **Why it's acceptable:** only operators (Basel) are affected. They manage passkeys on the portal right after a passkey sign-in.
- **Fix:**
  - MUT-460's step-up sheet adds a one-tap step-up to the Passkeys drawer, and gives the 409 its own copy.
  - The phone shows "manage passkeys on the portal" for `method: 'passkey'`.

### TD-265: Two portal deletes still ask with `window.confirm`
**Status**: Resolved 2026-10-27 (`InPlaceConfirm`, MUT-417 follow-ups)
**Ticket**: MUT-417 (follow-up)
**Added**: 2026-10-27
**Priority**: Low
**Impact**: `ExpenseDrawer.tsx` (Delete asks a bare "Delete") and `ConversionDrawer.tsx` (Delete asks `hosted.conversions.drawer.deleteConfirm`) use the browser's dialog. It can't be styled, isn't in the reader's language chrome, and goes against DESIGN.md's destructive-confirm rule (MUT-115 DR7). The expense one also doesn't say what will be deleted.
**Fix**: turn the footer's Delete into the in-place confirm (`.hp-confirm`, as in `GroupDrawer.tsx`): a sentence naming the record and its amount, Cancel focused, Delete in `variant="danger"`, Escape cancels first. Add a QA spec for each.

### TD-264: The Reports verdict aggregates every included profile in memory on each request
**Status**: Open
**Ticket**: MUT-447
**Added**: 2026-10-26
**Priority**: Low
**Impact**: `GET /v1/summaries/verdict` reads ≈6N+1 times for N profiles (12 months of payments and expenses, open receivables, two earlier-data probes, catch-up posting) and sums in memory, like TD-237. Fine at pilot volumes (N ≤ 6, hundreds of rows a year per profile).
**Fix**: when a profile passes ~10k rows a year or the route's p95 (measured with posting on) passes 500 ms, push the monthly sums into SQL (GROUP BY month, currency) or cache per (profile, month). Profiles are read 3 at a time (`VERDICT_PROFILE_CONCURRENCY`), so one request holds at most ~3 pool connections; revisit the cap with the pool size.

### TD-263: `src/types/index.ts` still declares the retired local app's record types
**Status**: Resolved (2026-10-27, MUT-445 follow-ups: `Currency` moved to `src/lib/utils.ts`, `MalafatMoment` to `src/lib/malafatSuggestions.ts`, `ReceivableLike` became its own shape in `src/lib/dates.ts`; the unused mock factories in `src/test/utils.tsx` went with the file)
**Ticket**: MUT-445
**Added**: 2026-10-26
**Priority**: Low
**Impact**: the local app's entity types (settings, profiles, documents, FX rates, …) stay in `src/types/index.ts`; a few are still read (`Currency`, `MalafatMoment`), most by nothing. Unused exports don't fail lint or typecheck, so they read as live.
**Fix**: move what the portal, the landing and `src/lib` still import into the modules that use them, and delete the rest.

### TD-262: The portal's carry-over receiver still accepts the retired free web app as a source
**Status**: Resolved (2026-10-27, MUT-445 follow-ups: no build accepts the old landing origin; `?from=web` goes to the file picker; a backup file saved from the free app still restores)
**Ticket**: MUT-445 (ADR-203)
**Added**: 2026-10-26
**Priority**: Low
**Impact**: `carryOverBuild` still gives the portal the old landing origin as `sources.web`, and the receiver still answers it, though nothing sends from there since the free web app was retired. A records file saved from that app still restores through `/carry-over/receive` and Your data › Restore, which is the path to keep.
**Fix**: drop the `web` source from `carryOverBuild`, `src/lib/carryOver/protocol.ts` and the receiver, keeping the file path; then the `mutaba3a.netlify.app` reservation TD-231 asks for can end with the run.app portal's.

### TD-255: CIMD client registration has no live end-to-end test
**Status**: Open
**Ticket**: MUT-434 (OV6)
**Added**: 2026-10-25
**Priority**: Low
**Impact**: the guarded fetch refuses loopback and plain-http metadata URLs by design, so the live QA app can't serve a test document; CIMD is proven by `oauth/__tests__/trust.test.ts` (every rejection path, injected DNS/request) and the route suite (injected fetcher), not against a real client.
**Fix**: during the `portal-selfservice.connect.real-clients` hand check, note whether Claude.ai used CIMD; if a hosted test document becomes worth it, publish one on an https host and add a live case.

### TD-254: Recovery, operator password rotation and setup-link locks don't disconnect agents
**Status**: Resolved 2026-10-25 (MUT-434 review fixes): setup-link `issue` with a lock (operator `rotate:password --lock`) and every `redeem` revoke grants (`password_changed`, one SYSTEM audit row per profile, only when a grant was live) in their own transaction, memory + Prisma. `users.setPassword` has no non-test caller. A brand-new account's setup link has no grants, so it writes nothing.
**Ticket**: MUT-434 (D11 covers the person's own password change only)
**Added**: 2026-10-25
**Priority**: Medium
**Impact**: `users.setPassword` (operator `rotate:password`), setup-link `issue` with a lock and `redeem` (recovery) revoke sessions but leave OAuth grants live, so an agent connected by someone who knew the old password survives a recovery.
**Fix**: revoke grants (`password_changed`, audited) in those three store transactions, as `changePassword` does; decide with Basel whether the setup link for a brand-new account counts.

### TD-261: Unfinished receipt uploads are never swept
**Status**: Open
**Ticket**: MUT-436 (review)
**Added**: 2026-10-26
**Priority**: Medium
**Impact**: a PENDING_UPLOAD receipt whose bytes never arrive keeps its row (and any partial object) forever; the bucket lifecycle only aborts multipart uploads. An agent's starts are capped (20 pending per profile per day, the per-person budget), but the session's MUT-44 expense route still has no start budget.
**Fix**: a nightly job that soft-deletes PENDING_UPLOAD receipts older than a day and removes their objects; apply `assertUploadBudget` to the session's expense route too (a behaviour change: decide with the phone, which retries uploads).

### TD-260: Receipts can't sit on an inbox entry
**Status**: Open
**Ticket**: MUT-436
**Added**: 2026-10-26
**Priority**: Low
**Impact**: an agent that adds a receipt's amount to the inbox can't attach the file there; it has to file the expense to a profile first (the tool description says so).
**Fix**: inbox attachments (a receipt on an InboxEntry, moved onto the expense at filing), if inbox-first agent flows need it.
**Update (MUT-437)**: an agent now files the entry first (`file_inbox_entry`), then attaches to the expense it returns; inbox attachments are still not needed for the agent flow.

### TD-259: A Claude.ai chat can record expenses but not upload receipt files
**Status**: Open
**Ticket**: MUT-436 (P2)
**Added**: 2026-10-26
**Priority**: Low
**Impact**: the receipt tools return a signed PUT URL; a client with no way to make HTTP requests (a Claude.ai chat) can't send the bytes, so the person attaches the file in MTB3A. Claude Code and other HTTP-capable clients upload directly.
**Fix**: revisit if MCP gains a client-to-server file transfer primitive.

### TD-258: The inbox part of `find_similar_expenses` is a capped scan
**Status**: Resolved (2026-10-26, MUT-437: `inboxEntries.listMatchCandidates` filtered by window, currency, amount and kind, index `(userId, occurredOn)`)
**Ticket**: MUT-435 (review D6) — fix with MUT-437
**Added**: 2026-10-26
**Priority**: Low
**Impact**: `inboxEntries.list` has no date, currency or kind filter, so the look-alike search reads the person's newest 200 inbox entries and filters them in JS; an older matching capture past that is missed (the result says `truncated: true`).
**Fix**: an `inboxEntries` candidate query filtered by `occurredOn` window, currency and kind (memory + Prisma, index on `(userId, occurredOn)`), allow-listed for agents, when MUT-437's matching needs it.

### TD-257: `list_vendors` is a typeahead, not a vendor list
**Status**: Open
**Ticket**: MUT-435
**Added**: 2026-10-26
**Priority**: Low
**Impact**: an agent can only find vendors by part of a name (`vendors.search`, at most 25); it can't list every saved vendor of a profile.
**Fix**: add a paged `vendors.list` to the store (and the allow-list) if an agent flow needs the whole list.

### TD-256: `find_similar_expenses` filters the amount in memory
**Status**: Open
**Ticket**: MUT-435 (ADR-200)
**Added**: 2026-10-26
**Priority**: Low
**Impact**: `ExpenseFilter` has no amount, so the tool reads a profile's whole ±3-day window in one currency (at most 200 rows, then `truncated: true`) and keeps the equal amounts in JS. Fine at freelancer volumes; a profile with hundreds of same-currency expenses in a week would be cut.
**Fix**: an `amountMinor` filter on `expenses.list` (memory + Prisma, uses the `(organizationId, occurredOn)` index), when a profile gets near the cap.

### TD-253: The OAuth endpoints' rate limits are per Cloud Run instance
**Status**: Open
**Ticket**: MUT-434 (AC5)
**Added**: 2026-10-25
**Priority**: Low
**Impact**: `/oauth/register|authorize|token|revoke` and `/mcp` use `SlidingWindowRateLimiter`, like sign-in, so each instance counts on its own; with N instances an address gets N times the budget.
**Fix**: a shared limiter (Postgres or Redis) for every auth surface at once, when instance counts grow.

### TD-252: The phone's bottom bar stepping aside for the keyboard is proven in Chromium, not on an iPhone
**Status**: Open
**Ticket**: MUT-426 (eng C1/D9)
**Added**: 2026-10-25
**Priority**: Low (the rule is plain CSS; the risk is iOS Safari's own fixed-bar bugs)
**Impact**: `.hp-chrome-bar` hides while a page field has focus (`.hp-shell:has(.hp-page :is(input, textarea, select):focus)`), so iOS can't strand the pill over the keyboard (WebKit 202120/230225, Apple forums 800154). `portal.shell.floating-chrome` checks it at 375 px in Chromium; nobody has typed on a real iPhone yet.
**Fix**: Basel or a tester types in Clients' search on an iPhone (iOS 26) and checks the pill is gone while typing and back, in place, after the keyboard closes. Record the result in `qa/features/portal/shell.yaml`.

### TD-251: Phone builds from before MUT-262 keep their token through a password change
**Status**: Open
**Ticket**: MUT-262 (ADR-194 D1); closes with MUT-293's minimum build
**Added**: 2026-10-25
**Priority**: Low
**Impact**: device rotation is opt-in (`rotateToken: true`), so a MUT-238 build that changes the password keeps its session and token, the gap TD-158 described, until the person updates the app. Portal sessions and rotating phone builds are covered.
**Fix**: raise the iOS/Android minimum build (MUT-293, `server/src/auth/minimum-build.ts`) past the first rotating build; then the server may rotate every device change and drop the opt-in.

### TD-249: Five landing QA specs fail on main, outside Get it
**Status**: Open
**Ticket**: none yet (found 2026-10-25 during the Get it redesign)
**Added**: 2026-10-25
**Priority**: Medium
**Impact**: Run against this checkout's dev server, `web.landing.375` (EN 375: "wordmark clipped: 105px in 90px" in the bar), `web.landing.phone` (EN and AR: `Cannot read properties of undefined (reading 'platform')` in the spec's store-link setup) and `web.brand.link-hover` landing cases (light and dark: `a.hero-cta-alt` now matches 3 links, strict mode) fail. None touch Get it; all other landing specs pass.
**Fix**: shrink or let the bar's MTB3A wordmark breathe at 375 EN; update the phone spec to the current `MOBILE_APP_LINKS` shape; scope the hover spec's hero alt link (`.first()` or by name).

### TD-250: Portal receipt thumbnails are the full-size originals
**Status**: Open
**Ticket**: MUT-260 (D5)
**Added**: 2026-10-25
**Priority**: Low
**Impact**: Each image card in Expenses › Receipts loads the receipt's original (a phone photo, often 2–4 MB) once it scrolls into view. Lazy loading and the 24-card page keep it bounded, but a slow connection pays for full photos to draw 160px tiles.
**Fix**: server-side thumbnails (a small JPEG made at complete time, its own signed URL), used by the gallery; the review page keeps the original.

### TD-248: The portal mirrors the passkey suggestion's numbers for its optimistic hide
**Status**: Accepted
**Ticket**: MUT-370 (D3)
**Added**: 2026-10-25
**Priority**: Low
**Impact**: `src/hosted/data/passkeyPrompt.ts` repeats 3 offers / 30 days from `server/src/auth/passkey-prompt.ts` so Not now hides the card before the server answers. If the server's numbers change and the portal's don't, the optimistic value is wrong for one round trip; the server's answer replaces it.
**Fix**: none needed unless the numbers change; then change both, or drop the optimistic count.

### TD-247: No analytics on the passkey suggestion
**Status**: Accepted
**Ticket**: MUT-370 (D8)
**Added**: 2026-10-25
**Priority**: Low
**Impact**: There are no `passkey_prompt_*` events, so PostHog can't show the suggestion's funnel. The server has the answer: `users.passkeyPrompt.notNowCount` and the `passkeys` table (which person added one, and when).
**Fix**: if Basel wants the funnel in PostHog, add `passkey_prompt_{shown,accepted,dismissed}` to the analytics contract (bump, Flutter fixture) on both clients.

### TD-246: The passkey sign-in challenge writes a row per request
**Status**: Accepted
**Ticket**: MUT-115 (D5)
**Added**: 2026-10-25
**Priority**: Low
**Impact**: `POST /v1/passkey-challenges` is public and stores a 5-minute challenge row; the sign-in page re-arms autofill every 4.5 minutes while open. Bounded by the sign-in IP limiter (20/min per address) and the hourly prune.
**Fix**: if abuse shows, a stateless signed challenge plus a short replay cache (TD-017's shared store).

### TD-245: The AAGUID provider list is a hand-written seed
**Status**: Accepted (Basel, 2026-10-28: the seed list is fine as it is; refresh it with the command below when a missing provider shows up)
**Ticket**: MUT-115 (DR8)
**Added**: 2026-10-25
**Priority**: Low
**Impact**: `server/src/auth/passkey-providers.json` names 14 well-known providers; any other authenticator is named from the browser ("Chrome on Mac") or "iPhone". The build fetched nothing from the network.
**Fix**: `npm --prefix server run passkey-providers:update -- --commit <sha of passkeydeveloper/passkey-authenticator-aaguids>`, review, commit.

### TD-244: The passkey mark is a drawn stand-in, not the FIDO Alliance symbol
**Status**: Accepted (Basel, 2026-10-28: the drawn mark stays; no FIDO symbol needed)
**Ticket**: MUT-115 (DR9)
**Added**: 2026-10-25
**Priority**: Low
**Impact**: `PasskeyIcon` (`src/hosted/components/Icons.tsx`) is a person-and-key glyph in currentColor. DR9 asked for the official symbol with its usage terms in `docs/brand/README.md`.
**Fix**: Basel downloads the FIDO passkey icon and confirms its terms; swap the path and record it in the brand README (the iOS half uses the same asset).

### TD-243: No operator passkey tools
**Status**: Accepted
**Ticket**: MUT-115
**Added**: 2026-10-25
**Priority**: Low
**Impact**: The operator can't list or remove a person's passkeys. An operator `--lock` nulls the password hash, and passkey sessions are bound to it (D6), so a locked account can't sign in with a passkey either.
**Fix**: an admin route if support needs it.

### TD-242: No mail when a passkey is added
**Status**: Open
**Ticket**: MUT-414 (blocked by MUT-359's go-live)
**Added**: 2026-10-25
**Priority**: Medium
**Impact**: Someone with a stolen session under 10 minutes old (or the password) can add a passkey without the person being told.
**Fix**: plug the `passkey-added` mail into `PasskeyEvents.added` (`server/src/routes/passkeys.ts`, passed as `createApp({ passkeyEvents })`); it runs after the commit and can't change the answer.

### TD-241: Reports' activity summary aggregates in memory
**Status**: Accepted (for now)
**Ticket**: MUT-175 (plan §4.2, eng review F2; the plan called it TD-221 before that number was taken)
**Added**: 2026-10-24
**Priority**: Low (no production row counts measured; a heavy year is ~2–5k rows)
**Impact**: `GET /v1/summaries/activity` reads a profile's POSTED payments and expenses for up to 13 months through `listAll` and sums them in `summarizeActivity`, like `/v1/summaries/organization`. A profile with ~10k+ rows a year would make every Reports open and step slow.
**Fix**: move the sums to SQL (`GROUP BY` currency and day or month on the existing `[organizationId, receivedOn…]` / `[organizationId, occurredOn…]` indexes) behind the same response, keeping `summarizeActivity` as the memory store's path.
### TD-240: The hard delete scans `audit_events` and `idempotency_keys` as text, once per person
**Status**: Accepted (pilot volume)
**Ticket**: MUT-333 (R24)
**Added**: 2026-10-24
**Priority**: Low
**Impact**: To clear audit details and stored replays that name the person (R3), the purge runs `metadata::text LIKE` and `"responseBody"::text LIKE` over the whole tables inside its 120 s transaction, which holds the user and billing locks. Fine at today's size; slow once `audit_events` is large.
**Fix**: Scope the scans to the profiles the person belonged to, or do one scan per run for every purged id.

### TD-237: Co-owners get no notice when a closing partner's subscription covered their shared profile
**Status**: Open
**Ticket**: MUT-333 (R11)
**Added**: 2026-10-24
**Priority**: Medium (only shared Business profiles, a pilot-path feature)
**Impact**: Coverage follows the creator (`profileOwnerOf`, TD-193). When the creator closes, close sets their subscription to end at the period end; the co-owners keep working until then, and after the hard delete the profile passes to one of them (ADR-188 §5), whose own plan then decides. Nobody tells the co-owners during the grace, so the profile can turn read-only or locked for them with no warning. The drawer only warns the closer.
**Fix**: Mail the co-owners at close (a new template) and/or say it on the shared profile's banner; settle with TD-193's co-owner coverage.

### TD-238: Email suppressions keep a deleted person's address
**Status**: Accepted (pending Basel, D9)
**Ticket**: MUT-333
**Added**: 2026-10-24
**Priority**: Low
**Impact**: `email_suppressions` holds the address of a hard bounce or a complaint in plain text, and the purge keeps it, so a complainer is never mailed again even if someone else types their address. AC4's literal "no row for the user" is read as rows of the account; the catalog scan exempts the table.
**Fix**: Store a digest instead of the address (the mailer looks it up by the normalized address, so a digest works), then delete nothing.

### TD-239: `profile-rows.sh purge-user` duplicates part of the hourly purge
**Status**: Open
**Ticket**: MUT-333
**Added**: 2026-10-24
**Priority**: Low
**Impact**: The operator's script still deletes an account and its profiles by hand, with its own catalog-driven SQL, but without MUT-333's transfer of shared profiles, audit scrub, SIGNUP-link rule or Stripe step. Two implementations can drift.
**Fix**: Make `purge-user` close the account through the admin API and run `accounts:purge` for it, or retire it once the hourly purge has run for a release.

### TD-235: Eight landing and legal release-QA flows still test the retired /hosted page and free tier
**Status**: Open
**Ticket**: found by MUT-369's qa-reconcile (not caused by it)
**Added**: 2026-10-24
**Priority**: Medium (the landing's release-QA can't go green)
**Impact**: Since the hosted-only landing rewrite (7914685a), `web.landing.hosted`, `hosted-375`, `hosted-slash`, `get-it-paid` and `phone` read copy keys that no longer exist (`landing.getIt.paid`, `landing.hostedOffer.*`) or a /hosted page that now redirects; `web.landing.malafat` fails axe `link-in-text-block` on the request form's notice links; `web.landing.375` finds the wordmark clipped at 375 px; `web.legal.terms-manifest` reads JSON the dev server answers with HTML. The causes predate MUT-369: the missing keys and the /hosted redirect are on main, and the other three touch code MUT-369 didn't change (checked by reading, not by a run on main).
**Fix**: Rewrite or retire those flows against the hosted-only page (and fix the notice links' underline and the 375 wordmark), or mark the retired features removed in `qa/features/web/landing.yaml`.

### TD-233: The landing's "Create an account" isn't counted
**Status**: Open
**Ticket**: MUT-369 (D7)
**Added**: 2026-10-24
**Priority**: Low (until GA; then it is the funnel's first step)
**Impact**: `ctaForHref` counts store, web-app, /hosted and Malafat links only; the portal signup link (like Sign in) is uncounted, so GA can't see how many visitors press it.
**Fix**: Add a `signup` value to `landing_cta_clicked.cta` (events contract minor bump, copy to the Flutter fixture per TD-218) and match the portal origin's `/signup` in `ctaForHref`.

### TD-234: The privacy policy doesn't name Stripe
**Status**: Resolved (checked 2026-10-28): the live policy names Stripe as the payment processor (`landing.privacyPolicy.*`), shipped before Stripe went live on 2026-10-25
**Ticket**: MUT-369 (D13); billing MUT-362/418
**Added**: 2026-10-24
**Priority**: High before the first live charge
**Impact**: Self-service billing sends card and billing details to Stripe (Checkout, Customer Portal, Tax), but the policy names no payment processor.
**Fix**: Basel drafts or approves a Stripe paragraph (what Stripe receives, where, under which terms) and it ships with the release that turns Stripe live.
### TD-227: CSV-imported JOD amounts can't be told apart, so the carry-over only warns
**Status**: Open
**Ticket**: MUT-291 (plan §3.3, TD-112)
**Added**: 2026-10-24
**Priority**: Low (JOD only, CSV imports only)
**Impact**: The free app's CSV import stored JOD income and expenses as `parseFloat × 100`, 10× too small (TD-112), and nothing on the row marks a CSV import. The carry-over carries them as they are and shows one warning with the count.
**Fix**: None possible from the data. A person who knows can correct them after the carry-over.

### TD-228: After a carry-over, the old web app still accepts edits
**Status**: Open
**Ticket**: MUT-291 (D1)
**Added**: 2026-10-24
**Priority**: Low (the banner says changes won't follow; MUT-292 retires the app)
**Impact**: Someone who carries over and keeps using the old app (D1 allows it) makes records that only reach the new address if they carry over again, which replaces what's there.
**Fix**: MUT-292 retires the app at least 90 days after the bridge ships.

### TD-229: The carry-over QA app can reload a page once on a cold dependency cache
**Status**: Open
**Ticket**: MUT-291 (QA)
**Added**: 2026-10-24
**Priority**: Low (QA only; a retry passes)
**Impact**: Each of the three dev servers has its own Vite cache (qa/support/qa.vite.ts, every QA dev server since MUT-440), but a cold cache still optimises lazily imported dependencies on first use and reloads the page once. The project's Playwright warm-up is off, so a first run in a fresh QA worktree can need its retry.
**Fix**: Pre-bundle the lazy local chunk's dependencies (`optimizeDeps.include`) in the carry-over wrapper, or turn the warm-up on for this app.

### TD-230: The totals gate checks only the rows the mapper carried
**Status**: Open
**Ticket**: MUT-291 (E4, /qa-reconcile review); fix in MUT-428
**Added**: 2026-10-24
**Priority**: Medium (no silent loss: every dropped row is listed by kind and count, but not by amount)
**Impact**: E4 proves the replay made exactly what the mapper sent. Rows the mapper or the rules left out are listed under Not carried with a count, never with an amount. Examples: a currency MTB3A doesn't support, a business over the cap, an archived entry, a settle the date floor refused. Someone can't see that, say, ₪1,200 of what was paid didn't come.
**Fix**: Show the free app's own totals for every live row next to the carried ones, with the difference per currency.

### TD-231: The receivers trust the two legacy origins with no end date
**Status**: Open
**Ticket**: MUT-291 (security review), MUT-292
**Added**: 2026-10-24
**Priority**: Low while `mutaba3a.netlify.app` stays ours
**Impact**: Every portal build at stage `live` or `redirect` accepts a carry-over from the run.app host. (Since 2026-10-27, TD-262, no build trusts `mutaba3a.netlify.app`; builds before that, already in browsers' caches, still do.) If that host were released, anyone holding it could post a crafted records file. The person would still see the summary and have to confirm.
**Fix**: Keep the run.app service name for as long as any build trusts it. Give the source a removal point: a stage after `redirect`, or a baked end date.

### TD-232: The old app and the receiver must ship in order
**Status**: Open
**Ticket**: MUT-291 (API-contract review)
**Added**: 2026-10-24
**Priority**: Medium (a wrong order fails every carry-over to the file, it never loses data)
**Impact**: The free app ships on Netlify and the receiver in the API image, so either can be ahead of the other:
- Web before the server: the gate is on and `/carry-over/receive` isn't there, so every carry-over falls back after 10 s.
- A Dexie bump in web before the server: the receiver refuses the backup as too new (`FREE_APP_BACKUP_MAX_VERSION`).
- A protocol v2 on one side only: messages are dropped quietly (exact `v` match).
**Fix**: `docs/operations/before-release.md` carries the order. A web release check that the receiver answers before it builds with the gate on would make it impossible to miss.

### TD-221: The lapse gate reads billing facts on every gated session request
**Status**: Open
**Ticket**: MUT-361 (D1, review R7)
**Added**: 2026-10-24
**Priority**: Low (three indexed queries; person-level routes add the membership read, batched per tick)
**Impact**: Each profile-scoped session request runs one `billing.factsFor`; the phone's inbox count and Recent polls also load the person's memberships and integrations.
**Fix**: Cache a person's entitlements for a few seconds per instance (invalidated by the Stripe webhook and grant writes), or carry them on the session row.

### TD-226: The trial-mail run reads each candidate one at a time
**Status**: Open
**Ticket**: MUT-419
**Added**: 2026-10-24
**Priority**: Low (candidates are only people in days 11–30 of an unpaid trial)
**Impact**: Per person: memberships, organizations, integrations and billing facts (about four small reads), then one send. At a few hundred a day it stays inside the 200 s budget; beyond that the run reports `incomplete` and the rest go the next day.
**Fix**: Batch the reads (one `factsFor` across all candidates) and, if needed, run sends with bounded concurrency.

### TD-223: No alert on the trial-mail job, and a rejected send retries daily
**Status**: Open
**Ticket**: MUT-419 (R2, R12)
**Added**: 2026-10-24
**Priority**: Low
**Impact**: The reconcile's failed attempts page; the trial-mail job's don't (a missed day catches up inside the window). A Resend 4xx for one address is re-claimed by the mailer every day of its window (up to 13 for `ended`), and each logs `mail provider failed`, which `email.tf`'s WARNING alert matches.
**Also (code review, 2026-10-24):** the key `trial:<userId>:<stage>` ignores the trial start, so an operator who restarts a trial (`setTrialStart`) within 30 days of a stage's mail gets no repeat of that stage; a send the mailer recorded UNCERTAIN (a timeout Resend actually accepted) can go out again on the next day's run; under sustained overload the oldest-first order drops the newest trials (the 3-day ending-soon window) first.
**Fix**: Add the job to `monitoring.tf`'s Scheduler alert; treat a `rejected` trial send as final (or suppress the address); put the trial start in the key if trials are ever restarted.

### TD-224: Typo and one-off vendors stay in the typeahead (no vendor page, merge or delete)
**Status**: Open
**Ticket**: MUT-254 (ADR-183, A17)
**Added**: 2026-10-24
**Priority**: Low (suggestions only; saving still matches exactly)
**Impact**: Every typed vendor is saved, so "Supr Deal" next to "Super Deal" both show up as suggestions, and an expense keeps whichever it was saved under.
**Fix**: A vendors page per profile: rename, merge (re-point expenses and names), delete unused.

### TD-225: The vendor typeahead's fuzzy matches only see the 50 most recently used vendors
**Status**: Open
**Ticket**: MUT-254 (ADR-183, A16)
**Added**: 2026-10-24
**Priority**: Low (prefix and contains hits come from SQL across all names)
**Impact**: A near-miss spelling of a vendor not used recently isn't suggested in a profile with more than 50 vendors.
**Fix**: A trigram index (`pg_trgm`) on `vendor_names.nameKey` and a similarity prefilter in SQL.

### TD-222: A write retried with its Idempotency-Key after a lapse is refused, not replayed
**Status**: Open
**Ticket**: MUT-361
**Added**: 2026-10-24
**Priority**: Low (the first answer was already delivered or the write never committed)
**Impact**: The gate refuses at the door, before the idempotency layer, so a retry of a write that succeeded just before the trial ran out answers 402 instead of replaying the stored 201.
**Fix**: Let the gate pass a request whose Idempotency-Key already holds a completed answer, and let the idempotency layer replay it.

### TD-220: "For a business" proves nothing where Stripe has no tax-ID type (outside IL/JO)
**Status**: Open
**Ticket**: MUT-418 (D10, code review)
**Added**: 2026-10-24
**Priority**: Low (consumers may buy everywhere, so a business that gives nothing is billed as a person would be)
**Impact**: Checkout sets `tax_id_collection.required: 'if_supported'` for a business outside `customTaxIdCountries`. Where Stripe has no tax-ID type for the country, `if_supported` asks for nothing, so the invoice carries no business number.
**Fix**: Add the country to `customTaxIdCountries` (our required number field) when a business asks, or show the field to every business where Stripe has no type.

### TD-218: The Flutter repo's copy of the analytics contract is still 2.0.0
**Status**: Open
**Ticket**: MUT-418
**Added**: 2026-10-24
**Priority**: Low (portal-only events)
**Impact**: `docs/analytics/events.json` is 2.1.0 (three portal-only `trial_card_prompt_*` events). The README's rule is to copy it byte-identical to the Flutter repo's `test/fixtures/analytics/events.json` with its sha256 in the same change; this run didn't touch the Flutter repo. Nothing breaks (no phone emitter), but the copies differ.
**Fix**: In the next Flutter change (MUT-364 or earlier), copy the file and its 2.1.0 hash into the Flutter fixture and its README.

### TD-219: The privacy policy doesn't yet name the trial-prompt usage notes
**Status**: In Progress (MUT-369 put the sentence in the policy draft; resolved once Basel approves the wording and it ships)
**Ticket**: MUT-418 (D16)
**Added**: 2026-10-24
**Priority**: Medium (before the release that ships MUT-418's portal)
**Impact**: The portal's `usageAnalytics` sentence lists what an opted-in browser sends (opening the portal, saving income, expenses, payments). MUT-418 adds a note when the trial's card prompt shows and how it was answered. Legal text is Basel's, so the sentence wasn't changed; a draft is in `docs/analytics/README.md` and before-release.md.
**Fix**: Basel approves the wording; publish it with the release (and bump "Last updated").


### TD-216: QA never runs Cloudflare's real Turnstile widget
**Status**: Open
**Ticket**: MUT-368 (D11)
**Added**: 2026-10-24
**Priority**: Medium (before mail goes live)
**Impact**: The `portal-selfservice` specs answer `api.js` with a stand-in that mimics Cloudflare's test keys, because QA makes no third-party calls. The CSP, the explicit-render contract and the token flow are exercised, but the real widget's sizing, language and managed challenge are first seen at go-live.
**Fix**: Before the release that sets `mailer = "resend"`, open /signup and /recover once against a dev server with the real production site key (or Cloudflare's always-pass test key) in both languages and at 375 px, and record it in DEPLOYMENT.md §7.

### TD-217: The doors answer from configuration, not from the mailer's health
**Status**: Open
**Ticket**: MUT-368 (D1)
**Added**: 2026-10-24
**Priority**: Low
**Impact**: `GET /v1/self-service` offers recovery whenever a real mailer and a Turnstile secret are configured. A suspended Resend account, a hit daily cap or an unverified domain still shows "Forgot your password?", and the person waits for a mail that never comes.
**Fix**: Fold the mailer's recent outcome (cap reached, provider refusing) into `recovery`, or show a banner from the operator's alert channel.

### TD-213: A business domain gives every address on it an instant trial
**Status**: Resolved by Starter (ADR-284, ADR-289: with `STARTER_PLAN` on no sign-up gets a trial, and `OPEN_SIGNUP` is refused without it)
**Ticket**: MUT-367 (eng review, deferred)
**Added**: 2026-10-23
**Priority**: Low (before signup volume grows)
**Impact**: Anyone who controls a domain that passes the checks can sign up any number of addresses (`a+1@`, `b@` …) and get a 14-day trial for each, with no review. The per-IP and per-address budgets slow this down but don't stop it.
**Fix**: a per-domain budget for instant signups (for example, the third in 24 hours goes to review with reason `domain-volume`), counted from the SIGNUP tokens.

### TD-214: The disposable list is a hand-made seed until it is refreshed
**Status**: Open
**Ticket**: MUT-367 (D2)
**Added**: 2026-10-23
**Priority**: Medium (before signup opens)
**Impact**: `server/src/email/domains/disposable.txt` holds about 85 well-known services, not the full CC0 list (thousands). Other throwaway domains pass the refusal and are then judged by DNS/RDAP; most land in review rather than instant.
**Fix**: run `npm --prefix server run email-domains:update -- --commit <sha of disposable-email-domains/disposable-email-domains>`, review the diff and commit it (before-release.md). Repeat each quarter.

### TD-215: The review digest's hourly sweep runs in process
**Status**: Accepted (TD-017: one instance)
**Ticket**: MUT-367 (D27)
**Added**: 2026-10-23
**Priority**: Low
**Impact**: The digest goes out on a pending redeem (inside the request) and again from a timer five minutes past each hour. Cloud Run throttles CPU between requests, so the timer can be late. A review that arrived after its hour's digest may then wait until the next request-time sweep or a later timer tick.
**Fix**: if that matters, add `/jobs/signup-review-digest` to the existing Cloud Scheduler (MUT-360's `/jobs` pattern).
**Note (2026-10-30, ADR-233)**: `mtb3a-production` runs Cloud Run at `min_instances = 0`. While scaled to zero the in-process timers (this digest, the hourly prunes) don't run at all, not just late. The digest's request-time nudge (a pending redeem) and the prune on the next start cover it; the uptime checks every 300 s usually keep an instance up anyway.

### TD-208: A suppressed mail address can't be lifted without SQL
**Status**: Open
**Ticket**: MUT-359 (D10)
**Added**: 2026-10-23
**Priority**: Low
**Impact**: a hard bounce or complaint puts the address in `email_suppressions` for good. A person who fixes their mailbox gets no more mail until the operator deletes the row by hand (`npm run db:psql`, DEPLOYMENT.md §6f).
**Fix**: an `email:unsuppress --email` operator command (admin route + audit), when the first real case appears.

### TD-209: Replies and DMARC reports have no mailbox on the apex
**Status**: Open
**Ticket**: MUT-359 eng review (outside voice #8, D23)
**Added**: 2026-10-23
**Priority**: Medium (before GA)
**Impact**: the only support address today is on Malafat's domain, so `mail_reply_to` would send MTB3A replies to Malafat's inbox; a DMARC `rua` off the apex needs that domain to authorize ours, so DMARC ships without reports.
**Fix**: Cloudflare Email Routing on the apex in the frontdoor stack (`support@`, `dmarc@` → a real inbox), then set `mail_reply_to` and `dmarc_report_address` to them.

### TD-211: A SIGNUP link opens the setup page with "set up your account" copy
**Status**: Resolved (2026-10-24, MUT-368: "Finish creating your account", currency, time zone and name sent with the redeem)
**Ticket**: MUT-366 (seam for MUT-368)
**Added**: 2026-10-23
**Priority**: Medium (before signup opens)
**Impact**: `SetupPage.tsx` accepts the `SIGNUP` purpose but shows the SETUP copy and doesn't send `defaultCurrency`/`timezone`, so redeeming a SIGNUP link from today's portal answers 422. No SIGNUP link can exist while `SELF_SIGNUP_ENABLED` is off.
**Fix**: MUT-368 gives SIGNUP its own copy and sends the browser's currency and timezone (and an optional name) with the redeem.

### TD-212: Turnstile accepts a token whose widget named no action
**Status**: Resolved (2026-10-23, MUT-366 code review #5, before merge)
**Ticket**: MUT-366 (D7)
**Added**: 2026-10-23
**Resolution**: `createTurnstileVerifier` now requires Cloudflare's `action` to equal the form's (`signup` / `recover`). MUT-368 must render both widgets with that action, or every check fails closed.

### TD-210: Arabic mail is sent from "MTB3A", not "متابعة"
**Status**: Open
**Ticket**: MUT-359 (D5 as built)
**Added**: 2026-10-23
**Priority**: Low
**Impact**: MUT-400 names the product متابعة in Arabic, but the From display name is the Latin "MTB3A" in both languages. A non-ASCII display name needs RFC 2047 encoding, and whether Resend encodes it itself (or would double-encode ours) can only be seen on a live send.
**Fix**: at the live check (DEPLOYMENT.md §6f step 8) send one Arabic mail with `متابعة <no-reply@…>`; if it renders in Gmail and Outlook, make the display name per locale in `createMailer`.

### TD-190: Receipt files aren't covered by the database backups
**Status**: Resolved in code (2026-10-20: `soft_delete_policy` of 14 days on `google_storage_bucket.attachments`, tied to `retained_backups` by `local.db_retained_backups`; `tests/attachments_bucket.tftest.hcl`). **Applied 2026-10-20** with the MUT-328 §6b apply (the bucket is a dependency of the targeted plan). Resolved.
**Ticket**: none (MUT-327, 2026-10-20)
**Added**: 2026-10-20
**Priority**: Medium (pilot data; a restored receipt row can point at a deleted file)
**Impact**: Deleting a receipt deletes its object (`routes/expenses.ts`), and `google_storage_bucket.attachments` has `versioning { enabled = false }` and no `soft_delete_policy`. A database restored to before the delete brings the row back, and the file is only recoverable within GCS's default soft-delete window (7 days on buckets created since 2024; the drill prints the bucket's real window). Past that, the file is gone.
**Fix**: set an explicit `soft_delete_policy { retention_duration_seconds = 1209600 }` (14 days, matching the backups) on the bucket in Terraform. Or turn on versioning with a lifecycle rule that keeps non-current versions 14 days. Basel applies either. Then the runbook's §4.4 window matches the backups.

### TD-191: A free-app user's data can't be moved into a hosted account without retyping
**Status**: Resolved (2026-10-27, won't fix: Basel closed MUT-290 as won't do. The free web app is gone (MUT-445, ADR-203), the "nothing to type again" copy is gone, and someone who used the portal signed out moves with Download my records and retyping, runbook §3)
**Ticket**: MUT-290 (closed, won't do)
**Added**: 2026-10-20
**Priority**: High for the pilot's promise
**Impact**: /hosted and `docs/commercial/pilot-offer.md` §4 say "We'll move them into your hosted account with you, by hand. Nothing to type again." Nothing imports a records file into a hosted profile, so the by-hand move today is re-entering with the person.
**Fix**: build MUT-290 before the first free-app user moves in, or change the copy to drop "nothing to type again" (landing honesty tests, ADR-037).

### TD-188: The signed-in Download holds the whole zip in the tab
**Status**: Open
**Ticket**: none (MUT-325, 2026-10-20, ADR-156)
**Added**: 2026-10-20
**Priority**: Low. The same ceiling local mode's own Download has; a pilot account's receipts are far below it.
**Impact**: `hostedExport.ts` keeps every receipt's bytes and then the zip (`zipRecordsArchive`, jszip) in memory. Receipts are at most 10 MB each; an account with a few hundred large photos could exhaust a phone browser's tab.
**Fix**: stream the zip to disk (File System Access API where available, a service-worker download elsewhere) with a streaming zip writer, for both Downloads.

### TD-189: A long export is not one snapshot
**Status**: Open
**Ticket**: none (MUT-325, 2026-10-20, ADR-156)
**Added**: 2026-10-20
**Priority**: Low. Only a write made on another device during the seconds an export reads can land between pages.
**Impact**: `GET /v1/records-export` reads 500 rows a query, field by field, outside one transaction. A payment recorded mid-export can appear without its allocation (or the reverse), so `paidMinor` and the allocations disagree in that file.
**Fix**: run the reads in one read-only `REPEATABLE READ` transaction (with a longer timeout, sized against the pool), or stamp the export's start and re-read rows changed after it.

### TD-186: The front-door Worker fails closed past the Cloudflare free tier, and every portal asset counts
**Status**: Open
**Ticket**: none (MUT-326 adversarial review, 2026-10-20; ADR-155)
**Added**: 2026-10-20
**Priority**: Low until the pilot grows (10 users are far below it)
**Impact**: Once the custom domain is live, every request to `app.<apex>` goes through the Worker, hashed `/assets/*` files included. Past 100,000 requests a day per Cloudflare account, the Worker answers error 1027 until UTC midnight. The free tier is shared with anything else on the account, such as `malafat-router` if it's Malafat's.
**Fix**: Workers Paid ($5/month, 10M requests) before a usage alert says it's close, or serve `/assets/*` from Cloudflare's cache (a Cache Rule on the route, or `cf: { cacheEverything }` for that prefix) so repeats never reach the Worker.

### TD-187: The phone repo still writes the run.app and netlify.app hosts in tests and defaults
**Status**: Open
**Ticket**: none (MUT-326 inventory, 2026-10-20)
**Added**: 2026-10-20
**Priority**: Medium (MUT-112 step 5 edits these by hand)
**Impact**: mutaba3a-flutter has no equivalent of `config/hosts.json` or the guard test. Its `.env` sets `MUTABA3A_API_BASE_URL` (fastlane requires it), while `lib/core/env.dart` defaults it to `https://api.mutaba3a.app`, which has no DNS. `MUTABA3A_PUBLIC_ORIGIN` defaults to the Netlify origin. The link host sits in `AssociatedDomains.xcconfig`, three `AndroidManifest.xml` hosts and `strings.xml`. About ten tests (links, legal links, settings) hardcode run.app or netlify.app.
**Fix**: in that repo, derive the manifest and strings hosts from one Gradle property, point the QA and unit tests at `Env`, and add a guard test like mini-crm's. `npm run domain:plan` prints the values meanwhile.

### TD-185: Uptime alerts can't pin "notify on close" (google provider 5.x)
**Status**: Open
**Ticket**: none (MUT-328, 2026-10-20)
**Added**: 2026-10-20
**Priority**: Low. Cloud Monitoring is expected to notify on close by default for metric policies, and the drill in `server/DEPLOYMENT.md` §6b confirms it.
**Impact**: `alert_strategy.notification_prompts = ["OPENED", "CLOSED"]` exists only in hashicorp/google 6.x. `server/infrastructure/terraform` is locked to 5.45.2 (`~> 5.0`). If the default ever changes, recovery is silent. The runbook's fallback is the console's "Notify on incident closure" setting, which Terraform doesn't track.
**Fix**: with the provider 6.x upgrade of this root (its own ticket: check every resource's plan for drift), add `notification_prompts = ["OPENED", "CLOSED"]` to both policy resources in `monitoring.tf` and assert it in `tests/monitoring.tftest.hcl`.

### TD-184: An acceptance's `clientRelease` names the portal's built web version, which can lag the live landing that showed the terms text
**Status**: Open (Q1 in `.claude/designs/mut-354-terms-client-release.md`, Basel's call)
**Ticket**: MUT-354 (2026-10-20, eng review)
**Added**: 2026-10-20
**Priority**: Low (the file hash `textSha256` still pins the exact words; only the page code around them can differ)
**Impact**:
- The terms text renders on the landing, the Netlify `web-v<x>` deploy.
- The portal sends `web-v<APP_VERSION>` (`src/hosted/terms.ts`). `APP_VERSION` is the root `package.json` version at the commit the API image was built from, because the portal ships inside it (ADR-081).
- Web releases first (ADR-102), so normally that version is the live landing's. But a web release that isn't followed by a server release leaves the recorded release one behind the landing that actually showed the text.
**Fix**: if Basel wants the exact landing release, the landing's `legal/terms-versions.json` gains its release, and the portal reads it when it shows the terms link. That's a cross-origin fetch with its own failure mode. Otherwise, close this as accepted.

### TD-183: `vite.config.ts`'s social-preview step crashes the dev server — `ar/landing.json` is missing `hostedOffer`
**Status**: Resolved on main (2026-10-20: `vite.config.ts` social meta now reads `ar.landing.hero.*`, not `hostedOffer`; confirmed when MUT-338 merged main)
**Ticket**: none (found 2026-10-19/20, building MUT-338)
**Added**: 2026-10-20
**Priority**: High — blocks every local `npm run dev`/`dev:hosted` and any `release-qa env up` on the current local `main`, not just this ticket's worktree.
**Impact**: `vite.config.ts:130` reads `ar.landing.hostedOffer.hero.title`/`.sub` to build social-preview meta tags; `src/lib/i18n/translations/ar/landing.json`'s `landing.hostedOffer` key doesn't exist on local `main` right now (a parallel, uncommitted landing rewrite in progress elsewhere left it out), so both dev servers throw `TypeError: Cannot read properties of undefined (reading 'hero')` at startup and never come up. The same gap shows up as `npm run i18n:check`'s ~66 "orphaned landing.requestAccount.*" keys and several pre-existing `src/pages/landing/__tests__/*` + `scripts/__tests__/{i18n-keys,legal-terms,vite-config}.test.ts` failures (confirmed present on a clean MUT-338 worktree branched from local `main`, before any of this ticket's commits — not caused by this ticket). It blocked actually executing MUT-338's new `release-qa` specs (written and `release-qa lint`-clean, unexecuted).
**Fix**: finish or roll back the in-progress landing content rewrite so `ar/landing.json` (and whichever other locale files feed `vite.config.ts`'s meta-tag builder) match what the code reads; `npm run i18n:check` clean and `npm run dev`/`dev:hosted` both booting are the exit criteria.

### TD-182: `scripts/*.ts` are never type-checked by any npm script
**Status**: Open
**Ticket**: none (found 2026-10-19, MUT-336)
**Added**: 2026-10-19
**Priority**: Low. Pre-existing across every file in `scripts/` (release.ts, check-bundles.ts, i18n-keys.ts, the new icon-set.ts, …), not introduced by MUT-336 — noted while building MUT-336's codegen scripts.
**Impact**: `npm run typecheck` only checks `tsconfig.app.json`/`tsconfig.hosted.json`/`tsconfig.hosted-local.json`. `tsconfig.node.json` (the only config with `types: ["node"]`, which `scripts/` would need) includes only `vite.config.ts`. `npm run build`'s `tsc -b` builds every referenced project, but `tsconfig.node.json`'s narrow include means it still never typechecks `scripts/`. `vitest` transpiles via esbuild without type-checking. A type error in any `scripts/*.ts` file (including this ticket's `icon-set.ts`/`generate-icons.ts`/`validate-icon-set.ts`) would only surface as a runtime failure the next time someone runs that script, not in CI.
**Fix**: add `"scripts"` (or `"scripts/**/*.ts"`, excluding `__tests__`) to `tsconfig.node.json`'s `include`, confirm it builds clean, then add `tsconfig.node.json` to `npm run typecheck`'s chain.

### TD-203: A cancel set before the period end shows the period end as the end date
**Status**: Open
**Ticket**: MUT-362 review
**Added**: 2026-10-23
**Priority**: Low
**Impact**: the mirror reads `cancel_at` on or before the period end as "ending" (the Customer Portal sets it to the period end), but keeps `currentPeriodEnd` as the date Billing shows. A `cancel_at` set earlier (only from the Stripe dashboard) ends access sooner than the drawer says; the entitlement is right once Stripe ends the subscription.
**Fix**: mirror an `endsAt` (the earlier of `cancel_at` and the period end) and show it.

### TD-206: At 375px in English the landing bar clips the brand lockup when its button shows
**Status**: Open (found by MUT-402, older than it)
**Ticket**: MUT-402 build (qa `web.landing.375`)
**Added**: 2026-10-23
**Priority**: Medium (the front door's name, phone English only)
**Impact**: with the header button shown, the brand link gets 90px. Main's "Mutaba3a" lockup needed 110px; MUT-402's mark plus MTB3A needs 105px (32px mark, design D3). `web.landing.375` fails on main and on the branch alike. 320/360px pass, because the button stays hidden there until the hero's button scrolls away.
**Fix**: decide the phone bar's budget. Either the bar's button hides its label below about 400px (it already does at 360px), or the lockup drops to the mark plus the active name at a smaller M on phones (M ≥ 30 keeps the 12px floor; it still needs 98px). A design call, not a CSS tweak.

### TD-207: The /app shell sets no tab title, so English users of the app see متابعة
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Ticket**: MUT-402 build
**Added**: 2026-10-23
**Priority**: Low
**Impact**: `common.pageTitle` ("MTB3A — {page}") names only the public sub-pages (/download, /privacy, /terms). The app under /app keeps `index.html`'s static متابعة in every language, so its tab never says MTB3A.
**Fix**: one `useDocumentTitle(t('common.pageTitle', …))` per app route, or a shell-level title from the active nav item.

### TD-204: The subscription's interval is read from its lookup key's name
**Status**: Open
**Ticket**: MUT-362 review
**Added**: 2026-10-23
**Priority**: Low
**Impact**: `subscriptionView` (routes/billing.ts) finds `_monthly_` / `_yearly_` in `priceLookupKey`; a price without that infix shows no interval ("Billed monthly" is left out). Display only.
**Fix**: mirror the price's `recurring.interval` beside `priceLookupKey`.

### TD-205: The sync trusts `client_reference_id` on any Checkout but a Payment Link's
**Status**: Open
**Ticket**: MUT-362 review (MUT-360's code)
**Added**: 2026-10-23
**Priority**: Low while only the server makes Checkouts
**Impact**: a client-made Checkout (a Pricing Table, if one is ever turned on) could carry any user id and link an unlinked person's customer to someone else's.
**Fix**: link by the hint only when the session's subscription metadata `mutaba3a_user_id` (which the server sets) agrees, or when the customer's metadata does.

### TD-201: Billing release-QA can't pay on Stripe's Checkout page, and the sandbox is set up by hand
**Status**: Open (mitigated 2026-10-23)
**Ticket**: MUT-362 (eng review D8 B)
**Added**: 2026-10-22
**Priority**: Low
**Impact**: Stripe's Checkout runs an hCaptcha on Subscribe that never passes under automation (seen 2026-10-23: the session stays open and unpaid behind "Processing"). QA doesn't work around bot checks, so `portal-live.billing.subscribe` and `subscribe-usd` fill the real page and check what we put on it (price, our bilingual tax-number field, the Arabic + English note), then pay on that Checkout's own customer and price through Stripe's API and follow its success URL. What a recording does not show is Stripe's own Subscribe click and `checkout.session.completed`; the subscription events the sync reads still arrive through `stripe listen`. The Customer Portal steps run for real. Field ids and steps are Stripe's (Card vs Amazon Pay in USD, the cancel-reason dialog) and can change without a product bug. The app needs the sandbox key in the Keychain (`release-kit` / `barmajiyat/MUTABA3A_STRIPE_SANDBOX_KEY`; the Stripe CLI gets it through STRIPE_API_KEY) and the sandbox's default Customer Portal configuration saved once in the dashboard.
**Fix**: before GA, one paid Checkout by hand in the sandbox per release (a person clicking Subscribe), or Stripe's test-mode guidance if it ever offers an automation path. Nothing to change in code.

### TD-202: A person's own Checkout never runs live while no country is open to consumers
**Status**: Open
**Ticket**: MUT-362; MUT-355 opens the first countries
**Added**: 2026-10-22
**Priority**: Low until `consumerCountries` is filled
**Impact**: `billing-countries.json` ships empty, so live QA pays as a business (Israel with the tax-number field, the Emirates with a tax ID). The person path (no tax ID, optional number field) is proven only by `checkout.test.ts` and `billing-routes.test.ts`.
**Fix**: when MUT-355 opens a country, add a `portal-live.billing.subscribe-person` flow for it.

### TD-200: Sentry keys have no daily cap, so one surface can use up the month's quota
**Status**: Accepted (Basel, 2026-10-22: Developer plan, caps gated)
**Ticket**: none (MUT-147, ADR-091 amendment 8)
**Added**: 2026-10-22
**Priority**: Low while traffic is a pilot's
**Impact**: per-key rate limits need a paid Sentry plan, so D6's daily caps (api 60, capture-app 60, portal 20, landing 20) are gone. Three DSNs are public. A script hitting one, or a crash loop, can spend the 5,000-error month: the $0 pay-as-you-go budget drops the rest, so every project goes dark until the quota resets. Spike protection slows it but doesn't stop it. The API's errors still reach Cloud Logging, and Sentry's quota emails say when it happens.
**Fix**: move to a plan with key rate limits and put the caps back (`rate_limit_window`/`rate_limit_count` on `sentry_key`), or give the public surfaces a project in a second org with its own quota. Do it if the quota runs out once, or before the pilot opens to the public.

### TD-159: The Sentry alerts use the deprecated `sentry_issue_alert` resource
**Status**: Resolved 2026-10-22 (ADR-091 amendment 8: the first apply got 404s because Sentry retired the classic endpoints; the three alerts are now `sentry_alert` on each project's `sentry_project_error_monitor`)
**Ticket**: none (MUT-147, 2026-10-17)
**Added**: 2026-10-17
**Priority**: Low. The resource works in provider 0.15.8 and only prints a deprecation warning.
**Impact**: `server/infrastructure/sentry/main.tf` declares the new-issue, regression and spike alerts with `sentry_issue_alert`. The provider replaces it with `sentry_alert`, which needs workflow monitor ids per project (from the `sentry_project_error_monitor` / `sentry_project_issue_stream_monitor` data sources). A future provider major may remove the old resource. `terraform validate` would then fail in server-ci.
**Fix**: move the three alert resources to `sentry_alert` with `first_seen_event`, `regression_event` and `event_frequency_count` triggers and an `email` action (`issue_owners`, fallthrough `AllMembers`). Import or recreate the existing rules. Update `tests/sentry.tftest.hcl`.

### TD-160: Nothing reruns the Sentry org privacy check on its own
**Status**: Open
**Ticket**: none (MUT-147, 2026-10-17)
**Added**: 2026-10-17
**Priority**: Low. Only an org admin can change these settings, and the org has one seat.
**Impact**: `scripts/sentry-org-settings.ts --check` catches anyone switching off the data scrubber or IP scrubbing in Sentry's UI, but only when someone runs it. Between runs, a switched-off setting goes unnoticed.
**Fix**: run `--check` on a schedule with the admin token in a CI secret (a weekly workflow), or wait for the Terraform provider to support the org settings and move them there.

### TD-153: A future-dated paid CSV row stops the import halfway and leaves a record-less paid entry
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Ticket**: none (found 2026-10-16, MUT-24 §C coverage pass)
**Added**: 2026-10-16
**Priority**: Medium. Money data, but only through Settings → Import with a bad file.
**Impact**: `importCsvRows` (`src/db/csvImport.ts`) runs outside a Dexie transaction. For a `paid` income row it adds the transaction, then calls `paymentRecordRepo.create`, which refuses a `paidAt` later than today (MUT-18). The import then throws. The rows before it stay imported. This row stays as `status: 'paid'` with no PaymentRecord, which is the record-less paid shape MUT-60 removed (TD-029). Nothing after it is imported.
**Fix**: validate the payment date before writing (skip or clamp a future `paidAt`, and report it in the preview). Or run the whole import in one `db.transaction('rw', …)` so a failure rolls everything back. Add a test with a future-dated paid row.

### TD-154: Two date reads still take a date-only string as UTC midnight (west of UTC)
**Status**: Open
**Ticket**: none (found 2026-10-16, MUT-24 §C coverage pass)
**Added**: 2026-10-16
**Priority**: Low. The primary users are in Asia/Jerusalem (east of UTC), where both reads are right.
**Impact**: `expenseRepo.list`'s `year`/`month` filters use `new Date(e.occurredAt).getFullYear()`/`getMonth()`. West of UTC, an expense dated `2026-01-01` counts as December 2025. The v15 Dexie upgrade inferred `dayOfMonth`/`monthOfYear` from `new Date(rule.startDate)` the same way. That upgrade has already run for every user, so it is history only. `migration-history.test.ts` uses local-noon timestamps so it stays green under `npm run test:tz`.
**Fix**: compare the string's `YYYY-MM` prefix in `expenseRepo.list`, as the `dateFrom`/`dateTo` filters next to it already do. Add a case to the `test:tz` run.

### TD-155: A few tests cross the 5 s timeout only under coverage, and more when the machine is loaded
**Status**: Open
**Ticket**: MUT-24 §C
**Added**: 2026-10-16
**Priority**: Low
**Impact**: v8 instrumentation makes the first full render of a heavy page, or a test that re-sorts a table several times, take 5–6 s. Six such tests take `SLOW_UNDER_COVERAGE` (`src/test/timeouts.ts`, 15 s). On 2026-10-16 the host's load average reached 40–100 (parallel sessions), and other tests then crossed 5 s too, for example `migration-v22.test.ts` "opens an empty v21 database" at 6.7 s. They passed on rerun. In the same loaded run, `ImportDataPage.test.tsx` "reuses the target profile's own client with the same email when merging" failed in 224 ms with two clients where it expects one. It passes alone, plain and under coverage, three runs out of three, which points to state left by a timed-out neighbour. The global timeout stays at 5 s on purpose.
**Fix**: if web-ci.yml reports a coverage-only timeout, give that test `SLOW_UNDER_COVERAGE` (or shrink its seed). If several appear at once on CI, raise `testTimeout` for coverage runs only and record it in DECISIONS.
**Update 2026-11-03**: the load half is mitigated for `make` gates: the Makefile caps vitest at 3 workers (`VITEST_MAX_WORKERS`), after uncapped api-v0.15.0 server gates failed 5 s timeouts under load twice. A bare `npm run test:run` / `npm --prefix server test` is still uncapped.

### TD-146: Setup-link rows are never pruned
**Status**: Open
**Added**: 2026-10-16 (MUT-235)
**Priority**: Low — operator-issued, a handful a month
**Impact**: `account_setup_tokens` keeps every used, cancelled and expired link forever. Harmless at today's volume, and it doubles as a record of when each link was issued and used.
**Fix**: if the table passes ~10k rows, delete rows used, cancelled or expired more than 90 days ago (post-roll or a scheduled job).

### TD-147: The operator can't see whether a person has set their password
**Status**: Open
**Added**: 2026-10-16 (MUT-235)
**Priority**: Low
**Impact**: `GET /admin/v1/users/{id}` shows no "setup pending" or open-link expiry, so when someone says "I never got in", the operator just issues a new link. That is safe (it supersedes the old one) but blind.
**Fix**: add `passwordSet: boolean` and the open link's `expiresAt` to the admin user detail, plus a `show` CLI command.

### TD-161: An expense group's member query can't use the date index
**Status**: Open
**Ticket**: none (MUT-267 pre-landing review, 2026-10-18; owner chose to defer)
**Added**: 2026-10-18
**Priority**: Low until profiles hold thousands of expenses
**Impact**: `expenseGroupWhere` is `(in window AND NOT EXISTS excluded) OR EXISTS included`. The kept branch has no date bound, so Postgres reads the profile's whole ledger (organizationId prefix) for every group aggregate, summary page and `?groupId` page. This costs O(profile expenses) per query, not O(window).
**Fix**: load the group's kept expense ids first (override PK prefix `groupId`), then query `OR: [(in window AND not excluded), id IN kept]`. That way Postgres can BitmapOr the `(organizationId, occurredOn)` index with the primary key. The store contract already pins the result.

### TD-162: Two identical first marks at the same instant both write an audit row
**Status**: Accepted
**Ticket**: none (MUT-267 review cycle 2)
**Added**: 2026-10-18
**Priority**: Cosmetic
**Impact**: Prisma `setOverride` reads the mark, then upserts it. Two concurrent PUTs with the same mode on an unmarked expense both return `changed: true`, so `expense_group.expense_marked` is audited twice for one effective change. The stored mark is correct.
**Fix**: if exactly-once auditing ever matters, use one raw `INSERT … ON CONFLICT DO UPDATE … WHERE mode IS DISTINCT FROM EXCLUDED.mode RETURNING`.

### TD-163: A refused 201st group is replayed from the idempotency cache
**Status**: Open
**Ticket**: check with MUT-268 (the portal's Idempotency-Key policy)
**Added**: 2026-10-18
**Priority**: Low
**Impact**: `idempotency.ts` stores every response below 500, so a 422 `GROUP_LIMIT` becomes that key's outcome. If a client reuses one key across retries of the same form, the user deletes a group, presses Save again, and still gets the cached 422.
**Fix**: either the portal and phone mint a fresh key per submit (the portal already uses one key per save attempt, MUT-133), or state-dependent 422s are left out of the cache.

### TD-167: "Leave out all" rows leave together, not staggered
**Status**: Open
**Ticket**: none (MUT-268 craft spec 2, qa-reconcile)
**Added**: 2026-10-18
**Priority**: Low (motion polish; the result is correct and has one Undo)
**Impact**: the craft spec staggers bulk exits by `--stagger-step` (50 ms, first eight). `captureRowExit` measures followers when it captures and glides them at once, so delaying a copy's play would make the rows below jump and then glide.
**Fix**: give `captureRowExit` a `delay` that holds the followers' offset until the copy starts, then stagger in `GroupMembers`.

### TD-168: The portal FakeApi answers a few edge cases differently from the API
**Status**: Open
**Ticket**: none (MUT-268 pre-landing review)
**Added**: 2026-10-18
**Priority**: Low (no spec depends on them)
**Impact**: `qa/support/portalApi.ts` answers 404 where the API answers 204 (DELETE of a mark for an unknown expense, DELETE of an already-deleted group). It also answers `[]` where the API answers 404 (`?expenseId=` of an unknown expense), and leaves `byCategory` unsorted.
**Fix**: match the API in each case when a spec first needs them.

### TD-166: Undo of a Leave out on an in-window kept expense drops the keep mark
**Status**: Open
**Ticket**: none (MUT-268 eng plan E4)
**Added**: 2026-10-18
**Priority**: Low (the mark only matters if that expense's date later moves outside the group)
**Impact**: member rows from `GET /v1/expenses?groupId=` carry no mark, so the portal can't tell an unmarked in-window member from a kept one. Undo of Leave out sends DELETE, which restores membership but loses a keep mark that would have held the expense in the group after a date change.
**Fix**: the member listing returns each row's mark (an additive field), and Undo restores it exactly.

### TD-164: Deleted expense groups stay in the list index
**Status**: Open
**Ticket**: none
**Added**: 2026-10-18
**Priority**: Low (only the owner's own deliberate churn grows it)
**Impact**: the 200-group cap counts live groups only, so create-and-delete churn grows `expense_groups` without bound. The list index `(organizationId, startOn DESC, id DESC)` includes the dead rows.
**Fix**: a partial index `WHERE "deletedAt" IS NULL` in place of the full one.

### TD-199: A "not configured" 503 is reported like a crash
**Status**: Open
**Ticket**: none (MUT-148, ADR-091 amendment 6)
**Added**: 2026-10-22
**Priority**: Low (the api key is capped at 60 events a day, so the worst case is a lost day of reports)
**Impact**: `onError` reports every ApiError at 500 or higher, as the ticket asks, and that includes the configuration states `ATTACHMENTS_NOT_CONFIGURED`, `BILLING_NOT_CONFIGURED`, `JOBS_NOT_CONFIGURED` and `FX_RATES_UNAVAILABLE`. A bot probing `/v1/billing/stripe/webhook` while `stripe_enabled` is false (or `/jobs/*` without the job token) files a report per hit and can use up the api key's daily cap, hiding real errors for the rest of that day. The pino log line is unchanged.
**Fix**: mark the configuration-state codes in `ERROR_CODES` and skip them in `onError`'s report (keep the log), or let Sentry's own fingerprinting plus an inbound filter drop them. Do it if a day's cap is ever spent on them (the api project's quota view shows it).

### TD-198: The Sentry settings script assumes the org holds only Mutaba3a projects
**Status**: Partly resolved 2026-10-22 (ADR-091 amendment 9): the guard is an allow-list, `mutaba3a-` and `e33-`, and E33 accepts the org-wide settings. Still open: one free-plan quota shared by both products (see TD-200), and the next product needs its own decision.
**Ticket**: none (ADR-091 amendment 5)
**Added**: 2026-10-22
**Priority**: Low (nothing else is in `barmajiyat-ltd` yet)
**Impact**: `scripts/sentry-org-policy.ts` (`PROJECT_PREFIX`) refuses to apply or check settings once the org holds a project that isn't `mutaba3a-…`. The settings it writes are org-wide, so another product would inherit Mutaba3a's sensitive-field list and privacy switches. On the free Developer plan the monthly quota is per org, and `monthly_event_quota` sizes the daily caps as if Mutaba3a had the whole quota.
**Fix**: before Malafat (or any other product) adds a Sentry project, replace the prefix guard with an allow-list of known product prefixes. Agree the org-wide settings with that product, then lower `monthly_event_quota` to Mutaba3a's share or move to a paid plan.

### TD-197: The nightly reconcile job authenticates with a static shared token, not a Google OIDC token
**Status**: Accepted (MUT-360 D2, Basel 2026-10-21)
**Ticket**: none (MUT-360, ADR-165)
**Added**: 2026-10-21
**Priority**: Low (the token opens only the reconcile, which is idempotent; a leak lets someone run extra re-syncs)
**Impact**: Cloud Scheduler sends `X-Job-Token` to `POST /jobs/v1/billing/stripe-reconcile`. The value is a Terraform `random_password` (`random_password.job_token`), so it sits in plain text in the Scheduler job's config and in Terraform state, besides Secret Manager. The server compares it in `jobAuth` (`routes/admin.ts`). Rotation is manual (`-replace=random_password.job_token`, then a deploy; DEPLOYMENT.md §6e).
**Fix**: have the job send a Google OIDC token as a dedicated service account (`http_target.oidc_token`), and verify issuer, audience and email in `jobAuth` with `google-auth-library` (a new dependency). Then drop the secret and the header. Do it when `/jobs/*` gets a job that isn't idempotent, or when Terraform state access widens.

### TD-196: The nightly Stripe reconcile lists every subscription
**Status**: Accepted (MUT-360 D3, Basel 2026-10-21)
**Ticket**: none (MUT-360, ADR-165)
**Added**: 2026-10-21
**Priority**: Low (about 10 subscriptions in the pilot)
**Impact**: `reconcile()` (`billing/stripe/sync.ts`) lists all subscriptions (`status: 'all'`, canceled ones included) every night: ⌈n/100⌉ list calls plus the product list, then one short transaction per subscription (`FOR UPDATE` on its unique id) and the owned-profile reads for linked ones. Stripe can't filter subscriptions by update time, so there is no cheaper full repair. The run must finish inside the Scheduler's 280 s `attempt_deadline`.
**Also (MUT-360 review)**: each listed subscription with a linked payer reads that person's owned profiles (`ownedProfilesOf`) even when nothing changed, and `stripe_events` has no index on `receivedAt` for the nightly prune. Both are noise at pilot scale; memoize per run and add `@@index([receivedAt])` at the revisit. A run past the 200 s budget stops with `TIME_BUDGET`, so the scale limit shows up as that code first.
**Fix**: revisit around 10k subscriptions. Options: walk `events.list` from a stored cursor and re-sync only the subscriptions it names (needs a cursor and a migration, and misses drift that has no event; events are kept 30 days), or skip canceled subscriptions older than N days.

### TD-195: Malafat's runtime service account has project-wide roles over Mutaba3a's data in the shared project

**Status**: Open until the MUT-487 cutover (ADR-232); closes at its C5, when `mtb3a-production`'s IAM policy is recorded with no Malafat account in it. The tooling is built (`project-move.sh`); the move itself is Basel's operator run.
**Introduced**: 2026-10-21 (MUT-381)
**Where**: `malafat-production` IAM. Malafat's `infrastructure/terraform/modules/regional-stack/main.tf` grants its Cloud Run service account `run-<region>` project-level `roles/cloudkms.cryptoKeyEncrypterDecrypter`, `roles/storage.objectAdmin`, `roles/cloudsql.client` and `roles/secretmanager.secretAccessor`.
**Problem**: Mutaba3a's attachments bucket and its Cloud SQL instance live in the same project. Malafat's runtime can therefore read and write every receipt object. It can also read every Mutaba3a secret: `mutaba3a-api-database-url` (the database user and password, which with `cloudsql.client` reaches `mutaba3a-pg`), `mutaba3a-api-admin-token` (operator access) and `mutaba3a-api-session-pepper` (forging portal sessions). CMEK (MUT-381) never fixed this and was removed (ADR-164, superseded by ADR-232).
**Fix**: MUT-487 (ADR-232) moves MTB3A to `mtb3a-production`, where Malafat holds no role, and rotates the machine secrets Malafat could read (ADR-232 §4). MUT-520 deletes the old copies 14 days later.
**Severity**: High (another product's runtime can read and write every customer's data; the privacy policy must not claim isolation, MUT-382).

### TD-194: The creator of a co-owned profile can't leave it; there is no ownership transfer
**Status**: Open
**Ticket**: follow-up to MUT-373 (operator transfer, eng review D3; decision log dec-cd1b5570)
**Added**: 2026-10-21
**Priority**: Low (operator-run pilot: the operator can remove the co-owners or hand the profile over by hand)
**Impact**: `DELETE /v1/profiles/{id}/owners/{creator}` answers 409 `CREATOR_CANNOT_LEAVE`, and `purge-user` refuses a creator whose profile has co-owners. A creator who wants out has to ask the operator. The refusal carries `gstack-shortcut(dec-cd1b5570)` in `routes/profiles.ts`.
**Fix**: an operator transfer (`users transfer-owner`) that moves `ownerUserId` to a co-owner in one transaction, re-checking the new creator's cap of 6; then let the old creator leave. Upgrade when MUT-306 lands or a pilot creator asks.

### TD-193: Billing coverage follows the single owner `profileOwnerOf` names; co-owners (MUT-373) aren't counted

**Introduced**: 2026-10-21 (MUT-358, ADR-162)
**Where**: `server/src/billing/entitlement.ts` (`subscriptionCovers`, `grantCovers`) and `server/src/billing/coverage.ts`.
**Problem**: An owned profile is covered by its owner's subscription or grant. MUT-373 adds equal-partner co-owners on owned Business profiles; a co-owner's own subscription doesn't cover the shared profile, and only the original owner's trial counts.
**Fix when**: MUT-373 lands. Decide whether any co-owner's coverage covers the shared profile, then pass every owner into `ProfileFacts`.
**Update 2026-10-21 (MUT-360 review)**: MUT-373 has landed. ADR-165 also made an organization tie cover an owned profile only when its creator pays, so a co-owner paying a Firm subscription for the shared firm covers nothing yet. `entitlement.test.ts` pins today's rule ("a co-owner paying for a firm they don't create is not counted") so changing it is a decision. Still Basel's call.
**Severity**: Low until MUT-361 enforces anything.

### TD-192: An operator grant racing a firm enable can leave the new member OWNER
**Status**: Open
**Ticket**: none (MUT-300 build, 2026-10-20; built as TD-183, renumbered TD-192 at the 2026-10-20 merge: MUT-338 also took TD-183 and main reached TD-191)
**Added**: 2026-10-20
**Priority**: Low (both writes are the operator's own, one person at a CLI; roles have no effect until MUT-305)
**Impact**: `memberships.grant` reads `firmEnabledAt` to pick BOOKKEEPER vs OWNER without the organization's row lock that `setFirm` holds. A grant that reads "off" just before an enable commits inserts an OWNER after the enable has rewritten roles.
**Fix**: take `lockOrganization` in the grant (and in `users.create` when it names an organization), or have MUT-305's role enforcement re-derive roles on its first firm write. Add a test:db race case.

### TD-165: No test pins that groups survive a profile type change
**Status**: Open
**Ticket**: none (MUT-267 plan item missed in the build)
**Added**: 2026-10-18
**Priority**: Low (no group code reads categories; it holds by construction)
**Impact**: a profile type change (MUT-182) deletes categories and nulls `categoryId`. Groups and marks are untouched, and the summary shows the spending as uncategorized, but nothing asserts it.
**Fix**: a store-contract case: create a group with a categorized member, run the type change, and assert the group, its mark and a `null` category bucket.

### TD-175: Typed-over picker text can still save the earlier client or matter
**Status**: Open
**Ticket**: none (MUT-318 reconcile, adversarial review finding 3, 2026-10-19)
**Added**: 2026-10-19
**Priority**: Low (pre-dates MUT-318; the Add row makes it easier to reach)
**Impact**: ClientPicker and ProjectPicker clear their value only when the box is emptied. Typing "Foo" over a picked matter and clicking Save (not picking) saves the earlier matter while the box shows "Foo". The local IncomeDrawer guards this with `clientDraft`.
**Fix**: clear the value when the text stops matching the picked label, or refuse Save with an unresolved draft as the local drawer does.

### TD-176: Add matter's failures all say "Try again", even when a retry can't help
**Status**: Open
**Ticket**: none (MUT-318 reconcile, API-contract review, 2026-10-19)
**Added**: 2026-10-19
**Priority**: Low
**Impact**: the client directory includes archived clients, and POST /v1/projects refuses them (`CUSTOMER_ARCHIVED`); a name over 200 characters fails validation. Both end in "Couldn't add the matter. Try again." The same holds for Add client.
**Fix**: map `CUSTOMER_ARCHIVED` and the name-length refusal to their own messages, cap the input at 200, and offer no Add row under an archived client.

### TD-181: The OpenAPI document says 3.1.0 but is written in 3.0's `nullable` style, and a nullable `$ref` reads as never null
**Status**: Open
**Ticket**: none yet (found in MUT-324 review pass 2, 2026-10-19)
**Added**: 2026-10-19
**Priority**: Low (the runtime is right; only the published contract and the portal's generated types are wrong)
**Impact**:
- `server/src/app.ts` publishes `openapi: '3.1.0'`, but the generator writes `nullable: true` (157 places), which 3.1 has no keyword for, so a strict 3.1 validator or client generator reads those fields as non-null.
- Where the nullable field is a registered schema, the generator writes `allOf: [$ref, {nullable: true}]`, and openapi-typescript makes it `X & unknown`: the portal's type loses the null. On main that hits VatRate `current`, Currency and PaymentTerms fields (about 18 `& unknown` sites in `src/hosted/api/schema.d.ts`).
- MUT-324 avoided it for `Me.terms` by making that field an inline object (pinned by `server/src/__tests__/terms.test.ts` and a type assertion in `src/hosted/api/client.ts`).
**Fix**: generate with the 3.1 generator (`doc31` / `OpenApiGeneratorV31`), so null is `type: [..., 'null']` / `oneOf` with `{type: 'null'}`, regenerate `schema.d.ts`, and fix any caller the restored nulls expose.

### TD-180: Terms acceptance is enforced on the portal only; a phone-only person can keep saving without accepting
**Status**: Open
**Ticket**: MUT-344 (phone: Terms link + Updated-terms step); the enforcement question stays open after it
**Added**: 2026-10-19
**Priority**: Medium (pilot users all accept at their setup link; this bites only accounts that predate the terms, or a later version bump)
**Impact**:
- ADR-102 decision 7 (D7): the server never refuses a write for missing acceptance, so installed phone builds don't break.
- An account that predates the terms and only uses the phone isn't asked until MUT-344 ships. After a bump, a phone user who never opens the portal keeps saving under the old version.
- `npm --prefix server run terms:report` makes them visible; nothing stops them.
**Fix**: ship MUT-344. Then decide whether writes from a session behind on the terms answer 409 (gated on MUT-293's minimum app version so old builds are told to update first).
### TD-179: "Download my records" holds the whole zip in memory
**Status**: Open
**Ticket**: MUT-287 (2026-10-19, eng review R2)
**Added**: 2026-10-19
**Priority**: Low (only a device with hundreds of MB of receipts gets near a tab's memory limit)
**Impact**: `src/hosted/local/recordsArchive.ts` builds the zip with jszip's `generateAsync({ type: 'blob' })` and Restore reads the file into one ArrayBuffer, so every receipt is in memory at once on both sides. The zip removed the ~512 MB string ceiling of a base64 JSON file, but not memory as the bound.
**Fix**: stream the zip (jszip `generateInternalStream`, or a streaming writer) into the download, and read entries one at a time on Restore, writing each to `mut-local-blobs` before the next.

### TD-178: Signed out, a stale FX answer reads as live
**Status**: Resolved (MUT-287 pre-landing review D7, 2026-10-19: `EcbSnapshot.upstream` relays the server's source and fetch time)
**Ticket**: MUT-287 (2026-10-19, plan §1c)
**Added**: 2026-10-19
**Priority**: Low (the rate date shown is still the true ECB date)
**Impact**: `PublicFxRateSource.latest()` returns only the snapshot (`FxRateSource` has no room for `source`), so when the server answers `source: 'stale'` the local `CachedFxRates` caches it as a fresh fetch and its `/v1/fx-rates` says `live`. The ≈ line shows the snapshot's own rate date, so nothing false is shown, but the stale/live distinction is lost signed out.
**Fix**: let `FxRateSource.latest()` return an optional `{ stale: true }` the cache carries through, or treat the public snapshot's `fetchedAt` as the reading's `fetchedAt`.

### TD-177: A session may write clients and matters on a writer-null firm it doesn't own
**Status**: Open
**Ticket**: none (MUT-318 reconcile, adversarial review finding 9, 2026-10-19)
**Added**: 2026-10-19
**Priority**: Medium (server policy; pre-dates MUT-286/318, which hide the Add rows there)
**Impact**: `mayWriteFor` grants `customers:write` and `projects:write` to any session on a profile with no writer of record, and POST /v1/customers and /v1/projects check no ownership. ADR-066 says a writer-null firm is nobody's own; the portal gate (`canAddClient`) only hides the rows, so a firm member can still create them by calling the API.
**Fix**: decide the firm rule (MUT-305 firm roles is the natural home) and enforce it in the routes, with a server test per route.

### TD-174: Clicking a typeahead option drops focus to the page
**Status**: Open
**Ticket**: none (found during MUT-318, 2026-10-19)
**Added**: 2026-10-19
**Priority**: Low (keyboard picks keep focus; a mouse user rarely needs it)
**Impact**: EntityTypeahead's options are `<button>`s: a click moves focus to the option, and the list then unmounts it, so focus lands on `<body>`. After a mouse pick, Tab starts from the top of the drawer and a screen reader on a touch device loses its place. Seen while writing `@portal.local.matter-owed` (the spec now picks by Enter, the path A1 covers).
**Fix**: `onMouseDown={(e) => e.preventDefault()}` on options (focus never leaves the input), or return focus to the input after a pick; add a test for both mouse and keyboard picks.

### TD-173: The animated slow-session release-QA spec fails on a preview build, on main too
**Status**: Open
**Ticket**: none (found during MUT-286, 2026-10-19)
**Added**: 2026-10-19
**Priority**: Low (the reduced-motion variant passes; the screen itself works)
**Impact**: `@portal.signin.boot-slow-session` ("a slow session check … then Still connecting…") never sees "Still connecting…" within its 5 s window on a `vite preview` build; the reduced-motion test of the same screen passes. Reproduced on main 58f68b95 with the same spec, so it predates MUT-286. With two Playwright workers the reduced-motion variant fails the same way too (it passes with one): the 5 s window is tight under load.
**Fix**: Check whether the bloom loader's slow caption timer restarts when the loader blooms in place (the static mark is swapped for the loader at 400 ms), and fix the timer or the spec's window.

### TD-171: The local snapshot fingerprint covers 3 of 27 record types
**Status**: Resolved (MUT-287, 2026-10-19: every map fingerprinted from `helpers/everyRecord.ts`, plus an every-key and a non-empty assertion)
**Ticket**: MUT-286 (2026-10-19)
**Added**: 2026-10-19
**Priority**: Medium (a silent shape change in an uncovered record breaks restores of saved local data)
**Impact**: `src/hosted/local/__tests__/format-fingerprint.test.ts` (D1) only fingerprints organizations, customers and receivables. A field added, removed or retyped on any of the other 24 persisted maps (projects, payments, allocations, expenses, groups…) does not fail CI. A browser holding an older snapshot would then restore records missing the field without a migration.
**Fix**: add a fingerprint case per persisted map in `LocalSnapshotMaps`, built from a real `MemoryLedgerStore` record. Better still, assert that every key of `LocalSnapshotMaps` has a case, so a new map can't be added uncovered.

### TD-170: The portal's typed API client lags the spec until MUT-281
**Status**: Resolved (MUT-281, 2026-10-19). MUT-388 (2026-10-22) narrowed the list to four again; the types were regenerated with it.
**Ticket**: MUT-281 (MUT-280 eng review D2, 2026-10-18)
**Added**: 2026-10-18
**Priority**: Medium (blocks any unrelated `npm run hosted:types` until MUT-281 lands)
**Impact**: MUT-280 grew the server's `Currency` enum and added `Me.currencies`, but `src/hosted/api/schema.d.ts` was not regenerated, so `npm run hosted:types:check` fails on main (it isn't in CI). Regenerating it gives 15 portal type errors in 8 files: the portal reuses the local app's 4-currency `Currency` type and `src/lib/utils.ts` `CURRENCY_EXPONENT`, and the MUT-183 `coversEveryCurrency` guard fails on purpose. Another session that regenerates the types for an unrelated server change hits the same errors.
**Fix**: `npm run hosted:types` regenerated, then `src/types/index.ts`'s `Currency` and `src/lib/utils.ts`'s exponent/token tables widened to the API's nine codes (forced by `ExpenseFormFields.tsx`'s shared `currencyExponent()` call, not just the portal). `npm run hosted:types:check` passes.

### TD-169: Audit rows are appended after the write, outside its transaction
**Status**: Open
**Ticket**: none (found 2026-10-18, MUT-272 pre-landing adversarial review; numbered after main's MUT-268 TD-166..168)
**Added**: 2026-10-18
**Priority**: Low (needs the audit append to fail right after a committed write)
**Impact**: every route calls `audit(...)` after the store write commits. If the append fails, the client gets a 500 for a write that landed (a retry with the old If-Match then gets a 409), and the audit row is lost. ADR-096 makes this sharper for expenses: the `expense.updated` row with `currency`/`amount` `{from, to}` is the only record of the amount before a currency move.
**Fix**: a store-level "write + audit" in one transaction (Prisma `$transaction`; the memory store already applies both synchronously), adopted route by route, starting with the money-moving edits.

### TD-158: Changing your password keeps this device's token rather than issuing a new one
**Status**: Resolved (2026-10-25, MUT-262, ADR-194: the caller's session is rotated in the change's transaction; cookie always, device on `rotateToken: true`. Old phone builds: TD-251)
**Ticket**: MUT-262 (found 2026-10-16, MUT-238 pre-landing adversarial review of MUT-237)
**Added**: 2026-10-16
**Priority**: Low (needs a stolen token, and the person to change the password from the very session that leaked)
**Impact**: `POST /v1/me/password` keeps the caller's session and its token. If that token is what leaked (a copied Keychain item, a portal cookie lifted from a shared machine), the attacker's copy survives the change, sliding for up to 30 idle days and 180 absolute days on a device session. Every other session is revoked, so a password change still ends a stolen session that isn't the changer's own.
**Fix**: rotate on change: create a fresh session (new token, `credentialsVerifiedAt` = the change, same `absoluteExpiresAt`) and revoke the old one in the same transaction. Return it as `Set-Cookie` for a cookie session and as `{ token }` in a 200 body for a device session. That changes the response (204 → 200 for devices), so MUT-238's Flutter client must store the new token, and the iOS share/widget extension that shares the Keychain item must pick it up. Cross-repo, so its own ticket.

### TD-156: Six Arabic `…Singular` strings are pre-plural copies
**Status**: Open
**Ticket**: none (MUT-24)
**Added**: 2026-10-16
**Priority**: Low
**Impact**: `settings.importBackupDoneSingular`, `orphanedRecords.assignedSingular` / `partialFailureSingular` and `integrity.orphanedRecordSingular` / `checkIssuesSingular` / `toastIssuesSingular` pick singular or plural with `count === 1 ? …Singular : …` instead of `tp()`. So Arabic dual and few/many forms fall back to one plural string. The parity check allows these Arabic singulars to drop `{count}`.
**Fix**: turn each pair into one CLDR plural (all six Arabic forms) read with `tp()`, delete the `…Singular` keys, then drop `isArabicSingular` from `src/test/i18nParity.ts`.

### TD-157: The key check cannot see a key built from an undotted variable
**Status**: Open
**Ticket**: none (MUT-24)
**Added**: 2026-10-16
**Priority**: Low
**Impact**: `scripts/i18n-keys.ts` reads source text, not types. A key built as `` `${ns}.title` `` with `ns = 'reports'` (no dot) is invisible to it, so a used key would be reported orphaned. That fails loudly in `test:run`, so the check is the safe way round. The opposite gap: a dotted namespace literal (`'landing.hostedOffer'`) marks everything under it as reachable, so an orphan in such a namespace is missed.
**Fix**: if either bites, track the key arguments through a TypeScript AST pass (ts-morph), or type `t()` keys from the composed dictionary.

### TD-150: The portal's boot-slow-session release-QA specs race the 4 s session stub
**Status**: Open
**Ticket**: none (found 2026-10-16, MUT-236 build)
**Added**: 2026-10-16
**Priority**: Low
**Impact**: `qa/specs/portal/signin.spec.ts` `@portal.signin.boot-slow-session` (both tests) hold `/v1/me` 4 s and expect "Still connecting…", which the loader shows from 3 s after it blooms (~0.4 s), so the caption is up for about 0.5 s before the 401 sends the page to sign-in, whose own check puts "Checking your session" back. On a recorded preview build of the MUT-235 base they fail 4/4 (and on this branch alike); the page itself behaves as designed (probed: the caption shows at ~3.6 s).
**Fix**: hold `/v1/me` longer (e.g. 6 s) in the spec, or answer only the first `/v1/me` slowly.

### TD-149: A lost redeem response reads as "link already used"
**Status**: Resolved 2026-10-16 (MUT-236): Save is disabled while saving, and a "used" after an attempt that got no answer signs in with the typed password first, then says the password is probably saved (ADR-088 §8, D3). The server-side idempotent-retry fix below stays available if support still sees it.
**Ticket**: MUT-236 (portal handling)
**Added**: 2026-10-16 (MUT-235 qa-reconcile, red team)
**Priority**: Low
**Impact**: `POST /v1/account-setup` is not idempotent. If the response is lost after the commit (a network blip, a proxy timeout) or the person double-submits, the retry gets 410 `state: used`, although the password they typed was set.
**Fix**: MUT-236 disables submit while in flight and treats `used` after a timeout as "try signing in". If that proves not enough, make a retry with the same password answer 200.

### TD-148: A JSON content-type with an empty body is a 500 on routes with an optional body
**Status**: Resolved 2026-10-16 (MUT-235 qa-reconcile): the app error handler maps Hono's 400 `HTTPException` (an unparseable body) to 422 `VALIDATION_FAILED`; `routes-users.test.ts` pins the empty-body case on `…/setup-link`.
**Ticket**: none (found 2026-10-16, MUT-235 build)
**Added**: 2026-10-16
**Priority**: Low
**Impact**: Hono's validator throws `HTTPException: Malformed JSON in request body`, which the app's error handler turns into 500 `INTERNAL`, not 422. It hits every route with `body.required: false` (`…/setup-link`, agreement cancel, installment trigger) when a client sends `content-type: application/json` and no body. The operator CLI and the tests send `{}`.
**Fix**: map a malformed-JSON `HTTPException` to 422 `VALIDATION_FAILED` in the app error handler, with one test per optional-body route.

### TD-143: Dead and unreachable web code found while mapping the release-QA catalog
**Status**: Resolved 2026-10-15 (`chore/td-143-dead-code`): the 21 imported-by-nothing files, their 7 test files and their barrel exports are deleted, with the dead `UnifiedAmount` block in `index.css`. `/theme-demo` and `ThemeDemo(.css)` are deleted rather than gated: no doc, spec or link uses them. `MacDownloadBanner(.css)`, its test, its `AppShell` slot and its `downloadBanner.*` strings are deleted too (Basel, 2026-10-15: the desktop is retired until v2). One item left this ticket: `services/oauth/**` + `services/tokenStore.ts` are kept, since ADR-053 (5) keeps the Malafat OAuth client and TD-075 owns whether to delete it with its Rust half. `release-qa lint` now lists only those, plus the two intentional `db/` files.
**Ticket**: none (found 2026-10-15, release-QA coverage pass)
**Added**: 2026-10-15
**Priority**: Low
**Impact**: These 31 files are the only web files no QA feature claims, because nothing a user does reaches them. Each one still costs review and type-check time, and makes `release-qa lint` noisy.
- Imported by nothing: `src/assets/react.svg`, `components/filters/{CurrencyTabs,TypeSegment}.tsx`, `components/transactions/**` (3), `components/ui/{InlineStats,StepperInput(.css),UnifiedAmount,ProfileContextChip(.css)}`, `components/ui/VendorTypeahead.css`, `components/modals/ProfilePickerModal(.css)`, `hooks/{useTransactionActions,useTransactionFilters}.ts`, `lib/aggregations.ts` (the app uses `db/aggregations.ts`), `pages/reports/**` (2; `/reports` redirects to `/insights`), `pages/retainers/index.ts`, `services/oauth/**` (3) + `services/tokenStore.ts`.
- Reachable but not by a person: `components/examples/ThemeDemo(.css)` (the `/theme-demo` dev route ships to production), `db/migration-safety.ts` (console logs and an internal backup on upgrade, nothing visible), `db/retained/monthCloseSchema.ts` (types only).
- A product question: `components/ui/MacDownloadBanner(.css)` still offers the desktop download to Mac browsers although the desktop is retired until v2.
**Fix**: delete the first group, drop or gate `/theme-demo`, decide the Mac banner; re-run `release-qa lint`.

### TD-145: A settled entry's payment lines come from the client's first 50 payments
**Status**: Open
**Added**: 2026-10-15 (MUT-224, eng review R4)
**Priority**: Low — owned profiles have few payments per client
**Impact**: The portal's `?income=` drawer finds the payments applied to an Owed entry by reading `GET /v1/payments?customerId=` (limit 50) and filtering allocations. A client with more than 50 payments may miss older lines; the drawer then shows "See this client's payments" instead.
**Fix**: a server filter `GET /v1/payments?receivableId=` (exact, unbounded), then `usePaymentsForEntry` uses it and drops the fallback.

### TD-144: Drawer form labels are not tied to their inputs
**Status**: Open
**Ticket**: none (found 2026-10-15, release-QA specs)
**Added**: 2026-10-15
**Priority**: Medium
**Impact**: In the Expense, Project and Client drawers (web; the Retainer and Plan Assumption drawers left with MUT-226) and the hosted expense drawer's Client/Matter pickers, `<label>`s have no `htmlFor`/`id` pairing, so screen readers announce unnamed fields and specs must find them by placeholder. The web Insights currency filter has no accessible name.
**Fix**: pair each label with its control (the Income drawer already does), then switch the specs to `getByLabel`.

### TD-142: The portal's account menu holds a Language row that is no menu child
**Status**: Open
**Ticket**: none (found by MUT-191's axe check, 2026-10-15)
**Added**: 2026-10-15
**Priority**: Low
**Impact**: `UserMenu`'s panel is `role="menu"`, but its first row is the Language label and `LanguageSwitch` buttons, which are not `menuitem*`/`group`/`separator`. axe reports `aria-required-children` on the panel with or without MUT-191's items; screen readers may announce the menu's structure oddly. Recorded as `KNOWN_AXE_VIOLATIONS.portalSignedIn`.
**Fix**: make the panel a labelled `dialog`/disclosure with ordinary buttons, or give the language choice `menuitemradio` items inside a `group`; then drop the known rule.

### TD-141: `.sr-only` text escapes `.page-content`'s clipping and can make the page scroll sideways
**Status**: Open
**Ticket**: none (found fixing Settings at 375 px, 2026-10-15)
**Added**: 2026-10-15
**Priority**: Low
**Impact**: `.sr-only` (`src/styles/theme.css`) is `position: absolute`, and nothing between `.page-content` and the root is positioned, so a hidden span's containing block is the viewport. When content overflows its column (likely at phone width while the sidebar never collapses, TD-083), the 1 px span sits at its static position past the window edge, `.main-content`'s `overflow: hidden` and `.page-content`'s scroll don't clip it, and the document scrolls sideways. Fixed locally for the Hosted account row (`position: relative` on the row); any other row with an "(opens in a new tab)" span can repeat it.
**Fix**: `position: relative` on `.page-content` after auditing its absolutely positioned descendants (menus, popovers, count-up overlays), so every `.sr-only` in a page is clipped by the page's own scroll box.

### TD-138: Settings-row writes are read-then-put outside a transaction
**Status**: Open
**Ticket**: MUT-190 (found by its pre-landing review)
**Added**: 2026-10-15
**Priority**: Low
**Impact**: `settingsRepo.update` reads the row and puts it back; the Malafat suggestion hooks (and `useSetFeatureEnabled`) read the fresh row, change one field and write it. Two writers within a few milliseconds (a dismissal and a switch, a backup timestamp) can each read before the other writes; the last write wins and the first change is lost.
**Fix**: a transactional `settings.modify(fn)` on the repository (`db.transaction('rw', db.settings, …)`), used by every settings writer.

### TD-139: The Malafat suggestion card repeats the Go hosted card's markup and CSS
**Status**: Open
**Ticket**: MUT-190
**Added**: 2026-10-15
**Priority**: Low
**Impact**: `MalafatSuggestionCard` and `GoHostedCard` share the outlined object, the 44 px dismiss and most of their CSS (about 70% overlap). Left separate to avoid reworking MUT-187's card mid-epic.
**Fix**: one `SuggestionCard` (group, text, action slot, dismiss) both render through; the slot claim and the snooze stay in their callers.

### TD-140: Small gaps left by MUT-190's review
**Status**: Accepted (for now)
**Ticket**: MUT-190
**Added**: 2026-10-15
**Impact**: (1) A failed dismissal or switch write is silent (no `onError`); the card simply returns next visit. (2) The switch's description is not linked with `aria-describedby` (`Switch` has no prop for it; same in Advanced features). (3) The Go hosted card returns as soon as a Malafat suggestion goes. (4) The business-added flag is cleared on leaving the sample but not on delete-all or import; the note still needs two live businesses and no sample/demo at render. (5) The `landing`/`0.15em`-style literals in the card CSS (`flex-basis: 24rem`, `44px`) mirror GoHostedCard.


### TD-137: No `qa/` catalog entry for profile management (MUT-183)
**Status**: Open
**Added**: 2026-10-14 (MUT-183 qa-reconcile)
**Priority**: Low
**Impact**: the plan (§5) called for a `qa/` catalog entry mapping `src/hosted/shell/**` and the new Profile* components to a portal "profiles" spec (create → lands on the new profile; type-change confirm), run against a preview build per the QA-on-preview-builds convention. `qa/specs/portal/` and `qa/features/portal/` still only cover sign-in.
**Fix**: add `qa/features/portal/profiles.feature`-equivalent coverage (whatever this repo's `qa/` pattern is) for: creating a profile from the switcher, hitting the 6-profile cap, renaming/re-currencying from Manage, and a type change's confirm step. Run it on a `vite preview` build with `QA_CONTEXT` like the existing portal specs.

### TD-136: Minor profile-form cleanup from the MUT-183 qa-reconcile pass
**Status**: Open
**Added**: 2026-10-14 (MUT-183 qa-reconcile)
**Priority**: Low
**Impact**: six small findings in the new profile forms, none blocking: (1) `ProfileEditForm.tsx` has no synchronous `submitting.current` double-submit guard — `ProfileCreateDrawer.tsx` added one specifically for this race, so a literal double-click on Save can send two PATCHes with the same stale `version` and surface a spurious 409 "changed elsewhere" banner for one intended save; (2) `profileApiErrors.ts:46` falls back to `count: undefined` when the server's PROFILE_LIMIT `details.limit` isn't a number, which would call `t()` on a plural-only key — low risk today since the create drawer renders its own `me.limits`-derived banner instead of this branch; (3) `profileRules.ts`'s `ProfileEditValues` duplicates `profileFormSchema.ts`'s zod-inferred `EditProfileValues` with no type-level link, so the two could drift silently; (4) `ProfileEditForm.tsx:66` recomputes `typeLocked` inline instead of reusing `profileEditability(opened).typeLocked`; (5) `profileApiErrors.ts:61` re-reads `error.details.field` inline rather than a shared `fieldOf` (folded into TD-125's remaining scope); (6) `fieldError()` is copy-pasted verbatim between `ProfileCreateDrawer.tsx` and `ProfileEditForm.tsx`.
**Fix**: add the same submit guard to `ProfileEditForm`; default the PROFILE_LIMIT count defensively; derive `ProfileEditValues` from `EditProfileValues` (or vice versa); call `profileEditability` once and reuse its `typeLocked`; extract one `fieldError()` shared by both drawers. None are urgent enough to hold up MUT-183 landing.

### TD-135: The web app still offers the retired Mac app beside the Go hosted card
**Status**: Open
**Added**: 2026-10-14 (MUT-187 browser check)
**Priority**: Low
**Impact**: The bottom banner "Get the native Mac app for a better experience" (`desktopBanner` strings) still shows in the free web app, though desktop is retired until v2. With the Go hosted card, a first visit shows two calls to action at once, against the epic's one-suggestion-at-a-time rule.
**Fix**: in the desktop-retirement ticket (none filed yet), remove or gate the banner.

### TD-134: The desktop bundle keeps the Go hosted card's code
**Status**: Resolved 2026-10-26 (MUT-445): the desktop build and the Go hosted card were both retired (ADR-203)
**Added**: 2026-10-14 (MUT-187, ADR-076 §3)
**Priority**: Low
**Impact**: `goHostedEnabled()` is a function call, which Rollup doesn't fold, so `GoHostedCard`, `HostedAccountEntry` and their CSS ship in `dist-desktop`, never rendered (desktop's `__PORTAL_URL__` is `""`, so no portal origin). A few KB.
**Fix (if it matters)**: inline-define a boolean (`__GO_HOSTED__`) and stub it in vitest's config, or drop with desktop's removal.

### TD-133: A type change's audit row lists every expense it uncategorized, unbounded
**Status**: Accepted
**Added**: 2026-10-14 (MUT-182 qa-reconcile D4)
**Priority**: Low
**Impact**: `organization.type_changed` metadata carries `uncategorized: [{ expenseId, categoryId }]` for every categorised expense (about 80 bytes each), so a profile with thousands of them writes one large JSON row, which `GET /v1/audit`-style reads return whole. The owner chose this (D4 A) because it is the only record from which support can undo a mistaken type change.
**Fix (if it bites)**: cap the list (first N pairs plus a total), or write one audit row per removed category with its expense ids.

### TD-132: Flutter still decides "personal" from `writerOfRecord == null`
**Status**: Resolved (MUT-384, 2026-10-21: personal-only phone UI keys on `HostedProfile.isPersonalBooks` (personal default, or owned and typed Personal), never on `writerOfRecord`; the outbox half, dropping a deleted category and resending, shipped in MUT-184 `outbox_uploader.dart`; lands with mutaba3a-flutter feature/mut-384-business-expense-fields)
**Added**: 2026-10-14 (MUT-182)
**Ticket**: MUT-184
**Priority**: Medium
**Impact**: `/v1/me` now publishes `owned` and `type` per profile, but the phone app's `HostedProfile.isPersonal` (`mutaba3a-flutter/.../auth.dart:185`) is still writer-null. A business profile a person creates is writer-null too, so the app shows it the personal-only UI (category-first capture, MUT-163's File flow) — harmless for categories, wrong for the "personal" label and for client-first filing.
**Fix**: in MUT-184, key personal-only UI on `type == PERSONAL` and ownership on `owned`; keep the writer-null fallback only for servers older than 1.22.0-mut182. Also in MUT-184 (qa-reconcile red team): an expense queued offline that names a category a type change has since deleted now gets 422 `CATEGORY_NOT_FOUND`, which the outbox treats as terminal (`core/errors.dart` validationFailed). The outbox should drop the category and retry instead of failing the capture.

### TD-131: Marketing pages open IndexedDB on load
**Status**: Open
**Added**: 2026-10-14 (MUT-186 eng review)
**Priority**: Low
**Impact**: `src/main.tsx` calls `initDatabase()` before choosing a route, so `/`, `/download`, `/privacy` and `/hosted` open Dexie and run migrations for visitors who never use the app. It costs load time on the pages meant to convert, and creates an empty database in a browser that only read the landing page.
**Fix**: Run `initDatabase()` only on the app branch (after the marketing-path checks), keeping MUT-47's "Dexie opens before anything resolves `getRepositories()`" guarantee for the app.

### TD-130: The landing page's QA specs aren't in the release-qa catalog
**Status**: Resolved (2026-10-14, MUT-172: `qa/features/web/landing.yaml` catalogues all 13 `@web.landing.*` tags; `release-qa lint` reports no errors)
**Added**: 2026-10-14 (MUT-186)
**Priority**: Low
**Impact**: `qa/specs/web/landing.spec.ts` tags its tests `@web.landing.*` (header CTA, transparency, press, 375, privacy bar, download and, since MUT-186, `hosted` and `hosted-375`), but there is no `qa/features/web/landing.yaml`. Release QA can't map a landing change to these tests or list them in a release report.
**Fix**: Add `qa/features/web/landing.yaml` (paths `src/pages/landing/**`, `src/pages/download/**`, `src/content/download-config.ts`) with one feature per existing tag.

### TD-129: `DownloadPage` still carries a dead checksum toast and unused CSS
**Status**: Open
**Added**: 2026-10-14 (the /download crash fix)
**Priority**: Low
**Impact**: `DownloadPage` keeps `toastVisible` state and a `<Toast message="download.checksumCopied">` that nothing ever shows, and `DownloadPage.css` keeps `.download-checksum*` and `.download-links` with no markup. The crash fix deleted only the dead block that collided with its new title.
**Fix**: Delete the toast, its state and handler, the unused CSS and, if nothing else reads it, `download.checksumCopied` in `en.json`/`ar.json`.

### TD-127: Two local-app controls press on their own `transform`, outside the `.press` rule (ADR-074)
**Status**: Open
**Ticket**: MUT-91 (found by its /review red team)
**Added**: 2026-10-14
**Priority**: Low
**Impact**: ADR-074 makes `.btn`/`.press` with the CSS `scale` property the one press rule. `.update-banner-cta:active { transform: scale(0.98) }` (`UpdateBanner.css:65`) has no reduced-motion override, so it ignores `prefers-reduced-motion`. `.sample-bar-action/-secondary:active { transform: scale(0.97) }` (`SampleDataBar.css:51`) carries its own. MUT-77's landing branch also presses with `transform: scale(var(--press-scale))`; when it merges, `pressFeedback.test.ts` fails on it by design.
**Fix**: Give these controls `.press` and delete their own `:active` transforms and transform transitions. MUT-77 adopts `.press`, and its E2E reads `getComputedStyle(el).scale`, not `transform`.

### TD-128: The portal's after-save notice: overlap with the error toast, focus after "Show latest", Show replaces the filtered URL
**Status**: Open
**Ticket**: MUT-91 (design review findings, kept by D5)
**Added**: 2026-10-14
**Priority**: Low
**Impact**:
- `.hp-toast-info` uses the error toast's fixed slot, so an error toast raised within its 6s (sign-out or download failure) sits on top of it. This is the con D5 accepted.
- "Show latest" unmounts the focused note and focus falls to the page body. Show itself now focuses the note.
- Show replaces the URL's filters (`useReplaceSearch`), so Back can't restore a filter the person had built.
- The memory store looks anchors up by exact id while Postgres compares uuids case-insensitively. Ids are lowercase in practice.
- Show on a list whose filters are already exactly `{ anchor: <that id> }` (and whose refetch errored or hit `MAX_WAIT_MS`) navigates to the same URL, so it neither re-arms nor refetches; the notice goes and the list stays as it was (re-review, confidence 5).
- Coming back to `?anchor=<id>` (Back, a bookmark) after Show's claim can mount the hidden "Saved" status again (re-review, confidence 4).
- During a stale-anchor 404 (the Skeleton shows, not Unreachable), `listInError` is true, so a claimed save's notice can flash for one commit before the anchor drops. Pass `listInError && !anchored.staleAnchor` (final pass, confidence 5).
- No test covers Show re-opening a claim whose list failed (`store.rearm` branch in `SavedNotice`): make the GET succeed after Show and assert the anchored row tints (final pass).
**Fix**:
- Stack both toasts in one fixed flex column, or render the notice through `ToastProvider` with a variant.
- Focus the page heading after "Show latest" (it needs `tabIndex={-1}`).
- Push a history entry for Show.
- Lowercase the anchor in `parseExpenses`/`parseConversions`.
- When the filters already equal `{ anchor }`, have Show re-arm and refetch directly.
- Render the hidden status only in the render where a re-armed save resolves.

### TD-126: A recorded payment can't be corrected or reversed from any session
**Status**: Resolved 2026-10-26 (MUT-453, ADR-206): a person reverses a payment and credits (reduces or cancels) what is owed on rows a person recorded; the drawer note now says a payment can be reversed later. Previously: Open, partly addressed — MUT-223 (2026-10-15, ADR-083) makes a wrong **date** fixable (`PATCH /v1/payments/{id}`, `PATCH /v1/income/{id}`); a wrong **amount** still can't be corrected or reversed. Follow-up ticket for that half still to be filed (MUT-133 design 6A)
**Added**: 2026-10-14 (MUT-133)
**Priority**: Medium — a typo on the most frequent money action is permanent
**Impact**: A payment created by `POST /v1/receivables/{id}/settle` carries an allocation, so `DELETE /v1/income/{id}` refuses it (409), and personal profiles refuse API keys (409 `PERSONAL_PROFILE`), so the Malafat reverse route can't reach it either. The portal's Record payment drawer says "Check the amount: a recorded payment can't be changed yet." and the live line blocks amounts over what's left; smaller mistakes still stick.
**Fix**: a session-side reversal (or correction) for a person's own captured payments on a personal profile — server route + phone + portal — then remove the drawer note (`hosted.settle.honest`).

### TD-125: Portal money-input helpers exist in several local copies
**Status**: In Progress
**Added**: 2026-10-14 (MUT-133, eng review D1 chose not to extract)
**Priority**: Low
**Impact**: ~~four portal currency lists (`FilterControls` and `conversionFormSchema` lack JOD; `ExpenseDrawer` and `incomeForm` include it)~~ **MUT-183 (R4) resolved three of these**: `FilterControls`, `ExpenseDrawer` and the new profile forms now share one `HOSTED_CURRENCIES` (`src/hosted/format/currencies.ts`) with a compile-time exhaustiveness check. `incomeForm.ts`'s own `INCOME_CURRENCIES` (confirmed still present, qa-reconcile) is the one copy left. Two amount validators remain (ExpenseDrawer's strict currency-aware regex vs `incomeForm.parseIncomeAmount`'s lenient parse, R5). ~~three copies of `reasonOf`/`fieldOf`~~ **MUT-183 (R3) resolved `reasonOf`** → `apiErrorReason` in `src/hosted/api/client.ts`, used by all four error mappers (expense, conversion, income, profile) with the three pre-existing mapper test suites passing unmodified. `fieldOf` is still three separate inline reads (`expenseApiErrors`, `conversionApiErrors`, and now a fourth in `profileApiErrors.ts:61`, qa-reconcile finding). The expense and conversion drawers also pass English zod messages straight to Arabic users (income uses i18n keys), and `ExpenseDrawer`'s client/matter `<label htmlFor>` still names nothing (the pickers accept an `id` since MUT-133; ExpenseDrawer doesn't pass it).
**Fix**: fold `incomeForm.ts`'s currency list into `HOSTED_CURRENCIES`, move expense/conversion to `parseIncomeAmount`'s lenient-in/canonical-out helper and i18n-key messages, extract and share one `fieldOf` (four call sites now, not three), and pass `id` to the pickers in ExpenseDrawer. Overlaps TD-117 (conversion JOD).

### TD-124: Only the portal's row action grows to 44px on touch screens
**Status**: Open
**Added**: 2026-10-14 (MUT-133, design 10A)
**Priority**: Low
**Impact**: `Button` `btn-sm` is 32px tall everywhere. MUT-133 scoped a `@media (pointer: coarse)` rule to the portal's Record payment row button (`.hp-row-action`); the local app's `RecordPaymentButton` and every other small button stay under the 44px touch minimum on tablets.
**Fix**: an app-wide coarse-pointer pass in `Button.css` (and an axe/visual check on tablet width), then drop `.hp-row-action`'s override.

### TD-123: A personal-profile receivable 404 invalidates `/v1/me`
**Status**: Accepted
**Added**: 2026-10-14 (MUT-133)
**Priority**: Low
**Impact**: `RecordPaymentDrawer` renders through `QueryView`, which treats any 404 as a possibly lost profile and invalidates `ME_KEY`. A receivable that was removed since the page loaded therefore refetches `/v1/me` once. Harmless (one extra GET, same profile), but not what the 404 means here.
**Fix**: if it ever matters, let `QueryView` take a `notFoundMeansProfile={false}` flag for entity reads.

### TD-122: The global `a:hover` rule out-ranks every single-class link styled as a control
**Status**: Resolved 2026-10-14 on `fix/td-122-classed-link-hover`, landed with `fix/download-page-crash`. Both global rules read `a:not([class]):hover`. The audit of every classed `<a>` (`.claude/designs/td-122-classed-link-hover.md`) found 8 inline text links that relied on the global hover; each now declares its own colour and underline. The proofs are `brand.test.ts` and `qa/specs/web/link-hover.spec.ts` (`@web.brand.link-hover`). The entry was first filed on the MUT-77 branch; when that branch merges, keep this resolved copy.
**Ticket**: MUT-77 (found by `@web.landing.hover-light`)
**Added**: 2026-10-14
**Priority**: Medium
**Impact**: `theme.css` `a:hover { color: var(--link-hover) }` and `index.css` `a:hover { text-decoration: underline }` are (0,1,1), so they beat a single-class link's base rule. A link styled as a control turned link-coloured and underlined on hover unless it set its own `:hover`. That put a purple label on a purple fill: the hero button, Settings › About's `.btn` links, and /download's buttons. The sidebar mark and Home's Needs attention client link also turned purple and underlined.
**Fix**: Done as described in Status.

### TD-121: Safari ignores `prefers-reduced-transparency`, so the landing bar stays frosted there
**Status**: Accepted (MUT-77 D3), re-check when Safari ships the query
**Ticket**: MUT-77
**Added**: 2026-10-14
**Priority**: Low
**Impact**: The landing header is an 85% `--bg` frost with `backdrop-filter`, made solid under `@media (prefers-reduced-transparency: reduce)`. Chromium reports the setting; Safari reportedly doesn't. So a Mac or iPhone Safari visitor who turned on Reduce Transparency still sees the frost. The 85% base keeps text readable.
**Fix**: When Safari supports the media feature, open the landing page in Safari with Reduce Transparency on and confirm the bar is solid. The CSS needs no change. The Chromium proof is `@web.landing.transparency`, through CDP emulation.

### TD-120: A retainer's schedule skips months when it starts on the 29th–31st (or on the 1st, west of UTC)
**Status**: Resolved 2026-10-14. `generateSchedule` steps an integer month index (`year * 12 + month`) from the start date's own year and month, builds each period with `getMonthlyPeriod`/`getQuarterlyPeriod`/`getPaymentDate`, and stops when the period start is past `horizon` (string compare). Four `retainerRepo.test.ts` cases pin it (31st monthly, leap February, 31st quarterly, 1st in New York).
**Added**: 2026-10-14 (found while fixing the retainer "today", TD-014)
**Priority**: Medium
**Impact**: `scheduleGenerator.generateSchedule` (`src/db/retainerRepository.ts`) walks months with `currentDate = new Date(retainer.startDate)` and `currentDate.setMonth(+1)` (or +3). A date-only string parses as UTC midnight, but `setMonth`, `getMonth` and `getFullYear` are local. Starting on 2026-01-31, `setMonth(1)` lands on "Feb 31" = 3 March, so February never gets a projected row, in every timezone. West of UTC a start on the 1st reads as the last day of the previous month locally, so the month after the first is skipped the same way (New York, 2026-01-01: Dec, Jan, Mar, Apr). Missing rows mean missing expected income and nothing to match a payment to.
**Fix**: Step a `{ year, month }` pair (or `dayIndex`-style integer months) instead of a `Date`, and build each period from it with the existing `getMonthlyPeriod`/`getQuarterlyPeriod`/`getPaymentDate` helpers; compare the period start to `horizon` as strings. Test a 31st start (Feb present, and Feb 28/29 payment date clamped) and a 1st start under `atInstantIn('America/New_York', …)`.

### TD-119: Desktop icon art isn't machine-checked, and Claude Design's SVG export drops `<style>`
**Status**: Open
**Ticket**: MUT-104
**Added**: 2026-10-13
**Priority**: Low
**Impact**: `brand-head.test.ts` pins every desktop icon's presence and size and the `icons:desktop` source, but not its pixels: hand-copying the January set back would pass. Separately, Claude Design's export of `favicon.svg` twice came back with classes and no `<style>` (solid black when rendered); the test catches it, but a re-export can't be dropped in as-is.
**Fix**: Add a small PNG decode (zlib inflate + unfilter, or a dev dependency such as `pngjs`) to assert the 128 px icon's corner is transparent and its centre is the cream tile `#FBF1D8`. Ask for SVG exports with styles inlined as `fill` attributes, or keep restyling them by hand.

### TD-118: Brand v2 desktop icon unverified on Windows and on pre-Tahoe macOS; OG card unvalidated until deploy
**Status**: Open
**Ticket**: MUT-104
**Added**: 2026-10-13
**Priority**: Medium
**Impact**: The MUT-104 acceptance criteria name the Windows taskbar and both installers, and a social-card debugger. Neither can run from the Mac release host before a deploy. The full-bleed icon (D2) may also look ~24% larger than its neighbours in a macOS 12–15 Dock.
**Fix**: Basel: install the `build-windows.yml` MSI and NSIS artifacts and check the taskbar, Start menu and installer icons; after the next web deploy, paste `https://mutaba3a.app/` into LinkedIn Post Inspector / opengraph.xyz. If a pre-Tahoe Mac shows an oversized icon and that matters, revisit D2.

### TD-117: Hosted conversions have no JOD support (expenses now do)
**Status**: Resolved 2026-10-14 by MUT-194 (eng D7). `conversionFormSchema.ts` offers USD/ILS/EUR/JOD with a per-leg `superRefine` on `currencyExponent` (7428c63's pattern), and `filters.ts` `CURRENCIES` plus `FilterControls`' `CurrencyFilter` offer JOD. Proofs: `conversionFormSchema.test.ts` (JOD 3 decimals valid, 4 invalid, USD 3 invalid), `ConversionDrawer.test.tsx` (a JOD conversion edits and saves), `ConversionsList.test.tsx` (the filter offers JOD). Side effect: the receivables currency filter offers JOD too.
**Ticket**: MUT-161 (found during build), narrowed after `7428c63` ("hosted currency fix", same day) gave `ExpenseDrawer` full JOD support
**Added**: 2026-10-13
**Priority**: Low
**Impact**: `src/hosted/components/conversionFormSchema.ts`'s `CURRENCY_OPTIONS` and `src/hosted/data/filters.ts`'s `CURRENCIES` are still hardcoded to USD/ILS/EUR, matching `ExpenseDrawer`'s scope as it stood when MUT-161 was built. `ExpenseDrawer.tsx` was fixed independently the same day (widened `CURRENCY_OPTIONS` to include JOD, currency-aware decimal precision via `currencyExponent`) — conversions is now the one hold-out. A JOD conversion created another way (device-session bearer, MUT-64) can't be filtered for in the hosted portal.
**Fix**: Apply `7428c63`'s exact pattern to `conversionFormSchema.ts` (widen `CURRENCY_OPTIONS`, replace the fixed-precision regex with a currency-aware `superRefine`, mirroring `currencyExponent`) and to `filters.ts`'s `CURRENCIES` / the shared `CurrencyFilter` component it feeds.

### TD-115: `server/` audit: 3 highs from `deepmerge-ts` via Prisma's config package
**Status**: Open
**Ticket**: chore/npm-audit-2026-10-13 (found, not fixed)
**Added**: 2026-10-13
**Priority**: Low
**Impact**: `npm audit` in `server/` (own lockfile, `prisma` 6.19.3) reports GHSA-ggr8-5vv4-36mx: `deepmerge-ts` < 8 can exhaust the stack when merging recursive object graphs. It reaches the server through `prisma` → `@prisma/config`, which reads the Prisma config when the CLI runs (generate, migrate). The only fix npm offers is `npm audit fix --force`, which moves `prisma` to 6.12.0, a version npm flags as breaking.
**Fix**: Check whether a 6.x `prisma`/`@prisma/config` release has moved to `deepmerge-ts` ≥ 8. If one has, bump `prisma` and `@prisma/client` together and run `prisma:generate` plus the server suite. If none has, judge whether an `overrides` pin to `deepmerge-ts@^8` is safe for `@prisma/config` (a major across its declared range), or accept the debt: the input is our own config file, not request data.

### TD-114: npm 10.9.8 crashes resolving this tree (`Cannot read properties of null (reading 'edgesOut')`)
**Status**: Open
**Ticket**: chore/npm-audit-2026-10-13
**Added**: 2026-10-13
**Priority**: Low
**Impact**: On Node 22.23.1's bundled npm 10.9.8, `npm audit fix` and any `npm install <pkg>` in the root package crash in arborist's `#loadPeerSet` while resolving `vitest`'s peer set (`jsdom` → optional `canvas`). `npm ci` is unaffected, because it doesn't build an ideal tree. That keeps the release pipeline working, but nobody can change a root dependency with the repo's own npm.
**Fix**: Resolve dependency changes with `npx npm@11.6.2 install …`, which keeps lockfile v3 so npm 10 can still `npm ci` from it. Alternatively, move the toolchain to an npm version without the bug and record it in `engines`/`.nvmrc`. Remove this entry once a plain `npm install` works.

### TD-113: `ImportDataPage.tsx` has no render/integration test at all
**Status**: Open
**Ticket**: none yet (surfaced during MUT-141)
**Added**: 2026-10-13 (MUT-141 build)
**Priority**: Low
**Impact**: `ImportDataPage.tsx` (the live `/settings/import` path) has zero component or integration tests — confirmed while adding MUT-141's new conversion-import branch next to the existing income/expense ones. The new branch inherited that gap: it's covered indirectly (`csvValidation.test.ts` proves a conversion row's shape validates correctly; `csv.test.ts` proves export produces the right columns/values) but there is no test that actually drives the page's upload → preview → validate → import flow end to end for any entity type, conversion included.
**Fix**: stand up a first render/integration test harness for this page (file upload simulation, step-through assertions, a `db.transactions` read-back after import) — a bigger lift than any single ticket's import branch, so it's tracked here rather than attempted piecemeal.

### TD-112: `ImportDataPage.tsx`'s income/expense CSV import ignores per-currency decimal precision
**Status**: Open
**Ticket**: none yet (surfaced during MUT-141)
**Added**: 2026-10-13 (MUT-141 build)
**Priority**: Medium
**Impact**: `ImportDataPage.tsx`'s income and expense CSV-import loops (the live import path — `ImportDataModal.tsx` is dead code, see the `mutaba3a-dead-import-modal-and-transactions-page` project learning) compute `amountMinor` as `Math.round(parseFloat(row.amount) * 100)`, a hardcoded base-100 assumption that predates MUT-140's per-currency-exponent work (ADR-065). A JOD row's amount (3 decimal places) silently rounds to 2 decimals on CSV import through this page — the exact bug class MUT-140 existed to kill, just not reached by that ticket's scope (drawers and shared parsing, not this direct-to-`db.transactions` import write path). MUT-141's own new conversion-import branch, added right next to these two loops, was written currency-aware from day one using `parseAmountToMinor` specifically so it wouldn't repeat this gap.
**Fix**: thread `parseAmountToMinor(row.amount, row.currency as Currency)` into both the income and expense loops, same as the new conversion loop already does. Also worth checking whether `reconcileFeaturesAfterDataLoad`'s empty probe for `conversions` (ADR-068) ever needs revisiting: today a fresh conversion kind can't pre-exist in any database, but a cross-device backup restore containing real conversion rows, imported before the user ever toggles the area on locally, would be hidden behind an off toggle — accepted as out of scope for MUT-141, not yet a reported problem.

*(TD-111/TD-110/TD-109 below were already claimed by MUT-145, merged to main first — this branch's equivalents were renumbered to TD-113/TD-112 above; see CHANGELOG/ADR-068.)*

### TD-111: The per-profile export leaves out payment records, expenses and receipts
**Status**: Open
**Ticket**: MUT-145 / MUT-158 (found while fixing import)
**Added**: 2026-10-13
**Priority**: Medium
**Impact**: Settings → Export (`ExportDataModal`, v2 JSON) writes the profile, clients, projects, transactions, fx rates and retained documents only. Payment records own an entry's paid state (ADR-038/039), so after an export → import round trip a paid entry keeps `status`/`receivedAmountMinor` but has no payment history. `db.expenses`, receipts, recurring rules and categories are not exported at all (retainers no longer exist locally, MUT-226). The full backup in Data tools (`backup.ts`) is unaffected and covers every table.
**Fix**: Extend the v2 export and `importProfileFile` together (remap `paymentRecords.transactionId`, `expenses.profileId/clientId/projectId`, receipts' expense links), with a round-trip test per table. CSV import's expense rows landing in `transactions` is MUT-138.
**Also deferred here (MUT-145 qa-reconcile review, 2026-10-13):**
- **F2, re-import duplicates.** Importing the same file twice (merge, or create for an email-less profile, which `findMatchingProfile` can't match) adds every entry again and doubles owed totals. Merge "adds" by definition, and the old modal did the same. Fix: tag imported rows with their source ID and skip ones already imported into that profile.
- **F4, archived match.** `ImportDataPage` matches against `useBusinessProfiles()`, which excludes archived profiles. A file whose profile is archived therefore defaults to create, and merge can't target it. Fix: match against `list(true)` and say the match is archived (or offer to unarchive).
- `categoryId` on imported transactions points at rows the v2 export doesn't carry. (`linkedProjectedIncomeId` left the type with MUT-226; on an imported old row it is inert.)

### TD-110: BusinessProfileDrawer and ImportDataPage still hard-code English labels
**Status**: Open
**Ticket**: MUT-145
**Added**: 2026-10-13
**Priority**: Low
**Impact**: MUT-145 put every string it added or changed on these screens through i18n (section titles, Default currency, the create/merge choice). The untouched labels are still literal English in an RTL-first app: "Business Name (Arabic) *", "Email", "Phone", "Logo", "Brand Color", "Set as default profile", the drawer titles, and most of ImportDataPage's step copy.
**Fix**: Move the remaining literals to `drawer.businessProfile.*` and `settings.import.*` keys in en and ar.

### TD-109: Document/invoice currency narrow-casts are dead weight once MUT-145 lands
**Status**: Resolved 2026-10-13 by MUT-145 (the document files and their casts are deleted)
**Ticket**: MUT-140 (introduced); resolved by MUT-145
**Added**: 2026-10-13
**Priority**: Low
**Impact**: MUT-140 widened the shared `Currency` type to include JOD. `DocumentDrawer.tsx`, `DocumentFormPage.tsx`, `ProfileDetailPage.tsx`, `BusinessProfileDrawer.tsx`, `RetainerDrawer.tsx`, and `PlanAssumptionDrawer.tsx` each needed `as 'USD' | 'ILS' | 'EUR'` casts at several "assign a wide Currency-typed source into a narrower form field" spots to keep compiling, since those surfaces deliberately don't support JOD. The document-related casts are pure dead weight once MUT-145 (full removal of document/invoice generation) lands — those files disappear entirely. The retainer/plan-assumption/profile-settings casts are not dead weight; they reflect a real, durable scope boundary (JOD stays out of those surfaces) and should stay even after MUT-145.
**Fix**: no action needed before MUT-145 — the casts are correct and harmless in the meantime. When MUT-145 lands, no separate cleanup ticket is needed either, since deleting the files removes the casts along with them.

### TD-107: Enabled-currencies toggle has no control for a currency outside USD/ILS
**Status**: Open
**Ticket**: MUT-139
**Added**: 2026-10-13 (MUT-139 build)
**Priority**: Low
**Impact**: Settings → Currency's "Enabled currencies" toggle (restored by MUT-139, dead code since the initial commit — never shipped live before this) only renders USD/ILS buttons. If `Settings.enabledCurrencies` ever contains a different `Currency` value (only reachable via JSON import of legacy data — no live UI path sets it today), there is no button to turn it off, and the default-currency `<select>` (which iterates `enabledCurrencies` directly) would still list it as a selectable default with no way to remove it from Settings.
**Fix**: either derive the toggle's currency list from the `Currency` union directly instead of a hardcoded `['USD', 'ILS']` array, or validate/strip unsupported currencies on import.

### TD-108: `/settings/import` doesn't use the shared TopBar/breadcrumb component
**Status**: Open
**Ticket**: none yet
**Added**: 2026-10-13 (MUT-139 build)
**Priority**: Low
**Impact**: Every other Settings sub-route (`ProfileDetailPage`) renders through the shared `TopBar` with a `Settings › ...` breadcrumb trail. `ImportDataPage.tsx` has its own hardcoded, non-i18n'd `<div className="page-header"><h1>Import Data</h1></div>` with a plain "← Back to Settings" button instead — functionally it already gets the user back to Settings, but it's a second, inconsistent wayfinding pattern plus a chunk of un-translated UI. Fixing it means replacing the page's whole custom header with `TopBar`, which is a bigger (and visually different) change than a placement fix, so it's logged rather than folded into MUT-139.
**Fix**: convert `ImportDataPage.tsx`'s header to `TopBar` with `breadcrumbs={[{ label: t('nav.settings'), href: '/settings' }, { label: t('settings.data.import') }]}`, and i18n the rest of the page's hardcoded strings while at it (same file, same gap).

### TD-105: seed-demo-account grows its transaction count on a later re-run, not a fixed snapshot
**Status**: Accepted
**Ticket**: MUT-136
**Added**: 2026-10-13 (MUT-136 build)
**Priority**: Low
**Impact**: every seeded income/expense/settle call carries a deterministic Idempotency-Key that embeds the computed date (`seed-<client>-<project>-income-<slug>-<occurredOn>`), so a same-day re-run replays cleanly, but a re-run on a *later* day computes different dates — a different key — and creates a fresh batch on top of the same customers/projects (which dedupe, since their keys don't depend on date). This is deliberate: the alternative (an absolute, fixed fixture date) would eventually make the "Recent entries" screen look stale, and there's no `GET /v1/income` list route a script could use to check "did I already seed this transaction" some other way. The seeded account's record count is only bounded by how often someone actually re-runs the script by hand.
**Fix**: none planned — screenshot tooling, plus (since 2026-10-13) the occasional manual refresh of the store-review account in prod, where a few extra recent entries are harmless. If it ever matters, the fix would be a `GET /v1/income` (or similar) list route the script could use to check existence before creating, replacing the date-keyed Idempotency-Key scheme.

### TD-104: A payment allocation or reversal that loses a deadlock answers 500
**Status**: Resolved 2026-10-15 (MUT-130): `applyAllocations` (create, allocate, settle, filing) and `payments.reverse` lock every receivable in id order before writing, the order the outcome writes use, so the two can't deadlock. A lock conflict that still happens becomes `LockConflict`, answered 409: `PREVIEW_STALE` on record and allocate, `VERSION_MISMATCH` on reverse and settle. API 1.26.2-mut130.
**Ticket**: MUT-130
**Added**: 2026-10-13 (MUT-100 re-review; payments code unchanged, newly reachable)
**Priority**: Low
**Impact**: since MUT-100 the outcome writes lock upfront receivables (id order) and allocations/reversals lock receivables in request order, so the two can deadlock. The outcome side already maps it to 409 (`isLockConflict` → stale); the payments side surfaces Prisma `P2010 / 40P01` as a 500. Nothing is written (rolled back) and the idempotency key is released, so a retry succeeds.
**Fix**: lock receivables in sorted id order in `applyAllocations` / `payments.reverse`, and map `isLockConflict` to a retryable 409 in the payments store methods.

### TD-100: No upper bound on money amounts — an oversized award is a 500, not a 422
**Status**: Resolved 2026-10-15 (MUT-126): `parseMoney` refuses more than `MAX_AMOUNT_MINOR` (999,999,999,999,999 minor units, either sign) with a `MoneyParseError`, which `parseAmount` turns into 422 `AMOUNT_INVALID` with the field. The bound sits in `parseMoney` rather than `parseAmount` because `parseAmount` is its only caller, so every amount is covered either way. API 1.26.1-mut126.
**Ticket**: MUT-126
**Added**: 2026-10-13 (MUT-100 review; pre-existing for every amount)
**Priority**: Low
**Impact**: `parseMoney` accepts any digit count, so an award (or an agreement amount) beyond Postgres BIGINT passes validation and fails inside the write with a Prisma error → 500. Nothing is written; the 5xx releases the idempotency key.
**Fix**: a max-minor bound in `parseAmount` (one place for every caller), 422 `AMOUNT_INVALID`.

### TD-101: Outcome audit events are appended after the write commits
**Status**: Accepted
**Ticket**: MUT-127
**Added**: 2026-10-13 (MUT-100 review; the codebase-wide pattern, cf. TD-090)
**Priority**: Low
**Impact**: `agreement.outcome_recorded` / `outcome_corrected` (the dispute figures, CEO C2) and `receivable.credited` are written after the store transaction and the commission posting. A crash in between leaves the ledger right and those audit rows missing; a retry then meets `OUTCOME_ALREADY_RECORDED`.

### TD-102: One live commission line per agreement is not enforced by the database
**Status**: Accepted
**Ticket**: MUT-128
**Added**: 2026-10-13 (MUT-100 review)
**Priority**: Low
**Impact**: a correction replaces "the" live commission line; two would leave one uncredited. Today the agreement row lock, the version guards and the conditional void make a second impossible, but a partial unique index (`installments(agreementId) WHERE isCommission AND voidedAt IS NULL`) cannot be expressed in the Prisma 6 schema without the migration-drift tests flagging it.

### TD-103: Summaries load installments one agreement (and one project) at a time
**Status**: Open
**Ticket**: MUT-129
**Added**: 2026-10-13 (MUT-100 performance review; pre-existing, widened to CONTINGENCY)
**Priority**: Low
**Impact**: `projectSummary` awaits `listInstallments` per ACTIVE fixed-like agreement, and the customer summary calls it per project with its own proposal and agreement lists: about 3P + A sequential queries.
**Fix**: one `installment.findMany({ agreementId: { in } })` per summary, grouped in memory; load a customer's agreements and proposals once.

### TD-097: Contingency terms are sparse columns on `agreements`, and `CONTINGENCY` is a permanent enum value
**Status**: Accepted
**Added**: 2026-10-13 (MUT-100, CEO review S10)
**Priority**: Low
**Impact**: `agreements` carries seven CONTINGENCY-only nullable columns beside the RECURRING-only block; a CHECK keeps rate and treatment present on CONTINGENCY rows, nothing else enforces the outcome fields' shape. Postgres cannot drop an enum value, so `AgreementType.CONTINGENCY` stays even if the feature is withdrawn.
**Fix if ever needed**: a per-type terms table, when a fourth agreement type arrives.

### TD-098: Rolling the server back past MUT-100 breaks contingency reads and silently turns a contingency create into a FIXED one
**Status**: Accepted
**Added**: 2026-10-13 (MUT-100, CEO review S9)
**Priority**: Medium (operational)
**Impact**: once a CONTINGENCY row exists, an older revision (1) fails every read that returns it — its Prisma client has no `CONTINGENCY` enum value — so that organization's agreement lists and project/customer summaries break; (2) reads commission installments as ordinary ones; (3) strips the unknown `contingency` field from `POST /v1/agreements` and creates a FIXED agreement for the upfront alone. Unreachable until Malafat ships the option (MAL-1077).
**Mitigation**: `server/DEPLOYMENT.md` §6 rollback row: before any CONTINGENCY row exists a rollback is harmless; after, roll forward only.

### TD-099: Two ACTIVE contingency agreements on one project — the summary shows the latest only
**Status**: Accepted
**Added**: 2026-10-13 (MUT-100 plan, risk 4)
**Priority**: Low
**Impact**: nothing prevents a second contingency agreement on a project; `agreed` sums both, but `ProjectSummary.contingency` describes only the latest ACTIVE one, and the PENDING rule holds while any of them awaits an outcome. Documented, not prevented.

### TD-092: Pre-MUT-61 captured payments have no captureSource
**Status**: Accepted
**Added**: 2026-10-12 (MUT-61)
**Priority**: Low
**Impact**: Payments captured before the MUT-61 migration (MUT-65 income, MUT-66 filing, settle) are backfilled `origin: CAPTURE` but keep `captureSource: null`; the surface lived only in `income.received`/`receivable.settled` audit metadata. Malafat's list shows them as captured with no surface. These rows exist only on personal profiles (Malafat-fed profiles refused session payments until MUT-61), and MUT-65/66 are not yet deployed, so production is likely empty.
**Fix if ever needed**: a one-off script copying `metadata.captureSource` from each payment's audit row.

### TD-093: No index for an organization-wide "unallocated phone payments" list
**Status**: Accepted
**Added**: 2026-10-12 (MUT-61)
**Priority**: Low
**Impact**: `GET /v1/payments?origin=capture&allocationState=unallocated` without `customerId` scans the organization's payments (the `[organizationId, createdAt, id]` index orders, nothing narrows `origin`). MAL-1097 lists per client, which `[organizationId, customerId]` serves. Revisit with `@@index([organizationId, origin, status])` if Malafat adds a firm-wide inbox.

### TD-095: A capture refused with a 4xx replays that 4xx for the same Idempotency-Key
**Status**: Open
**Added**: 2026-10-12 (MUT-61 /review; pre-existing behaviour)
**Priority**: Medium (for MUT-68/MUT-123)
**Impact**: `idempotency.ts` stores 4xx responses: Hono's `onError` turns a thrown `ApiError` into a response before `next()` returns, so the release-on-throw path never runs. A state-dependent refusal — `CUSTOMER_NOT_LINKED` until Malafat links the client — replays for ever if the phone's outbox retries with the same key. The phone must mint a new key after any 4xx (an edit-and-resend), or the server must stop storing 4xx. Decide with MUT-68/MUT-123.

### TD-096: Captures that can never be allocated — client-only off-currency, and personal-era captures after connecting
**Status**: Accepted
**Added**: 2026-10-12 (MUT-61 /review)
**Priority**: Low
**Impact**: (1) On a Malafat-fed profile a client-only capture may be in a currency the client owes nothing in (only a named matter fixes the currency). (2) A profile that was personal and later connects Malafat keeps its MUT-65 captures as `origin: CAPTURE`, including clientless ones Malafat cannot allocate (`PAYMENT_HAS_NO_CUSTOMER`); they appear in an unfiltered `?origin=capture&allocationState=unallocated`. MAL-1097 lists per client, so neither shows there. Revisit if Malafat adds a firm-wide queue.

### TD-094: Filing an unsorted Received onto a Malafat-fed profile is still refused
**Status**: Open
**Added**: 2026-10-12 (MUT-61)
**Priority**: Low
**Impact**: `POST /v1/income` now accepts Received on a Malafat-fed profile, but `POST /v1/inbox/{id}/file-as-income` still requires `payments:write` and is refused `READ_ONLY_PROFILE` there (MUT-69's AC relies on this). The two doors now differ for Received. Deliberately out of MUT-61's scope; a follow-up would move file-as-income's Received branch onto `capture` + `incomeCaptureRulesFor` (ADR-048 decision 4 means a separate route or a split by kind).
### TD-088: The colour system needs Safari 16.2+ (oklch, color-mix) and 16.4+ (font-synthesis-weight)
**Status**: Open
**Added**: 2026-10-12 (MUT-102 review, red-team finding)
**Priority**: Low
**Impact**:
- Every brand primitive is `oklch()` (Safari 15.4+), and every derived token is a `color-mix()` (Safari/iOS 16.2+). There is no hex fallback.
- On an older WebKit, such as an un-updated macOS WKWebView behind the Tauri app, or iOS 15:
  - the derived tokens are invalid, so borders, hovers, shadows and the overlay vanish;
  - without oklch, every colour drops to its initial value.
- `font-synthesis-weight: none` needs Safari 16.4; older engines fake a bold on a 600 figure.
- No supported-browser matrix is documented.
**Remediation**: Either document a WebKit 16.2 floor (the desktop app's minimum macOS) and gate unsupported engines, or emit hex fallbacks from the JSON's `hex` values under `@supports not (color: color-mix(in oklab, red, red))`.
**Effort**: Small to document; Medium for fallbacks

### TD-087: The PWA's font cache fills only on the second online load, caches any 200, and is not checked in the built sw.js
**Status**: Open
**Added**: 2026-10-12 (MUT-102 review, performance and red-team findings)
**Priority**: Low
**Impact**:
- `registerSW.js` registers the worker on `load`. The first page's fonts are fetched before it controls the page, so they never reach the `fonts` runtime cache. Offline works only after a second online load; the Netlify `/assets` headers (`max-age=0, must-revalidate`) don't cover the gap.
- The CacheFirst rule stores any 200. After a deploy, an old CSS asking for a font hash that no longer exists gets Netlify's `index.html` fallback with a 200, and that is cached under the font URL for good.
- The PD10 contract (no `.otf` in the precache, a `fonts` runtime route) is tested on the exported `PWA_WORKBOX` only, not on the built `sw.js`.
**Remediation**:
- Match fonts by URL as well as destination, and on `navigator.serviceWorker.ready` post `CACHE_URLS` with the `.otf`/`.woff2` already loaded.
- Add a `cacheWillUpdate` plugin that keeps only `font/*` responses.
- Add an `sw.js` rule to `check-bundles`.
**Effort**: Small

### TD-086: Browser contrast checks are AA only, and axe's undecided contrast nodes are dropped
**Status**: Open
**Added**: 2026-10-12 (MUT-102 review, red-team finding)
**Priority**: Medium
**Impact**:
- `expectOnlyKnownAxeViolations` runs axe's default rules. Its `color-contrast` is AA (4.5:1); the 7:1 rule `color-contrast-enhanced` is off.
- The helper also ignores `incomplete`, where axe puts contrast it cannot decide (images, gradients, overlaps).
- The 7:1 light-text promise (ADR-058) is enforced in Node (`brand.test.ts` › `contrast` and `rendered pairs`), which cannot see:
  - a colour and a background set in different rules;
  - a translucent ground;
  - a literal on a parent.
**Remediation**: In light mode, run `color-contrast-enhanced` (or `withTags(['wcag2aaa'])`) on the acceptance surfaces, with its own known list for MUT-103 to burn down. Report `incomplete` colour-contrast nodes.
**Effort**: Small to wire; the known list depends on MUT-103

### TD-085: The pinned Serif Display files are the third-party copies; web release still needs Thmanyah's written OK
**Status**: Open
**Added**: 2026-10-12 (MUT-102 review, adversarial finding)
**Priority**: Medium (licence)
**Impact**:
- `thmanyah-serif-display-{regular,bold}.otf` are byte-identical to the Flutter copies MUT-105 says came from a third-party site; the licence allows only Thmanyah's official site.
- `src/assets/fonts/thmanyah.sha256.json` pins these bytes, so the guards (`brand.test.ts`, `check-bundles`) enforce them until they are swapped.
- Separately, nothing blocks a web release before the written OK from ask@thmanyah.com for web embedding (a MUT-102 guardrail).
**Remediation**: Download both Serif Display files from Thmanyah's official site, replace them in `src/assets/fonts`, and re-pin `thmanyah.sha256.json` once (MUT-105 does the same for Flutter). Track the written OK on the release checklist.
**Effort**: Small

### TD-084: The bundle checks never run on the paths that ship
**Status**: Partly resolved (2026-10-23, MUT-149): `check-bundles --dist <dir>` exists, and `server/scripts/deploy.sh` runs it on `dist-hosted` right after building the portal it ships. 2026-10-24 (MUT-150): Netlify's command now runs `check-bundles --dist dist-web` after `npm run build:web`. Still open: `deploy.sh`'s `deploy_web` and the desktop path (retired until v2).
**Added**: 2026-10-12 (MUT-102 review, adversarial finding; the origin checks had the same gap since MUT-43)
**Priority**: Medium
**Impact**:
- `scripts/check-bundles.ts` proves several things:
  - no portal code in the local builds;
  - no new origins;
  - since MUT-102, Thmanyah ships unmodified, no font is preloaded, and every CSS `url()` resolves (desktop offline; no Netlify `index.html` answer for a font).
- It runs only through `npm run test:bundles` (`make check-web`/`release-web`).
- Three ship paths skip it, and it fails unless all three dists exist, so it can't simply be appended to one of them:
  - Netlify builds with `npm run build:web` (`netlify.toml`);
  - `deploy.sh`'s `deploy_web` pushes without it;
  - Tauri's `beforeBuildCommand` is `npm run build:desktop`.
**Remediation**: Give `check-bundles` a per-dist mode (`--dist dist-web --rules local`) and run it after each ship build: in the Netlify command, in `deploy.sh`, and in Tauri's `beforeBuildCommand`.
**Effort**: Small

### TD-083: Phone-width layout: the sidebar never collapses, Income overflows, drawers are a fixed 480px
**Status**: Open
**Added**: 2026-10-12 (MUT-102; found by the 375px layout spec, and present on main `530aec2` before Brand v2)
**Priority**: Medium
**Impact**: At 375px the 240px sidebar stays open and the content beside it is clipped inside `<main>`. Income scrolls sideways: its top bar, status tabs and table are about 680px wide (714px with Brand v2's body 16). Every drawer is `--drawer-width` 480px, so it starts 105px off-screen (or ends 105px past the edge in Arabic). `qa/specs/web/brand.spec.ts` annotates the two overflows (`KNOWN_OVERFLOW`) instead of failing; it fails on any other.
**Remediation**: Collapse the sidebar to the rail or a menu below a breakpoint; let the Income table scroll inside its own container and wrap the top bar and tabs; cap drawers at `min(var(--drawer-width), 100vw)`. Remove each `KNOWN_OVERFLOW` entry as it fits. Needs a ticket (the app is desktop-first; the iPhone app is Flutter).
**Effort**: Medium
**Update (2026-10-19, MUT-250):** the Income cap was flaky, not the layout. The compact date column took its width from its widest date, and Thmanyah's digits are proportional, so Income at 375px in Arabic measured 718–736px depending on today's date (726 on 12/10, 727 on 19/10, 734 on 28/09). Compact dates now render through `CompactDate` (Plex Mono, tabular digits): 735px on every date across nine dates spanning the year. `Income@375` and `Income drawer@375` caps are 735 (was 726), and `@web.brand.date-width` pins the width across three dates. The overflow itself (this TD) is unchanged and still open; the local web app is due to retire (MUT-292).
**Update (2026-10-20, MUT-357):** drawers fit now (TD-070 resolved): `Payment drawer@375` is gone from `KNOWN_OVERFLOW`. `Income drawer@375` stays, because Income behind it is still wider than a phone. The sidebar and Income remain open.

### TD-082: The portal sign-in page's language switch sits outside any landmark
**Status**: Open
**Added**: 2026-10-12 (MUT-102; the first portal axe spec)
**Priority**: Low
**Impact**: axe `region` (moderate) on `/sign-in` in both modes: `.hp-signin-top`, the EN/عربي switch above `<main>`, is in no landmark, so screen-reader landmark navigation skips it. Listed in `KNOWN_AXE_VIOLATIONS.portalSignIn`.
**Remediation**: Wrap it in a `<header>` (banner) or move it inside `<main>`; then empty the list. Fits MUT-91 (portal re-cut).
**Effort**: Small

### TD-081: Landing LCP is 628 ms slower on a slow connection with the unmodified Thmanyah files
**Status**: Resolved 2026-10-12 (MUT-102 review, D2). The preload was the whole regression.
  - Medians on `vite preview`, Fast 3G + 4× CPU, 5 cold runs: high-priority preload 4664 ms, `fetchpriority=low` 4356 ms, **no preload 3964 ms**; main is 4116 ms. CLS was 0.009 in all three.
  - The preload is dropped, and `check-bundles` flags an entry that preloads a font. Brand v2's landing now paints faster than main.
**Added**: 2026-10-12 (MUT-102, ADR-058)
**Priority**: Low
**Impact**: `vite preview` builds, landing `/`, Fast 3G + 4× CPU, 5 cold runs: median LCP 4116 ms on main, 4744 ms with Brand v2. The LCP element is the subheadline text; the preloaded Thmanyah Sans 400 `.otf` (236 KB) competes with the JS for bandwidth, where Inter's woff2 subsets were smaller. The licence forbids woff2 conversion and subsetting, so the bytes can't shrink without Thmanyah's permission.
**Remediation**: Measure without the preload on the landing page (the hero text may paint sooner in the fallback face); ask Thmanyah (ask@thmanyah.com, already owed for web embedding) whether a woff2 of the unmodified glyphs is allowed; MUT-108's immutable caching helps repeat visits only.
**Effort**: Small to measure

### TD-080: Input and card borders are below the 3:1 non-text contrast floor
**Status**: Open
**Added**: 2026-10-12 (MUT-102)
**Priority**: Low
**Impact**: `--border` / `--input-border` is the brand `line` (1.18:1 on canvas in light, 1.78:1 in dark). WCAG 1.4.11 asks 3:1 for the boundary of a control that has no other visual cue. Inputs here also differ by fill (`--input-bg` is field-bg), which softens it, but a field on a field-bg surface has no visible edge. axe does not check non-text contrast.
**Remediation**: Decide with the brand whether inputs take `--border-strong` or a darker `line` variant; add the pair to `brand.test.ts` › `contrast` at 3:1.
**Effort**: Small

### TD-079: Brand v2 leaves the legacy names and component literals for MUT-103's sweep
**Status**: Open — narrowed to two items (see 2026-10-13 update below); everything else in the original impact list is resolved
**Added**: 2026-10-12 (MUT-102, ADR-058)
**Priority**: Low
**Impact**: The foundation re-points tokens; components still carry the old system:
- **Legacy size and radius names** alias the brand scale: `--text-xs/sm` → label 13, `--text-base/md/lg` → body 16, `--text-xl/2xl` → headline 20, `--text-3xl/4xl` → title 32; `--radius-xl/2xl/full` → card/hero/pill. Some label/value pairs that differed now match.
- **Layout tokens** (`--sidebar-width`, `--topbar-height`, `--drawer-width`, `--table-row-height`) are defined in both `theme.css` and `index.css` (the later wins; values identical).
- **Headings** that set `--weight-semibold` render with Serif Display's Bold file (no 600), so they look right but compute 600.
- **Amounts** outside the shared components (owed-now, `CurrencyAmounts`, the portal's `.hp-amount`, table `.amount-cell`) are not in Plex Mono: the 40-odd ad-hoc `*-amount`/`*-total` classes.
- **Colour literals** in component CSS: e.g. `.btn-danger { color: white }` on `--error` is 1.52:1 in dark (rose-ink is light there); no AC surface shows one. `CSVValidationPreview.css` still hard-codes its notice colours.
- **48 dead `var()` references** sit in `brand.test.ts`'s `KNOWN_DEAD_REFERENCES` (shrink-only). Six literal-only CSV preview pairs below 7:1 sit in `KNOWN_LITERAL_PAIRS` (shrink-only).
- **Thmanyah has no `tnum` and no ₪.** Sixteen `tabular-nums` rules on body-face text do nothing, and ₪ in body text comes from a system font. Examples:
  - the payment drawer's amount field (`PartialPaymentDrawer.css`);
  - `.record-payment-remaining`;
  - `.table`;
  - the FX readout `$1 = ₪3.06`.

  These amounts belong on `--font-mono`, which has both. A lint should fail a `tabular-nums` rule without a mono family.
- **Non-amount text inside a mono cell inherits Plex Mono.** Examples: the Clients index overdue line inside `.data-table .amount-cell`, and `.client-work-subline`. Arabic falls back to Thmanyah through the mono stack; English sets in mono. Put `--font-mono` on the amount `<bdi>` instead of the cell.
- **Heading sizes collapse.** `index.css` sets `h1`–`h4` to `--text-2xl/xl/lg/md`, which the aliases make 20/20/16/16px, and theme.css's 32px h1 never applies in the app. Map them onto the brand roles.
- **User-chosen business colours.**
  - The default `#3b82f6` with white initials is 3.68:1 in both modes.
  - The field is free text with no format check (zod `z.string()`); `profileAvatarStyle` now ignores an unreadable value.
  - Fix: pick the ink by the colour's luminance, and validate the field.
**Remediation**: MUT-103 migrates call sites to the brand role names, removes the aliases and the duplicate layout block, replaces literals with tokens, puts amounts on `--font-mono`, and empties the allowlist.
**Effort**: Small (down from Large) — only the two items below remain
**Update (2026-10-13)**: Dropdowns are no longer part of this debt. Every raw `<select className="select">` in the app (69 occurrences across 25 files) was migrated to the existing `Select` component (`src/components/ui/Input.tsx`), which was previously wired up only on the dev-only `/theme-demo` route and never reached production. The stale pre-brand `.select` rule in `index.css` and the dead-`var()` `.plan-select`/`.filter-select` rules in `PlanningPage.css`/`RetainersPage.css` were removed. `Select` gained an `invalid?: boolean` prop (style-only error border, no message) for call sites that render their own error text. See [[Pattern: Select Styling]] in PATTERNS.md.
**Update (2026-10-13): MUT-103's sweep is done.** Commits 1–9 on `feature/mut-103-brand-sweep` closed every item above except two, which the owner chose to leave open rather than take on (eng review D2):
- Legacy size/radius aliases: migrated (496 uses across 43 files, including landing and the portal) and deleted from `theme.css`/`FROZEN_THEME_NAMES`, along with the duplicate layout block.
- Layout tokens: `index.css` already pointed at `theme.css`'s by the time this sweep started; no duplicate was left to remove. `--table-row-height` went 44 → 48 (D5), wired onto `.data-table td` as a floor; `brand.spec.ts` asserts a Clients row is ≥ 48px at 1280px.
- Amounts outside the shared components: every `*-amount`/`*-total` class found (the payment drawer, `RecurringOccurrenceCard`, `RecordPaymentButton`, the expenses group/unified/currency-summary totals, and the landing mock's amounts) now carries `--font-mono`; `hp-amount` (portal) and `CurrencyAmounts` already did. A rule that gained mono and still asked for `--weight-semibold`/600+ in the same declaration block dropped to `--weight-medium` — Plex Mono ships no 600/700, so that weight was a faked bold.
- Colour literals: `.btn-danger` and the CSV preview were already fixed before this sweep landed; the rest (index.css, the full `components/ui` kit, drawers, landing, `PrivacyPolicyPage.css`, `HeroSection.css`) are now on tokens. `KNOWN_LITERALS` is empty; the only literals left anywhere are the D4 user-data allowlist (`profileAvatarStyle.ts`'s `DEFAULT_BUSINESS_COLOR`, the demo seed data, the default expense categories).
- The 48 dead `var()` references: the allowlist and the aliases it tracked are both gone; `references` now simply fails on a new one.
- `tabular-nums` without mono: every rule found (all four were in the landing mock) now carries `--font-mono`; `KNOWN_TABULAR_WITHOUT_MONO` is empty.
- Non-amount text inside a mono cell: `.client-work-subline bdi` (not the cell) already carried `--font-mono`, scoped correctly, before this sweep.

**Left open, by decision (eng review D2 — not this sweep's scope):**
- **Heading weights and roles.** `index.css`'s app headings still set `--weight-semibold` (Thmanyah renders its 700 file, so h1–h6 compute 600 but draw bold); `h1`/`h2` there intentionally use a smaller role (`--text-headline`) than the landing page's `theme.css` heading rule (`--text-title`), for a denser cockpit UI. Fixing the weight-vs-rendered mismatch and reconciling the two heading scales is follow-up work, not tracked under a separate ticket yet.
- **User-chosen business colours.** The default `#3b82f6` ink (`USER_COLOR_INK = 'white'` in `profileAvatarStyle.ts`) stays a flat white regardless of the chosen colour's luminance (3.68:1 default; a light user colour could read worse), and the colour field still has no format validation beyond "the browser can paint it." Picking the ink by luminance and validating the hex are both still open.

### TD-068: "All businesses" leftovers from the MUT-89 pre-landing review
**Status**: Open
**Added**: 2026-10-12 (MUT-89, ADR-051; the owner chose to record these rather than fix them)
**Priority**: Low
**Impact**: None of these gives a wrong result in normal use today. Each is a corner of the new lens:
- **Cold start is a few ms slower.** `BusinessesGate` mounts the routed page only after the businesses query answers, and lazy page chunks only start loading when mounted, so the chunk download now waits behind the IndexedDB open plus the businesses read.
- **Extra renders.** `useActiveProfile` (and `useOwedLens` through it) reads the whole profile store and the route flag, so every consumer re-renders once more when navigation crosses Home/Clients.
- **Middle-click on a per-business muted row.** The row sets the working business in its click handler, not in the URL. A middle-click (or a new tab) opens `/income` in the old working business, so it shows another business's "No client" entries.
- **A failed businesses read.** If `useBusinessProfiles` errors, `BusinessesGate` lets pages through with no business, and a blank business reads every record (unassigned and archived-business records too), with no error shown.
- **All turned off from a screen that hides it.** Off Home and Clients the switcher doesn't list All; re-picking the already-checked working business still turns All off (O1's rule).
- **A drawer kept open across Back.** `IncomeDrawer` reads `isAllProfiles` on every render, so if the route changes while it is open it can fill the working business and stop asking.
- **Downgrade.** The profile store is at version 1. An older build reading it resets to the default business and drops the All choice; nothing crashes.
- **Top bar.** Under All the indicator is text only; the single-business indicator has a colour badge.
**Remediation**: in order of value:
- give Income a `profile` search param so the muted row is a plain link;
- show an error state (or hold the gate) when the businesses read fails;
- preload page chunks from the route (`lazyRouteComponent` or a `beforeLoad` preload);
- select store fields narrowly in `useOwedLens`/`useProfileFilter`;
- make re-picking the current working business a no-op for the lens;
- capture `isAllProfiles` once when the drawer opens;
- reuse the switcher's grid glyph in the top-bar indicator.
**Effort**: Small each

### TD-074: `migration-safety`'s hand-kept table list misses five live tables
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Added**: 2026-10-12 (MUT-73, found in the audit; brief decision D10)
**Priority**: Low
**Impact**: `ALL_TABLES` in `src/db/migration-safety.ts` decides what the post-migration snapshot in the `mutaba3a_backup` IndexedDB contains. It has never listed `paymentRecords` or `recurringOccurrences` (nor the plan tables, which Dexie v24 dropped in MUT-226), so those snapshots, including the one the Dexie v21 upgrade writes, hold no payment records. The user-facing JSON backup (`src/db/backup.ts`) is not affected: it reads `db.tables` and is complete. `importBackupFromFile`, the only restore path for these snapshots, has no UI caller. MUT-73 removed the eight sync names from the list and changed nothing else, to keep a deletion ticket from changing a non-sync path.
**Remediation**: Derive the list from `db.tables` (one line), or delete the snapshot machinery if the JSON backup is the only one anyone restores. Either way, add a test that the snapshot covers every table in the schema.
**Effort**: Small

### TD-075: The Malafat OAuth client has no caller
**Status**: Open
**Added**: 2026-10-12 (MUT-73, brief decision D4)
**Priority**: Low (a product decision, not a defect)
**Impact**: `src/services/oauth/` (`connectWorkspace`, `getValidAccessToken`, `disconnectWorkspace`; 570 lines plus 74 test cases) and `src-tauri/src/oauth/` (the loopback listener and its three IPC commands) are only called from tests. They were built (MUT-28) for op-log sync over Malafat OAuth, which ADR-053 took off the roadmap. MUT-73 kept them as the ticket asked and moved them out of the sync tree. Until something calls them, they cost upkeep and a 127.0.0.1 listener's worth of attack surface that never opens, and TD-015 (durable tokens) has nothing to serve.
**Remediation**: Decide whether the desktop app should ever sign in to a Malafat workspace. If yes, ticket the screen that calls `connectWorkspace` (and TD-015 with it). If no, delete both modules, the three commands, the opener plugin and its `*.malafat.app` permission, and `public/.well-known/oauth-client.json`.
**Effort**: Small either way; the decision is the work.
**Update 2026-10-22 (MUT-387)**: the client's identity moved to `https://mtb3a.com/.well-known/oauth-client.json` (ADR-155 amendment), because `mutaba3a.app` was never ours. Still no caller. Deleting the client would also free its `FILE_SCOPED_ORIGINS` entry (`scripts/bundle-rules.ts`), the post-release check `npm run release:oauth-client` and the DEPLOYMENT.md §5a constraints on the apex.

### TD-089: A user's own personal-profile membership can still be revoked
**Status**: Resolved 2026-10-12 (MUT-120 review, D3): `DELETE /admin/v1/users/{id}/memberships/{own personal org}` now answers 409 `PERSONAL_PROFILE`; tests that need the no-membership state revoke at the store.
**Added**: 2026-10-12 (MUT-120)
**Priority**: Low
**Impact**: MUT-120 guarantees every user is *created* with exactly one personal profile and that nobody else can be granted it, but `DELETE /admin/v1/users/{id}/memberships/{personalOrgId}` still removes the owner's own access. The organization (and its `personalOwnerUserId`) survives, so re-granting it restores access; until then `/v1/me` lists no personal profile and the phone (MUT-121) falls back to Unsorted. Operator-only, so it takes a deliberate act.
**Remediation**: Refuse revoking a user's membership of their own personal profile with `personalProfileConflict`, unless an explicit operator flag is added for account wind-down. Several existing tests revoke "every membership" to reach the no-membership state (`inbox-routes.test.ts`, `inbox-isolation.test.ts`, `routes-users.test.ts`); they would need a store-level revoke instead.
**Effort**: Small

### TD-090: Admin audit rows are appended after, not inside, the store transaction
**Status**: Accepted
**Added**: 2026-10-12 (recorded during MUT-120's eng review; the pattern predates it)
**Priority**: Low
**Impact**: Every `/admin/*` route (organizations, API keys, users, memberships) calls `store.audit.append` after the mutation commits. A failed append (database blip between the two statements) leaves a created user, personal profile or key with no `AuditEvent`. MUT-120 follows the existing pattern rather than diverging in one route.
**Remediation**: Give the stores a way to append audit rows inside the same transaction as the mutation (e.g. an `audit` field on the create inputs, or a `withAudit` unit of work), then move all admin routes over together.
**Effort**: Medium (touches every admin route and both store implementations)

### TD-091: Organization timezones are not validated at org creation, and one bad timezone halts reconcile for every organization
**Status**: Accepted
**Added**: 2026-10-12 (MUT-120 review, red team and adversarial pass)
**Priority**: Medium
**Impact**: MUT-120 validates the personal profile's timezone (`CreateUserRequest.timezone` refines with `isValidTimezone`), but `CreateOrganizationRequest.timezone` (`schemas.ts`) is still only `z.string().min(1)`, and there is no route to edit a timezone afterwards. `reconcileAll` (`scripts/reconcile.ts`) calls `todayIn(organization.timezone)` with no per-organization catch, so one invalid zone throws and every organization after it (oldest first) gets no installments or retainer charges posted on that run. Related: `migration-mut59.test.ts` replays every migration through a spawned `prisma db execute` under vitest's 5 s default and times out under a loaded full `npm run test:db` (passes alone); each new migration nudges it closer.
**Remediation**: `.refine(isValidTimezone)` on `CreateOrganizationRequest.timezone`; wrap each organization in `reconcileAll` in try/catch with a logged error line and a non-zero exit at the end; give the mut59 cases an explicit timeout (e.g. 30 s).
**Effort**: Small

### TD-077: The after-save message is the existing floating Toast, not design review's anchored strip
**Status**: Accepted
**Added**: 2026-10-12 (MUT-81, ADR-057 point 6; design review decision 5B)
**Priority**: Low
**Impact**: Brief decision A1 (epic MUT-74) says "nothing floats over content," and MUT-79 shipped it for the FX widget, theme toggle and the Mac-app bar. MUT-81's `/plan-design-review` pass found the same tension in its own message and proposed an anchored strip in flow above the list instead (`SavedFlashStrip`, decision 5B), which also has room to say *why* a row is missing (its own filter, another business, a page number) rather than only that it is. The build reused `Toast` instead: none of the ticket's five literal acceptance criteria name a presentation surface, and `Toast` already has `role="status"`, `aria-live`, and action support, so it satisfies all five.
**Remediation**: Build `SavedFlashStrip` per the design review's decisions 5B/6A/9A/4A/2A (`.claude/designs/mut-81-after-save-feedback.md`) and swap it in for the Toast call in `SavedFlashAnnouncer`. The underlying store (`savedFlashStore.ts`) needs no change; only the announcer's render branch for the unclaimed case does.
**Effort**: Medium (one new component, its styles, and the responsive/RTL cases the design review specified)

### TD-078: MUT-81's design-review refinements are unbuilt — pagination, the Owed-now tick, currency-block collapse, and a non-Home focus chain
**Status**: Accepted
**Added**: 2026-10-12 (MUT-81)
**Priority**: Low
**Impact**: `.claude/designs/mut-81-after-save-feedback.md` carries several approved decisions beyond the ticket's five literal acceptance criteria that this build did not implement:
- **Pagination** (D7/D8/11A) for `ClientWorkSection` and `IncomePage`, both still defaulting to All Time with no bound — `src/components/ui/Pagination.tsx` still has zero UI callers. This was itself a scope addition the eng review pulled into MUT-81 from an unrelated performance finding, not part of the original ticket.
- **The Owed-now count-up tick** (design 1A/3A) when a save changes the figure — `OwedNowSummary` still snaps to the new value.
- **Currency-block collapse** (design 3A, eng review D9A's `captureBlockExit`) when a save clears or opens a currency entirely.
- **A dedicated keyboard-focus chain** (design 10A) for the client profile, `/income`, and Show's cross-navigation — ADR-055 §6 already covers Home's full-payment path; the other three screens have no equivalent today, so a keyboard user's focus can fall to the page after a save there.
**Remediation**: Each is independently buildable against the landed `savedFlashStore`/`useSavedFlashRows` mechanism; none requires touching it. Pick up from the named design decisions.
**Effort**: Medium in total (pagination and the focus chain are the two with real behavioural weight; the tick and the block collapse are polish)

### TD-076: An untitled entry reads "—" on Income and "Untitled" on the client profile, and only titled rows open from the keyboard
**Status**: Open
**Added**: 2026-10-12 (MUT-62)
**Priority**: Low
**Impact**:
- **Two words for untitled.** On `/income` and the project page's Transactions tab, an untitled entry shows a dash (`EMPTY_CELL`), as MUT-62's acceptance criteria ask. The client profile's Work list (MUT-3) shows "Untitled" (`clients.profile.work.untitled`) for the same entry. The owner chose the dash for `/income` on 2026-10-12 and asked that the profile not be changed.
- **No full title on the profile.** The profile's Work list cuts long titles with CSS only. Its full text shows neither on hover nor on focus, unlike `TruncatedTitle`.
- **Untitled rows can't be opened from the keyboard.** The rows of all three tables are mouse-only (`tr onClick`). MUT-62's title button gives a titled entry a keyboard path, but an untitled row's dash is plain text, so it has none.

**Remediation**:
1. Decide one word for untitled (dash or "Untitled") and use it in all three lists.
2. Move the profile's Work list onto `TruncatedTitle`, keeping its project tag beside the title.
3. Give an untitled row a keyboard path: a `TruncatedTitle`-style button showing the dash, named by `clients.profile.work.untitled`, or a focusable row.

**Effort**: Small

### TD-064: MUT-82's leftovers around Home's in-place payment
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Added**: 2026-10-12 (MUT-82)
**Priority**: Low to Medium (item 1 is Medium: it is the sample path visitors take)
**Impact**: Held back to keep MUT-82 to H1:
1. **Undo on an entry with an uncovered received amount** (sample data, TD-063; legacy data, MUT-60) restores the record-derived state, not the seeded number. The save already drops the uncovered part, because `recalculateReceivedAmount` sums records only; deleting the record then leaves `receivedAmountMinor` at what the records cover. **Legacy-data half fixed 2026-10-13 (MUT-60):** the v23 backfill gives every uncovered real-user entry a record. The sample-data half was fixed 2026-10-15 (MUT-95): the seed writes the records itself.
2. **`useAttentionReceivables` has no app consumer.** Home selects its list from `useReceivables` (ADR-055). Both copies (`useQueries.ts`, `useIncomeQueries.ts`) and their tests remain, and so does `transactionRepo.getAttentionReceivables` in the repository interface (it now calls the shared selector). Not deleted here: `useQueries.ts` was MUT-73's area while this lane was open.
3. **Home's Recent payments rows** still open their client by mouse only (Needs attention's rows gained a link), and at 375 px the date and amount squeeze the client column to one letter.
4. **Toasts and assistive technology.** `ToastContainer` mounts with its first toast, so its `role="status"` region is not in the page before the message and some screen readers won't announce it. Undo has no keyboard shortcut and sits at the end of the tab order; MUT-82 only pauses the timer once focus or the pointer reaches it.
5. ~~**The bidi isolate helper is copied four times** (`PartialPaymentDrawer`, `IncomeDrawer`, `OwedNowSummary`, `HomeNeedsAttention`).~~ **Done 2026-10-13 (MUT-110):** also found copied in `RecurringAttentionList` and `RecurringMarkPaidDrawer` (6 sites total, not 4). Consolidated to two shared helpers in `lib/utils.ts`: `isolate()` (FSI, names) and the new `isolateAmount()` (LRI, amounts) -- the private copies were all FSI, which is wrong for an Arabic-formatted amount (see MUT-110, a real bug this duplication caused).
6. **Untested lines.** `exitSnapshot`'s id stripping (found in the browser after the owner paused new tests) has no unit test; the integration test drives the flow but not a drawer opened during another's exit.
7. ~~**The browser spec is not in `qa/`.**~~ **Done 2026-10-12:** recovered from checkpoint `660ba96` and ported as `web.home.attention-pay-{full,partial,reduced-motion,rtl}` (`qa/specs/web/home.spec.ts`); the axe check runs inside the full-payment flow. TEST_PLAN § MUT-82.
**Remediation**: 1 with TD-063 / MUT-60. 2: MUT-73 has landed, so delete both hooks and their tests, and `getAttentionReceivables` if nothing else reads it. 3: give Recent payments the same link cell and the container-query layout (`HomeNeedsAttention.css`). 4: keep the toast region mounted and empty; consider Cmd/Ctrl+Z for the Undo showing. 5: done. 6: add an `exitSnapshot.test.ts` case: a clone has no `[id]`. 7: done.
**Effort**: Small each

### TD-066: Income's Received / Unpaid strip ignores the page's filters
**Status**: Open
**Added**: 2026-10-12 (MUT-83, seen in the browser check)
**Priority**: Low
**Impact**: The strip above the Income list is `useOverviewTotalsByCurrency(dateFrom, dateTo, profileId)`. It follows the period, but not the status tab, the search or MUT-83's client scope. It also counts archived income (TD-030's lineage). So `/income?client=none`, opened from the Clients list's "No client" row, shows the whole business's Unpaid (₪43,388.8 in the sample) above a one-row list of ₪500, and that Unpaid differs from Owed now. This predates MUT-83, which only made the client-scoped view reachable.
**Remediation**: Either make the strip follow the list's filters (one read over the same `useIncome` filters, with Unpaid as `summarizeOwedByCurrency`), or label it as the whole period's figures. Decide with whoever next touches Income's layout.
**Effort**: Small

### TD-065: A shared client's row on Clients can show less than its profile page
**Status**: Open (accepted for now; revisit with MUT-89)
**Added**: 2026-10-12 (MUT-83, ADR-049)
**Priority**: Low
**Impact**: Since ADR-049, each business's Clients list counts only that business's entries. The client profile page (`/clients/:id`) still adds up the client's entries in every business: Owed now, Work and billing, Payments. For a client shared across businesses, a row can say $700 while the profile says $1,500. The owner accepted this trade-off for parity with Home. The row's cross-profile badges ("N entries" per other business) hint at it, but nothing on the profile says which business each figure belongs to.
**Remediation**: With MUT-89 ("All businesses" lens, business tags on rows), give the profile page the same business context: tag each entry and payment with its business, or show Owed now per business when the client has entries in more than one. Don't scope the profile to one business without an owner decision: it is the one place that shows everything a client owes.
**Update 2026-10-12 (MUT-89, ADR-051)**: the owner deferred profile-page tags (O6). With All businesses on, a shared client's row now counts every business, so it equals the profile page; the gap remains only in the single-business view.
**Effort**: Medium

### TD-069: Expenses Needs attention only looks back 90 days
**Status**: Resolved 2026-10-15 (MUT-96, owner chose option 1): `getDueOccurrences` looks back to the earliest active rule's start and keeps, per rule, only payments after its last resolved one (paid or skipped). A row with more than 6 missed payments reads "N payments since <Mon YYYY> not marked" instead of naming every month; the total counts them all. The 6 is our call, not the owner's yet.
**Added**: 2026-10-12 (MUT-87)
**Priority**: Medium
**Impact**: `getDueOccurrences` (`src/services/recurringExpenseService.ts`) asks for occurrences from 90 days ago to 30 days ahead. A payment missed more than 90 days ago never appears, so a rule started six months ago and never marked shows "Aug, Sep, Oct not marked" and silently drops April to July. MUT-87's one-row-per-rule now names the months, which makes the gap visible but does not cause it. The window predates MUT-87; changing it is a product decision (how far back should "not marked" reach: the rule's start, the last resolved payment, a fixed year?).
**Remediation**: Decide the window with the owner. The likely answer is "since the rule's start date, or the day after its last resolved payment", which needs no new storage: `generateExpectedDates` already clamps to the rule's start. Check the cost for a long-running rule (at most twelve rows a year per rule).
**Effort**: Small once decided

### TD-070: The shared drawer is 480 px wide on a 375 px phone
**Status**: Resolved 2026-10-20 (MUT-357)
**Added**: 2026-10-12 (found while checking MUT-87 at 375 px)
**Priority**: Medium
**Impact**: `.drawer` takes `width: var(--drawer-width)` (480 px) with no `max-width`, so at phone width every drawer is wider than the screen. In LTR its start edge (the title, the checkboxes) is cut off; in RTL its end edge is. `document.scrollWidth` stays 375, so nothing scrolls to reveal it. Seen on `RecurringMarkPaidDrawer` (MUT-87), and the same for the income, expense and payment drawers. MUT-87 may not touch the shared `Drawer` (MUT-80 rewrote its internals in parallel), so it is logged here.
**Remediation**: In the shared drawer CSS, `width: min(var(--drawer-width), 100vw)` (and check MUT-80's drag offsets use the rendered width, not the variable). Verify at 375 px in English and Arabic on the income drawer and the mark-paid drawer.
**Effort**: Small
**Resolution**: MUT-357 (2026-10-20) found it again in the hosted portal, where Arabic is the default (ADR-077): the RTL drawer lost its title and Save. `.drawer` in `src/index.css` now has `max-width: 100%` (the viewport, for a fixed panel; unlike `100vw` it leaves out a desktop scrollbar). MUT-80's motion already measures `offsetWidth`, so drag, release and exit follow the rendered width. Guarded by `src/styles/__tests__/drawerFit.test.ts` and `@portal.direction.drawer-phone-ar`/`-en`; `qa/specs/web/brand.spec.ts` no longer allows the payment drawer's 480px at 375px.

### TD-072: The portal's vendored API types have been stale since MUT-65
**Status**: Resolved 2026-10-12
**Added**: 2026-10-12 (found running MUT-66's gates)
**Priority**: Medium
**Impact**: `src/hosted/api/schema.d.ts` is generated from `server/openapi/openapi.yaml` by `npm run hosted:types`, but was not regenerated when MUT-65 landed. Regenerating it now produces ~1,040 changed lines and surfaces two real type errors the portal has been compiling past: `PaymentsList.tsx:39` and `ReceivablesList.tsx:37` pass `string | null` where `string` is required, because MUT-65 made `Payment.customerId` and `Receivable.projectId` nullable. The portal is reading those fields as if they can never be null. MUT-66 deliberately left the file alone — its design scopes it to the server, and regenerating would have dragged MUT-65's portal fixes into this ticket — so root `typecheck` still passes against the stale file.
**Resolution**: Ran `npm run hosted:types`; both call sites now guard the null id before the `Map.get` lookup (`PaymentsList.tsx` customer lookup, `ReceivablesList.tsx` matter lookup), falling back to the existing "—" rendering. `hosted:types:check` already exists (package.json, wired into the Makefile gates) and now passes against the regenerated file.
**Effort**: Small

### TD-073: Suites time out under full parallel load, because the 5 s default is tuned for isolation
**Status**: Open
**Added**: 2026-10-12 (found running MUT-66's gates)
**Priority**: Low
**Impact**: Three suites fail intermittently in a full run and pass every time in isolation. `migration-mut59.test.ts` (5 tests) times out at the 5,000 ms default in `npm run test:db` but passes 5/5 with `--testTimeout=60000`; it shells out to `createdb`/`dropdb` and applies the whole migration history per test. `IncomeDrawer.test.tsx` times out in the root run and passes 54/54 alone, where it alone takes 12.7 s. Separately, `routes-m6`'s audit-pagination assertion failed once in four full runs: it writes `payment.recorded` then `payment.reversed`, both stamped `createdAt: new Date()` by the memory store, and when the two land in the same millisecond the keyset tiebreaker is a random UUID, making the order a coin flip. None of these is a product defect, but they make a green run a matter of luck and train the eye to ignore red.
**Remediation**: Raise `testTimeout` for the DB-backed and heavy component suites (per-file `describe` options or a vitest project config) rather than globally. For `routes-m6`, advance the harness clock between the two audited writes so the ordering is determined by time rather than by UUID.
**Update 2026-10-13**: `make release full`'s `release-web` leg hit the same pattern — `ConversionDrawer.test.tsx`, `ExpenseDrawer.oneTimeFields.test.tsx`, `visitorSample.test.ts`, `ProfileSwitcher.test.tsx` and `SavedFlashAnnouncer.test.tsx` all timed out in the root `npm run test:run` (238 files on 11 cores) and passed every time alone or in a small group. Applied the same `vi.setConfig({ testTimeout: 15_000 })` per-file override already used by the `migration-mut*` suites (the DB suites' 60 s is tuned for `createdb`/`dropdb`; 15 s is proportionate for a Dexie round-trip + userEvent render). Still open: `IncomeDrawer.test.tsx` and the `routes-m6` ordering race are untouched, and more component/demo tests can hit the same ceiling as the suite grows — a vitest `projects` config with a higher default timeout for `src/**` component/demo tests would close this for good instead of patching file by file.
**Update 2026-10-13 (MUT-47, D9 bounded investigation)**: `IncomeDrawer.test.tsx`'s MUT-89 AC4 case ("offers to create a new client only once a business is chosen") failed once in a root run on main a48f72d: `findByRole('option', { name: /Brand New Co/ })` not found, the file taking 78 s in a run that took 227 s overall. The same suite on the MUT-47 branch ran green in 49 s (246 files, 3536 tests); the file passed alone, in `src/components src/pages` runs twice, and three times under 22 busy-loop processes on 11 cores (17–23 s per file). Not a component race: `ClientTypeahead`'s "Create new" option is computed synchronously from `inputValue` and `canCreate`, with no query or timer between `selectOptions` and the click. The failing wait is `asyncUtilTimeout` (3 s, `src/test/setup.ts:10`), not the 5 s test timeout, so the per-file `testTimeout` patch does not cover it; the remediation above (a vitest `projects` config for component suites, or a higher `asyncUtilTimeout` there) is still the fix. The 227 s run coincided with other sessions' suites on the same machine.
**Update 2026-10-28 (MUT-479)**: `migration-mut100.test.ts` replays every migration after MUT-100 through one `prisma db execute` spawn each (40 by now), so its runtime grows with the history and with machine load: it timed out at 60 s in a full run and alone (117 s at load 25 on 11 cores). Raised that file's `testTimeout` to 240 s. The lasting fix is to apply the tail of the history in one spawn per transaction batch, or through `prisma migrate deploy` on the scratch database, rather than raising the ceiling again.
### TD-063: Sample part-paid entries have a received amount but no payment record, so paying one raises Owed now
**Status**: Resolved 2026-10-15 (MUT-95): `demoData.seed` writes a `demo_payment_` record for every paid and part-paid sample entry, by the v23 backfill's rule (`uncoveredPaymentAmount`), dated on the entry's paid or issue date and never after today. `removeDemoData` deletes every payment on a sample entry.
**Added**: 2026-10-12 (MUT-86, found in the browser on `/app/clients?sample=1`)
**Priority**: Medium. This is the path the landing page's "Paid? Two taps." chapter sends visitors down.
**Impact**: `src/demo/seedData/transactions.ts` (from line 319) seeds part-paid entries with `receivedAmountMinor` set and no `PaymentRecord`. The first payment recorded on one runs `recalculateReceivedAmount`, which sums the records alone and so drops the seeded part. For example, an entry of ₪6,300 with ₪2,298.72 received and ₪4,001.28 left took a ₪2,000 payment and showed ₪4,300 left. The client's Owed now went from ₪6,901.28 up to ₪7,200, and the entry's "Recorded on the entry" row disappeared from Payments. The repository's overpayment guard also counts records only, so it allows more than the drawer does on such an entry. This predates MUT-86; the old drawer did the same. Real data rarely reaches it, because the legacy migration wrote "Migrated from accumulated total" records. TD-029 / MUT-60 is the general case (received money with no record).
**Remediation**: Have the seed write one `PaymentRecord` per part-paid entry, dated before today, instead of a bare `receivedAmountMinor`. MUT-60's backfill, a record per uncovered received amount, would also cover it.
**Effort**: Small (the seed); Medium (with MUT-60)

### TD-062: `formatAmount` prints a lone tenth ("₪887.5")
**Status**: Open
**Added**: 2026-10-12 (MUT-86)
**Priority**: Low
**Impact**: `formatAmount` (`src/lib/utils.ts`) formats with `minimumFractionDigits: 0, maximumFractionDigits: 2`, so ₪887.50 prints "₪887.5". The brief flagged it on the payment drawer's chips, which MUT-86 removed. The same output shows wherever an amount has cents ending in zero: the drawer's new title ("Record Payment · $887.5 left"), the row's Record Payment button, tables and Owed now. Tests pin the current output (`RecordPaymentButton.test.tsx` "₪70.5", `Numeric.test.tsx` "$100.5"). The drawer's amount field is not affected: `minorToAmountInput` writes "887.50".
**Remediation**: Print 0 decimals for whole amounts and 2 otherwise, using two cached formatters keyed by `amountMinor % 100 === 0`. Update the two pinned tests. This is a shared formatter, so make the change in one pass (MUT-92's craft bundle is the natural home) and check the hosted portal's own formatter too.

**Effort**: Small

### TD-071: `src/lib/aggregations.ts` and its forecast types have never had an app consumer
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Added**: 2026-10-12 (found during MUT-58's consumer audit)
**Priority**: Low
**Impact**: `src/lib/aggregations.ts` (556 lines: `calculateForecastKPIs`, `calculateMonthActuals`, `calculateRunningBalance`, the `findUnpaidIncome*` finders and their date helpers) is imported only by its own 60-test file. It was added unwired in `9fb9fd7` ("redesign"); the forecast strip computed its own copy instead. The "Forecast KPI Types" block in `src/types/index.ts` (`AmountByCurrency`, `ForecastOptions`, `ForecastKPIs`, `MonthActuals`) is read only by that file, and `AttentionItem` by nothing; its comment still says it replaces `GuidanceItem`, which MUT-58 deleted. Not to be confused with `src/db/aggregations.ts`, which is live (`summarizeOwedByCurrency`, ADR-033). MUT-58 left all of it alone because the money-event read side never kept it alive.
**Remediation**: Delete `src/lib/aggregations.ts`, its test and the five types, and add the paths to a guard test like `noDeadMoneyEventModules.test.ts`. Re-grep first: a future forecast ticket may want to wire it in instead.
**Effort**: Small

### TD-058: `src/hosted/api/schema.d.ts` is stale on `main`, and regenerating it breaks the hosted typecheck
**Status**: Resolved 2026-10-12
**Added**: 2026-10-12 (found by the first `make check-web` run, ADR-043)
**Priority**: High — it blocks `make release web`
**Impact**: `npm run hosted:types:check` fails on `main`. MUT-65 changed `server/openapi/openapi.yaml` (commits `7382c56`, `ac3817f`, merge `8ef2df0`) without regenerating the portal's client types, which were last written at MUT-64 (`8840f1c`). The drift is 382 insertions: the new `POST /v1/receivables/{receivableId}/settle` path, the session-may-create wording on customers and projects, and — the part that matters — `Receivable.projectId` and `Payment.customerId` becoming nullable. So this is not a stale generated file to refresh and forget: running `npm run hosted:types` makes `npm run typecheck` fail with two real errors, `src/hosted/pages/views/ReceivablesList.tsx:37` and `PaymentsList.tsx:39`, both `Argument of type 'string | null' is not assignable to parameter of type 'string'`. The portal reads fields the API may now return as null. Shipped portal code has the same gap at runtime; it is only invisible because the types were never regenerated.
**Resolution**: Regenerated `schema.d.ts` via `npm run hosted:types` (1,038 insertions / 129 deletions against the current `openapi.yaml`). Fixed both views: a null `customerId`/`projectId` now renders "—" instead of being passed into `Map.get`, matching the existing missing-name fallback. `hosted:types:check`, `typecheck`, `lint`, and the hosted test suite (145 tests) all pass. `hosted:types:check` was already wired into the Makefile gates, so no CI change was needed.
**Effort**: Small–Medium (the regeneration is one command; the two views need a product decision about what a missing client or matter looks like)
### TD-057: Settings' Data Tools sits outside the page's scroll area and squeezes it
**Status**: Open
**Added**: 2026-10-12 (found while checking the TD-009 fixes in the browser)
**Priority**: Medium
**Impact**: `SettingsPage` renders `<DataToolsSection />` after `.page-content`, as a sibling inside `.main-content`, which is a flex column with `overflow: hidden`. Data Tools takes its full natural height, so `.page-content`, the only scroll container, gets what's left. In an 800×600 window that was 276 px, about a third of the screen, for Language through Desktop App. Data Tools itself doesn't scroll and drops the page padding: it sits flush against the sidebar. The cause predates TD-009, which didn't change the layout.
**Remediation**: Render `DataToolsSection` inside `.page-content`, after Desktop App, as one of its sections. Check that its `h2` and the padding match the other sections, and that the e2e Settings and axe specs still pass.
**Effort**: Small

### TD-054: The test suite fails under Node 25+ (Homebrew's default `node`)
**Status**: Open
**Added**: 2026-10-12 (MUT-79)
**Priority**: Medium
**Impact**: Node 25+ defines its own `localStorage` global (Web Storage), which is undefined without `--localstorage-file`, and it hides jsdom's. Every test that touches `localStorage` then fails with "Cannot read properties of undefined", including unchanged main (`SidebarNav.features.test.tsx` fails 32 of 32). On this machine `/opt/homebrew/bin/node` (26.5.1) comes before nvm's, so a plain `npx vitest run` fails. CI pins Node 22, where everything passes. MUT-79 ran its gate with nvm's Node 22.
**Remediation**: Either pass `--no-experimental-webstorage` to the test workers (checked: `NODE_OPTIONS=--no-experimental-webstorage` makes the suite pass on 26.5.1), for example through vitest's `execArgv`, or pin Node 22 with `.nvmrc` plus `engines`. Doing both is fine.
**Effort**: Small

### TD-052: Malafat's vendored OpenAPI contract not re-verified against the new deviceSession scheme
**Status**: Open
**Added**: 2026-10-12 (MUT-64)
**Priority**: Low
**Impact**: MUT-64 adds a `deviceSession` bearer security scheme to the published OpenAPI contract (pure addition — no existing scheme changes shape, Malafat only ever uses `apiKey`). ADR-037 decision 9 set the precedent that a contract change gets Malafat's vendored parser refreshed and confirmed tolerant before it ships; that verification lives in the Malafat repo, outside this one's reach, and wasn't run as part of this ticket.
**Remediation**: before the next deploy that includes this change, refresh Malafat's vendored envelope from `server/openapi/openapi.yaml` and confirm its parser doesn't choke on the unrecognized scheme name. Very likely a non-event given the addition is purely additive. **MUT-65 note (2026-10-12):** this same un-reverified contract also now carries MUT-65's two nullability changes — `ReceivableSchema.projectId` and `PaymentSchema.customerId` went required → nullable, and `ReceivableSchema` gained `title`. A Malafat client deserializing those into non-optional types would break, so the refresh below must cover both tickets' changes, not just the `deviceSession` scheme.

### TD-055: MUT-65's P2 review findings, deliberately left for a later pass
**Status**: Open
**Added**: 2026-10-12 (MUT-65 post-review pass)
**Priority**: Low — none is exploitable on its own; each is a sharp edge, not a hole
**Impact**: The MUT-65 reviews raised four P1s (all fixed in the post-review
pass — see CHANGELOG) and this P2 list, held back under an explicit scope
guard so the four fixes stayed reviewable:
1. `repositories/memory.ts` FK checks look entities up by id without
   re-asserting `organizationId` on some paths, so the memory store is more
   permissive than Prisma's real foreign keys. Test-fidelity risk only.
2. A `requestId` field carried on an input type that nothing reads.
3. `GET /v1/me`'s `access` map advertises `read-write` on domains that have
   no PATCH route, so "write" overstates what the session can actually do.
4. The organization-independent-route guard is permissive by default rather
   than listing what may skip the organization check.
5. `dueDate` is unbounded — a capture can set one centuries out.
6. The income request schema is a flat object with `kind`, not a
   discriminated union, so Zod cannot refuse `kind: 'received'` carrying
   `dueDate`; the route checks by hand instead.
7. `sessionAccess()` / `sessionScopes()` are dead exports, superseded by the
   `…For` variants MUT-65 introduced.
**Fix**: one cleanup ticket, or fold each into whichever ticket next touches
that file. Nothing here blocks MUT-65 shipping.

### TD-056: The hosted portal's "income isn't recorded" copy is now false for personal profiles
**Status**: Resolved 2026-10-14. MUT-93 fixed the copy; MUT-133 gave a personal profile its write affordances (Add income, Record payment) and removed its notice.
**Added**: 2026-10-12 (MUT-65)
**Priority**: Medium — a false statement in the product's own UI
**Impact**: `hosted-portal.md` §7.4 and `src/hosted/i18n/en.json:85` hard-code
*"Income isn't recorded on hosted profiles yet. This profile is for
expenses."* for a read-only domain. After MUT-65, a personal profile's income
**is** recorded — by the user, through the phone capture app — so the string
is wrong, and the portal's read-only affordances (`§7.4`'s suppressed
"Record payment"/edit actions) arguably should unsuppress for a personal
profile too. This is `src/hosted/**` portal-UI work (copy + a real UX call
on whether to also enable editing, not just reword a sentence), a different
module than this ticket's `server/` scope and large enough to be its own
pass. Filed as MUT-93 rather than folded in, the way MUT-44's CSP gap was
left for MUT-45 to pick up.
**Fix**: reword `hosted.*` copy to reflect the mechanism `GET /v1/me`'s
`access` map already publishes per profile (MUT-65 made this mechanically
correct; only the portal's own prose and affordances are stale), decide
whether the portal gains write UI for a personal profile's income in the
same pass or a later one.

### TD-053: Owed capture is always OUT_OF_SCOPE VAT, never the organization's real rate
**Status**: Accepted
**Added**: 2026-10-12 (MUT-65)
**Priority**: Low until VAT-aware personal capture is actually requested
**Impact**: `income/compose.ts`'s `owedVatFields` always returns
`{ vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0 }` regardless of any
`VatRate` configured on the organization — a deliberate simplification named
in the design brief, not an oversight. A personal profile has no VAT
settings UI, and the phone capture app's keypad flow (MUT-68) does not
describe a VAT field; computing a real rate would need both to exist first.
**Fix**: if VAT-aware personal capture is wanted, it is its own ticket
(capture-app VAT field + compose.ts + a product decision on whether
`vatTreatment` becomes configurable per personal profile) — not a silent
addition to this one. Explicitly not folded in here (scope guard).

### TD-051: A first run stacks two first-run surfaces
**Status**: Open
**Added**: 2026-10-12 (MUT-78)
**Priority**: Low
**Impact**: With no business profile, Home renders its "Get Started" onboarding card and `WelcomeModal` opens on top of it, so a first run shows two competing first steps. Seen after "Start with your own" (MUT-78), but true of any fresh install.
**Remediation**: one first-run surface: either the Welcome dialog creates/skips the profile and then the card guides, or the card absorbs the profile step. Out of MUT-74's scope.

### TD-050: The document page's payment-request actions fail silently
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Added**: 2026-10-12 (MUT-5 final pass)
**Priority**: Low
**Impact**: `useRecordPaymentForRequest`, `useVoidPaymentRequest` and `useCreatePaymentRequest` (`src/hooks/useQueries.ts`) have no `onError`, `DocumentDetailPage` never reads the mutation error, and the app's `QueryClient` has no global mutation error handler. When the repository refuses (a payment record error, a locked entry, an IndexedDB failure), the click does nothing and the document keeps its status. The final pass fixed the one known trigger (the future-date check west of UTC), not the silence.
**Remediation**: Toast the mapped error name, as `IncomeDrawer` does (`PaymentRecordError` / `TransactionLockedError` → translated message), or add a `MutationCache` `onError` in `createAppQueryClient` that toasts any unhandled mutation failure.
**Effort**: Small

### TD-048: `theme.css` sets `font-family` on every `:lang()` element, so inline elements inside headings lose the heading face
**Status**: Resolved 2026-10-19 (font half by MUT-102; direction half by MUT-109, ADR-101)
**Added**: 2026-10-11 (MUT-75)
**Priority**: Low
**Impact**: `html:lang(en), html:lang(en) body, :lang(en) { font-family: var(--font-en) }` (and the `:lang(ar)` twin, which also sets `direction`) matches *every* element, not just the root, so a `<span>` inside an `<h1>`/`<h2>` renders in Inter instead of inheriting the serif heading. Found when the landing hero's two `<span>` lines rendered sans while the `<h1>` computed Source Serif. Worked around locally with `font-family: inherit` on `.hero-headline-line`.
**Remediation**: scope the rules to `html:lang(..)` and let inheritance do the rest; then sweep for any component that relied on the per-element reset (likely none — the root rule already sets the same family). Pairs with MUT-77 (type pairing).
**Update (2026-10-12, MUT-102): font half resolved.** `theme.css` now sets the face on `<html>` only (`html:lang(..)`), so inline elements inherit; `brand.test.ts` › `tokens` forbids a `:lang()` font-family rule whose subject is not `html`, and `brand.spec.ts` checks the landing headline's inner lines compute Serif Display in EN and AR. The `.hero-headline-line { font-family: inherit }` workaround is removed. **The direction half below is open and is MUT-109** (20 `dir="ltr"` sites, five of them inputs).
**Also (MUT-79):** the `:lang(ar)` rule's `direction: rtl` beats the `dir` attribute, so every `<bdi dir="ltr">` renders right to left in Arabic. Three amount spans depend on that today: `OwedNowSummary`, `ClientWorkSection` and `HomeNeedsAttention`. Their Arabic-locale strings (`‏2,400 US$`) only look right, in CLDR's order, *because* the attribute loses. Scoping `direction` to the root therefore has to drop their `dir="ltr"` in the same change, leaving plain `<bdi>` (auto). The top bar's FX formula is the one span that must stay LTR; it states `.fx-formula[dir='ltr'] { direction: ltr }`. Tried and reverted in MUT-79.
**Resolved (2026-10-19, MUT-109, ADR-101): direction half.** Both `:lang()` direction rules are gone; `<html dir>` is inherited. Measured in Chromium first: a plain `<bdi>` renders an Arabic amount exactly as the old `<bdi dir="ltr">` did under `:lang(ar)`, so the seven amount spans (the three above plus `ClientsPage`, `HomeRecentPayments`, `OrphanedRecordsDrawer`, portal `DecimalAmount`) dropped `dir` in the same change and nothing flipped. The two Expenses amounts that were LTR through CSS (`CurrencyAmounts`, `RecurringAttentionList`) keep `dir="ltr"` and lost their CSS workaround. `src/styles/__tests__/direction.test.ts` forbids a `:lang()` direction rule and classifies all 45 `dir` sites. Arabic before/after on preview builds: 0 changed pixels on the income and payment drawers, both expense forms, portal sign-in, Home, Clients and the client profile. Follow-up: one amount order for the whole app (standalone RTL `$US 1,300` vs in-sentence LRI `1,300 US$`, MUT-110), a product call.

### TD-047: The expense drawer reads amounts with the lenient parsers
**Status**: Open
**Added**: 2026-10-11 (MUT-5 re-review)
**Priority**: Low
**Impact**: `ExpenseDrawer` saves `parseAmountToMinor(data.amount)` (`RetainerDrawer` and `PlanAssumptionDrawer` did too, until MUT-226 deleted them), which returns 0 for text it can't read and ignores a typed currency token. The income drawer refuses both: an ambiguous amount is a field error, and "€100" in a USD entry is refused (`amountInputCurrency`). In the other drawers "€100" is saved as 100 in the drawer's currency, and an unreadable amount relies on each schema's own checks.
**Remediation**: Validate with `parseAmountInput` (null → field error) and compare `amountInputCurrency` with the selected currency, as `IncomeDrawer` does; keep the lenient wrappers for display-only paths.
**Effort**: Small per drawer
**Update (2026-10-12, MUT-86):** the payment drawer, which was not listed but used the same lenient path (`formatCurrencyInput` filtering keystrokes, then `parseCurrencyInput`), now validates strictly. `describePaymentAmount` reads the text with `parseAmountInput`, and an unreadable amount or another currency's symbol is a field error. The three drawers above remain. `parseCurrencyInput` and `formatCurrencyInput` (`src/lib/utils.ts`) no longer have any production caller; delete them, and their `utils.test.ts` cases, when this entry closes.

### TD-046: `useTransactionActions.ts` is dead code carrying the same dateless mark-paid bug ADR-038 just fixed
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Added**: 2026-10-11 (MUT-18)
**Priority**: Low
**Impact**: `src/hooks/useTransactionActions.ts` exports `handleMarkPaid`, which
calls the deprecated `useMarkTransactionPaid()` with no date — the exact
pattern ADR-038 removed from the four live "Mark Paid" row actions. It has no
production caller (grep confirms only its own test imports it), so it poses no
current user-facing risk, but it is a second, unreachable copy of a bug this
ticket just fixed in the reachable code, and would silently reintroduce it if
ever wired up.
**Remediation**: Delete `src/hooks/useTransactionActions.ts` and
`src/hooks/__tests__/useTransactionActions.test.tsx`, or if a future page
needs a shared row-actions hook, rebuild it to route "Mark Paid" to
`openPartialPaymentDrawer` like the four live call sites.
**Effort**: Small

### TD-045: The expense drawer's default date is the browser's local date, not the organization's timezone
**Status**: Accepted
**Added**: 2026-10-11 (MUT-44)
**Priority**: Low
**Impact**: `ExpenseDrawer`'s create-mode default `occurredOn` comes from
`todayLocalISO()` (the browser's calendar date), correctly avoiding the
UTC-date bug MUT-17 fixed on the local app, but it is still the *device's*
local date rather than the *organization's* configured timezone
(`HostedProfile.timezone`). A partner recording an expense while traveling
outside the firm's timezone could see the wrong default day near midnight —
always editable before saving, so this only affects the pre-filled value, not
what can be submitted. Fix: thread `profile.timezone` into the date default
via `Intl.DateTimeFormat` with that zone, once a second real case needs it
(none does yet — every other hosted date default is either absent or already
organization-timezone-correct via the server).

### TD-044: The portal's Clients view loads the whole directory
**Status**: Accepted
**Added**: 2026-10-11 (MUT-43)
**Priority**: Low until a firm has thousands of clients
**Impact**: `useCustomerDirectory` pages through `GET /v1/customers` 200 at a
time and keeps every client in memory, so the name search is instant and every
list can show names for the ids it carries. A firm has hundreds of clients. At
thousands, add a server-side name filter to `GET /v1/customers` and search
against it.

### TD-043: Portal tables scroll sideways on a phone
**Status**: Open
**Added**: 2026-10-11 (MUT-43)
**Priority**: Low
**Impact**: below 760 px the shell becomes a top bar, but the tables keep their
columns and scroll horizontally inside their frame (the page itself doesn't).
The M8 wireframe's phone layout stacks each row into two lines. Port that
pattern to `HostedTable` when phone use is real.

### TD-042: `SearchInput` has no programmatic label and an unnamed clear button
**Status**: Open
**Added**: 2026-10-11 (MUT-43, found while reusing it in the portal)
**Priority**: Low
**Impact**: `src/components/filters/SearchInput.tsx` takes its accessible name
from the placeholder only, and its clear (×) button has no accessible name. It
affects every app list that uses it and the portal's Clients view. Fix in the
component (accept `aria-label`, name the clear button) so both get it.

### TD-041: The Expense Summary Aggregates in Process
**Status**: Open
**Added**: 2026-10-11 (MUT-42)
**Priority**: Low until a profile has thousands of expenses in one range
**Impact**: `GET /v1/summaries/expenses` reads every live expense in the range
(pages of 200 through the store) and sums them in `expenses/summary.ts`. A month
is a few dozen rows; a multi-year range on a busy firm would move every row to
the service.

The range scan uses the `(organizationId, occurredOn DESC, id DESC)` index, so
the cost is transfer and memory, not a table scan.

**Fix**: a `summarize(organizationId, from, to)` store method grouping by
`(currency, categoryId)` and `(currency, customerId)` in SQL (memory store:
the same function over its rows). Keep `summarizeExpenses` as the shaping step
and pin both with one contract test. Also consider capping the range.

### TD-040: Audit Events Written in the Same Millisecond Have No Defined Order
**Status**: Open
**Added**: 2026-10-11 (found during MUT-37)
**Priority**: Low (history readability) — and one flaky test
**Impact**: `GET /v1/audit` ("oldest first") can list two events of one
request in the wrong order; `routes-m6` "lists the organization's events by
entity" fails intermittently under full-suite load

Audit rows are stamped with millisecond precision (`createdAt` in the memory
store via `new Date()`, `TIMESTAMP(3)` with `DEFAULT CURRENT_TIMESTAMP` in
Postgres) and keyset-paginated by `(createdAt, id)`. Two events appended in the
same millisecond — `payment.recorded` then `payment.reversed` in a fast test —
fall back to comparing random UUIDs, so their order is a coin flip. Seen once
in three full `npm test` runs during MUT-37; 0 failures in 20 isolated runs.

**Fix**: a monotonic per-organization sequence (or a `bigserial`) as the
tie-breaker in both stores and in the cursor, with a contract test that
appends two events in one millisecond and expects insertion order.

**Seen again in MUT-42 (2026-10-11):** `routes-expenses.test.ts`'s audit test
compared actions in order and failed once. It now compares them as a set, so
nothing new depends on the order.

**Seen again in MUT-65 (2026-10-12):** `income-routes.test.ts`'s captureSource
audit test indexed `events[0]`/`events[1]` positionally and was flaky for the
same reason. Rewritten to `find()` by a distinguishing field instead of by
position, like MUT-42's fix.

### TD-037: The Sync Op-Log Has No Notion of a Profile
**Status**: Resolved — moot (2026-10-12, MUT-73). The op-log was deleted with device sync, and ADR-053 took local↔hosted sync off the roadmap, so profile-selective sync will never be asked for. Kept here for history; see the Resolved Debt entry.
**Was**: Accepted (recorded by MUT-36; deliberately not built)
**Added**: 2026-10-11
**Priority**: Low today — becomes a blocker the day profile-selective sync is proposed
**Impact**: Profile-selective sync ("sync my firm profile, not my personal one")
cannot be expressed

`src/sync/` contains zero references to `profileId` (and `src-tauri/src` none
to `profileId`/`profile_id`). The word "profile" there means the per-field LWW
merge (`ConflictType 'profile_field'`, `applyProfileFieldOp`) and the
`businessProfile` entity type — nothing partitions, filters or scopes
operations by business profile. A sync session exchanges every captured op
(clients, projects, transactions, categories, FX rates, documents, business
profiles, payment records) regardless of which profile they belong to.

This is not a defect today: ADR-013 syncs a person's own devices, where all
profiles belong to the same person. It matters only if a future decision lets
one profile sync to a hosted service or to another person while others stay
local. MUT-34 avoided that path (ADR-037: local and hosted profiles are
separate datasets; neither syncs), so the gap is recorded, not fixed.

**If it is ever needed**: add `profileId` to `Operation`, backfill it from the
entity at capture time, and make transport filters profile-aware — a sync
protocol change requiring its own ADR (with MUT-27, TD-015).

### TD-038: English and Arabic Translations Have Drifted; Parity Is Tested for One Subtree
**Status**: Open
**Added**: 2026-10-11 (found during MUT-36)
**Priority**: Medium
**Impact**: New drift goes unnoticed. (The retainers views where English users
saw raw keys were deleted with MUT-226, and their keys with them.)

`en.json` has 1,131 leaf keys and `ar.json` 1,160. Those counts predate MUT-226, which removed the `retainers.*` subtree where most of the
gap was; recount before fixing. The only parity test
(`src/lib/features/__tests__/i18nParity.test.ts`) covers `settings.features`.
`t()` takes a plain string, so keys are not type-checked either.

**Fix**: a full-tree parity test (same key set, same leaf types, same `{var}`
names), then fill the gaps. MUT-43 adds the same check for the new `hosted.*`
subtree only; the rest is this entry.

### TD-039: Server Log Redaction Is Untested and Only One Level Deep
**Status**: Resolved 2026-10-11 by MUT-38 — `logger.ts` spells every sensitive key (now incl. `cookie`, `set-cookie`, `password`, `sessionToken`) at depths 0–3; `__tests__/logger.test.ts` pins all 40 combinations plus request cookies and response Set-Cookie
**Added**: 2026-10-11 (found during MUT-36)
**Priority**: High once sessions exist
**Impact**: A credential nested two levels deep in a logged object would be
written to Cloud Logging in clear

`server/src/logger.ts` redacts `req.headers.authorization`,
`req.headers["x-admin-token"]`, `*.authorization`, `*.apiKey`, `*.secret`,
`*.token`, `*.key` and the bare names. Its comment says these match "at any
depth", but pino's `*.x` wildcard matches exactly one level below the root.
No test asserts redaction (the handover's "logs redact credentials" was
exercised by hand in the 2026-10-08 e2e run). Today the request log line
carries no headers or body, so nothing leaks in practice; MUT-38 adds
`password`, a session cookie and `Set-Cookie` to the request surface.

**Fix (MUT-38)**: add the session cookie, `cookie`, `set-cookie` and
`password` paths at every depth that can occur, and a test that logs a nested
object carrying each credential and asserts `[redacted]`.

### TD-022: Release Pipeline Does Not Verify the Signer Against the Compiled-In Updater Key
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Added**: 2026-10-10
**Priority**: High
**Impact**: A release cut without the signing key configured, from the wrong
checkout, or with a different key than `plugins.updater.pubkey` publishes a
manifest every installed client either cannot find (404) or cannot verify

In `deploy.sh`, `check_updater_signing` only warns when the signing key is
missing and the release proceeds without an update archive or `latest.json`;
`load_release_env` resolves its env file relative to the current directory;
`UPDATER_PRIVATE_KEY_FILE` is declared and never read; `tag_and_push` pushes
and tags from whatever branch is checked out; and `sign_update_artifact`
passes the key and password to `tauri signer sign` as CLI arguments although
the CLI reads the `TAURI_SIGNING_PRIVATE_KEY*` environment variables itself
(the `signer sign` step in `.github/workflows/build-windows.yml` does the
same). Nothing compares the key id in the produced signatures (line 2, bytes
2..10) with the key id in `src-tauri/tauri.conf.json`, and the macOS and
Windows halves sign from separately configured secrets with no check that
they hold the same key. The Windows workflow has the matching soft-fail:
its "Build and sign NSIS updater bundle" step exits 0 with a warning when the
secret is unset and the release then carries a `latest.json` with no
`windows-x86_64` entry, so Windows clients silently never update. The macOS
path also runs no test before building; the Windows workflow now runs
`updater-config.test.ts` before `tauri build` (MUT-49), `deploy.sh` does
not. The workflow's "latest.json not found" message also pointed at
`scripts/deploy.sh`, which does not exist (fixed to `./deploy.sh` in MUT-49).
Found during the MUT-49 review (ADR-031); MUT-51 owns the hard-fail on both
paths, the file fallback, the deploy.sh test gate and the post-publish
verification.

### TD-001: Limited Test Coverage
**Status**: In Progress
**Priority**: Medium (reduced from High)
**Introduced**: 2024-05
**Updated**: 2026-03-14
**Impact**: Reduced - Core pages and repos now well tested

**Description**:
Test coverage has been significantly improved. Core pages and repositories now meet 70%+ targets.

**Current State (Updated 2026-03-14)**:
- `src/db/__tests__/` - Repository tests - **✅ ~85% coverage**
- `src/pages/clients/__tests__/` - **✅ 70.08% coverage** (33 tests)
- `src/pages/projects/__tests__/` - **✅ 73.03% coverage** (40+ tests)
- `src/pages/income/__tests__/` - **✅ ~90% coverage** (30 tests)
- `src/pages/expenses/__tests__/` - **✅ ~80% coverage** (4 pages, 67-100% each)
- `src/hooks/__tests__/` - Partial coverage for business profile and document hooks
- `src/components/__tests__/` - UpdateBanner, BusinessProfileDrawer tested
- `src/features/documents/__tests__/` - totals.test.ts, pdf.test.ts
- **Overall: ~65% coverage** (1,771 tests passing)

**Completed Since Last Update**:
- ✅ ClientsPage: Added 17 new tests (16→33), achieved 70.08% coverage
- ✅ IncomePage: Added 7 new tests (23→30), achieved ~90% coverage
- ✅ ExpensesOverviewPage: Fixed 4 failing tests, all 29 passing, 100% coverage
- ✅ All core page coverage targets met (70%+)

**Remaining Gaps**:
- Hook tests: useTransactionFilters, useProfileAwareAction, other utility hooks
- Component tests: Tables, filters, UI components
- Integration tests for complex flows
- E2E tests (planned in separate TD item)

**Remediation**:
1. ~~Add unit tests for all repository methods~~ ✅ Done
2. ~~Add page component tests~~ ✅ Done (core pages)
3. Add hook tests for utility hooks (useTransactionFilters, etc.)
4. Add component tests for tables and filters
5. Target: 80% overall coverage

**Effort**: Small (reduced from Medium) - Major work completed

---

### TD-013: SQLite Migration for Tauri
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Priority**: Medium
**Introduced**: 2024-06
**Updated**: 2026-10-13 (MUT-47)
**Impact**: Desktop app uses IndexedDB instead of native SQLite

**Description**:
Per CLAUDE.md project spec, the app should use SQLite in Tauri desktop builds for better performance and native file system integration. Currently, both web and desktop use IndexedDB via Dexie.

**Current State (2026-10-13, MUT-47)**:
- ✅ Repository interfaces (`src/db/interfaces.ts`) and one provider slot per storage concern: **23 slots** in `IRepositoryProvider`.
- ✅ **Conformance is enforced by the compiler**: `src/db/provider.ts` applies `satisfies IRepositoryProvider` to the Dexie registry, so deleting or renaming a method fails `npm run typecheck`.
- ✅ **The seam is complete and lint-enforced (MUT-47, ADR-071).** Outside `src/db`, nothing imports `db`, a repository object or a storage helper module; `eslint.config.js` rejects it. The single exception is `initDatabase()` in `src/main.tsx` (Dexie opens before React mounts).
- ✅ Migration Safety Layer (`src/db/migration-safety.ts`).

**Slots** (`getRepositories().base.*`): `clients`, `projects`, `categories`, `transactions`, `projectSummaries`, `clientSummaries`, `fxRates`, `settings`, `businessProfiles`, `paymentRecords`, `expenses`, `expenseCategories`, `receipts`, `vendors`, `recurringRules`, `recurringOccurrences`, `dataset` (backup/restore, export/import, wipe, integrity and orphan checks), `demoData` (`?demo=1` and the visitor sample).

**Repository interfaces** (generated from `interfaces.ts`, 2026-10-13; the five plan/retainer interfaces removed by MUT-226, 2026-10-15): `IClientRepository`, `IProjectRepository`, `ICategoryRepository`, `ITransactionRepository`, `IProjectSummaryRepository`, `IClientSummaryRepository`, `IFxRateRepository`, `ISettingsRepository`, `IBusinessProfileRepository`, `IExpenseRepository`, `IExpenseCategoryRepository`, `IReceiptRepository`, `IVendorRepository`, `IRecurringRuleRepository`, `IRecurringOccurrenceRepository`, `IPaymentRecordRepository`, `IDatasetRepository`, `IDemoDataRepository`, and `IRepositoryProvider`. (The previous list named `IDocumentRepository`, `IDocumentSequenceRepository` and `IMonthCloseStatusRepository`, deleted by MUT-145/MUT-14: another drifted claim, corrected here.)

**What a second implementation must also do** (documented on the interfaces): `dataset.importLegacyV1` is all or nothing; `recurringOccurrences.runAtomically` is one unit of work (ADR-052).

**Every declared slot has a real caller.** Verified by grepping `base.<slot>.<method>` across `src/` (2026-10-13). A slot nothing reads would make a future swap silently leave that domain on Dexie.

> **History.** MUT-35 (2026-10-10) found 7 interfaces had drifted while a comment here asserted the Dexie code satisfied them, and applied `satisfies`. Its "Outside the seam" note (21 repositories; plans and two retainer helpers uncovered) was itself drifted by 2026-10-13: 18 slots, and the bypasses were wider (CSV import, export, delete-all, migration wizard, demo seeding, integrity/orphan/backup/cross-profile/seed helpers). MUT-47 closed all of them. The MUT-73 note below stays for its record of the retired sync decorators.

> **Resolved by deletion (2026-10-12, MUT-73).** Device sync was retired (ADR-053), the `synced` family and its decorators are gone, and `getRepositories()` returns `{ base }` only, which `setRepositories()` swaps completely.

**Remaining**:
1. Create SQLite schema matching Dexie tables
2. Implement SQLite repositories using `@tauri-apps/plugin-sql`
3. Create repository factory that selects implementation based on platform
4. Add migration logic for existing IndexedDB data → SQLite
5. Test sync operations with SQLite backend
6. Benchmark performance improvements
7. Implement SQLite-native backup (file copy) for Tauri builds

**Migration Path**:
1. **Phase 1** (Complete): Define interfaces for all repositories
2. **Phase 2**: Implement SQLite versions of repositories
3. **Phase 3**: Add platform detection and factory pattern
4. **Phase 4**: Data migration from IndexedDB to SQLite
5. **Phase 5**: Remove IndexedDB code from Tauri builds

**Note**: Migration Safety Layer is already in place for IndexedDB. When migrating to SQLite, the backup strategy should use native file system backup (copy .db file before migration) instead of the IndexedDB-based backup.

**Effort**: Large

---

### TD-003: Live Sync Not Yet Activated
**Status**: Resolved — won't do (2026-10-12, MUT-73). Device sync, live and bundle alike, was retired (ADR-053). Kept here for history; see the Resolved Debt entry.
**Was**: In Progress
**Priority**: High
**Introduced**: 2024-06
**Updated**: 2026-02-09
**Impact**: Users can sync via bundle export/import but not via live LAN/network sync

**Description**:
Sync infrastructure is in place (HLC, OpLog, types, conflict resolution). Bundle-based offline sync is fully working. Live network sync is partially implemented.

**Current State (2026-02-09)**:
- `src/sync/core/` - Complete types and logic ✅
- `src/sync/transport/` - Bundle encoder + crypto ✅
- `src/sync/stores/syncStore.ts` - Complete state management ✅
- **Bundle Sync (Offline)**: ✅ FULLY WORKING
  - `ExportBundleModal` and `ImportBundleModal` wired in AppShell
  - `SyncSection` in Settings page with export/import buttons
  - Encrypted bundle generation and import working
- **Wi-Fi Sync (LAN)**: PARTIALLY IMPLEMENTED
  - UI exists in `SyncSection.tsx` (Tauri-only conditional)
  - Requires Tauri backend commands (`start_sync_server`, `stop_sync_server`)
  - Device discovery and pairing UI exists
  - Status: Needs Tauri backend verification
- **Conflict Resolution UI**:
  - `ConflictBanner` component exists and renders in AppShell
  - Conflict review flow needs testing

**Remaining**:
1. ~~Wire bundle export/import to UI~~ ✅ Done
2. ~~Add sync status indicators~~ ✅ Done (SyncStatusChip, status in SyncSection)
3. Verify Tauri backend sync commands work end-to-end
4. Test Wi-Fi sync between desktop devices
5. Test conflict resolution flows
6. Consider WebRTC or relay server for web-to-web sync (future)

**Effort**: Medium (reduced from Large - much already done)

---

### TD-004: No E2E Tests
**Status**: In Progress
**Priority**: Medium
**Introduced**: 2024-05
**Updated**: 2026-10-12
**Impact**: Critical flows not validated automatically

**Description**:
No end-to-end tests exist. Critical user journeys are only tested manually.

**Current State (2026-02-09)**:
- Playwright installed and configured
- `playwright.config.ts` created with Chromium setup
- E2E tests added:
  - `e2e/navigation.spec.ts` - Main page navigation tests
  - `e2e/transaction.spec.ts` - Transaction CRUD tests
  - `e2e/settings.spec.ts` - Settings page tests
- npm scripts added: `test:e2e`, `test:e2e:ui`

**State on 2026-10-11 (MUT-15)**: `navigation.spec.ts` was rewritten for the
core four and passes (2/2) against a dev server. The other 13 cases fail and
have for some time: they open paths without the `/app` basepath (in dev `/`
is the landing page) and look for pages and headings that no longer exist
(Overview, Transactions, Reports, Projects with projects off). The config's
`webServer`/`baseURL` also hard-code port 5173, which concurrent worktrees
contend for.

**State on 2026-10-12 (e2e port-over)**: the 13 stale cases are ported or
removed and the whole suite passes (19/19; also `--repeat-each 3` and from a
cold dev server). `accessibility.spec.ts` covers the core surfaces with a
per-surface allowlist of known axe rules (TD-009); `settings.spec.ts`
switches language and theme and downloads the CSV export;
`transaction.spec.ts` became `income-drawer.spec.ts` (amount-only save,
"Amount is required", Due Date vs Received); `navigation.spec.ts` lost a
race on the Welcome dialog. Shared helpers live in `e2e/support/`. Until
the port is configurable, run from a worktree with a throwaway config on a
free port (`webServer: npx vite --port <port> --strictPort`) and delete it
afterwards.

**Remaining**:
1. Make the port configurable (`E2E_BASE_URL`) so worktrees stop needing a
   throwaway config
2. Add more E2E tests for:
   - Generate invoice
   - Import data (export is covered: the CSV download)
   - Record payment from the Income list and the client profile
   - The visitor sample entry (`/app/clients?sample=1`, MUT-78) and "Start with your own"
   - Demo mode toggle (`?demo=1`)
3. Add to CI pipeline (GitHub Actions)
4. Expand browser coverage (Firefox, Safari)

**Effort**: Medium (reduced from initial)

---

### TD-005: Large IndexedDB Tables
**Status**: In Progress
**Priority**: Low
**Introduced**: 2024-08
**Updated**: 2026-02-09
**Impact**: Performance may degrade with large datasets

**Description**:
No pagination or virtualization for large tables. Users with 10K+ transactions may experience slowness.

**Current State (2026-02-09)**:
- Repository already supports offset/limit in QueryFilters
- Created reusable `Pagination` component
- Added ChevronLeft/Right icons for pagination controls
- CSS styles for pagination added to index.css

**Remaining**:
1. ~~Implement cursor-based pagination in repositories~~ ✅ Already exists
2. ~~Add reusable pagination component~~ ✅ Done
3. Integrate pagination into TransactionsPage (requires useTransactions hook update)
4. Add virtualization for very large datasets (react-window)
5. Consider IndexedDB query optimization

**Effort**: Medium (reduced)

---

### TD-006: Demo Mode Cleanup
**Status**: Accepted
**Priority**: Low
**Introduced**: 2024-07
**Impact**: Demo data stored in same database as real data

**Description**:
Demo mode uses the same database instance with special flags. This is intentional for simplicity but means demo data cleanup must be careful.

**Current State**:
- Demo data seeded with specific IDs
- Cleanup function removes by ID prefix
- Time-frozen dates for deterministic testing

**Status**: Accepted as design choice. Demo isolation would require separate database.

---

### TD-007: Bundle Size Growth
**Status**: Open (Audited 2026-02-09)
**Priority**: Low
**Introduced**: 2025-01
**Impact**: Initial load time may increase

**Description**:
Bundle size has grown significantly. Total precache is 11.5MB (though most is lazy-loaded).

**Current State** (Audit 2026-02-09):
- **fonts-*.js**: 1,586 KB (527 KB gzipped) - 9 font families/weights bundled together
- **index-B5kMr9UK.js**: 590 KB (163 KB gzipped) - PDF library (@react-pdf/renderer)
- **index-ZWWaRq82.js**: 205 KB (48 KB gzipped) - Unknown, needs investigation
- **monthDetection-*.js**: 101 KB (32 KB gzipped) - Date utilities (a shared chunk Rollup named after `lib/monthDetection.ts`, which MUT-58 deleted)
- Vendor chunks well-organized (react, router, query, forms, db)
- Page routes are lazy-loaded correctly

**Optimization Opportunities**:
1. **Fonts** (HIGH IMPACT): 527KB gzipped for fonts is excessive
   - Move fonts to external CDN (Google Fonts, Bunny Fonts)
   - Or use font subsetting to reduce file size
   - Consider loading Arabic fonts only when Arabic is selected
2. **PDF library** (MEDIUM): Could be further lazy-loaded to only load on document export
3. **Date utilities**: Consider using native Intl APIs where possible

**Remediation**:
1. ~~Audit bundle~~ ✅ Done
2. Move fonts to CDN or use subsetting
3. Lazy-load PDF library on first document action
4. Tree-shake unused i18n strings

**Effort**: Medium

---

### TD-009: Accessibility Audit Needed
**Status**: In Progress
**Priority**: Medium
**Introduced**: 2024-05
**Updated**: 2026-10-12
**Impact**: App may not be fully accessible

**Description**:
No formal accessibility audit has been performed. Some ARIA attributes exist but coverage is inconsistent.

**Current State (2026-02-09)**:
- axe-core/playwright installed for automated accessibility testing
- Created `e2e/accessibility.spec.ts` with tests for:
  - Overview, Transactions, Projects, Clients, Reports, Settings pages
  - Transaction drawer accessibility
- Automated checks will catch common issues (WCAG violations)

**State on 2026-10-12 (e2e port-over)**: those checks never reached a page
(stale paths). `e2e/accessibility.spec.ts` now runs axe on Home (first run
and with an entry), Clients, a client's profile, Income, Settings and the
income drawer with More details open. Each surface may only break the rules
listed for it in `KNOWN_AXE_VIOLATIONS` (`e2e/support/axe.ts`); any other
rule fails the test. Owner's call: baseline and track here, fix separately.
Known violations, measured in Chromium, light theme:
- `color-contrast`, every page. White on the brand teal `#1d8a84` is 4.18:1:
  primary buttons, "+ Add", the drawer's Save, and the client name links on
  white. The active nav label and the sidebar "New" label (`#1d8a84` on
  `#e8f3f3`) are 3.69:1. The profile avatar initials are 1.04:1. The FX
  "Live" chip is 2.95:1 (since MUT-79 it is in the top-bar popover, which axe
  only sees when it is open). The "Unpaid" status badge (`#d97706` on
  `#fbf1e6`) is 2.85:1. Positive amounts (`#16a34a` on white) are 3.29:1.
  Muted text (`#94a3b8`, the Clients "last payment" dash) is 2.56:1. This
  belongs with MUT-74's palette work.
- ~~`landmark-no-duplicate-banner`, every page.~~ **Fixed by MUT-79
  (2026-10-12).** The FX banner, the Mac-app bar and the desktop update bar no
  longer claim `role="banner"`, and the top bar's `<header>` inside `<main>` is
  not a landmark. Axe confirms it on all six surfaces; the rule was removed
  from `KNOWN_AXE_VIOLATIONS`.
- ~~`aria-dialog-name`, every drawer.~~ **Fixed 2026-10-12.** `Drawer` (and
  the portal's own drawer) points `aria-labelledby` at its title.
- ~~`select-name`, on Income, the client profile and Settings.~~ **Fixed
  2026-10-12.** `DateRangeControl` is named "Period". Settings'
  default-currency select has a real `<label for>`: with `aria-labelledby`,
  axe's `label-title-only` reads the label as hidden once it is scrolled out
  of the clipped shell.
- ~~`empty-table-header`, on Income and the client profile.~~ **Fixed
  2026-10-12.** `RowActionsHeader` carries a visually hidden "Actions".
- ~~`button-name`, on Settings (the business profile's ⋯ button).~~ **Fixed
  2026-10-12.** It reads "Actions for <name>".
- ~~`heading-order`, on Settings.~~ **Fixed 2026-10-12.** The section titles
  are `h2`.

`KNOWN_AXE_VIOLATIONS` now lists only `color-contrast`.

Found while fixing these, not caught by axe (the names exist, in English):
- `RowActionsMenu`'s trigger is `aria-label="Actions"`, hard-coded English.
  Its tests render without a `LanguageProvider`, so moving it to
  `common.actions` needs a provider in those tests too.
- `CurrencySummaryPopup`'s button is "Show currency breakdown", hard-coded
  English, on Income's summary strip.

Optional areas (Projects, Insights, Expenses, Conversions) have no axe
coverage; they are off on a fresh install.

**Remaining**:
1. ~~Run axe-core or similar accessibility checker~~ ✅ Done
2. ~~Fix the structural violations above~~ ✅ Done 2026-10-12; only
   `color-contrast` is left (MUT-74). Remove it from `KNOWN_AXE_VIOLATIONS`
   when the palette lands
3. Translate the English-only accessible names listed above
4. Test with screen reader
5. Document accessibility features
6. Axe coverage for the optional areas, switched on

**Effort**: Medium

---

### TD-010: PDF Template Flexibility
**Status**: Open
**Priority**: Low
**Introduced**: 2024-09
**Impact**: Users cannot customize PDF layouts beyond predefined templates

**Description**:
Document PDF generation uses hardcoded templates (template1, template2, template3). Users cannot customize layouts.

**Remediation**:
1. Extract template components to be more modular
2. Consider template builder (future)
3. Allow header/footer customization

**Effort**: Large (if template builder), Small (if just modular)

---

### TD-023: `clearDatabase()` clears five tables, so a legacy import keeps stale optional-area data
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Priority**: Medium
**Introduced**: pre-2026 (surfaced by MUT-12, 2026-10-10)
**Impact**: A legacy ("replace all data") import wipes transactions, projects, clients, categories, fxRates and settings but leaves documents, expenses, vendors, retainers and plans. Since MUT-12, the post-import reconcile switches those areas on and the banner announces "your existing data" for rows that are leftovers from before the import.

**Description**:
`src/db/seed.ts` `clearDatabase()` predates the optional-area tables. The legacy import in `ImportDataModal` and `ImportDataPage` relies on it to mean "replace everything".

**Remediation**:
1. Decide whether legacy import means *all* user tables (then `clearDatabase()` clears every data table, or reuses `deleteAllData()`), or only the legacy export's tables (then say so in the import copy).
2. Add a test that a legacy import leaves no rows in the probed tables.

**Effort**: Small

---

### TD-024: The legacy import is duplicated in `ImportDataModal` and `ImportDataPage`
**Status**: Resolved 2026-10-13 by MUT-145 (ImportDataModal deleted; ImportDataPage is the only importer, tested)
**Priority**: Low
**Introduced**: when the import page was added beside the modal (surfaced by MUT-12, 2026-10-10)
**Impact**: Every change to the legacy import (MUT-12 added the feature reconcile) is made twice; the two copies already differ slightly.

**Remediation**: extract `runLegacyImport(fileData)` into `src/db/` (or `src/lib/import/`) and call it from both; one test.

**Effort**: Small

---

### TD-025: Legacy `/transactions` page keeps an ungated "Generate invoice" action
**Status**: Resolved 2026-10-13 by MUT-145 (the unrouted TransactionsPage is deleted)
**Priority**: Low
**Introduced**: when `/transactions` became a redirect to `/income` (surfaced by MUT-13, 2026-10-10)
**Impact**: `src/pages/transactions/TransactionsPage.tsx` still renders a Generate/View invoice menu that ignores the Invoices switch. Unreachable today (the route redirects), so no user impact; it is dead code waiting for the MUT-2 deletion pass.

**Remediation**: delete `TransactionsPage` with the rest of the unreachable surface, or gate its actions with `useFeatureEnabled('invoices')` if it is ever reinstated.

**Effort**: Small

---

### TD-026: Receipts archive is built in one pass in memory
**Status**: Open
**Priority**: Low
**Introduced**: MUT-14, 2026-10-10
**Impact**: `buildAllReceiptsArchive` decodes every receipt's base64 payload across all profiles into memory before `generateAsync`; for a photo-heavy database this can be hundreds of MB in a tab. Fine for the pilot's volumes; a per-profile or per-month streaming build (JSZip `generateInternalStream`, or one ZIP per profile) is the fix.

**Remediation**: build per profile (or per month) and offer one download each, or stream; keep `receipts.count()` as the only payload-free read.

**Effort**: Small

---

### TD-029: Income saved as "Received" writes no PaymentRecord
**Status**: Resolved (2026-10-13, MUT-60)
**Priority**: Medium
**Introduced**: pre-existing; surfaced by MUT-3, 2026-10-11
**Impact**: `IncomeDrawer` (`:184-199`) saves a Received entry as `status: 'paid'`, `paidAt` and `receivedAmountMinor = amount` with no `PaymentRecord`, so anything that reads records alone misses those payments. ADR-033 works around it on read: `paymentRecordRepo.listByClient` adds an `entry` row for the uncovered amount. Other record readers (the payment drawer's history via `listByTransaction`, a future statement export) still see nothing for such an entry, and the drawer's received→invoiced edit path clears `receivedAmountMinor` directly.

**Remediation**: in MUT-5 (or alongside it), make create/edit-as-received go through `paymentRecordRepo.create` and define what received→invoiced does to existing records; backfill one record per uncovered paid entry in a Dexie upgrade. The `entry` rows then stop appearing on their own.

**Effort**: Medium

**Update (2026-10-11, MUT-5):** the edit-path half is resolved by ADR-039. An entry with live records never has its payment fields rewritten by the drawer; its status is read-only; amount changes recalculate. An entry without records keeps its `paidAt` and received amount unless its status really changes. What remains (records on create-as-received, plus the backfill) is ticketed as **MUT-60**.

**Resolved (2026-10-13, MUT-60):** `transactionRepo.createReceivedIncome` composes `create` + `markPaid` atomically, so every new Received entry is record-backed. Dexie v23 backfills existing data. Found in eng review and folded in: CSV import (`csvImport.ts`) had the identical gap through a third door and is fixed too. See `.claude/designs/mut-60-payment-record-backfill.md`.

---

### TD-030: Owed Now excludes archived income; client summaries and overview totals include it
**Status**: Open
**Priority**: Low
**Introduced**: MUT-3, 2026-10-11 (ADR-033 §2)
**Impact**: The client profile's Owed Now (`summarizeOwedByCurrency`) skips archived entries so it adds up to the lists beneath it. `clientSummaryRepo.list/get` (`aggregateTransactionTotals*`, `filterTransactionsByEntity*`) and `transactionRepo.getOverviewTotals*` still count archived rows, so a client with an archived unpaid entry shows a larger "unpaid" on `/clients` than "owed now" on its profile until MUT-7/MUT-8 move those screens to the shared helper.

**Remediation**: MUT-7 and MUT-8 compute owed now with `summarizeOwedByCurrency`; then decide whether the remaining aggregate helpers should skip archived rows too.

**Update (2026-10-11, MUT-7):** the clients index half is resolved. `clientSummaryRepo.list` now returns `owed` from `summarizeOwedByCurrency`, and the index reads only that. What remains: the per-currency `paidIncomeMinor*/unpaidIncomeMinor*` report fields (read by the Insights and Reports client tables) and `transactionRepo.getOverviewTotals*` still count archived income. Home (MUT-8) is next.

**Update (2026-10-11, MUT-8):** the Home half is resolved: Home's Owed now uses `summarizeOwedByCurrency`. What remains is period totals, not "owed now": `getOverviewTotals*` (read by the Income and Expenses ledgers) and the per-client report fields read by Insights and Reports still count archived income. Decide whether period reports should follow the same rule.

**Effort**: Small

---

### TD-031: `RowActionsMenu` keeps its own menu listeners and has no arrow-key support
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Priority**: Low
**Introduced**: MUT-15, 2026-10-11 (pre-existing; made visible by the new hook)
**Impact**: `src/components/ui/RowActionsMenu.tsx` duplicates the outside-click
and Escape listeners that `useMenuButton` now owns for the two `+ Add` menus,
and its items cannot be reached with the arrow keys or get focus on open. It
also positions itself in a portal, which the hook does not do.

**Remediation**: have `RowActionsMenu` take `buttonProps` / `menuProps` from
`useMenuButton()` (the hook's `contains` checks work across a portal because
they test the menu element itself) and keep only its positioning logic.

**Effort**: Small

---

### TD-032: The two `+ Add` menus share their actions but not their click behaviour
**Status**: Resolved (MUT-57, 2026-10-13)
**Priority**: Low
**Introduced**: MUT-15, 2026-10-11 (pre-existing; out of that ticket's scope)
**Decision** (Basel, 2026-10-11): both menus open the drawer **in place** (no
navigation to the list) and all four actions are profile-aware in both.
**Resolution**: `useAddMenuActions()` (`src/hooks/useAddMenuActions.ts`) is now
the one set of create handlers behind both menus. `SidebarNav`'s New menu and
`TopBar`'s Add menu each call `run(action, event, returnFocus)` and render a
`ProfileQuickPicker` for all four actions; the sidebar's `navigate(...)` calls
after opening a drawer are gone, and Client/Project creation from either menu
is now profile-aware under All businesses, same as Income/Expense already
were. Income/Expense still call `setWorkingProfile` on execute (unchanged
behaviour, now shared instead of duplicated); Client/Project never did and
still don't.

**Effort**: Small

---

### TD-033: Data Tools still shows some English inside Arabic copy
**Status**: Open
**Priority**: Low
**Introduced**: found 2026-10-11 while translating the Data Tools messages
**Impact**: A failed restore toasts `settings.data.importFailed` with the raw
`Error.message` as `{error}`: `restoreFromBackup` throws English developer
strings ("Invalid backup file: missing version or tables", "Backup is from a
newer version…"), and a malformed file gives the browser's `JSON.parse`
message, so Arabic reads "فشل الاستيراد: Invalid backup file…". Separately,
`settings.exportReceiptsDone` / `exportReceiptsDesc` have one plural form:
English says "1 receipts exported", and the Arabic "{count} إيصالًا" /
"{count} ملف إيصال" is only right for 11+.

**Remediation**: have `restoreFromBackup` throw typed errors (invalid file,
newer version with `{backup}` / `{app}`) that the section maps to keys; split
the receipts strings into singular/plural keys with "label: {count}" Arabic.

**Effort**: Small

---

### TD-035: A locked income entry without a profile can't be assigned one
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Priority**: Low
**Introduced**: found 2026-10-11 while building the unassigned-records drawer
**Location**: `src/db/repository.ts` `transactionRepo.update` (lock guard), `src/components/drawers/OrphanedRecordsDrawer.tsx`
**Impact**: `transactionRepo.update` rejects every field but `archivedAt` on
a transaction locked by an exported document (ADR-014). An income entry that
is both locked and missing its `profileId` (an old import, an older sync peer)
fails in the drawer, stays listed with "couldn't be assigned", and keeps the
banner up until dismissed. Normal flows can't produce one: creating a document
needs a profile.

**Remediation**: decide (ADR) whether filling a *missing* `profileId` on a
locked entry is allowed, like ADR-030 lets locked entries take payments. If
so, add `profileId` to the lock guard's allow-list only when the existing
value is empty, with a repo test; the drawer needs no change.

**Effort**: Small (decision first)

---

### TD-036: The client and project drawers can save a record without a profile
**Status**: Resolved 2026-10-26 (MUT-445): the code it describes was retired with the free web app and the desktop app (ADR-203)
**Priority**: Medium
**Introduced**: found 2026-10-11 while tracing where unassigned records come from
**Location**: `src/components/drawers/ClientDrawer.tsx:165` and `:66`, `src/components/drawers/ProjectDrawer.tsx:175` and `:76`
**Impact**: With more than one profile, the profile picker's first option is
"Default profile" with value `''`, and `onSubmit` saves `profileId: data.profileId || undefined`.
Picking it creates an unassigned client or project, which drops out of every
profile's lists and shows up in the orphaned-records banner.

**Remediation**: resolve `''` to the default profile's id on save (or drop the
empty option and list the profiles only), with a drawer test for each.

**Effort**: Small

---

## In Progress

*No items currently in progress.*

---

### TD-324: Linking Malafat to an account with two-step sign-in on is refused
**Status**: Open (2026-11-22, MUT-710 D6, review 8)
- **What:** `/v1/auth/malafat/link` and `/consent` write the link before any session exists, so with two-step on they answer `TWO_FACTOR_LINK_UNAVAILABLE`.
- **Fix:** link after the second step (a challenge between link and consent), then lift the refusal.

### TD-325: TWO_FACTOR_SEAL_KEY can't be rotated without re-enrolment
**Status**: Open (2026-11-22, MUT-710 D4)
- **What:** one key seals every TOTP secret and keys every recovery-code digest; there is no key id or second key.
- **Fix:** a versioned key list (seal with the newest, open with any), and a re-seal job.

### TD-326: A setup link's second step is consumed before the redeem, not inside its transaction
**Status**: Open (2026-11-22, MUT-710 D11)
- **What:** the challenge is claimed by a conditional update just before `accountSetup.redeem`; if the redeem then loses a race (another tab, a newer link) the person starts the second step again. Never weaker, only a retry.
- **Fix:** pass the challenge id into both stores' redeem and consume it in the same transaction.

### TD-328: Refunds make the MUT-643 migration roll-forward only (MUT-643)
- **What:** once a refund exists, a payment's `allocatedMinor` counts its refund sources. Rolling the API back past 1.137.0-mut643 would read that money as allocated with nothing behind it, and drop the REFUND lines (statements would end at −R).
- **Why accepted:** additive tables; issuing is behind the per-account flag, so only Barmajiyat (MUT-639) writes refunds at first.
- **Fix when:** never needed unless a rollback is; then recompute `allocatedMinor` from live allocations and keep the refunds table.

### TD-329: Kept credit can't be applied by a person yet (MUT-643 → MUT-729)
- **What:** `paidPart: KEEP` leaves money unallocated on the client's account; only an API key can allocate it, and never to a document's Owed.
- **Fix:** MUT-729.

### TD-330: The operator search contract test depends on what else is in the test database (seen in MUT-643)
- **What:** `store-contract-operator.ts` "q matches any part…" searches `BaSeL` with `limit: 50` and expects its two new accounts among the results. After a full `test:db` run the database holds many "Basel" accounts (other contracts' fixtures), the two fall off the page, and the test fails; on a fresh database it passes.
- **Fix:** search with the test's own marker, or page through all results.

### TD-335: The phone's minimum build isn't raised for two-step sign-in yet
**Status**: Open (2026-11-25, MUT-710 ADR-274 Consequences)
- **What:** phone builds before the MUT-710 phone half show the server's message for a 403 `TWO_FACTOR_REQUIRED` and can't finish a two-step sign-in. The half is built (mutaba3a-flutter `claude/mut-710-2fa-phone`) but not released, so the floor stays.
- **Fix:** after the phone release that carries it, raise `IOS_MIN_BUILD` / `ANDROID_MIN_BUILD` to that build.

### TD-336: Settings › Two-step sign-in on the phone always asks for the password
**Status**: Open (2026-11-25, MUT-710 D8)
- **What:** the phone's Me has no `ownPassword`, so its enrolment and manage panes always show the current-password field; a Malafat-only person (no password of their own) leaves it empty and the server ignores it. The portal hides it for them.
- **Fix:** read `user.ownPassword` into the phone's Me and hide the field the same way.

### TD-327: Tax Authority token refreshes are logged, not audited
**Status**: Open (2026-11-22, MUT-710 D13)
- **What:** `tax_authority.token_refreshed|token_refresh_failed` go to the 12-month authentication log only; the plan also wanted audit rows. Kept out to stay clear of `fix/invoicing-followups`, which changes the same service.
- **Fix:** after that branch merges, append the audit rows in `accessTokenFor`.

### TD-331: A closed profile's archive signs its never-produced documents inside one request
**Status**: Open (2026-11-25, MUT-644 D6)
- **What:** `POST /admin/v1/issuing/retained/{id}/archive` renders and signs (KMS + time stamp) a copy of every document whose original was never produced, one after another, in the request. A business with hundreds of such documents could pass Cloud Run's request timeout. Most documents are produced when issued, so the list is usually short.
- **Fix:** if it bites, build the archive in a job (as the period downloads do, MUT-314) and give the operator a link.

### TD-332: The archive is handed over by the operator, by hand
**Status**: Won't do (2026-11-25, Basel, MUT-644 comment 13504: the operator's handover after an identity check is enough; ADR-277 override log)
- **What:** after checking who is asking, the operator downloads the zip and sends it over a channel of their choosing; nothing in the product delivers it.
- **Fix:** if the lawyer or volume asks for it, a time-limited, single-use download link sent to an address the operator confirmed.

## Resolved Debt

### TD-314: The monthly summary's catch-up days re-read everyone already mailed
**Status**: Open (2026-11-22, MUT-535 D12, eng review R14)
- **What:** each run walks every candidate from the start; someone mailed on the 1st is read again on days 2-7 (their profiles' figures and billing), and the mailer answers `duplicate`. Fine at tens to a few hundred people; past that, ask the send log which `monthly-summary:<id>:<month>` keys are SENT before reading (an `email.sentKeys` read, counting UNCERTAIN as sent).

### TD-315: Operator-made accounts get no monthly summary until they prove their address
**Status**: Resolved (2026-11-22, Basel: "include them". The summary no longer looks at `emailVerifiedAt`; ADR-259 decision 3)
- **What:** the summary first mailed only `emailVerifiedAt` addresses, and an account the operator made (setup link handed over, not mailed) stays unverified until it redeems a mailed link, so pilot people were skipped.

### TD-309: An abandoned upload on an expense blocks moving it
**Status**: Resolved (2026-11-20, MUT-589: the move soft-deletes an upload left PENDING_UPLOAD past the 24 h pending window, in its transaction; a newer one still answers 409 RECEIPT_NOT_READY)
- **What:** a MUT-44 upload started on an expense and never completed left a PENDING_UPLOAD receipt on it; the move answered 409 `RECEIPT_NOT_READY` until that receipt was deleted.

### TD-308: A vendor made on the target for an expense move that then fails stays behind
**Status**: Resolved (2026-11-20, MUT-589: a failed move deletes the vendor it created, through `VendorRepository.removeIfUnused`, unless an expense took it up meanwhile)
- **What:** the move resolves (finds or creates) the vendor on the target before its transaction; if the transaction refused, a new vendor was left with no expense.

### TD-236: The sidebar's two links into the You page are a stopgap until MUT-426
**Status**: Resolved (2026-10-25, MUT-426: the You island replaced both links; `YouLinks.tsx` and its CSS are deleted, ADR-195)
**Ticket**: MUT-425 (eng D1/D2)
**Added**: 2026-10-24
**Priority**: Low (works and is tested; it is the old sidebar's shape)
**Impact**: `shell/YouLinks.tsx` keeps the old switcher's and account menu's places as plain links, with their phone top-bar rules in `hosted.css`, until the pill and the island replace the sidebar.
**Fix**: MUT-426 deletes `YouLinks` and its CSS; the island links with `?from=` and uses the profile-less `/you`.

### TD-172: Signed out, a person can't record money owed: the portal can't create a client
**Status**: Resolved (2026-10-19, MUT-286; Basel chose the picker option)
**Ticket**: MUT-286 (2026-10-19)
**Added**: 2026-10-19
**Priority**: High for MUT-284 (the brief's `local.income-persists` QA scenario can't be met)
**Impact**: Owed income needs a client, and the portal's `ClientPicker` only lists existing ones. Hosted clients come from the phone app or Malafat; signed out there is neither, so a local person can record money received but never money owed. The API already allows a session to create a customer on an owned profile (`POST /v1/customers`, MUT-65), and it runs locally. The release-QA catalog covers money received (`portal.local.received-persists`) until this is decided.
**Fix**: Basel to decide where a client is created in the portal (an "Add «name»" option in the picker, a New client drawer on Clients, or both), for both modes, since signed in and signed out are the same portal. Then extend `local-mode.spec.ts` with the brief's owed + part-paid scenario.
**Resolution**: the client picker offers "Add client: «name»" for a typed name no client has, on a profile the person owns (`canAddClient`: owned and writer-null, so every local profile and no Malafat-fed one), in both the income and the expense drawers, signed in and signed out. Picking it calls `POST /v1/customers` (attempt-scoped Idempotency-Key, `useCreateCustomer`) and picks the new client; a refusal keeps the name unpicked with a toast. Release-QA: `portal.local.owed-part-paid` (signed out, owed + part paid + reload) and `portal.income.add-client` (signed in; none on a Malafat-fed profile).

### TD-151: A `--lock` that lands mid-change is overwritten by the new password
**Status**: Resolved (2026-10-16, MUT-237 review fixes from MUT-238's pre-landing review)
**Ticket**: MUT-237
**Added**: 2026-10-16
**Priority**: Low (an operator lock and a self-service change within the same ~100 ms)
**Impact**: `POST /v1/me/password` verifies the current password and hashes the new one before `users.changePassword` takes the row lock. If an operator `--lock` (or a setup-link redeem) commits in that window, the change still writes its new hash afterwards. The caller's session is already revoked by then, so it isn't re-stamped and stays signed out, but the account has a password the lock meant to clear.
**Fix**: pass the hash the route verified into `changePassword` and refuse (`StateConflict('user', 'CREDENTIAL_CHANGED')`, mapped to 403 `CURRENT_PASSWORD_WRONG` or 401) when the locked row's hash differs, or when the kept session is no longer live, the same check sign-in's `verifiedPasswordHash` makes under `FOR SHARE`.
**Resolution**: built as described. `ChangePasswordInput.verifiedPasswordHash` is required; under the `FOR NO KEY UPDATE` lock both stores refuse with `StateConflict('user', 'CREDENTIAL_CHANGED')` when the stored hash differs (a `--lock` leaves it null) or `exceptSessionId` is not the person's live session, and write nothing. The route maps it to 403 `CURRENT_PASSWORD_WRONG` without counting a failed attempt. The same check fixes the review's "two simultaneous changes both return 204" finding (ADR-037 MUT-237 review-fix note).

### TD-106: Expenses have two sources of truth — `db.expenses` and legacy `kind:'expense'` transactions
**Status**: Resolved (2026-10-13, MUT-138)
**Ticket**: MUT-138
**Added**: 2026-10-13 (MUT-94 review)
**Priority**: Medium
**Impact**: since MUT-14, real expense creation writes `db.expenses` only. But `ImportDataModal.tsx`/`ImportDataPage.tsx` still imported expenses as `kind:'expense'` transactions into `db.transactions`, and demo seed data (`src/demo/seedData/transactions.ts`) does the same. Anything imported that way never appeared on `/expenses` (which reads `db.expenses` exclusively), and `ProjectDetailPage.tsx`'s row-click handler for such a row opened the expense drawer with the transaction's id as `expenseId`, looking up the wrong table. MUT-94 made every totals reader sum both sources additively so totals stayed correct either way, but that was a totals-level patch, not a fix for the underlying two-table split.
**Fix**: MUT-138 — Import should write `db.expenses` via `expenseRepo.create`, not `kind:'expense'` transactions; fix or confirm the edit-routing for any pre-existing legacy rows.
**Resolution**: ADR-069. CSV import (`ImportDataPage.tsx`) now writes expenses via a shared `importExpenseRow()` helper (`src/utils/csvImport.ts`) into `db.expenses`, resolving categories against `db.expenseCategories`. A `profileId` is now resolved once per CSV run and threaded through every entity it creates (clients, projects, income, expenses), not just expenses. `ProjectDetailPage.tsx`'s row-click handler now routes a legacy `kind:'expense'` row to a new `LegacyExpenseEditDrawer` instead of `openExpenseDrawer`. `TransactionsPage.tsx`/`ImportDataModal.tsx` had the identical bugs but were confirmed dead code (unrouted/unrendered) and left unfixed here; MUT-145 (merged the same day) deleted both outright. Demo seed data (`src/demo/seedData/transactions.ts`) is unchanged — explicitly out of scope per the ticket, and ADR-062's additive-totals reconciliation already covers it — so the two-table split isn't fully eliminated, only its import and edit-routing consequences are. Merging alongside MUT-140/MUT-141 also surfaced and fixed two real pre-existing JOD gaps in shared code: `LegacyExpenseEditDrawer`'s hardcoded `/100` amount prefill, and `ExpenseFormFields.tsx`'s hardcoded `step="0.01"` (which silently blocked saving any 3-decimal JOD amount in the real `ExpenseDrawer` too — see ADR-069).

### TD-067: The Clients split view has no browser-level spec, and its unit tests have not run yet
**Status**: Resolved (2026-10-12, qa port of the MUT-82/MUT-84 browser checks)
**Added**: 2026-10-12 (MUT-84, ADR-050)
**Priority**: Medium
**Impact**: MUT-84's brief asked for an e2e spec of the split view: the keyboard walk and a deep link. The owner then stopped new tests, and every gate run, in all of the epic's lanes until they merge, so it was not written. Since MUT-97 retired `e2e/`, it belongs in `qa/`. The behaviour is covered only by jsdom tests on a real memory router (`ClientsLayout.test.tsx` and the helpers' tests). Those were written test-first, and the targeted suites passed once mid-build (11 files, 178 tests), before the stop order. They have not run since the last edits: the breakpoint moved from 1200 to 1280 px, and main was merged in. jsdom can't check what only a browser shows: real focus rings, the column widths, the mirrored columns in Arabic, and axe on the split view. `qa/playwright.config.ts` runs at 1280 × 720, which is exactly `BREAKPOINTS.clientsSplit`, so the existing `@web.clients.profile` spec now opens the profile beside the list; it has not been run against it.
**Remediation**: Run the combined gate on main, then add `split-view` to `qa/features/web/clients.yaml`, with a spec in `qa/specs/web/clients.spec.ts`:
- a click opens the profile beside the list;
- ↓/↑ walk, with the URL and `aria-current` following;
- Enter and Escape (→ and ←) move focus between the panes;
- the status line names the client;
- Back after a walk returns to the full list;
- a deep link with `?sort=name&dir=asc` opens both panes, sorted;
- resizing 1280 → 375 → 1280 keeps a value typed in the profile;
- in Arabic the list sits on the right and ← moves into the profile;
- axe on the split view adds no rule.
**Effort**: Small
**Resolution**: Both halves are done. The combined check on main (`eeacd57`) ran the split view's vitest files green. The browser spec is now four `qa/` features in `qa/features/web/clients.yaml`, with their tests in `qa/specs/web/clients.spec.ts`. `split-view` covers the click, the ↓/↑ walk with URL, focus, `aria-current` and the status line following, Enter/Escape and →/← between the panes, axe on both panes (new `clientsSplit` surface, only the known `color-contrast`), and Back after the walk. `split-view-deep-link` covers the sorted deep link and a walk that keeps the sort. `split-view-resize` covers 1280 → 375 → 1280 with a typed Work search kept. `split-view-rtl` covers Arabic: the list on the right, ← in and → out. All four passed first time, and each failed against a deliberately broken build. Real focus rings and exact column widths are still checked by eye only.

### TD-003 and TD-037: device sync is retired (won't do / moot)
**Status**: Resolved (2026-10-12, MUT-73, ADR-053)
**Resolution**: TD-003 tracked activating live LAN sync and TD-037 the op-log's missing profile scope. MUT-73 deleted device sync instead: `src/sync`, `src/components/sync`, the Tauri sync server and the eight sync tables (Dexie v21). Nothing remains for either entry to fix. Their original text stays in place under Open Debt with a Resolved status, so links keep working.

### TD-034: The money-event read side has no consumer after MUT-8
**Status**: Resolved (2026-10-12, MUT-58)
**Priority**: Low
**Introduced**: MUT-8, 2026-10-11 (ADR-036 §3)
**Impact**: Home's forecast strip, month actuals and guidance feed were deleted by decision. They were the only readers of `src/hooks/useMoneyEventQueries.ts` (11 read hooks, zero consumers now) and, through them, `src/db/moneyEventRepository.ts` (842 lines). `invalidateMoneyEventQueries` still runs on four write paths and invalidates keys nothing reads, which wastes a little work on every save and misleads readers of those helpers.

**Remediation**: MUT-58. Delete the hooks, the repository, the invalidation helper and its call sites, and their tests. Keep the Dexie tables (ADR-029). Add the paths to a guard test.

**Resolution**: Deleted `useMoneyEventQueries.ts`, `moneyEventRepository.ts`, `lib/monthDetection.ts` (its last importers were the MUT-8 components) and the twelve money-event and guidance types in `src/types/index.ts`, with their three test files. `invalidateMoneyEventQueries` had three call sites by then, not four: since MUT-5 the income hooks reuse `invalidateTransactionQueries`. All three are gone. The two MUT-6 assertions that a payment and Mark paid refresh the money-event keys now assert that no `money*` key is refreshed. The `moneyEventVersions` table and `MoneyEventVersion` stay: they belong to sync versioning, and the schema is unchanged (ADR-029). `src/__tests__/noDeadMoneyEventModules.test.ts` keeps all of it gone. The unwired forecast helpers found on the way are TD-071.

### TD-049: `isMacOS()` is true on an iPad and `isLinux()` is true on Android
**Status**: Resolved (2026-10-12, MUT-79)
**Added**: 2026-10-12 (MUT-76)
**Priority**: Low
**Impact**: Both read `navigator.platform`/`userAgent` substrings. iPadOS 13+ reports `MacIntel`, and Android's UA contains "Linux", so `MacDownloadBanner` (the only `isMacOS` caller) offers the Mac app to iPad users. `detectDevice()` in the same file gets both right.
**Remediation**: MUT-79 (app frame) shows the Mac-app bar only on a Mac — switch `MacDownloadBanner` to `currentDevice() === 'mac'` there, then decide whether `isMacOS`/`isWindows`/`isLinux` can be deleted (their only other users are tests).
**Resolution**: `MacDownloadBanner` now uses `currentDevice() === 'mac' && !isTauri()`; `isMacOS`, `isWindows` and `isLinux` had no other callers and were deleted with their tests.

### TD-021: Two Overlapping Invalidation Key Lists for the Same Money Views
**Status**: Resolved (2026-10-11, MUT-5)
**Added**: 2026-10-10
**Priority**: Low
**Impact**: A new money query key has to be added in two places or one of the
two write paths silently serves stale data -- which is exactly how MUT-6 AC #5
broke

`invalidateIncomeQueries` (`src/hooks/useIncomeQueries.ts:61`) and
`invalidateTransactionQueries` + `invalidatePaymentRecordQueries`
(`src/hooks/useQueries.ts:21,174`) list overlapping sets of the same keys.
MUT-6 fixed the symptom by adding the four income keys to
`invalidatePaymentRecordQueries` in place; the eng review chose the smaller
arrangement deliberately over extracting a shared `invalidateMoneyQueries`,
and recorded the duplication here instead. Extract it the next time a third
caller needs the same list.

**Note (2026-10-10, MUT-6 QA):** the money-event keys hit exactly that
threshold and were extracted — `invalidateMoneyEventQueries` lives in
`useMoneyEventQueries.ts`, beside the keys it owns, and the four write paths
call it. The *income* key duplication described above is untouched and still
open; the precedent for fixing it is to put the list in the module that owns
the keys rather than in a new `src/hooks/invalidation.ts`. (2026-10-12, MUT-58:
`invalidateMoneyEventQueries` and the keys it listed were deleted with the
money-event read side; the precedent stands.)

**Note (2026-10-11, MUT-3):** the payment-record list key followed the same
precedent: `invalidatePaymentRecordLists` lives in `useQueries.ts` beside the
keys and both `invalidateTransactionQueries` and `invalidateIncomeQueries`
call it. Before that, Mark paid (which writes a record) left the client
Payments section stale for the 60s staleTime. The income key list itself is
still duplicated.

### TD-020: Import State Loads Linked Entities One By One
**Status**: Open
**Added**: 2026-10-08
**Priority**: Low
**Impact**: `POST /v1/import/{preview,commit}` issue one `getById` per already-linked
customer/project (≤ 500 per call by the batch cap); fine for M2 volumes,
wasteful once M3 adds agreements to the same path

`src/routes/import.ts` `loadState` resolves references first (batched) and
then the entities individually. Add `customers.getByIds` / `projects.getByIds`
to the store port and use them here. Introduced by Money v1 M2.

### TD-017: Hosted API Rate Limiter Is Per Instance
**Status**: Open
**Added**: 2026-10-08
**Impact**: On Cloud Run with more than one instance, a key's budget is per
instance, so the effective limit is N × RATE_LIMIT_PER_MINUTE

`server/src/rate-limit.ts` is an in-process sliding window behind a
`RateLimiter` port. It is honest about what it is and stops a runaway client
from exhausting one instance, but a shared store (Redis/Upstash, matching
Malafat's choice) must replace it before the service scales horizontally.
Routes do not change; only `index.ts` wiring does. Introduced by Money v1 M1.

**Mitigation (2026-10-08)**: `infrastructure/terraform/variables.tf` validates
`max_instances == 1`, so a deployment cannot scale horizontally by accident.
Resolving this debt means replacing the limiter port implementation *and*
loosening that validation in the same change.

### TD-015: OAuth Refresh Tokens Have No Durable, Secure Store
**Status**: Open
**Added**: 2026-10-05
**Impact**: Connecting to a Malafat workspace does not survive an app restart

`InMemoryTokenStore` (`src/services/tokenStore.ts`) holds tokens for the
process lifetime only, so every restart forces a re-auth. That is the safe
failure and was chosen deliberately over writing a long-lived credential to
IndexedDB or a plain file. The fix is the OS keychain (Keychain / Credential
Manager / libsecret), which in Tauri 2 needs a plugin and a narrow capability.
The `TokenStore` port exists so this can be swapped without touching the flow.
Introduced by MUT-28.

### TD-016: CI Does Not Run `cargo test`
**Status**: Open
**Added**: 2026-10-05
**Impact**: 14 Rust tests had never executed once

`src-tauri` had no `[dev-dependencies]` section while
`src/sync/persistence.rs:279` had referenced `tempfile::tempdir` since it was
written. The Rust test target therefore failed to compile, and nothing noticed —
which means CI never ran `cargo test`. MUT-28 declared the dependency and all 14
pre-existing tests (pairing, persistence, crypto) now pass. The gap to close is
the CI step, not the dependency.

> **Update (2026-10-12, MUT-73).** The pairing, persistence and crypto tests were
> deleted with device sync (ADR-053). `cargo test` now runs 15: the 10 OAuth
> listener tests (`src-tauri/src/oauth/callback.rs`) and 5 for the retired-sync
> file cleanup (`src-tauri/src/retired_sync.rs`), which keeps `tempfile` as the
> dev-dependency. CI still does not run them.

### TD-014: Remaining UTC Date Derivations Outside Receivables
**Status**: Open
**Added**: 2026-10-05
**Impact**: Three test failures appear only west of UTC; latent off-by-one-day bugs in non-receivable date logic

MUT-17 unified receivable date logic into `src/lib/dates.ts` (ADR-022) but
deliberately scoped out the rest. `grep -rn "toISOString().split('T')\[0\]" src`
still reports ~45 occurrences across ~26 files. Most are **correct** — instants
for HLC timestamps, sync bundles and backup filenames — but these three are
confirmed broken under `TZ=America/New_York` and pass only on a UTC+n machine:

- `src/lib/aggregations.ts` `getDaysInMonth` — `aggregations.test.ts > Date Utilities > getDaysInMonth > should return all days in March`
- `src/db/forecastCalculations.ts` — 2 failures in `forecastCalculations.test.ts > generateVirtualExpenses` (end-of-month clamping, endOfYear end mode)
- `src/features/documents/pdf` — `pdf.test.ts > Date Formatting > should format dates in DD/MM/YYYY format`

**Two private UTC-based `todayISO()` copies remain** (found during QA
reconciliation of MUT-17). Both are in domains ADR-022 scoped out, so neither
affects receivable overdue, but both are the same class of defect:

- `src/db/retainerRepository.ts:29` — feeds the `ProjectedIncome` overdue
  comparison at `:406`, keyed on `expectedDate`
- `src/services/recurringExpenseService.ts:32` — recurring-expense occurrence
  states

> **Update (2026-10-14):** the `retainerRepository.ts` copy is gone. It was a
> live bug, not only a latent one: between 00:00 and ~03:00 in Asia/Jerusalem a
> projected row due today stayed `upcoming` (`refreshDueStates`), was born
> `upcoming`, went back to `upcoming` on unmatch, a retainer ended "yesterday",
> and overdue counts and `daysOverdue` ran a day short. Every use now calls
> `todayLocalISO()`, and the 12-month schedule horizon uses `formatLocalDate`.
> `retainerRepo.test.ts` pins each path at 01:30 Jerusalem (`atInstantIn`, now
> shared in `src/test/atInstantIn.ts`). The schedule's month cursor is a
> separate bug, TD-120. `recurringExpenseService.ts` still has its copy.

For the record, MUT-17 found **six** `todayISO`/`getTodayISO` definitions in
total, not the three its description listed. Four now delegate to
`todayLocalISO()`; these two do not.

**Note (2026-10-11, MUT-3):** `npm run test:tz` on `main` 0c57247 fails four
tests, all outside MUT-3 and reproduced on an untouched `main` checkout:
`aggregations.test.ts > getDaysInMonth` and `pdf.test.ts > Date Formatting`
(both listed above), plus `utils.test.ts > todayISO` and
`transactionRepo.test.ts > getDisplay > daysOverdue`. The two
`forecastCalculations` failures are gone with the MUT-14 expense strip. Same
class, user-visible: `formatDate(dateOnly)` (`src/lib/utils.ts`) parses
`YYYY-MM-DD` as UTC midnight, so every date-only value displays one day early
west of UTC — on every list, including the client profile.

**Resolution**: audit each remaining site, classify it as instant (keep
`toISOString()`) or calendar date (move to `src/lib/dates.ts`), and fix the
three confirmed failures. Verify with `npm run test:tz`.

**Effort**: Medium — mechanical, but each site needs classifying rather than
blanket-replacing.

**Resolution (2026-10-11, MUT-5):** `invalidateTransactionQueries` (`src/hooks/useQueries.ts`) is now the one exported list. It covers the income/receivables keys and `['transactionDisplay']`, and reaches every `['paymentRecords', ...]` key through `invalidatePaymentRecordLists`. `useIncomeQueries` calls it, and `invalidatePaymentRecordQueries` only delegates to it. A test counts each money key once per payment save (PATTERNS: "One invalidation list per entity family").

---


### TD-027: Onboarding Showed a Completed "Project" Step While the Projects Area Was Off
**Status**: Resolved
**Resolved**: 2026-10-11 (MUT-15)
**Original Priority**: Low

`OnboardingStepIndicator` now takes a `steps` list from `OnboardingOverlay`,
which passes `client, income` while projects is off and `client, project,
income` while on; steps are numbered by position. A fresh install sees steps
1–2 with nothing ticked. The store's order and completion rule are unchanged
(ADR-032 MUT-16 addendum), so no persisted-state migration. Tests in
`OnboardingOverlay.projects.test.tsx`.

### TD-028: By-Id Query Hooks Resolved `undefined` for Missing Rows
**Status**: Resolved
**Resolved**: 2026-10-10
**Original Priority**: Low

Every by-id hook that wrapped a repository `get(id)` / `getDefault(planId)`
(`useTransaction`, `useClient`, `useClientSummary`, `useProject`,
`useProjectSummary`, `useDocument`, `useBusinessProfile`, `useIncomeById`,
`useExpense`, both `useRecurringRule`s, `useRetainer`, `usePlan`,
`usePlanAssumption`, `usePlanScenario`, `usePlanDefaultScenario`) now resolves
`null` for a missing row and is typed `Entity | null`, as
`useDefaultBusinessProfile` already was. Repository contracts are unchanged.
The only consumer change was `!!existingDoc` in the two document forms'
`isReadOnly`. Each hook has a "missing row → `null`, no `console.error`" test
(PATTERNS.md, Query Hooks rule; CHANGELOG 2026-10-10).

### TD-018: Organizations and API Keys Are Operator-Provisioned Only
**Status**: Accepted (partly reversed by MUT-182, 2026-10-14)
**Decided**: 2026-10-08 by the product owner
**Original Priority**: Medium

**MUT-182 (2026-10-14):** a signed-in person may now create their own *standalone* profiles (`POST /v1/profiles`, ≤ 6 owned). Firms, Malafat tenants, API keys and memberships for anyone else stay operator-only; an owned profile can never hold a key (ADR-037 MUT-182 amendment).

Keys stay operator-issued through `/admin/v1/*` and `npm run provision`; there
will be no self-serve account, organization or key-management flow. Mutaba3a
keeps no account system (ADR-023). Malafat's side records the same decision in
its ADR-150 addendum (MAL-870). Revisit only if a customer other than Malafat
needs keys without an operator.

> **Correction (2026-10-11, ADR-037).** "Mutaba3a keeps no account system" is
> no longer true: the hosted service gains
> users, memberships and sessions for the hosted portal. The *decision* this
> entry records is unchanged and extends to users — they are operator-issued
> through `/admin/v1/users*` exactly like keys, with no self-serve signup,
> invite or password reset in any environment.

### TD-019: No CI for `server/`
**Status**: Resolved
**Resolved**: 2026-10-08
**Original Priority**: High

`.github/workflows/server-ci.yml` runs on every change under `server/`:
type-check, lint, `openapi:check`, unit + route tests, the Postgres contract
suite against a `postgres:16` service container, the Docker image build
(with a `/health` probe), and `terraform validate`. CI never pushes or
deploys; deploys run from the operator's machine (`server/scripts/deploy.sh`).

### TD-002: Reports Feature Incomplete
**Status**: Resolved
**Resolved**: 2026-02-09
**Original Priority**: Medium

**Description**:
The `/reports` route existed but the Reports page was not fully implemented.

**Resolution**:
- Created full Reports page at `src/pages/reports/ReportsPage.tsx`
- Implemented 5 report presets: Summary, By Project, By Client, Expenses by Project, Unpaid Aging
- Added date range filter with presets (This Month, Last Month, This Year, All Time, Custom)
- Added currency mode selector (USD, ILS, Both)
- Implemented CSV export for all report types
- Uncommented and activated route in router.tsx

---

### TD-008: Error Boundaries Missing
**Status**: Resolved
**Resolved**: 2026-02-09
**Original Priority**: Medium

**Description**:
No React error boundaries in place. A rendering error in one component could crash the entire app.

**Resolution**:
- Created `ErrorBoundary` component for app-level error catching with retry/reload UI
- Created `InlineErrorBoundary` for drawer-level errors with minimal fallback
- Wrapped main App component in `ErrorBoundary` in main.tsx
- Wrapped all 8 drawers in `InlineErrorBoundary` in AppShell.tsx
- Added CSS styling for error fallback states

---

### TD-012: fxRateRepo.getLatest() Missing Compound Index
**Status**: Resolved
**Resolved**: 2026-02-09
**Original Priority**: Low

**Description**:
The `fxRateRepo.getLatest()` function used a compound index `[baseCurrency+quoteCurrency]` that was not defined in the database schema, causing SchemaError when called.

**Resolution**:
- Added database version 12 with compound index `[baseCurrency+quoteCurrency]` on fxRates table
- Unskipped tests in `src/db/__tests__/settingsRepo.test.ts`
- All 16 settingsRepo tests now pass

---

### TD-011: Design System Inconsistencies Between Landing and App
**Status**: Resolved
**Resolved**: 2026-02-09
**Original Priority**: High

**Description**:
The design system had accumulated inconsistencies between the landing page and the main app: duplicate token definitions (`--font-size-*` vs `--text-*`), dual button systems (`.landing-btn--*` vs `.btn-*`), focus style mismatch (`outline` vs `box-shadow`), landing page defensive fallbacks, and heading typography not using `--font-heading`.

**Resolution**:
- **Phase 1**: Added deprecation notices to all legacy CSS variables in `index.css`
- **Phase 2**: Removed dead `.landing-btn--*` classes from `LandingPage.css`, removed inline fallback values from 12 landing page CSS files
- **Phase 3**: Migrated 39 CSS files from legacy tokens to canonical tokens:
  - `--font-size-*` → `--text-*`
  - `--font-weight-*` → `--weight-*`
  - `--color-*` → direct theme tokens
  - `--shadow-sm/md/lg` → `--shadow-1/2/3`
- **Phase 4**: Standardized all `:focus-visible` styles to use `box-shadow: var(--focus-ring)` instead of `outline`; updated heading line-height to use `--leading-tight` (kept compact heading sizes for app's data-dense UI)

**Files Modified**:
- `src/index.css` (deprecation notices + token migration + focus styles + heading line-height)
- `src/pages/landing/LandingPage.css` (button removal + fallback removal + focus styles)
- `src/components/layout/ProfileSwitcher.css` (focus styles)
- `src/components/ui/Toast.css` (focus styles)
- `src/components/ui/RowActionsMenu.css` (focus styles)
- `src/features/documents/components/SplitWorkspace.css` (shadow token)
- 39+ component CSS files (token migration)

---

### TD-R001: Missing Document Immutability
**Status**: Resolved
**Resolved**: 2024-08
**Original Priority**: High

**Description**: Documents could be edited after export, breaking audit trail.

**Resolution**: Implemented `lockedAt` timestamp on first PDF export. Locked documents cannot be modified.

---

### TD-R002: No Multi-Profile Support
**Status**: Resolved
**Resolved**: 2024-09
**Original Priority**: High

**Description**: Expenses and documents not scoped to business profiles.

**Resolution**: Added `profileId` to expenses, retainers, and engagements. Business profiles fully isolated.

---

## Adding New Debt

When adding technical debt:

```markdown
### TD-XXX: [Title]
**Status**: Open
**Priority**: High | Medium | Low
**Introduced**: YYYY-MM
**Impact**: [User/developer impact]

**Description**:
[What the debt is and why it exists]

**Current State**:
[How it currently works]

**Remediation**:
1. [Step 1]
2. [Step 2]

**Effort**: Small | Medium | Large
```

When resolving debt:
1. Move to "Resolved Debt" section
2. Add resolution date and description
3. Update status to "Resolved"

### TD-323: The uniform file is built in memory (MUT-569)
- **What:** `GET /v1/issuing/uniform-file` reads every document in the range with its lines and builds INI, BKMVDATA, the report and the zip in memory. That's about 1 KB per document, so a 10k-document history is about 10 MB for a moment.
- **When to pay:** a profile nearing 100k issued documents, or exports showing up in memory alerts. Stream BKMVDATA in document pages (keyset on type and number) into a streamed zip, as `period-pack/receipts-zip.ts` does.
- **Also:** the Prisma side of `inRange` runs in server CI's `test:db`. The shared local test database was behind main's schema on 2026-11-22, so it wasn't run locally.


### TD-333: Settle-and-issue is two writes, not one transaction (MUT-661)
- **What:** `POST /v1/receivables/{id}/settle-and-issue` records the payment, then issues (ADR-280). A crash between them leaves a payment whose document is in To issue, which is the same state "Later" makes, so nothing is lost.
- **When to pay:** if a pair-in-one-transaction guarantee is ever wanted (a Prisma `$transaction` around `payments.create` and `issuing.issue`).

### TD-334: A tax invoice's Owed has no "pay now, document later" (MUT-661)
- **What:** an Owed a tax invoice posted is paid only by its receipt (MUT-568), so Record payment there can't leave the document for later. Basel to decide whether it matters (ADR-280 decision 4).


### TD-337: Only documents and scans are metered; the other usage kinds are defined but unwritten (MUT-735)
- **What:** the ledger's vocabulary has `EXTERNAL_INVOICE_READ`, `PROFILE_CREATED`, `PARTNER_ADDED/REMOVED`, `RECORDS_EXPORTED`, `PERIOD_DOWNLOAD`, `UNIFORM_FILE`, `MCP_TOOL_CALL` and `MAIL_SENT`, but nothing records them yet (brief slice S4, marked optional: no acceptance criterion needs them, and the stock caps read the records live).
- **When to pay:** when the operator wants those counts in Operator › Usage, or MUT-581's partner funnel reads them. Each is one best-effort `store.usage.record` after the action (log and Sentry on failure, never surfaced); `MCP_TOOL_CALL`'s detail needs the tool names added to its vocabulary.

### TD-338: No reconcile script for the usage counters (MUT-735)
- **What:** the brief's `usage:reconcile --month` (recount counters from events and the source tables, print differences, `--apply`) isn't built. Counters can only drift through manual SQL or a bug.
- **When to pay:** before MUT-731 enforces caps in production, run it once after the release.
- **Also:** the migration backfills this month's counters with plan `none`; until each payer's next counted action stamps their real plan, Operator › Usage's near / at-cap counts and the People filters leave them out for the release month.

### TD-339: The payer's plan is read on every metered action (MUT-735)
- **What:** `payerPlanOf` reads the payer's owned profiles, their Malafat integrations and one `billing.factsFor` on each issue and each finished scan (and on an issue that turns out to be a replay). A few small reads per action, fine at today's volume.
- **When to pay:** if issue or scan latency shows it, reuse the lapse gate's entitlement on gated servers (`personEntitlements`) or cache the plan per request.

### TD-340: `PLAN_LIMIT` does not release the idempotency key yet (MUT-736) — RESOLVED 2026-11-26 (MUT-731)
- **Resolved:** `idempotency.ts` releases the key on 409 `PLAN_LIMIT`; `starter-caps.test.ts` covers "refused at 3/3, upgrade, same key → 201".
- **What:** brief §3.3 has `idempotency.ts` release the key on 409 `PLAN_LIMIT` so the same request succeeds after an upgrade. MUT-736's refusals (Tax Authority connect, allocation decisions) aren't idempotent routes, so nothing needs it yet.
- **When to pay:** with MUT-731's capped doors (issue, scans), which are idempotent: release on `PLAN_LIMIT` there, with the "refused at 3/3, upgrade, same key → 201" test.

### TD-341: Starter's Tax Authority paths are tested with the plan scripted, and recorded on the FakeApi only (MUT-736)
- **What:** no entitlement resolves to Starter before MUT-731, so `routes-tax-authority-plan.test.ts` mocks `payerPlanOf`, the portal flows (`portal.invoicing.starter-*`) run on the FakeApi, and the phone has no recorded iOS flow for a Starter issue.
- **When to pay:** with MUT-731: add a live-API flow (a Starter person on the self-service stack issuing ₪6,000 with a typed number) and the iOS recording of the card on Starter.

### TD-342: The legacy trial code stays while Starter is dark (MUT-731)
- **What:** with `STARTER_PLAN` on nothing starts a no-card trial and nothing locks, but the TRIAL rows of `resolveEntitlement`, LOCKED, the trial mail job, the Home trial banner, MUT-418's welcome step and the flag itself stay so the flag can go off.
- **When to pay:** once the flag is permanent and no legacy trial is left (14 days after it goes on): one cleanup ticket removes them.

### TD-343: The pick-your-business rows show no record count or last entry (MUT-731)
- **What:** wireframe 3 shows "{count} records · last entry {date}" under each business so the person can tell them apart. No endpoint returns those per business without a read per profile, so the rows show the name only (the string `hosted.billing.pickActive.meta` is in place).
- **When to pay:** add the count and the last entry date to `activeBusinesses` (one grouped read) when the phone half builds the same screen.

### TD-344: Starter's portal flows run on the FakeApi; the Solo trial step and `trial: true` Checkout wait for MUT-702 Part B (MUT-731)
- **What:** `portal.starter.*` runs on the FakeApi (the server's Starter paths are route-tested); TD-341's live flow still waits for a self-service stack with `STARTER_PLAN` on. The Solo trial step is dark (`SOLO_TRIAL_CHECKOUT`, `SOLO_TRIAL_OFFER_SINCE` unset): Try Solo opens Billing's Subscribe step, Checkout has no `plan: solo, trial: true`, and nothing sets `users.paidTrialUsedAt`.
- **When to pay:** with MUT-702 Part B: Checkout's `trial: true` (14 days, card always, `TRIAL_USED`), the mirror setting `paidTrialUsedAt` on the first `trialing` row, the step's price line from Solo's catalog, a live-API QA flow, then `SOLO_TRIAL_OFFER_SINCE`.
- **Partly paid (MUT-702 Part B, 2026-11-26):** Checkout's `trial: true` (refused `TRIAL_NOT_OFFERED`), the sync marking `paidTrialUsedAt` from the subscription's `mutaba3a_trial` metadata, the step's live price line and its address step are built. Left: a live-API QA flow, then `SOLO_TRIAL_OFFER_SINCE` and `SOLO_TRIAL_CHECKOUT`.

### TD-345: Operator › Usage's "near" filter is a plain 80% (MUT-731)
- **What:** ADR-284 decision 10 warns earlier on a small cap (Starter's 1 of 3 is `near`), but the operator report's near/at-cap SQL (`prisma-usage.ts`, `memory-usage.ts`) still uses `count >= cap × 0.8`, so a Starter person at 1 or 2 of 3 documents isn't listed as near.
- **When to pay:** move the operator filter onto `levelOf`'s thresholds (min(80%, cap − 2)).

### TD-347: The phone has no country field for the issuer's details (MUT-740)
- **What:** `PUT /v1/issuer` takes an optional `country` and the setup status carries `country`, `countryLocked` and `liveJurisdictions`; only the portal asks for it. A shipped phone build sends none and gets `IL`, which is right while Israel is the only live country.
- **When to pay:** before a second country goes into `INVOICING_JURISDICTIONS`, in the phone's issuing session (MUT-573's screens), with the same copy as the portal (wireframe `.claude/designs/MUT-740-wireframe.html`).

### TD-346: The Flutter copy of the analytics contract is behind (MUT-731)
- **What:** `docs/analytics/events.json` 2.12.0 adds four portal-only plan events; the Flutter repo's byte-identical copy (`test/fixtures/analytics/events.json`) and its sha256 must follow (README "Changing the contract", step 3).
- **When to pay:** in the phone half's session (MUT-731 phone), with the same file and hash.

### TD-347: Buying a plan is tested on the FakeApi and by hand in the Stripe sandbox, not in portal-live (MUT-702 Part B)
- **What:** `portal.plans.*` runs on the FakeApi; the sandbox was checked by hand (catalog script, a Jerusalem Checkout at 3900 + 702 ILS). `qa/support/billing-live.mjs` still seeds its own Freelancer price list instead of running `billing:plans`, and no portal-live flow buys Solo, Business or Firm or ends a Solo trial on a test clock (brief §12's eight scenarios). None of the new specs has been run yet (Basel deferred the QA runs).
- **When to pay:** before `PLAN_CHECKOUT` goes on: seed the live QA stack with `billing:plans`, turn `PLAN_CHECKOUT` on there, write the portal-live flows, and run the `portal.plans` specs once.

### TD-348: `billing_subscriptions` stays unique on `stripeSubscriptionId` (MUT-702 Part B)
- **What:** the brief proposed a unique key on `(provider, stripeSubscriptionId)`; the migration only adds `provider` and `seller` (defaults stripe / barmajiyat), because every write path upserts on `stripeSubscriptionId` and Stripe is the only provider.
- **When to pay:** with a second provider: widen the key and the upserts together.

### TD-349: Code with no issuer in hand reads the default (Israel) pack (MUT-741)
**Where**: the callers named in `DEFAULT_PACK_USERS` (`jurisdictions/__tests__/boundary.test.ts`): expense allocation-number input and flag, the receipt hint, a customer's and a lookup's tax-ID check, retention and archive file names, the uniform-file house default.
**Why**: expenses, customers and document rows carry no jurisdiction; a second live country would get Israel's rules there. **Fix**: MUT-742 (a jurisdiction on documents) and MUT-743 (the rules read) give each its country; delete the entries as they go. The list is guarded and may not grow.

### TD-350: Israeli strings and enums still sit in core files (MUT-741)
**Where**: print labels in `issuing/{labels,copies,external-reading}.ts` and `issuing/pdf/**`; the API contract's `DealerType` enum, `z.literal('ILS')` and `^\d{9}$` patterns in `schemas.ts`; the refusal text "not a valid Israeli VAT or company number" in `routes/issuing.ts`; `SOFTWARE_HOUSE_VAT_ID` in `config.ts`; the `CURRENCY_NOT_ILS` reason value.
**Why**: moving them changes the API contract or print output, so they were out of a behaviour-preserving step. **Fix**: with MUT-742/743 (schema and the rules read) and MUT-744 (what a second pack really needs); labels move behind `pack.labels` then.

### TD-351: No clearance record and no customer country or tax ID scheme yet (MUT-742)
**Where**: `issued_documents.allocationNumber` (Israel's number as a column, `VARCHAR(9)`), `customers` (a `taxId` with no scheme, no `country`), the customer snapshot.
**Why deferred**: neither has a reader before MUT-743 (the rules read) and MUT-667 (foreign customers, export invoices); a clearance table adds retention, rollback-gate and dual-write work with no consumer, and the customer columns are on a mutable table, so adding them later is as cheap and as safe. **Fix**: MUT-743 adds the clearance table (INSERT-only like the other legal tables, in `RETAINED_ISSUING_DOCUMENT_TABLES`, a `ROLLBACK_HAZARDS` row and a `DEPLOYMENT.md` §6 row, a local-mode snapshot step if customers change) and derives an Israeli clearance from `allocationNumber` for old documents; MUT-667 adds the customer's country and scheme. `vatId` and `taxId` are wide now but every reader still assumes nine digits (TD-350).

### TD-352: Live jurisdiction packs have no release-QA map of their own (MUT-745 AC3)

**Decision (Basel, 2026-11-27):** wait for the second country pack; the server pack-contract suite covers Israel until then.
**Where**: `qa/features/portal/invoicing.yaml` holds every invoicing flow, Israel's own included (uniform file, allocation numbers); there is no `qa/features/portal/invoicing-il.yaml`.
**Why deferred**: the portal specs run on a stubbed API (`FakeApi`), so no flow exercises a server pack, and moving the Israel-only features means re-tagging their specs, which forces re-recordings. **Fix**: before a second pack goes live, split the Israel-only features into `invoicing-il.yaml` (with `server/src/jurisdictions/il/**` in its paths) and give the new country its own file.

### TD-372: The plans' offers have no QA coupon override, and the come-back summary keeps a dead `firm` count (MUT-703)
**Where**: `server/src/billing/offer.ts` `offersFor` (BILLING_OFFER_COUPON_ID and BILLING_STAY_COUPON_ID replace every entry of their kind, legacy and plans alike; BILLING_COMEBACK_COUPON_ID_ILS/_USD replace only the legacy per-currency pair, so a QA server has no way to name its own percent come-back coupon); `billing/comeback-mail.ts` `skipped.firm` is always 0 since Firm lapses are mailed (kept so older operator tools and `ComebackMailSummarySchema` don't break).
**Why deferred**: the live QA flows for the offers (`portal-live` launch/stay/come-back per plan) wait on the UI half and on TD-347's sandbox seeding, which will run `billing:plans` and so make the real coupon ids in the sandbox; an override is only needed if a QA run must own its coupons. **Fix**: with those flows, add `BILLING_COMEBACK_PLANS_COUPON_ID` (refused on a live key, like the others) if the sandbox can't share the real ids; drop `skipped.firm` at the next breaking change of the job's summary.
**Not debt (spike S1, 2026-11-27):** an upgrade after a spent launch coupon does not over-credit: Stripe's unused-time credit is the discounted amount paid ("Unused time on Solo (with 50.0% off)": ₪178.98 of ₪195 after 30 days), so no cap is needed.

### TD-373: The Flutter copy of the analytics contract is behind, and every portal guide is a contract bump (MUT-674)
**Where**: `docs/analytics/events.json` (2.15.0); the Flutter repo's `test/fixtures/analytics/events.json` and its fixtures README hash (docs/analytics/README.md "Changing the contract", step 3).
**Why deferred**: the Flutter repo is separate and its copy was already behind 2.14.0 (the billing stack's bump). 2.15.0 adds only portal events, so no phone code is affected, but its parity test pins a version.
**Update 2026-11-28**: the contract is 2.16.0 (MUT-785 and MUT-786 added two guide values in one bump); the Flutter copy is still behind.
**Update 2026-11-29**: the contract is 2.17.0 (MUT-309's `bill_payment_recorded`, emitters portal, ios and android). The phone session copies the file and its hash when it sends the event.
**Cost**: each new portal guide adds a value to the `guide` enum (a minor bump, a pinned hash, a Flutter copy). A guide that is phone-only or website-only needs none. If guides multiply, move the guide id out of the enum into a closed list generated from the content files.

### TD-380: The push grant and env are not in Terraform yet (MUT-780)
**Where**: `server/infrastructure/terraform` (no `push.tf`): the cross-project grant `roles/firebasecloudmessaging.admin` to the API's service account on `mtb3a-barmajiyat`, and `FCM_PROJECT_ID` on the Cloud Run service.
**Why deferred**: the grant is applied by an operator against another project, and push is dark until `FCM_PROJECT_ID` is set, so the first release needs neither. Exact `gcloud` lines are in `docs/operations/before-release.md`.
**Cost**: until a `push.tf` (a `google_project_iam_member`, an env entry behind a `push_project_id` variable, a tftest) lands, the env is added to the service by hand and a later `make release server` would drop it. Do it in the release that turns push on.

### TD-382: A firm SUBMITTER still sees two firm-wide facts (MUT-305)
**Where**: `GET /v1/expenses/streak` reads `entries.loggedDays` for the whole profile, so a submitter's streak counts days anyone logged; a receipt someone else attached to the submitter's own expense is listed on it but its download is a 404 (`expenseReceipts.getById` is narrowed to the uploader).
**Why deferred**: neither shows money or another person's record; the portal hides the streak for a submitter with the portal follow-up (DR2).
**Cost**: narrow `loggedDays` by creator when the portal shows a submitter a streak; read receipts on an own expense by the expense's owner, not the uploader, if bookkeepers attach receipts to staff expenses.

### TD-381: The client statement's CSV writer is a copy of the server's (MUT-9, ADR-355 D4)
**Where**: `src/lib/csv.ts` and `server/src/period-pack/csv.ts` (MUT-314). The vectors in `src/lib/__tests__/csv.test.ts` are the server test's.
**Why deferred**: `src/hosted` may not import `server/src`, and moving the server's writer to a shared place touches the server build and MUT-314's tests.
**Cost**: a fix to one writer (quoting, the formula guard) must be made in both. Pay it by having the server import the shared file, in a server change that runs `period-pack` tests.

### TD-382: The statement reader is proven on synthetic layouts only (MUT-791)
**Where**: `server/src/bank-statements/` and its fixtures.
**Why deferred**: the layouts are modelled on one real Isracard statement (kept out of the repo) plus invented Arabic and English bank statements; no real bank statement was available yet.
**Cost**: a bank whose header words or column order differ may read rows as `sign_unknown` or miss its header (then every dated line with money is read, and its prose can show as unreadable). Pay it with Basel's bank statement in the out-of-repo bench, adding header words or a layout, never real text in the repo.

### TD-383: A right-to-left text layer's Latin names depend on the OCR service's order repair (MUT-791)
**Where**: `server/ocr/app/pipeline.py` (`layer_fixer`) feeding `bank-statements/layout.ts`.
**Why deferred**: some generated Hebrew PDFs store Latin merchant names reversed; the reader takes the service's repaired runs as they come.
**Cost**: such a name may read backwards in the description (the amount, date and sign are unaffected). Check on the real bench; fix in the service's repair, not in the reader.

