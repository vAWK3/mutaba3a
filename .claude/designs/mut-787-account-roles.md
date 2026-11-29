# MUT-787: account roles `business` and `accountant` on `/v1/me` (ADR-363)

## Problem
The accountant plan and its copy show for anyone holding a client-book grant or operator desk approval. A business or a private user who once received a grant sees "Accountant plan". Grants are a relationship (someone can read my books); an accountant is a role (this account partners with us to create customers).

## Decision (Basel, 2026-11-28)
Stored flags, not derived. Two nullable timestamps on `User`, following the `operatorAt` pattern:
- `businessAt`: set by the user at the signup choice, or when they create a business profile. Changeable under You.
- `accountantAt`: set by the operator only. Set and cleared together with desk approval (`setApproval`), backfilled from `accountantProvisioningEnabledAt`.

Desk approval (`accountantProvisioningEnabledAt`) keeps its meaning: may create customer accounts. It is not the role.

## Acceptance (MUT-787)
- A grant holder without `accountantAt` never sees the accountant plan offer, its copy, the client-books corner or the desk.
- Creating a business profile sets `businessAt`.
- Operator can clear `accountantAt` without touching grants.
- `/v1/me` carries `user.roles = { business: boolean, accountant: boolean }`.
- Portal and phone read the same flags.

## Design
- Migration `20261128170000_mut787_account_roles`: add `businessAt`, `accountantAt`; backfill `accountantAt = accountantProvisioningEnabledAt` where set. Additive. Rollback: drop both columns.
- Ports: `users` gets `setBusinessRole(userId, at)` and `setAccountantRole(userId, at | null)`. Memory repo mirrors Prisma.
- `buildMe` (server/src/routes/me.ts): `roles` from the two timestamps. No grant reads.
- `setApproval` (server/src/repositories/prisma.ts ~1048 and memory.ts ~1154): also writes `accountantAt` in the same write.
- Portal: `showsClientBooks` (src/hosted/pages/client-books/clientBooksRules.ts) and `AccountantPlanOffer` gate on `roles.accountant` as well as their current checks. Grant reads still work; only the accountant surfaces change.
- Phone (mutaba3a-flutter): `hasClientBooksProvider` and the plan offer gate on `roles.accountant`. Separate follow-up in that repo.

## Added 2026-11-29 (the ticket's remaining scope)
- `POST /v1/profiles` with `type: BUSINESS` and `PATCH /v1/profiles/{id}` to `BUSINESS` call `users.setBusinessRole(user, true, now)`; the first time is kept.
- `PATCH /v1/me/roles` `{ business: boolean }` (strict; session or device session) answers `AccountRoles` `{ business, accountant }`. 422 for `accountant` or an empty body. No audit row.
- Portal: `BusinessRoleSwitchRow` in You › Account ("A business" / «عمل تجاري»), keys `hosted.businessRole.{row,saveFailed}`.
- API 1.223.0-mut787.
- Coordinator 2026-11-29 (from the phone's MUT-789 build): `roles.choiceMade` and `POST /v1/me/signup-choice` `{ choice: "business" | "private" }`, backed by `User.privateChosenAt` (migration `20261129140000_mut787_private_choice`). Redeem with `business: false` records the private choice. Local snapshot 24 → 25.

## QA scenarios
- grant-without-role, accountant-sees-both, approval-cleared (as before).
- business-switch: open You › Account, turn "A business" on, then off; the accountant role and the Client books corner stay.

## Test plan (TDD)
- Server unit: `roles` for each combination (none, business only, accountant only, both); `setApproval` writes `accountantAt`.
- Server route: `/v1/me` has `roles`; a grant-only user gets `accountant: false`.
- Portal unit: `showsClientBooks` false for a grant holder when `roles.accountant` is false.

## Out of scope
Signup UI (MUT-788), phone signup (MUT-789), plan pricing, grant access rules.

## Risks
- Existing grant holders lose the accountant surfaces unless the operator flags them. Intended: the operator flags partners.
- Approvals made before deploy: covered by the backfill. Later approvals write `accountantAt` in the same statement.
