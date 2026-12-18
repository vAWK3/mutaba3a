# MUT-1899: MTB3A owns the money of a Malafat-synced profile; the invoice import is smart from day one

Status: DRAFT for Basel's approval (2026-12-18). Decision: ADR-662. Deadline: slice 1 in the 2026-12-22 API + web release; slice 2 after 2027-01-14 unless noted.
Jira: MUT-1899 (this), MUT-2210 (inbox gaps), MUT-1894 (the general version), MUT-2246 (accountant questions). First profile: "Sader Law Firm" (sader@basel.ps).

## 1. Problem

Sader Law Firm is connected to Malafat by an operator token and is Malafat-synced (`organizations.memberSyncAt` set, integration CONNECTED). The server treats it as Malafat's ledger:

- `profileWriterOf` (`server/src/auth/writability.ts:322`) answers `MALAFAT`, so sessions are read-only on customers, projects, agreements and payments (the `payments` row also covers `/v1/income-invoices*`), and an Owed needs a matter (`incomeCaptureRulesFor`, `income/compose.ts:41`).
- `isMalafatFirm` (`personal-profile.ts:75`) makes the inbox gate refuse it (`income-invoices/gate.ts:12`), and branches in `expenses/writable-profiles.ts`, `bank-statements/context.ts`, `routes/bank-statements.ts`, `mcp/context.ts` and others.

Basel needs to import the firm's 2026 invoices, record its expenses and confirm its statements here by 2027-01-14. None of that can be written on this profile today.

## 2. Decisions it builds on (ADR-662)

One tax entity owned by MTB3A; add-ons add roles and dynamic fields; matters stay Malafat's with a General matter per client; MTB3A is the customer source and Malafat reads it; "No tax ID" flag; a per-profile switch "MTB3A owns the money"; existing Sader clients on hold.

## 3. Scope

### Slice 1: the switch and the import (ships 2026-12-22)

1. **Switch.** `Integration.moneyOwnerMtb3aAt DateTime?` and `moneyOwnerMtb3aBy`, additive migration. Set and cleared only by an operator action, audited (`integration.money_owner_changed`), the same pattern as `delegationEnabledAt` / `setDelegation`. Null = today's behaviour. Sader is switched on by the operator after the deploy (an item in `docs/operations/before-release.md`).
2. **Writer of record.** `profileWriterOf` returns `null` when the integration is CONNECTED and the switch is set. Everything keyed on `writerOfRecord` then behaves as on an ordinary Business with no code change: scopes (`sessionScopesFor`), the writability matrix, `incomeCaptureRulesFor` (no matter needed, any customer), the payments, receivables and customers routes.
3. **Money guards that read `isMalafatFirm`.** One new helper, `malafatBlocksMoney(organization, integration)`, true only when the profile is Malafat-synced and the switch is off. The money guards use it: the inbox gate (`income-invoices/gate.ts`), `expenses/writable-profiles.ts`, `bank-statements/context.ts`, `routes/bank-statements.ts`, `mcp/context.ts`. The guards about people stay on `isMalafatFirm`: `routes/members.ts`, `owner-invites.ts`, `co-owners`, `firm.ts`. Members stay read-only and synced. Issuing (`issuing/managed-by.ts`, `invoicing-on.ts`) is out of slice 1: Sader issues elsewhere for now.
4. **Per-record protection for Malafat-sourced customers (the hold).** On a switched profile, a customer or matter that has a Malafat `ExternalReference` stays read-only for sessions, with one reason (`MALAFAT_SOURCED`). Everything else is editable. This is what keeps ADR-662 decision 8: Malafat's next push cannot silently overwrite an edit. Tax ID on such a customer is fixed in Malafat (it pushes) until the hold lifts.
5. **The import never creates a customer on a switched profile that has Malafat-sourced customers** (decision 8). The row's customer cell links by tax ID, then exact name, to an existing customer; otherwise it asks (pick one, or leave the row without a client). New customers are created by import only after the hold lifts (slice 2).
6. **Smart matching, unchanged but verified on this profile.** `income-invoices/match.ts`: document number, then customer + amount + date window (±14 days); candidates include Malafat-sourced Owed and Received. A match proposes Link/Settle and writes nothing to the Malafat-sourced entry except the attached file; a duplicate number is flagged and skipped by default. MUT-2210 adds the draft flag and the "copy true to original" duplicate.
7. **"No tax ID" flag.** A derived flag on a customer with no tax ID (a foreign client with a free-text number counts as having one). It shows in the review table's customer cell and in the customer's drawer, and never blocks an import or an Owed. The existing issue-time rule stays (MUT-1853). Wireframes (three alternatives) before any UI code.
8. **Phone.** Out of scope for the 2026 close (Basel works in the portal). The phone's `receivesInvoices` / `managedInMalafat` gate is lifted in slice 2 (MUT-1895).

### Slice 2: matters, customer events, Malafat reading (after 2027-01-14)

- General matter rule and the matter picker on Owed for a Malafat-synced profile (ADR-662 decision 4): preselect when one, choose, or create a new one through Malafat (needs the Malafat partner route).
- `customer.created|updated` events to partners, `GET` of the entity for Malafat's screens, writes through the partner API (decisions 3 and 5). Needs MAL tickets.
- Roles and dynamic fields model (`entity_roles`, `entity_fields`) per add-on.
- Lifting the hold on existing Sader clients, then import creating customers; Malafat sync rethought (the plan decision 8 promises).
- Phone gate (MUT-1895).

## 4. Component diagram

```
operator action ──> Integration.moneyOwnerMtb3aAt
                         │
 request ── authenticate ┴─> profileWriterOf ──> writerOfRecord = null (switch on)
                         │                        │
                         │                        ├─> sessionScopesFor: payments / customers / agreements write
                         │                        └─> incomeCaptureRulesFor: no matter required
                         └─> malafatBlocksMoney(org, integration)
                                 ├─> inbox gate, expenses, bank statements, mcp
 inbox approve ──> match.ts (number → customer+amount+date) ──> link | add | settle | credit | skip
                         └─> customer: tax id → exact name → ask; never create (slice 1)
```

## 5. API contracts and error states

- No new public route in slice 1. `GET /v1/me` already publishes `writerOfRecord` and the `access` map; they change for a switched profile only.
- Operator: one route `{enabled}` behind the operator door, audited, 404 for a non-operator; its path and shape copy the delegation toggle's (to be read and matched at build time, not invented here). OpenAPI minor bump, `openapi:check`, `hosted:types`.
- Refusals: `PROFILE_KIND_NOT_ALLOWED` (`MALAFAT_FIRM`) stays for a switch-off Malafat profile; new `MALAFAT_SOURCED` (409) for an edit of a Malafat-sourced customer or matter on a switched profile; unchanged `READ_ONLY_PROFILE` for members and accountants.
- `customers` list items gain `noTaxId: boolean` (derived, additive).

## 6. Reuse analysis (COMPONENT_REGISTRY, PATTERNS)

- The whole inbox (`income-invoices/*`, `src/hosted/components/invoices/*`) and `match.ts` are reused as is. No new screen.
- `setDelegation` / `delegationEnabledAt` is the pattern for the switch and its audit.
- `writerOfRecord`-keyed code is reused by changing the one derivation, not each caller.
- The "No tax ID" chip reuses the existing chip and the customer cell of `InvoiceSheet`; a new component only if the wireframe picked needs one.

## 7. Impact analysis and risks

- **Blast radius:** every `writerOfRecord` caller changes for a switched profile only. Other Malafat profiles and all non-Malafat profiles are untouched; a test pins that (a golden test over the matrix with the switch off).
- **Malafat overwrite:** a switched profile still receives Malafat's pushes for its Malafat-sourced customers; decision 4 of slice 1 keeps those read-only here.
- **Double counting:** income Malafat already recorded (synced Received, issued-in-Malafat Owed) must match the PDFs, not duplicate. Verified on Basel's real PDFs before the import is used (a check task in QA below).
- **Migration:** one additive column pair; warn the orchestrator before it merges (migration restarts the dev server).
- **Money:** per currency, ADR-004 unchanged. Credit notes through the existing `credit` action, VAT per MUT-1811 pending.
- **Telemetry and privacy:** no amounts, vendors or tax IDs in logs or events.

## 8. i18n

One new string, «No tax ID» (ar / en / he) through `docs/i18n/glossary.md` and the `arabic-copy-pass` skill; draft until Basel approves. Operator switch has no end-user copy. Minimal copy rule applies.

## 9. Cost and infra

None beyond one migration. No new env var: the switch is data, per profile.

## 10. QA scenarios (`qa/features/portal/invoices.yaml`, spec `qa/specs/portal/invoices.spec.ts`)

Each needs a Malafat-synced fixture profile (MUT-1897 makes Malafat flows run on the normal local API; until then route and component tests carry them, and one portal spec seeds the profile directly).

1. **Switch off stays shut.** A Malafat-synced profile, switch off: no Invoices tab, the API answers `PROFILE_KIND_NOT_ALLOWED`.
2. **Switch on opens it.** Operator turns the switch on; Income › Invoices appears; Owed can be added with no matter.
3. **Smart import.** Drop three PDFs: one matches a Malafat-recorded income (row says Link, confirm attaches the file and leaves the entry's amounts and customer unchanged), one is new (Add as Owed, no matter asked), one repeats a document number (flagged duplicate, skipped). Nothing is written before Confirm.
4. **Unknown customer asks, never creates.** A PDF naming no known customer shows the customer cell asking; confirming without one adds the income with no client; no customer is created.
5. **No tax ID.** A customer without a tax ID shows the flag in the table and the drawer; the import still proceeds.
6. **Bulk 50.** Fifty PDFs approve in one action.
7. **Malafat-sourced customer is read-only.** Editing it answers `MALAFAT_SOURCED`; editing an MTB3A-created one works.
8. **Another Malafat profile unchanged.** A second synced profile with the switch off keeps today's read-only behaviour.

`tier: core` for 3 only. `paths` cover `server/src/income-invoices/**`, `auth/writability.ts`, `personal-profile.ts`, `src/hosted/components/invoices/**`.

## 9a. Plan to 2026-12-22 (parallel where files differ)

| Step | Size | Notes |
|---|---|---|
| Migration + operator action + audit | S | one new column pair; warn orchestrator |
| `profileWriterOf` + `malafatBlocksMoney` + guards | M | opus (money correctness); matrix golden test first |
| `MALAFAT_SOURCED` per-record guard | S | customers and projects routes |
| Customer cell: link-or-ask, no create | S | `approve.ts` `clientFor` |
| MUT-2210 draft + copy-true-to-original | S to M | same release |
| "No tax ID": wireframes (3), then chip | S | UI approval first |
| QA specs + one QA pass | M | one recorder per device; local API :8787 single-user |

Parallel: server work and wireframes. Not parallel: heavy suites (2 slots), merges (lock), the migration.

## 11. Open points for Basel

1. The wireframe pick for the "No tax ID" flag (next).
2. Whether the import may create customers on Sader from day one instead of asking (this brief assumes asking, under the hold).
3. Issuing from MTB3A on Sader stays off in slice 1.
