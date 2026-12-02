# MUT-682 plan: Hebrew as a third interface language

Planner: epic-ops, 2026-12-02. The tickets are the source of truth; this file is the long form.
Inventory and research are in `research.md`, UX in `ux.md`, and the heading-font alternatives in
`MUT-682-hebrew-font-wireframes.html`.

## Shape

**Problem.** MTB3A speaks Arabic and English. Hebrew-first business owners, and the accountants and
clients they work with, meet MTB3A's Hebrew only in the documents it issues and in client statements.
The interface, emails and pushes are in Arabic or English, so a Hebrew-first owner leaves at signup.

**Who.** Hebrew-first owners of established businesses in the region, on the phone and on the
portal. It also helps Arabic-first owners: their account emails stay in Arabic, while what they send
to Hebrew readers is already Hebrew.

**Jobs.**
- When I open MTB3A on my Hebrew phone or browser for the first time, I want it in Hebrew, so I
  don't have to hunt for a setting in a language I don't read well.
- When I record, review or send something, I want the words my accountant and the Tax Authority use,
  so I trust it.
- When MTB3A emails or pushes me, I want it in my language.

**Success (PostHog, project 304889).** The share of active people whose events carry `locale = he`
(the contract gains `he`), and signups with `locale = he`. Baseline is 0. Basel sets the target after
4 weeks of data.

**v1 scope (Basel, 2026-11-22).** Phone, portal, server and emails. Device default: Hebrew device →
Hebrew, otherwise Arabic. The person's choice, then the account's language, override it. IBM Plex
Sans Hebrew for body text, plus a heading font Basel picks. English terms with a one-line Hebrew note.
QA: Hebrew core flows, RTL specs and parity tests.

**Later (MUT-689).** Landing page, legal pages and store listings, after a lawyer reviews the Hebrew
terms.

**Out of scope.** Translating what users type. Receipt-parsing keywords. Malafat. The local/offline
web app's Dexie data beyond what the shared i18n gives it.

**Risks.**
1. **Translation quality.** The glossary comes first (MUT-683), with a lint that rejects ruled-out
   synonyms. Words that already appear in documents are reused as they are.
2. **Half-translated screens.** Each client hides Hebrew behind a build flag until its parity test
   passes and its Hebrew flow is recorded.
3. **Branches that silently fall to English.** `=== 'ar' ? … : …` branches take the English side for
   Hebrew. They are swept by the list below and caught by a Hebrew render test per surface.
4. **Fonts.** Thmanyah has no Hebrew and no ₪. Fallback chains add IBM Plex Sans Hebrew for every
   language, which also fixes the ₪ that falls back to the system font today in ar and en.

**Open product question (the only one).** The Hebrew heading font: A, B or C (wireframes). Until
Basel picks, Hebrew headings use IBM Plex Sans Hebrew SemiBold behind the flag, so nobody sees them.

## Technical decisions (planner, RULES §3)

- **D1: one locale list per surface, widened by type.** Portal `Language = 'en' | 'ar' | 'he'`,
  server `UserLocale = 'en' | 'ar' | 'he'`. Every `Record<Language|UserLocale, …>` then fails to
  compile until it has `he`, so the compiler finds those sites. The `=== 'ar'` branches are swept by
  the file list below.
- **D2: a build flag hides Hebrew until each surface is complete.** Flutter `Env.hebrewUi`
  (`--dart-define=HEBREW_UI=true`, default false). Portal `VITE_HEBREW_UI` (default off). Off means
  the picker doesn't offer עברית, the device default doesn't apply, and a stored `he` choice, account
  `he` or `?lang=he` resolves as if absent. The server accepts `he` with no flag (additive and
  harmless). The release-qa configs set both flags on. Each surface's translation ticket turns its
  flag's default on as its last step, after its Hebrew flow passes. The flags and their reads are
  deleted in a cleanup follow-up one release later (file it when flipping).
- **D3: default-language rule.** On both clients the order is: an explicit choice on this device,
  then the signed-in account's locale, then the last account's hint, then **a Hebrew device or
  browser** (the first preferred language is `he` or `iw`, matched on prefix), then Arabic. Only the
  device's *first* preferred language counts, so an Arabic phone with Hebrew as its second language
  stays Arabic. The rule is only Hebrew-aware: other device languages still never apply, so
  ADR-077/MUT-209/MUT-211 stay true for ar and en. Signup sends the resolved language as the new
  account's locale, so a Hebrew device creates a Hebrew account.
- **D4: picker.** Endonyms, in the order العربية, עברית, English. The current language is ticked.
  The subtitle on the phone shows the current language's endonym.
- **D5: fonts.**
  - Phone: bundle `IBMPlexSansHebrew` (Regular 400, Medium 500, SemiBold 600; OFL) under
    `assets/fonts/`. Add it to every text style's `fontFamilyFallback` (body, display and `_monoFallback`)
    in **all** languages, so Hebrew names and ₪ never use the system font. In `he`, the theme's body
    family is IBMPlexSansHebrew and the display family is the picked heading font (until the pick,
    IBMPlexSansHebrew SemiBold). `mutaba3aTheme({String languageCode})` and the dark variant take the
    language from `localeProvider` in `app.dart`.
  - Portal: `@fontsource/ibm-plex-sans-hebrew` (400/500/600; OFL, so subsets are fine) in
    `src/styles/brand/fonts.css`. The brand font stacks gain `"IBM Plex Sans Hebrew"` after Thmanyah
    in every language. `html[lang="he"]` sets body to Plex Sans Hebrew first and the heading variable
    to the picked font.
  - Emails: `FONTS.he = "'IBM Plex Sans Hebrew', Arial, 'Arial Hebrew', sans-serif"` (clients rarely
    load web fonts; the system Hebrew faces are the real fallback).
  - The PDFs are unchanged (MUT-640 already handles Hebrew).
- **D6: formatting.** One helper per codebase maps a language to an Intl locale: ar →
  `ar-PS-u-nu-latn` with Levantine months (existing), en → as today, he → `he-IL` (Western digits by
  default). Flutter: `intlLocaleFor(languageCode)` in `lib/presentation/l10n/`, and the 6 hard-coded
  `DateFormat(…,'en')` fallbacks call it. Weeks start on Sunday in he (Flutter `weekStartWeekday`,
  portal `WEEK_START`).
- **D7: server language from the request.** `preferredLanguage()` (Accept-Language) accepts `he`.
  Responses that vary on it keep `Vary: Accept-Language`.
- **D8: the default document language follows Hebrew.** For a person whose locale is `he`, the
  default issued-document language (`documentLanguages`, invoicing setup) and the statement language
  (`StatementLanguage.forAppLanguage`, the portal's `StatementDrawer`) default to `he`. Existing saved
  settings are untouched.
- **D9: Hebrew plurals.** ICU/ARB plurals for `he` use `one`, `two` and `other` (Flutter's intl also
  accepts `many`; leave it out). Portal: whatever the existing ar plural mechanism uses, with he
  categories from `Intl.PluralRules('he')`.
- **D10: terms in Hebrew.** `TERMS_LOCALES` stays `['en','ar']`. A `he` person gets the English
  terms and privacy URLs (`?lang=en`) plus one Hebrew note line (copy in ux.md). The server maps `he`
  to `en` in `legal.ts` where a terms locale is resolved.
- **D11: the analytics contract gains `he`** on both clients. No new events.
- **D12: mail fallback in the window between MUT-684 and MUT-685.** MUT-684 adds
  `mailLocale(locale)`, which maps he to en, so the `Copy` records stay ar/en until MUT-685 fills
  them in and deletes the mapping. The client flags keep anyone from having `he` in production in
  that window, so the fallback should never reach a real person.
- **D14: the terms acceptance records `en` for a he person**, because that's the text they read
  (ux.md D8). Applies to the phone and portal terms steps (MUT-686, MUT-687).
- **D15: Hebrew copy is gender-neutral.** Buttons are action nouns ("שמירה"), instructions are the
  plural imperative ("נסו שוב"), and copy never addresses the reader as "אתה/את". The glossary
  (MUT-683) states the rule and the lint flags "אתה" and "את " used as a pronoun.
- **D16: language names are fixed strings, not translation keys.** Picker: العربية · עברית · English
  on the phone; عربي · עברית · EN on the portal switch (ux.md). The terms note is
  "תנאי השירות זמינים באנגלית בלבד." (`termsEnglishOnlyNote` on the phone,
  `hosted.terms.englishOnly` on the portal). In ar and en its value is empty and the parity test
  excludes it by name.
- **D17: Android per-app language.** `res/xml/locales_config.xml` (ar, en, he) and
  `android:localeConfig` in MUT-688, so a non-Hebrew phone can pick Hebrew for MTB3A from the OS
  settings, as `CFBundleLocalizations` allows on iOS.
- **D18 (pending Basel): a signed-in language pick also updates the account language** (`PATCH
  /v1/me {locale}`), so emails and pushes follow it. Today a pick stays on the device, and the
  account keeps the language it signed up with. It's in his inbox, recommended yes. If he says yes,
  MUT-686 and MUT-687 add the call on pick (signed in only), with the existing endpoint and no new
  API. If he says no, nothing changes.
- **Font check:** IBM Plex Mono draws ₪ (checked with fontTools on `assets/fonts`). Thmanyah draws
  neither ₪ nor Hebrew.
- **D13: the ADR** (draft in `adr-draft.md`) is added by MUT-684's builder to `.claude/DECISIONS.md`
  with the next free number, and cross-referenced from ADR-354.

## Tickets and build order

```
MUT-683 glossary ─┬─> MUT-684 server ─┬─> MUT-685 emails
                  │                   ├─> MUT-686 portal plumbing ─> MUT-1033 portal he.json ─┐
                  │                   └─> MUT-687 phone plumbing  ─> MUT-1034 app_he.arb ─────┤
                  └─> MUT-688 native strings ─────────────────────────────────────────────┘
Basel's font pick ─> MUT-1035 portal heading font, MUT-1036 phone heading font ─> (PF, AF flip the flags)
MUT-689 later (Backlog, gated on a lawyer)
```

Order: 683 → 684 → (685 ∥ 686 ∥ 687 ∥ 688) → (PF ∥ AF) → the flag flips at the end of PF and AF.
HP and HA need the pick and block only the flips.

### MUT-683 Glossary (mini-crm) · S · Build: sonnet
- `docs/i18n/he-glossary.md`: one table per area (money, documents, people, profiles, actions, states).
  Columns: he, ar, en, usage note, ruled-out synonyms. Seed it from the existing Hebrew in
  `issuing/labels.ts`, `issuing/pdf/labels.ts`, `statements/pdf/labels.ts` and
  `statementLinkCopy.ts`. Where those terms already exist they win, because Basel has seen them.
  Cover at least the terms named in the ticket plus the button verbs (save, cancel, delete, edit,
  add, send, share, sign in, sign out, try again, undo, done, next, back) in the noun form.
- `docs/i18n/he-glossary.json`, generated from the md by a tiny script or hand-kept beside it:
  `[{term, he, ruledOut: []}]`.
- `scripts/i18n/glossary-lint.mjs` (`npm run i18n:glossary`): it scans the Hebrew dictionaries that
  exist (`src/hosted/i18n/he.json`, `server/src/email/templates/copy.ts` he blocks, and the Flutter
  `app_he.arb` path when given `--arb <path>`) and fails on any ruled-out synonym. Unit test with a
  fixture. It's wired into `npm run lint:i18n` if that exists, otherwise into the portal test suite
  as `glossary.test.ts`.
- The Flutter repo links to it in `docs/i18n/README.md` (one line) as part of MUT-687, not here (one repo).
- Tests: the lint's own fixture test. QA: none (no UI).

### MUT-684 Server accepts and serves `he` (mini-crm server) · M · Build: sonnet
- Widen `UserLocale` (`repositories/ports.ts`) and every request locale enum in `schemas.ts` (988,
  1026, 1062, 1105, 1144, `UserLocaleSchema` 1174, uniform-file `lang` 2726, `downloadLang` 5884),
  plus `routes/issuing.ts:149`, `period-pack/ticket.ts:26`, `jurisdictions/pack.ts:98` and
  `il/uniform-file/report.ts` `ReportLanguage`. Fix every compile error by adding `he`.
- `preferredLanguage()` accepts `he` (and `iw`, mapped to `he`).
- Hebrew strings on the server, glossary terms only:
  - `expenses/presets.ts`: add `nameHe` to each preset. `presetFor` takes `he`. The MUT-464 key
    resolution from stored names matches the he names too, and so do the cross-language
    `CATEGORY_NAME_TAKEN` and the carry-over matching.
  - `period-pack/columns.ts` and `report.ts` (Excel headers and sheet names).
  - `il/uniform-file/report.ts`.
  - `push/messages.ts`: the `COPY` gains `he`, with he plurals.
  - `billing/checkout.ts` `payPageDay` (he-IL).
  - `routes/expenses.ts` move-refusal change lines, `routes/tax-authority.ts`,
    `routes/issuing-retention.ts`, `share-links/links.ts` and `statements/pdf/model.ts` (the default
    language for a `he` person).
  - `dates.ts`: `HEBREW_LOCALE = 'he-IL'` beside `ARABIC_LOCALE`.
- `legal.ts`: `termsLocaleFor(he) = en` (D10).
- Invoicing: a `he` person's default `documentLanguages` is `he` (D8). Saved settings are unchanged.
- Emails: `mailLocale()` maps he → en (D12). `scripts/mail-preview.ts` LOCALES stays ar/en until MUT-685.
- OpenAPI: regenerate, `openapi:check`, API minor bump. The portal's `schema.d.ts` is regenerated in
  the same commit if the repo does that (it's in `src/hosted/api`, the same repo).
- The ADR from `adr-draft.md`.
- Tests: `PATCH /v1/me {locale:'he'}` round-trips; `xx` still gets 400. Accept-Language `he-IL`
  names categories in Hebrew. Excel `lang=he` headers. Push he copy. Invoicing default is `he` for a
  he user. The `UserLocale` tests are parameterised over ar/en/he where they exist.
- QA: none of its own (no UI). The portal and phone flows cover it.

### MUT-685 Emails in Hebrew (mini-crm server) · M · Build: sonnet
- `email/templates/copy.ts`: every `Copy` record and every `Record<UserLocale,…>` (IGNORE,
  NOTHING_DELETED, and the rest) gains `he`. Delete `mailLocale()` (D12). `look.ts` and `layout.ts`:
  `dir="rtl"` for he (the same path as ar), `FONTS.he` (D5), and `mailDay`/month formatting in he-IL
  (both `Intl.DateTimeFormat(locale === 'ar' ? … : 'en-US')` sites at copy.ts:392 and 759 become
  `intlLocaleFor(locale)`).
- `scripts/mail-preview.ts` LOCALES += he.
- Tests: the template tests are parameterised over ar/en/he. A parity test fails when any template
  lacks `he` (the type already enforces it, and the test also checks for empty strings and stray
  Latin-only bodies). Glossary lint on the he blocks.
- QA: extend `portal-selfservice.mail.*` (the mail-preview flow) with a Hebrew render of
  finish-signup and the monthly summary. If that catalog has no fitting feature, add the scenario to
  `mail-directional-art`.

### MUT-686 Portal: Hebrew plumbing behind VITE_HEBREW_UI (mini-crm src) · L · Build: sonnet
- `src/lib/i18n/types.ts`: `Language = 'en' | 'ar' | 'he'`. Add `PORTAL_LANGUAGES` (`['ar','he','en']`
  when the flag is on, else `['ar','en']`) and `LANDING_LANGUAGES = ['ar','en']`. The landing (`src/pages/landing/*`,
  `signupDoor.ts`, `LegalPage.tsx`, `LandingHeader.tsx`) keeps ar/en (MUT-689). `linkLanguage.ts`
  accepts `he` for the portal only when the flag is on.
- `src/lib/i18n/core.tsx` and `context.tsx`: direction is rtl for ar and he. `intlLocaleFor(language)` (D6).
- `HostedLanguageProvider`: `translations` gains `he` (he.json starts as a copy of en.json, so the
  shape exists; MUT-1033 translates it). `storedLanguage` accepts he when the flag is on. The default
  rule follows D3 (`navigator.languages[0]` prefix `he`/`iw`, read once at boot).
- Picker (`components/Brand.tsx`): `PORTAL_LANGUAGES` with endonyms (D4).
- `api/client.ts` `setRequestLanguage` and the `lang` params accept he.
- Fix every compile error from the widened type: `turnstile/useTurnstile.ts`, `periodDownload.ts`
  `aboutSize`, `sharingQueries.ts`, `countries.ts`, `EmailLinkForm.tsx`, `AddCustomerDrawer.tsx`
  (z.enum, where the customer's language choice gains he), `PaymentsList`, `ConversionsList`,
  `ReceivablesList`, `ExpensesList`, `DocumentsList`, `localBackendContract.ts`, `carryOver/replay.ts`,
  `analytics/contract.ts` (D11), `malafatLinks.ts` (he → en) and `termsManifest.ts` (D10).
- Sweep the `=== 'ar'` branches so he takes the right side (RTL, Hebrew copy, or he-IL format):
  `GlancePage.tsx`, `ExpenseGroupDetail.tsx`, `UniformFileExport.tsx`, `Letterhead.tsx`,
  `AddCustomerDrawer.tsx`, `carry-over/ReceivePage.tsx`, `SignupScanTour.tsx`, `SignInCodeStep.tsx`,
  `SetupPage.tsx`, `EmailLinkForm.tsx`, `AcceptInvitePage.tsx`, `reportFormat.ts`,
  `YourDataDrawer.tsx`, `posthogConfig.ts`, `Logotype.tsx`, `statementLinkCopy.ts` (the default
  follows the portal language now) and `expenseGroups.ts` `WEEK_START.he = 0` (Sunday). Also the 43
  `Intl.*` sites in `format/dates.ts`, `utils.ts`, `sharingRules.ts`, `clientBooksRules.ts` and the
  others, which route through `intlLocaleFor`.
- Fonts (D5): `@fontsource/ibm-plex-sans-hebrew` and the stacks. Headings use the CSS variable
  `--font-heading-he`, which defaults to Plex Sans Hebrew 600 until MUT-1035.
- Terms step: the he note line plus English terms links (D10).
- `StatementDrawer` and `IssueDocumentDrawer`: the default language is he for a he portal (D8).
- Tests: the provider rule (flag on and off, Hebrew browser, choice, account), direction for he,
  `DIR_SITES` counts unchanged, and the `intlLocaleFor` table. The `parity.test.ts` structure
  extends to he but is **skipped while he.json is the en copy** (`it.skip` with `TODO(MUT-1033)`).
- QA: `qa/specs/portal/direction.spec.ts` runs for `he` as well (with `VITE_HEBREW_UI=true` in the QA
  build). There's no new catalog flow yet; MUT-1033 adds it.

### MUT-1033 Portal: he.json in formal Hebrew, then Hebrew on (mini-crm src) · L · Build: sonnet (Haiku sub-workers OK for chunks)
- Translate `src/hosted/i18n/he.json` from en.json, with ar.json as context, glossary terms only.
  It's mechanical in chunks: split by top-level namespace, one sub-worker per chunk with the glossary
  and the chunk's en+ar, then one Sonnet review pass over the whole file for consistency and register.
- Keep placeholders, ICU and HTML tags identical (the parity test checks the variable sets), with he
  plural categories (D9) and isolates around amounts as in ar.json.
- Unskip and extend `parity.test.ts` (keys, variables, plurals, no empty values, no value that
  equals en unless whitelisted: brand names, codes). Glossary lint passes.
- New catalog flow `portal.you.hebrew` (in `qa/features/portal/you.yaml`, where the picker lives):
  on a Hebrew browser with no choice, open the sign-in page, then sign in, open Home, open an
  expense, open the language picker, and pick العربية. Expect: Hebrew RTL sign-in; Home, the expense
  and the picker in Hebrew in Plex Sans Hebrew; ₪ amounts and he-IL dates; picking العربية switches
  at once and survives a reload. Extend the smoke spec to run once in he.
- Last step, after the flow passes: `VITE_HEBREW_UI` defaults on. File the flag-removal follow-up.
- Depends on MUT-683, MUT-686, and MUT-1035 for the flip only.

### MUT-687 Phone: Hebrew plumbing behind HEBREW_UI (Flutter) · M · Build: sonnet
- `lib/core/env.dart`: `hebrewUi = bool.fromEnvironment('HEBREW_UI')`. `qa/qa.config.mjs`
  dartDefines `HEBREW_UI: 'true'`. The Makefile `run`/`run-local` targets pass it too.
- `app_he.arb`: create it with `@@locale: he` and the keys the plumbing needs (language names, terms
  note). Everything else falls back to the template until MUT-1034. Before MUT-1034 the flag is off, so
  nobody sees the gaps.
- `resolveAppLocale`: add a `device` input (`PlatformDispatcher.instance.locales.first`, prefix
  `he`/`iw`) after the hint, per D3. `_isSupported` refuses he when the flag is off.
  `localeProvider` listens to `onLocaleChanged`. Update the `LocaleStore` doc comment.
- Picker `_LanguageTile`: endonyms and three options when the flag is on (D4).
- `ApiClient.setRequestLanguage` accepts he.
- Sweep: `bills_labels.dart`, `failure_reason_label.dart` and `plan_usage.dart` use
  `intlLocaleFor` (D6) instead of `startsWith('ar')` ? Levantine : `'en'`. Levantine stays for ar.
  `group_layout.dart` `weekStartWeekday` sets he to Sunday. `statement.dart` `forAppLanguage(he)`
  returns he (D8). `close_account_screen.dart` `joinNames` uses Hebrew "ו". Also
  `invoicing_letterhead.dart`, `client_ledger_card.dart`, `malafat_suggestions.dart`, and
  `analytics_contract.dart` `contractLocales` += he (D11).
- Fonts (D5): bundle IBMPlexSansHebrew (pubspec `fonts:`), add it to the fallback chains, and make
  the theme language-aware. The display family in he is a constant `MFonts.displayHe` (Plex Sans
  Hebrew SemiBold until MUT-1036).
- Terms (MUT-344 screens): the he note line plus English URLs (`legal_links.dart`: he → `?lang=en`).
- `docs/i18n/README.md`: a one-line link to the mini-crm glossary.
- Tests: `resolveAppLocale` table (flag on and off, device he/ar/en, choice, account, hint),
  `weekStartWeekday('he')`, `intlLocaleFor`, a golden-free widget test that a Hebrew string renders
  with family IBMPlexSansHebrew, and the theme picks the families by language.
- QA: extend `ios.settings.general` with a scenario `settings_language_hebrew_scenario.dart`: with
  the test platform locale `he-IL` and no choice, the app opens in Hebrew RTL; pick العربية and it
  switches; restart and it stays Arabic. Run once: `release-qa release --only ios.settings.general --wait`.

### MUT-1034 Phone: app_he.arb in formal Hebrew, Hebrew core flows, then Hebrew on (Flutter) · L · Build: sonnet (Haiku sub-workers OK for chunks)
- Translate all 2,039 keys of `app_he.arb` from app_en.arb with app_ar.arb as context, glossary terms
  only, in chunks the same way as MUT-1033. Keep placeholders, `@` metadata and isolates; he plurals (D9).
- `test/presentation/l10n/arb_parity_test.dart`: the same keys in en/ar/he, the same placeholders, no
  empty values, and no he value equal to en unless whitelisted. The glossary lint runs with `--arb`.
- New flow `ios.i18n.hebrew-core` (`qa/features/ios/i18n.yaml`, flow file
  `integration_test/qa/i18n_hebrew_core_test.dart` with `// qa-feature: ios.i18n.hebrew-core`). Its
  scenarios set `he` via `localeChoiceProvider` and run the core-tier journeys in Hebrew: sign in
  with an email code, Capture keypad save (₪ amount), the top bar and target, Recent shows the entry
  with a he-IL date, account navigation, and Settings → Language shows עברית ticked. Each expects
  RTL, Hebrew strings (not English) and Plex Sans Hebrew.
- Last step, after the flow passes: `HEBREW_UI` defaults to true. File the flag-removal follow-up.
- Depends on MUT-683, MUT-687, MUT-688 (so the native strings ship together), and MUT-1036 for the flip only.

### MUT-688 Native strings in Hebrew (Flutter iOS + Android) · S · Build: sonnet
- Add `he` to all 5 xcstrings catalogs (79 strings) and to `knownRegions`. Add
  `CFBundleLocalizations = [ar, en, he]` in `ios/Runner/Info.plist`, which also makes iOS list a
  per-app Language row, and `values-iw/strings.xml` for Android (2 strings). The App Shortcuts phrases
  must include `${applicationName}` as the en/ar ones do.
- Check: `plutil -lint`, and the xcstrings JSON parses. A simulator check of a widget in Hebrew is
  folded into the MUT-1034 flow run (manual note), because native strings can't be driven by `flutter test`.
- Glossary terms only.

### MUT-1035 Portal: the Hebrew heading font (Basel's pick) (mini-crm src) · S · Build: sonnet · Waits for the pick
- Add the picked face (fontsource or a bundled OFL file with its licence) and set `--font-heading-he`.
  Update the brand test that pins font files if it covers the new file.
- QA: re-record `portal.you.hebrew`.

### MUT-1036 Phone: the Hebrew heading font (Basel's pick) (Flutter) · S · Build: sonnet · Waits for the pick
- Bundle the picked face, set `MFonts.displayHe`, and add the OFL licence to `LicenseRegistry` the way
  the other fonts are.
- QA: re-record `ios.i18n.hebrew-core`.

### MUT-689 stays in Backlog (out of v1, gated on a lawyer).

## Review (lean `/plan-eng-review` checklist, by the planner)

- **Scope creep.** None beyond Basel's six decisions. The ₪-fallback fix for ar/en is a free side
  effect of D5, not new scope.
- **DRY.** One `intlLocaleFor` per codebase, one default rule mirrored on both clients (D3), and one
  glossary for all three repos' Hebrew.
- **Contract.** `UserLocale` widening is additive; old phone builds only send ar and en. Old portal
  bundles never send he. An old phone signed in to an account whose locale is he resolves it as
  unsupported → hint → ar (safe).
- **Failure modes.**
  1. A stored `he` choice after a rollback of the flag resolves as unsupported, so the app falls back
     to the account locale, then Arabic. It never crashes.
  2. The server getting `he` from an old flagged-off client can't happen.
  3. An email for a `he` user during the 684 → 685 window goes out in English (D12).
- **Tests.** Each ticket names its tests. The parity tests guard the dictionaries, and the glossary
  lint guards the vocabulary. The flows prove RTL and fonts.
- **Cost.** Two big translation tickets are split into cheap chunked sub-workers with one Sonnet
  review pass. Everything else is Sonnet.
- **Found and fixed during review.** The first draft let the device default apply before the account
  locale. Reordered (D3) so an Arabic account on a Hebrew phone stays Arabic, matching Basel's
  "choice overrides" and ADR-354's "account's language wins".
