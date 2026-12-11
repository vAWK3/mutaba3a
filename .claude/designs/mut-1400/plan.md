# MUT-1400 technical plan (epic-ops planner, 2026-12-08)

Base: mac-main 8856184ee (API 1.326.0-mut1244, server 0.29.0). Research `research.md`, shape `shape.md`, UX `ux.md` + `wireframes.html`. ADR-474 (draft in `adr-474-draft.md`, lands in `.claude/DECISIONS.md` with MUT-1406; renumber at merge if taken).

Product answers pending Basel (built with the recommended option, all changeable as data or strings): Hebrew client word (A: לקוח for both), one number label (A), numbering defaults (A: 100s..600s, 700+ free), income-tax track (A: Regular / Small business; Company implied), SMS (A: email now, SMS later). Wireframe pick blocks every UI ticket.

## Build order

```
MUT-1406 server tax identity ──┬─> MUT-1410 server confirm ──┐
                               ├─> MUT-1407 server numbers ──┼─> MUT-1408 portal search ─┐
                               │                              └─> MUT-1412 portal card ───┼─> MUT-1438 phone desk
                               └─> MUT-1409 portal setup ──────────> MUT-1437 phone setup │
MUT-1184 consent (Planned, MUT-566) ─> MUT-1435 server send email ─> MUT-1411 portal customer send ─> MUT-1439 phone customer send
                                                    └─> MUT-1436 server SMS (waits Basel's SMS answer)
```
New tickets created 2026-12-08: MUT-1435 server email send, MUT-1436 server SMS, MUT-1437 phone setup, MUT-1438 phone desk, MUT-1439 phone customer send.

## Flags
- `CLIENT_IDENTITY` (server env, Terraform `client_identity`, default false; dev and QA live API on): off → the new routes 404 before auth, `/v1/clients` rows carry no new fields, setup asks nothing new, the Books check rule is skipped. Portal and phone read it from `/v1/me` `features.clientIdentity`.
- `DOCUMENT_SEND` (default false): the send route and the Send actions.
- SMS: `DOCUMENT_SMS` (default false), its own ticket.

## Data (MUT-1406, migration `2026121x_mut1406_tax_identity`)

`profile_tax_identities` (PK `organizationId` → organizations CASCADE; business profiles only):
- `legalName TEXT NULL`, `tradeName TEXT NULL`
- `businessType DealerTypeV2 NULL`: LICENSED | EXEMPT | COMPANY | PARTNERSHIP | NONPROFIT (new enum value PARTNERSHIP on `DealerType`; issuing and VAT periods map PARTNERSHIP → LICENSED through the pack: `pack.dealer.vatTypeOf`)
- `incomeTaxTrack IncomeTaxTrack NULL`: REGULAR | SMALL_BUSINESS | COMPANY (COMPANY forced when businessType COMPANY; null for NONPROFIT)
- `companyNumber VARCHAR(9) NULL` (check digit, `jurisdictions/il/tax-id.ts normalizeTaxId`)
- `idNumberSealed BYTEA NULL`, `idNumberDigest CHAR(64) NULL`, `idNumberLast4 CHAR(4) NULL` (TokenBox, new key `PROFILE_PII_KEY`, context `mutaba3a/profile-pii/v1`; digest HMAC under the session pepper, context `profile-id`; reuse `payroll/id-number.ts` by extracting `sealedId.ts` with the context as a parameter: DRY with payroll)
- `withholdingFileNumber VARCHAR(9) NULL` (9 digits; a soft warning `WITHHOLDING_FILE_UNUSUAL` when it doesn't start with 9, never a refusal)
- `vatFileNumber VARCHAR(9) NULL` (only when it differs from the ID / company number; check digit)
- `answeredAt`, `answeredByUserId` (SET NULL), `version INT`, `confirmedVersion INT NULL`, `confirmedAt`, `confirmedByUserId` (SET NULL), `changedByAccountantAt`
- Index: `(idNumberDigest)` for the exact ID search; no index on names (desk search is client-side).

Backfill (same migration, SQL): one row per business profile with issuer details: `legalName ← issuer.legalName`, `businessType ← issuer.dealerType`, `companyNumber ← issuer.vatId` when its prefix is 51/52/58 and `vatId` is 9 digits; an individual's vatId (any other prefix) is **not** copied into the sealed ID by SQL (sealing needs the key): a one-off job `POST /jobs/v1/tax-identity/backfill-ids` (token-guarded, idempotent, counts only in logs) seals them. `answeredAt` = issuer `createdAt`. Purge: `PURGE_PROFILE_TABLES` gains the table; `answeredByUserId`, `confirmedByUserId` go in `PURGE_UNKEYED_USER_COLUMNS`.

One source of truth (ADR-474 d2): tax identity owns business type and legal name. `PUT /v1/issuer` and the invoicing setup Details step write both rows in one transaction (store method `taxIdentity.syncFromIssuer`); `vat-periods/run.ts` reads `taxIdentity.businessType ?? issuer.dealerType`. A test pins that both stay equal after every write path.

Accountant-side (MUT-1407): `accountant_client_records` (PK `(accountantUserId, organizationId)`; accountant → users CASCADE, profile → organizations CASCADE): `clientNumber INT NULL`, `notes TEXT NULL` (≤ 2,000), `version`, `updatedAt`; partial unique `(accountantUserId, clientNumber) WHERE clientNumber IS NOT NULL`. `accountant_numbering_ranges` (PK `(accountantUserId, category)`): `start INT`, `end INT`; absent rows fall back to the pack default `pack.clientNumbering.defaults` (`il`: COMPANY 100–199, LICENSED 200–299, EXEMPT 300–399, PARTNERSHIP 400–499, NONPROFIT 500–599, OTHER 600–699). Purged with the accountant (person) and with the profile.

## API (contract bumps per ticket; OpenAPI regenerated, `openapi:check`)

MUT-1406 (owner):
- `GET /v1/profiles/{id}/tax-identity` → `{ legalName, tradeName, businessType, incomeTaxTrack, companyNumber, idNumber: { last4 } | null, withholdingFileNumber, vatFileNumber, answeredAt, confirmation: { state: NONE|CONFIRMED|CHANGED_BY_ACCOUNTANT, at, byName } , version, warnings[] }`. Owners and co-owners see the full ID only via `GET …/tax-identity/id-number` (audited `tax_identity.id_revealed`, no number in metadata).
- `PUT /v1/profiles/{id}/tax-identity` (If-Match version; owners only; 422 `VALIDATION_FAILED` with `details.reason` TAX_ID_INVALID | ID_NUMBER_INVALID | WITHHOLDING_FILE_INVALID | FIELD_NOT_FOR_TYPE). Absent keeps, null clears. Any change after a confirmation resets it (`confirmedVersion` stays, state becomes NONE because `version > confirmedVersion`) and enqueues the accountant notice (MUT-1410).
- `POST /v1/profiles/{id}/tax-identity/later` → stamps `laterAt` (Books check rule R9 reads it).
- `/v1/me` `profiles[].taxIdentityState: MISSING | LATER | ANSWERED` (business profiles only) so setup and the prompt know without another call.
- `CreateProfileRequestSchema` gains optional `taxIdentity: { businessType, incomeTaxTrack? }` (`.strict()` schema extended).
- Audit: `tax_identity.updated` (field names only), `tax_identity.id_revealed`.

MUT-1407 (accountant, session-only under `/v1/clients`, grant check as ADR-343 d1):
- `GET /v1/clients` rows gain `clientNumber`, `identity: { legalName, tradeName, businessType, companyNumber, idLast4, withholdingFileNumber, confirmation }` (null when the flag is off or the book is not readable).
- `PUT /v1/clients/{profileId}/record` `{ clientNumber?, notes? }` (If-Match): 409 `CLIENT_NUMBER_TAKEN` with `details.heldBy` (profileId of the other book).
- `GET /v1/clients/{profileId}/next-number` → `{ category, proposed }` (max in range + 1, or the range start; null when full).
- `GET/PUT /v1/clients/numbering` (the accountant's ranges; overlapping ranges 422 `RANGE_OVERLAP`).
- Proposing on first sight: when a grant turns ACTIVE and the client has a business type, the record is created with the proposed number (inside a retry loop on the unique index, max 3).
- A business-type change does **not** renumber; the desk shows "Number is outside its range" and the card offers the new proposal (AC: keeps the old one until confirmed).

MUT-1410 (accountant):
- `GET /v1/clients/{profileId}/tax-identity` (same shape as the owner's, plus the full ID behind `…/id-number`, audited `tax_identity.id_revealed` with actor ACCOUNTANT).
- `PUT /v1/clients/{profileId}/tax-identity` (If-Match) and `POST /v1/clients/{profileId}/tax-identity/confirm` `{ version }` (409 `TAX_IDENTITY_STALE` when the client edited since). An accountant PUT sets `changedByAccountantAt` and confirms in the same write (the accountant's own correction is confirmed by definition).
- Notices: owner gets `tax-identity-changed` mail (service mail, names the fields changed, no numbers) + an in-app notice; accountant gets a line in the existing daily digest ("2 clients changed their details") and the desk chip "To confirm". Push to the accountant through the existing accountant push path, under MUT-1222 caps.
- Readable only (plan gating `assertClientReadable`, ADR-251); 404 without an ACTIVE grant.
- `GET /v1/clients/tax-identity/pending` count for the desk chip (or folded into the `/v1/clients` row's `confirmation.state`: chosen, no extra route).

MUT-1408 (search):
- Client-side search over `/v1/clients` rows with the shared folder `src/lib/text/searchFold.ts` (Arabic: strip tashkeel and tatweel; أ إ آ ٱ → ا; ة → ه; ى → ي; ؤ → و; ئ → ي; Hebrew: strip niqqud, ך→כ ם→מ ן→נ ף→פ ץ→צ, geresh and gershayim dropped; digits: Arabic-Indic → ASCII, spaces, dashes, dots and slashes dropped, leading zeros ignored for numbers; case folded). Test vectors in `src/lib/text/search-fold.vectors.json`, mirrored by the Flutter folder (MUT-1438) which runs the same JSON.
- A query of 8–9 digits that matches no row calls `GET /v1/clients?idNumber=<digits>` (digest match, rate limit 30/min per person, audited nothing, returns only the accountant's readable books).
- Match reason per row (`name|tradeName|legalName|clientNumber|companyNumber|idLast4|withholdingFile|phone|email`) drives the "matched on" hint.

MUT-1435 (send by email): `POST /v1/issued-documents/{id}/send` `{ channel: EMAIL, to: email, consent?: inline (MUT-1184 shape) , saveToCustomer?: bool }` → records the copy (channel SEND via MUT-1184's copy row), sends `issued-document` mail through Resend with a signed PDF link valid 30 days (no attachment: deliverability and size), reply-to the issuer email. 409 `DIGITAL_CONSENT_REQUIRED` from MUT-1184. Rate limit 60/hour per profile; idempotency key required. Usage kind `document_sent_email` (ADR-281 meter, no cap in v1).

## Clients

- Portal: `src/hosted/data/taxIdentityQueries.ts`, `clientRecordQueries.ts`; components per the chosen wireframe. Telemetry contract: new enum values (`client_search_used.matched_field`, `client_card_opened`, `client_number_set.source`, `tax_identity_answered.at`, `tax_identity_later`, `tax_identity_confirmed.changed`, `document_sent.channel`), minor bump, pinned hash, Flutter copy of the contract.
- Phone: hand-written models mirroring the API version each ticket names; `lib/domain/text/search_fold.dart` running the shared vectors; iPad uses `LayoutBreakpoints` (inspector on `wide`).

## Tests (TDD per ticket; Node 22)
Server: validators (ID, company, withholding, VAT file; vectors incl. leading zeros and dashes), sealing round-trip and no-plaintext-in-logs test, backfill SQL on a fixture DB (`test:db`), sync invariant issuer ↔ tax identity on every write path, accountant route matrix (`accountant-route-matrix.test.ts` gains the new `/v1/clients/*` writes; the profile guard still refuses an accountant credential), numbering concurrency (two proposals race → one wins, the other retries), confirm/reset state machine, purge catalog entries, OpenAPI. Portal: fold vectors, search matching and hint, setup/Later, card states (empty/missing field/no grant), RTL snapshots where the repo has them. Phone: same vectors, widget tests, iPad golden where the repo keeps them.

## Risks and judgements
- **DRY:** one sealed-ID helper for payroll and profiles; one fold for portal, server (`income-invoices/match.ts` and `receipts/extract/normalize.ts` move onto it in a follow-up tech-debt ticket, not here); one tax-id validator (pack).
- **Cost:** no new infra except one Terraform secret (`PROFILE_PII_KEY`) and two flags; Resend volume rises with sends (within plan); SMS cost is its own ticket.
- **Scale:** desk lists stay client-side (≤ a few hundred rows); the ID digest index covers the only server search.
- **Ops (before-release.md):** create `PROFILE_PII_KEY` secret; run the ID backfill job once after the migration; turn `client_identity` on after QA.

## Amendments after the ux-architect review (2026-12-08, on the tickets as comments)
- Only registration fields reset a confirmation (`registrationVersion` vs `confirmedVersion`); trade name and accountant edits never do (MUT-1406, MUT-1410).
- Setup asks only the business type; the income-tax track is set later by the accountant or in settings (Basel's inbox, recommended C).
- No client number at grant activation; proposed when the type is settled on the card (MUT-1407).
- One owner notice per accountant save that changed something (MUT-1410).
- Send tracks delivery through Resend's webhook (MUT-1435 AC 7). Offline: Confirm and Send disabled, never queued. Hebrew COMPANY = חברה.
- Wireframes: https://claude.ai/artifact/6X6vj3dPYdjf6ZG6Cszu6M (A recommended). UI tickets wait for Basel's pick; the moments pass follows it.

## Basel's layout pick (2026-12-08) — supersedes everything above about confirmation
- Desk table looks like design B (identifier columns), read-only; tapping a row opens a drawer with the client's key info and one button to the client's full details, where editing lives.
- **No approve/confirm** anywhere: no confirm route or state, chip, filter, stamp or toast. Data: `fieldChanges` on the tax identity + `identitySeenAt` on the accountant's record → per-field "Changed by the client" (MUT-1406, 1407, 1410). Owner gets one notice per accountant save that changed something.
- Tickets rewritten accordingly; UI tickets moved to Planned with the refined wireframe.

## Basel's inbox answers (2026-12-08 08:25)
1. Hebrew: לקוח for both; the desk stays כרטסות לקוחות. 2. One label "VAT file or company number / رقم المشتغل أو رقم الشركة / מספר עוסק או ח.פ."; separate fields Company number (ח.פ.) and ID number (ת.ז.). 3. Ranges as proposed, editable per accountant, shown at the accountant's first client-books setup. 4. **Income-tax track asked at setup** for licensed/exempt individuals, as its own explained step that must be answered; accountant can set it on Full details, owners in Business details. 5. Email now, SMS later (MUT-1436 Backlog).

Server change needed on top of MUT-1406 (7ea7e2145): (a) `CreateProfileRequestSchema.taxIdentity` accepts optional `incomeTaxTrack` (today `{ businessType }` strict) with the same FIELD_NOT_FOR_TYPE rules; (b) `taxIdentityState` is ANSWERED only when the business type is set and, for LICENSED/EXEMPT, the track is set too (else MISSING), so backfilled dealers get the one-time prompt for the track; (c) the pack exposes the small-business cap and share (`il.incomeTax.smallBusiness: [{ from, capMinor, currency: ILS, taxableShare: 0.7 }]`, dated) and the owner GET returns the current values, so copy never hard-codes ₪122,833 or 70%.
Accountant ranges at setup (Basel): the first time an accountant opens client books with no ranges saved, one row above the table shows the defaults with Edit and Keep (MUT-1412/1438); afterwards You › Account › Client numbers.
Moments pass for the track step: no art (README `state/claude-design/MUT-1400-income-tax-track/`); phone haptic `selectionClick` on pick.
