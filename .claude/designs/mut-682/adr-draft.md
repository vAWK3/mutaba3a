# ADR draft (MUT-684's builder adds it to `.claude/DECISIONS.md` with the next free number)

## ADR-NNN: Hebrew Is a Third Locale Behind a Per-Client Build Flag; a Hebrew Device Is the Only Device Language We Follow (MUT-682; extends ADR-354, amends ADR-077/MUT-209/MUT-211 for Hebrew only)

**Status:** Accepted (2026-12-02, epic-ops planner, from Basel's MUT-682 decisions of 2026-11-22).

**Context:** MUT-682 adds Hebrew to the phone, the portal, the server and emails. Both clients
deliberately ignore the device or browser language (ADR-077, MUT-209, MUT-211). Basel's decision 3
makes one exception: a Hebrew device opens in Hebrew. The dictionaries are large (portal about 3,300
strings, phone about 2,000), so they land after the plumbing, and a release can be cut in between.

**Decision:**
1. `UserLocale` (server) and `Language` (portal) become `'en' | 'ar' | 'he'`; the phone's supported
   locales gain `he`. The server accepts `he` unconditionally (additive).
2. Language resolution on both clients, in order: an explicit choice on this device, then the
   signed-in account's locale, then the last account's locale, then **a device or browser whose
   first preferred language is Hebrew (`he`/`iw`)**, then Arabic. No other device language is ever
   followed.
3. Each client hides Hebrew behind a build flag until its dictionary passes its parity test and
   its Hebrew QA flow is recorded: `HEBREW_UI` (Flutter dart-define) and `VITE_HEBREW_UI` (portal).
   Off means no picker entry, no device default, and a stored or linked `he` counts as absent. QA
   builds set them on. The flags are removed one release after they flip on.
4. The landing page keeps `ar`/`en` (`LANDING_LANGUAGES`) until MUT-689. Terms and privacy for a
   Hebrew person are the English versions with a Hebrew note (`termsLocaleFor(he) = en`) until a
   lawyer reviews a Hebrew version.
5. A Hebrew person's default issued-document and statement language is Hebrew. Saved settings are
   not changed.
6. Hebrew text uses IBM Plex Sans Hebrew (body) and the heading face Basel picks. Plex Sans Hebrew
   sits in every font fallback chain in every language, so Hebrew names and ₪ never use the system
   font. Thmanyah has neither.
7. One glossary (`docs/i18n/he-glossary.md`) and its lint govern all Hebrew copy in both repos.

**Consequences:** an Arabic account on a Hebrew phone stays Arabic. A new person on a Hebrew device
signs up with locale `he`. Old clients never send `he`. A client rolled back to a build without
Hebrew treats a stored `he` as absent and falls back to Arabic.
