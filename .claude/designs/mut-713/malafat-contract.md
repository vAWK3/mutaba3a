# MUT-713: what Malafat needs (contract notes; the Malafat repo is not edited from here, mac-2 owns it)

All MTB3A changes are behind `MALAFAT_FIRM_ISSUING` (default off) and additive.

| MAL ticket | Needs MTB3A | What Malafat builds |
| --- | --- | --- |
| MAL-1606 Bookkeeper role | MUT-724 (BOOKKEEPER accepted by `PUT /v1/integration/members`) | the role; send it on member sync; office admin keeps `OFFICE_ADMIN` (MTB3A maps it to SUBMITTER) |
| MAL-1607 Invoicing setup screen | MUT-726 | partner-only section for what the brand pack lacks: tax/company number, dealer type, optional registered name, bank details, defaults, numbering, Tax Authority; read/write through MTB3A with the person token; Malafat stores nothing |
| MAL-1608 Issue documents | MUT-725, MUT-1738 (step-up) | issue actions for Partners and Bookkeepers; register the step-up public key; sign `X-Malafat-Step-Up` per issuing call |
| MAL-1609 Documents on client and matter | MUT-1739 | list by `externalCustomerId` / `externalProjectId`; open short-lived signed PDF links |
| MAL-1670 Push the brand pack | MUT-1740 | on connect and after every brand write, `PUT /v1/integration/brand-pack` with the org key (`firm:write`); logo scaled to ≤ 256 KB PNG |
| MAL-1671 Deep links | MUT-1740 (`links` in the push) | `?tab=…&focus=<field>` on firm branding and the invoicing section, client, matter, add-client; survive sign-in |

## Step-up assertion (MUT-1738)
- Register: `PUT /v1/integration/step-up-key` with the org API key, body `{ jwk }` (EC P-256 public key, `kid`). The previous key stays valid 24 h.
- Each issuing or setup-changing call with the person token adds `X-Malafat-Step-Up: <compact JWS>`; header `{alg: ES256, kid}`; claims `{iss: <oauth clientId>, aud: "mtb3a-issuing", sub: <MTB3A user id of the token>, tid: <Malafat tenant id>, amr: ["otp"|"webauthn"], auth_time, iat, exp, jti}`; `exp - iat ≤ 300 s`; `auth_time` within 12 h; `jti` unique.
- Refusal: 403 with `details.reason: TWO_STEP_REQUIRED`; Malafat shows "Turn on two-step verification" with a link to its own setting.

## Refusal reasons Malafat maps to plain words
`TWO_STEP_REQUIRED`, `ISSUING_SETUP_INCOMPLETE` (+ `details.missing`), `HAS_DOCUMENT` (an invoiced record: credit note only), `ROLE`, `MATTER_REQUIRED`, `PROJECT_CUSTOMER_MISMATCH`.

## Documents (MUT-1739)
`GET /v1/issued-documents` with `externalProjectId=<matter uuid>`, `externalCustomerId=<client uuid>`, `projectId` or `customerId` (they combine; an id MTB3A never linked returns an empty page, not 404), person token, Partners and Bookkeepers (a Submitter is 403 `ROLE`). `GET /v1/issued-documents/{id}/pdf` on that token returns JSON `{url, expiresAt}`: a signed link to a view copy ("copy", no copy recorded) that works 10 minutes. Open it, never store it. The link is a public `GET /v1/document-views/...`, signed with the session pepper; 404 once expired or forged.

## Brand pack (MUT-1740)
`PUT /v1/integration/brand-pack` with the org key and the optional scope `firm:write`:
`{version (Malafat updatedAt, ISO), firmName, address, locales: {ar?, he?, en?: {firmName, address}}, phone, email, website, logo?: {png (base64, ≤ 256 KB), sha256}, signature?: {png, sha256, signatoryName}, stamp?: {png, sha256}, disclaimer, letterheadStyle: "classic"|"modern"|"prestige", links: {brand: "https://<host>/admin/settings/firm-branding?tab={tab}&focus={field}", invoicing: "https://<host>/admin/settings/…?focus={field}"}}`.
An older `version` is ignored (200, `applied: false`). Applies from the next document; issued documents never change. Details: `.claude/designs/mut-713/malafat-brand-pack.md`.
