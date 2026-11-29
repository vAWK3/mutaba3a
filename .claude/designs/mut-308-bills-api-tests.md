# MUT-308 — test plan (bills API)

Brief: `.claude/designs/mut-308-bills-api.md`. ADR-360. Written before the code (TDD); **none of it has been run yet** (the building session ran nothing; a Sonnet session verifies).

## Files

| Layer | File | What it proves |
|---|---|---|
| Pure | `server/src/bills/__tests__/vat-share.test.ts` | D9: a full payment carries all the VAT; two parts add up exactly; many small parts never drift (running-total rounding); a share never exceeds the part or what is left; nonsense input throws |
| Pure | `server/src/bills/__tests__/allocate.test.ts` | B308-4..6: explicit allocations in order; unallocated money refused; over-outstanding with bill and amount; over the payment; unknown / settled / other vendor / other currency / twice; `vendorId` oldest due first; more than owed; nothing open; zero amount |
| Pure | `server/src/bills/__tests__/aging.test.ts` | AC2: bucket edges (due today = not due; 1, 30, 31, 60, 61 days), outstanding not gross, settled bills out, one block per currency sorted, nothing open; payment state and days overdue |
| Store (memory + Postgres) | `server/src/repositories/__tests__/store-contract-bills.ts`, run by `store-memory-bills.test.ts` and `store-prisma-bills.test.ts` | AC1 at the storage layer; posted expense fields and VAT shares; AC3 spend totals; reversal (bill reopens, expense gone, allocation kept, already reversed, not found, paid again exact VAT); refusals write nothing and use no number; oldest-first; client request key; list order, cursor and filters; money lock (B308-11) and stale; delete refused while paid then allowed then no-op; receipt filing, refusals and freeing (D8); vendor never removed; payment list order and filters; audit in the write |
| Routes | `server/src/__tests__/routes-bills.test.ts` | B308-1 NOT_A_FIRM on every route; API key refused; `/v1/me` `access.bills`; create shape with VAT split; validation (DUE_BEFORE_ISSUE, AMOUNT_INVALID, VENDOR_REQUIRED); PATCH lock and VERSION_MISMATCH; DELETE; AC1; AC3 through `/v1/summaries/expenses`; D7 PATCH/DELETE/move 409 POSTED_BY_BILL; oldest-first and every 422; Idempotency-Key retry; ALREADY_REVERSED; AC2 aging through the API and `asOf`; `dueOnOrBefore` and `overdue=true`; D8 receipt filing through the API |

## Changed existing tests

- `route-security.test.ts`: `BILL_OPERATIONS` (session and device sessions only, never a key or delegated token).
- `routes-expenses.test.ts`: `postedBy: null` in the full expense shape.
- API version pins `1.216.0-mut780` → `1.219.0-mut308` (11 files).

## Not covered here

- Month close (`PERIOD_CLOSED`) — MUT-312 (TD-392). Roles — MUT-305 (TD-391). Accountant reads — TD-390.
- Release-QA flows — MUT-309 (portal) and MUT-310 (phone) own the user-visible scenarios listed in the brief §9.
