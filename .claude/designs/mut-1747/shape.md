## Shape (epic-ops planner, 2026-12-12)

Builds on ADR-514..517 and the suite plan page (Confluence 40370178); research and UX in `.claude/designs/mut-1747/`
on branch `plan/mut-1747` (mini-crm). Terms follow the housekeeper's glossary (Confluence 40796161) and Basel's
term decisions of 2026-12-12 (bottom of this section).

### Problem

MTB3A can host exactly one other app, Malafat, and every piece of that is hard-wired: one provider value, one pair of
scope constants, entitlement rule 1, an API key that doesn't say whose it is, and sign-in running from Malafat into
MTB3A. Sondok and HR are next and can't attach without a copy of each mechanism. The epic turns those five
hard-wirings into one platform: a provider list, a scope table per app and per credential kind, one add-on catalog
with per-profile entitlements every app reads (and is told about when they change), and MTB3A as the OpenID
provider every app signs in with.

### For whom

1. **Partner-app builders** (Malafat, Sondok, HR code): one contract to attach to a profile, sign people in, read what
   the profile has, and act within a scope.
2. **The owner** who uses two of our apps: one account, one place that knows what the business has.
3. **Employees** of a Malafat firm: one sign-in for Malafat and MTB3A (Sader first).

### Jobs

- When I open Malafat (or Sondok, or HR), I want to sign in with my MTB3A account and land in the right business, so I
  have one password and one two-step.
- When I have more than one business connected to the app, I want to pick which one once, so the app opens the right
  books.
- When my business gets an add-on (bought in MTB3A or in Malafat), I want every app to switch it on within a minute,
  so I don't pay twice or wait for support.
- When we build a new app, we want to add a provider value, a scope set and catalog keys, and nothing else.

### Success, and how we'll see it

- Server, from usage/audit rows (partner traffic never reaches PostHog): connected profiles per provider; entitlement
  reads per provider per day; webhook deliveries succeeded / retried / dead; OIDC sign-ins per client per day.
- PostHog (portal events, new, in `docs/analytics/events.json` with the ticket): `oidc_sign_in_shown {client}`,
  `oidc_sign_in_completed {client, profiles: 1|many}`, `oidc_profile_picked {client}`, `oidc_sign_in_failed {client, reason}`.
- Pilot: Sader's staff sign in to Malafat with MTB3A (MAL-1691), and `hr.work_hours` on Sader's profile reads the same
  from MTB3A and Malafat.

### v1 (this epic, mini-crm server + portal)

1. Providers MALAFAT, SONDOK, HR with a partner registry; API keys say which app they belong to (MUT-1750).
2. Scope model: per-app scope sets per credential kind; new scopes `hr:read`, `hr:write`, `hr:checkin`,
   `entitlements:read`, `entitlements:grant`, `issuing:device`, `ledger:post` (declared; enforced by the routes that
   come with their own tickets) (MUT-1752).
3. Device credentials generalised to any app (MUT-1176, under MUT-1175; plan amended, not re-planned).
4. Catalog + per-profile entitlements + `GET /v1/entitlements` (MUT-1751); partner grant write path (MUT-1782);
   signed change webhooks with a cheap version check (MUT-1783).
5. Sign in with MTB3A: OIDC core on the existing OAuth server (MUT-1753), first-party clients, linking claim; portal
   screens "continue to <app>" and "choose a business" (MUT-1784, waits for Basel's wireframe pick).

### Later

Device screens (MUT-1291), suite billing and prices (MUT-1748), Malafat side (MAL-1689 cache, MAL-1691 sign-in),
`ledger:post` routes (MUT-1290), HR routes (`hr-v1` under MUT-1643), third-party (non-Barmajiyat) apps and their
consent screen, retiring Sign in with Malafat for new users.

### Out of scope

Ledger (MUT-1277), posting API (MUT-1290), Sondok app, HR features (MUT-1643), suite billing (MUT-1748), the phone
app (partner apps open MTB3A's web sign-in in a browser tab; the MTB3A phone app is unchanged).

### Risks

- **Auth surface:** a new token kind (id_token) and a new signing key. Mitigation: `jose`, ES256, keys in Secret
  Manager with `kid` rotation, discovery/JWKS conformance tests, flag `OIDC_PROVIDER` off by default.
- **Contract:** Malafat vendors the OpenAPI; every ticket bumps the contract additively, `openapi:check` in CI.
- **Entitlement drift:** derived entitlements (plans, feature grants, Malafat rule 1) must resolve exactly as today;
  golden tests over every current plan/grant combination before the read API ships.
- **Webhooks** to partner URLs: SSRF and secrets. Mitigation: operator-registered https URLs only, per-integration
  HMAC secret shown once, payload carries no money or personal data (a poke; the app re-reads).

### Product questions (answered by Basel, 2026-12-12)

1. **Where the profile is chosen:** "A with B's hint": MTB3A asks after sign-in, only when 2+ qualify; the sign-in card
   shows which profile the app will get, with a way to change it (MUT-1784).
2. **No MTB3A account yet:** "users should have a valid MTB3A account before signing in with it": the person goes to
   MTB3A's normal quick sign-up (Starter plan step and the usual steps) and comes back to finish signing in to the app.
   No account is created inside the sign-in flow.

### Terms (decided by Basel, 2026-12-12)

- Customers say **Connected app** (تطبيق متصل / אפליקציה מחוברת), never "Partner app".
- **Add-on** takes Malafat's own Arabic and Hebrew word (MUT-1748; no add-on is shown in this epic).
- No person ever sees "device" for a till or kiosk credential: copy says **a secure way to connect**, worded to the context (MUT-1176, MUT-1291).
- The Arabic button is **«الدخول عبر متابعة»** (en "Sign in with MTB3A", he "התחברות עם MTB3A").
- Zero eligible businesses is not an error: sign-in completes with identity only and returns to the app (MUT-1753 AC 5).
