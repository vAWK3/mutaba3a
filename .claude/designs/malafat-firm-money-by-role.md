# MUT-712 / MUT-715: Malafat firm money by role

Status: brief written 2026-11-29 on `claude/mut-712-firm-money-by-role-12385f`. Basel's rules of 2026-11-22 and 2026-11-29 (relayed by the starting session) are the approval to build; ADR-353 is the override log.

## Problem
On a Malafat firm the portal and phone are read-only for money (`writerOfRecord: MALAFAT`, ADR-037), expenses never reach Malafat, and Malafat writes with one firm-wide key so MTB3A can't tell who acts. A partner away from the desk can't record Owed; a bookkeeper can't record a payment.

## Rules
Clients, matters, agreements, retainers, fee proposals: created and edited only in Malafat. Firm name, type, members: only in Malafat, read-only here. Billing stays covered by Malafat. Expense categories of a Malafat firm are editable in MTB3A. Owed and payments writable from Malafat, portal and phone by role. MTB3A stores all money; Malafat shows all of it.

### Role table (the single source: `server/src/auth/money-roles.ts`)
Malafat roles: Partner, **Bookkeeper (new, MUT-713)**, Office admin, Associate, Intern.

| Malafat role | MTB3A role | Owed (needs a matter) | Received payment | Expenses and receipts |
| --- | --- | --- | --- | --- |
| Partner | OWNER | yes | yes | yes |
| Bookkeeper | BOOKKEEPER | no | yes | yes |
| Office admin | SUBMITTER | no | no | yes |
| Associate, Intern | SUBMITTER | no | no | yes |

Office admin moves from BOOKKEEPER to SUBMITTER (MUT-713 note). Malafat re-sends members on its next sync; the server re-roles them (`membershipRoleOf`).

Edit and reverse follow the same row of the record's kind, whichever app made it, and only while no document has been issued for it (credit note otherwise, MUT-709 message).

## Server design
1. **Role reaches the check.** `profileWriter` stays for customers, projects, agreements (always read-only for sessions on a Malafat firm). For the `payments` and `capture` domains on a Malafat firm the session check reads the membership role: `moneyAccessFor(role, domain)`. `sessionScopesFor(writer, role)` and `principalStoreGuard(principal, writer, role)` take the role; no role (accountant) = read.
2. **Per-kind refinement at the route.** Store guard admits `payments` writes to OWNER and BOOKKEEPER. Routes refine: Owed (income kind `owed`, receivable credit/settle of Owed, allocations of Owed) = OWNER only (`READ_ONLY_PROFILE`, details.role). Received payment = OWNER or BOOKKEEPER.
3. **Capture rules.** `incomeCaptureRulesFor('MALAFAT', role)`: `owed` true for OWNER only; `received` true for OWNER and BOOKKEEPER; Received may be saved with no client (unsorted, linked later to a client Malafat has linked); Owed must name a matter (422 `PROJECT_REQUIRED_FOR_OWED`).
4. **`GET /v1/me`** publishes per profile `moneyRules {owed, received, expenses, customerOptional}` so apps never infer.
5. **Origin badge.** Records already carry their origin; the profile read model exposes `madeIn: MTB3A | PHONE | MALAFAT` from origin and client kind.
6. **MUT-717 Malafat reads expenses.** Key scope `expenses:read` becomes a key scope (published; added to `MALAFAT_REQUIRED_SCOPES` as optional, missing shown by `GET /v1/integration`). The `expenses` row apiKey column becomes profile-dependent: `read` on a Malafat-connected organization, `none` elsewhere. Routes: `GET /v1/expenses`, `GET /v1/expenses/{id}` and receipt download, filterable by `customerId` and `projectId`, per currency; the summaries per client and matter gain `costs` per currency. Writes stay refused for keys.
7. **MUT-718 writes as the person.** On a firm with synced members (`memberSyncAt`), a key-authenticated money write (`payments:write`) is refused (`PRINCIPAL_NOT_ACCEPTED`, details.reason `USE_PERSON_TOKEN`) once the switch `MALAFAT_REFUSE_KEY_MONEY_WRITES` is on; the delegated person token (MUT-593) carries the role rules above and the audit names the person. Reads through the key keep working. Rollout: Malafat moves first, then the switch turns on (before-release item).
8. **MUT-721.** `POST /v1/integration/bind` refuses a non-Firm profile (409 CONFLICT, details.reason `NOT_A_FIRM`); dead "own profile connected" branches removed.
9. **Expense categories.** Checked below; closed in this work if the check shows the gap.

## Portal and phone
Income drawer on a Malafat firm: Owed (matter required) and Received by the published `moneyRules`; client field offers "Open in Malafat to add client" (returns to the drawer); Received also offers "Save as unsorted"; unsorted payment linked later from the payment; invoiced records show why closed; origin badge on each money record. Clients, matters, agreements stay read-only. Phone: same in the capture flow, offline captures the server later refuses for role are shown, not lost.

## Malafat repo (not edited)
Contract notes in `.claude/designs/malafat-firm-money-by-role-contract.md`; MAL-1602..1605 comments kept accurate.

## Impact, i18n, cost
No schema migration for roles (membership roles exist; `MalafatRole` gains BOOKKEEPER, stored as text). Copy minimal, Arabic first, English, RTL; the portal's Hebrew follows ADR-354. No new infra.

## QA scenarios (release-qa, portal)
1. Partner on a Malafat firm adds Owed on a matter, then a payment, edits and reverses one.
2. Bookkeeper adds a payment; Owed isn't offered.
3. Associate: neither offered; an expense still saves.
4. Client missing: "Open in Malafat to add client" shown; payment saves unsorted and links later; Owed has no such path.
5. Invoiced payment can't be edited or reversed; the reason is shown.
6. Origin badge shows where a record was made.
7. Firm name, type, members, clients, matters stay read-only; expense categories are editable.
Server contract test: every record made through a session appears in what Malafat reads; expenses and receipts appear to Malafat read-only.
