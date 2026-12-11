# MUT-713: what Malafat needs (contract notes; the Malafat repo is not edited from here, mac-2 owns it)

All MTB3A changes are behind `MALAFAT_FIRM_ISSUING` (default off) and additive.

| MAL ticket | Needs MTB3A | What Malafat builds |
| --- | --- | --- |
| MAL-1606 Bookkeeper role | MUT-724 (BOOKKEEPER accepted by `PUT /v1/integration/members`) | the role; send it on member sync; office admin keeps `OFFICE_ADMIN` (MTB3A maps it to SUBMITTER) |
| MAL-1607 Invoicing setup screen | MUT-726 | partner-only section; read/write through MTB3A's issuer, numbering, logo and Tax Authority routes with the person token; Malafat stores nothing |
| MAL-1608 Issue documents | MUT-725, MUT-1738 (step-up) | issue actions for Partners and Bookkeepers; register the step-up public key; sign `X-Malafat-Step-Up` per issuing call |
| MAL-1609 Documents on client and matter | MUT-1739 | list by `externalCustomerId` / `externalProjectId`; open short-lived signed PDF links |
| MAL-1670 Push firm details | MUT-1740 | on firm-details save, `PUT /v1/integration/firm-details` with the org key (`firm:write`) |
| MAL-1671 Deep links | none (MUT-727/728 use them) | stable URLs for the invoicing setup, a client, a matter and add-client, built from the tenant host and Malafat uuids |

## Step-up assertion (MUT-1738)
- Register: `PUT /v1/integration/step-up-key` with the org API key, body `{ jwk }` (EC P-256 public key, `kid`). The previous key stays valid 24 h.
- Each issuing or setup-changing call with the person token adds `X-Malafat-Step-Up: <compact JWS>`; header `{alg: ES256, kid}`; claims `{iss: <oauth clientId>, aud: "mtb3a-issuing", sub: <MTB3A user id of the token>, tid: <Malafat tenant id>, amr: ["otp"|"webauthn"], auth_time, iat, exp, jti}`; `exp - iat ≤ 300 s`; `auth_time` within 12 h; `jti` unique.
- Refusal: 403 with `details.reason: TWO_STEP_REQUIRED`; Malafat shows "Turn on two-step verification" with a link to its own setting.

## Refusal reasons Malafat maps to plain words
`TWO_STEP_REQUIRED`, `ISSUING_SETUP_INCOMPLETE` (+ `details.missing`), `HAS_DOCUMENT` (an invoiced record: credit note only), `ROLE`, `MATTER_REQUIRED`, `PROJECT_CUSTOMER_MISMATCH`.

## Documents (MUT-1739)
`GET /v1/issued-documents?externalProjectId=<matter uuid>` (or `externalCustomerId`, `projectId`, `customerId`), person token, Partners and Bookkeepers. `GET /v1/issued-documents/{id}/pdf` returns a signed link valid 10 minutes; open it, never store it.

## Firm details (MUT-1740)
`PUT /v1/integration/firm-details` `{legalName, vatId, dealerType: "LICENSED"|"EXEMPT"|"COMPANY"|"NONPROFIT", address, city, phone, email}` with the org key and the optional scope `firm:write`. Applies from the next document; issued documents never change.
