# Product analytics (PostHog)

What Mutaba3a may count, where, and how we describe it to people. Decision: **ADR-090**.
Epic: MUT-152. The event list, with each event's emitters and meaning, is
[`events.json`](./events.json). This page never copies it.

## Who sends

| Surface | Consent | Story |
|---|---|---|
| Landing pages (`/`, `/hosted`, `/privacy`, `/download`) | None needed: cookieless, nothing stored on the device | MUT-154 |
| Hosted portal | Off until the signed-in person turns it on | MUT-155 |
| Portal pages opened before sign-in (sign-in, sign-up, invites, share links) | None needed: cookieless like the landing, their own SDK instance, nothing stored; only the guard's `COOKIELESS_PORTAL_EVENTS` | MUT-562 |
| Partner `/join` page and the sign-up completion (MUT-582) | None needed: the public pages' cookieless instance; only `partner_link_opened` and `partner_signup_attributed` | MUT-582 |
| Site sign-up attribution (MUT-2266) | None needed: no cookie, no banner. The site writes enums into its link to the portal; the portal keeps them in `sessionStorage` for the sign-up tab only and clears them once sent; the API sends `site_signup_attributed` once per account (production API only, ADR-236) | MUT-2266 |
| Phone app (iOS, Android) | Off until the signed-in person turns it on | MUT-157 |
| The free local app (`/app` in the browser, desktop) | **Never sends** (ADR-024) | — |
| Hosted API server | **Never sends** (MUT-156 closed) | — |

Errors and crashes go to Sentry (epic MUT-146), never to PostHog.

## Rules every surface follows

1. **Only what `events.json` lists, enforced in code.** Each surface runs a guard that drops any
   event or property the contract doesn't list, and has tests proving it: posthog-js
   `before_send`, and on the phone `guardEvent()`, which builds every note itself (the phone posts
   PostHog's capture API with its own small client, no SDK: ADR-092). The guard is **required**.
   - The SDK's own `$` properties are limited too. Every surface keeps:
     - the SDK's **routing and identity fields**: `token`, `distinct_id`, `$device_id`, the
       event's uuid or `$insert_id`, and its timestamp;
     - its **control properties**: `$geoip_disable`, `$process_person_profile`, `$lib`,
       `$lib_version`, and on the landing page the cookieless-mode markers posthog-js adds,
       which PostHog's server reads to make the daily code: `$cookieless_mode`,
       `$raw_user_agent` and `$host` (MUT-154). The landing keeps no `$os` or `$browser`.

     `$session_id` and `$window_id` are dropped. Each surface tests that what it keeps survives
     the guard.
     - **Landing (every landing event):** may keep PostHog's URL, UTM, referrer and device-type
       properties. Drop `$referrer` and `$referring_domain` when the referrer is this site's
       local app (`/app…`), so nothing about the local app reaches PostHog.
     - **Portal:** send **no** URL, path, referrer, `$initial_*`, `$set` or `$set_once`
       properties. Portal URLs carry profile and client IDs (`/p/$profileId/clients/$customerId`).
       Keep only the shared properties, the browser type, the OS and its version, and the
       device type.
     - **Phone:** send no screen name, `$initial_*`, `$set` or `$set_once`. Keep only the shared
       properties, the OS and its version, and the device type (phone or tablet).
2. **Anonymous.**
   - Never call `identify()`, `alias()` or `group()`.
   - Register no super properties beyond the shared ones (`surface`, `app_version`,
     `locale`, from contract 2.5.0 `environment`: ADR-236, and from 2.100.0 `pilot_cohort`: ADR-505). The guard stamps them;
     `pilot_cohort` only while the person is on a pilot, kept in memory, never stored.
   - No person profiles.
   - No location: the project's GeoIP transformation is off, and every event also sends
     `$geoip_disable: true`.
   - IPs are discarded at ingestion.
   - No email, name, account, profile, client or Malafat identifier anywhere. No amounts, no
     free text. A currency code is allowed.
3. **A random install ID, and nothing else that lasts.**
   - Created when the person opts in. Kept only on that device.
   - On the portal it lives in `localStorage` (`persistence: 'localStorage'`), never in a
     cookie: the portal shares its origin with the API, so a cookie would travel with every
     signed-in request.
   - Opting out and switching account reset it completely, so `$device_id` rotates
     too: posthog-js `reset(true)`, and on the phone deleting the install ID. Opting in again starts a
     fresh ID that can't be linked to the old one.
   - Signing out forgets the ID on both (MUT-778, as the privacy policy says). The portal keeps the yes
     on that browser, so the next sign-in counts again under a fresh ID without asking; another person
     with an answer of their own on the server follows that answer (rule 6).
   - The only other stored values are the opt-in choice, the "already asked" flag and the
     phone's "first open already sent" flag. All three are cleared on an account switch, and on the
     phone at sign-out. They are a cache (MUT-1110): the answer itself lives on the server, with the account
     (rule 6), and the next sign-in reads it back.
4. **Off by default, and the SDK doesn't start before consent.** On the portal and the phone,
   the SDK isn't initialised until the person opts in, so not even feature-flag or
   remote-config requests are made. Feature flags and remote config stay off afterwards too.
   - **One exception (MUT-513, ADR-230; MUT-562, ADR-250):** the portal's public pages count a few closed
     enums (the guard's `COOKIELESS_PORTAL_EVENTS`) before anyone signs in. They use their own posthog-js instance
     (`public`), loaded on the first count, with the landing's cookieless options and the guard's
     cookieless allowance: no storage, no ID, no consent record read, and no other event. The
     consented instance above is never started or touched by it.
5. **Opting out sends one last note, in this order:**
   1. capture `analytics_opted_out`;
   2. flush, which sends that note together with anything still queued from while they were
      opted in (it was collected with consent);
   3. opt out;
   4. reset.

   On a phone that is offline, the queue waits for the next connection, and nothing new is
   captured meanwhile. Tests prove this order (MUT-155, MUT-157).
6. **The answer lives on the server, with the account (MUT-1110, ADR-386, MUT-778; replaces ADR-301's
   browser-only "yes").** The consent catalog's `usage_analytics` entry (person scope,
   `docs/consent/README.md`) is stored as one row per person: version of the question, choice,
   where (`ios`, `android`, `portal`), source (`prompt`, `settings`, `legacy`) and when. Every device
   reads it from `GET /v1/me` `consents` and asks only when `ask` is true; a launch without that
   answer (offline, server error) does not ask. The device keeps a cache that only sets the analytics
   status; signing out clears the phone's cache, install ID and flags (rule 3), and the next sign-in
   restores the answer without asking. A device that is counting re-reads the answer when it comes
   back to the foreground (the phone at most every 10 minutes, the portal when `/v1/me` is stale), so an
   off from Settings elsewhere stops it there too (MUT-778). Each person answers for themselves: a
   second account on the same device is asked unless it has its own answer.
   - A yes is never asked again. A no from Settings or the account menu (`source: settings`) is final
     under any version. A no from the ask itself (`prompt`) is asked again 90 days after it was given
     (MUT-778, `reask.declinedPromptAfterDays`); each new no starts the wait again. A no from the ask, or
     one a device kept from before the engine (`legacy`), is also asked once more when the question's
     version changes (`shouldAsk`, `server/src/consent/rules.ts`).
   - Answers to the ask itself are also counted anonymously per version and surface
     (`consent_counts`: no person, no time; the operator view hides counts under 5). Nothing is sent to
     PostHog before a yes, and the answer on the server is never an event or a PostHog property.
7. **SDK features off:**
   - autocapture, including exception autocapture
   - session replay, heatmaps and surveys
   - console-log capture and web vitals
   - feature flags and remote config
   - page-leave events (`capture_pageleave: false`)
   - automatic pageviews, except on the landing page
   - the SDK's own opt-in event (use the contract's `analytics_opted_in`, not `$opt_in`)
   - screen-view observers and app-lifecycle events on the phone
8. **Production only, and a kill switch.**
   - Keys come from configuration, never source:
     - One name everywhere: `MUTABA3A_POSTHOG_KEY` (a `phc_` project key; the web build refuses
       anything else, so a personal `phx_` key can't ship).
     - Landing (web build) and portal (hosted build): an environment variable at build time,
       which `vite.config.ts` bakes in as `__POSTHOG_KEY__`.
     - Phone: a line in the Flutter app's `.env`, read with `--dart-define-from-file`.
     - The host is fixed in code to `https://eu.i.posthog.com` (EU; the portal's CSP names it).
   - On Netlify the key is set for the **production** context only, never for deploy previews
     or branch deploys. Deploy previews have no key. Release-QA builds carry a dummy `phc_`
       key that `qa/support/posthog.ts` answers locally, so nothing a QA run does reaches PostHog.
   - A build or app with no key sends nothing and throws nothing.
   - The `phc_` key is a public ingest key, but it still lives in env.
9. **The landing page is cookieless.**
   - `cookieless_mode: 'always'`. The project's cookieless tracking must stay on, or PostHog
     silently drops every landing event (INFRA §1).
   - Visits on the same day from the same browser and network share a hashed ID; visits on
     different days can't be linked.
10. **Where the SDK starts on the landing page.** Only inside the lazily loaded landing page
    chunks. Never in `LandingProviders` or `src/main.tsx`: those are shared with `/app`, so the
    SDK would ship inside the local app. `test:bundles` proves this (MUT-154).
11. **No joining.**
    - Nobody joins PostHog data with the hosted database, server logs or Malafat's data, and
      nobody exports person-level rows. Timestamps alone could link a random ID to an account,
      so "not linked to your account" depends on this rule.
    - Only the people Basel grants can open the project (INFRA §1).

## Partner funnel (MUT-582, contract 2.19.0)

Four events, epic MUT-579. PostHog carries the top of the funnel only: the hosted API never sends (ADR-090), so payments and retention live in the partner report (MUT-581).

| Event | Sent by | Properties |
|---|---|---|
| `partner_link_opened` | portal `/join`, cookieless | none: never the code or the partner |
| `partner_signup_attributed` | portal (cookieless, the person is signed out) and phone (usage choice on) | `referred` (boolean) |
| `partner_page_viewed` | portal, phone | none |
| `partner_link_copied` | portal, phone | `method`: copy, share, qr, download (2.19.0, MUT-583: Download QR) |

- **`referred` is an event property, not a person property.** Every client runs `person_profiles: never` and never calls `identify()`, so a person property cannot be set (deviation from the MUT-582 plan, decided here). It comes from the sign-up redeem response (`POST /v1/account-setup` answers `referred` only while `PARTNER_PROGRAM` is on); absent means nothing is sent. A VOID referral (self, colleague) reads false.
- **Helpers (portal):** `trackPartnerLinkOpened()`, `trackPartnerSignupAttributed(referred)`, `trackPartnerPageViewed()`, `trackPartnerLinkCopied(method)` in `src/hosted/analytics/portalAnalytics.ts`. The UI tickets (MUT-1019, MUT-583, MUT-584) only call them; the phone's `guardEvent()` allowlist gains the three phone events with MUT-584.
- **Dashboard:** "Partner funnel" in PostHog project 304889 (test accounts filtered): link to checkout, sign-up to checkout referred vs organic (breakdown by `referred`, first touch), links opened and sign-ups, Partner area use. The cookieless events do not join a later consented ID, so the link-to-checkout steps only match within PostHog's daily cookieless hash; paid truth is the server report.

## Barmajiyat sign-in and the passkey (BAR-77, contract 2.216.0)

| Event | Where | Properties |
|---|---|---|
| `signed_in` | API, where a session is made (`serverEvents`) | `method` (password, passkey_legacy, barmajiyat, barmajiyat_passkey, malafat, email_code), `platform` (web, app) |
| `passkey_sign_in_success` | API, with `signed_in` when a passkey was the way in | `method`, `platform`, `browser_family` |
| `passkey_sign_in_cancelled`, `passkey_sign_in_unfinished`, `passkey_fallback_used` | API, from `POST /v1/auth/identity/passkey-ceremony`, the portal's or the phone's (`serverEvents`) | `reason` (failed: refused, network, timeout, other; fallback: related_origins, older_passkey), `browser_family`; `platform`, `os` from the phone |
| `passkey_offer_shown`, `passkey_offer_accepted`, `passkey_offer_dismissed` | portal, the Home card; phone, the suggestion sheet (signed in, consent on) | `offers_left` (three, two, one) on shown |

- The signed-out sign-in page loads no analytics: it reports to the API, which sends the event. Never an account, an address, a uid or a token.
- PostHog project 304889: dashboard "Barmajiyat sign-in" and the alert "Passkey sign-in success under 85%" are created after the first release sends these events (docs/operations/before-release.md). The R3 gate "no legacy sign-in for 30 days" reads `signed_in` by `method`.

## Site leads (MUT-2266, MUT-2268, contract 2.211.0)

| Step | Where | Properties |
|---|---|---|
| Site link into the portal | `from`, `tool`, `site_lang`, `ref_kind`, `ai_source`, `utm_campaign` as query parameters (`src/lib/analytics/siteAcquisition.ts`) | enums only; the portal takes them off the address at its start |
| `site_signup_attributed` | API, at the redeem that creates the account (`serverEvents`) | `from`, `tool`, `lang`, `ref_kind`, `ai_source`, `utm_campaign` |
| Weekly leads | `npm --prefix server run leads:week` (admin token) or `GET /v1/operator/acquisition/summary` | counts per page, language, source and assistant; first document and paying; never an id or an address |

PostHog: dashboard "Website → app" (project 304889, dashboard 1227408) ends its funnel on `site_signup_attributed` and has a leads-per-week tile; test accounts are filtered (`filterTestAccounts`), and the event comes from the production API only.

## Opt-in experience (portal and phone)

- **Ask once per person, not per device (MUT-1110).** The engine's ask (`usage_analytics`) opens
  when the server's answer says `ask`: on the phone after sign-in, on the portal on Home. Two buttons
  of equal weight, «مشاركة» / «عدم المشاركة»; either one is the answer, kept with the account, so no
  other device asks. Re-ask rules: rule 6.
- **A toggle with the same label** as the turn-on button changes it at any time: in Settings on
  the phone, and in the account menu on the portal, which has no Settings page. The policy
  wording names those two places.
- **Copy:** the consent catalog (`server/src/consent/catalog.json`, string ids only) and
  `.claude/designs/mut-1110/copy-deck.md` are the source for the ask. The table below is the
  pre-engine copy, kept as history.
- **Suggested copy (before MUT-1110)**, so the portal and the phone read the same:

| | English | Arabic |
|---|---|---|
| Title | Share anonymous usage? | مشاركة بيانات استخدام مجهولة؟ |
| Body | Help us see which parts of Mutaba3a people use. We never send amounts, names or anything you type, and it isn't linked to your account. You can turn it off any time. | ساعدنا على معرفة أجزاء متابعة التي يستخدمها الناس. لا نرسل أبدًا أي مبالغ أو أسماء أو أي شيء تكتبه، ولا ترتبط هذه البيانات بحسابك. يمكنك إيقافها في أي وقت. |
| Turn on (and the toggle) | Share anonymous usage | مشاركة الاستخدام المجهول |
| Decline | Not now | ليس الآن |

## What is not analytics: the moments ledger (MUT-1234, epic MUT-1222)

The `moment_events` table (server, person-scoped) records which tip, question or notice a person was
shown, sent or opened, how they answered, and where, so one budget governs them all. It is
product state, not analytics: it never leaves our database, is never sent to PostHog or Sentry, and
holds no receipt, amount, name or note (ids, counts and the time only). Retention 13 months; deleted with the
account. The moments learning (MUT-1230) reads entry days, opens and answers from it and from the
account's own activity timestamps, nothing else. The monthly product-news email (MUT-1233) carries no
open or click tracking. Policy section: `landing.privacyPolicy.moments` (and the `email` section); the
wording waits for Basel's approval before `MOMENTS_LEARNING` or `PRODUCT_NEWS_MAIL` is turned on.

## Changing the contract

1. **Bump `version` in `events.json`.**
   - minor: a new event, property or enum value.
   - major: a rename or removal.
2. **Add a sha256 row** for the new version to `PINNED_VERSIONS` in
   `scripts/__tests__/analytics-taxonomy.test.ts`. Rows are append-only, so the test fails until
   the version changes with the content.
3. **Copy the file to Flutter.** The Flutter repo keeps a byte-identical copy at
   `test/fixtures/analytics/events.json` with that version's sha256 in its fixtures README. A
   parity test checks the Dart event constants against it (the brand-token pattern). Copy the
   file and the hash in the same change (MUT-157).
4. **A removal must reach every surface before the privacy policy says so.**
5. **A rename breaks the funnels** saved in PostHog. Update them too.

## Privacy policy wording (publish with each surface)

The public privacy policy only describes what is live (MUT-153 P3). Each surface story publishes
its own pieces below and bumps the policy's "Last updated" date. The first story to ship also makes
the shared changes. Keys refer to `landing.privacyPolicy.*` in
`src/lib/i18n/translations/{en,ar}/landing.json`.

**Coordination with Sentry (MUT-146).** Its stories edit `noTracking`, `network` and `sharing`
too. Whichever story ships second applies its change on top of the other's text: keep the other
story's sentences, never restore the "before" text quoted here.

The "No tracking" claims in the landing hero and privacy band stay as they are. They describe the
free app, which sends nothing. ADR-090 defines tracking as following a person across sites, apps
or devices, or for advertising.

### Shared changes (the first surface to ship)

**`intro`.** Name the hosted portal alongside the apps.

- EN: "This policy covers Mutaba3a's apps for Mac, Windows, the browser, iPhone, and Android, and the hosted portal you sign in to in a browser. They handle your data in different ways, so we explain each one. It does not cover any other product."
- AR: «تغطي هذه السياسة تطبيقات متابعة على Mac وWindows والمتصفح وiPhone وAndroid، والبوابة المستضافة التي تسجّل الدخول إليها من المتصفح. تتعامل هذه التطبيقات مع بياناتك بطرق مختلفة، لذا نشرح كلًّا منها. ولا تغطي أي منتج آخر.»

**`scope.body`.** Replace its last sentence.

- EN after: "None of our apps use ads or tracking. The free apps on Mac, Windows, and in the browser, which need no account, never send usage data, and we never sell your data."
- AR after: «لا يستخدم أي من تطبيقاتنا إعلانات أو تتبّعًا، ولا ترسل تطبيقاتنا المجانية على Mac وWindows والمتصفح، التي لا تحتاج إلى حساب، أي بيانات استخدام، ولا نبيع بياناتك أبدًا.»

**`noTracking`.**

- Title, EN: "No ads, no tracking". AR: «لا إعلانات، لا تتبّع».
- Body: replace the first sentence. The replacement keeps today's crash-reporting words; MUT-146's
  stories change those words when Sentry ships.
  - EN: "None of Mutaba3a's apps use advertising, crash reporting, or tracking that follows you across sites or apps, and the free apps on Mac, Windows, and in the browser use no analytics at all. The anonymous usage counts we do keep are described under "Anonymous usage counts"."
  - AR: «لا يستخدم أي من تطبيقات متابعة الإعلانات أو تقارير الأعطال أو أي تتبّع يلاحقك عبر المواقع أو التطبيقات، ولا تستخدم تطبيقاتنا المجانية على Mac وWindows والمتصفح أي أدوات تحليل على الإطلاق. أما إحصاءات الاستخدام المجهولة التي نحتفظ بها فموضّحة في قسم «إحصاءات استخدام مجهولة».»

**`sharing.body`.** Add after the Netlify sentence.

- EN: "PostHog, hosted in the EU, processes the anonymous usage counts described under "Anonymous usage counts" for us."
- AR: «وتعالج PostHog، المستضافة في الاتحاد الأوروبي، لصالحنا إحصاءات الاستخدام المجهولة الموضّحة في قسم «إحصاءات استخدام مجهولة».»

**New section `usageAnalytics`.** Add it to `SECTION_KEYS` right after `noTracking`. The body is
the opening paragraph, then each live surface's sentence, then the closing paragraph.

- Title, EN: "Anonymous usage counts". AR: «إحصاءات استخدام مجهولة».
- Opening:
  - EN: "The free apps on Mac, Windows, and in the browser never send usage data. Where we do count usage, we use PostHog, hosted in the EU. We never send amounts, names, notes, contact details, your location, or anything you type, and nothing we send is linked to your account."
  - AR: «لا ترسل تطبيقاتنا المجانية على Mac وWindows والمتصفح أي بيانات استخدام أبدًا. وحيث نحصي الاستخدام، نستخدم PostHog المستضافة في الاتحاد الأوروبي. لا نرسل أبدًا أي مبالغ أو أسماء أو ملاحظات أو بيانات اتصال أو موقعك أو أي شيء تكتبه، ولا يرتبط أي شيء نرسله بحسابك.»
- Closing:
  - EN: "These counts are used only to understand which parts of Mutaba3a people use. They're never used for advertising, and no one but PostHog, which processes them for us, receives them."
  - AR: «نستخدم هذه الإحصاءات فقط لنفهم أي أجزاء متابعة يستخدمها الناس، ولا نستخدمها أبدًا للإعلانات، ولا يستلمها أحد غير PostHog التي تعالجها لصالحنا.»

### Landing page (MUT-154)

**`usageAnalytics` sentence.**

- EN: "Our website counts page visits and which buttons are pressed, without cookies and without storing anything on your device. To tell visits apart for a single day, PostHog combines your IP address and browser details into a code that changes every day and keeps neither, so a visit can't be linked to you or to visits on other days."
- AR: «يحصي موقعنا زيارات الصفحات والأزرار التي تُضغط، دون ملفات تعريف ارتباط ودون تخزين أي شيء على جهازك. ولتمييز الزيارات خلال يوم واحد، تجمع PostHog عنوان IP الخاص بك وتفاصيل متصفحك في رمز يتغيّر كل يوم ولا تحتفظ بأي منهما، فلا يمكن ربط الزيارة بك ولا بزيارات في أيام أخرى.»

**`scope.body`.** Replace its sentence about the request form.

- EN before: "The one thing our website can send us is the hosted-account request form, and only if you fill it in and press Send."
- EN after: "Our website sends us what you type in the hosted-account request form, only if you fill it in and press Send, and it counts visits anonymously, as described under "Anonymous usage counts"."
- AR after: «يرسل إلينا موقعنا ما تكتبه في نموذج طلب الحساب المستضاف، فقط إذا ملأته وضغطت إرسال، ويحصي الزيارات دون أن يتعرّف عليك، كما هو موضّح في قسم «إحصاءات استخدام مجهولة».»

**`network.body`.** Add after the request-form sentence.

- EN: "The website also sends the anonymous visit counts described under "Anonymous usage counts" to PostHog."
- AR: «ويرسل الموقع أيضًا إحصاءات الزيارات المجهولة الموضّحة في قسم «إحصاءات استخدام مجهولة» إلى PostHog.»

### Consent engine (MUT-1116, epic MUT-1110)

The policy's `usageAnalytics` section now opens with one paragraph for the portal and both apps: the
answer (yes or no), the version of the question, where it was given and when are kept with the account
so other devices don't ask again; a yes is never asked again; a no to the question is asked once more
only if its meaning changes; a no set in Settings or the account menu is final; answers are counted
per version without the account or the time; the notes carry only the random ID and start after a yes.
The per-surface "asks you once" sentences below are replaced by "If you share from …". The `mobile`
section adds the push token (kept with the account while signed in on that phone, used only for
notifications that carry a count, removed on sign-out, account closing or an invalid token) and
`sharing` names Firebase Cloud Messaging (Google) and Apple's push service. Wording pending Basel's
approval. Changing what an ask means is a new catalog version: re-read this section.

### Hosted portal (MUT-155)

**`usageAnalytics` sentence.**

- EN: "The hosted portal asks you once whether you want to share anonymous usage, and it's off unless you turn it on. If you do, it sends a short note when you turn it on (saying whether you did so from the prompt or the account menu), each time you open the portal, and each time you save an income or an expense. A note says only which of these it was, its currency, and for an income whether it was already paid, along with the portal's version and its analytics library's version, its language, your browser's type, your device's operating system and its version, and whether it's a computer, tablet, or phone. Notes are sent under a random ID kept only in your browser, not linked to your account, and replaced when you sign out. If you turn it off from the account menu, we send one last note saying you turned it off, then stop and delete the random ID."
- AR: «تسألك البوابة المستضافة مرة واحدة إن كنت تريد مشاركة استخدام مجهول، وتبقى المشاركة متوقفة ما لم تفعّلها. إن فعّلتها، ترسل البوابة ملاحظة قصيرة عند تفعيلها (وتذكر إن كان ذلك من الرسالة أو من قائمة الحساب)، وكلما فتحتها، وكلما حفظت دخلًا أو مصروفًا أو دفعة. لا تذكر الملاحظة إلا نوع ما حُفظ وعملته، وفي حالة الدخل إن كان مدفوعًا بالفعل، إضافة إلى إصدار البوابة وإصدار مكتبة الإحصاءات فيها ولغتها ونوع متصفحك ونظام تشغيل جهازك وإصداره، وإن كان حاسوبًا أو جهازًا لوحيًا أو هاتفًا. وتُرسَل الملاحظات تحت معرّف عشوائي محفوظ في متصفحك فقط، غير مرتبط بحسابك، ويُستبدل عند تسجيل خروجك. وإن أوقفتها من قائمة الحساب، نرسل ملاحظة أخيرة تفيد بأنك أوقفتها، ثم نتوقف ونحذف المعرّف العشوائي.»

**MUT-418 addition (draft, pending Basel; TD-219).** In the EN sentence, after "each time you save an income or an
expense", add: ", and when it shows the free trial's reminder to add a card and whether you chose to add one or not";
in the AR sentence, after «أو مصروفًا أو دفعة»: «، وعند ظهور تذكير التجربة المجانية بإضافة بطاقة وإن اخترت إضافتها أم لا».

**2026-12-27: the policy text these notes amend is gone.** Basel approved a short policy; it covers usage events in
`landing.privacyPolicy.data`, `purposes` and `recipients`. What follows is history.

**MUT-369: now in the policy, as a draft (D9; pending Basel's approval before any release).** The live
`landing.privacyPolicy.usageAnalytics` text carries this addition, plus "a payment received" in English (the portal
sends `payment_recorded`; the English sentence above had omitted it) and, for the trial reminder, "whether it showed
when you first signed in or on your Home page" (the `prompt` property). The translation files are the source of truth
from here; this section keeps the history.

**`network.body`.** Add a portal sentence.

- EN: "The hosted portal connects to Mutaba3a's servers and, if you turned on anonymous usage, to PostHog."
- AR: «وتتصل البوابة المستضافة بخوادم متابعة، وبـ PostHog إن فعّلت مشاركة الاستخدام المجهول.»

### Phone app (MUT-157)

**`usageAnalytics` sentence.**

- EN: "The iPhone and Android apps ask you once whether you want to share anonymous usage, and it's off unless you turn it on. If you do, they send a short note each time you turn it on (saying whether you did so from the prompt or Settings), once more the first time you turn it on after signing in, and each time you add a client or save an income or an expense. A note says only which of these it was, its currency, and for an income whether it was already paid, along with the app's version and its analytics library's version, its language, your phone's operating system and its version, and whether it's a phone or a tablet. Notes are sent under a random ID kept only on your phone, not linked to your account, and replaced when you sign out. If you turn it off in Settings, we send one last note saying you turned it off, then stop and delete the random ID."
- AR: «يسألك تطبيقا iPhone وAndroid مرة واحدة إن كنت تريد مشاركة استخدام مجهول، وتبقى المشاركة متوقفة ما لم تفعّلها. إن فعّلتها، يرسل التطبيق ملاحظة قصيرة كلما فعّلتها (وتذكر إن كان ذلك من الرسالة أو من الإعدادات)، وملاحظة أخرى أول مرة تفعّلها بعد تسجيل دخولك، وكلما أضفت عميلًا أو حفظت دخلًا أو مصروفًا. لا تذكر الملاحظة إلا نوع ما حُفظ وعملته، وفي حالة الدخل إن كان مدفوعًا بالفعل، إضافة إلى إصدار التطبيق وإصدار مكتبة الإحصاءات فيه ولغته ونظام تشغيل هاتفك وإصداره، وإن كان هاتفًا أو جهازًا لوحيًا. وتُرسَل الملاحظات تحت معرّف عشوائي محفوظ على هاتفك فقط، غير مرتبط بحسابك، ويُستبدل عند تسجيل خروجك. وإن أوقفتها من الإعدادات، نرسل ملاحظة أخيرة تفيد بأنك أوقفتها، ثم نتوقف ونحذف المعرّف العشوائي.»

**`network.body`.** Replace the mobile sentence. Keep any Sentry sentence already there.

- EN before: "The mobile apps connect only to Mutaba3a's servers and to the private storage that holds your receipts, always over encrypted connections."
- EN after: "The mobile apps connect to Mutaba3a's servers, to the private storage that holds your receipts, and, if you turned on anonymous usage, to PostHog, always over encrypted connections."
- AR after: «أما تطبيقات الجوال فتتصل بخوادم متابعة وبالتخزين الخاص الذي يحفظ إيصالاتك، وبـ PostHog إن فعّلت مشاركة الاستخدام المجهول، ودائمًا عبر اتصالات مشفّرة.»

## Store disclosures (MUT-157)

**Apple App Store › App Privacy.**

- *Usage Data › Product Interaction*: Analytics. Linked to identity: **No**. Used for tracking: **No**.
- *Identifiers › Device ID*: the random install ID. Analytics. Linked to identity: **No**. Used
  for tracking: **No**.
- No App Tracking Transparency prompt: nothing is linked across apps or companies.

**Google Play › Data safety.**

- *App activity › App interactions*, and *Device or other IDs* (the random install ID).
- Collected: **Yes**. Shared: **No** (PostHog processes it for us).
- Collection is **optional**: users can choose.
- Purpose: *Analytics*.
- Encrypted in transit: **Yes**.
- Deletion: opting out or signing out deletes the ID from the device.

## Open items for Basel

- **Retention.** How long PostHog keeps events (your plan's default unless you set one). Set one
  before the first surface ships, and add it to the `usageAnalytics` closing paragraph.
- **Apple "Financial Info".** A currency code plus whether an income was paid may count as
  *Financial Info › Other Financial Info* on Apple's label. Declaring it, as "not linked" and
  "Analytics", is the safe reading. Decide before MUT-157 submits.
- **Project access.** Restrict project 304889 to the people who need it (PostHog › Project
  settings › Access control). The MCP can't set this, and it may need a paid plan (INFRA §1).
