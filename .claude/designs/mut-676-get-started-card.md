# MUT-676: the portal's Get started card on Home and a hub under You (epic MUT-672)

Plan, 2026-11-29. Tracker: Jira · barmajiyat.atlassian.net · MUT via atlassian-barmajiyat · Backlog · finished → In Review.
Blockers: MUT-674 (guide viewer) Done; MUT-675 (server state) merged into local main `bf640441`, In Review. Relates MUT-657 (Home, Done). Siblings: MUT-677 (phone, same state), MUT-680 (Claude guide, copy unsigned), MUT-681 (Scan guide, phone), MUT-611 (prompts).

## Problem and acceptance criteria
Setup steps that unlock a feature wait unseen. A person sees what is left, how far along they are, and opens the guide or the feature for each step.

1. The card shows only the steps that apply to the account, and the count updates when a step completes.
2. Dismissing removes the card for good; You › Get started still lists everything.
3. Arabic first, right to left, and English; follows DESIGN.md.
4. Release-QA flows: the card appears, a step opens its guide, a completed step ticks, dismiss removes it.

## What exists (read, not assumed)
- `GET /v1/me/get-started` → `{ steps: [{ id, done }], dismissed }` and `POST …/dismiss` (ADR-344). Steps arrive in display order: `invoicing`, `tax_authority`, `scan`, `accountant`, `claude`. An accountant with a grant gets `[]`. Types are already in `src/hosted/api/schema.d.ts` (`GetStarted`, `GetStartedStep`).
- Guides on main: `tax-authority`, `issue-first-invoice`, `accountant-access`. Not yet: Claude (MUT-680), Scan (MUT-681, phone). `isGuideId(id)` says whether a file exists; `GuideButton` and `openGuide(id)` (`?guide=<id>`) open one on any page.
- Home: `HomePage` → `HomeTodo` (`hp-home-lanes`, Add lane + Waiting lane); `LandingNotices` above it. You: `YouPage` with parts `profiles · account · app` from `YOU_PARTS`, one route each (`youRoutes.ts`, `router.tsx`).
- Art and icons already generated: `GetstartedDoneScene` (+ `-Rtl`), `GetStartedIcon`, `CheckIcon`, `GuideIcon`. Motion for the card (step done, progress fill, hide, all-done) is specified in `docs/design/motion/2026-11-27-guides/` and **not built**.
- Layout chosen 2026-11-27 (Jira comment 13604): a checklist card above the lanes ("2 / 4", progress bar, one row per step, Hide); the hub lists the same steps; the quiet one-line option was rejected. Mockup `.claude/designs/guides-and-help/mockups/index.html` (`gsHTML`).

## Solution
**Data** (`src/hosted/data/getStartedQueries.ts`, pure rules in `getStarted.ts`)
- `api.getStarted()` and `api.dismissGetStarted()` in `src/hosted/api/client.ts`, typed from `schema.d.ts`.
- `useGetStarted()`: one `useQuery`, key `['get-started']`, `enabled` only signed in. `staleTime: 0` and `refetchOnMount: 'always'`, so coming back to Home after finishing a step elsewhere shows the new count; window focus refetch stays on. One tiny GET per Home visit; no polling.
- `useDismissGetStarted()`: optimistic `dismissed: true` in the cache (the card is gone at once), then the server's answer; on failure the cache rolls back and the card returns (the `useAnswerPasskeyPrompt` shape, but rolling back, since a dismissal that did not save must not look saved).
- `getStarted.ts` (pure, unit-tested): `progressOf(steps) → { done, total }`, `cardVisible({ steps, dismissed, local })`, and `STEP_TARGETS: Record<StepId, { guide?: string; feature: FeatureTarget }>`; `targetOf(step, ctx)` returns the guide when `isGuideId(guide)` else the feature, so MUT-680 and MUT-681 later add a guide file and no code.

**Card** (`src/hosted/pages/home/GetStartedCard.tsx`, in `HomeTodo` above `hp-home-lanes`)
- Shows when signed in, steps non-empty, not dismissed, and not every step done. Hidden on the In & out view (that view is money only) and on this device signed out (no account, nothing to set up).
- Header: `GetStartedIcon`, title «ابدأ» / Get started, `<bdi>2 / 4</bdi>` (`--text-micro`), a Hide text button (`hp-link-button`, 44 px). A bar (`role="progressbar"`, `aria-valuenow/max`, label). One `RowGroup`-style list: each row is a full-width button ≥ 44 px: a check dot (`CheckIcon`, `--success` ground, `--on-status` ink when done), the step's label, a bidi-mirrored ›. A done row keeps its label and a visually-hidden "Done" so colour never carries the meaning alone.
- Row action = `targetOf`: the guide (`openGuide`) when a guide file exists, otherwise the feature (below). A done step still opens its guide.
- When the last step completes the card is simply gone (the ticket: "stays until finished or dismissed"). No celebration in this ticket.
- Hide calls the dismissal; focus moves to the page heading (the `MalafatCreatedNote` rule).
- No totals, no explainer sentence, no counts of anything but steps (UI copy rule).

**Hub** (`You › Get started`)
- A fourth You part: `YOU_PARTS` gains `'get-started'` (`PART_SUFFIX` `/get-started`), a tab «ابدأ» after App, `YouGetStarted.tsx` (a `RowGroup` of the same rows, Done chip per step, same targets, shown whether or not the card is dismissed). Not shown on this device signed out or when the list is empty; the tab hides with it.
- Rows are one component (`GetStartedRows`) used by the card and the hub, so the two never disagree.

**Feature targets** (a step with no guide yet)
| Step | Guide today | Feature target |
|---|---|---|
| `invoicing` | `issue-first-invoice` | the invoicing setup of the first owned profile that can issue (`/p/:id/you/invoicing`) |
| `tax_authority` | `tax-authority` | the same setup page |
| `scan` | none (phone, MUT-681) | the profile's receipts (`/p/:id/expenses/receipts`) |
| `accountant` | `accountant-access` | the profile's Sharing page (`/p/:id/you/sharing`) |
| `claude` | none (MUT-680) | `?connectClaude=1` over the current page |
The profile for a target is the open profile when it qualifies, else the first owned profile that does (`useMe().clients`/profiles + `invoicingWorthAsking`); a pure function, unit-tested.

**i18n** (`src/lib/i18n/translations/{en,ar}/`, keys `hosted.getStarted.*`): title, hide, progress label, five step labels, done label, tab label. Arabic first; short labels, no sentences. English: Invoicing details · Connect the Tax Authority · Connect Claude · Scan your first receipt · Share with your accountant (the mockup's four plus the accountant step the server also returns). **Copy needs Basel's sign-off with the build**, as for the guides.

**Constraints checked:** drawer-first (no new page except the You part, the existing pattern); logical properties only; 375 px (card stacks, rows wrap); reduced motion (nothing animates in this ticket); telemetry: none (ADR-344 says nothing about the card is logged; the guide's own events fire when its viewer opens); access: signed-in people only, read-only profiles still see the card (it reads the person, not a profile).

## Where the code goes
Add: `src/hosted/data/getStarted.ts`, `getStartedQueries.ts`, `src/hosted/pages/home/GetStartedCard.tsx`, `src/hosted/components/GetStartedRows.tsx`, `src/hosted/pages/you/YouGetStarted.tsx`, tests below, ADR-345.
Touch: `src/hosted/api/client.ts`, `home/HomeTodo.tsx`, `you/YouPage.tsx`, `shell/youRoutes.ts` (+ test), `router.tsx` only if the part list does not drive it (it does), `hosted.css` (`.hp-getstarted*`, logical properties, tokens only), the two i18n dictionaries, `qa/support/portalApi.ts` (FakeApi `getStarted` seed and the two routes), `qa/features/portal/get-started.yaml`, `qa/specs/portal/get-started.spec.ts`, DESIGN.md (Components › Get started card), `.claude/{CHANGELOG,COMPONENT_REGISTRY,SYSTEM_OVERVIEW,TEST_PLAN,DECISIONS}.md`.
Reuse check: `RowGroup`/`RowButton` (`YouRows`) for rows, `SectionTabs`, `GuideButton`/`openGuide`, `Scene` not needed, `invoicingWorthAsking`; no new pattern.

## Tests (TDD, red first)
Unit (`getStarted.test.ts`): progress counts; `cardVisible` false when dismissed, empty, all done, local mode; `targetOf` returns the guide when its file exists and the feature when not; profile choice for each feature target (open profile qualifies / first qualifying / none).
Component (`GetStartedCard.test.tsx`, `YouGetStarted.test.tsx`, the repo's local-mode/FakeApi style): Arabic default and English; "2 / 4" and the progressbar values; a done row is marked done in words; a row opens `?guide=` for a step with a guide and its feature otherwise; Hide removes the card at once and a failed dismissal brings it back; the hub still lists everything after dismissal; no card and no tab for an accountant with a grant, signed out, or on In & out; remounting Home after a step completed shows the new count.
Route: `youRoutes.test.ts` gains the new part's path both with and without a profile.
Run: `npx vitest run src/hosted/data src/hosted/pages/home src/hosted/pages/you src/hosted/shell --maxWorkers=3`, then lint, typecheck, `release-qa lint`.

## QA scenarios (Phase 5; `portal.get-started.*`, FakeApi seed `getStarted`)
1. **card-appears** — Sign in with a business that has invoicing, Open Home in Arabic: the card shows the account's steps and "2 / 4" (right to left), then in English. *Expect:* only the applicable steps, the progress and the bar agree, no totals anywhere on Home.
2. **step-opens-guide** — Press the Tax Authority row: the guide opens over Home, close it: Home as it was. *Expect:* `?guide=tax-authority` drawer; closing keeps the card.
3. **completed-step-ticks** — Finish the invoicing details (FakeApi flips the fact), go back to Home: the invoicing row is ticked and the count rises. *Expect:* "3 / 4", the row's Done mark; reload keeps it.
4. **dismiss-removes** — Press Hide: the card is gone, reload: still gone; open You › Get started: every step is still listed. *Expect:* no card on Home or after reload; the hub lists all rows with their state.
Each one wraps its actions in `step(...)`, ends on the `expect`, tagged `@portal.get-started.<id>`, paths covering the new files; `release-qa run --attach --only <id>` until green.

## Review of the plan (self-pressure-test; `/plan-eng-review` was not run)
- **Stale count** is the main risk: a step completes on another page or device. Mitigation: refetch on mount and focus, no cache across Home visits. Not covered: a step finishing in another tab while Home stays open until focus returns. Acceptable.
- **Optimistic dismiss rollback**: a failure restores the card; tested.
- **Double source of truth**: none; the card and hub read one query and one rows component.
- **Race with MUT-611**: a prompt must not repeat a step the card shows. Out of scope here; the query key and `getStarted.ts` give 611 the facts it needs.
- **Cost**: one GET per Home mount and per focus; payload ≤ 5 small objects; server reads are the ones MUT-675 already measured.
- **Not in scope:** the all-done celebration and card motion (specified, not built), tips and caps (MUT-611), phone (MUT-677), the Claude and Scan guides (MUT-680, MUT-681), a feature action inside the guide drawer.

## Decisions for Basel (defaults in bold)
1. **Hub is a fourth You tab, «ابدأ», after App.** Alternative: a group of rows at the top of You › App.
2. **A row opens its guide when one exists, else the feature** (Scan and Claude open the feature until their guides land). Alternative: always the feature, with the guide as a second small button on each row.
3. **When every step is done the card just disappears** (no done state). Alternative: show the `getstarted-done` scene once with one line and Hide.
4. **Hidden on the In & out view** and signed out on this device.
5. **Step labels are the five above**; copy to sign off with the build.

## Business / product impact
- People who set up invoicing, the Tax Authority connection, scanning, an accountant or Claude by themselves finish more of it: the card is the one place that says what is left and opens the right guide, with no cap and no notification.
- Epic MUT-672's portal half: with the guides (674, 679, 785, 786) and the state (675) already in, this makes them findable; it unblocks QA of the whole flow and MUT-677 can mirror it.
- Low risk: read-only state, one tiny GET, no migration, no analytics; ships with the next web release alongside the API that carries MUT-675.

## Built (2026-11-29)

Branch `feature/mut-676-get-started`. As planned, with these differences: the hub's tab is offered from the state's own steps (no separate flag), `targetOf` also covers the profile-less You page (first qualifying profile), and `YouGetStarted` sends an arrival by address with no steps (or on this device) to Profiles. Basel approved the five defaults ("Yes, build it"): fourth You tab, a row opens its guide else the feature, the card just disappears when finished, hidden on In & out and signed out, the five labels (copy still to confirm in review). Release-QA: `portal.get-started.{card-appears,step-opens-guide,completed-step-ticks,dismiss-removes}`.
