# MUT-712: what Malafat needs to know (contract notes; the Malafat repo is not edited from here)

API version 1.217.0-mut712. All changes are additive except the member-role mapping.

## 1. Members sync (`PUT /v1/integration/members`), MAL-1603/MAL-1604
- `role` gains `BOOKKEEPER` (the new Malafat money-only role, MUT-713) → MTB3A BOOKKEEPER.
- **Office admin now maps to SUBMITTER** (it was BOOKKEEPER). Send the full member list on the next sync so existing office admins are re-roled.
- Money by role, enforced by MTB3A for the portal, phone and any delegated Malafat call:

| Malafat role | Owed (needs a matter) | Received payment | Expenses |
| --- | --- | --- | --- |
| Partner | yes | yes | yes |
| Bookkeeper | no | yes | yes |
| Office admin, Associate, Intern | no | no | yes |

## 2. Reading expenses (MUT-717, MAL-1602): ready
- New **optional key scope `expenses:read`**. Re-issue the firm's key with it; `GET /v1/integration` now returns `optionalScopes` and `missingOptionalScopes`. Existing keys keep working without it.
- With it, on the connected firm only: `GET /v1/expenses` (filters `customerId`, `projectId`, `from`, `to`, `currency`, cursor), `GET /v1/expenses/{id}` (with receipts), `GET /v1/expenses/{id}/receipts/{receiptId}/download`, `GET /v1/summaries/expenses` (now also `customerId` and `projectId`; one block per currency, never summed).
- Every expense write with a key is 403; any other profile is 403 `PRINCIPAL_NOT_ACCEPTED`.
- Regenerate the vendored OpenAPI spec from `server/openapi/openapi.yaml`.

## 3. Money written by Malafat (MUT-718, MAL-1604): server ready, switch off
- Owed and Received via `POST /v1/income` already accept the delegated person token (MUT-593); the role table above applies and the refusal is `403 READ_ONLY_PROFILE` with `details.role`. Malafat maps it to a clear message.
- The person token (`delegated`) is now also accepted on: `POST /v1/receivables/{id}/credits`, `POST /v1/receivables/{id}/settle`, `POST /v1/payments/{id}/reverse`, `PATCH /v1/payments/{id}`, `PUT /v1/payments/{id}/client`.
- **Payments and allocations (API 1.228.0-mut718, ADR-368):** `POST /v1/allocations/preview`, `POST /v1/payments`, `POST /v1/payments/{id}/allocations`, `POST /v1/payments/{id}/correct` and `/correct/preview` accept the person token. The payment is `origin integration`, `capturedBy` the person, the audit USER via malafat; a Submitter is 403 with `details.role`. The key still works unchanged.
- **Agreements and retainers (API 1.229.0-mut718, ADR-369, Partner only, confirmed by Basel 2026-11-30):** create, supplement, reduce, correct, cancel, installment trigger, retainer create, change and cancel, and their previews accept the person token; a Bookkeeper may preview but not write; a portal or phone session never can. The audit is USER via malafat.
- **Still key-only:** `PUT /v1/payments/{id}/receipt-number`, `POST /v1/retainers/reconcile`, fee proposals. The switch below catches only `payments:write` routes, so it can be turned on once Malafat moves the payment routes above (MAL-1604); agreements, retainers and installment triggers (`agreements:write`) are not covered by it yet.
- Config `MALAFAT_REFUSE_KEY_MONEY_WRITES=true` makes the server refuse key calls to `payments:write` routes on a firm with synced members: `403 PRINCIPAL_NOT_ACCEPTED`, `details.reason: USE_PERSON_TOKEN`. Default false. Reads are never affected.

## 4. Edit and reverse by role (MAL-1603)
On a Malafat firm a Partner (Owed, Received) and a Bookkeeper (Received) may re-date and reverse a record whichever app made it (`PATCH /v1/income/{id}`, `PATCH /v1/payments/{id}`, `POST /v1/payments/{id}/reverse`, `POST /v1/receivables/{id}/credits`). An invoiced record is closed to every role: a payment with an issued receipt (reverse, re-date, link) and an Owed with an issued invoice (re-date, credit) answer `409 HAS_DOCUMENT` (credit note). Issuing on Malafat firms stays off until MUT-713.

## 5. Clients (MAL-1605): not built
MTB3A shows "Add the client in Malafat" as text. The New client deep link with a return address, and linking unsorted payments after a client is created, need MAL-1605 first. An unsorted Received is `customerId: null`. `PUT /v1/payments/{id}/client` `{customerId}` (If-Match) links it later, to a Malafat-linked client, for a Partner or Bookkeeper (409 ALREADY_LINKED, ALREADY_ALLOCATED, HAS_DOCUMENT; 422 CUSTOMER_NOT_LINKED).

## 6. Binding (MUT-721)
`POST /v1/integration/bind` refuses a typed (Business or Personal) profile: 409 `CONFLICT`, `details.reason: NOT_A_FIRM`. Profiles a person owns were already refused; an existing or reconnecting binding is untouched.
