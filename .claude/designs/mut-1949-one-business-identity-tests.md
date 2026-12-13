# MUT-1949 test plan: one business identity

Companion to `mut-1949-one-business-identity.md`. Tests first (red), per ticket of the split. Node 22. Server tests also run `test:db` where marked; the root suite runs after server changes (root imports server code).

## Server: compose (pure, `server/src/business-identity/__tests__/compose.test.ts`)

| # | Case | Expect |
|---|---|---|
| C1 | COMPANY / NONPROFIT / PARTNERSHIP with `companyNumber` | printed number = company number; dealerType COMPANY / NONPROFIT / LICENSED |
| C2 | LICENSED with sealed ID, no VAT file | printed = unsealed ID |
| C3 | LICENSED with sealed ID and a different VAT file | printed = VAT file |
| C4 | EXEMPT with VAT file only | printed = VAT file |
| C5 | No number for the type | null (no derived number); gap reported |
| C6 | Profile address present / absent | address + city / nulls |
| C7 | Non-IL issuer country | compose returns null (issuer stays owner) |

## Server: one write path and invariant (`business-identity/__tests__/write.test.ts`, memory + `test:db`)

| # | Write path | Expect after |
|---|---|---|
| W1 | Owner `PUT /v1/profiles/{id}/tax-identity` changes number | `issuer_details.vatId` = new number in the same transaction; version +1 |
| W2 | Accountant `PUT /v1/clients/{id}/tax-identity` changes name | issuer `legalName` updated; owner mail as today |
| W3 | `PATCH /v1/profiles/{id}` `address` | issuer `address`/`city` updated |
| W4 | Write that changes nothing derived | issuer untouched (no version bump) |
| W5 | Property test: random sequence of W1–W3 and `PUT /v1/issuer` | after each step `issuer == compose(owners)` |
| W6 | Profile with no issuer row | owner write succeeds; no issuer row created |
| W7 | Personal profile | address PATCH 409 `NOT_BUSINESS`; no identity |
| W8 | Flag off | ADR-474 mirror only (name + type); number and address not mirrored (today) |

## Server: `PUT /v1/issuer` write-through (route tests)

| # | Body (old phone shape) | Expect |
|---|---|---|
| T1 | Same values as owners | 200, nothing written to owners |
| T2 | New `vatId` 51xxxxxxx on a COMPANY | identity `companyNumber` updated; issuer derived |
| T3 | New `vatId` on LICENSED with no sealed ID | sealed as `idNumber` (digest + last 4) |
| T4 | New `vatId` on LICENSED whose ID differs | `vatFileNumber` set; ID kept |
| T5 | `vatId` 51… on LICENSED | 422 `FIELD_NOT_FOR_TYPE`, `field: vatId`; nothing written |
| T6 | Bad check digit | 422 `VAT_ID_INVALID` (today's code) |
| T7 | New `address`/`city` | profile address updated (country = issuer country, postal code kept) |
| T8 | `dealerType: LICENSED` on a PARTNERSHIP | stays PARTNERSHIP |
| T9 | Body with contacts only, no If-Match, identity complete | row created from owners |
| T10 | Same, identity without number | 409 `ISSUING_SETUP_INCOMPLETE`, `missing` has `TAX_IDENTITY`, `taxIdentityFields` |
| T11 | Malafat-managed firm | brand fields still refused unless unchanged (`assertBrandUnchanged`); overlay on read |
| T12 | Flag off, contacts-only body | 422 as today (fields required) |
| T13 | Stale If-Match | 409 `VERSION_MISMATCH` |
| T14 | Log capture | no ID number in logs, audit metadata (field names only), Sentry |

## Server: second step (security)

| # | Case | Expect |
|---|---|---|
| S1 | Identity PUT changing the number, issuer row exists, no second step | refused like `PUT /v1/issuer` today (`requireTwoFactor`) |
| S2 | Same before invoicing is set up (no issuer row) | allowed (nothing printed yet) |
| S3 | Identity PUT changing only trade name / withholding file | allowed without the second step |
| S4 | Address PATCH with issuer row | second step required |

## Server: setup read

| # | Case | Expect |
|---|---|---|
| R1 | Complete identity + address, no issuer row | `identity.complete = true`; `missing` = `DETAILS` (contacts) + `NUMBERING` |
| R2 | Identity missing number | `missing` has `TAX_IDENTITY` even with `TAX_DETAILS_REQUIRED` off (flag on) |
| R3 | Flag off | response identical to today (snapshot test) |
| R4 | `identity` block never carries a sealed ID for anyone but owners/co-owners | bookkeeper read shows `number.kind` and last 4 only |

## Server: reconcile job (`test:db`)

| # | Case | Expect |
|---|---|---|
| M1 | Owner empty, issuer set | owner filled from issuer |
| M2 | Equal after normalisation | untouched |
| M3 | Differ, docs exist, latest snapshot = issuer | owner takes issuer |
| M4 | Differ, docs exist, latest snapshot = owner | issuer derived from owner |
| M5 | Differ, owner changed by ACCOUNTANT after last doc | counted `review`, untouched |
| M6 | Differ, no docs, identity newer | identity wins |
| M7 | `dryRun=true` | counts only, no writes, no values in answer or logs |
| M8 | Run twice | second run all zeros (idempotent) |
| M9 | Every case | `issued_documents` rows byte-identical before and after |
| M10 | Job token missing / flag off | 404 / 401 as other jobs |

## Server: drift count

| # | Case | Expect |
|---|---|---|
| D1 | A row edited behind the app's back | count 1, Sentry warning with count only |
| D2 | Clean | count 0, no warning |

## Contract

- `openapi:check` clean; additive only (optional request fields, new response block, new PATCH field).
- Phone contract test: today's phone `IssuerDetails.tryFromJson` parses the flag-on `GET /v1/issuer` answer unchanged.

## Portal (with MUT-1948; component + integration, `src/hosted`)

| # | Case | Expect |
|---|---|---|
| P1 | DetailsStep, flag on, identity complete | five done rows, no inputs for them; contacts asked |
| P2 | Missing number | one missing line; Complete opens `BusinessDetailsDrawer`; on save the row turns done without leaving the step |
| P3 | Change on a done row | opens the drawer at the right group |
| P4 | Flag off / signed-out local mode | today's DetailsStep unchanged |
| P5 | Letterhead preview | shows composed name/number/address |
| P6 | Business details address group | save sends `PATCH /v1/profiles` `address`; second step prompt handled |
| P7 | RTL ar/he, 375 px | no horizontal scroll; digits in `<bdi dir="ltr">` |
| P8 | Analytics | `invoicing_identity_shown` once per open; no values in props |

## Phone (`mutaba3a-flutter`, widget + integration)

| # | Case | Expect |
|---|---|---|
| F1 | `_DetailsStep` flag on | done rows + contacts only; `_syncBusinessType` gone |
| F2 | Missing → Business details → back | row done |
| F3 | Flag off | today's form |
| F4 | Business details address save | PATCH profile |

## Release-QA

Scenarios 1–5 of the design §11 as tagged specs (`@portal.invoicing.setup-identity-from-profile` etc.), each passing once; `release-qa lint` clean, new code mapped by `paths`.
