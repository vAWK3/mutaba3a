# MUT-579 Accountant partner program — plan (epic-ops planner, 2026-12-02)

Release 1 = attribution + data. No money in the product. Decisions from Basel (2026-11-07, memory
`mut-579-partner-program`) are not re-asked: cash by hand against the partner's invoice, amount set
offline, no perk for referred clients, `/join/<code>`, new accounts only + audited override, 90-day
first-payment window, operator-approved partners, partner view portal only, abuse flagged not blocked,
no cash before MUT-585 is Done.

## What changed since the intake (2026-11-07 → 2026-12-02)

| Then | Now | Effect on this epic |
|---|---|---|
| Freelancer ₪29 is the paid plan | Starter (free) / Solo ₪39 / Business ₪89 / Firm ₪249; 14-day Solo trial with card; Stripe sold by Barmajiyat Ltd | "Paying" = any paid plan; funnel gains "Starter (free)" and "in trial" |
| Sign-up review (MUT-368) | `OPEN_SIGNUP` + Starter (MUT-737/731) | AC "signup review still applies" becomes "same sign-up path and checks as everyone" |
| Accountant only reads books | MUT-762: approved accountant **creates** customers' accounts (`users.provisionedByUserId`), takes the card in the room | A second attribution source exists already (pending Basel, D-1) |
| — | MUT-751: pilot grants carry `entitlement_grants.referredByUserId` (accountant who brought the tester) | Third source; pilot testers counted (pending Basel, D-1) |
| Client books desk (MUT-562) | Accountant desk v2 (MUT-768/783, ADR-325) with list, chips, drawers | Partner area lives next to / inside the desk (wireframe pick) |
| — | Operator console has Accounts, Signups, Usage, Firms pages + Provisioning section | Partners report is one more operator page, same components |

PostHog (project 304889, last 60 days, raw): `portal_welcome_choice` 9 events / 7 people,
`accountant_plan_offer_shown` 5/4, `accountant_invited` 1, `accountant_accepted` 1. The accountant
channel is pre-launch; there is no usage to tune against. Release 1 exists to produce that data.

## Product decisions waiting on Basel (inbox)

- **P-1 (pick):** wireframe alternative A / B / C (`mut-579-wireframes.html`). Blocks MUT-583, MUT-584, MUT-1019 (/join), MUT-1020 (operator page).
- **D-1 (decision):** do customers an accountant *creates* (MUT-762) and pilot testers he brought (MUT-751) count as his referrals? **Recommended A = yes, both**, attributed automatically when that accountant is a partner, source shown in the report. B = link only. Built as a `source` enum so either answer is a config line; MUT-580 is planned with A, *pending Basel*.

## Technical decisions (taken, RULES §3)

- T1 `Referral` table (one row per referred person, unique `referredUserId`), `source` enum `PARTNER_LINK | PROVISIONED | PILOT | OPERATOR`, `status` `SIGNED_UP | PAYING | EXPIRED | VOID`, `voidReason`, `paidAt`, `expiresAt`. MUT-536 reuses it later with `FRIEND_LINK`.
- T2 `PartnerLink` table: `partnerUserId` unique while active, `code` (10-char Crockford base32, UNIQUE), `rotatedAt`. A public share code, not a credential: stored as is so the partner sees it on every visit; rotation is the control.
- T3 The code travels in the sign-up request body (`partnerCode`), never a cookie. SIGNUP links (`AccountSetupToken`, purpose SIGNUP) get a nullable `partnerLinkId` so the attribution happens at redeem, when the user is created. The phone and portal sign-in-code paths that create an account under `OPEN_SIGNUP` take the same field.
- T4 Partner gate = per-user feature `partner_program` (ADR-196 pattern) AND env kill switch `PARTNER_PROGRAM` (default off). Off → `/join/*` page renders plain sign-up (code ignored), partner routes 404.
- T5 Paid-invoice mirror `BillingInvoice` (provider-neutral columns: `provider`, `providerInvoiceId` unique, `userId`, `subscriptionId`, `amountNet` minor units, `tax`, `currency`, `interval`, `paidAt`, `refundedAmount`, `disputedAt`). Filled from `invoice.paid`; `charge.refunded` and `charge.dispute.created` added to HANDLED. Backfill script from Stripe for existing paid invoices (operator-run, idempotent).
- T6 Milestones are derived in SQL at report time from `Referral` + `BillingInvoice` + `BillingSubscription`; no stored milestone columns except `Referral.paidAt` (first payment, for EXPIRED logic). Daily sweep on the retention scheduler moves SIGNED_UP → EXPIRED after 90 days.
- T7 Abuse flags computed in the report query: same Stripe customer / card fingerprint (`BillingAccount` + PaymentMethod fingerprint fetched once and cached on `BillingInvoice.cardFingerprint`), co-owner/member overlap, >10 referrals in a calendar month, partner is the payer. Flags never change status.
- T8 Partner counts for the portal come from one endpoint `GET /v1/partner` (link URL, QR payload = the URL, counts by status, named clients = only those with an ACTIVE `AccountantGrant` to this partner). No amounts in the response.
- T9 Purge (MUT-333): referee purge deletes the Referral row; partner purge keeps rows with `partnerUserId` set null and a `partnerLabel` hash for counts.
- T10 PostHog: client-sent only (ADR-090). Person property `referred` boolean set once on the sign-up completion event; no partner id or code ever leaves the server.
- T11 Universal links: `/join/*` added to `ALLOWED_APPLINKS_PATHS` (well-known.ts) and Android assetlinks paths, in MUT-580 so the phone ticket only consumes it.
- T12 Numbers: ADR next free at merge (ADR-374 free on 2026-12-02), API minor bump at merge (0.24.0 on main). The branch that merges later renumbers.

## Tickets

| Key | Title | Repo | Size | Build | Waits for |
|---|---|---|---|---|---|
| MUT-580 | Server: partner flag, link, attribution at sign-up, app links | mini-crm | M | opus (sign-up/auth path, migration) | — (D-1 marked pending) |
| MUT-581 | Server: paid-invoice mirror, funnel report API, CSV export | mini-crm | M | opus (money correctness, webhook) | 580 |
| MUT-582 | Analytics: events contract, `referred` property, dashboard | mini-crm (+ flutter emitter in 584) | S | sonnet | 580 |
| MUT-585 | Partner terms page, acceptance record, privacy paragraph, adviser answers | mini-crm | S | sonnet | 580; Basel's adviser for AC1 |
| MUT-583 | Portal: Partner area for accountants | mini-crm | M | sonnet | 580, 585 server part, **P-1**, art |
| MUT-1019 | Portal: `/join/<code>` page and sign-up that keeps the code | mini-crm | S | sonnet | 580, **P-1** |
| MUT-1020 | Operator console: Partners report page | mini-crm | S | sonnet | 581, **P-1** |
| MUT-584 | Phone: `/join` opens Create an account with the code kept | flutter | S | sonnet | 580, **P-1** |
| MUT-1045 | Captcha (Turnstile) on the phone's create ask; App Attest / Play Integrity later | mini-crm (server + /device-check) + flutter (0.5.1) | S | sonnet | 1044 |

Build order: 580 → (581 ∥ 582 ∥ 585) → after the pick: /join page → 583 → operator page → 584.

## Per-ticket technical plans

### MUT-580 — server attribution
Files: `server/prisma/schema.prisma` (+ migration `…_mut580_partner_referrals`: `partner_links`, `referrals`, `account_setup_tokens.partner_link_id`), `server/src/features.ts` (`partner_program`), `server/src/config.ts` (`PARTNER_PROGRAM`), new `server/src/partners/{codes,attribution,sweep}.ts`, `server/src/repositories/{ports,prisma,memory}.ts` (`store.partners.*`), `server/src/routes/self-service.ts` (accept `partnerCode` on `/v1/signups` and the sign-in-code create path), redeem path in setup links, `server/src/routes/partner.ts` (`GET /v1/partner`, `GET /v1/join/{code}` public: `{valid}` only, no partner name before sign-up), operator routes in `server/src/routes/operator*.ts` (rotate code, override referral with reason; feature toggle already generic), `server/src/routes/well-known.ts` (`/join/*`), accountant provisioning (`store.provision.create`) writes `source=PROVISIONED` when the accountant holds `partner_program` (D-1 A), pilot grant writes `source=PILOT` when `referredByUserId` is a partner and the tester has no Referral yet.
Attribution rule (pure function `attributeAtCreation({partnerLink, newUser, partner, now})`): partner itself → VOID self; same professional domain (reuse MUT-559 D4 domain lists) → VOID colleague; else SIGNED_UP with `expiresAt = createdAt + 90d`. Existing user → nothing (the code is dropped silently). Unique `referredUserId` makes "first referrer wins" a DB guarantee.
Sweep: daily job on the retention scheduler, bounded batches, `SIGNED_UP AND expiresAt < now AND paidAt IS NULL` → EXPIRED. First paid invoice (581) sets PAYING; until 581 lands, the subscription mirror's first ACTIVE paid period sets it (`BillingSubscription` status), so 580 ships alone.
Tests: unit (codes, attribution rule, sweep with fake clock), route (404 without feature/env, one link, rotate → old code `{valid:false}`, existing account not attributed, VOID cases, override audited), store contract on memory + Postgres, migration test, `route-security.test.ts` pins, purge test.
OpenAPI regenerated, ADR (new: "Partner referrals and attribution"; amends ADR-196 feature list), CHANGELOG, SYSTEM_OVERVIEW.
QA: portal-selfservice feature `partner-attribution` with a spec on the private self-service stack: operator grants `partner_program` → sign up via `/join/<code>` → operator sees the referral on the account page. (The partner page flows come with 583.)

### MUT-581 — paid-invoice mirror and report API
Files: schema + migration `billing_invoices`; `server/src/billing/stripe/sync.ts` (HANDLED += `charge.refunded`, `charge.dispute.created`; `invoice.paid` upserts by `providerInvoiceId`, idempotent with StripeEvent); `server/scripts/billing-invoices-backfill.ts` (dry run default); `server/src/partners/report.ts` (one SQL per page: per-partner rows + totals + organic baseline over a date range; milestones: first/second payment, retained 30/60/90 = subscription not ended N days after first payment, churned date, refunded, revenue per currency net of VAT); `server/src/partners/flags.ts`; operator routes `GET /v1/operator/partners`, `GET /v1/operator/partners/{id}/referrals`, `GET /v1/operator/partners/export.csv` (audited; anonymised client id = HMAC of user id with a server secret). "Earned" = count of referrals with ≥2 payments and retained 60 days.
Tests: replayed `invoice.paid` single row; refund attaches to its invoice; each milestone with fake clock; each abuse flag; organic baseline excludes referred; CSV has no name/email column (schema test) and writes an audit row; non-operator 404. Contract tests both stores.
Risk: card fingerprint needs one Stripe read per new invoice; cached on the row; gateway port keeps it provider-neutral.

### MUT-582 — analytics
`docs/analytics/events.json` minor bump: `partner_link_opened` (cookieless, `surface`), `partner_signup_attributed` (`surface`), `partner_page_viewed`, `partner_link_copied` (`surface`, `method`: copy|share|qr). Person property `referred`. Guard allowlists in portal `src/lib/telemetry` and Flutter `guardEvent()` updated (the event calls themselves land in the UI tickets). PostHog dashboard "Partner funnel" (referred vs organic: link opened → sign-up → checkout started → subscribed) built with `filterTestAccounts: true`; URL on the epic. Tests: guard drops unlisted props; no storage write on `/join` (jsdom test).

### MUT-585 — terms and acceptance
Code: `PartnerTermsAcceptance` (userId, termsVersion, acceptedAt, clientRelease) mirroring `terms_acceptances` (MUT-354); `POST /v1/partner/terms`; `GET /v1/partner` returns `termsAccepted`; partner page shows the link only after acceptance (UI in 583). Public page `/partner-terms` (ar/en/he) rendered from `docs/legal/partner-terms.*.md` like the other legal pages. Privacy paragraph draft in `docs/legal/drafts/`. Non-code: adviser answers 1–3 recorded in `docs/commercial/partner-program.md` — Basel's to obtain. The ticket can be built and reviewed with the terms text marked DRAFT; AC "no cash before Done" stays.

### UI tickets (after the pick)
Plans are written against the recommended alternative and adjusted to the pick. The ux-architect's `ux.md` holds IA, flows, states and the copy deck.
- **/join page** (`src/hosted/pages/join/JoinPage.tsx`, route `/join/$code`): public, cookieless; calls `GET /v1/join/{code}`; valid → sign-up form with the code carried in state (never storage), store badges when on a phone browser; invalid/rotated → plain sign-up with no error page drama (the code is just dropped). Signed in → redirect home, nothing attributed.
- **MUT-583 Partner area**: per pick. Data from `GET /v1/partner`; QR rendered client-side (existing QR lib check; else `qrcode` npm, pinned); copy/share message ar/en/he; terms acceptance gate; empty state art from Claude Design.
- **Operator Partners page** (`src/hosted/pages/operator/OperatorPartnersPage.tsx`): table per partner, totals, organic row, date range, flags column, CSV button.
- **MUT-584 phone**: `app_link_listener.dart` handles `/join/<code>` → when signed out push `SignupFlowScreen(partnerCode:)`; the code is sent on the account-creating call; signed in → open app, nothing else. QA: `qa/features/ios/links.yaml` new feature `ios.links.partner-join`.

### MUT-1045 — captcha on the phone's Create an account (Basel, 2026-12-02; ADR-378 §9)
Server half (mini-crm, `feature/mut-1045-device-captcha`, API 1.243.0-mut1045, no migration):
- `DeviceSignInCodeRequest.turnstileToken` (optional, ≤ 2048). Read only on a create ask (`partnerCode`) and only while `DEVICE_SIGNUP_CAPTCHA` is on: verified by the server's Turnstile verifier (same secret, same fail-closed siteverify, server-chosen idempotency key) with action `device-signup`, before the address budget, as `POST /v1/signups` does; missing or failing → 403 CHECK_FAILED, nothing mailed. A sign-in ask never reads it. Off: ignored, so phone 0.5.0 keeps working.
- Switch `DEVICE_SIGNUP_CAPTCHA` (config; Terraform `device_signup_captcha`, default false). The API refuses to start with it on unless `DEVICE_SIGNUP` is on and `TURNSTILE_SECRET` is set explicitly (outside production an unset secret would fall back to the always-pass test secret); production still refuses test secrets. Terraform validation: needs `device_signup` (which already needs mail, which mounts the secret).
- Hosted challenge page: portal route `/device-check` (public, no API call, nothing stored). Renders the existing Turnstile widget (`useTurnstile`, the portal's site key) with action `device-signup`, language from `?lang=ar|en|he` else the portal's; on a token it navigates to `mutaba3a://auth/captcha?token=…` and keeps a "Back to the app" button with the same address (Android Custom Tabs may block a navigation no tap started). The return address is fixed in code (no open redirect).
- Tests: `routes-device-signup-captcha.test.ts`, `config.test.ts`, `starter_plan.tftest.hcl` (three runs), `DeviceCheckPage.test.tsx`; QA `portal-selfservice.partners.device-check`.

Phone half (mutaba3a-flutter 0.5.1, not this branch): on Create an account only, open `https://<portal>/device-check?lang=<app language>` with `flutter_web_auth_2` and callback scheme `mutaba3a` (the `mutaba3a://auth` host Sign in with Malafat already registers on iOS and Android, MUT-597); read `token` from the returned URL and send it as `turnstileToken` with the create ask. A cancelled session or a 403 CHECK_FAILED shows the MUT-584 refusal line (one line, ar/en/he). QA on the simulators runs against a local API with `TURNSTILE_SECRET` set to Cloudflare's test secret and the portal built with the test site key; never production.

Rollout: ship the API (switch off) → ship phone 0.5.1 → raise `ios_min_build` / `android_min_build` to 0.5.1 (or accept the refusal line for older builds) → `device_signup_captcha = true`. App Attest / Play Integrity stays the second step of MUT-1045, behind its own switch.
