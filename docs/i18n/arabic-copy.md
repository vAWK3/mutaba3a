# Arabic copy

Every Arabic string a person reads goes through this before it ships: landing, guides, portal, phone app, store listings, release notes, emails, push. Code identifiers, keys and logs are out of scope.

## The pass

1. **Run the `arabic-copy-pass` skill** (`~/.claude/skills/arabic-copy-pass`). It classifies the text and loads the matching skills on top of `arabic-copywriting-dialects`: official names and documents (tax, authority, legal, privacy, terms) → `arab-einvoicing-tax`, `arab-identity-gov`, `arab-market-context`; product UI → `mena-product-localization`; marketing, landing and store text → `mena-marketing-localization`; pricing → `mena-pricing-packaging`; guides and support → `mena-customer-support`. Official terms are copied from the authority's Arabic page or the glossary, never coined. Those skills do not cover Israel, so say so and use the glossary.
2. **Variety is Modern Standard Arabic**, warm and readable, never a dialect. The one dialect rule is the Levantine month names (كانون الثاني), always through `getLocale(language)` (ADR-253). Any other dialect needs Basel's word for that surface.
3. **Product rules win over the skill.** `DESIGN.md` voice, the glossary (Owed = المستحق, a matter = الملف, MTB3A and Malafat stay in Latin script), minimal UI copy, no explainer hints. Arabic is written as Arabic, never translated from the English.
4. **Language pass.** English text: `/slopmonster`. Arabic: the skill's `references/arabic-slop-patterns.md` and `tools/arabic_deslop.py` (`--digits western` here), then the editorial review by hand and a second pass from a different model family.
5. **RTL and channel QA** from `rtl-copy-qa.md`: numbers, dates, currency, placeholders, mixed-script strings, plural forms (1, 2 dual, 3 to 10, 11+), screenshots in RTL.
6. **Status.** Arabic copy is a draft until Basel or a native reviewer approves it for that surface (the 2026-12-09 passes: approved by Basel "for now"). Wording for approval goes on the Review Desk, not in chat.
7. **Guides the phone ships.** When the pass changes a guide with `phone` in its surfaces, re-copy the bundle and move both pins in the same change (MUT-1572): `npx tsx scripts/build-phone-guides.ts --out <mutaba3a-flutter>/assets/guides/guides.json`, then set the printed sha256 in `scripts/__tests__/phone-guides.test.ts` and in the phone's `test/domain/models/guide_bundle_test.dart`. Run `npx vitest run scripts/__tests__/phone-guides.test.ts` before merging.

## Surfaces, in rollout order

| # | Surface | Where |
|---|---|---|
| 1 | Landing | `src/lib/i18n/translations/ar/landing.json`, `src/pages/landing/**` |
| 2 | Guides and help | `src/content/help/**`, `src/content/guide-drafts/**`, `content/help/ar/**` |
| 3 | Portal | `src/hosted/i18n/ar.json` |
| 4 | Phone app | `mutaba3a-flutter/mutaba3a/lib/presentation/l10n/app_ar.arb` |
| 5 | Store listings | `mutaba3a-flutter/mutaba3a/{ios,android}/fastlane/metadata/ar*`, `release-notes.json` |

Rollout order is the order the existing copy is brought up to this standard. New and changed Arabic follows the pass on every surface from now on.

## Wired into

- `CLAUDE.md` (this repo): non-negotiable rule and the completion checklist.
- `~/Work/tools/epic-ops/agents/release-scribe.md` and `housekeeper.md`: Arabic through `arabic-copy-pass`, English through `/slopmonster`.
- `~/.claude/skills/release/SKILL.md`: store and release-note locales.
