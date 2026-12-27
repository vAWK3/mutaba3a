# MUT-2571: MTB3A serves Barmajiyat's billing engine

Status: built (2026-12-25), off until `BILLING_ENGINE`. Contract: barmajiyat-platform `services/billing/engine.openapi.yaml` 0.10.0 (since 2026-12-27; ADR-784 d6 and d12 to d14), `src/engine/conformance.ts`,
`catalog/catalog.json`, `docs/bar-123/plan.md` §3 and §4.2.

## What it is
The door (`services/billing`) asks MTB3A who pays for an organization, what is on, and what was charged. MTB3A keeps the
ledger and the schedule; Stripe only takes the money. Dark unless `BILLING_ENGINE=true`.

## Decisions
1. **Our ledger, not Stripe Subscriptions.** The rules (one charge per organization, line and month; a payer change next
   month; a claim month with the firm; a firm's clients on one document) don't fit a Stripe Subscription, and today's person
   plans, which do, stay there untouched.
2. **The rules are pure** (`billing/engine/ledger.ts`), ported from the platform's reference engine: state in, state out, no
   clock, store or Stripe. Storage loads the part of the state a call needs and writes what changed.
3. **A charge is a row with key `(orgId, line, month)`.** Postgres refuses a second one, whoever pays.
4. **One lock for every engine write** (`pg_advisory_xact_lock`). Writes take milliseconds and there are hundreds of
   organizations, not millions; it removes every lock-order question. Ceiling: about 100 writes a second.
5. **No Stripe call inside a transaction.** Two kinds of payment, one table (`suite_payments`):
   - *A person's step* (add a line, a bigger plan, take over an unpaid month): the rules run once as if the card pays. If
     that charges something, nothing is written but the payment and the step itself; Stripe is asked; then the step runs again
     on the same day and is written with the result. A refused card writes nothing: `409 PAYMENT_FAILED`.
   - *The schedule's document* (the 4th, the day after a trial, a month's count): the charges are written first as `due`, on one
     document per account and day. The collector pays the document from noon (counts arrive on the 4th). A refusal
     makes the charges `open` and starts the retry window: one try a day until the read-only day.
   While a payment is waiting, another write on the same organization or account finishes it first, or answers 503.
6. **After a crash** the payment row is still `pending`. The job asks Stripe again under the same idempotency keys. The
   customer's invoices are always listed first and the payment's own found by its id, because Stripe forgets a key after a day.
7. **A Stripe invoice is one attempt.** Made, checked (its total must equal ours to the agora, else nothing is charged), finalized,
   paid; refused, it is voided. So no Stripe invoice ever has to be edited when a payer changes.
8. **VAT** 18% for an Israeli address, written on each line as our amount, so Stripe never rounds it itself. Elsewhere none, as the contract says (question for Basel).
9. **Covered by a person's plan** is read from today's billing facts, never copied. So today's subscribers keep what they have and
   the engine never charges an app such a plan covers.
10. **MTB3A's own gates** read an organization's `mtb3a.*` line as one more source of a plan (`ORGANIZATION`), only while the engine is on.
11. **The catalog is vendored** with its stamp. `platform/entitlements/catalog.ts` takes the keys other apps' lines grant from it.
12. **Events** go to an outbox in the same transaction, are signed, and are sent at least once with the same id.

## Storage (all new, prefix `suite_`; none of today's tables changes)
accounts, account_managers, manager_invites, people, orgs (rules' state as JSON), payer_requests, charges, documents, payments,
answers (Idempotency-Key), events.

## Not here
Israeli collection (MUT-2183), moving today's subscribers (BAR-152), refunds from our side (made in Stripe's dashboard), pages.

## Test plan
- The vendored conformance suite over HTTP, against Postgres, with a stand-in for Stripe.
- `(orgId, line, month)`: a payer change, a hand-over, a retried write, a replayed count, two calls at once.
- A crash after Stripe took the money and before we wrote it: the next run finishes it, one payment.
- A Stripe timeout: 503, then the same key gives the finished answer.
- Stripe's total differs from ours: nothing is charged and the payment is held for the operator.
- A card saved on the hosted page pays what is open. A page for another account changes nothing.
- Door's key, operator's key, no key; the person's token missing, forged, for another person.
- Switch off: every engine route 404, the job does nothing, `/v1/me` and entitlements exactly as before.
- Event: signature, retry with the same id, order of versions.
