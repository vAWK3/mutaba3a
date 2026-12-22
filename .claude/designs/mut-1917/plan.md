# MUT-1917 / MUT-1918: passkeys from the Android app (plan, 2026-12-22)

Planner: epic-ops planner. Parent: MUT-1261 (Android parity). ADR: ADR-732 (this branch).

## 1. What changed since the first plan (2026-12-13)

The first plan put Android passkeys on MTB3A's own WebAuthn (`server/src/auth/webauthn.ts`, RP ID `mtb3a.com`).
Basel answered inbox `mut-1917-1213110648` with **A: wait for Barmajiyat Identity's passkey service**. That
service now exists and is merged on `mac-main`:

- `barmajiyat-platform/services/passkey`: RP ID `brmajiyat.com` only (ADR-711 d8), product origins through
  related origins (ADR-721 P1, BAR-58), `GET /v1/config` kill switch (BAR-61), per-IP rate limit on the
  public sign-in routes (BAR-52), `passkey_ceremony` log line per ceremony end (BAR-61).
- `barmajiyat-platform/apps/apex`: `brmajiyat.com/.well-known/assetlinks.json` exists as a **placeholder**
  (`REPLACE_WITH_PACKAGE`, `REPLACE_WITH_SHA256`; "Basel's step 8"), already served `application/json`, no redirect.
- `mutaba3a-flutter` (BAR-55, In Review): the native Barmajiyat passkey door, add flow, Passkeys list and offer.
  `WebAuthnService.isAvailable(barmajiyat: true)` already returns Credential Manager's answer on Android, and
  `platformDoesBarmajiyatPasskeys()` already includes Android. The legacy `mtb3a.com` passkey stays iOS only.

So the identity design changes the Android target: **Android passkeys are Barmajiyat passkeys, RP ID
`brmajiyat.com`, verified by the passkey service. MTB3A's legacy `mtb3a.com` WebAuthn gets no Android origins**
(it ends with the legacy path at R3, ADR-711 d4/d8). This follows Basel's answer; nothing new to ask him.

What is missing today, and why an Android build fails right now:
1. The passkey service refuses any origin that is not `https://` (`originUnder`, `productOrigin`). Credential
   Manager sends `android:apk-key-hash:<base64url SHA-256 of the signing certificate>` as the origin of a
   native-app ceremony, so verify fails with `WEBAUTHN_VERIFICATION_FAILED`.
2. The apex `assetlinks.json` has no MTB3A entry, so Credential Manager refuses the RP ID for the app before
   any request reaches the service.
3. Nothing tells the phone whether Android is configured, so the Passkey link, Settings › Passkeys "Add" and the
   offer would show on Android and fail (MUT-1146 then falls back to email: survivable, but a broken promise).

## 2. Research (Credential Manager facts the build relies on)

- Native Android passkey origin: `android:apk-key-hash:` + base64url (no padding) of the 32-byte SHA-256 of the
  APK signing certificate. One per signing key in use. `@simplewebauthn/server` compares `expectedOrigin` as
  exact strings, so listing these strings is enough; `expectedRPID` stays `brmajiyat.com`.
- Credential Manager checks `https://<rpId>/.well-known/assetlinks.json` (through Google's Digital Asset Links
  service, cached) for a statement with relation `delegate_permission/common.get_login_creds`, target
  `android_app`, the package name and `sha256_cert_fingerprints`. No redirect, `application/json`, 200.
- Play App Signing: installs from Play are signed by Google's **app signing key**; local release builds and
  internal sharing by the **upload key**; debug builds by the debug key. The production list needs the app
  signing key; QA on a real phone (MUT-1911 answer B: real Android over USB) with a locally built release
  needs the upload key too. The debug key is never listed in production.
- Credential Manager passkeys need Android 9 (API 28) and Google Play services; the app's `minSdk` is 26, so
  `getAvailability().android().hasPasskeySupport` stays the gate (it is already).
- The app's own `asset_statements` (manifest) is for password sharing with the portal, not for passkeys; it
  does not need `brmajiyat.com` (the first plan's AC4 is dropped).

## 3. Technical decisions (planner's, recorded in ADR-732)

| # | Decision | Why |
|---|---|---|
| D1 | Android passkeys run only on the passkey service, RP ID `brmajiyat.com`. MTB3A's `auth/webauthn.ts` gets no Android origins. | ADR-711 d8, Basel's answer A; no new legacy credentials to retire. |
| D2 | New service config `PASSKEY_ANDROID_CERT_SHA256`: comma list of `AA:BB:…` (32 colon-separated hex bytes). Each becomes `android:apk-key-hash:<b64url>`. Unset = no Android origins (today's behaviour). At most 4 entries; anything malformed fails startup. | Fingerprints are public; failing closed at boot beats a silent wrong origin. Cap keeps the list explicit (pen-test rule). |
| D3 | `WebauthnConfig` gains `androidOrigins`; both verify calls pass `[...origins, ...androidOrigins]`. The https checks for web origins are unchanged. CORS stays web-only (native calls send no `Origin`). | Smallest change; web behaviour untouched. |
| D4 | `GET /v1/config` adds `androidPasskeys: boolean` (true when at least one Android origin is configured). No new route. | The phone already reads `/v1/config` for `passkeyDoor`; one public, cached route, already rate-shaped by its 60 s cache. |
| D5 | `passkey_ceremony` log line gains `client: 'web' \| 'android' \| 'ios'` from the verified clientData origin (android when it starts with `android:apk-key-hash:`); still no uid, IP or UA string. Registration also records `client` on the stored credential's metadata if the store has a free-form field, else not. | Audit and the success-rate alert can split Android out. |
| D6 | Apex `assetlinks.json` is the one source: the MTB3A entry (`com.barmajiyat.mutaba3a`) replaces the placeholder once Basel gives the fingerprints (an agent commits them; Basel only reads them from Play Console). The file stays a list (Malafat, BAR-56, adds its own entry). A service test parses the file: valid JSON, `get_login_creds`, no placeholder left in an entry whose fingerprints are well-formed. | One source per fact. |
| D7 | Terraform derives the env var from that file: `local.android_cert_sha256` = the `sha256_cert_fingerprints` of entries whose package is in `var.android_packages` (default `["com.barmajiyat.mutaba3a"]`) and that match the fingerprint pattern; placeholders are dropped, so today it is empty (off). `var.android_passkeys_enabled` (default true) can force it empty (Android kill switch). tftest covers placeholder-only, two fingerprints, and disabled. | Config as code; the file and the service cannot drift. |
| D8 | Phone: Android shows Barmajiyat passkey entry points only when `passkeyDoor && androidPasskeys && hasPasskeySupport`; unknown `androidPasskeys` (service unreachable, old service) = **hidden** on Android. iOS ignores the field. | Unlike the door switch, a wrong "on" here always fails; hidden costs nothing (email still works). |
| D9 | Phone error mapping on Android: user cancel = silent (ADR-721 P2); no credential = the existing MUT-1146 email fallback; "RP ID not associated with this app" / DOM `SecurityError` = reported once to Sentry with its platform code, Android passkeys hidden for the session. No new copy. | Same screens and words as iOS; a configuration fault must be visible to us, not to the person. |

## 4. Tickets

- **MUT-1917** (barmajiyat-platform; Size S; Build opus: auth, cross-repo contract): D2 to D7.
- **MUT-1918** (mutaba3a-flutter; Size M; Build opus: auth): D8, D9, comments and design-doc rows, tests.
  Depends on MUT-1917 (the `androidPasskeys` field) and BAR-55 (merged code, In Review).
- **Basel (inbox, not a ticket):** the SHA-256 fingerprints (Play app signing key + upload key) and the
  production steps, `docs/operations/before-release.md` "Android passkeys". Blocks the real-device pass and
  turning Android on, not the builds.

No UI is new: Android uses the system Credential Manager sheet and the screens BAR-55 built. No wireframes, no
moments pass, no copy for the Review Desk.

## 5. Security (MUT-2232 rules)

- No new public route; `/v1/config` gets one boolean. The sign-in routes keep the BAR-52 per-IP limit.
- Origins are an explicit list from config, capped (4), validated at boot; no pattern matching on
  `android:` prefixes.
- Ceremony audit line carries the client kind; Android failures show in the existing alert's metric.
- Fingerprints are public data; no key material is read, copied or stored anywhere.

## 6. QA

- MUT-1917: unit tests in `services/passkey` (config parse, verify with an Android origin through the soft
  authenticator, unknown fingerprint refused, unset refuses all, `/v1/config` field, OpenAPI test, assetlinks
  vs Terraform test); `terraform test`.
- MUT-1918: unit and widget tests for the gate on Android/iOS and the error mapping; a recorded flow on the
  real Android phone over USB (MUT-1911 B) for the hidden state (`androidPasskeys` false); the live ceremony
  (create, sign in, remove) is manual on a real device once Basel's step is done, added to BAR-62's matrix
  (`android-credential-manager` row).
