# Design brief: the cohort on all pilot events (contract 2.90.0)

Status: **approved by Basel 2026-12-10; built 2026-12-11** as MUT-1663 (epic MUT-751). The contract is 2.93.0, not 2.90.0: 2.90.0 to 2.92.0 were taken before the build.
Date: 2026-12-10.

## Problem

The pilot cannot be read in PostHog by cohort. `cohort` (`dec_2026` | `other`) is sent only on the five pilot-end events
(MUT-1109, ADR-388). The six events that describe a tester's first weeks never carry it (ADR-298 D1: "the cohort is never
sent"):

`pilot_billing_opened`, `pilot_plans_viewed`, `pilot_contact_tapped`, `pilot_first_scan_saved`, `pilot_first_invoice_issued`,
`pilot_usage_near_cap`.

Result: the "MTB3A Dec-2026 pilot" dashboard (project 304889, dashboard 1200002) mixes testers with everyone else who opted in.
Time to first scan and first invoice, and use per cohort, cannot be isolated; the first-invoice tile already shows an
operator-looking 0 hours.

## Acceptance criteria

1. All six events above carry `cohort` (enum `dec_2026`, `other`), exactly as `pilot_recap_viewed` does today, on the portal, iOS and Android.
2. A person with no pilot sends none of them (unchanged: they only fire while `GET /v1/billing` returns `pilot`).
3. The cohort is the operator's slug with dashes as underscores, or `other` when the contract does not list it (`pilotCohortOf`, `pilotCohortValue`). The free-text slug is never sent.
4. Contract 2.90.0 in `docs/analytics/events.json`; the Flutter copy (`test/fixtures/analytics/events.json`, byte-identical with its sha256) and `analytics_contract.dart` move with it.
5. The guards on both surfaces accept the new property and still drop anything else (existing taxonomy tests extended).
6. PostHog: the pilot dashboard's journey, hours and near-cap tiles get a `cohort = dec_2026` breakdown or filter; the caveat tile is rewritten.
7. ADR-298 D1 is amended in `DECISIONS.md` with an override log (ADR-388 already did this for the pilot-end events).

## Proposed solution

- **Contract.** Add `cohort` to the six events, reusing the exact enum object the pilot-end events use. No new values. A new cohort still adds its value in a new minor, as the existing description says. Update the six descriptions: remove "the cohort itself is never sent (free text)" and say the enum value is sent.
- **Portal.** `pilotEventContext(billing)` (`src/hosted/data/pilotEnd.ts`) already returns `{ cohort, stage? }` from the billing read. Callers:
  - `src/hosted/components/PilotBilling.tsx`: `pilot_billing_opened` (line ~119), `pilot_usage_near_cap` (~120), `pilot_plans_viewed` (~71), `pilot_contact_tapped` (~28). The component has `pilot`, so use `pilotCohortOf(pilot.cohort)`.
  - `src/hosted/shell/PilotMilestones.tsx` (~43): `pilot_first_scan_saved` and `pilot_first_invoice_issued`; same.
  - Type `trackPilotEvent`'s property map so a pilot event without `cohort` fails typecheck where the contract now requires it.
- **Phone.** `pilot_billing_section.dart` (lines ~57, 64, 68, 168) and `pilot_moments.dart` (`notePilotFirst`): add `'cohort': pilotCohortValue(pilot.cohort)` from the `pilot` already read. `analytics_contract.dart` gets the `cohort` `PropertySpec.enumeration(['dec_2026', 'other'])` on the six events. `PilotBilling` already maps the cohort to the contract value (billing.dart:609).
- **Server.** Nothing: it sends no events (ADR-090) and `GET /v1/billing` already returns `pilot.cohort`.
- **History.** Events sent before the release have no `cohort`. In PostHog, treat "no cohort" as pre-2.90.0. Do not backfill.

## Reuse analysis

No new components. Reuses `pilotCohortOf`, `pilotEventContext`, `pilotCohortValue`, the existing enum and the existing guards.

## Impact

- Privacy: the value is one of two enum strings, the same disclosure as the pilot-end events; the slug is still never sent. If Basel runs a second named cohort before this ships, it must be added to the enum in the same minor or it reads as `other`.
- Ordering: the phone fixture is byte-identical, so the phone change ships with the next phone release; until then iOS and Android pilot events carry no cohort. Portal first is fine, and PostHog should read portal and phone separately until both are out.
- No migration, no API change, no cost change.

## Open decisions for Basel

1. File under MUT-751 or MUT-1101, and which release it rides (it needs web and the next phone build).
2. Add more cohort values now? Today only `dec_2026`; any other slug is `other`.
3. Should `pilot_billing_opened` and friends also carry the pilot-end `stage`? Recommendation: no, they are not stage events.

## i18n / l10n

No user-facing text.

## QA scenarios (release-qa)

1. **A pilot tester opens Billing and the events carry the cohort.** A tester in cohort `dec-2026` opens Billing; the usage-analytics spec's recorded PostHog requests show `pilot_billing_opened` with `cohort = dec_2026`. A tester in an unlisted cohort shows `other`.
2. **First scan and first invoice.** The tester saves a first scan and issues a first invoice; both events carry `cohort` and `hours_since_start`.
3. **No pilot, no event.** A person with no pilot opens Billing; no `pilot_*` event is sent.
   Add these to `qa/features/portal/` where `usage-analytics` lives (extend its spec, tagged with the existing feature id) and to `qa/features/ios/` for the phone's first-scan flow. `release-qa lint` clean.

## Test plan (TDD)

- `scripts/__tests__/analytics-taxonomy.test.ts`: the six events list `cohort`; the contract version is 2.90.0.
- `PilotMilestones.test.tsx`, `BillingDrawer.pilot.test.tsx`: each event is called with `cohort`, `other` for an unlisted slug.
- Flutter: `analytics_contract` test and the guard test accept `cohort` on the six events; `pilot_moments` test checks the property.
- `analytics-taxonomy.test.ts` pins each event's exact shape (line ~638: `pilot_first_scan_saved` is `{ hours_since_start: 'integer' }`), so those expectations change for the six events.
- Run under Node 22. The server needs no change (`server/src/schemas.ts` only mentions the events in a comment).

## Rollout

Portal ships with the next `web-v*`; phone with the next phone release. Then update the PostHog dashboard (tiles 1200002) and
delete the caveat. Baseline to compare: the Dec-2026 tester numbers from the operator console.
