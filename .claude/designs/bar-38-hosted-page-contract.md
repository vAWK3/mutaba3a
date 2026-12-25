# BAR-38: the contract between an app and the Barmajiyat page (`id.brmajiyat.com`)

Status: DRAFT by the MTB3A portal fork, 2026-12-20. The hosted-page fork builds to this; change it here, not silently there.

## Why a redirect, and why the fragment
Passkeys under `brmajiyat.com` cannot run on `app.mtb3a.com`, so an app sends the person to the Barmajiyat page and gets them back signed in. The result travels in the **URL fragment** of a redirect (not postMessage: popups are blocked on phones and an opener can be spoofed; not the query: it would reach servers and logs). The fragment never leaves the browser; the app reads it once and removes it with `history.replaceState`.

## App to page (query string, all required unless noted)
`https://id.brmajiyat.com/?app=mtb3a&return=<https url>&state=<nonce>&mode=<signin|manage>&locale=<ar|en|he>`
- `app`: `mtb3a` | `malafat` | `mthool` | `sondok`. Shown as the page's one top line.
- `return`: where to go back. The page checks it against its **allowlist per app** (exact origin + path): MTB3A `https://app.mtb3a.com/identity/return`, plus `http://localhost:*/identity/return` only on a dev build of the page. Anything else: the page shows an error and does not redirect.
- `state`: a random string (>= 16 chars) the app made and stored in `sessionStorage`; the page echoes it unchanged.
- `mode`: `signin` (default) asks for a fresh sign-in and returns a token. `manage` opens the account's own settings (password, second factor, passkeys) and returns nothing unless the person presses back to the app (then `error=cancelled`).
- `locale`: first language to show; the page is Arabic first, right to left, otherwise.

## Page to app (fragment on `return`)
- Success: `#idToken=<Firebase ID token>&state=<echo>`. The token is a normal Firebase ID token of project `barmajiyat-identity` (issuer `https://securetoken.google.com/barmajiyat-identity`, audience `barmajiyat-identity`), minted **right after** a real sign-in, so `auth_time` is fresh (the app and the passkey service require <= 10 minutes; MTB3A's API enforces it since MUT-1753, with 30 minutes to connect an existing account: 401 `TOKEN_STALE`, start again). A passkey sign-in yields it through the passkey service's custom token (`auth_method: passkey` claim).
- Failure or back: `#error=<cancelled|failed>&state=<echo>`.
- The app: refuses a missing or different `state`; removes the fragment immediately; keeps the token in memory only (never `localStorage`), sends it once to `POST /v1/auth/identity`, and, when it then offers a passkey, to the passkey service.

## Second factor
A team ADMIN's second factor (authenticator or email code, ADR-711 d11) is asked **on the page**, before it redirects. The app never sees it.

## Providers on the page
Passkey first, then Google, Apple, then email and password (Basel, 2026-12-20, ADR-720). Create-account is allowed on the page: it makes only a Barmajiyat account.

## What the app does with the token (MTB3A, for reference)
`POST /v1/auth/identity {idToken, client}` -> `signed_in` | `needs_link {email, emailVerified, accountExists}`. Then `POST /v1/auth/identity/link` (password, or `{code}` from `POST /v1/auth/identity/link/code`) or `POST /v1/auth/identity/signup`. Passkey service: `Authorization: Bearer <idToken>` on `/v1/passkeys/register/*` (CORS allows only the RP origins, so the **portal cannot call it from `app.mtb3a.com`**: see below).

## Open point for the hosted-page fork
The passkey service answers CORS only for `brmajiyat.com` origins, so a browser on `app.mtb3a.com` cannot call it. Therefore "Add a passkey" after claiming is a **redirect to the page with `mode=manage&add=passkey`**, which runs the ceremony there and returns `#error=cancelled` or `#done=passkey&state=...`. The portal never calls the passkey service itself.

## Organisations
- The token is org-less. It carries `uid`, `email`, `email_verified`, `auth_time`, `auth_method` and, when the person passed one on the page, `second_factor` (BAR-51). It names no organisation.
- The page takes no org parameter. The query string above is complete; an `org` parameter is ignored.
- The app picks the active org after return, in this order: the org in the URL path, else the last one used on this device, else its own switcher.
- A personal MTB3A profile is never an org: it has no team, never reaches the Team service and is not listed in another app's switcher (ADR-722, BAR-75).
