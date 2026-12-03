# MUT-989 Payroll for accountants: technical plan

epic-ops planner plan-mut-989-mac2, 2026-12-03. Branch `plan/mut-989` (local only, from `origin/mac-main` 51bc4ca20).
Every technical choice is the planner's (RULES §3). *Pending Basel* items are in his decision inbox (one item, Q1–Q7).
Companion docs: `research.md`, `ux.md`, `wireframes.html`. ADR drafts: ADR-392 and ADR-393 in `.claude/DECISIONS.md`
(status Proposed; MUT-1000 moves them to Accepted).

## 0. Scope recommendation (decision Q1)

v1 = **employee files and payslip filing**, no pay calculation (already Basel's scope-out). Order of value: server
(992, 993, 994) → owner portal (995) + accountant portal (996) → employee page (998) → phone (999) → bulk (997, may
ship one release later) → release (1000). Israel only; PS/JO checklists later. Phase 2 (1001) stays out of v1.

## 1. Build order

```
991 checklist IL (Basel sign-off) ─┐
992 server employees+docs+access ──┼─> 993 server upload links ─> 998 employee page ─┐
                                   ├─> 994 server payslips ─────> 996 accountant portal ┼─> 1000 release (flag on)
                                   │                          └─> 997 bulk payslips ────┤
                                   └─> 995 owner portal ─> 999 phone ───────────────────┘
990 design + ADRs (closes on Basel's pick + decision)     1144 retention sweep (after Q2)
```
UI tickets (995–999) wait for Basel's pick A/B/C. Server tickets start now.

## 2. Data model (MUT-992, MUT-993, MUT-994; migrations additive)

```prisma
enum EmployeeDocumentStatus { PENDING UPLOADED CONFIRMED NOT_APPLICABLE }
enum ChecklistGroup { START LEAVING }

model Employee {                          // MUT-992
  id               String   @id @default(uuid()) @db.Uuid
  organizationId   String   @db.Uuid            // the business profile; CASCADE
  firstName        String   @db.VarChar(80)
  lastName         String   @db.VarChar(80)
  idNumberSealed   String?                        // TokenBox (PAYROLL_PII_KEY); never logged, never in /v1/me
  idNumberDigest   String?  @db.VarChar(64)       // HMAC-SHA256(pepper, normalised id): uniqueness + bulk match
  idNumberLast4    String?  @db.VarChar(4)        // what lists show
  position         String?  @db.VarChar(120)
  startOn          String   @db.VarChar(10)       // YYYY-MM-DD, profile zone (house style for …On)
  endOn            String?  @db.VarChar(10)
  jurisdiction     String   @db.VarChar(2)        // 'IL'
  createdByUserId  String?  @db.Uuid               // SET NULL; in PURGE_UNKEYED_USER_COLUMNS
  createdAt DateTime; updatedAt DateTime; deletedAt DateTime?
  @@unique([organizationId, idNumberDigest])      // NULLs distinct in Postgres: optional ID stays legal
  @@index([organizationId, deletedAt])
  @@map("employees")
}
model EmployeeChecklistItem {             // one row per item; no checklist parent row (two fixed groups)
  id String @id @db.Uuid
  employeeId String @db.Uuid               // CASCADE
  group ChecklistGroup
  itemKey String @db.VarChar(60)           // stable key from the template, e.g. 'il.form101'
  templateVersion Int
  required Boolean
  sortOrder Int
  status EmployeeDocumentStatus @default(PENDING)
  attachmentId String? @db.Uuid            // the current file (Attachment, kind EMPLOYEE_DOCUMENT)
  statusByUserId String? @db.Uuid; statusAt DateTime?
  @@unique([employeeId, itemKey])
  @@map("employee_checklist_items")
}
model EmployeeUploadLink {                // MUT-993
  id String @id @db.Uuid
  employeeId String @db.Uuid               // CASCADE
  tokenDigest String @unique @db.VarChar(64)   // HMAC of the token; the token is never stored (unlike Malafat)
  expiresAt DateTime; revokedAt DateTime?
  createdByUserId String? @db.Uuid; createdAt DateTime
  uploadsCount Int @default(0)
  @@index([employeeId])
  @@map("employee_upload_links")
}
model Payslip {                           // MUT-994
  id String @id @db.Uuid
  employeeId String @db.Uuid               // CASCADE
  month String @db.VarChar(7)              // 'YYYY-MM'
  attachmentId String @db.Uuid
  uploadedByUserId String? @db.Uuid; uploadedAt DateTime
  supersededAt DateTime?; withdrawnAt DateTime?
  @@index([employeeId, month])
  @@map("payslips")
}
// partial unique (raw SQL): one live payslip per employee and month
// CREATE UNIQUE INDEX payslips_live ON payslips(employee_id, month) WHERE superseded_at IS NULL AND withdrawn_at IS NULL;
```
`AttachmentKind` gains `EMPLOYEE_DOCUMENT` and `PAYSLIP` (enum add, one migration in MUT-992 for both). Files keep the
MUT-56 path: PENDING_UPLOAD → READY, scanned, served only READY + CLEAN, download pinned to `objectGeneration`.
Storage key prefix `payroll/{organizationId}/…`. **No salary figure, bank number or tax data is stored as a field**
(least data): the bank letter and the payslip are files only.

Checklist templates are code, not tables: `server/src/payroll/templates/il.ts` exports `{ jurisdiction: 'IL',
version: 1, items: [{ key, group, required, sortOrder, names: { ar, en, he } }] }` (MUT-991). Items are copied onto
the employee at creation (START) and when an end date is first set (LEAVING); a later template version never rewrites
them. Names are rendered from the template by key + version, so the item rows carry no copy.

## 3. Access (ADR-392)

- New writability domain `payroll`: scopes `payroll:read`, `payroll:write`. Session only: API keys, MCP and Malafat
  keys get neither (least data; no agent reads employee files in v1).
- **Owner and co-owner**: `/v1/profiles/{profileId}/payroll/...` under the existing membership path, OWNER role only
  (`ownsProfile`). BOOKKEEPER and SUBMITTER: 403 (*pending Basel* Q5).
- **Accountant**: ADR-343's precedent: the accountant's payroll reads and writes live under
  `/v1/clients/{profileId}/payroll/...`, never under a profile, so ADR-245 d3 (no non-GET on a profile route) stays
  whole. Each route calls `assertClientReadable` (ADR-343 d12) and requires an ACTIVE grant; `payroll` is **not** added
  to `ACCOUNTANT_DOMAINS` (that would open profile GETs through the derived allowlist). The writer of record on every
  row and audit event is the accountant's user id.
- Profile must be a business profile (`personalOwnerUserId` null), as the epic says; personal profiles get 404.
- One service layer `server/src/payroll/service.ts` used by both route families; tests run the same matrix through
  both doors: owner, co-owner, bookkeeper, submitter, accountant ACTIVE, accountant REVOKED/LEFT, PENDING invite,
  another account, API key → expected codes pinned in `payroll-access-matrix.test.ts`.

## 4. Personal data (ADR-393)

1. ID number sealed with `TokenBox` (context `mutaba3a/payroll-pii/v1`, key `PAYROLL_PII_KEY`, Secret Manager; dev
   derives from the pepper like TAX_AUTHORITY_TOKEN_KEY). The full number is returned only by the single-employee GET,
   and each such read writes `payroll.employee.id_viewed` (once per user per employee per day).
2. Files: GCS default encryption at rest (Google-managed), bucket stays private, downloads by v4 signed URL **60 s**
   TTL (house default is longer; payroll uses 60 s), `Content-Disposition: attachment`.
3. Audit (`AuditEvent`, organization = profile): `payroll.employee.created|updated|ended|deleted`,
   `payroll.document.uploaded|viewed|downloaded|status_changed`, `payroll.link.created|revoked|used`,
   `payroll.payslip.uploaded|replaced|withdrawn|downloaded`. actorType USER (owner/accountant) or GUEST_LINK (new
   AuditActorType value) with the link id. Metadata: ids and item keys only, never names, ID numbers, file names.
4. Logs: `redactPaths()` gains `*.idNumber`, `*.candidates`, `*.firstName`, `*.lastName`; pino serializers drop the
   body on `/payroll/` and `/upload-links/` routes. Sentry `beforeSend` strips request bodies on those paths.
5. Analytics: server sends none (ADR-236); client events carry no PII (ux.md §7).
6. Pushes and mail: none in v1. If a later ticket adds one, the text is "New payslip" with no name or amount, never on a
   lock screen preview with a name.
7. Closure: profile purge deletes employees, items, links, payslips and their storage objects (`PURGE_PROFILE_TABLES`
   + object deletion through the existing attachment purge). Users' ids in these tables go in
   `PURGE_UNKEYED_USER_COLUMNS`. Records export (MUT-314) includes the employee list with the **last 4 digits** only and
   the files under `payroll/` (*pending Basel* Q6).
8. Retention after leaving: *pending Basel* Q2 (recommendation: delete 7 years after `endOn`; a daily sweep ticket,
   created as MUT-1144 below, waits for his answer).

## 5. Entitlement (ADR-281, MUT-949)

- `PLAN_FEATURES[plan]` gains `payroll` on every plan (open to all now).
- `LIMIT_FIELDS` gains `employees` (active employees per business profile, a stock count read live like
  `businesses`); every plan's value `LIMIT_MAX`. Over the limit → MUT-733's `PLAN_LIMIT_REACHED` 402 with the limit as
  data.
- `USAGE_KINDS` gains `PAYSLIP_UPLOADED` (detail `SINGLE|BULK`) and `EMPLOYEE_DOCUMENT_UPLOADED` (detail
  `OWNER|ACCOUNTANT|LINK`); metered, not capped (no new `USAGE_METERS` entry).
- Server flag `PAYROLL` (Terraform `payroll`, default false; `.env.example` and QA live API on). Off: every payroll
  route 404 before auth; `/v1/me.features.payroll` false. Portal and phone show entries only when it is true.

## 6. API (OpenAPI, contract bump per server ticket)

Owner (`/v1/profiles/{profileId}/payroll`): `GET|POST /employees`, `GET|PATCH|DELETE /employees/{id}`,
`POST /employees/{id}/items/{itemKey}/uploads` → signed upload URL, `POST /uploads/{attachmentId}/complete`,
`PATCH /employees/{id}/items/{itemKey}` `{status}`, `GET /employees/{id}/items/{itemKey}/download`,
`POST|DELETE /employees/{id}/upload-link`, `GET /employees/{id}/payslips`, `GET /payslips/{id}/download`.
Accountant (`/v1/clients/{profileId}/payroll`): the same, plus `POST /employees/{id}/payslips {month}` → upload URL,
`POST /payslips/{id}/complete`, `DELETE /payslips/{id}` (withdraw), `POST /match-ids {candidates: string[] ≤ 500}` →
`[{candidate, employeeId}]` (MUT-997). Desk: `GET /v1/clients/payroll/month-status?month=YYYY-MM` → per client
`{profileId, withPayslip, active}` (two queries for all clients, like ADR-343 d10).
Guest (public, token in body only): `POST /v1/upload-links/check {token}` → `{firstName, locale, items:[{key, status}]}`
(status only PENDING or DONE), `POST /v1/upload-links/uploads {token, itemKey, filename, mimeType, sizeBytes}`,
`POST /v1/upload-links/uploads/complete {token, attachmentId}`. One 404 `LINK_NOT_USABLE` for unknown, expired and
revoked (no oracle). Rate limits: 30/hour per link, 60/hour per IP; files PDF/JPEG/PNG/HEIC ≤ 15 MB.

## 7. Tickets

| Key | Title | Repo | Build | Size | Depends | State |
|---|---|---|---|---|---|---|
| 990 | Design brief, wireframes, ADRs | mini-crm | opus (planner) | S | — | Backlog: closes on pick + decision |
| 991 | IL checklist ar/en/he | mini-crm | sonnet | S | Basel sign-off (Q3) | Backlog |
| 992 | Server: employees, documents, access, entitlement | mini-crm | **opus**: auth/permissions, personal data, migration | L | — | **Planned** |
| 993 | Server: upload links | mini-crm | **opus**: public unauthenticated surface | M | 992 | **Planned** |
| 994 | Server: payslips + month status | mini-crm | sonnet | M | 992 | **Planned** |
| 995 | Portal: owner's Employees | mini-crm | sonnet | M | 992, 993, 994, pick | Backlog (pick) |
| 996 | Portal: accountant Payroll + desk column | mini-crm | sonnet | M | 994, pick | Backlog (pick) |
| 997 | Portal: bulk payslips by ID | mini-crm | **opus**: no precedent (PDF split on device) | L | 994, 996, pick | Backlog (pick) |
| 998 | Portal: employee upload page | mini-crm | sonnet | S | 993, pick | Backlog (pick) |
| 999 | Phone: owner's Employees | mutaba3a-flutter | sonnet | L | 992–994, pick | Backlog (pick) |
| 1000 | Release: flag, QA, before-release | mini-crm | sonnet | S | all v1 | **Planned** |
| 1001 | Phase 2: employees get payslips | — | — | — | v1 | Backlog (phase 2) |
| 1144* | Retention sweep after leaving | mini-crm | sonnet | S | 992, Q2 | Backlog (Q2) |

*number assigned when created.

## 8. Per-ticket plans

The plan comment on each ticket (headed "Plan (epic-ops planner)") is the source; summaries:

- **992**: migration (two enum values on AttachmentKind, AuditActorType GUEST_LINK, new enums, the employee tables), `payroll/` module: `templates/il.ts` (stub keys
  from ux.md §6 until 991 lands; 991 replaces names, not keys), `id-number.ts` (normalise, IL check digit, seal,
  digest, last4), `service.ts`, `access.ts`, routes `routes/payroll-owner.ts`, `routes/payroll-client.ts`; writability
  domain; `PLAN_FEATURES`, `LIMIT_FIELDS.employees`, usage kinds; redaction paths; purge tables; OpenAPI; tests:
  access matrix (both doors), id-number unit tests, audit rows for upload/view/download, purge test, flag-off 404,
  `routes-payroll-*.test.ts`, `test:db` for the unique digest index. Size L (server suite + test:db).
- **993**: `EmployeeUploadLink`, token = 32 random bytes base64url, digest HMAC with the session pepper; one live link
  per employee (new link revokes old, in one transaction); check/upload/complete routes; rate limiter keys
  `upload-link:{digest}` and IP; audit `payroll.link.used` per upload with actorType GUEST_LINK; tests: expired,
  revoked, unknown → same 404; no read endpoints reachable with a token; upload lands on item → UPLOADED; counts.
- **994**: `Payslip` + partial unique index (raw SQL); replace = supersede in one transaction; withdraw; owner GET
  list/download; accountant writes; month-status read; active-in-month = `startOn ≤ monthEnd AND (endOn IS NULL OR
  endOn ≥ monthStart)`; tests incl. owner 403 on writes, month boundaries, superseded file kept and audited.
- **995/996/998/999/997**: plans written after the pick, against the chosen alternative (components named in the
  comment once known); their non-layout ACs (i18n, RTL, states, telemetry, QA ids) are already on the tickets.
- **1000**: flip `PAYROLL` default in Terraform var docs only (still Basel's release), `qa/features/portal/payroll.yaml`
  + Flutter `qa/features/phone/payroll.yaml`, `docs/operations/before-release.md` (PAYROLL_PII_KEY secret, bucket
  lifecycle unchanged), ADR-392/393 → Accepted.

## 9. Release-QA features (ids)

`portal/payroll.yaml`: `payroll-owner-add-employee`, `payroll-owner-upload-document`, `payroll-owner-link`,
`payroll-owner-payslip-download`, `payroll-accountant-payslip-upload`, `payroll-accountant-desk-count`,
`payroll-accountant-ended`, `payroll-bulk-match`, `payroll-guest-upload`, `payroll-guest-dead-link`.
`phone/payroll.yaml` (Flutter): `payroll-phone-add-photo`, `payroll-phone-share-link`, `payroll-phone-share-payslip`.

## 10. Adversarial review (planner, plan-eng-review checklist)

1. *Accountant writes through ACCOUNTANT_DOMAINS would open profile GETs* → fixed: separate `/v1/clients` door, domain
   not added (§3).
2. *Bulk match ships every ID to the browser* → fixed: device sends only candidate numbers found in the files; server
   answers matches; body never logged (§6).
3. *Guest token oracle* (different errors for expired vs unknown) → one 404 (§6).
4. *Unique ID per profile blocks re-hiring a person who left* → re-hire = reopen the same employee (clear `endOn`);
   the LEAVING items stay as history. Noted in 992's AC.
5. *Optional ID + unique index* → Postgres NULLs are distinct; fine.
6. *Month status counts a payslip for a withdrawn file* → live-only partial index and the count reads live rows only.
7. *Malware scan latency* → UI shows Checking file; download refused until CLEAN (MUT-56 unchanged).
8. *Cost*: no new infra; two queries for the desk; storage grows with files (payslips ≈ 100 KB each).
9. *Open*: retention (Q2), export content (Q6) need Basel; 992 builds so either answer is a small change.
