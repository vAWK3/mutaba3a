# MUT-466 plan: welcome mail, card-trial mails, sender and reply, mail-job debt

Planner: epic-ops plan-mut-466 (Opus), 2026-12-12. Source of truth: the Jira tickets (descriptions + "Plan (epic-ops planner)" comments). This file collects them for the builders. Research: `research.md`. People side, flows and the copy deck: `ux.md` (ux-architect). Copy for approval: Review Desk file `~/Work/tools/epic-ops/state/review/mut-469-welcome-and-card-trial-mails.md`.

## Decided (not reopened)

- Art: static PNGs served by the portal at `PORTAL_ORIGIN/mail/v2/` (ADR-214 + MUT-484 amendment). The welcome uses the art already reserved for it in `src/hosted/public/mail/v2` (look.ts:224): `mail-header-hello-onboarding[-rtl]`, chips `client`, `receipt`, `insights[-rtl]`. No new Claude Design asset is needed. The only missing art is the **official** App Store / Google Play badges (MUT-1805 below), sourced from Apple's and Google's badge pages, never redrawn and never a placeholder.
- The welcome replaces the first-time "password is set" mail for verified signups and takes over `account-ready` for approved reviews. One mail, once per account. Three first steps, store badges, "reply and a person answers". No trial facts, prices or amounts.
- Operator review digest stays plain.

## Technical choices taken (RULES §3)

1. **Template id `welcome`**, its own id (not `paid-trial-welcome`, MUT-1144's forward-receipts welcome). Vars `{ variant: 'signup' | 'approved'; signInLink?: string; steps: {client, income, owed}: string; stores: {ios: string|null; android: string|null} }`. Look `{ mood: 'hello', header: 'onboarding', chip: 'success' }`; step chips `client`, `receipt`, `insights` (extend the `Chip` union, look.ts:40).
2. **Idempotency key `welcome:<userId>`** through the existing send log (`claimDelivery`). Both entry points use it, so an approved person who later sets a first password gets nothing more.
3. **First password set**: in `routes/account-setup.ts:317`, when `first` (no password hash before the redeem) send `welcome` (variant signup) instead of `password-changed{first:true}`. When the welcome key is already SENT/UNCERTAIN (approved person), send nothing. `password-changed{first:false}` from `sessions.ts:473` and from later resets is unchanged.
4. **Approved review**: `sendAccountReady` (`operator/actions/signupReviews.ts:57,95`) sends `welcome` variant approved with the sign-in button. The operator's "send again" (line 112) re-sends `account-ready` as today (a resend is a reminder, not a second welcome). `account-ready` stays as a template for that path.
5. **Flag** `WELCOME_MAIL` (Terraform `welcome_mail_enabled`, default false): off = today's mails. Lets the release carry the code and turn it on after the client checks.
6. **Store links shared**: move `MOBILE_APP_LINKS` (`src/content/download-config.ts`) into `config/store-links.json` (same pattern as `config/hosts.json`), imported by the web module and the server. A store whose `available` is false or `url` null hides its badge.
7. **Reply-To for the welcome** = the support desk address (`SUPPORT_ADDRESS`, `support/inbound-address.ts:9`) when the support desk is on, so a reply opens a desk thread a person answers; otherwise `MAIL_REPLY_TO` (`info@mtb3a.com`).
8. **Step links** `<PORTAL_ORIGIN>/start/<client|income|owed>?from=welcome`: one portal redirect route (signed out → sign-in → back) that resolves the person's first profile and lands on `/p/$id/clients` with the add-client drawer, the record-income drawer, and `/p/$id/owed`. The query is the same for every recipient. The portal fires `welcome_mail_step_opened {step}`.
9. **Analytics** (events.json first): `welcome_mail_sent {variant, locale}` (server, on SENT), `welcome_mail_step_opened {step}` (portal), `card_trial_mail_sent {stage, locale}` (server). No personal data.
10. **Card-trial mails (MUT-1356)** are a separate module `server/src/billing/card-trial-mail.ts`, not new stages in the card-less `trial-mail.ts`. Reminders: the daily trial-mail job route also runs the card-trial pass over Stripe-mirrored subscriptions in `trialing` with a default payment method, by days to `trial_end` (Jerusalem): 7 (pending Basel), 3, 0 (sent at the 10:00 run on the last day; Stripe charges at `trial_end`, so the job must run before it: if `trial_end` is earlier than the run on that day, the last-day mail is sent by the previous day's run instead). After the charge: the `invoice.paid` handler (`billing/stripe/sync.ts`) for the first invoice with `billing_reason = 'subscription_cycle'` after a trial sends `card-trial-charged` with the hosted invoice link. Keys `card-trial:<subscriptionId>:<stage>` (trial restarts can't collide). Cancelled during the trial → no further mails. Payment failed → no charged mail.
11. **Rejected sends are final** (MUT-865) in the mailer: a FAILED outcome with reason `rejected` (Resend 4xx except 429) marks the key final, so no job re-claims it; the address goes on the suppression list only when the provider says it is invalid.
12. **`sentKeys(keys)`** on the send-log store (MUT-866): one read returning which keys are SENT or UNCERTAIN; used by the monthly summary (MUT-866) and the card-trial pass.
13. **Mail health** (MUT-889): `mailHealth(now)` on the send-log store reads the last 30 minutes of deliveries: unhealthy when the latest outcome is `capped`, or at least 3 of the last 5 are provider-refused failures. `GET /v1/self-service` returns `recovery: mails && healthy`. Cached 60 s in process.
14. **Sender name** (MUT-893): `from: \`${senderName(locale)} <${fromAddress}>\`` with `senderName` = `BRAND_NAME[locale]` (ar «متابعة», en and he "MTB3A"), quoted and RFC 2047-encoded by a small helper when non-ASCII (Resend passes the header through; a unit test pins the encoded form). Live check by hand after the release (Gmail, Outlook), like MUT-468's AC5.
15. **DMARC reports** (MUT-892): the apex `mtb3a.com` MX is Microsoft 365 (`info@mtb3a.com` already receives replies, MUT-382), so no Cloudflare Email Routing on the apex. `rua=mailto:dmarc@mtb3a.cloud` (the inbound domain already on Cloudflare Email Routing), plus the external-destination record `mtb3a.com._report._dmarc.mtb3a.cloud TXT "v=DMARC1"`; a routing rule `dmarc@` → `info@mtb3a.com` is an operator step in `before-release.md` (Cloudflare side of mtb3a.cloud isn't in Terraform yet, MUT-1186).

## Tickets and order

| Order | Ticket | Repo | Build | Size | Depends on |
|---|---|---|---|---|---|
| 1 | MUT-893 Arabic sender name | mini-crm server | sonnet | S | — |
| 1 | MUT-892 DMARC reports + reply address | mini-crm infra | sonnet | S | — |
| 1 | MUT-866 monthly summary skips the already mailed (`sentKeys`) | mini-crm server | sonnet | S | — |
| 1 | MUT-889 recovery withheld when the mailer is unhealthy | mini-crm server | sonnet | S | — |
| 1 | MUT-861 batch the trial-mail reads | mini-crm server | sonnet | S | — |
| 2 | MUT-865 trial-mail alert + rejected sends final | mini-crm server + TF | sonnet | S | MUT-861 |
| 1 | MUT-1805 official store badges for mail | mini-crm assets | sonnet | S | — |
| 3 | MUT-469 welcome mail (server) | mini-crm server | sonnet | M | MUT-1805; copy approved on the Review Desk |
| 4 | MUT-1806 portal: welcome step links land on the right page | mini-crm portal | sonnet | S | MUT-469 |
| 3 | MUT-1356 card-trial mails | mini-crm server | opus (money, Stripe webhooks) | M | MUT-865, MUT-866 (`sentKeys`); Basel's two decisions; copy approved |


## Waiting on Basel

- Review Desk: the copy deck (welcome both variants, card-trial mails) in ar/en/he. Builders build with the draft strings; QA does not pass MUT-469 / MUT-1356 until he approves.
- Inbox `mut-1356-1212095435`: card-trial mails show price, date, card last 4 (exception to ADR-159 §5). Recommended A.
- Inbox `mut-1356-1212095435-2`: add a 7-day reminder (Visa). Recommended A.

## Adversarial review (plan-eng-review checklist, by the planner)

- *Double mail on approval then first password*: covered by the single `welcome:<userId>` key, checked before the password path decides to send nothing.
- *Welcome lost when the send fails*: FAILED keys are re-claimable; the setup route does not retry by itself. Accepted: the person is signed in and in the portal already; the welcome is not security mail. Logged with the event missing.
- *UNCERTAIN send*: counted as sent (no second welcome).
- *Flag off*: exact current behaviour; test pins both.
- *Card-trial timing*: Stripe charges at `trial_end`; a daily 10:00 job can be after it on the last day. Handled by choosing the run before `trial_end` (point 10). Test with trial_end at 09:00 and 23:00 Jerusalem.
- *Webhook replay*: `invoice.paid` can arrive twice; the send-log key makes it once.
- *Amounts in mail*: blocked on Basel's decision; ADR-159 §5 test needs an explicit allow-list for the card-trial templates only.
- *Locale*: `person.locale ?? 'ar'` (ADR-077).
- *Budget*: MUT-861 must keep the run inside 200 s at 1000 candidates; a test with a fake clock and 1000 candidates.
- *Release order*: badges ship in the API image with the template (ADR-214: the portal serves `/mail/`), so no web-before-api ordering.
