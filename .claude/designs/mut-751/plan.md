# MUT-751 Pilot testers: plan for what is left (epic-ops planner, 2026-12-02)

The epic's product design, office hours, design review and eng review are in `docs/designs/pilot-testers-business-plan.md`
(Basel, 2026-11-26), with the mockup `pilot-board.html`. This file plans only what is still open.

## State on 2026-12-02 (checked against local main, not only Jira)

| Ticket | What | Jira | On main |
|---|---|---|---|
| MUT-752 | Server: pilot marker, `pilot` on GET /v1/billing, prices file, welcome flag | Done | 879554c4 (ADR-296) |
| MUT-753 | Portal Pilot panel and Pilot ended | Done | dd29f2997 (ADR-330) |
| MUT-755 | Portal Welcome | Done | 775892ef3 (ADR-331) |
| MUT-756 | Phone panel, usage lines, Welcome | Done | Flutter 8b709e8f |
| MUT-757 | Operator Pilot filter, chip, ticks, grant form | Done | d4a9e7dd + b2c314225 (ADR-297) |
| MUT-758 | Pilot PostHog events | Done | 4abca66c + 1497c9e5d (ADR-298) |
| MUT-759 | Release-QA pilot flows | Done | 50077465c |
| MUT-760 | Pilot offer and runbook docs | Done | 64373990 |
| MUT-777 | Tester's one-time yes to watched sessions | Done | ff4dee8e7 (ADR-333) |
| **MUT-754** | Shared meter row for Starter, paid plans and Pilot | Backlog | partly: see below |
| **MUT-761** | Final prices on the Pilot panel | Backlog | not started |

The epic's two open questions are settled:
- **Who creates a tester's account:** either; an accountant-created account gets no automatic grant, the operator grants
  the pilot afterwards (MUT-752 decision, Jira comment on MUT-752, 2026-11-27).
- **A web "Scan a receipt" action for the Welcome:** answered and built in MUT-755 (ADR-331).

Deferred by Basel and still deferred: day-45 and day-55 reminder mails, bulk "Add testers", a grant update action,
"last step reached" on the operator row. The runbook (MUT-760) covers the reminder by hand.

## Why there is no new research, ux-architect pass or wireframe

Neither open ticket adds a screen, a flow or a sentence. MUT-754 converges three renderings of the same meter onto
the one Basel approved for paid plans (wireframe mut-733 "meters", variant A). MUT-761 swaps a number source and drops
the word "Expected", reusing the Subscribe step's approved price line. Research would repeat the 2026-11-26 design file.

## MUT-754: one meter row (web only)

**What exists.** Three renderers of "N of cap, with a bar":
- `PlanMeters.tsx` `MeterRow` (MUT-705/733): paid plans, `.hp-meter-row` / `.hp-meter-bar`, butter from 90% via
  `meterWarns`, "Limit reached", the gift's "No limit until", "Upgrade to …" under the row, grow-on-first-paint motion,
  aria label "<name>, <used> of <cap>". Documents and scans only.
- `StarterPlan.tsx` `UsageMeter` (MUT-731): `.hp-plan-meter` / `.hp-progress`, warning tone from `near` (80%), the
  "N left" line. No motion.
- `PilotBilling.tsx` `UsageLineRow` (MUT-753): `.hp-plan-meter` / `.hp-progress`, `attention` from 90% (`usageLines.ts`),
  documents, scans and businesses. No motion, aria label is the sentence key.

**Plan.**
1. New `src/hosted/components/MeterRow.tsx`: the presentational row lifted from `PlanMeters`' `MeterRow`, props
   `{ testId, name, used, cap, tone: 'plain' | 'butter', level?, status?: ReactNode, children? }` (children = what sits
   under the row: Upgrade link, Starter's "N left"). Owns the bar, the grow-on-first-paint hook, the aria label
   `${name}, ${t('hosted.billing.usage.ofCap')}` and `<bdi>` on the count. No rules inside: callers decide the tone.
2. `PlanMeters` uses it (behaviour unchanged) and gains the businesses line from `usageLinesOf(billing)` when the plan has
   a business cap; partners stay a fine line ("N partners per business"), as on the Pilot panel.
3. `PilotBilling`'s `PlanUsageLines` renders `MeterRow` with `tone = line.attention ? 'butter' : 'plain'`, no status, no
   upgrade (pilots are never refused, ADR-296). Keep the `usage-line-<key>` test ids (MUT-759 specs select them).
4. `StarterPlan`'s `UsageMeter` renders `MeterRow` with `tone = level !== 'ok' ? 'butter' : 'plain'` (Starter keeps its 80%
   start, ADR-284) and `LeftLine` as children. Keep `usage-<meter>` test ids.
5. CSS: one recipe (`.hp-meter-row`), remove the `.hp-plan-meter` / `.hp-progress` meter rules once nothing uses them
   (grep first: `.hp-progress` may have other users; keep it if so). Reduced motion keeps the final pose.
6. Tone rule stays in data: `usageLines.ts` `ATTENTION_FROM` and `planUsage.ts` `meterWarns` are untouched.

**Not in scope:** the phone (MUT-756 already matches the mockup), the limit numbers' source (MUT-952, epic MUT-949).

## MUT-761: final prices on the Pilot panel (server + portal; phone shows no price)

**Blockers.** MUT-750 is Done. MUT-700's subscription part is settled: Barmajiyat Ltd sells every subscription on Stripe
(Basel, 2026-11-26, Jira 13558) and the live catalog exists (Jira 13563). MUT-700's open part, Narabnd as the Tax
Authority software house, does not touch subscription prices. So MUT-761 can be built now.

**Plan.** The Pilot panel's prices come from the same place as the Subscribe step's, so they can't drift:
1. `server/src/routes/billing.ts` `pilotView`: take the plan catalogs already read for GET /v1/billing
   (`catalogs.plans`, `planCatalogsOrNothing`). When they are present, each pilot plan's monthly amount per currency
   is the catalog's monthly list price (the number `plans[].catalog` returns), and `pricesExpected` is `false`.
   When PLAN_CHECKOUT is off or the catalog read fails, fall back to `pilot-prices.json` with `pricesExpected: true`.
   No extra provider call (reuse the read GET /v1/billing already makes; move `pilotView` after it if needed).
2. `server/src/billing/pilot.ts`: `pilotPlansOf(prices, table)` unchanged; add `pilotPricesFromCatalogs(catalogs)` (pure,
   unit-tested) that maps catalogs to `PilotPlanPrice[]`. The response shape does not change (`expectedMonthly` keeps its
   name for older phones and portals); only descriptions in `schemas.ts` change. Regenerate OpenAPI and `schema.d.ts`;
   API patch bump.
3. Portal `PilotBilling` `PilotPlans`: when `pricesExpected` is false, no "Expected" word and the price line uses
   `hosted.billing.subscribe.perMonth` ("a month + VAT where it applies", the Subscribe step's line) after the amount.
   When true, today's rendering.
4. `pilot-prices.json` stays as the fallback; its `source` text says so.
5. ADR: amend ADR-330 with a note (prices from the catalog when on sale), no new ADR.

## Order and build

1. **MUT-761** first (S, server-led, one portal component). Build: sonnet.
2. **MUT-754** second (S, portal only). Build: sonnet. Both touch `PilotBilling.tsx`, so not in parallel.
   It also touches `PlanMeters.tsx` and `BillingDrawer.tsx`, which MUT-952 (epic MUT-949) will change: whichever starts
   second brings main in first.

No flag: both changes are safe to ship on (761's catalog path only runs where PLAN_CHECKOUT is already on).

## QA

- MUT-761: new feature `pilot-final-prices` in `qa/features/portal-selfservice/pilot.yaml` (spec in
  `qa/specs/portal-selfservice/`, tag `@portal-selfservice.pilot.pilot-final-prices`), on the self-service stack with
  PLAN_CHECKOUT on and the sandbox catalog: an operator grants a pilot; the tester opens Billing; the Business line shows
  the catalog price with "a month + VAT where it applies" and no "Expected". `pilot-panel` (fallback path) still passes.
- MUT-754: no new flow. Re-run only the flows whose rows change: `portal-selfservice.pilot.pilot-panel`,
  `portal.starter.starter-billing` and `portal.plans.paid-billing` (now with the businesses line). Test ids stay.
  Skipped, with reason: `starter-invoice-cap` / `starter-scan-cap` (refusal notices, not the Billing row),
  `paid-cap-prompts` (Home line and New profile, not the row).
