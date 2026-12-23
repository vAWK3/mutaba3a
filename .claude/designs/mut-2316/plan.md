# MUT-2316 · Plan: email-first sign-in and sign-up with consent

Planner: epic-ops, 2026-12-22. Design: option C, approved 2026-12-20 (`mut-2317-wireframes.html`), copy approved 2026-12-20 (`mut-2317-copy.md`). Research: `research.md`. The tickets in Jira carry the same text; Jira is the source of truth.

## Shape

**Problem.** The sign-in screen shows up to nine controls; sign-up asks for terms only after the email link, in one box, and never asks about marketing email, so new accounts have no recorded opt-in (Israel's Communications Law §30A needs one).
**For.** Every new and returning person, portal and phone.
**Jobs.** When I open MTB3A signed out, I want to type my email and pick how to get in, so I'm in without reading a menu. When I create an account, I want to agree to the terms and decide about marketing email on the same screen, so nothing surprises me later.
**Success.** Sign-in completion per method (`sign_in_method_chosen` → `signed_in`), sign-up completion (`signup_submitted` → `site_signup_attributed`/account created), marketing opt-in rate (`marketing_email_consent_changed`).
**v1.** Option C on portal and phone; sign-up with two checkboxes on both; terms + marketing recorded at sign-up; marketing email is one consent (`marketing_email`) that gates Product news and the come-back offer; withdrawal from the existing Product news switch and the existing unsubscribe link; Sign in with Malafat button removed from the portal sign-in screen.
**Later.** Barmajiyat Identity as the provider (MUT-1784/1753), two-step (MUT-2063), retiring Malafat sign-in (MUT-1834), required terms version on the wire once old phone builds are gone.
**Out.** Password retirement; per-email method lookup (enumeration risk, Basel 2026-12-20).

## Flows (from the approved wireframe, option C)

Sign-in: email field (passkey autofill offered in the field) → a valid email reveals three equal buttons: Email code (filled), Passkey, Password → Email code: code step, signs in on the sixth digit, "Another way" back; Password: password field + Forgot (recovery door); Passkey: the WebAuthn ceremony. Two-factor, under-review and resume states reuse today's steps unchanged. Footer: Help, Terms, Continue on this device (portal), Help, Terms (phone). Wrong method for the account → the same generic message as a wrong credential.

Sign-up: email + required terms box (links to Terms of service and Privacy policy, exact version) + optional marketing box (unticked) + Next (dimmed until terms ticked; a tap while dimmed focuses the box with `hosted.signup.termsRequired`) → "check your email" (portal, link to /setup) or the email-code step (phone) → account created with both answers recorded.

## Technical decisions (planner, RULES §3)

1. **Marketing email is a consent in the MUT-1110 engine**: catalog id `marketing_email` (person scope, version 1, no prompt strings: it is asked only on the sign-up screen and changed from mail settings). Catalog 1.5.0.
2. **History is kept for this consent**: new append-only `consent_events` table (userId, consentId, version, choice, source, surface, at). `ConsentAnswer` stays the latest row. Written in the same transaction. Required for proof of opt-in/opt-out.
3. **Sources**: `signup`, `settings`, `unsubscribe`, `existing_account`, `pilot_offline`.
4. **Backfill** (migration + idempotent script): every existing account gets `marketing_email` IN with source `existing_account`, **except** accounts that already turned off Product news (`mailPrefs.productNews = OFF`) or offers (`offerMail = OFF`): they get OUT, same source. An earlier opt-out is never overridden.
5. **Pilot grants**: `billingGrants.create` writes IN with `pilot_offline` when the grant is a pilot cohort, unless the person has an OUT answer from `signup`, `settings` or `unsubscribe`.
6. **One switch**: the mail-prefs `productNews` category and `offerMail` both read and write `marketing_email`. The settings switch (portal `MailPrefsGroup`, phone `mail_prefs_group.dart`) and the unsubscribe link keep their copy and routes; the server maps them. Product news and come-back offer sends check the consent. `offerMail` and `mailPrefs.productNews` stop being read (left in place, removed later: tech-debt ticket).
7. **Wire**: `POST /v1/signups` and `POST /v1/device-sign-in-codes` take optional `consent: { termsVersion, marketingEmail }`. Stored on the SIGNUP link / the create ask (like `acquisition`, ADR-703); copied at redeem (`/v1/account-setup` redeem, `/v1/device-sessions/code`). A stale `termsVersion` is 409 `TERMS_VERSION_STALE` at request time. Absent `consent` = today's behaviour (terms at /setup or the phone terms gate; marketing OUT for a new non-pilot account).
8. **/setup** shows no terms box when the link carries acceptance of the current version (`checkSetupLink` returns `termsAccepted: true`); it keeps the box for every other path (invites, claims, carry-over, old links).
9. **Phone sign-up natively** (new server ticket): an unknown email with `consent` on `POST /v1/device-sign-in-codes` is a self sign-up create ask when the `signup` door is open, under the same captcha, mail caps (MUT-2234) and rate limits as the partner create ask. The account is created at `/v1/device-sessions/code`.
10. **Flag**: `EMAIL_FIRST_SIGN_IN` (server env, terraform var `email_first_sign_in`, default false; production.tfvars false until Basel puts it in a release) exposed as the self-service door `emailFirstSignIn`. Portal and phone show the new screens only when it is open; consent recording and the backfill ship unflagged.
11. **No per-email lookup**: all three methods always show.
12. **Analytics** (events.json, one bump in MUT-2318, so the phone copies it): `sign_in_method_chosen {method: code|passkey|password, again: boolean}` (portal, app; public, cookieless), `signup_submitted {marketing_opt_in: boolean}` (portal, app; public; built as `marketing_opt_in`: the contract bans the token "email" in property names), server `marketing_email_consent_changed {choice: in|out, source: signup|settings|unsubscribe|pilot_offline, surface}` (no event for the backfill). `signed_in.method` already exists.

ADR-724 (draft below) records 1-11; the number is re-checked at merge.

## Tickets and order

1. MUT-2317 Design: done (wireframes and copy approved). The docs land with MUT-2318's merge.
2. MUT-2318 Server: consent at sign-up, `marketing_email`, history, backfill, pilot, switch mapping, door, events. **Opus** (consent record on live data, migration with backfill, contract other apps use).
3. MUT-2330 (new) Server: phone self sign-up by email code with consent. **Opus** (auth, abuse surface). Depends 2318.
4. MUT-2319 Portal: option C sign-in + sign-up with consent + /setup terms-carried + Malafat button removed. **Sonnet**. Depends 2318.
5. MUT-2320 Phone: option C sign-in + native sign-up with consent. **Sonnet**. Depends 2318, 2330.

## QA scenarios

- `portal.signin.email-first`: open /sign-in → type email → three buttons show → Email code → enter code → home.
- `portal.signin.email-first-password`: email → Password → password → home; wrong password → generic error.
- `portal.signup.consent`: /signup → email → Next dimmed → tap → box focused with message → tick terms → marketing unticked → Next → check-email notice.
- `portal.setup.terms-carried`: open the signup link → /setup has no terms box → set password → home; consent shows in Product news switch ON when ticked.
- `portal.mailprefs.marketing-consent`: Settings → Product news switch off → reload → off.
- `ios.signin.email-first`, `ios.signup.consent`: the same on the QA iPhone.

## ADR-724 draft

## ADR-724: Marketing email is one versioned consent with a history, recorded at sign-up; email-first sign-in behind `emailFirstSignIn` (MUT-2316, 2026-12-22)

**Status:** Accepted (technical, epic-ops planner, on Basel's picks of 2026-12-20: option C, two checkboxes, marketing = email only, existing and pilot accounts ON). Number re-checked at merge.
**Decision.** Decisions 1-11 of `.claude/designs/mut-2316/plan.md`.
**Consequences.** New accounts that leave the box unticked get no Product news and no come-back offer mail. Old phone builds keep working (consent optional on the wire); terms become required on the wire when the minimum build passes the MUT-2320 release (tech-debt ticket).
