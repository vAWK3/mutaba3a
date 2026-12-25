# Barmajiyat Identity: one sign-in for MTB3A, Malafat, Sondok and Mthool

Status: accepted as ADR-541 (2026-12-12), amended by ADR-711, ADR-719, ADR-720 and ADR-782; Sign in with Barmajiyat is live in MTB3A. Text below is the 2026-12-12 proposal.
Overrides: ADR-514 d5 ("MTB3A is the identity provider") and its follow-ups MUT-1753 and MAL-1691. Keeps the rest of ADR-514 (providers, scopes, entitlement catalog, billing).
Touches: ADR-037 (sign-in methods, no self-registration), ADR-190 (passkeys, RP ID on the apex), ADR-254 (delegated OAuth, stays), ADR-024 (data residency).

## 1. Problem

Each product has its own accounts. A person who uses MTB3A and Malafat has two logins, two passwords, two passkey sets. ADR-514 made MTB3A the identity provider, but MTB3A is the financial core, not the company's identity. Basel's ruling: **Barmajiyat Identity** is its own thing; every app, MTB3A included, signs in with it; MTB3A stays the core that holds ledger, entitlements and billing for the add-ons.

Acceptance criteria
- One Barmajiyat account (one `uid`) signs in to MTB3A, Malafat, Sondok and Mthool.
- MTB3A, Malafat, Sondok and Mthool each verify the same Identity token. None issues identity tokens.
- Existing MTB3A and Malafat users keep their data and are linked, not duplicated.
- Existing MTB3A passkeys keep working through the transition, or are re-enrolled in one step (section 5).
- No self-registration (ADR-037 d1) still holds.
- Arabic first, English and Hebrew; copy through `docs/i18n/arabic-copy.md`.

## 2. Decision

1. **Identity = Firebase Auth on Google Cloud Identity Platform**, in a dedicated project `barmajiyat-identity` (project number 331837787372; created 2026-12-12, billing account shared with `mtb3a-barmajiyat`, Firebase added). `mtb3a-barmajiyat` stays for push (ADR-350) and is not used for sign-in.
2. Identity holds: uid, email (verified), phone, password, Google and Apple providers, TOTP MFA. It holds **no entitlements, no profiles, no roles**.
3. Every app is an app in the Identity project. Web and Flutter use the Firebase SDK; each backend verifies the ID token (issuer `https://securetoken.google.com/barmajiyat-identity`, audience `barmajiyat-identity`, Google JWKS).
4. Each app keeps a local user row keyed by `barmajiyat_uid`. Authorization stays local.
5. **MTB3A as core:** a partner backend calls MTB3A with the person's Identity token plus its own service credential. MTB3A resolves `uid` to person and profile and answers entitlement keys (ADR-514 d4). Device credentials (ADR-514 d3) stay separate from Identity.
6. **Passkeys are handled outside Firebase** (section 5).

## 3. Component diagram

```
 people ── Firebase SDK ──> Identity (barmajiyat-identity)
                               │  ID token (aud = barmajiyat-identity)
        ┌──────────┬───────────┼───────────┬──────────┐
     MTB3A API  Malafat    Sondok      Mthool     passkey service
   (core: ledger,  (own      (own       (own      (WebAuthn ceremony,
   entitlements)   data)     data)      data)     mints custom token)
        ▲             │          │          │
        └── token + service credential: "what may this uid do?" ──┘
```

## 4. Sign-in, linking, migration

- **Linking by `uid`.** MTB3A adds `users.barmajiyat_uid` (unique, nullable at first). On first Identity sign-in the API looks up `uid`; if absent, it links by **verified** email; if neither, it refuses (no self-registration) unless an invite exists. Linking on an unverified email is never allowed (account takeover).
- **No self-registration.** A blocking `beforeCreate` function refuses Identity accounts that have no invite or pending link. The `no-self-registration` server test moves to the new flow.
- **MTB3A sessions.** The API accepts the ID token as the bearer and keeps its session table only for revocation, or exchanges the token for its own session at one `/v1/auth/identity` route. Pick in build (open question O3).
- **Malafat.** Already Firebase. Export users from `malafat-production`, `auth:import` into Identity with the source project's hash parameters, keeping uids. Duplicate emails go to a merge table, resolved by hand.
- **MTB3A passwords.** Firebase imports scrypt, bcrypt and others, not argon2. If MTB3A uses argon2: lazy migration (verify the old hash at first sign-in, then create the Identity user). Check the hash in `server/src/auth/` before build (O4).
- **Sessions and revocation.** Identity refresh tokens live a long time; `revokeRefreshTokens` plus the backend checking `auth_time` covers "sign out everywhere", account close (ADR-188) and the lapse gate (ADR-181).
- **Cross-app single sign-on.** The same account and credentials everywhere is in scope. Being signed in once across `mtb3a.com` and `brmajiyat.com` needs a central login page (`id.brmajiyat.com`) with redirects, because Firebase sessions do not cross origins. Out of scope for v1.

## 5. Passkeys

### Findings (research, 2026-12-12)
- **Firebase Auth and Identity Platform have no passkey or WebAuthn sign-in or MFA that Google documents.** The Firebase docs index has no passkey page, `firebase.google.com/docs/auth/web/passkey` returns 404, the Identity Platform release notes (latest entry December 2024) and the JS SDK release notes through 13.4.0 (November 2026) do not mention passkeys, and the open `firebase-js-sdk` issue "WebAuthn support" (#2123, opened 2019) is still open.
- A community comment (December 2024) quotes a Google Cloud blog saying Identity Platform passkeys are in **private preview**. Status and GA date are unconfirmed; do not plan on it.
- Firebase MFA offers SMS and TOTP only (per the docs index).
- **Existing credentials cannot be "imported" into Firebase** because Firebase stores none. A WebAuthn credential is a credential id plus a COSE public key, bound to its **RP ID**. Nothing in Firebase takes it.

### What this means for ours
Our passkeys (ADR-190) live in our database (`passkeys`: credentialId, COSE publicKey, signCount, transports, deviceType) with RP ID = the apex `mtb3a.com`. They stay valid only while the ceremony is verified against RP ID `mtb3a.com`, in an origin that browsers and apps accept for it. The credential itself never needs to move; what has to move is the service that verifies it.

### Approach: a passkey service beside Identity
1. A small service in the Identity project (Cloud Run) runs the WebAuthn ceremony (`@simplewebauthn/server`, as today: attestation none, discoverable credentials, user verification required, ES256 + RS256, single-use 5-minute challenges).
2. On a valid assertion it looks up the credential's owner (`uid`) and mints a **Firebase custom token** (`createCustomToken(uid, {auth_method: 'passkey'})`), signed through IAM `signBlob` (Service Account Token Creator on the service's account, no key file). The client calls `signInWithCustomToken`. The app then holds a normal Firebase session.
3. Custom tokens live one hour, but the Firebase session they start continues until signed out or revoked. `uid` is 1 to 128 characters. `amr`, `acr`, `sub` and other OIDC names are reserved claims, so the method goes in a custom claim (`auth_method`).
4. The passkey table moves from MTB3A Postgres to the passkey service's store, keyed by Identity `uid`. A one-time copy keeps credential ids, public keys and sign counts unchanged.
5. Step-up (add a passkey needs a recent sign-in, ADR-190 d5) uses the Identity token's `auth_time`.

### RP ID: the one decision that is hard to undo
A passkey is bound to its RP ID for life. Options:

| Option | Existing passkeys | New passkeys | Cost |
|---|---|---|---|
| **A. Keep RP ID `mtb3a.com`** | Work unchanged | Prompt reads "mtb3a.com" for every Barmajiyat app | Wrong brand for Sondok, Malafat, Mthool; other domains need Related Origin Requests |
| **B. New RP ID `brmajiyat.com`**, legacy ones re-enrolled | Re-enrol once, at next sign-in | Neutral company domain | Re-enrolment (few people today: memory says Basel is the only real user, so the cost is near zero) |
| **C. Both** (recommended for the transition) | Keep verifying under `mtb3a.com` | Created under `brmajiyat.com` | The service stores `rpId` per credential and the login page offers both |

**Decided (Basel, 2026-12-12): C, then retire `mtb3a.com` passkeys when the last legacy credential is replaced.** Retirement rule: when no active credential has `rpId = mtb3a.com`, remove the legacy RP ID, the `/.well-known/webauthn` list and the apex `webcredentials` entry. Until then, a person who signs in with a legacy passkey is offered a new one under `brmajiyat.com` (ADR-191's prompt budget). For C to work from `id.brmajiyat.com` and from Sondok/Mthool origins, `mtb3a.com` serves `/.well-known/webauthn` (WebAuthn Related Origin Requests) listing the allowed origins. ROR needs a recent browser (Chrome and Safari have it; confirm Firefox and Android Credential Manager support at build time, O5). The iOS app needs `webcredentials` for both domains in its entitlements and both domains' `apple-app-site-association` files (ADR-190 d8 only covers the apex today); Android needs `assetlinks.json` on both.

### If passkey-first is a hard requirement
Firebase's gap is the strongest argument against it. An identity provider with native passkeys (Keycloak 26, Zitadel, Auth0, Cognito, Clerk) removes the custom passkey service, at the cost of replacing Firebase Auth and re-doing Malafat's integration. This brief keeps Firebase because Malafat is already on it and push already lives in Firebase. Revisit if the passkey service turns out heavier than expected.

## 6. API contracts and error states

- `POST /v1/auth/identity` (MTB3A): `Authorization: Bearer <Identity ID token>` returns the session or 200 with `/v1/me`. Errors: `401 TOKEN_INVALID`, `401 TOKEN_EXPIRED`, `403 ACCOUNT_NOT_LINKED` (no invite, no match), `403 EMAIL_NOT_VERIFIED`, `403 ACCOUNT_UNDER_REVIEW` (ADR-190 d4), `409 LINK_CONFLICT` (two MTB3A users claim one email).
- `POST /passkey/authenticate/options|verify` and `/passkey/register/options|verify` (passkey service): same shapes as today's MTB3A routes, plus `rpId` per credential. Errors keep today's codes (`PASSKEY_LIMIT`, `RECENT_SIGN_IN_REQUIRED`, counter-went-backwards audit).
- Entitlement read for partners: `GET /v1/partner/entitlements?profileId=` with token plus service credential (ADR-514 d4); unknown key grants nothing.

## 7. Reuse analysis

Reuse: `auth/webauthn.ts` and its tests (move into the passkey service), `auth/passkey-names.ts`, `passkey-providers.json`, `passkey-prompt.ts` (client prompt budget, ADR-191, ADR-383), the purge catalog for account close (ADR-188). New: the passkey service, the token-verification middleware, the link and migration scripts, the Identity Terraform.

## 8. Impact

- `server/src/auth/*` (sign-in, middleware, store-guard, step-up, operator-gate, malafat-step-up), the portal sign-in, `/setup`, `/recover`, the Flutter app sign-in, Malafat's login.
- Operators (ADR-212: accounts with a passkey behind one gate) must be re-gated on Identity claims.
- Mail (sign-in code, reset, verification) moves to Identity's templates or stays ours by blocking functions; Arabic, English, Hebrew either way (O6).
- Jira: retitle MUT-1753, MAL-1691; MAL-1539 (Malafat as provider) retires as in ADR-514.

## 9. Infra and cost

- Project `barmajiyat-identity` (done). Identity Platform upgrade **not yet enabled**: needed for blocking functions, MFA and the custom domain; enable it deliberately (it changes billing from the Spark-style free tier to per-user pricing, with a free monthly tier; check current pricing before enabling).
- Cloud Run passkey service (min instances 0), IAM Token Creator for custom tokens, Secret Manager for nothing key-shaped (no key files).
- **Terraform:** the project was created with `gcloud` as a bootstrap. Import it into Terraform (`src/infrastructure`) before anything else is added; tracked as MUT-1875 (tech-debt, epic MUT-804).
- Data residency: Firebase Auth user data is not region-selectable. ADR-024 must be re-read and an override recorded if it required EU-only identity data (O1).

## 10. i18n

Every screen, email and error string through i18n keys (ar, en, he). Passkey sheet names the relying party: RP name "Barmajiyat" under `brmajiyat.com`.

## 11. QA scenarios (for release-qa)

1. Sign in with Barmajiyat on the portal with email and password, land on home. (portal)
2. A Malafat-imported user signs in to MTB3A and sees the linked profile. (portal)
3. An unlinked, uninvited Identity account is refused with the account-not-linked message and no MTB3A user is created. (portal)
4. A legacy passkey (`mtb3a.com`) signs in through the passkey service and the session carries `auth_method: passkey`. (portal; manual on iOS)
5. A new passkey is created under `brmajiyat.com` after a recent sign-in; adding without a recent sign-in asks for the password. (portal)
6. Removing a passkey signs out the sessions it opened. (portal)
7. Closing the account revokes Identity sessions and purges passkeys. (portal)
8. A partner backend with a valid token and service credential reads entitlements; an unknown key grants nothing. (API)

Specs go in `qa/features/portal/identity.yaml` and `qa/specs/portal/identity.spec.ts`, tagged `@portal.identity.<id>`.

## 12. Open questions

- O1: ADR-024 residency: is non-EU identity data acceptable?
- O2: DECIDED, option C (both domains, then retire `mtb3a.com`).
- O3: Bearer the Identity token directly, or exchange for an MTB3A session?
- O4: Which hash do MTB3A passwords use (argon2 needs lazy migration)?
- O5: Related Origin Requests and Credential Manager support on the browsers and Android versions you support.
- O6: Mail from Identity templates or ours?
- O7: Single sign-on across domains: v2?

## 13. Rollout order

1. Terraform import; Identity Platform upgrade; blocking functions and test users. 2. Passkey service; copy passkeys. 3. MTB3A API accepts Identity tokens beside its own sessions (both work). 4. Portal and phone sign in through Identity; migrate users by linking. 5. Malafat import and sign-in. 6. Sondok and Mthool. 7. Remove MTB3A's own password and passkey routes; retire MAL-1539.
