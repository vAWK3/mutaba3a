# Consent catalog (MUT-1110, ADR-386)

Every consent or permission ask in MTB3A is one entry of one catalog, rendered by one engine per client: an
illustration, a title, a ✓ list of what is included, a ✗ list of what never is, and two buttons of equal weight.

- **The catalog:** `server/src/consent/catalog.json` (canonical; the server's image carries only `server/src`). The
  server validates it at boot (`server/src/consent/catalog.ts`). The portal imports it from there (MUT-1115). The
  phone keeps a byte-identical copy at `assets/consent/catalog.json` in `mutaba3a-flutter` (MUT-1113), pinned by the
  sha256 in `scripts/__tests__/consent-catalog.test.ts`.
- **The re-ask rules:** one pure `shouldAsk` in `server/src/consent/rules.ts` and its Dart twin, both held to the shared
  case table `server/src/consent/__tests__/fixtures/reask-cases.json` (copied to the phone the same way, also pinned).
- **The API:** `GET /v1/me/consents` and `consents` on `GET /v1/me` (each person-scope ask: current version, the
  person's latest answer, `ask`); `PUT /v1/me/consents/{id}` (one answer); `GET /v1/operator/consents` (the yes rate
  per version and surface, from anonymous counts; counts under 5 hidden).

## An entry

| Field | Meaning |
|---|---|
| `id` | snake_case, up to 48 characters; never reused for another ask |
| `version` | the current version of the question, an integer |
| `history` | the older versions still answerable (a device may send an answer it kept); each older than `version` |
| `scope` | `person`: the answer is kept with the account, so every device and the next sign-in read it. `device`: the answer stays on the device (an OS permission is per device); the server only counts it |
| `permission` | for a `device` ask that opens an OS dialog after a yes: `notifications` |
| `surfaces` | where it is asked: `ios`, `android`, `portal` (a `device` ask never on `portal`) |
| `illustration`, `motif` | optional asset keys of the Claude Design illustration and the ✗-list motif (none: a text-only ask, MUT-1253) |
| `strings` | absent on a consent the engine never asks (MUT-2318: `marketing_email`, asked on the sign-up screen and changed from the mail settings; such an entry has no illustration or motif, is left out of `GET /v1/me/consents`, and `PUT` on it is 404). Otherwise string ids, never text: `title`, `taken` (3–4) and `notTaken` (3–4) together, and/or `points` (1–4 plain sentences, no ✓/✗, for an agreement such as `receipt_ai`, MUT-1253), `accept`, `decline`. Each client maps an id to its own key: Flutter `consent` + PascalCase (`usage.taken1` → `consentUsageTaken1`), portal `hosted.consent.` + id (`hosted.consent.usage.taken1`). Every id needs ar, en and he in each client (their parity tests) |
| `reask` | `accepted: never` (a yes is never asked again); `declinedOlderVersion: once` or `never`; optional `declinedPromptAfterDays` (whole days from 1, MUT-778) |

## The re-ask rules

- No answer: ask.
- A yes, under any version: never ask again.
- A no from Settings or You (`source: settings`): final under any version. It was a deliberate "off".
- A no from the ask (`source: prompt`) under the current version: final, unless the entry has `declinedPromptAfterDays`
  and the answer is that old (MUT-778: 90 for `usage_analytics`). Each new no starts the wait again.
- Any other no under the current version: final.
- A no from the ask (`source: prompt`), or a version-1 answer a device kept from before the engine (`source: legacy`),
  under a version in `history`: asked **once** more when `declinedOlderVersion: once`. The answer to that ask is stored
  under the current version, so it is never asked a third time.

## Counting

An answer to the ask itself (`source: prompt`) adds one to `consent_counts` (consent, version, surface, choice): for a
person-scope ask only when the person's answer is new or changed, for a device-scope ask once per `Idempotency-Key`.
Settings answers and legacy uploads never count. No person and no time is stored with a count, and the screen's own view
is never counted anywhere (nothing is sent to PostHog before a yes).

## How to add an ask

1. Add the entry to `catalog.json` (version 1, `history: []`), with string ids only.
2. Bump the catalog's `version` (minor) and append its sha256 to `PINNED_VERSIONS` in
   `scripts/__tests__/consent-catalog.test.ts` (`shasum -a 256 server/src/consent/catalog.json`).
3. Add the strings to each client that asks it, in ar, en and he, and copy `catalog.json` to the phone.
4. Call the engine with the new id (`showConsent(context, '<id>')` on the phone). No engine change.

## How to change a question

A change in what an ask means (a ✓ or ✗ item, the title, what is collected) is a **new version**: set `version` to the
next integer, add the old one to `history`, bump the catalog's `version`, pin it. People who said yes are not asked
again; people who said no to the ask under the old version are asked once (with `declinedOlderVersion: once`). A
wording fix that keeps the meaning keeps the version. Every usage item rests on the privacy policy
(`landing.privacyPolicy.usageAnalytics`): re-read it when an item changes.

## Copy rule (Basel 2026-12-03)

Consent screens are the one exception to the minimal-copy rule, and only as lists: 3–4 items per list, each up to 4
words, never a paragraph, no "learn more" line. The copy deck is `.claude/designs/mut-1110/copy-deck.md`.

## An agreement (MUT-1253)

An agreement is a person-scope entry with `points` instead of the data lists, asked when the person turns something on
(not at launch): `receipt_ai` before AI receipt reading. The server checks it as **a yes under the entry's current
version** (`acceptedCurrent` in `server/src/consent/view.ts`); the feature's own route refuses without it
(`PUT /v1/me/receipt-ai` answers 409 `AI_AGREEMENT_REQUIRED`). Clients record the yes (`source: settings` from a switch,
`prompt` from an in-context offer) and only then turn the feature on. "Not now" sends nothing, so the person is asked
again the next time. A new version of an agreement means everyone agrees again before turning it on (a yes under an
older version no longer counts), whatever `reask` says.

## Marketing email (MUT-2318, ADR-724)

`marketing_email` is a person consent the engine never shows. It is asked as the sign-up screen's second box
(`consent.marketingEmail` on `POST /v1/signups`, recorded at the setup-link redeem), and changed by the Product news
switch (`PUT /v1/me/mail-prefs`, source `settings`), the mail-off and offers pages and a mail client's one-click
(`unsubscribe`, surface `email`) and a pilot grant (`pilot_offline`, surface `operator`; never over the person's own
no). Unlike the engine's asks it keeps a history: every change is a `consent_events` row written with the answer
(`server/src/consent/marketing-email.ts`, `recordWithHistory`). Product news and the come-back offer go only to a yes;
no answer is off. Accounts from before it were backfilled under `existing_account`. Its changes are never counted in
`consent_counts`.

### Recorded for the person (MUT-2375, ADR-728)

Whoever opens an account for someone else may record what that person said: `by_accountant` (surface: the client),
`by_operator` (surface `operator`), `by_malafat` (surface `malafat`). The history row says who: `recordedByUserId` (the
accountant) or `recordedByRef` (the Malafat subject); the operator is one role with no account of their own, so only
the source says it. `rules.ts` `replacesAnswer` is the one write rule: a provisioner never replaces the person's own
answer; the person's own answer always replaces a provisioner's or a pilot grant's, the same choice included. The
person's own answer on the setup page of an account an accountant opened is `setup_page` (MUT-2377). A yes to the one more ask after a
self-service sign-up is `signup_ask` (MUT-2381); a no to that ask is not recorded, the sign-up's own no stands. A provisioner's yes is not
mailed on until the account is claimed (`marketingMailAllowed`).

