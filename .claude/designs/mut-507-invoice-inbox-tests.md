# MUT-507 test plan, as built (2026-12-05)

Plan: `.claude/designs/mut-507-invoice-inbox.md`. Node 22. Server tests: `cd server && npx vitest run <file>`; the Prisma contracts need `MUTABA3A_TEST_DATABASE_URL`.

## Files and what each proves

| File (under `server/src/`) | Proves |
|---|---|
| `income-invoices/reading/__tests__/read-issued-invoice.test.ts` (33) | Document type, due date, net/VAT/gross, who was billed, QR over OCR, the seller check both ways, in Hebrew, Arabic and English. |
| `income-invoices/__tests__/match.test.ts` (25) | Each document type's candidates; currency and amount mismatch; statement payments offered; linked or documented entries not offered; client resolution. |
| `income-invoices/__tests__/suggest.test.ts` (8) | The store-backed suggestion: bounded reads, documented entries (`documentEntry` fixture), null until read. |
| `income-invoices/reading/__tests__/ai.test.ts` (18) | The AI fallback: trigger, opt-in, plan and cap, metered once, fills only empty fields, never a corrected one, suggestion stored again, off where not enabled. |
| `income-invoices/__tests__/not-in-local-mode.test.ts` (2) | The routes are never in `PORTAL_ROUTES` or the local app; `app.ts` mounts them behind the switch. |
| `__tests__/routes-income-invoices.test.ts` (20) | Uploads and complete, duplicates, scan cap with the gift, who may use it, corrections never overwritten, list and counts, file, discard, cleanup, the job route (OIDC, one item, `phase: 'ai'`, a bad phase 422). |
| `__tests__/routes-income-invoices-approve.test.ts` (21) | Each approve action, daily totals, batches, duplicates, money rules, `ISSUED_HERE` (`HAS_DOCUMENT` is a second-line guard real data doesn't reach: issuing from an entry marks it ISSUED_DOCUMENT first), retries and concurrency, move-to-receipts, MUT-647's routes with the inbox on. |
| `repositories/__tests__/store-contract-income-invoices*.ts` with memory and Prisma runners | The store behaves the same on both: uploads, read claim and sweep, AI claim and sweep, approvals; on Postgres, the partial indexes (`income_invoices_read_pending_idx`, `income_invoices_ai_read_pending_idx`, the number and tax-id indexes) and the narrowed one-live index. |
| `__tests__/route-security.test.ts`, `writability-routes.test.ts`, and the version-pinned route tests | Session-only, writability, route lists, and API 1.304.0-mut507. |

## Acceptance criteria

| Criterion | Where it is proved |
|---|---|
| Who can use it | routes-income-invoices: "who may use the inbox" (Personal, non-owner, accountant, other profile, switch off) |
| Adding, many files, per-item state | routes-income-invoices: "uploading and reading", "the month's scans" |
| What is read; QR wins | read-issued-invoice.test |
| Reading never overwrites | routes-income-invoices: "a person's corrections"; ai.test |
| Seller check, move to Receipts | read-issued-invoice.test; approve scenario 7 |
| Match first | match.test, suggest.test; approve scenario 3 |
| Creating new, credit notes | approve scenarios 1, 2 and "the money rules" |
| Daily total | approve scenarios 5, 5b |
| Client on approval | approve scenario 4 |
| Approve one or many | approve scenario 6, retry and concurrency tests |
| Duplicate guard | approve scenario 6 |
| Discard | routes-income-invoices: "discard and cleanup" |
| Usage and caps | routes-income-invoices: "the month's scans" |
| Server arithmetic | approve: `AMOUNTS_DONT_ADD_UP`, `differenceMinor`, `outstandingMinor` |
| Original stays linked | approve scenarios 1, 2; removing one of two links |
| Audited, OpenAPI | route tests' audit checks; `openapi:check` |
| Signed-out local mode | **Not offered** (decision 3); pinned by not-in-local-mode.test |

## The ticket's 8 QA scenarios

All eight are route tests in `routes-income-invoices-approve.test.ts` ("QA scenarios") except 8: scenario 8 is "a Personal profile is refused" in `routes-income-invoices.test.ts`. 1 tax invoice to Owed; 2 invoice-receipt to Received; 3 attach to the statement payment; 4 unknown client created; 5 three walk-ins, one daily entry; 6 ten approved, one duplicate refused; 7 a bill to you flagged and moved; 8 Personal refused. Recorded video QA comes with MUT-509 and MUT-510.
