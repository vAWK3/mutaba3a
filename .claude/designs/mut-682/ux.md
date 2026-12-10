# MUT-682 UX: Hebrew as a third interface language

ux-architect, 2026-12-02. Scope: only what a person sees change. Basel's six decisions (memory
`hebrew-epic-mut-682.md`, ADR-354) are inputs, not reopened. Principles are numbered as in
`epic-ops/agents/ux-architect.md` (P1 starts where they are … P9 accessible).

Wireframes: `MUT-682-hebrew-font-wireframes.html` (A/B/C heading font, he/ar/en, light/dark;
phone Capture, Recent, Settings with the picker open; portal Owed; sign-in email).
Claude Design: **no asset need.** Nothing new is drawn; the email header art and icons are reused.

---

## 1. Information architecture

| Surface | Where the picker lives | Today | After |
|---|---|---|---|
| Phone | Settings › General › Language (`_LanguageTile`, a `SimpleDialog`) | English, Arabic, each named in the UI language | **العربية, עברית, English**, each in its own name and script, order ar, he, en |
| Phone, signed out | none (language follows the rule below) | — | unchanged; iOS/Android per-app language becomes the signed-out route (§2) |
| Portal | `LanguageSwitch` segmented control in every frame header (AuthLayout, TwoPanelLayout, Welcome, TermsUpdate, ShareLink) | `EN · عربي` | **`عربي · עברית · EN`** (order ar, he, en; RTL row so عربي sits at the start) |
| Emails | none; they follow the account's language | ar / en | ar / he / en |
| Live statement link | follows the link's language (already he-capable, MUT-665) | — | unchanged |

**Planner's choice confirmed:** endonyms, order ar, he, en. One line why: a person looking for
their language must find it written the way they read it, whatever the screen is in now (P7, P9).
On the portal keep `EN` short (existing pattern) but write `עברית` in full: `עב` is not a
recognised short form.

Names (not translated anywhere, so no ARB/JSON keys):

| code | shown | VoiceOver / `lang` |
|---|---|---|
| ar | العربية (portal short: عربي) | `lang="ar"` / `Locale('ar')` |
| he | עברית | `lang="he"` / `Locale('he')` |
| en | English (portal short: EN) | `lang="en"` / `Locale('en')` |

Each option carries its own locale so a screen reader speaks it in that language (portal already
sets `lang` on each button; phone: `Text(label, locale: …)` on each `_LanguageOption`). The
Settings tile's subtitle also shows the current language in its own name.

The product name in Hebrew is **MTB3A** (Latin), as the PDFs already write it ("הופק באמצעות MTB3A");
`Brand.tsx` BrandName returns MTB3A for `he`.

## 2. Language rule (decision 3, made concrete)

Precedence, first match wins:

1. **Phone:** a language picked on this device → the signed-in account's language → the last
   account's language (hint, signed-out) → **the device is Hebrew → he** → ar.
   **Portal:** `?lang` on the link → a language picked in this browser → account / last-account
   hint → **the browser is Hebrew → he** → ar.
2. "The device is Hebrew" = the **first** preferred language is `he` (or the legacy `iw`).
   Hebrew lower in the list does not count (a Hebrew second language on an Arabic phone stays Arabic).
   - iOS: declare `he` in `CFBundleLocalizations`; then Settings › MTB3A › Language (iOS per-app
     language) is the first preferred language for the app, so a person with an English or
     Arabic iPhone can open the app in Hebrew **before signing in**, with no new UI of ours (P1, P2).
   - Android 13+: add `he` to `locales_config.xml` for the same per-app language setting.
   - Portal: `navigator.languages[0]`.
3. A device rule never overrides a pick or an account language (Basel: "the person's own choice,
   then the account's language, overrides").

## 3. Journeys

### 3a. First run, Hebrew device (phone)
1. Opens the app: splash, sign-in in Hebrew, RTL. No language question (P2).
2. Enters email; the sign-in code email arrives **in Hebrew** (the request carries the screen's
   language, `auth_service` `locale`).
3. New account is created with `locale: he`, so later emails are Hebrew.
4. First time a terms screen shows: Hebrew screen, the terms link opens the **English** terms,
   with the one Hebrew note line under it (§6).
5. Capture, Recent, everything: Hebrew, ₪ amounts per he-IL, dates "3 בדצמ׳ 2026".

### 3b. First run, non-Hebrew device (phone)
1. Opens in Arabic (unchanged from today).
2. A Hebrew reader with an English/Arabic phone either (a) signs in, opens Settings › اللغة and
   picks עברית: the app switches at once; or (b) before signing in, sets the app's own language in
   iOS/Android Settings (§2.2). We do not add a signed-out picker to the phone (P3: one obvious
   path; the OS route already exists).

### 3c. Portal first visit
Hebrew browser → Hebrew; anything else → Arabic. The header switch is visible on every signed-out
page, so a mismatch is one tap away (P1).

### 3d. Changing language
- **Instant.** Phone: `localeChoiceProvider.choose` → `MaterialApp.locale` rebuilds; direction stays
  RTL between ar and he, so no layout flip and no page reload; he/ar ↔ en flips direction.
  Portal: `setLanguage` re-renders without a reload. No confirmation, no restart (P3, P6).
- **What changes:** every client-owned string, the fonts (Hebrew stack), number/date formatting.
- **What re-fetches:** only screens whose words come from the server in the request's language
  (planner lists them; e.g. plan/billing labels). Subsequent requests carry the new language.
  Nothing a person typed changes, and seeded data (their category names, profile names) stays as
  stored: it is their data, not UI.
- **Documents and statements** keep their own document language (chosen when issued); the UI
  language never re-prints them.
- **Signed out:** the pick is stored on the device/browser and used for sign-in and the sign-in email.
- **Signed in:** recommended (D6): the pick also updates the account's language, so emails and
  other devices follow without a second setting.
- **Second device:** opens in the account's language unless that device has its own pick
  (a pick is per device and beats the account; today's rule).
- **Account language differs from this device's pick:** the device shows its pick; emails follow
  the account. With D6 that only happens when the person picked on another device afterwards, and
  the newest pick wins on the account.

## 4. State inventory

**Phone · Language tile + dialog**

| State | Shows |
|---|---|
| Rest | "שפה" / "اللغة" / "Language", subtitle = current language in its own name |
| Dialog open | title + three options (ar, he, en), check and tinted row on the current one |
| Pick same language | dialog closes, nothing else |
| Pick another | dialog closes, app re-renders in the new language on the same screen (Settings stays open, scroll kept) |
| Dismissed | nothing changes |
| Store write fails | applies for this run (existing behaviour), no message (P5) |
| Signed in, account update fails (D6) | the device pick still applies; retried on next pick/launch; no message (P5: not a real problem for the person) |
| Largest Dynamic Type | options wrap; each row ≥ 52 pt (P9) |

**Portal · LanguageSwitch**

| State | Shows |
|---|---|
| Rest | `عربي · עברית · EN`, current pressed (`aria-pressed`) |
| Narrow (≤ 360 px) | same three; no truncation (the labels are short) |
| `?lang=he` link | Hebrew for that visit, not stored (MUT-369 D5) |

**Terms step (phone `/terms-update`, portal TermsUpdatePage, portal Setup checkbox, Malafat consent terms link)** in Hebrew

| State | Shows |
|---|---|
| Rest | Hebrew title, lead, "קריאת התנאים" link; directly under the link, the note line (§6) |
| Link opened | the English terms (`termsUri(languageCode: 'en')`, explicit, never a missing Hebrew page) |
| Agree | records acceptance (see D8 for which locale is recorded) |
| Saving / failed / terms changed while open | existing states, Hebrew strings from the dictionary |
| ar / en | unchanged; the note never shows |

## 5. Hebrew vs Arabic: RTL items specific to Hebrew

- **No letter joining.** Hebrew letters stand alone, so letter-spacing is safe in Hebrew (never in
  Arabic); keep 0 anyway for consistency. Hebrew needs ~8–10% less width than Arabic for the same
  string; Arabic stays the layout's worst case except for long Hebrew compound labels.
- **Mixed runs are common:** Hebrew sentences hold Latin names (MTB3A, a vendor in English, email
  addresses), digits and ₪. Wrap every amount, code, email address and Latin name in an isolate
  (`<bdi>` / Flutter `Directionality`/`TextDirection.ltr` span) so punctuation doesn't jump.
- **Currency:** use the platform formatter for `he-IL` + `ILS` (Intl / `NumberFormat.currency(locale: 'he')`);
  logical order is "184.50 ₪" (₪ after the number), which renders "₪ 184.50" visually in RTL.
  Never hand-concatenate. Negative: "−2,000.00 ₪".
- **Digits:** Western digits (0–9) always; Hebrew has no native digit set (Arabic already uses
  `ar-PS-u-nu-latn`).
- **Glyph coverage:** Thmanyah has no ₪ and no Hebrew; IBM Plex Mono's ₪ coverage must be checked
  by the builder. The numeric stack falls back to IBM Plex Sans Hebrew for ₪ (`"IBM Plex Mono",
  "IBM Plex Sans Hebrew"`; Flutter `fontFamilyFallback`), the same rule the PDF engine already uses.
- **Dates:** `he-IL` short month with geresh: "3 בדצמ׳ 2026"; relative "היום", "אתמול";
  weekday short "יום ב׳, 30 בנוב׳". Hebrew uses the Gregorian month names (not Levantine; that rule is Arabic only).
- **Week starts Sunday** in he-IL (calendars, date pickers, "this week" filters).
- **Grammatical gender.** Hebrew verbs and "you" are gendered. Formal UI Hebrew avoids it: action
  nouns for buttons ("שמירה", "אישור", "שליחת דף חשבון"), plural imperative for instructions
  ("נסו שוב", "פנו אל", already used in `statementLinkCopy.ts`), never "אתה/את". The glossary
  (MUT-683) should state this rule. "I agree" becomes "אישור" (D9).
- **Punctuation:** gershayim ״ and geresh ׳ in abbreviations (ח.פ., מע״מ, מס׳), as in the PDF labels.
- **Icons that mirror** mirror the same in he as in ar (back chevrons, progress); no Hebrew-specific mirroring.
- **Fonts:** body IBM Plex Sans Hebrew (decided); heading per Basel's pick (§8). Arabic and
  English keep Thmanyah. A Hebrew screen showing an Arabic name (a client called "مخبز النور")
  falls back to Thmanyah Sans for that run: font fallback order in Hebrew is Plex Sans Hebrew → Thmanyah Sans.
- **Emails:** same layout as Arabic (`dir="rtl"`), `lang="he"`, a system Hebrew stack:
  `-apple-system, 'Segoe UI', Arial, 'Arial Hebrew', 'Noto Sans Hebrew', sans-serif`
  (add `he` to `FONTS` in `server/src/email/templates/layout.ts`). The heading font pick does not
  reach email: web fonts don't load in Gmail/Outlook, and Arabic emails already use the system stack.
  The code box stays `dir="ltr"`.

## 6. Copy deck (new strings only)

Everything else Hebrew is dictionary work (MUT-683 glossary → he.json / app_he.arb), reusing the
PDF/statement vocabulary (`לכבוד`, `יתרה לתשלום`, `דף חשבון`, `חשבונית מס`, `דרישת תשלום`, `הופק באמצעות MTB3A`).

| Key (suggested) | ar | en | he |
|---|---|---|---|
| language names (constants, not translated) | العربية | English | עברית |
| portal short labels (constants) | عربي | EN | עברית |
| `termsEnglishOnlyNote` (phone ARB, he only) / `hosted.terms.englishOnly` (portal, he only) | — (never shown) | — (never shown) | **תנאי השירות זמינים באנגלית בלבד.** |

The note in ar/en files: the parity test requires every key in every language; give ar/en the
key with an empty string and render nothing when empty, or exclude the key from parity by name.
Planner picks; UX result is the same (only Hebrew shows it).

Hebrew strings on the terms step itself that the dictionary must get right (not new keys, but the
gender rule bites here, so they are fixed now):

| key | he |
|---|---|
| `hosted.setup.terms.agree` + `.link` | "אישור" + "תנאי השירות" → rendered as "אישור [תנאי השירות]" next to the checkbox |
| `hosted.terms.agree` / `termsUpdateAgree` | אישור |
| `hosted.terms.read` / `termsUpdateRead` | קריאת התנאים |
| `hosted.shell.language` / `language` | שפה |

## 7. Decisions

| # | Decision | Principle |
|---|---|---|
| D1 | Picker entries in their own name and script, order ar, he, en (planner's choice confirmed) | P7 Arabic first, P9 findable by a person who can't read the current UI |
| D2 | ~~No new signed-out picker on the phone; declare `he` for iOS/Android per-app language instead~~ **Overridden by ADR-494** (2026-12-09, Basel): the phone's first screens carry the language control; the per-app declaration stays | P1 starts where they are (OS Settings), P3 fewest decisions, P8 no new UI |
| D3 | "Hebrew device" = first preferred language `he`/`iw` only | P2 good default without guessing from a secondary language |
| D4 | Switch is instant, same screen, no confirmation, no reload | P3 undo-by-picking-again instead of "are you sure", P6 |
| D5 | Seeded data and issued documents never re-translate on a language switch | P4 nothing a person made changes under them |
| D6 | **Recommended, needs the planner's yes:** a signed-in pick also updates the account's language (emails, other devices). Today the pick is device-only and nothing updates the account locale after sign-up, so someone who switched to Hebrew would keep getting Arabic emails. Uses the existing `PATCH /v1/me {locale}` (plan.md tests it for `he`); no new endpoint | P2 nothing to set up twice |
| D7 | The Hebrew terms note sits directly under the terms link, one line, no lawyer/explanation | P8 says only what's needed (Basel's decision 5) |
| D8 | **Technical, planner decides:** the terms acceptance should record the language of the text shown (`en`) for a Hebrew UI, since that is what was read; today it sends the UI locale | Correct record of consent |
| D9 | Hebrew UI copy is gender-neutral: action nouns for buttons, plural imperative for instructions | P8, formal register (memory feedback-formal-professional-tone) |
| D10 | Amounts, codes, emails, Latin names isolated in RTL; ₪ via the he-IL formatter; ₪ glyph from Plex Sans Hebrew | P7 numbers and currency as people write them |
| D11 | Email heading font = system stack; the A/B/C pick applies to app and portal only | P5 calm, consistent with Arabic emails |
| D12 | Never the word "Israel" in Hebrew copy; Hebrew is not promoted anywhere (no "now in Hebrew" banner) until the lawyer review | Basel's decisions 1 and 5 |

## 8. The one pick for Basel: Hebrew heading font

Body is IBM Plex Sans Hebrew in all three; figures IBM Plex Mono. Each alternative matches one of
the three document styles the PDF engine already ships (`server/src/issuing/pdf/styles.ts`).

| | Thesis | Best at | Costs | Matches PDF style |
|---|---|---|---|---|
| **A · Frank Ruhl Libre 700** | The same two voices as Arabic: serif display over sans body | Brand continuity with Thmanyah Serif Display; same hierarchy across ar/he | A second Hebrew family (2 weights); a touch bookish at 20 pt | Professional |
| **B · IBM Plex Sans Hebrew 600** | One family; weight makes the hierarchy | Quietest, cheapest (nothing extra to ship) | Hebrew loses the serif display voice; reads more technical than Arabic | Modern (and the approved Hebrew statement) |
| **C · Assistant 800** | Warm humanist sans display over Plex body | Friendly, compact, 200–800 weights, ₪, OFL, already bundled for PDFs | Subtle sans-on-sans contrast; very common on Hebrew sites | Minimal |

Why C is Assistant: it is the one other OFL Hebrew face with ₪ that the server already bundles,
so whichever of the three Basel picks, the app matches a document look he has already seen; it is
calm and legible at small sizes, and its weight range gives a real display weight.

**Recommendation: A.** Hebrew keeps the brand's serif-headline/sans-body structure, so it feels
like the same product as Arabic, and Frank Ruhl Libre is already the Professional PDFs' heading face.

## 9. QA scenarios (for the catalog; decision 6)

- `ios.settings.language`: pick עברית → Settings re-renders in Hebrew, RTL, subtitle "עברית"; pick العربية → back.
- Hebrew run of each core flow (Capture save with ₪ amount, Recent shows it under "היום", Settings).
- First run on a Hebrew simulator locale (device language he) → sign-in screen in Hebrew.
- Terms update in Hebrew → note line visible under the link; link opens English terms.
- Portal: switch shows three, `?lang=he` opens Hebrew unstored; Hebrew browser first visit → Hebrew.
- Parity test: no Hebrew key missing (phone ARB, portal he.json, server/email copy).
