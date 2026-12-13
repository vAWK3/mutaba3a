# MUT-855 + MUT-1865 (B-LTA): long-term validated signed PDFs (PAdES B-LT, then B-LTA)

Epic MUT-566 · tech debt TD-316 · planner: epic-ops, 2026-12-12 · builds on ADR-265 (MUT-641), ADR-286 d4 (Narabnd signs).
Technical only: no screens, no copy, nothing for Basel to pick (RULES §3).

## 1. Where we are

`server/src/issuing/pdf/sign/` signs every issued-document PDF that leaves the server as PAdES **B-T**:
`pdf.ts` adds an invisible `/Sig` field (`/SubFilter /ETSI.CAdES.detached`, 24 KB `/Contents`),
`cms.ts` builds the CAdES SignedData (content-type, message-digest, signing-certificate-v2),
`timestamp.ts` adds an RFC 3161 signature time-stamp (Sectigo in production until the CA's own TSA),
`verify.ts` checks integrity (`checkSignedPdf`, used by tests and `npm run signing:check`).
The **original** is signed once and kept in `issued_document_originals` (INSERT-only, 7 tax years,
ADR-265 d5, MUT-1450); copies are signed per request and cached 10 minutes per instance.

Missing: revocation data. When the signer's or the TSA's certificate expires (or its CA stops
answering OCSP), a validator can no longer prove the certificates were good at signing time.

Production today signs with the **interim self-issued certificate** (ADR-265 d6): no AIA, no CRL
distribution point, nothing to fetch for the signer. The TSA (Sectigo) chain does publish OCSP and
CRLs. So B-LT gives value now for the time-stamp and becomes complete the day the CA's chain
(issued to Narabnd, ADR-286 d4) is configured. Basel parked this on 2026-12-10 "until the CA is
chosen"; on 2026-12-12 he asked for it to be planned. The plan is CA-agnostic: it reads every URL
from the certificates themselves, so nothing waits on the CA choice except the Adobe-trust check
(AC 7), which needs a chain Adobe trusts.

## 2. Decisions (taken by the planner, RULES §3)

D1. **Level.** Signatures leave as **B-LT** (MUT-855), and as **B-LTA** once MUT-1865 (document
time-stamp) lands. Configuration `ISSUING_SIGNATURE_LEVEL` = `B-T | B-LT | B-LTA`, default
`B-LTA` (until MUT-1865 lands the code knows only B-T and B-LT; the default in that ticket is
`B-LT`). `B-T` is the kill switch if a revocation source misbehaves in production.

D2. **DSS goes in an incremental update after the signature** (ISO 32000-2 §12.8.4.3, ETSI EN 319
142-1 §5.4). The signed bytes never change; we append new objects, a new catalog revision with
`/DSS`, an xref section and a trailer with `/Prev`. `withPlaceholder` already saves without
object streams, so the file has a classic xref table and a hand-written incremental writer stays
small (no new dependency; pdf-lib cannot write incremental updates). New module
`sign/incremental.ts`: `appendRevision(pdf, objects, catalogPatch) → Uint8Array`, with its own
tests (byte-for-byte prefix preserved, `startxref` correct, qpdf `--check` in the test if present,
pdf-lib re-parses the result).

D3. **DSS content** (`sign/dss.ts`): `/Certs` (signer chain + TSA chain, each once), `/OCSPs`,
`/CRLs`, and a `/VRI` entry keyed by the upper-case hex SHA-1 of the signature's whole decoded `/Contents` string (zero padding included, as iText and Adobe compute it)
value (what Adobe reads), naming the certs/OCSPs/CRLs that validate that signature. Streams are
Flate-compressed.

D4. **Revocation source per certificate** (`sign/revocation.ts`): for every non-root certificate in
the signer chain and the TSA chain (the TSA chain is taken from the token's own `certificates`),
OCSP first (AIA `id-ad-ocsp`, RFC 6960 request with the issuer from the chain, SHA-1 CertID as
most responders require, nonce off because Sectigo-class responders return cached responses),
CRL if there is no OCSP URL or OCSP fails (CRL distribution point, http only per RFC 5280; a CRL is
verified against its issuer before use). The OCSP response is verified: signed by the issuer or a
delegated responder with `id-kp-OCSPSigning` from that issuer; `certStatus good`; `thisUpdate`
not before the signature time-stamp's genTime minus 10 minutes (a response from before signing
can't vouch for it at signing time; mirrors MAX_TSA_CLOCK_SKEW_MS). The OCSP responder's own
certificate goes into `/Certs`; `id-pkix-ocsp-nocheck` responders need no further revocation.
A certificate with neither URL (the interim self-issued certificate, a root) is skipped and logged
once at boot as "no revocation source" — not an error.

D5. **Failure policy.**
- A revocation source that **exists but fails** (timeout, 5xx, unverifiable, `revoked`):
  - for the **original** (copy 0, kept for 7 years): signing fails with `SIGNING_UNAVAILABLE`
    (existing 503; the issue stands; the retry with the same Idempotency-Key signs again,
    ADR-265 d4). A B-T original would stay B-T forever, because originals are INSERT-only.
  - for a **view copy or a later produced copy**: fall back to B-T, log `warn`
    `signature_ltv_degraded` with the certificate subject and the reason. A copy is not the
    legal original; refusing it would only block the person.
- A signer certificate reported **revoked**: refuse (`SIGNING_NOT_CONFIGURED`, reason
  `CERTIFICATE_REVOKED`), every copy. That is a security event; the boot check (D8) catches it
  first in most cases.
- Fetches: one retry after 400 ms (reuse `retry.ts`), timeout `ISSUING_SIGNING_TIMEOUT_MS`,
  reply caps 64 KB (OCSP) and 10 MB (CRL), read as streamed like the TSA reply. http allowed
  for OCSP/CRL (they are signed objects; RFC 6960/5280 serve them over http), unlike the TSA.

D6. **Cache.** OCSP responses and CRLs are cached in-process per certificate serial+issuer
until `min(nextUpdate, fetchedAt + 1 h)`; a copy signed within the hour reuses the response.
The view-copy cache stays as is. MUT-876 (shared cache across instances) is unaffected.

D7. **Placement.** `signPdf` gains a `level` and a `RevocationSource` dependency
(`documentSigner(kind, key, timestamper, { level, revocation })`), so the routes, `app.ts` and
the original/copy logic don't change except passing `isOriginal` through `sign(pdf, details,
{ original: boolean })` for D5. `devDocumentSigner` gets a dev revocation source: the dev
authority grows an in-process OCSP responder (signs responses with the dev root), and its
certificates carry an AIA URL `http://mtb3a-dev-ocsp.invalid/` that the dev source answers
without a network call. Tests and QA therefore exercise the full B-LT path offline.

D8. **Boot check.** `signerStatus` adds the signer chain's revocation status (one OCSP/CRL
round at start, non-blocking: a failure is a `warn`, a `revoked` is an `error` and the signer
is treated as off → 503 SIGNING_NOT_CONFIGURED, like an expired certificate today).

D9. **Verification** (`verify.ts`). `checkSignedPdf` today takes the **last** `/ByteRange`; with a
document time-stamp that is the wrong one. It is rewritten to list every signature (`/Sig` and
`/DocTimeStamp`) and check each, and grows `checkLongTermValidation(pdf, { at, trustAnchors })`:
for each certificate in each chain (signer, TSA, and later the document TSA) the DSS holds a
verified OCSP response or CRL that says `good` with `thisUpdate` after the signature time-stamp,
and the chain builds from the DSS `/Certs` alone (no network). `at` is a date **after** the
signer certificate's `validTo`: the AC "validation passes after certificate expiry" is this
check passing at that date because the time-stamp proves signing inside the validity window
and the DSS proves the status then. `npm run signing:check` prints the level (B-T / B-LT / B-LTA)
and the LTV result.

D10. **B-LTA (MUT-1865, second ticket).** After the DSS revision, append a second revision with a
document time-stamp: a `/Sig` dictionary `/Type /DocTimeStamp /SubFilter /ETSI.RFC3161`, its own
16 KB placeholder, `/Contents` = a TimeStampToken over the SHA-256 of its byte range, from the
same `Timestamper` (same verification as today). Then a third revision with a DSS update for the
document TSA's chain (Adobe shows "LTV enabled" only when the last time-stamp's chain is covered
too). The incremental writer of D2 adds the field to `/AcroForm /Fields` in the catalog revision.
Archive-time-stamp **renewal** before the TSA certificate ends is out of scope: the original is
INSERT-only and kept 7 tax years; the ticket logs `warn` when the TSA certificate in a fresh token
ends before `now + 8 years`, and files a tech-debt follow-up only if production's TSA does.

D11. **Size and cost.** Per signature: 1 TSA call (B-T) + up to ~4 OCSP calls (signer chain 1-2,
TSA chain 1-2) on a cold cache + 1 more TSA call for B-LTA. With the 1-hour cache, a warm copy
adds no OCSP call. PDF grows ~10-20 KB (OCSP) or more with a CRL; no storage concern at current
volume (originals are tens of KB).

D12. **No schema change, no API change, no OpenAPI diff.** Same endpoints, same errors
(`SIGNING_UNAVAILABLE`, `SIGNING_NOT_CONFIGURED` with a new `details.reason` `CERTIFICATE_REVOKED`).
Clients are untouched (portal and phone show the PDF only). The phone repo is not involved.

## 3. Tests (TDD)

- `incremental.test.ts`: the original bytes are a prefix of the output; xref offsets resolve; pdf-lib
  loads the result; two successive revisions chain `/Prev` correctly.
- `revocation.test.ts`: OCSP good / revoked / unknown / bad signature / delegated responder without
  EKU / response older than the time-stamp / timeout then retry / oversize reply / CRL fallback /
  CRL signed by someone else / certificate with no URLs (skipped) — all against the dev responder
  and a fake `BinaryPost`.
- `dss.test.ts`: VRI key is SHA-1 of `/Contents` bytes upper-hex; each cert appears once.
- `sign.test.ts` (extend): B-LT file passes `checkSignedPdf` and `checkLongTermValidation` at
  `signer.validTo + 1 day` with the dev root as trust anchor; original fails with
  SIGNING_UNAVAILABLE when OCSP fails; copy degrades to B-T and logs; revoked signer refused.
- Route test (`issued-documents` pdf routes): `GET …/pdf` returns a B-LT file in dev mode.
- MUT-1865: document time-stamp verifies; `checkSignedPdf` reports two signatures; the DocTimeStamp
  byte range covers the signature and the DSS revision; LTV check passes with the document TSA's
  chain covered.

## 4. Evidence (no UI flows to record)

- `npm run signing:check -- out.pdf` prints `B-LT` / `B-LTA` and `LTV: ok`.
- **EU DSS validator** (the reference implementation, `esig/dss` demo webapp, run locally in
  Docker through the heavy queue) on one dev-signed PDF with the dev root uploaded as trust
  anchor: indication `TOTAL_PASSED`, level `PAdES-BASELINE-LT` (then `-LTA`). Report attached to
  the ticket.
- **Adobe Acrobat**: needs a chain Adobe trusts. With the interim self-issued certificate Adobe
  shows "validity unknown" whatever we embed; the Adobe check ("Signature is LTV enabled") is AC 7,
  done once the CA chain is configured (MUT-641 production certificate). Until then the builder
  checks Acrobat with the dev root added to Acrobat's trusted certificates on Basel's Mac only if
  Acrobat is installed; otherwise AC 7 stays open with "waits for the CA chain" and the ticket can
  still move to In Review with ACs 1-6.

No release-qa web flow: nothing a person sees changes. `qa/features/portal/*.yaml` gets no new
feature; the existing issued-document PDF features' `paths` already cover `server/src/issuing/pdf/**`.

## 5. Risks

- Hand-written incremental updates are easy to get subtly wrong (xref widths, trailing newline).
  Mitigation: the qpdf/pdf-lib re-parse in tests and the EU DSS report.
- Some OCSP responders refuse SHA-256 CertIDs: use SHA-1 CertID (allowed for identification).
- A responder down at the moment of an original's signing blocks that one download until retry.
  Acceptable: the issue stands and the retry signs. The `B-T` kill switch exists.
- Concurrency with MUT-1847 (signature requests, sealed PDF, Backlog): it will want the same
  incremental writer and DSS; the modules are written to be reused (no issued-document types in
  `incremental.ts`, `dss.ts`, `revocation.ts`).
