# MUT-682 research: Hebrew as a third interface language

Planner, epic-ops, 2026-12-02. Read-only inventory of mini-crm at mac-main 5dac53c3f and the
Flutter app at mac-main 1721c560.

## 1. The person's life

Two groups meet this need:

1. **Hebrew-first business owners**, who keep their books in Hebrew and work with a Hebrew-speaking
   accountant and the Tax Authority. Today they can't use MTB3A in Hebrew, even though the documents
   it issues (MUT-640) and the client statement (MUT-665) already come out in Hebrew.
2. **Arabic-speaking owners whose paperwork world is Hebrew**: their accountant, their suppliers'
   receipts, the allocation-number flow, the Tax Authority portal. They keep the app in Arabic, but
   they hand Hebrew documents and statements to others. This group gains little from the interface
   itself. It gains from Hebrew documents, statements and emails sent to the people they work with,
   and most of that exists already.

The moment is the same as the rest of the product: on the phone, between jobs, with a receipt in
hand; on the portal at the end of the week. The language is decided once. It comes from the device,
then the person's choice, and is rarely changed afterwards.

What they do today instead: Hebrew-first owners use Hebrew-native tools (see 2). MTB3A's Arabic or
English interface is a reason to leave at signup.

**Usage data.** None that measures demand. PostHog's analytics contract records the app's language
(`contractLocales = ['ar','en']`, Flutter `analytics_contract.dart`; portal `AnalyticsLocale`), not
the device's. We can't count Hebrew-device visitors today. After this epic, `locale = he` on events
is the success measure (see the Shape section on the epic).

## 2. Similar apps (patterns; not verified on live pages in this pass)

Everything here comes from prior knowledge of these products, and none of it was re-checked live today.
Builders take vocabulary from the MUT-683 glossary, not from this list.

| App | Language handling | Notes for us |
|---|---|---|
| Morning (formerly Green Invoice, חשבונית ירוקה) | Hebrew-first, with an English UI option; documents issued in Hebrew or English separately from the UI language | The UI language and the document language are kept apart. We already do this (`documentLanguages`, MUT-640). |
| iCount | Hebrew UI; documents in several languages | Formal, standard tax vocabulary: חשבונית מס, חשבונית מס/קבלה, קבלה, חשבונית זיכוי. |
| SUMIT (formerly OfficeGuy) | Hebrew UI, English for some screens | Mixed-language screens are a known complaint. We gate Hebrew behind a flag until every key exists (parity test). |
| Rivhit / EZcount / Invoice4U | Hebrew-only or Hebrew-first | The Tax Authority's terms are the shared vocabulary: מספר הקצאה, עוסק מורשה/פטור. |
| WhatsApp, Gmail, iOS itself | Follow the device language, with a per-app override (iOS 13+ per-app language, Android 13 per-app) | "A Hebrew device opens in Hebrew" matches what people expect. iOS lists an app under Settings → app → Language only when it declares `CFBundleLocalizations`. |
| Wolt / Bit / Paybox | Hebrew and English, Arabic in some | Western digits, ₪ before or after the number by locale, Sunday-first weeks. |

## 3. Content

- **Vocabulary that already exists and that Basel approved:** `server/src/issuing/labels.ts`,
  `server/src/issuing/pdf/labels.ts`, `server/src/statements/pdf/labels.ts` and
  `src/hosted/pages/statement-link/statementLinkCopy.ts` hold the Hebrew document and statement terms.
  Basel checked the Hebrew statement PDF on 2026-12-02 ("Looks right"). The glossary (MUT-683) starts
  from these terms so the interface and the documents use the same words.
- **Register:** formal Hebrew, with infinitive or imperative button verbs in the standard Israeli
  software style ("שמירה", "ביטול", "הוספת הוצאה"). Use nouns for actions where Israeli apps do. No
  slang. The product name stays MTB3A in Latin letters.
- **Dates:** he-IL with Gregorian Hebrew month names ("3 בדצמבר 2026"), Western digits, weeks
  starting on Sunday.
- **Money:** ₪ with Western digits. The amount is an LTR isolate inside RTL text, the same as Arabic
  (the ARB strings already carry U+2066/U+2069 isolates, MUT-229).
- **Never "Israel"** in Hebrew marketing copy. This epic has no marketing copy.

## 4. Steal / avoid

1. **Steal:** keep the UI language separate from the document language (Morning). Our
   `documentLanguages` already does this. The only change is the default for a Hebrew user.
2. **Steal:** follow the device language, overridable per app (iOS, WhatsApp). This is Basel's rule 3,
   limited to Hebrew.
3. **Steal:** list each language in its own name in the picker (עברית, العربية, English), as every
   OS does.
4. **Avoid:** screens that mix languages because of missing keys (SUMIT complaints). The fix is a
   parity test plus a build flag: Hebrew stays hidden until each surface is complete.
5. **Avoid:** using the system font for Hebrew next to the brand face. Thmanyah has no Hebrew letters
   and **no ₪**: today ₪ in Thmanyah body text falls back to the system font in ar and en too (checked
   with fontTools on `assets/fonts`). The fallback chain fixes this for every language.

## 5. Inventory (what exists)

### Phone (Flutter)
- ARBs: `lib/presentation/l10n/app_en.arb` (template) and `app_ar.arb`, 2,039 keys each. No `app_he.arb`.
- Locale rule: `resolveAppLocale` in `lib/presentation/providers/locale_providers.dart` picks the
  choice, then the account, then the hint, then `ar`. It never reads the device locale (MUT-211).
  `LocaleStore` documents the same rule.
- Picker: `settings_screen.dart` `_LanguageTile`, a SimpleDialog with English and Arabic, where the
  subtitle shows `en` or else Arabic.
- Request language: `ApiClient.setRequestLanguage` drops anything but ar and en.
- Sites that branch on `ar`/`en` (Hebrew would fall into the English branch): `bills_labels.dart`,
  `failure_reason_label.dart`, `plan_usage.dart` (startsWith('ar')), `group_layout.dart`
  (`weekStartWeekday`: ar is Saturday, everything else Monday), `statement.dart`
  (`StatementLanguage.forAppLanguage`: en, else ar), `close_account_screen.dart` (`joinNames`),
  `invoicing_letterhead.dart`, `client_ledger_card.dart`, `malafat_suggestions.dart`,
  `analytics_contract.dart` (`contractLocales`), `api_client.dart`. There are 6 hard-coded
  `DateFormat(…, 'en')` fallbacks.
- Fonts: ThmanyahSans (body), ThmanyahSerifDisplay (display), IBMPlexMono (figures; has ₪). None has
  Hebrew, and the Thmanyah faces have no ₪. `_monoFallback = [ThmanyahSans]`. There's no body fallback.
- Native: 5 xcstrings catalogs, 79 strings, ar and en only. `knownRegions = (en, Base)`. No
  `CFBundleLocalizations`. Android `values-ar/strings.xml` has 2 strings.
- Tests: `test/presentation/l10n/arb_bidi_test.dart`. No ARB parity test.
- QA: `ios.settings.general` covers the language scenario (`settings_language_scenario.dart`).
  Scenarios set the language through `localeChoiceProvider.notifier.choose(...)`
  (`recent_dated_earlier_ar_scenario.dart`). Core tier: auth.two-factor-sign-in, account.navigation,
  analytics.consent, capture.keypad-save, capture.top-bar-and-target, billing.starter,
  errors.reporting, privacy.on-device-data, links.app-links, signin.email-code.

### Portal (mini-crm `src/`)
- Dictionaries: `src/hosted/i18n/en.json` (3,338 leaves) and `ar.json` (3,647, including the Arabic
  plural forms). `__tests__/parity.test.ts` exists for ar against en.
- `Language = 'en' | 'ar'` (`src/lib/i18n/types.ts`), shared by the portal and the landing.
  `HostedLanguageProvider` uses the link `?lang`, then the stored choice, then the account hint, then
  Arabic, never the browser. The picker is in `src/hosted/components/Brand.tsx`. `linkLanguage.ts`,
  `countries.ts`, `termsManifest.ts`, `guideSchema.ts` and `malafatLinks.ts` each list their own
  languages.
- About 25 typed `'en' | 'ar'` sites and about 28 `=== 'ar'` branches (file list in plan.md). The
  `Record<Language, …>` sites (for example `expenseGroups.ts` `WEEK_START = { ar: 6, en: 1 }`) become
  compile errors once the type widens, which is how the compiler finds them.
- Formatting: `src/hosted/format/dates.ts`, `reportFormat.ts`, `src/lib/utils.ts` and
  `ARABIC_LOCALE = 'ar-PS-u-nu-latn'` in `src/lib/i18n/core.tsx`. 43 `Intl.*` call sites.
- Fonts: `src/styles/brand/fonts.css` has Thmanyah (bundled) and `@fontsource/ibm-plex-mono`. No Hebrew face.
- Tests and QA: `src/styles/__tests__/direction.test.ts` (`DIR_SITES`), `qa/specs/portal/direction.spec.ts`,
  and RTL flows (`portal.you.phone-rtl`, `portal.bills.arabic-rtl`, and others).
- Hebrew already shipped on these surfaces: the statement link page (its own three-language copy),
  the invoicing setup (`setupSteps.ts` 'he' | 'ar' | 'en'), `IssueDocumentDrawer` and `StatementDrawer`.

### Server (mini-crm `server/src`)
- `UserLocale = 'en' | 'ar'` (`repositories/ports.ts`), with 128 references. `UserLocaleSchema` and 5 more
  `z.enum(['en','ar'])` request locales in `schemas.ts` (988–1144), `downloadLang` (5884), the
  uniform-file `lang` (2726), `period-pack/ticket.ts`, `routes/issuing.ts:149`, `TERMS_LOCALES`
  (`legal.ts`), `presetFor(…, 'en'|'ar')`, `payPageDay`, `mail-preview` LOCALES and
  `preferredLanguage()` for Accept-Language.
- User-visible server text with Arabic (where Hebrew must be added): `email/templates/copy.ts` (246
  lines), `look.ts`, `layout.ts`, `period-pack/columns.ts` (Excel), `expenses/presets.ts` (category
  names), `jurisdictions/il/uniform-file/report.ts`, `push/messages.ts`, `billing/checkout.ts`,
  `routes/tax-authority.ts`, `routes/issuing-retention.ts`, `share-links/links.ts`. Parsing keywords
  (`receipts/extract/*`, `bank-statements/*`) are input, not interface, and are out of scope.
- Hebrew already shipped: issued documents and their PDFs (`issuing/*`, MUT-640) and statements
  (`statements/pdf/*`, MUT-665). PDF fonts include IBMPlexSansHebrew, FrankRuhlLibre and Assistant.
- `user.locale` is VarChar(5): no migration.
