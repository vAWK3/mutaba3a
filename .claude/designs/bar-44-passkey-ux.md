# BAR-44: the passkey experience, end to end (DRAFT for Basel's approval)

Why this exists: passkeys will be the main way most people sign in. A bad first try (a picker that shows the wrong entry, a dead end after Cancel, a prompt at the wrong moment) costs trust once and is never retried. This is the plan to avoid that. Sources of truth: ADR-711 d8, ADR-720, ADR-190, the wireframes (tab 7).

## 1. The structural problem, and the fix

A passkey for RP ID `brmajiyat.com` can only be created or used by a page on `brmajiyat.com` or a subdomain. The portal is `app.mtb3a.com`. Today's build therefore **redirects** to `id.brmajiyat.com` for every passkey ceremony. That works, but it is the worst moment to leave the app: the person tapped "Passkey" expecting Face ID, and instead the page changes. It also made the offer ambiguous (MTB3A cannot see whether a Barmajiyat passkey exists).

**Recommendation: Related Origin Requests (ROR) with the hosted page as the fallback.**
- `https://brmajiyat.com/.well-known/webauthn` lists the product origins allowed to use the RP ID (`https://app.mtb3a.com`, Malafat's, Mthool's, Sondok's). Chrome and Edge 128+ and Safari 18+ honour it; Firefox support is not confirmed (one source says Firefox 152, May 2026; web.dev says still considering): treat it as unsupported until checked. Browsers allow at most 5 distinct registrable labels: we use 4 products, one spare.
- The portal feature-detects (`PublicKeyCredential.getClientCapabilities().relatedOrigins`, else a try and fall back) and runs the ceremony **in place**: Face ID sheet on the MTB3A screen, no page change. Unsupported browsers and in-app web views get the redirect to the Barmajiyat page, as built.
- The passkey service allows the product origins in CORS and in `expectedOrigin` (the RP ID stays `brmajiyat.com`; passkeys are identical wherever they were made).
- This amends ADR-711 d8's "no related-origins list": that line dropped copying the legacy `mtb3a.com` passkeys, which stays dropped. ROR here only lets product pages use the new RP ID.
- Phone apps are unaffected: native sheets with associated domains for `brmajiyat.com`.

## 2. The rules the experience must keep

1. **A passkey never traps.** Every passkey screen has a visible other way in (email, Google, Apple) one tap away. A cancelled or failed ceremony leaves the person on the same screen, cursor where it was, no error toast for a cancel.
2. **One door says "passkey".** On the MTB3A sign-in the quiet "Passkey" link runs the Barmajiyat ceremony. If it ends in cancel or "none found", one inline line offers "Try your older MTB3A passkey" (the legacy RP `mtb3a.com`, until R3). The OS never shows two lists on one tap.
3. **Passkey sign-in without an MTB3A link is not an error.** It lands on the same link-or-start screens as any Barmajiyat sign-in.
4. **Offer at the right time only:** after the first successful sign-in on a device that can hold one (`isUserVerifyingPlatformAuthenticatorAvailable`), once the person has a working session, never during a failed attempt, never full-screen. Not on a device the person marked "shared" (a "Not now" on a browser profile hides it 30 days; three offers at most). With ROR the portal asks the passkey service how many passkeys the account has: **never offer when one exists for this account** (and if this device already made one, the `excludeCredentials` check answers "already added").
5. **Recovery always exists.** No account is passkey-only: creating a passkey requires another working way in (password, Google, Apple, or a verified email). Removing the last non-passkey way in while one passkey remains asks for a second passkey first.
6. **No jargon, one line.** Titles name the action ("Add a passkey"); errors say what to do ("Use another way"). Arabic and Hebrew via the copy pass, right to left.

## 3. Failure modes and what the person sees

| # | What happens | Behaviour |
|---|---|---|
| 1 | Cancels the sheet / times out | Stay put, no message. After two in a row: show "Use email instead" more prominently. |
| 2 | No passkey on this device (new laptop) | The browser offers "use a phone" (QR, hybrid). Our screen always shows the other ways. |
| 3 | Passkey deleted from their provider but still in our list | Sign-in cancels like #1; the Passkeys list shows "Last used 5 months ago"; Remove is one tap. |
| 4 | Picks an old `mtb3a.com` passkey on the Barmajiyat door (or the reverse) | Cannot happen: the OS lists only the RP asked. The "older passkey" line covers it (rule 2). |
| 5 | In-app browser or web view with no passkey support | Detect; send to the system browser with one line, or use email. Never a blank sheet. |
| 6 | Passkey sign-in succeeds, no MTB3A link | Rule 3. |
| 7 | Adds the same device twice | `excludeCredentials`: shows "Already added" as success. |
| 8 | Lost or stolen phone | Sign in another way, remove the old passkey in the list, add a new one. The list names each passkey ("iCloud Keychain", "Chrome on Mac"), last used, and says whether it syncs. |
| 9 | Cloned authenticator (counter goes back) | Refused as "Use another way"; audited (already built). |
| 10 | Service or signer is down | One line "Try again or use another way"; email and password keep working because they do not depend on our services. |
| 11 | Firefox / old Safari without ROR | Redirect to the Barmajiyat page and back; the page answers `#done=passkey` (already built). |
| 12 | Removing a passkey | Needs a recent sign-in; the last way in cannot be removed; removal asks once. |
| 13 | Second factor for team ADMINs | A passkey with user verification counts as the strong factor; no extra code asked after a passkey sign-in (decide with BAR-51). |

## 4. Quality gates before this is "on"

- **Real devices, not simulators.** Passkey ceremonies and Face ID cannot be trusted in a simulator. Manual matrix recorded once per release: Safari (macOS, iOS), Chrome (macOS, Windows with Hello, Android), Edge, Firefox, one in-app browser, hybrid QR, iCloud Keychain, Google Password Manager, 1Password. A short checklist lives in the QA catalog as `manual: true` scenarios, with the pass date.
- **Telemetry** (PostHog, release builds only): `passkey_offer_shown|accepted|dismissed`, `passkey_sign_in_success|cancelled|failed` with a reason and the browser family, `passkey_fallback_used`. Alerts: success rate under 85% of attempts, or any spike of `failed`.
- **Kill switch:** the Barmajiyat page and the portal read a flag that hides the passkey door without a deploy; sign-in stays on the other ways.
- **Staged rollout:** web first at 100% of the offer for Basel's own account and the pilot businesses for a week, then everyone. Phone after.
- **Accessibility:** buttons labelled, focus returns after the sheet, works with a screen reader, no time-limited prompts beyond the OS's own.

## 5. Build list (new tickets under BAR-37)

1. Serve `/.well-known/webauthn` at the apex (with the association files, same hosting step); passkey service CORS and `expectedOrigin` for product origins; portal in-place ceremony with capability detection and the redirect fallback.
2. Conditional UI (passkey autofill in the email field) on the Barmajiyat page and the portal door, where the browser supports it.
3. The "older MTB3A passkey" line and the offer rules (rule 4) with the passkey count call.
4. The Passkeys list (names, last used, syncs, Remove) and the "last way in" guard.
5. Telemetry, alerts, kill switch.
6. The manual device matrix and the recorded checklist.

## 6. Decisions for Basel

- **P1** ROR with hosted-page fallback (recommended) or keep the redirect only for R1.
- **P2** One "Passkey" link that runs the new ceremony, with the one-line older-passkey fallback (recommended) or two separate links.
- **P3** A passkey sign-in counts as the second factor for team ADMINs (recommended) or not.
- **P4** Staged rollout as above.
