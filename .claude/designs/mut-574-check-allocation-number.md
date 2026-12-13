# MUT-574: Check a received allocation number with the Tax Authority, and fill the expense from it

Status: **In Progress 2026-12-13** (server built; UI waits on Basel's wireframe pick) · Epic MUT-566 · absorbs MUT-653 · needs MUT-571 (Done) · production waits on MUT-638 · ADR-552

## Problem

MUT-557 reads the allocation number (מספר הקצאה) off a supplier invoice and keeps it, but can't tell whether it's real, and the person still types the rest of the expense. The Tax Authority's **Invoice Information** service answers an invoice's details for an allocation number. With it, MTB3A can (a) say whether the number belongs to this invoice, and (b) fill the expense from it.

## Acceptance criteria

1. A real sandbox number answers **checked** and fills the expense (supplier VAT number, supplier name when known, date, amount, net, VAT); a wrong one answers **doesn't match** and names the field: `issuer`, `amount`, `vat` or `date`.
2. The service down, the connection ended, or the number unknown answers **couldn't check** (with its reason), never **doesn't match**.
3. A scanned or typed amount that differs from the reported one comes back as a mismatch next to the reported value; the server never overwrites the expense (the check route writes nothing).
4. No call to the Tax Authority runs for a profile that isn't connected (none, expired, or suspended on a plan without the connection): 409 `TAX_AUTHORITY_NOT_CONNECTED`, and MUT-557 stays as it is.
5. Release-QA scenarios (web and phone) for check, fill, mismatch and not connected, each naming its sandbox test user (199999996 or 199999988). Specs run against the fake Tax Authority on the local API (QA never calls a real government service).
6. **Production acceptance (after MUT-638):** allocation number **245024664**, from an invoice Basel issued on 2026-09-02, checked through production answers **checked** with that invoice's details. In the sandbox it is unknown (see "Live sandbox check").

## The Tax Authority's service

Specs: `invoice-information_v1.json` and `_v2.json` (Basel's Downloads, `Invoices/`). The sandbox app is subscribed to **Invoices v1** and **Invoices-information v1** (Basel, 2026-12-13), so v1 is what we call.

| | v1 (we call this) | v2 |
|---|---|---|
| Details | `POST {base}/invoice-information/v1/details` | `POST {base}/invoice-information/v2/details` |
| Body | `Customer_VAT_Number` (req), `Confirmation_Number` (req, full or the 9 rightmost digits), `Vat_Number` (only when the answer asks for it) | snake_case, `vat_number` required |
| Answer | `{Status, Message: [InvoiceDetails]}`; 200 may also say "For correct information please send VAT number" | `{status, message: InvoiceDetails}`; 400 "Cannot retrieve information" |
| Confirmation number | `POST …/confirmationNumber` with the invoice's details → `Confirmation_Number` | same, snake_case |

The client reads both casings and both shapes (array or object), so moving to v2 is a path change. Auth: the profile's own Bearer token (MUT-571), scope `invoices_scope`.

**Who is who.** For an expense, the profile is the **customer** (`Customer_VAT_Number` = the issuer's `vatId` from the invoicing setup) and the supplier is the vendor (`Vat_Number` = the vendor's `registrationNo`). The token is the profile's own consent, so it can only read invoices issued *to* it.

## Our API (server, hosted only)

Both routes answer the same `AllocationCheck`. Neither writes anything. Scope `expenses:write` (the check is part of recording or approving an expense); any member who can write expenses on the profile may check.

### `POST /v1/allocation-numbers/check` (a draft: the drawer, To review, the invoice inbox, a scan)

```jsonc
// request
{
  "allocationNumber": "245024664",          // 9 to 30 digits; separators and direction marks dropped (readAllocationDigits' rule, longer allowed)
  "trigger": "on_demand",                   // on_demand | fill | approve | scan (audit only)
  "expected": {                             // optional: what the person has; absent fields are not compared
    "supplierTaxId": "514713288",
    "occurredOn": "2026-09-02",
    "currency": "ILS",
    "amountMinor": "585000",                // gross, agorot as a string (the API's money convention)
    "netMinor": "500000",
    "vatMinor": "85000"
  }
}
```

### `POST /v1/expenses/{expenseId}/allocation-check` (a saved expense)

No body. `expected` is built from the expense (its vendor's `registrationNo`, date, currency, gross, net, VAT) and its `allocationNumber`. 422 `ALLOCATION_NUMBER_MISSING` when the expense has none.

### Answer `200 AllocationCheck`

```jsonc
{
  "status": "checked" | "mismatch" | "couldnt_check",
  "reason": null | "unknown" | "unavailable" | "reconnect" | "needs_supplier",   // only with couldnt_check
  "mismatches": [ { "field": "issuer" | "amount" | "vat" | "date", "expected": "…", "reported": "…" } ],
  "invoice": null | {                       // the fill payload; null unless found
    "allocationNumber": "245024664",        // the 9 rightmost digits, what the expense stores
    "supplierTaxId": "514713288",
    "supplierName": "…" | null,             // the profile's vendor with that number, else the registry (MUT-642), else null
    "vendorId": "uuid" | null,              // the vendor it matched, so the client links it
    "invoiceType": 305,
    "referenceNumber": "1043",
    "invoiceDate": "2026-09-02",
    "currency": "ILS",
    "amountMinor": "585000", "netMinor": "500000", "vatMinor": "85000"
  }
}
```

Errors: 409 `TAX_AUTHORITY_NOT_CONNECTED` (no call made), 422 `ISSUER_DETAILS_REQUIRED` (no VAT number of our own to send), 422 `ALLOCATION_NUMBER_INVALID`, 404 `TAX_AUTHORITY_OFF` (no connection configured on this server, e.g. the signed-out portal).

### Comparison rules (`compareAllocation`, pure)

- **issuer:** `expected.supplierTaxId` ≠ reported supplier VAT number (both as digits).
- **amount:** `expected.amountMinor` ≠ reported gross, compared only when `expected.currency` is ILS (the Tax Authority reports shekels). A ≤1 agora difference is rounding, not a mismatch.
- **vat:** `expected.vatMinor` ≠ reported VAT, same rule. (`netMinor` is compared only when no gross was given.)
- **date:** `expected.occurredOn` ≠ reported invoice date.
- No mismatches → `checked`.

### Error states, mapped

| Tax Authority says | We answer |
|---|---|
| 200 with details | `checked` or `mismatch` |
| 200 "please send VAT number" | ask again with the supplier's number when we have it; else `couldnt_check` / `needs_supplier` |
| 400 "Cannot retrieve information", 404, 422 | `couldnt_check` / `unknown` |
| 401, 403 | `couldnt_check` / `reconnect` |
| 406, 5xx, timeout, network | `couldnt_check` / `unavailable` |
| profile not connected | 409, nothing sent |

## Reuse

- `HttpTaxAuthorityClient` (MUT-571/572/1321): new methods `invoiceDetails` and `confirmationNumberFor` on the same port, the same `send` and timeout. `FakeTaxAuthority` gains a scripted `details` answer list.
- `accessTokenFor` (refresh under the connection's lock) and `statusOf`; `taxAuthorityPlanOf` (MUT-736: a suspended connection checks nothing).
- `readAllocationDigits` / `ALLOCATION_NUMBER_DIGITS` (MUT-557) for the stored nine digits.
- The issuer's `vatId` (as `vatNumberOf` in the tax routes) for `Customer_VAT_Number`.
- `RegistryLookup` (MUT-642) for a supplier name the profile has no vendor for.
- MUT-1134 (threshold) decides whether a number is *required*; this ticket checks whatever number there is.

## Analytics (contract 2.148.0)

Client events, sent by the portal and phone when the UI ships (no UI in this change):
- `allocation_number_checked` {`result`: checked | mismatch | couldnt_check, `reason`, `trigger`: on_demand | fill | approve | scan, `mismatch_issuer`, `mismatch_amount`, `mismatch_vat`, `mismatch_date` (booleans)}.
- `allocation_number_filled` {`source`: typed | scan, `amount_differed` (boolean)}: the person accepted a fill.
Never the number, a VAT number, a name or an amount. The server writes an audit line per check (`expense.allocation_checked`, metadata: status, reason, fields, trigger) with no number.

## UI (not coded: wireframes first)

Basel's rule: no UI before an approved wireframe; status chips only for problem states. Options in `.claude/designs/mut-574-wireframes/`:
- **A. Inline under the field.** The allocation-number field gets a Fill / Check action; a problem shows one line under the field (doesn't match: the field; couldn't check). Fill shows the reported values next to the typed ones only where they differ.
- **B. Fill sheet.** Fill opens a small confirm panel listing what the Tax Authority reported, differences highlighted, "Use these" / "Keep mine".
- **C. Silent check, problem banner.** No button; the check runs on save/approve, and only a mismatch or couldn't-check shows a banner at the drawer top.
Each shows desktop portal drawer + To review approve + phone field.

## i18n

New keys only with the UI. Server copy: none (codes only). Arabic drafts (for review per `docs/i18n/arabic-copy.md`) live in the wireframes: «تحقّق», «املأ من الرقم», «لا يطابق: المبلغ», «تعذّر التحقق». Hebrew: «בדיקה», «מילוי מהמספר», «לא תואם: הסכום», «לא ניתן היה לבדוק».

## Impact, cost, infra

- No migration: the result isn't stored (a stored result is a follow-up if Basel wants a problem chip on lists).
- One Tax Authority call per check (two when it asks for the supplier's number). No new env vars; the existing `TAX_AUTHORITY_*` config.
- OpenAPI: two routes, three schemas; API minor bump.

## QA scenarios (release-qa, `qa/features/portal/expenses.yaml` once the UI exists)

All against the fake Tax Authority on the local API, which knows these numbers:
1. **check-ok** (199999996): an expense with a known number, Check → no problem line; the drawer stays as it was.
2. **fill** (199999996): type a known number, Fill → supplier, date, amount, net and VAT filled.
3. **mismatch** (199999988): a known number with a different amount → "Doesn't match: amount", the typed amount kept, the reported one shown.
4. **couldnt-check** (199999988): an unknown number → "Couldn't check"; approving still works.
5. **not-connected** (199999996, disconnected): no Check / Fill action; MUT-557's field as before.
Phone: the same five in the Flutter repo's QA, with the scan auto-fill as a sixth.

## Live sandbox check

Recorded in the changelog and on MUT-574 when run (see the ticket comment).

## Out of scope

Storing the check result, list chips, reverse lookups (`/confirmationNumber` is in the client, unused by a route), production switch-on (MUT-638), the phone UI (mutaba3a-flutter).
