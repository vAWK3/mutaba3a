# MUT-1747 UX: suite platform, and Sign in with MTB3A (MUT-1784)

epic-ops ux-architect, 2026-12-12. Inputs: `research.md`, `shape.md`, ADR-514..517, housekeeper note (Confluence
40796161), Basel's term rulings of 2026-12-12 (relayed by the planner), the shipped portal (`SignInPage.tsx`,
`AuthLayout.tsx`, `ConsentPage.tsx`, `ConnectedAppsDrawer.tsx`, `hosted.malafatSignIn.*`, `hosted.secondWayIn.*`,
`hosted.connectedApps.*`), `DESIGN.md` and Brand v2 tokens.

Wireframes: `wireframes.html` (same folder). Three alternatives A/B/C, desktop + phone, en/ar/he, light/dark, an app
switch (Malafat reaches 2 of Basel's profiles, HR 1, Sondok 0). **Basel picked "A with B's hint" (2026-12-12 07:50).**
The page is refined for that pick; B and C stay on the page marked "not chosen", for reference (cheaper than deleting,
and the planner can show what was weighed). Everything else in this file is decided here (no UI).

## 0. Decided by Basel (2026-12-12), applied throughout

1. Customers say **Connected app** («تطبيق متصل», «אפליקציה מחוברת»), never "partner app". "Partner app" stays the
   team's word in code and tickets. ("Partner" is a firm role, «شريك».)
2. **Add-on** takes Malafat's own Arabic and Hebrew word. Not on any screen in this epic (MUT-1748).
3. **No person ever sees "device".** Where a person meets the idea (MUT-1291, not this epic), say "a secure way to
   connect", worded to the context.
4. The Arabic button is **«الدخول عبر متابعة»**. English "Sign in with MTB3A", Hebrew «התחברות עם MTB3A».
5. **Zero eligible profiles is not a dead end on MTB3A.** Sign-in completes with identity only (no `profile_id`) and
   returns to the app; the app shows its own next step. Eligible = the person is a member of a profile with that app
   connected, or (later, MUT-1754) a linked employee there.

6. **Pick: A with B's hint.** MTB3A asks Choose a profile after sign-in, only when 2+ profiles qualify, last used
   first. From B: when the app sends a signed hint (or, once signed in, there is exactly one or a last-used profile),
   the card shows which profile the app will get, with a quiet Change that leads to the picker after sign-in.
7. **No account yet → MTB3A's normal quick sign-up**, in his words: "users should have a valid MTB3A account before
   signing in with it, so sign in with mtb3a would take them to quick signup on MTB3A with start plan etc." No account
   is created inside the OIDC flow and there is no reduced sign-up mode. When sign-up finishes, the pending request
   resumes; if it expired, the app restarts it.
8. **The profile name before sign-in comes only from the app's signed request object** (`profile_hint_name`). MTB3A
   never looks up a profile name for a signed-out visitor. After sign-in the hint is checked against the eligible
   profiles: eligible → preselected; not eligible → A's picker, or identity only when none qualify.

Nothing in MUT-1784 is pending Basel any more.

## 1. Information architecture

### Objects and names

| Object (team word) | Customer word en | ar | he | Seen where |
|---|---|---|---|---|
| Partner app / OIDC client | Connected app (by its own name: Malafat, Sondok, HR) | تطبيق متصل | אפליקציה מחוברת | sign-in page context line, Settings › Connected apps |
| Profile (the tenant every app attaches to) | Profile | ملف | פרופיל | Choose a profile |
| Integration (profile ↔ app link) | not named; "connected to {app}" | متصل بـ | מחובר ל- | nowhere new in v1 |
| Scope | Permissions (only if ever shown) | الصلاحيات | הרשאות | not shown: first-party apps get no consent |
| Entitlement / catalog key | never shown (MUT-1748 names it) | — | — | — |
| Device credential | never "device"; "a secure way to connect" (MUT-1291) | — | — | — |
| MTB3A as identity provider | Sign in with MTB3A | الدخول عبر متابعة | התחברות עם MTB3A | the button inside each app |

Why "profile", not "business": the portal already says Profiles / «الملفات» / «פרופילים» on the chip sheet, and
"Choose a profile" / «اختر ملفًا» / «בחירת פרופיל» is a shipped string (`hosted.emailIn.chooseProfile`). One word
across the portal (principle 8). The research draft «اختر العمل» is dropped.

Arabic: the app name stays **Malafat in Latin letters** inside Arabic, as every shipped string does. Writing it «ملفات»
would read as "profiles" (the plural of «ملف»), and «للمتابعة إلى ملفات» would read "to continue to the profiles".
Likewise the context line avoids «متابعة» as a verb next to the brand: «للدخول إلى Malafat», not «للمتابعة إلى».

### Where it lives

- **Portal routes (MUT-1784):** no new route. `/sign-in` gains a "continue to an app" mode when it carries an OIDC
  request (`?request=<id>`, the same request-id pattern `/connect/approve` uses). After sign-in the request resumes on
  `/connect/continue?request=<id>` (A's Choose a profile, the return, the errors). `/connect/approve` stays for
  third-party agents (Claude) and is never shown to first-party apps.
- **Settings › Connected apps** (the person side, Model 2: "the You side is only the person"): the existing drawer,
  generalised to every connected app. A profile's own link to an app (the integration) stays on the profile side
  (profile settings page), unchanged in this epic.
- **Entry points:** only from the apps. The "Sign in with MTB3A" button sits on Malafat web, Malafat Flutter (opens a
  browser sheet: ASWebAuthenticationSession / Custom Tab), Sondok back office, later HR's own app. MTB3A's own sign-in
  page never shows a "Sign in with MTB3A" button, and **hides "Sign in with Malafat" while continuing to an app**
  (no loops between the two identity providers).
- **Phone:** the phone surface of this epic is the **portal in a mobile browser sheet** opened by the app, not the
  MTB3A Flutter app (shape: out of scope). Passkeys work there (same origin, app.mtb3a.com).

## 2. Journeys

**Rana, a lawyer at Sader & Co. Law, first morning after Malafat switches to Sign in with MTB3A (MAL-1691).**
Opens Malafat on the office PC → taps «الدخول عبر متابعة» → MTB3A sign-in, "to continue to Malafat" → she already has
an MTB3A account from Sign in with Malafat, so her passkey signs her in → she has one profile reachable through Malafat
(the firm) → straight back to Malafat, in the firm. One tap after the passkey. The hundredth morning: MTB3A remembers
her session, so it is "Continue as Rana", one tap, back.

**Basel, partner at the firm and owner of his own software business, both on Malafat.** Taps Sign in with MTB3A →
signed in already → "Continue as Basel" → Choose a profile (the firm first, because it was last; focused) → one tap →
back in Malafat in that profile. Malafat's own "switch office" control sends him through the same request with
`prompt=select_account`, which lands directly on Choose a profile.

**A restaurant owner trying Sondok, no MTB3A account.** Taps Sign in with MTB3A → the sign-in card → "Create an
account" → MTB3A's normal `/signup` (email, the plan picker with Starter, the terms) → "Check your email" → the link
opens `/setup` (password or passkey) → the usual steps (What will you track?, business details, the scan tour) → at
the end the portal opens `/connect/continue?request=…` instead of Home → the request resumes → no profile is connected
to Sondok yet → identity only → Sondok shows its own "connect your business" step. If she opened the mail link in
another browser, or after the request's 10 minutes, MTB3A opens Sondok's registered sign-in start
(`initiate_login_uri`); Sondok sends a new request; she is signed in, so it is one tap, Continue as.

**A Sader staff member whose access was removed.** Malafat's cached profile is gone; Malafat sends
`profile_hint=<id>`; MTB3A sees no access → Choose a profile with the lost-access line above the remaining profiles
(or identity only if none remain).

**Rana, Malafat sends a signed hint.** Signed out, the card shows "Sign in · to continue to Malafat" and under it the
quiet line "Sader & Co. Law · Change". Passkey → straight back, in the firm. Signed in another day: "Continue as Rana"
with "Sader & Co. Law · Partner · Change" above the button. Change → Choose a profile.

## 3. Flows (MUT-1784, A with B's hint: Basel's pick)

```
App ──authorize(client_id, redirect_uri, PKCE, state, nonce, [prompt], [login_hint], [request=<signed JWT with
      profile_hint + profile_hint_name>])──▶ /oauth/authorize
  ├─ client unknown / redirect not registered ─▶ MTB3A error page (never redirect to an unregistered URL)
  ├─ client turned off (operator) or OIDC_PROVIDER off ─▶ "Can't sign in to {app} right now" + Back to {app}
  └─ ok ─▶ request stored (10 min) ─▶ /sign-in?request=…
        ├─ signed out ─▶ card "Sign in · to continue to {app}" (email + password, passkey, emailed code)
        │     ├─ signed hint ─▶ quiet line "{profile_hint_name} · Change" (no ring colour, no role: nothing looked up)
        │     ├─ no hint / unsigned hint ─▶ no profile line
        │     ├─ Change ─▶ the line goes; after sign-in Choose a profile opens (when 2+ qualify)
        │     ├─ two-step on ─▶ existing TwoFactorStep, context line kept
        │     └─ Create an account ─▶ normal /signup (plan picker, Starter first) → Check your email → /setup →
        │           usual steps → /connect/continue?request=… → resume; request gone ─▶ app's initiate_login_uri
        ├─ signed in, prompt≠login ─▶ "Continue as {name}" / "Use another account"; above the button the profile the
        │     app will get ({name} · {role} · Change) when: the hint is eligible, or exactly one qualifies, or a
        │     last-used one qualifies. Change ─▶ Choose a profile
        └─ signed in, prompt=none ─▶ no page: return at once, or error login_required
  after identity:
        ├─ app requires two-step (client acr) and account has none ─▶ "{app} needs two-step sign-in" → set it up inline → resume
        ├─ eligible profiles = 0 ─▶ return, identity only (no profile_id)                      [Basel 2026-12-12]
        ├─ = 1 ─▶ return with it
        ├─ shown profile kept (no Change) ─▶ return with it
        ├─ hint not eligible ─▶ Choose a profile with "You no longer have access to {profile}." (or identity only)
        └─ ≥ 2 and nothing shown, or Change ─▶ Choose a profile: last used first and focused; one tap ─▶ return
  return: "Opening {app}…" + "Open {app}" link after 3 s (a stuck custom scheme); redirect with code + state
```

Edges:
- **Request expired** (older than 10 min, or already answered in another tab): "This sign-in has expired. Start again
  from {app}." + Back to {app}, which redirects with `error=login_required` so the app starts a fresh request.
- **Use another account:** signs out of the portal on this browser (same as Sign out), keeps the request, shows the
  signed-out card. Nothing else changes.
- **Cancel** in the phone browser sheet: the app receives the platform's cancel; nothing on MTB3A.
- **Interrupted** (tab closed, phone locked): the request lives 10 minutes; reopening the URL resumes where it was;
  the emailed-code and two-step steps already survive reloads (`keptSignIn`, MUT-1627).
- **Signed-out mode on this browser** (local records, MUT-286): the card signs in as usual; local records stay on the
  device untouched, as today.
- **Under review / rate limited / unreachable:** the shipped banners and the under-review screen, context line kept.
- **Remembered choice:** per person per app, server side (last `profile_id` issued to that client for that user), so
  it follows the person across browsers. Never a "remember me" checkbox.
- **Account linking** (Malafat users who signed in with Malafat before): the account already exists (MAL-1539 made it),
  and the Malafat user ref is already linked by signed claim. No email matching, ever (ADR-254).

- **No account → normal sign-up:** `/signup` is unchanged; the request id rides in `next` through the email link and
  `/setup`; the sign-up's last step goes to `/connect/continue?request=…` instead of Home. The only new behaviour is
  that redirect. A request older than 10 minutes, or one from another browser, falls back to the app's registered
  `initiate_login_uri` (OIDC third-party-initiated login): the app starts again and the person, now signed in, sees
  Continue as.

Not chosen, for reference. **B:** the card always leads with the profile and Change opens rows inline; a hint the
person can't reach has its own "You're not in {profile}" state. **C:** MTB3A never shows
profiles; it returns identity only every time, and each app calls `GET /v1/me/connections` and draws its own picker,
remembered choice and lost-access state.

## 4. State inventory (MUT-1784)

| Screen | States | Shows |
|---|---|---|
| Sign-in card, continue mode | idle, submitting, invalid, passkey refused, rate limited, unreachable, expired session, under review; × signed hint (profile line) / no hint / after Change | shipped sign-in, plus the context line (app mark slot + "to continue to {app}"); with a signed hint the quiet line "{profile_hint_name} · Change"; no Sign in with Malafat door; "Continue on this device" hidden |
| Emailed code | sending, sent, wrong, expired, too many, wait | shipped `SignInCodeStep`, context line |
| Two-step | app code, recovery code, wrong, too many, expired | shipped `TwoFactorStep`, context line |
| Normal sign-up (unchanged screens) | `/signup` form + plan picker, closed, Check your email, `/setup`, What will you track?, the usual steps | shipped; the one change: its last step opens `/connect/continue?request=…` |
| Resume after sign-up | request alive → returning; request gone → "Opening {app}…" to the app's sign-in start | the Returning screen |
| Continue as | ready, busy; × profile shown (hint eligible, one, or last used) / none shown | the person (avatar initials, name, email); "{profile} · {role} · Change" when shown; Continue as {first name}; Use another account |
| App needs two-step | needs setup, setting up (inline, shipped setup drawer as a pane), done → resume | title + Turn on two-step sign-in + Back to {app} |
| Choose a profile (A) | list (2+), busy row, lost-access banner + list | rows: ring dot, profile mark, name (`dir=auto`, ellipsis), role; last used first and focused; Use another account |
| Returning | redirecting, stuck after 3 s | loader (`BrandLoader`), "Opening {app}…", "in {profile}" when one was chosen; Open {app} |
| Error page | client unknown, redirect not registered, app turned off, request expired, unknown | one banner, one action (Back to {app} when the app is known) |
| Settings › Connected apps | loading, list, empty, unreachable, disconnect confirm (in row), disconnecting, failed | one row per app + profile: app mark slot, "{app} · {profile}", "Connected {date} · last used {date}" (24-hour), Disconnect |

Loading uses `BrandLoader`/`CheckingSession`; no state uses a status chip (status only when wrong).

## 5. Copy deck (MUT-1784). New keys under `hosted.continueToApp.*`; reused keys named.

| Key | en | ar | he |
|---|---|---|---|
| (app side) button | Sign in with MTB3A | الدخول عبر متابعة | התחברות עם MTB3A |
| ctx | to continue to {app} | للدخول إلى {app} | כדי להמשיך ל-{app} |
| title | reuse `hosted.auth.title` Sign in | تسجيل الدخول | התחברות |
| continueAs | Continue as {name} | الدخول باسم {name} | כניסה בתור {name} |
| otherAccount | Use another account | استخدام حساب آخر | שימוש בחשבון אחר |
| choose | reuse `hosted.emailIn.chooseProfile` Choose a profile | اختر ملفًا | בחירת פרופיל |
| role.* | reuse members/firm role labels: Owner, Partner, Bookkeeper, Personal | مالك، شريك، مسؤول الحسابات، شخصي | בעלים, שותף, מנהל חשבונות, אישי |
| lostAccess | reuse `hosted.auth.lostAccess` You no longer have access to {profile}. | لم يعد لك وصول إلى {profile}. | אין עוד גישה אל {profile}. |
| opening | Opening {app}… | جارٍ فتح {app}… | פותחים את {app}… |
| open | Open {app} | افتح {app} | פתיחת {app} |
| inProfile | in {profile} | في {profile} | ב-{profile} |
| back | Back to {app} (reuse `hosted.consent.refused.back`) | العودة إلى {app} | חזרה אל {app} |
| disabled | Can't sign in to {app} right now | تعذّر الدخول إلى {app} الآن | אי אפשר להיכנס ל-{app} כרגע |
| expired | This sign-in has expired. Start again from {app}. | انتهت صلاحية تسجيل الدخول هذا. ابدأ من جديد من {app}. | פג תוקף ההתחברות הזו. התחילו מחדש מ-{app}. |
| needsTwoStep | {app} needs two-step sign-in | يتطلب {app} الدخول بخطوتين | {app} דורש אימות דו-שלבי |
| turnOnTwoStep | Turn on two-step sign-in | تفعيل الدخول بخطوتين | הפעלת אימות דו-שלבי |
| change (the quiet profile line) | Change | تغيير | שינוי |
| profileLine | {profile} · {role} (signed out: {profile} only) | {profile} · {role} | {profile} · {role} |
| Create an account → normal sign-up | reuse `hosted.auth.create.*`, `hosted.signup.*`, `hosted.setup.*` (no new strings) | — | — |
| connectedApps.title | reuse Connected apps | التطبيقات المتصلة | אפליקציות מחוברות |
| connectedApps.row | {app} · {profile} | {app} · {profile} | {app} · {profile} |
| connectedApps.confirm (was Malafat-only) | Disconnect {app} from {profile}? | فصل {app} عن {profile}؟ | לנתק את {app} מ-{profile}? |
| connectedApps.disconnected | {app} is disconnected from {profile}. | فُصل {app} عن {profile}. | {app} נותק מ-{profile}. |
| connectedApps.empty (was "No apps act for you.") | No connected apps. | لا تطبيقات متصلة. | אין אפליקציות מחוברות. |
| connectedApps.unknownFirm | reuse | مكتب لم يعد متصلًا | עסק שכבר אינו מחובר |

Arabic and Hebrew are drafts until the `arabic-copy-pass` skill and Basel (Hebrew: MUT-689) approve; English through
`/slopmonster`. App names stay Latin in every language (Malafat, Sondok; HR's brand is MUT-1692, "HR" meanwhile).

Removed copy: no explainer under Choose a profile, no "why we ask", no "remember this choice" checkbox, no consent
text for our own apps.

## 6. Connected apps (Settings, the person side)

- One row per **app + profile** the person has a live grant for (delegated tokens, OIDC refresh tokens).
  `{app} · {profile}`, then `Connected {date} · last used {date}` (24-hour times, Levantine months).
- **Disconnect** confirms in the row (shipped `hp-passkey-confirm` recipe): "Disconnect {app} from {profile}?" Keep /
  Disconnect. It revokes that app's tokens for that profile at once; the app signs the person in again next time,
  and records the app wrote stay.
- An app signed in with identity only (no profile) shows as `{app}` alone.
- App marks: MalafatMark exists; **Sondok and HR marks do not**, so their slot stays out (name only) until Claude Design
  delivers them (rule: never a stand-in icon). Listed for the moments-designer.
- AI agents (Claude) stay in Connect Claude, as today.

## 7. The server parts, from the caller's side (no UI; decided here)

All errors use the existing envelope `{ error: { code, message, details?, requestId } }`; every new code is a contract
change in `openapi.yaml` (Malafat vendors it). OAuth/OIDC endpoints use RFC 6749 error bodies instead.

### 7.1 Partner registry and providers (MUT-1750)

- Providers: `MALAFAT`, `SONDOK`, `HR`. Each API key, OAuth client and device credential belongs to exactly one
  provider; the operator console registers them (no self-registration for partner apps).
- `GET /v1/partner/self` (any partner credential) → `{ provider, credentialKind: "api_key"|"delegated"|"device",
  environment, scopes[], profileId? }`. Lets an app check its own setup in a health probe.
- Errors: `INVALID_API_KEY` 401, `API_KEY_REVOKED` 401, `API_KEY_ENVIRONMENT_MISMATCH` 401 (existing), new
  `PROVIDER_DISABLED` 403 (`details.provider`): the operator turned the app off. Retry: none; alert the app's team.
- What a person notices: nothing, unless a provider is turned off; then the app shows its own "can't reach MTB3A".

### 7.2 Scope model (MUT-1752)

- A table: provider × credential kind → allowed scopes. A credential may hold only scopes from its row; the
  authorize request may ask only for those (`invalid_scope` otherwise, back to the redirect).
- New scopes: `hr:read`, `hr:write`, `hr:checkin`, `entitlements:read`, `entitlements:grant`, `issuing:device`,
  `ledger:post`. Declared now; each is enforced by the routes that come with its own ticket.
- Missing scope at call time: 403 `INSUFFICIENT_SCOPE`, `details.required: "hr:read"`, plus
  `WWW-Authenticate: Bearer error="insufficient_scope", scope="hr:read"`. Retry: never; it is a setup error.
- Person: never sees scopes. First-party apps get no consent screen (`firstParty: true` clients); third-party apps
  (later) get `/connect/approve` with "Permissions" wording.

### 7.3 Entitlement catalog and `GET /v1/entitlements` (MUT-1751)

- `GET /v1/entitlements?profileId=<id>` (scope `entitlements:read`; a delegated or OIDC token bound to a profile may
  omit `profileId`):
  ```json
  { "profileId": "p_…", "version": 42,
    "items": [ { "key": "hr.work_hours", "on": true, "source": "plan" | "grant" | "partner", "until": "2027-01-31T22:00:00Z" | null } ] }
  ```
  Only keys that are on are listed; an unknown key is off (ADR-514 4). `ETag: "e42"`; `If-None-Match` → 304, so an
  app can poll every few minutes for almost nothing. `Cache-Control: private, max-age=60`.
- Errors: 404 `PROFILE_NOT_FOUND` for a profile the credential doesn't reach (never 403, to avoid revealing it),
  429 with `Retry-After`.
- Person: within a minute of buying, every app shows the feature (webhook poke + re-read); at worst within the app's
  poll interval. Nothing on screen explains this.

### 7.4 Partner grant write path (MUT-1782)

- `PUT /v1/entitlements/{key}?profileId=` (scope `entitlements:grant`, `Idempotency-Key` required):
  `{ "on": true, "until": "…" | null, "ref": "malafat:sub_123" }` → 200 with the new entitlement document and version.
- An app may grant only keys the catalog lists as grantable by its provider (`KEY_NOT_GRANTABLE` 403); unknown key
  `UNKNOWN_ENTITLEMENT_KEY` 422; when MTB3A's own billing already covers the key, the grant is stored but MTB3A wins
  (200, `details.effective: "mtb3a"`). Same key + same Idempotency-Key replays the first answer.
- Retry: safe on 5xx and timeouts with the same Idempotency-Key.

### 7.5 Signed change webhooks (MUT-1783)

- Operator registers one https URL per app per environment; a secret is shown once.
- `POST <url>`, headers `MTB3A-Signature: t=<unix>,v1=<hex hmac-sha256 of "t.body">`, `MTB3A-Event-Id`.
  Body (a poke, no money or personal data): `{ "id": "evt_…", "type": "entitlements.changed" | "connection.removed",
  "profileId": "p_…", "version": 43, "occurredAt": "…" }`.
- The app: verify (5-minute tolerance), dedupe by `id`, ignore if `version` ≤ what it holds, then re-read
  `GET /v1/entitlements`. Answer 2xx within 10 s.
- Retries: 1 min, 5 min, 30 min, 2 h, 6 h, 12 h, then every 24 h to 3 days; then dead (operator can redeliver).
  Order not guaranteed; the version settles it.

### 7.6 OIDC provider (MUT-1753), on the existing OAuth server

- `/.well-known/openid-configuration`, `/oauth/jwks` (ES256, `kid` rotation), `/oauth/authorize`, `/oauth/token`
  (authorization code + PKCE S256; confidential clients by `private_key_jwt` as today; refresh tokens rotate),
  `/oauth/userinfo`, `/oauth/revoke`. Flag `OIDC_PROVIDER`, off by default.
- Authorize extras: `prompt=none|login|select_account`, `login_hint`, `profile_hint` (a profile id the app already
  holds; it skips the picker when eligible).
- ID token claims: `sub` (stable per person), `email`, `email_verified`, `name`, `locale`, `amr`, `acr`, and, when a
  profile was chosen, `profile_id`, `profile_name`, `profile_role`. **No profile claims when the person has none for
  this app** (Basel 2026-12-12); the app shows its own next step.
- `GET /v1/me/connections?client=<id>` (scope `openid`): the eligible profiles, for an app's "switch office" list
  (alternative C relies on it; A and B use it only to refresh a cache).
- Errors to the redirect: `access_denied` (person used Back to {app}), `login_required` (`prompt=none` and no session,
  or the request expired), `interaction_required`, `temporarily_unavailable` (rate limit), `invalid_scope`. Errors that
  can't safely redirect (unknown client, unregistered redirect) stay on the MTB3A error page.

## 8. Decisions

| # | Decision | Principle | From |
|---|---|---|---|
| D1 | Picker only with 2+ eligible profiles; last used first and focused, remembered server side | 3 fewest decisions, 4 survives interruptions | Atlassian, Google |
| D2 | Zero eligible → identity-only return, no MTB3A dead end | 3; Basel 2026-12-12 | Xero (identity apart from tenants) |
| D3 | No consent screen for first-party apps; `/connect/approve` stays for third parties | 3, 5 calm | Google, Atlassian |
| D4 | One sign-in card with a context line, not a new page design | 2 nothing to set up, 8 | Google "to continue to" |
| D5 | Hide Sign in with Malafat and Continue on this device while continuing to an app | 3 one obvious step | — |
| D6 | Desktop uses the width: the app context sits beside the card; phone folds it into one line | brief: desktop not a stretched phone | — |
| D7 | Basel's pick: B's hint on A's card as a quiet line with Change; the name only from the signed request object (`profile_hint_name`), never looked up for a signed-out visitor | 3; Responsibility (no profile-name enumeration by crafted URLs) | Slack, shipped office address |
| D12 | No account → normal sign-up, then the request resumes; expired → `initiate_login_uri` | Basel 2026-12-12; 4 survives interruptions | OIDC third-party-initiated login |
| D8 | Webhook is a poke; the read API is the truth; versions for cheap polling | 4, calm failures | Shopify, Stripe |
| D9 | "Profile", Latin "Malafat" in Arabic, no «متابعة» as a verb beside the brand | 7 Arabic first, 8 | shipped strings |
| D10 | Disconnect in place, per app + profile, under Settings (the person) | DESIGN.md confirm recipe, Model 2 nav | — |
| D11 | Analytics (portal, `docs/analytics/events.json` with MUT-1784): `oidc_sign_in_shown {client}`, `oidc_sign_in_completed {client, profiles: 0|1|many}`, `oidc_profile_picked {client}`, `oidc_sign_in_failed {client, reason: expired|disabled|two_step_required|lost_access|unknown}` | never skip events | shape |

### Conflicts with memory rules (flagged)

- **C1 "Design desktop + phone (Flutter)"**: the phone surface here is the portal in a browser sheet, not the MTB3A
  Flutter app, because partner apps open MTB3A's web sign-in. Said on the wireframe page.
- **C2 settled by Basel:** a person with no account takes MTB3A's normal quick sign-up (Starter plan step and the usual
  steps). It already follows the self-declaration rule, so nothing new is asked of anyone.
- **C3 "Icons only from our set"**: Sondok and HR marks don't exist. Rows show the name without a mark until Claude
  Design delivers them; never a stand-in.
- **C4 "Second sign-in copy"**: `hosted.secondWayIn.*` ("next to Malafat") stays for accounts made by Sign in with
  Malafat; accounts made from Sign in with MTB3A already have a passkey or password, so they never see it.
- **C5 Arabic brand**: «الدخول عبر متابعة» is decided; the card avoids «متابعة» as a verb (shipped `twoFactor.continue`
  «متابعة» on the same card reads as the brand). Recommend the two-step button reads «تابع» in this mode; for the
  arabic-copy pass.

## 9. Alternatives (MUT-1784)

| | Thesis | Best at | Costs | Learns from |
|---|---|---|---|---|
| **A** (chosen, with B's hint) | Identity first; MTB3A shows Choose a profile only with 2+ eligible profiles | one picker for every app; no hint needed; lost access handled once | one extra screen for people with 2+ profiles | Atlassian, Intuit |
| B (not chosen) | The profile the app asks for leads the card; Change opens rows inline | fewest taps for staff in one office; says where you land before you sign in | every app must send a hint; "not yours" state; profile name shown before sign-in | Slack workspace URL, shipped Malafat office address |
| C (not chosen) | MTB3A only proves who you are; each app draws its own picker from `/v1/me/connections` | smallest MTB3A surface; switching office stays in the app | three pickers, three lost-access states to build and keep alike; tokens not bound to one profile | Xero |

Why A: the choice of profile is about MTB3A data (who is a member where), so MTB3A is the one place that can show it
the same way in Malafat web, Malafat Flutter, Sondok and HR; tokens come back bound to one profile (Intuit's realm),
which is what MUT-1751's per-profile entitlements need; and with D7 (B's hint, Basel's pick) firm staff see where they
will land and pay no extra tap.

## 10. For the moments-designer

State inventory: §4. Placeholders on the page, each to be filled by Claude Design or left out (never a stand-in):

| Slot | Where | Note |
|---|---|---|
| `[D? still: Sondok mark]` | context line, desktop app panel, Connected apps row | missing; name only until delivered |
| `[D? still: HR mark]` | same | brand pending MUT-1692 |
| MalafatMark | same | exists (`MalafatMark.tsx`) |
| BrandMark → app mark pair | desktop app panel beside the card | existing marks; the arrow mirrors in RTL, the marks don't |
| PasskeyIcon, ErrorIcon | sign-in buttons, banners | exist |
| App-side empty state | Sondok's own "connect your business" | the app's own art, not ours |

Moments worth a look: the return ("Opening Malafat…", usually under a second; a still frame under reduced motion), the
one-tap Continue as, and Change removing the profile line (opacity only). No haptics or sound: this is a web page in a
browser sheet, and the Vibration API isn't on iOS.

## 11. /apple-design pass (on the chosen A with B's hint)

| # | Finding | Principle | Change |
|---|---|---|---|
| F1 | Continue as and each profile row must show press feedback on pointer-down, not on release | Response | `press` class (scale .96, 120 ms) on rows and the quiet Change; already on `.btn` |
| F2 | A picked row commits on tap; it shows its own spinner and the other rows go inert, never a page loader on top | Response, Feedback (status) | busy row state in §4 |
| F3 | Change on the signed-out card removes the line in place; the card doesn't jump to a new page | Spatial consistency | line collapses with an opacity + height spring (damping 1.0, ~0.3 s); opacity only under reduced motion |
| F4 | Choose a profile replaces the card's body in the same card position, and Use another account returns there | Spatial consistency, Wayfinding | same `AuthLayout` card; content cross-fades, card height springs |
| F5 | Every step names where you are and where you'll go: the context line stays on code, two-step, picker and returning screens | Wayfinding | context line kept everywhere (already) |
| F6 | Every state has a way out: Use another account, Back to {app}, the browser sheet's Cancel. No state traps the person | Agency, Wayfinding | errors carry Back to {app} |
| F7 | The profile line is a quiet text button, never a second primary; one obvious next step per card | Simplicity, Agency | `hp-link-button` at `--text-label` inside a `--surface-2` strip |
| F8 | Last used is first and focused, with no "Last used" label | Simplicity, Purpose | no chip (status only when wrong) |
| F9 | The ring dot and profile mark match the profile chip and sheet, so the same profile looks the same in both places | Familiarity, Craft | reuse `ringColorOf`, `hp-profile-mark`; no ring before sign-in (nothing looked up) |
| F10 | A name shown before sign-in only from the app's signed request | Responsibility (privacy) | D7 |
| F11 | Under 200% text the rows must grow, not clip: names ellipsis in choice rows, full name in the accessible name, 44 px minimum targets | Flexibility (accessibility), Typography | `.hp-profile-row-name` recipe |
| F12 | The picker is a listbox: arrow keys walk the rows, Enter picks, focus starts on the last used | Flexibility | as `ProfileSheet` |
| F13 | Returning: the loader becomes the still frame under reduced motion; "Open {app}" appears after 3 s, not at once | Reduced motion, Purpose | §4 Returning |
| F14 | The auth card stays opaque: it is the task, not floating chrome, so no glass | Materials & depth | none |
| F15 | No haptics or sound | Multimodal feedback (utility) | none |

## 12. What the refinement changed from what Basel saw

1. A's card now carries B's profile line ("{profile} · Change") when the app sends a signed hint; on Continue as also
   when exactly one or a last-used profile qualifies. Change leads to Choose a profile after sign-in.
2. New signed-out states: signed hint (line shown), no hint (app only), after Change (line gone).
3. "Create an account on the spot" is gone from every alternative. In its place, the hand-off to MTB3A's normal
   sign-up (email + plan picker with Starter, Check your email, `/setup`, What will you track?) and the return:
   request resumes, or the app restarts it through `initiate_login_uri`.
4. The hint is no longer "silent" (D7 changed); the "not in {profile}" state now belongs to B only. In A a non-eligible
   hint lands on Choose a profile with the lost-access line.
5. B and C stay on the page, marked "not chosen".
6. Copy: `change` and `profileLine` are new keys; the B-only keys and all create-on-the-spot strings are dropped.
