# Draft guides (MUT-672)

A guide that is written but not signed off lives here, not in `../guides`. Everything in `../guides` is loaded by the
portal and, with `web` in `surfaces`, published as a help page on mtb3a.com. A draft must never reach either.

## Pattern for a new guide (the housekeeper follows this)

1. **Pick the feature** from the Confluence MTB3A feature guides (long form) or the code when there is none. One
   guide per task a person wants done, not per screen.
2. **Write `<id>.json`** in the format of `../guides/guideSchema.ts`. Rules (MUT-673): the lead is one sentence; each
   step is one action in the screen's own words (a label is quoted as the app shows it, Arabic and English from the
   shipped strings); **a required action gets its own step, an optional or "only if" action goes in the `note`** (MUT-672, 2026-12-07); an optional `note` is the one fact to remember; an optional `ifStuck` is one or two lines. 3 to 4
   steps. No plan limits, prices, rates, thresholds or deadlines (a test refuses currency symbols). No sentence about how
   MTB3A works inside. Arabic first; add Hebrew to every text or to none (MUT-689).
3. **Scenes.** Reuse a drawn `guide-<name>-hero` and `-1..n` (and `-rtl`) from `src/components/illustrations/generated`
   when the steps match. Otherwise name the scenes, and write `<id>-art-brief.md` here for Claude Design in the shape of
   `.claude/designs/guides-and-help/claude-design-brief-invoice-guide.md`.
4. **Surfaces.** `phone` only if the steps exist on the phone as written; `portal` only if they exist in the portal;
   `web` for the public page. `availability: "on-request"` for an account-gated feature.
5. **Test.** `npx vitest run src/content/guide-drafts` must pass.
6. **Never publish.** Leave the file here and list it for Basel's sign-off.

## Promoting a draft (after sign-off and art)

`git mv src/content/guide-drafts/<id>.json src/content/guides/<id>.json`, then, in the same change:
- a `portal` guide: add its id (dashes as underscores) to the `guide` enum of `guide_opened` and `guide_finished` in
  `docs/analytics/events.json` (bump the version, pin the hash, copy the contract to the Flutter repo);
- a `web` guide: add its id to `GUIDE_CLUSTERS` in `src/content/help/guidePages.ts`;
- a `phone` guide: nothing, the phone bundle (MUT-677) picks it up;
- a step of Get started: one line in `GET_STARTED_GUIDES` (`src/hosted/data/getStarted.ts`);
- art drawn: the generated scenes and their `-rtl` twins.

## Status (2026-12-07)
Thirteen drafts were promoted (MUT-672). Left here: `share-your-partner-link` (no art, accountant-side; parked).

## Status (2026-12-11)
Four more drafts wait for art and sign-off: `attach-a-receipt-on-the-portal` (MUT-1523), `use-mtb3a-on-the-web` (MUT-1524), `add-a-client-and-read-a-statement` and `record-and-pay-a-bill` (MUT-1455). One brief for all of them: `portal-receipt-web-clients-bills-art-brief.md`. Wiring that goes with each promotion is in the CHANGELOG entry of the same date. The projects guide (MUT-1455) waits for the feature to be live.
