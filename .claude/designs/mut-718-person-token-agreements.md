# MUT-718 follow-up: agreements and retainers through the person token

Status: written 2026-11-29 under Basel's go-ahead ("Start the agreements and retainers person-token follow-up"). Extends ADR-367 d5 and ADR-368. **One decision is mine and needs Basel's confirmation: who may write them (below).**

## Problem
Malafat writes agreements and retainers with the firm-wide key, so MTB3A can't tell who acted. Agreements are Malafat-only for the portal and phone (ADR-037 row `agreements`, `writerOfRecord: MALAFAT`, ADR-367 keeps it), so a person token must reach them without opening them to a session.

## Scope (in)
Through the delegated token, as well as the key: `POST /v1/agreements/preview`, `POST /v1/agreements`, `.../{id}/supplements`, `.../{id}/reduce` and `/reduce/preview`, `.../{id}/correct` and `/correct/preview`, `.../{id}/cancel`, `POST /v1/installments/{id}/trigger`, `POST /v1/retainers/preview`, `POST /v1/retainers`, `/v1/retainers/{id}/changes` (+ preview), `/v1/retainers/{id}/cancel` (+ preview).
Out: `POST /v1/retainers/reconcile` (an integration job, key only), fee proposals (their own ticket), clients and matters.

## Who may write (decision to confirm)
**Partner only.** The Bookkeeper is money-only and sees no client files (MUT-713), so no agreements; Office admin, Associate and Intern are Submitters. A fee agreement is a Partner's act, as Owed is. If Basel wants Bookkeepers or Associates on it, `mayWriteAgreements` in `money-roles.ts` is the one place to change. Read access is unchanged (every member reads).

## Mechanism
`sessionAccessFor(domain, writer, firmRole, moneyRole, viaMalafat)`: on a Malafat firm, a session reached **through the delegated token** (`via` set) holds `agreements:write` when `mayWriteAgreements(moneyRole)`; a cookie or device session never does. MUT-305's firm-role matrix then narrows it as before. The store guard gets the same flag, so the agreements store methods follow. `requireScope` stays the one check; no route compares a role.

## Rules
- The audit is `USER` via Malafat for a person (`USER`, the person's id), `API_KEY` for the key; catch-up posting a person's call triggers runs as SYSTEM on the unguarded store, as in ADR-368.
- Previews stay `agreements:read` (every member), so a Bookkeeper may preview but not create.
- Every guard, error and idempotency rule is unchanged; payments side effects (correct needs `payments:write`) need the Partner too, which they hold.

## Contract
`security` gains `{ delegated: [] }` on those routes. No new fields. API version bumps. The route-security rule "delegated only where a session goes" gets the second named exception list (extends `PERSON_ENGINE_OPERATIONS`).

## QA scenarios
Server contract tests only (no screen changes; Malafat-side flows are MAL-1604):
1. A Partner previews and creates an agreement and a retainer as themself; cancels both; the audit is USER via malafat.
2. A Bookkeeper previews but can't create (403, domain agreements, their role).
3. A portal session of the same Partner still can't write an agreement.
4. The key behaves exactly as before.
