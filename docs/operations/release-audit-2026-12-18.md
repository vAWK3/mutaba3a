# Release audit, 2026-12-18

Scope: everything on local `main` since the last production release, api 0.36.0 (`cdb343ada`, 2026-12-17) and web 0.19.1 in
mini-crm, phone 0.13.0+48 in the Flutter repo, plus the MUT-1402 backlog wave still on epic-ops branches (MUT-2136, 2138,
2150; phone 2203, 2204, 2205). Method: git against the tags, `release-qa lint` in both repos, a catalog-to-spec tag check, the
portal and phone string diffs against the tag, `npm run i18n:glossary`, `npm run i18n:check`, the phone l10n tests. No QA
recording and no full suite was run. Flags are Basel's call; the column "Recommend" is only a recommendation.

## 1. Flags

Wiring = `config.ts`, `variables.tf`, `main.tf`, `production.tfvars`, `.env.next-release-flags`, `/v1/me` features, the clients' read,
`before-release.md`.

| Flag | Wiring | In `production.tfvars` / `.env.next-release-flags` | QA catalog + spec (portal / phone) | Recommend | Why |
|---|---|---|---|---|---|
| `ISSUE_FIRST` (MUT-2151) | complete | both (on) | `issue-first` (spec) / `issuing_issue_first` (flow) | ON | Basel decided; both clients merged; no migration. |
| `DOCUMENT_FLOW` (MUT-2152, 2167, 2168, 2169) | complete | both (on) | `document-flow` (spec, 2 chains manual) / phone chains manual | ON, after its two view migrations | Migrations `…mut2167…` and `…mut2168…` were missing from `before-release.md` (fixed here). Phone chain features are `manual: true`. |
| `DELIVERY_NOTES` (MUT-2143, 2171, 2172, 2199) | complete | both (on) | `delivery-note` (spec) / `issuing_delivery_note` (flow) | ON | Basel decided; migrations `…mut2143…` listed. MUT-2199 (counts toward the documents limit) has no CHANGELOG or TEST_PLAN line. |
| `LINKED_PAPERS` (MUT-2175..2179, 2200, 2201) | config, variables, main.tf, `/v1/me`, both clients; **not** in `production.tfvars.example` | neither (off) | portal `linked-papers` (spec, 1 manual) / phone: 1 flow, **5 of 6 features `manual: true`** | ON only after the portal specs pass in the QA pass | Both clients are merged; migration `…mut2176_issued_papers` is additive. Not flag-gated: OTHER / DELIVERY_NOTE / ORDER files no longer clear Needs receipt (live from the API release). |
| `CATEGORY_SETUP` (MUT-2136, branch only) | config, variables, main.tf on the branch; **missing**: `.env.next-release-flags`, `production.tfvars` line, `production.tfvars.example` | neither | no `qa/` change on the 2136 branch (the portal picker, MUT-2138, carries `categories.yaml` + spec) | ON (Basel) | Apply `20261218120000_mut2136_category_groups_review` first (documented on the branch). Shows nothing until MUT-2138 / 2203-2205 ship. |
| `ACCOUNTING_EXPORT` | complete | neither (off) | n/a | OFF | `before-release.md`: stays off until portal MUT-1166 is QA'd. |
| `TAX_DETAILS_REQUIRED` | complete | neither (off) | n/a | OFF | Needs the phone build with MUT-1857/1858 live and the reminder mail copy approved. |
| `QUOTES` | complete | neither (off) | `quotes` specs exist | OFF | Quotes release order (phone live in both stores, minimum build raised) is not met. |
| `PROJECTS_V2` | complete | neither (off) | n/a | OFF | Epic MUT-1462 postponed. |
| `DEVICE_SIGNUP_CAPTCHA` | complete | neither (off) | n/a | OFF | Minimum phone build still below 0.5.1. |
| `DOCUMENT_SMS` | complete (`sms.tf`) | neither (off) | n/a | OFF | Needs SMS provider secrets; tfvars comment keeps it off. |

Already on in `production.tfvars` and not new: `business_home`, `business_terms`, `books_reconcile_enabled`, `vat_at_risk_enabled`,
`one_business_identity`, `malafat_sign_in`, `malafat_delegation` (consistent with their `before-release.md` items).
`bill_search` (MUT-2014) has no flag: it rides `SECTION_TOOLS` (on), and `before-release.md` has no line saying the API must go
out before the phone build that uses it.

## 2. Gaps by ticket (D = done, G = gap, F = fixed on the audit branches)

| Ticket / area | Finding | Status | Owner |
|---|---|---|---|
| MUT-2167, 2168 | Migrations (view-only) not in `before-release.md` | F | audit branch |
| MUT-2151 text | `before-release.md` said DOCUMENT_FLOW stays off | F | audit branch |
| MUT-2091 / 2206 / 2207 / 2089 / 2093 (Books check) | Strings changed Dismiss→Ignore, Dismissed→Ignored; `books-check.spec.ts` and its yaml still asserted the old words (4 assertions) | F | audit branch |
| MUT-2089 / 2091 / 2093 / 2206 / 2207 | **8 catalog features have no spec**: `books-check.gone-record, same-number-amounts, open-record, delete-record, remove-from-group, read-only-records, record-address, undo-record` | G | epic MUT-2086 builder |
| MUT-2153 | `ExpenseDocumentMark.tsx` unmapped in the portal catalog (add it to `expenses.yaml` feature `document-first` paths; left alone because the MUT-2150 branch edits that file and conflicts) | G | epic-ops, MUT-2150 |
| MUT-2164 / 2170 / 2120 phone | `statement_day_picker.dart`, `statement_day_actions.dart`, `issue_refusal_lines.dart`, `setting_info.dart` unmapped | F | audit branch (phone) |
| Phone catalog text | «Ways to record» (now «Ways to log»), «Dismissed» (now «Ignored») in 3 yaml files | F | audit branch (phone) |
| MUT-2179 / 2201 phone | 5 of 6 `linked-papers` features and the DOCUMENT_FLOW chain features `manual: true`; reasons are fixture limits, not impossibility | G | phone builders |
| MUT-2013 / 2014 (server) | No CHANGELOG, TEST_PLAN, COMPONENT_REGISTRY, DECISIONS line; no `before-release.md` line (server before phone) | G | epic MUT-1986 |
| MUT-2092, 2188, 2199, 2153, 2157, 2180, 2200 | No CHANGELOG and/or TEST_PLAN entry (2085, 2086 epics: no TEST_PLAN line) | G | per ticket |
| MUT-2136 (branch) | No `.env.next-release-flags` line, no tfvars example line, no CHANGELOG, TEST_PLAN or COMPONENT_REGISTRY entry, no `qa/` change | G | epic-ops, MUT-1402 |
| MUT-2138 (branch) | Has catalog, spec, CHANGELOG, DECISIONS, glossary, en/ar/he | D | |
| MUT-2150 (branch) | Has catalog + `expenses-header.spec.ts`; no CHANGELOG line | G | epic-ops |
| MUT-2203 / 2204 / 2205 (phone branches) | Catalog yaml changed, arb en/ar/he changed, **no flow files** (`integration_test/qa`) | G | epic-ops |
| MUT-2073 | Branch is a wireframe only (docs); nothing to audit yet | n/a | |
| MUT-2120 / 2121..2127 / 2134 | Flags: none. Catalog + spec/flow, migration line, tests present | D | |
| MUT-2132 / 2133 | Catalog + spec + flow present; QA not run (merged without QA) | D | QA pass |
| MUT-1986 (2013 / 2014 phone) | Flows added | D | |
| MUT-1883, 2025, 2031 | CHANGELOG / TEST_PLAN / DECISIONS present | D | |

Catalog gaps older than this release (not new, listed for completeness): 33 portal-side features with no spec tag
(`local-mode.*` 13, `income.*` 3, `expenses.*` 3, `direction.drawer-phone-*` 3, `carry-over` 2, others); run
`node` coverage check in the audit notes to list them.

## 3. Strings

- `npm run i18n:check`: every key used exists and every key is used.
- Portal diff since the tag: 148 ar / 144 en / 145 he keys added, 51 / 19 / 13 changed. en and he match; the 4 ar-only keys are
  Arabic plural forms. Glossary rows exist for delivery note, linked documents, link a document, unlink, hide / show personal,
  logging starts in.
- `npm run i18n:glossary` exits 0 with 1931 advisory reports (baseline); 35 touch added or changed keys. Reading them: most are the
  personal-profile word «مستلم / Received» where a business profile says «محصَّل / Collected», which the glossary keeps for personal
  profiles (MUT-2031); `home.statements.late` («Late», en) and `home.add.incomeWhy` (ar «تحويل») are the only ones to look at, and
  Basel approved the Home lane copy on 2026-12-17 (MUT-2092). Nothing was changed.
- Phone: 171 en keys added, 16 changed; ar and he carry every key (parity test); the phone l10n tests (`test/presentation/l10n`)
  pass. Old strings are not asserted in phone tests (they go through l10n keys).
- Arabic in this scope stays draft until Basel approves, except what `before-release.md` and the memory notes record as approved.

## 4. Fixes made on the audit branches

mini-crm `audit/release-2026-12-18`: `books-check.spec.ts` + `books-check.yaml` (Ignored), `before-release.md` (MUT-2167/2168 item, stale line), this file. Phone `audit/release-2026-12-18`: `home.yaml`, `profiles.yaml`,
`issuing.yaml` (paths), `home.yaml`, `profiles.yaml`, `receipts.yaml` (words). `release-qa lint` after: portal unmapped 27 (unchanged),
phone 17→13, no errors.
