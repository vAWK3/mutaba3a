# MUT-1899 test plan (TDD: write these red first)

Run under Node 22. Server: `npm --prefix server run typecheck|lint|openapi:check|test`; root: `npm run lint|typecheck|test:run|build` (root imports server code). Queue heavy runs with `heavy`.

## Server (route and unit tests)

1. **Writer derivation.** `profileWriterOf`: CONNECTED + switch set → `null`; CONNECTED + switch off → `MALAFAT`; not connected → `null`; DISCONNECTED + switch set → `null`.
2. **Golden matrix.** With the switch off, `sessionScopesFor`, `/v1/me` `access` and `incomeCaptureRulesFor` are identical to today's snapshot for a Malafat profile (no behaviour change for other firms).
3. **Switched profile scopes.** `payments:write`, `customers:write`, `agreements:write` are in the session's scopes; `incomeCaptureRulesFor` returns `owedNeedsMatter: false`, `customer: 'optional'`.
4. **`malafatBlocksMoney`.** True only for synced + switch off. Inbox gate, expenses writable-profiles, bank-statements context and routes, mcp context each: refused when blocked, allowed when switched. `members`, `owner-invites`, `co-owners` still refuse a synced profile either way.
5. **Operator action.** Sets and clears `moneyOwnerMtb3aAt`, audited with actor; 404 for a non-operator; idempotent; an integration of another provider is refused.
6. **`MALAFAT_SOURCED`.** Edit/delete of a customer or project with a Malafat `ExternalReference` on a switched profile → 409; an MTB3A-created one → ok; on a switch-off profile the existing read-only reason is unchanged.
7. **Approve on a switched profile.** `add` Owed with no matter, `add` Received, `settle`, `credit`, `attach`: all write. `attach` to a Malafat-sourced entry adds the file and leaves amount, customer and status unchanged. No customer is created (`clientFor` returns existing or none; a `{name}` request is refused on this profile while the hold lasts).
8. **Matching.** Number match; customer + amount + window match; a Malafat-synced Received and an issued-in-Malafat Owed appear as candidates; a duplicate number is flagged and skipped by default; a PDF is never auto-confirmed.
9. **`noTaxId`.** True for no tax ID, false with a tax ID, false with a foreign free-text number.
10. **Bulk.** 50 approvals in one request succeed, a refused one does not stop the batch.
11. **Not in local mode.** `not-in-local-mode.test.ts` still passes (the inbox is hosted only).

## Portal (component tests)

12. Invoice sheet: customer cell asking state; "No tax ID" chip in the cell and the customer drawer; chip never disables Confirm.
13. `Personal unchanged` and `Income` suites unchanged (ADR-644 pins).
14. Arabic, English, Hebrew: the new string in all three dictionaries; `npm run i18n:glossary` clean.

## QA (release-qa)

The eight scenarios in the brief §10, in `qa/features/portal/invoices.yaml` with specs in `qa/specs/portal/invoices.spec.ts`, each wrapped in `step(...)`. Run once until passing (`release-qa run --attach --only <id>`); `release-qa lint` clean.

## Real-data check (not automated)

Before Basel imports for real: five of the firm's PDFs through a switched staging profile, to see the matches and duplicates against income Malafat already recorded.
