# MUT-1321: Send the unified-structure files (INI and BKM) to the Tax Authority through the SHAAM file-upload API

Status: **Brief approved by Basel 2026-12-06; wireframes `.claude/designs/mut-1321-uniform-file-upload-wireframe.html` awaiting his pick (A one card, recommended, or B own card)** · Epic MUT-566 · Highest priority, next after the current release · ADR number reserved at build (next free)

## Problem

The Tax Authority's guide "הנחיות בדבר שידור קובץ במבנה אחיד, תיאור ה-API's" (v1.0, 3.2026, `IncomeTax_software-houses-100326-1.pdf`) makes sending the unified-structure files directly to the Tax Authority a condition of software registration (Instruction 36, Appendix E, section 1.31); the date Basel was given is 2027-01-01. MTB3A builds the files (MUT-569, MUT-1156: `buildUniformFile` returns `ini` and `bkmv` bytes) but only as a downloadable zip. Nothing sends them.

Sandbox only until the Tax Authority announces production (guide §1.6).

## Acceptance criteria

1. A sandbox test user (199999996) gets links, sends INI and BKM (as PDFs of 1 MB or less, the sandbox's limit), and the status reads Uploaded.
2. A file over `x-goog-content-length-range` is refused with the sandbox's 400 and the UI says so.
3. A 406 (no permission for the case number) and a 400 "no requirement for a uniform structure file" each show their own message.
4. A multi-file status where one item failed shows that item's error, never a success.
5. Chunking is exact at 32 MB, 250 MB and 1 GB (unit tests with fake streams).
6. Not connected: no send action and no call to the Tax Authority.
7. Tokens and signed URLs never appear in logs, Sentry or the auth log (ADR-274; security appendix).

## Reuse analysis

| Need | Reuse | New |
|---|---|---|
| Files | `buildUniformFile` via `uniformFileZipOf` (`server/src/routes/issuing.ts`), which already returns `{ file, zip }`; `file.ini`, `file.bkmv` | A thin `uniformFileOf` returning `file` without zipping |
| Token | `accessTokenFor` (`tax-authority/service.ts`), the refresh lock, `TokenBox` | none |
| Client | `TaxAuthorityClient` port and `HttpTaxAuthorityClient` (`client.ts`), `fake-client.ts` for tests | three methods on the port: `getUploadLinks`, `startUpload`, `putChunk`, plus `fileStatus` |
| UI | `src/hosted/pages/invoicing/UniformFileExport.tsx` and its range form | a "send" action and a result panel beside it |
| Retention / audit | auth log (`observability/auth-log.ts`), issuing retention rules | one event kind |

Nothing in `COMPONENT_REGISTRY.md` duplicates this.

## Design

### Server

`POST /v1/issuing/uniform-file/transmissions` (owner or accountant with issuing rights, session only; scope as the export's): body `{ from, to }` (the same range rules and `RANGE_*` errors as the export). It:

1. refuses 409 `TAX_AUTHORITY_NOT_CONNECTED` when the profile has no connection;
2. builds the files once (same `books` flag as the export) and keeps their bytes for the call only;
3. asks `getUploadLinks` with `caseNumber` = the issuer's VAT id (**to confirm**, Q2), `startPeriod`, `endPeriod`, and `representatorCompanyId` only when an accountant acts for the business (the desk session);
4. per returned file: `startUpload` (POST, empty body, the returned `headers`, expects 201 and `Location`), then `putChunk` to that URL;
5. records one `uniform_file_transmissions` row (profile, range, `uniqueId`, both `fileUniqueId`, status, who, when) and answers it.

`GET /v1/issuing/uniform-file/transmissions` lists a profile's; `GET …/{id}` refreshes the status by calling `get-file-status` per `fileUniqueId` (POST `{ FileName }`), then stores and returns it. The portal polls the detail route; no background job in v1.

**Why synchronous for the upload but polled for the status:** the upload is bounded (a business's file is small; the guide's own 32 MB single request covers almost all cases) and the person is waiting; the Tax Authority's processing (Uploaded → Approved or Rejected) is not, so the status is read on demand.

### Chunking (a pure function, 100% tested)

`chunkPlan(size)`: up to 32 MiB: one request with the whole file; over 32 MiB up to 250 MiB: 33,554,432-byte chunks; over 250 MiB up to 1 GiB: 67,108,864; over 1 GiB: 134,217,728. Each PUT carries `Content-Range`; 308 means send the next chunk, the final one answers success. Anything above `x-goog-content-length-range` is refused before any byte is sent (400 `UNIFORM_FILE_TOO_LARGE`), because the guide says the upload would fail anyway. **The guide's chunk-size table is the source; its prose says "MB" where the byte counts are MiB (33,554,432 = 32 MiB). Q4.**

### Status and errors (`TaxAuthorityClient` answers, never throws for the expected ones)

`getUploadLinks` → `links | { kind: 'no_requirement' } | { kind: 'no_permission' } (406) | unauthorized (401/403: reconnect) | unavailable (500, 502)`. `fileStatus` → per file `Uploaded | Approved | Rejected(description) | notFound | error(errorCode, errorMessage)`; the API answers 200 for a multi-file call even when an item fails, so each item's `errorCode` is read (AC4). 422 and other 4xx become `UNIFORM_FILE_REJECTED` with the Tax Authority's text kept only in the server log (no personal data, no URLs).

Config: reuse `TAX_AUTHORITY_ENV`, `TAX_AUTHORITY_BASE_URL`. The guide's sandbox host is `https://ita-api.taxes.gov.il/shaam/tsandbox/…` and production `…/shaam/production/…` (two paths: `UniStructFileUploadLinksApi/v1/UploadingFile/GetUrlsForUplodingFiles` and `FilesStatusApi/v1/Files/get-file-status`); the existing base URL default is `openapi.taxes.gov.il`, a different host. **Added: `TAX_AUTHORITY_FILES_BASE_URL`** (optional, defaulting per environment), validated like the others (https only, plain http for localhost). Scope: the file products may need their own scope; Q3.

### Data

One table `uniform_file_transmissions` (migration, additive): `id`, `organization_id`, `range_from`, `range_to`, `unique_id`, `ini_file_unique_id`, `bkm_file_unique_id`, `ini_status`, `bkm_status`, `description`, `created_by`, `created_at`, `updated_at`. Index on `(organization_id, created_at desc)`. No file bytes, no `signUrl` and no token are stored. The closed-profile archive and the retention rule (7 years for issued documents) are unaffected; the row is metadata, kept with the profile.

### Portal (`src/hosted/pages/invoicing/UniformFileExport.tsx`, drawer-first, Arabic first, RTL)

Beside Download, one button, **Send to the Tax Authority** (key `invoicing.uniformFile.send`; Arabic, English, Hebrew). It shows only when the profile is connected. A tap sends the same range; the result is a small list under the form, one row per transmission: range · status chip (Uploaded / Approved / Rejected) · the reason when rejected. Not connected: no button, the page is as today (AC6). A refused send shows its own message in place (AC2, AC3). No explanatory text (minimal-copy rule). Wireframes, desktop and the phone's none (the phone has no export), before the build, per the no-new-UI-without-wireframes rule.

Hebrew copy uses the product's Hebrew name **מתאבעה** (ADR-459).

### API

Contract additive: 3 routes, schemas `UniformFileTransmission`, errors `TAX_AUTHORITY_NOT_CONNECTED` (existing), `UNIFORM_FILE_TOO_LARGE`, `UNIFORM_FILE_NO_REQUIREMENT`, `UNIFORM_FILE_NO_PERMISSION`, `UNIFORM_FILE_REJECTED`. `openapi:check` and the API version bump per the project's rule.

### Not in scope

Automatic or scheduled sending; resend after Rejected (decide after the first sandbox runs); the phone; production switch-on (after the Tax Authority's notice, MUT-638).

## Impact analysis

- **Issuing:** read-only on documents; the file is built exactly as the export builds it, so no change to MUT-569 output.
- **Server:** one new route file section, one repository (`uniformFileTransmissions`), one migration. A Prisma migration restarts the main dev server: warn the orchestrator before merging.
- **Local (signed-out) portal mode:** the portal's local Hono routes must not register these routes (no Tax Authority from a device); the route is absent there and the button hides, as the connect button already does.
- **Security:** signed URLs are bearer secrets for 15 minutes or so; never logged, never returned to the client (the server performs the upload), never stored. The auth log gets one event, `uniform_file.sent` (userId, organization, outcome).
- **Cost:** none new; one request set per send.
- **i18n:** three locales, glossary lint (`npm run i18n:glossary`) for Hebrew.

## Test plan (TDD)

This section is the test plan; the tests are written first (Red), then the build.
- Unit: `chunkPlan` at 0, 1, 32 MiB ± 1, 250 MiB ± 1, 1 GiB ± 1 (AC5); status mapping for a 200 multi-file answer with one failed item (AC4); each error answer to its API error (AC3).
- Fake-client integration (`fake-client.ts`): the happy path, too-large refusal, 406, "no requirement", 401 with a reconnect, 502 retry yields one row; not connected refuses without any client call (AC6).
- Log test: nothing with `signUrl`, a token or a client secret reaches the logger or the auth log (AC7).
- OpenAPI: `npm --prefix server run openapi:check`.
- Sandbox smoke (manual, once, Basel's connection): a 1 MB PDF pair through the real sandbox with test user 199999996, recorded in the changelog.

## QA scenarios (release-qa, portal)

Add to `qa/features/portal/invoicing.yaml` as part of the `uniform-file` feature (same screen), ticket `MUT-1321`, spec in `qa/specs/portal/invoicing.spec.ts`, tag `@portal.invoicing.uniform-file`:
1. **Connected profile sends a period.** Open You › Invoicing, pick a range with documents, tap Send → a row appears with status Uploaded. *Expect:* the row and chip; no secret in the page.
2. **Too large.** The sandbox stub answers 400 for the size → the page shows the refusal in place.
3. **No permission for the case.** 406 → its own message.
4. **Not connected.** No Send button; Download works as before.
5. **Accountant desk** sends for a client business → the request carries the representative's number (checked on the stub).

The specs run against the fake Tax Authority on the local API, never the real sandbox (QA never calls a real government service).

## Open questions (Basel; Q1–Q3 to APIsupport@taxes.gov.il)

1. The sandbox accepts only a PDF up to 1 MB. How do we test real INI/BKM `.txt` content before production? (AC1 uses PDFs for now.)
2. `caseNumber` is "מספר תיק העוסק", example 199999996 (a test user's ID). For a company, is that the VAT number (חפ/עוסק) or the income-tax file number? The brief assumes the issuer's VAT id.
3. Does the existing sandbox app need an extra scope or subscription for `get-file-status`? (The comment on MUT-638 lists two file products.)
4. The chunk table says "MB"; confirm MiB (33,554,432 bytes) is meant. The byte counts say so.
5. Is BKM the raw `BKMVDATA.TXT` or the zipped `BKMVDATA.zip` MUT-569 ships (spec §2.5 ד says it is archived)? The upload API's example names are `…_BKMVDATA.txt` and `…_BKMVDATA.pdf` (tests).
6. Does registration (MUT-567) need a successful sandbox transmission first?
7. Who may send: the owner, and an accountant with issuing rights? (Assumed both; payroll or messages rights are not enough.)

## Approval

Needs Basel's yes on: the synchronous-upload / on-demand-status split, the new table, the new `TAX_AUTHORITY_FILES_BASE_URL`, and the button's place. Then: wireframes (desktop), tests, build.
