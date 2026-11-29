# MUT-718 follow-up: payments and allocations through the person token

Status: written 2026-11-29 under Basel's go-ahead for this follow-up ("Start the person-token follow-up for payments and allocations"). Builds on ADR-367 (MUT-712) and MUT-593 (delegated token).

## Problem
Malafat records payments and allocates them with the firm-wide key (`POST /v1/payments`, `POST /v1/allocations/preview`, `POST /v1/payments/{id}/allocations`, `POST /v1/payments/{id}/correct` and its preview). MTB3A can't tell who acted and can't apply the role table, so `MALAFAT_REFUSE_KEY_MONEY_WRITES` must stay off (MAL-1604).

## Scope (in)
The six routes above accept the delegated person token as well as the key. Out: agreements, retainers, fee proposals (Malafat-only domains, a separate ticket); `PUT /v1/payments/{id}/receipt-number` (an integration label, key only).

## Rules
- A person acts only through `delegated` (Malafat as the person), only on a Malafat firm, and only where the role allows received money (Partner, Bookkeeper). The scope check already refuses the rest (`READ_ONLY_PROFILE`, `details.role`); no new role table.
- The payment is `origin INTEGRATION` (made in Malafat, as today) with `createdByUserId` = the person, so the audit and the payment name them. A key call is unchanged (`createdByUserId` null).
- Lazy posting of due items runs as SYSTEM for a person, as for a session read; for a key it stays the key.
- Corrections: same guards as the key (`assertCorrectable`, `HAS_DOCUMENT`, refunds), and the original must not be a person's own portal capture (unchanged 422).
- Idempotency, preview tokens and every error stay as they are.

## Contract
`security` gains `{ delegated: [] }` on those routes; descriptions say so. No new fields, so no schema change beyond the published security list. API version bumps.

## Reuse
`actorOf`/`principalActorOf`/`postingActorOf` (middleware), `requireScope`, the delegated test harness.

## QA scenarios
Server contract tests (no portal or phone screen changes; Malafat-side flows are MAL-1604):
1. A Partner previews, records and allocates a payment as themself; the audit says USER via malafat; the payment names them.
2. A Bookkeeper does the same; a Submitter is refused with their role.
3. A Partner corrects a payment through the token; an invoiced one is 409 HAS_DOCUMENT.
4. The key still works exactly as before; with the switch on, only the key is refused.
