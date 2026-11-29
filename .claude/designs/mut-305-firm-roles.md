# MUT-305 — Firm roles: owner, bookkeeper and submitter, enforced on every write (server)

**Ticket:** MUT-305 (epic MUT-298, firm-v3). **Parent brief:** `.claude/designs/firm-books.md` §4 (ADR-099 decision 2: D1, D4, D6, O7). **Status:** built on `claude/amazing-chaplygin-821be4` (server only); tests written first, **not run** in the build session (Basel's rule: Opus builds, a Sonnet session verifies).

## 1. Problem and acceptance

A membership is access or no access: every member of a firm can edit and delete everything, read client money and export the whole firm. `Membership.role` (MUT-300) exists but is inert.

Acceptance (ticket + Jira comments 12081, 12097, 12253, 13308):
- [ ] Every expenses, vendors, receipts and bills route refuses a role without access: 403 `ROLE_NOT_PERMITTED` `{ domain, role }` (ADR-099's new code, which the ticket's "READ_ONLY-style" error became).
- [ ] A drift test keeps the role table in `firm-books.md` (between the `firm-role-matrix` markers) and the code identical, cell by cell.
- [ ] Existing single-member profiles, and every profile with firm features off, behave exactly as before.
- [ ] Audit events record the acting member (already true: `actorOf` credits the session's user; a test pins it for a submitter).
- [ ] A submitter sees only their own expenses and receipts, on the profile and in the cross-profile feed, and no firm totals (MUT-596 scenario 4).
- [ ] The records export of a firm is the OWNER's and BOOKKEEPER's, never a SUBMITTER's (comment 12253; R6).
- [ ] `GET /v1/me` `access` comes from the same derivation as the route and store checks (D1).
- [ ] Server tests including `test:db`. Portal and phone hiding are follow-ups (§8).

## 2. Design

### 2.1 One derivation (D1)

```
firmRoleOf(organization, membershipRole)   → OWNER | BOOKKEEPER | SUBMITTER | null
sessionAccessFor(domain, writer, role)     → read-write | read | none        (role null = today's answer)
sessionScopesFor(writer, role)             → scopes                           (requireScope)
principalStoreGuard('session', writer, firm?) → refusals + own-row narrowing (store guard)
hostedProfileFor(...).access               → sessionAccessFor per domain      (/v1/me)
```

`server/src/auth/firm-roles.ts` holds `FIRM_ROLE_MATRIX`, the code twin of the brief's table, and everything derived from it. No route carries its own role list; the two route-level checks (records export, `/v1/members`) read the same table through `roleAllows`.

### 2.2 When roles apply (R1)

`firmRoleOf` returns the membership's role when the organization has firm features on (`firmEnabledAt`) **or** its members are synced from Malafat (`memberSyncAt`, MUT-594); otherwise null, and nothing changes. An accountant (no membership) is null too; their own read-only rules are untouched.

*Why `memberSyncAt`:* MUT-594 syncs roles onto Malafat firms on purpose (PARTNER → OWNER, ASSOCIATE/INTERN/OFFICE_ADMIN → SUBMITTER), and Basel put "an associate sees only their own expenses, no firm totals" on this ticket (comment 13308). A Malafat firm made before MUT-721 may not have `firmEnabledAt`.

### 2.3 Cells

| Cell | Access | Notes |
|---|---|---|
| `as session` | today's session access for the profile (MUT-39/MUT-65) | |
| `read-write` | the session's access, never wider | |
| `read` | read if the session reads, else none | |
| `none` | none | |
| `read-write + approve` | as `read-write`; `expenses:approve` arrives with MUT-307 | |
| `own` | read-write, narrowed to the person's rows | §2.4 |

A role never widens what the profile allows (a Malafat-fed firm's payments stay read for its OWNER; MUT-716 changes that separately).

### 2.4 `own` (O7): repository checks

A SUBMITTER holds `expenses:read` and `expenses:write`, and the store guard narrows and limits them:
- **Reads narrowed in the store** (the `accountantExpenseView` pattern): `expenses.list`, `expenses.totalsByCurrency` (`ExpenseFilter.createdByUserId`), `expenses.getById` (option), `expenseReceipts.list` (`ReceiptLibraryFilter.uploadedByUserId`), `expenseReceipts.getById` and `countByFilingStatus` (scope argument). `countPendingSince` is not narrowed: it is the per-profile upload cap, a limit rather than a view.
- **Writes narrowed in the store:** `expenses.update` and `expenses.softDelete` take a scope; another person's expense reads as not found (404), in Prisma inside the same `updateMany` where clause.
- **Writes allowed at all** (`SUBMITTER_OWN_WRITES`): creating and changing their expenses; uploading, completing, suggesting, filing and deleting their receipts; the vendor a typed name resolves to; the lazy category seed. Every other `{ write: 'expenses' }` method (groups, categories, moves) is refused with `ROLE_NOT_PERMITTED`. A test fails when a new expenses write method is classified in neither list.
- **Receipt writes** go through a route that reads the receipt first (`getById`, narrowed), so another person's receipt is a 404 before any write.
- **Approval** (MUT-307) is not built: "until approved" has no rows to exclude yet.

### 2.5 The cross-profile feed

`GET /v1/entries` reads across memberships. For each profile where the person is a SUBMITTER, `FeedPageRequest.ownExpensesOnly` keeps only their own expenses (no payments, Owed or conversions), in both stores. Other profiles are unchanged. `/v1/summaries/verdict` and the monthly summary already leave out firms a person staffs (ADR-204).

### 2.6 Refusals (R3)

- A scope or store method the **role** removes: 403 `ROLE_NOT_PERMITTED`, `details: { domain, role }`.
- If the profile itself already refuses it (Malafat writer of record), the existing `READ_ONLY_PROFILE` answers, so the person is told about the profile, not their role.
- Another person's row under `own`: 404, the same as a row that doesn't exist.

### 2.7 Records export (R6)

`GET /v1/records-export` and its receipt route: on a profile where roles apply, OWNER and BOOKKEEPER; a SUBMITTER gets 403 `ROLE_NOT_PERMITTED` `{ action: 'records-export', role }`. Elsewhere unchanged (ADR-156).

### 2.8 `/v1/members` (members row)

OWNER read-write, BOOKKEEPER read, SUBMITTER none → 403 `ROLE_NOT_PERMITTED` `{ domain: 'members', role }`. Invites and removal stay MUT-306.

### 2.9 Role changes and the last owner (R7)

ADR-163 (MUT-373 D7) left role changes to MUT-305, and the operator's grant answers `ROLE_CHANGE_NOT_SUPPORTED` until then. Without a way to set a role, a firm that isn't Malafat-synced could never have a SUBMITTER.

- **Store:** `memberships.setRole({ organizationId, userId, role, at, audit })` (operator class), under the organization's row lock. Results: `updated`, `unchanged`, `not_found`, `not_firm` (roles don't apply, §2.2), `managed_in_malafat` (Malafat sets them), `creator` (an owned profile's creator stays OWNER), `last_owner`.
- **Admin:** `PUT /admin/v1/organizations/{organizationId}/members/{userId}/role` `{ role }` → 200 membership; 404; 409 `CONFLICT` with `details.reason` `NOT_FIRM | MANAGED_IN_MALAFAT | PROFILE_CREATOR | LAST_OWNER`. Audited `membership.role_changed` (ADMIN) with `{ from, to }`, same transaction; no row when unchanged.
- The owner's own role change (`PATCH /v1/members/{userId}`) stays MUT-306 and reuses `setRole`.

### 2.10 Two rows added to the brief's table (R2)

Every writability domain must have a role row (a test enforces it), so:
- `integration`: none / none / none (a session never has it).
- `issuing`: as session / as session / none. Basel (2026-11-29): owners and bookkeepers both issue. This overrides MUT-723 decisions 1 and 3 ("only partners issue") for MTB3A's roles; MUT-723's brief must follow it.

## 3. API contract

- New error code `ROLE_NOT_PERMITTED` (403). `details`: `{ domain, role }` or `{ action, role }`.
- `GET /v1/me` profile `access`: role-aware on firms. Values unchanged (`read-write | read | none`); `own` publishes as `read-write`, and the lists the server returns are already narrowed.
- New admin route (§2.9). New audit action `membership.role_changed`.
- API `1.218.0-mut305`. `openapi.yaml` is regenerated by the verifying session (`npm --prefix server run openapi:generate`); this build only bumped the version and the description.

## 4. Reuse

`sessionScopesFor`, `sessionAccessFor`, `principalStoreGuard`, `StoreGuard.narrow` (MUT-559's `accountantExpenseView`), `lockOrganization`, `ownerIdsOf`, `profileOwnerOf`, `isMalafatFirm`. No new middleware (ADR-099 rejected a second source of truth).

## 5. Impact

- Server only. The portal (`src/hosted/local`) runs the same memory store and middleware; signed out every membership is OWNER and firm features are off, so nothing changes there, but the root suite must run.
- Prisma: no migration (the role column exists since MUT-300).
- Malafat: its key is unaffected (roles are a session column). Its delegated calls run the session path, so a delegated associate is a SUBMITTER too.

## 6. i18n, cost, infra

No user-facing strings on the server. No new infrastructure or cost. The portal's "Your role can't …" copy comes with the portal follow-up.

## 7. QA scenarios

1. **Submitter sees only their own expenses** (portal, Malafat firm): Rana (partner) records an expense; Omar (associate) records one; Omar opens Expenses and sees only his. Outcome: one row, his. (Extends MUT-596's `submitter-expense` flow.)
2. **Submitter has no firm totals:** Omar opens the firm's Overview. Outcome: no money figures (the summaries read is refused; the portal's empty state is the portal follow-up's).
3. **Submitter can't take the firm's records:** a submitter's records export is refused; the owner's and the bookkeeper's work.
4. **Owner's firm unchanged:** a single-owner firm's owner adds, edits and deletes an expense and sees every expense, exactly as before.

Scenario 1 is observable on the portal today (the server filters). Scenarios 2–3 need the portal follow-up to show a deliberate state, so they're specced as server route tests here and as Release-QA features with the portal ticket.

## 8. Follow-ups (not in this build)

- Portal and phone hide what the role can't do (DR2: a submitter's nav is Expenses only; DR8 a11y), with QA `roles.submitter-nav`, `members.last-owner`.
- MUT-306: invites, `PATCH /v1/members/{userId}` (reuses `setRole`), removal.
- MUT-307: `expenses:approve`, "own until approved". MUT-312: `close:write`. MUT-308: a `bills` matrix row picks up its role row automatically.
- MUT-716: money writes by role on Malafat firms.

## 9. Decisions

**Decided by Basel, 2026-11-29:** R1 approved (roles apply on Malafat-synced firms). R2: owners and bookkeepers both issue. R6: bookkeepers may export too; submitters can't. R7 approved (operator role route, creator stays OWNER).

## 10. Portal and phone hiding (2026-11-29, Basel: "build the portal and phone hiding for roles")

Design rule DR2 (MUT-299 plan, approved with the brief on 2026-10-19) decides what a submitter sees: **Expenses only, and the profile opens there.** Nothing new is drawn; existing controls are hidden, so no wireframe. An OWNER and a BOOKKEEPER keep everything (§9: a bookkeeper issues and exports).

### 10.1 Server additions (found while mapping the phone)
- `GET /v1/me` `role` is published wherever roles apply (R1), a Malafat-synced firm included; MUT-300 published it only while `firm` was true.
- `GET /v1/me` `income` follows the role: where capture is `none` (a SUBMITTER), `received` and `owed` are false, so the phone, which builds Received / Owed from `income`, offers neither. API `1.220.0-mut305`.

### 10.2 Portal (`src/hosted/data/roleAccess.ts`, read from `/v1/me` `role`)
- The pill: Spent alone (`destinationsFor`).
- `ProfileLayout` sends a submitter from any page their role doesn't have (home, Owed, Receivables, Payments, Clients, Conversions, Documents, Reports, Expense groups) to `/p/:id/expenses` (`mayOpenPath`, `roleLandingPath`), before the page asks the server for anything.
- Expenses tabs: Expenses and Receipts; no Groups.
- Receipt Move is hidden (Gallery and Review); expense Move was already owners-only.
- You › Profiles: no Malafat members list for a submitter. Your data lists only the profiles the person may export.
- `ROLE_NOT_PERMITTED`: the expense drawer and receipt review toast "Your role on this profile can't do this."; any role refusal re-reads `/v1/me`, so a role changed under the page takes effect at once.

### 10.3 Phone (`mutaba3a-flutter`, `HostedProfile.role` and access getters)
- `HostedProfile` parses `role` (`FirmRole`; unknown or absent is none, never a throw, as MUT-787's `AccountRoles`) and gains `isSubmitter`, `canRead(domain)` / `canWrite(domain)` over `access` (an unlisted domain reads as read-write), `showsGroups`, `movesReceipts`, `managesCategories`.
- Hidden for a submitter: Income (the server's `income` is now false), Convert in the currency sheet, Groups (Recent's button, the trip row, Add to group), Manage categories, receipt Move, and New Owed and Record payment on a client screen.
- Already hidden for anyone who doesn't own the profile, a submitter included: To issue, Record payment on Recent, Move expense, Owed corrections (`access.payments`).
- Kept: Recent's summary card (`/v1/summaries/expenses`, which the server narrows to the submitter's own expenses).
- `403 ROLE_NOT_PERMITTED` maps to the existing `readOnlyProfile` kind with reason `ROLE_NOT_PERMITTED` (no new kind, so no exhaustive switch changes): terminal, never retried by the outbox, stored as `readOnlyProfile:ROLE_NOT_PERMITTED` and labelled "Your role on this profile can't do this." (en, ar).

### 10.4 QA scenarios
5. **Portal: a submitter's portal is their Expenses.** Sign in as a firm submitter. Outcome: the pill shows Spent only; opening the profile, Owed or Clients lands on Expenses; Expenses has no Groups tab.
6. **Portal: a bookkeeper keeps everything.** Sign in as a firm bookkeeper. Outcome: all five pill items and home.
7. **Phone: a submitter is offered expenses only.** Open the app as a firm submitter. Outcome: no income to record, no Convert, no Groups on Recent, no Manage categories in Settings.

Specced in `qa/features/portal/firm-roles.yaml` (portal) and the phone's `qa/features/ios/capture.yaml` (`firm-submitter`); none has run (Basel's rule: one Sonnet QA session runs all finished work).

