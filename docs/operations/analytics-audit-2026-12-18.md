# Analytics audit, 2026-12-18 (release scope since api 0.35.0 / web 0.19.0 / phone 0.13.0)

Standing step: repeat it after every release scope is frozen (checklist at the end; also in
`~/Work/tools/epic-ops/agents/housekeeper.md`, mode `analytics-audit`). Contract on `main`: **2.196.0**.
PostHog project 304889 (EU). Telemetry is anonymous and has no person profiles (ADR-090), so release flags are
**not** PostHog feature flags and are not event properties; each flag is measured by the adoption events of its feature.

Status: ok / gap / fixed (this audit).

## Per feature and flag

| Feature (flag) | Contract events | Emitted: web / phone / server | PostHog | Status |
|---|---|---|---|---|
| Issue first (ISSUE_FIRST, MUT-2132/2141/2155) | `issue_type_changed`, `issue_more_types_opened`, `issue_document_started` (+`suggested_source`), `document_issued` (+`type_source`, `type_kept`, `suggested_type`, `buyer_step`), `record_without_document_tapped` | yes / yes / n.a. | insight MxJe1y5L (new) | ok |
| Document flow (DOCUMENT_FLOW, MUT-2142/2167/2168) | `document_next_step_shown`, `document_next_step_taken`, `document_chain_opened`, `document_issued.applies_to_type` | steps and chain: yes / yes. `applies_to_type`: **not emitted anywhere** | oXuhWnFZ, 23kicJOw (new) | **fixed on web** (`IssueStart.appliesToType`, `documentFlow.stepStart`, `IssueDocumentDrawer`; test in `DocumentFlow.test.tsx`). **Gap, phone**: `trackDocumentIssued` has no `appliesToType`; owner: phone builder of MUT-2168 |
| Delivery notes (DELIVERY_NOTES, MUT-2143/2171/2172) | `document_types_setting_changed`, `issue_more_types_opened`, `document_issued` with `doc_type: delivery_note`, `prices_shown`, `lines_*`, `unit_kind`, `type_offer` | yes / yes | xqDtqkPF (new) | ok. The brief's `delivery_note_turned_on` and `units_kind` were replaced by `document_types_setting_changed` and `unit_kind` (the contract is the truth) |
| Linked papers (LINKED_PAPERS, MUT-2175/2176) | `paper_linked`, `paper_unlinked`, `linked_documents_opened` | yes / yes | 9vVU8wfj (new) | ok |
| Business Home (BUSINESS_HOME, on in production; MUT-2085/2131) | `home_viewed` (portal added), `home_document_opened`, `home_add_action`, `home_customer_opened`, `home_review_group_opened`, `home_figures_revealed/hidden`, `home_statement_tapped`, `statement_day_set` | yes / yes (`home_customer_opened`, `home_review_group_opened` are portal-only by contract) | aAEcUfaI (new) | ok, one gap: `home_viewed.late_statements` is in the contract and sent by the phone, **never by the portal** (`useHomeViewed.ts`); `nudges` is a constant 0. Owner: MUT-2164 portal follow-up |
| Books check actionable (MUT-2086/2091/2094/2206/2207) | `books_check_record_opened/edited/deleted/removed/undone` (the brief's `books_check_edit_undone`, `next_step_tapped` became `record_undone`, and the existing `finding_applied`/`dismissed`) | yes / yes | KKl9vDAm (new); the old Books check tile in 1200003 lacks the 5 new events | ok |
| Default profile and Hide Personal (MUT-2120/2121/2134) | `default_profile_chosen` (`source`: settings, first_entry, invite), `personal_hidden`, `personal_shown` | yes / yes (`first_entry` in `WhereLoggingStartsDialog.tsx` and the phone `ProfilePreferenceSource.firstEntry`) | WdgOgpxD, 39ShOvxI (new) | ok |
| VAT at risk (VAT_AT_RISK, on) | `vat_at_risk_shown/opened/add/later/cleared` | yes / yes | k0B5Xf0L (new) | ok |
| Branding record (MUT-1883) | `brand_saved` (portal); server `firm_brand_synced` dropped in 2.175.0 and no longer emitted | yes / n.a. | l68ENKuU (new) | ok |
| Suggestions (MUT-1027) | `review_suggestion_shown` | yes / yes | l68ENKuU | ok |
| Phone lists and search (MUT-1986/2013/2014) | `list_filtered`, `section_add_opened`, `expenses_tab_opened`, `documents_list_filtered` (phone-only by contract) | n.a. / yes | 1sAbXIeZ (new) | ok |
| Tax details required (TAX_DETAILS_REQUIRED, MUT-1853) | `tax_details_required_shown`, `tax_details_owner_reminded`, `customer_tax_id_required_shown`, `tax_details_reminder_opened` | yes / yes | covered by the auto table s1S1X1Hq | gap: `tax_details_reminder_opened` lists `portal` as an emitter but the portal never sends it (the reminder is a push). Fix by dropping `portal` from its emitters at the next contract bump |
| Quotes (QUOTES, MUT-1975) | `document_issued.quote_*`, `valid_days` | yes / yes | existing issue-a-document funnels | ok |
| Terminology (MUT-2025) | none (strings only) | n.a. | n.a. | ok |
| Income opens on Documents (MUT-2073, branch) | none new on the branch (version bump only) | n.a. | n.a. | note below |
| Category setup (CATEGORY_SETUP, MUT-2136/2138/2150, phone 2203/2204/2205; branches) | `categories_review_shown/completed/skipped`, `category_created`, `category_offer_applied`, `expense_client_switch_toggled` | **not on main yet**. Portal 2138 emits only `category_created`; the review and offer events have no portal emitter on 2136/2138. Phone 2203-2205 reference the events | no insight yet: build it after the merge (below) | **gap, owners below** |
| Malafat sign-in and delegation (MALAFAT_SIGN_IN, MALAFAT_DELEGATION) | existing Malafat events | unchanged | existing | ok |

## Contract and phone copy

- `scripts/__tests__/analytics-taxonomy.test.ts` and `analytics-lint.test.ts`: 149 passed (main, 2.196.0).
- Phone copy: `analytics_contract.dart` `contractVersion = '2.196.0'` matches `main`.
- **Update (orchestrator, 2026-12-18):** MUT-2073 merged at 2.197.0 on `main` (067d74ddf); MUT-2136 and MUT-2138 must re-bump to 2.198.0. Flags decided ON in the next release: ISSUE_FIRST, DOCUMENT_FLOW, DELIVERY_NOTES, LINKED_PAPERS, TAX_DETAILS_REQUIRED, QUOTES, CATEGORY_SETUP (all seven are in the table above); ACCOUNTING_EXPORT stays off (no UI, no events needed).
- **Version collision, for the orchestrator**: `feature/mut-2136-category-groups-templates` and `feature/mut-2138-category-picker` both carry 2.197.0 (6 new events); `feature/mut-2073-income-opens-documents` also says 2.197.0 with no new events; `feature/mut-2150-expenses-header-one-row` still says 2.196.0 and is behind main (lacks `books_check_record_undone`). The first of these to merge keeps 2.197.0; the next must rebase, re-take `events.json`, bump to the next minor, and re-run the taxonomy test and the phone sha fixture. I did not edit these branches.
- `feature/mut-2136`/`2138`: portal emitters missing for `categories_review_*`, `category_offer_applied`, `expense_client_switch_toggled`. Owner: the MUT-2136/2138 builders, before merge (never skip analytics events).

## PostHog (project 304889)

Read first: 10 dashboards, no PostHog feature flags (expected), no saved insight used any of the 32 events added since contract 2.80 for these features. The "all events by area" dashboard (1200003) was built at 2.80.0 and has 155 events missing.

Created (all new; nothing existing was changed or deleted):

- Dashboard **1225328** "MTB3A release flags and features (Dec 2026)", pinned, tags release.
- Insights on it: MxJe1y5L issue first; oXuhWnFZ next step funnel; 23kicJOw chain and documents by type; xqDtqkPF delivery notes; 9vVU8wfj linked papers; aAEcUfaI Business Home; KKl9vDAm Books check funnel; WdgOgpxD default profile and Hide Personal; 39ShOvxI default profile by source; k0B5Xf0L VAT at risk funnel; 1sAbXIeZ phone lists; l68ENKuU suggestions and branding; s1S1X1Hq every event seen, last 90 days (HogQL, lists all events with installs and first seen; replaces hand-maintaining the 1200003 tiles).
- Not done: category setup insights (events not on main); fixing the 15 tiles of 1200003 (replaced by s1S1X1Hq).
- Events are counted per opted-in install, test accounts filtered, with the existing "installs" convention (`math: dau`). No test events were sent.

## Telemetry off in QA and local builds

- Web: `package.json` dev scripts default `SENTRY_ENABLED`/`POSTHOG_ENABLED` to false. `qa/qa.config.mjs` forces both off (`TELEMETRY_OFF`) except three apps that run the dummy `QA_POSTHOG_KEY`/`QA_SENTRY_DSN` through local stubs (`qa/support/posthog.ts`, `sentry.ts`), by design: their specs read what the code would send; nothing leaves the machine.
- Phone: `Makefile` `TELEMETRY_OFF`, `scripts/capture_screenshots.sh` and `qa/qa.config.mjs` pass both as false. ok.

## Fixed in this change

`document_issued.applies_to_type` (contract 2.185.0) is now sent by the portal for a tax invoice issued from a receipt or a transaction invoice (payment request).

## Open gaps

| Gap | Owner |
|---|---|
| Phone `document_issued.applies_to_type` not sent | phone builder (MUT-2168 follow-up) |
| Portal `home_viewed.late_statements` and real `nudges` | MUT-2164 portal builder |
| `tax_details_reminder_opened` lists `portal` but only the phone sends it | next contract bump |
| Category events: portal emitters missing; version 2.197.0 collision; build the category insight after merge | MUT-2136/2138/2073/2150 builders, orchestrator |
| Old dashboards 1200003/1200004 do not carry the new events | superseded by 1225328 |

## Checklist (repeat after every release scope freeze)

1. Boundary: release tags in both repos; list events added to `docs/analytics/events.json` since (`git show <tag>:docs/analytics/events.json`), flags in `server/.env.next-release-flags` and `production.tfvars`.
2. For each ticket's brief, compare promised events with the contract; for each contract event, check an emitter exists (web `src/`, phone `PhoneEvent.<camel>`, server `server/src`).
3. Contract: taxonomy and lint tests pass; phone `contractVersion` equals the contract; open branches do not collide on the version.
4. PostHog (`switch` to 304889 or pass `project_id`): each feature has an insight on the release dashboard; no insight uses a renamed or removed event (query `system.insights`); `s1S1X1Hq` lists every new event after the release.
5. QA and local configs send nothing (see above).
6. Write `docs/operations/analytics-audit-<date>.md`; file gaps with owners.
