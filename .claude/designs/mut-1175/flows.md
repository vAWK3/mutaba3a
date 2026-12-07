# MUT-1175 flows: what the caller (Sondok, later any partner app) sends and gets back

These five pieces have no new MTB3A screen. What the caller sees is the API. The portal and the phone only get
labels for values they already show (the walk-in buyer, Card). Planner: epic-ops planner, 2026-12-05.

Ticket keys: walk-in **MUT-1177**, card **MUT-1273** (phone label MUT-1276), day close **MUT-1274**, pilot allowance
**MUT-1275**, consent **MUT-1184**. The plan comment on each ticket is the authority; this file is the overview.

## The sale, end to end

```
Sondok checkout                         MTB3A
───────────────                         ─────
cashier taps Pay (cash / card)
  POST /v1/issued-documents             compose → number → allocation (only 320 ≥ threshold with a buyer VAT number)
  Idempotency-Key: <sale id>            → Owed + Received on the profile's hidden walk-in client (320)
  { docType: TAX_INVOICE_RECEIPT,         or Received with no client (400)
    walkIn: { phone?, name?, taxId? },  ← 201 IssuedDocument { customerId: null, customer: { walkIn: true, … },
    payment: { method: CARD,                      paymentDetails: { method: CARD, card: { last4, … } } }
      card: { last4, dealType } },      network lost → same key again → the same document (never a second)
    lines: [...] }
customer wants it on WhatsApp
  POST /v1/issued-documents/{id}/pdf    no GIVEN consent for that phone and none inline → 409 DIGITAL_CONSENT_REQUIRED
  { channel: SEND,                      inline consent → recorded (append-only) with the copy, in one transaction
    recipient: { phone },               ← 200 PDF (the signed original the first time)
    consent: { method: ELECTRONIC,
      wordingVersion: "sondok-ar-1",
      source: SONDOK } }
Sondok sends the PDF itself (WhatsApp, SMS or email)
end of day
  GET  /v1/issuing/day-closes/current   ← X: the same figures, saved nowhere, number null
  POST /v1/issuing/day-closes           ← 201 Z #N: ranges per type, totals per currency and method, cash expected vs counted
  { openingFloat?, countedCash? }       a second close the same business day → 409 DAY_ALREADY_CLOSED
accountant
  GET  /v1/issuing/day-closes?from&to   JSON, or format=csv
```

## Errors the caller must handle

| Status, code / reason | When | What the cashier sees (Sondok's job) |
|---|---|---|
| 422 `FIELD_NOT_ALLOWED_FOR_TYPE`, field `walkIn` | `walkIn` together with `customerId`, or on a 305/330/300 | Not reachable from the checkout |
| 422 `VAT_ID_INVALID`, field `walkIn.taxId` | A bad VAT number | "Check the VAT number" |
| 409 `ALLOCATION_NUMBER_REQUIRED` / `TAX_AUTHORITY_NOT_CONNECTED` | A 320 at or over the threshold with a buyer VAT number, and no automatic allocation | "Issue without the VAT number, or ask the owner" (MUT-1176 question 4) |
| 422 `FIELD_NOT_ALLOWED_FOR_TYPE`, field `payment.card` | Card details with a method other than CARD | Not reachable |
| 409 `DIGITAL_CONSENT_REQUIRED` | SEND to a contact with no live GIVEN consent, and no inline consent | Show the consent ask, then retry with `consent` |
| 409 `DAY_ALREADY_CLOSED` (`number`, `closedAt`) | A second close the same business day | "Today is already closed (Z #N)" |
| 409 `PLAN_LIMIT` | Only Starter, or Solo/Business with hard caps, and never a pilot | The pilot allowance keeps pilots out of this |
| 429 `RATE_LIMITED` | Over 300 calls a minute per principal | Retry after `retryAfterSeconds` |

Retries: every write takes an `Idempotency-Key`. The same key with the same body returns the same result. The same
key with a different body returns 409 (the existing rule).

## What the portal and the phone show (labels only, no new screens)

- **Walk-in:** a document, an Owed or a Received with the walk-in buyer shows the walk-in label (copy deck below)
  where a client name would be. It shows the buyer's name, if one was given, on the document only. The walk-in never
  appears in Clients, client pickers, statements or client counts.
- **Card:** wherever the method shows (Received, the document page, the PDF, statements), it reads Card. The portal
  and phone pickers stay cash/bank. Recording a card from MTB3A itself is a follow-up with wireframes.

## Copy deck (pending Basel's copy answer in the inbox)

| Key | ar | he | en |
|---|---|---|---|
| walk-in label | زبون عابر | לקוח מזדמן | Walk-in customer |
| method CARD | بطاقة ائتمان | כרטיס אשראי | Card |
| PDF card line | بطاقة •••• 1234 | כרטיס •••• 1234 | Card •••• 1234 |
| PDF installments | ‎{n} دفعات | ‎{n} תשלומים | {n} installments |

The Hebrew comes from the Tax Authority's own words. The Arabic matches the research glossary (بطاقة ائتمان for אשראי). «زبون عابر» is the walk-in label we recommend over «عميل نقدي» (a card buyer is a walk-in too).
