# Operator › Usage › Features (feature adoption)

Status: draft for Basel's approval (CLAUDE.md Phase 1). Tickets: MUT-1255 (the tab) and MUT-1256 (emit the eight events), children of the operator epic MUT-458.
Test plan: `.claude/designs/operator-feature-adoption-tests.md` (written after approval).

## 1. Problem

Basel can see how much of each metered action people do (Operator › Usage, the usage ledger, ADR-281) and, through PostHog, what opted-in people do. Nothing answers "which features does anyone actually use, and which does nobody touch" from server truth:

- The ledger covers 18 metered kinds only (documents, scans, AI reads, exports, MCP calls…). Clients, income, expenses, bills, currency exchange, expense groups, sharing, accountants, payroll and the rest are not metered.
- PostHog is opt-in (ADR-090), so it undercounts, and it is the wrong source for "how many accounts have used X".

### Acceptance criteria
1. Operator › Usage has a **Features** tab: one row per feature with accounts that used it in the period, active accounts in the period, the share, first use ever and last use.
2. A feature with no use in the period is flagged **Unused** and sorts to the top when the filter is on.
3. Period: this month, last 30 days, last 90 days. Plan filter: all, starter, solo, business, firm, freelancer (same plan vocabulary as the People view).
4. Counts are accounts (the payer, `subjectKey`), never people's names, amounts or content. Drilling into a feature lists no individuals (v1).
5. Every feature row says which door the use came through (portal, phone, MCP, Malafat) as counts.
6. CSV export of the same rows (UTF-8 with BOM, like the other usage views).
7. Operator only, step-up as the other usage views. No new telemetry, no policy change.
8. Adding a feature is one registry entry plus its i18n label; the tab needs no other change.

## 2. Proposed solution

**Source: server records, not events.** A registry maps each feature to the existing table and timestamp that prove use.

| Feature (label key) | Source | Door |
|---|---|---|
| Clients | `customers.createdAt` | from audit/`door` where recorded |
| Income | `incomes.createdAt` | |
| Expenses | `expenses.createdAt` | |
| Receipts (scans) | `UsageEvent` kind `SCAN` | ledger |
| Bills | bills table `createdAt` | |
| Currency exchange | conversions table `createdAt` | |
| Expense groups | expense groups `createdAt` | |
| Documents issued | `UsageEvent` `DOCUMENT_ISSUED` | ledger |
| Share links | share links `createdAt` | |
| Accountant access | accountant grants `createdAt` | |
| Co-owners | co-owner invites accepted | |
| Payroll | employees `createdAt`, `EMPLOYEE_DOCUMENT_UPLOADED`, `PAYSLIP_UPLOADED` | ledger |
| Accountant messages | `ACCOUNTANT_MESSAGE` | ledger |
| Email receipts | `EMAIL_RECEIPT` | ledger |
| Exports and downloads | `RECORDS_EXPORTED`, `PERIOD_DOWNLOAD`, `UNIFORM_FILE` | ledger |
| MCP and Malafat | `MCP_TOOL_CALL` | ledger |
| Reminders and daily check-in | the reminder settings rows | |
| Two-step sign-in, passkeys | auth tables | |

Exact table and column names are confirmed against `server/prisma/schema.prisma` when the ticket is built; any feature with no timestamp column gets a ledger kind instead (a new `UsageEvent` kind, metered-only, never capped, as `EMPLOYEE_DOCUMENT_UPLOADED` was).

**Query shape.** One grouped query per feature over the period, returning `COUNT(DISTINCT subjectKey)`, `MIN(ts)` (all time) and `MAX(ts)`. Active accounts = distinct `subjectKey` with any ledger event or any registry feature use in the period. Cached 10 minutes in the response (operator traffic is a handful of requests a day).

```
client_created ─┐
income/expense ─┤  registry (server/src/usage/adoption.ts)
ledger kinds   ─┘      │ per feature: { key, source(), door? }
                       ▼
GET /v1/operator/usage/features?period=&plan=  →  OperatorFeaturesTab (src/hosted/pages/operator)
GET /v1/operator/usage/export.csv?view=features
```

### API contract
`GET /v1/operator/usage/features?period=month|30d|90d&plan=all|starter|solo|business|firm|freelancer`

```json
{ "period": "30d", "activeAccounts": 12,
  "features": [ { "key": "bills", "accounts": 3, "share": 0.25, "firstUsedAt": "2026-10-02", "lastUsedAt": "2026-12-03",
                  "doors": { "PORTAL": 5, "PHONE": 1 } } ] }
```
Errors: 401/403 as the other operator routes; 422 on an unknown period or plan. Added to the OpenAPI document (`openapi:check`) and listed in the route table comment of `operator-usage.ts`.

## 3. Reuse analysis (COMPONENT_REGISTRY, PATTERNS)
- Route file: extend `server/src/routes/operator-usage.ts` (same guard, step-up, CSV helpers `overviewCsv`/`peopleCsv`). New `usage/adoption.ts` beside `usage/reports.ts`.
- Page: a tab inside `OperatorUsagePage.tsx` (296 lines; split the new tab into `OperatorFeaturesTab.tsx` so the page stays small), query hook in `operatorUsageQueries.ts`, labels via the `useFeatureText` pattern (humanised fallback for an unnamed key, MUT-527), month helpers from `operator/usageMonths.ts`.
- No new component beyond the table; the People view's filter chips and table are reused. To confirm in COMPONENT_REGISTRY before building.
- Overlap with the ledger is above 70%, so no second ledger and no new table.

## 4. Impact
- Read-only queries on tables the app already indexes by owner; the features query scans by `createdAt`, so confirm each table has an index on `(createdAt)` or accept a scan at this size, and note any added index in INFRA.md.
- No change to the phone, the website or the wire contract of any existing route.
- Not part of release gating; no env switch.

## 5. i18n and copy
- Keys under `hosted.operator.usage.features.*` in Arabic, English and Hebrew (portal rule, ADR-354). Operator console is Basel-facing but follows the same rule.
- Minimal copy (Basel, 2026-11-26): column headers, the feature name, numbers, dates. No explainer line. The Unused flag is one word.
- Dates use the Levantine month names via `getLocale`.

## 6. Cost
- Compute: a handful of grouped queries per page view, cached. No new infra, no Terraform, no scheduler job.
- Storage: none unless a feature needs a new ledger kind (rows are small, kept 13 months by the prune job).

## 7. Privacy and security
- Account-level counts only, operator-only, behind the existing step-up. No names, amounts or free text leave the server.
- A new ADR records that the operator may see per-feature account counts from server records (extends ADR-281 and the operator console decisions); no change to ADR-090's PostHog promise.
- `docs/admin-panel/06-SECURITY.md` is read before building; the route reuses the operator guard unchanged.

## 8. QA scenarios (release-qa, web)
Catalog: `qa/features/portal/operator-usage.yaml` (add to the existing Usage feature or add `operator-features`, `tier: standard`), `paths`: `server/src/usage/adoption.ts`, `server/src/routes/operator-usage.ts`, `src/hosted/pages/operator/OperatorFeaturesTab.tsx`, `src/hosted/data/operatorUsageQueries.ts`. Spec: `qa/specs/portal/operator-features.spec.ts`, tag `@portal.operator-features.<id>`.

1. **See what is used.** Operator signs in, opens Usage, presses Features. Expect a row per registry feature with accounts, share, first and last use; seeded features show seeded counts.
2. **Spot the unused.** Choose Last 30 days, turn on Unused. Expect only features with zero accounts, each flagged.
3. **Narrow by plan.** Pick Business. Expect counts to drop to business payers only and the active-accounts figure to change.
4. **Export.** Press Export. Expect a CSV whose rows equal the table.
5. **Not for everyone.** A non-operator who opens the route gets the existing refusal.
Seed: a profile per plan with one income, one bill, one conversion and one share link, plus a firm with no usage, so both used and unused rows exist.

## 9. Test plan summary (TDD)
- Unit (server): each registry entry returns distinct accounts, first and last use, respects period and plan; unknown period is 422; empty database returns every feature as unused.
- Contract: OpenAPI check; the CSV equals the JSON rows.
- Component: tab renders rows, Unused filter, plan filter, humanised label fallback, RTL layout in ar and he.
- Release-QA: the five scenarios above, one passing recorded spec before done.

## 10. Decisions (Basel, 2026-12-04)
1. **Active account** = any ledger event or registry feature use in the period. No last-seen column, no new data.
2. **One account** = one payer (`subjectKey`), as in the ledger and plans. A firm with ten profiles counts once.
3. **No drill-down in v1.** Counts only; accounts are found through the existing People view. Named drill-down can be added later behind the account page link.

Status: approved. Next: the test plan (`operator-feature-adoption-tests.md`), then build under MUT-1255.

## 11. Companion work already done or staged
- PostHog dashboards MTB3A feature usage and MTB3A pilot and billing exist (project Mutaba3a). Sentry uptime monitors for the API and the website exist but are disabled until the org has a free uptime seat.
- Contract 2.48.0 (renumbered from 2.36.0 when main reached 2.47.0; eight unmetered-feature events, portal only, before any code sends them) is in `docs/analytics/events.json`; those events stay empty until the portal emits them (MUT-1256: emit with `trackPortal`, one place per drawer, tests per `portalAnalytics.test.ts`).
