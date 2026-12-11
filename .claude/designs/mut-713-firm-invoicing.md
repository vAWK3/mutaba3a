# MUT-713 / MUT-723: invoicing on Malafat firms (design brief)

Status: planned 2026-12-11 by the epic-ops planner on `plan/mut-713`. ADR-513 (proposed). Shape, research, UX and wireframes: `.claude/designs/mut-713/`. Malafat contract notes: `.claude/designs/mut-713/malafat-contract.md`.

## Product rules (Basel; not reopened)
- 2026-11-23: MTB3A stores every document, PDF, number, logo and the Tax Authority connection; Malafat edits the setup through MTB3A's API and shows documents, storing nothing. Firm details come from Malafat and apply to the next document. Free-standing documents need a client and a matter. Two-step: Malafat's asserted two-step on delegated calls, MTB3A's own on the portal and phone. No documents in Malafat's client portal in v1.
- 2026-11-29 (MUT-305 R2), 2026-12-04 and confirmed 2026-12-11 ("partners and bookeeps is the rule to keep and follow"): **Partners (OWNER) and Bookkeepers (BOOKKEEPER) issue invoices, receipts, invoice-receipts and credit notes; Submitters never, and see no documents.** An invoiced record changes only by a credit note.
- Setup (numbering, logo, VAT type, Tax Authority connection) is the owner's (`settings` gate = `ownsProfile`), so on a Malafat firm only Partners edit it, from Malafat.

## What exists (survey 2026-12-11)
- Gate: `issuingProfileOf` (`server/src/routes/issuing.ts:402-412`) answers 404 for `via`, `writerOfRecord MALAFAT` and `isMalafatFirm`; `invoicingOn` (`server/src/issuing/invoicing-on.ts`) false for Malafat firms; `income-invoices/gate.ts:13` refuses `MALAFAT_FIRM`.
- Roles: `FIRM_ROLE_MATRIX` row `issuing` = OWNER, BOOKKEEPER as session, SUBMITTER none (`server/src/auth/firm-roles.ts:51`); `canIssueOn` = owner or BOOKKEEPER.
- Member sync maps BOOKKEEPER→BOOKKEEPER, OFFICE_ADMIN/ASSOCIATE/INTERN→SUBMITTER (`malafat-members.ts`), but the request zod enum (`schemas.ts:7104`) and the userinfo schema (`malafat/sign-in-client.ts:32`) omit BOOKKEEPER; no per-person role-change audit.
- Delegated token: opaque grant, `via {clientId, grantId, tenantId, organizationId}`, no session, no second-step claim. `requireTwoFactor` needs a session, so it always refuses delegated calls. Issuing scopes are `SESSION_ONLY_SCOPES`.
- Issued documents carry customer, receivable, payment; **no matter**. Projects (matters) carry `externalReference {provider:'MALAFAT', externalId}`.
- No `managedBy` marker; no firm-details sync (bind carries only `displayName`).
- Refusal for invoiced records today: `409 HAS_DOCUMENT` (document-guard.ts).

## Server design
1. **Switch.** `MALAFAT_FIRM_ISSUING` (config, default false). Off = today exactly (404 on Malafat firms). On = the rules below. Portal and phone key their entry points on the server's answers, so the switch is the rollout.
2. **Gate (MUT-725).** `issuingProfileOf` and `invoicingOn` stop refusing Malafat firms when the switch is on; the role check stays `FIRM_ROLE_MATRIX.issuing` (one row, so a future role change is one line). `income-invoices/gate.ts` drops `MALAFAT_FIRM` under the switch. A Submitter gets 403 `READ_ONLY_PROFILE` `details.reason: ROLE` on every issuing route, reads included (they see no documents). `invoicingOn` and the gate agree (summaries, monthly mail, exports).
3. **Reason codes.** Every refusal the apps show carries `details.reason`: `TWO_STEP_REQUIRED` (wraps `TWO_FACTOR_SETUP_REQUIRED`), `ISSUING_SETUP_INCOMPLETE` (exists), `HAS_DOCUMENT` (exists; the "invoiced record"), `ROLE`, `MANAGED_IN_MALAFAT`, `MATTER_REQUIRED`. The ticket texts' lower-case names map to these existing upper-case codes; no new error family.
4. **Matter on documents (MUT-725).** `issued_documents.projectId UUID NULL` (additive migration, FK projects, index `(organizationId, projectId, issuedAt)`). Set from the Owed's project when issued from an entry; on a Malafat firm a free-standing document requires `projectId` of a project of the same profile whose customer is the document's customer (422 `MATTER_REQUIRED` / `PROJECT_CUSTOMER_MISMATCH`). Elsewhere optional. The PDF prints the matter name when set (existing reference line).
5. **Delegated issuing + Malafat step-up (MUT-1738, Opus).** Issuing routes already declare `delegated`; the scopes `issuing:read`/`issuing:write` become allowed for the delegated principal on its tenant's profile only. `requireTwoFactor` gains a delegated branch: the call must carry `X-Malafat-Step-Up`, a compact JWS (ES256) signed with the integration's registered step-up key, claims `{iss: <oauth clientId>, aud: "mtb3a-issuing", sub: <MTB3A userId of the token>, tid: <tenantId>, amr: ["otp"|"webauthn"], auth_time, iat, exp (≤ 5 min after iat), jti}`. Checked: signature, aud, sub = token user, tid = via.tenantId, `exp` not passed, `auth_time` within 12 h (same window as MTB3A sessions' `twoFactorAt`), `jti` unseen (stored 10 min, unique index). Missing or bad → 403 `TWO_STEP_REQUIRED`. Key registration: `PUT /v1/integration/step-up-key` (org API key, partner-less; public JWK only; rotation keeps the previous key 24 h). Rationale: a per-call signed assertion proves fresh two-step without MTB3A trusting a long-lived token claim, and needs no new secret on MTB3A's side. Audit rows carry `metadata.via = malafat` and `metadata.stepUp.amr`.
6. **Documents for Malafat (MUT-1739).** `GET /v1/issued-documents` gains `projectId` and `customerId` filters plus `externalProjectId`/`externalCustomerId` (Malafat uuids, resolved through `externalReference`). Delegated reads allowed for OWNER and BOOKKEEPER. PDF: `GET /v1/issued-documents/{id}/pdf` returns the signed copy link (existing mechanism, 10-minute expiry for delegated reads); Malafat opens it and never stores the file.
7. **Setup managed in Malafat (MUT-726).** On a Malafat firm with the switch on: setup reads (`GET /v1/issuer`, `/v1/issuing/setup`, `/v1/issuing/settings`, `/v1/issuing/tax-authority`) add `managedBy: "MALAFAT"`; session writes to setup routes (issuer, defaults, logo, signature, stamp, numbering, starting numbers, intro-seen, Tax Authority connect/disconnect) answer 409 `details.reason: MANAGED_IN_MALAFAT`; the same routes accept the delegated token for an OWNER (Partner) with a step-up assertion where the route has `requireTwoFactor` today. Tax Authority connect from Malafat: `returnTo` must be on the tenant's Malafat host (allowlist from the integration). Logo bytes are stored in MTB3A (`issuer_logos`), as today.
8. **Firm details from Malafat (MUT-1740).** `PUT /v1/integration/firm-details` (org API key, new scope `firm:write`, optional like `expenses:read`) `{legalName, vatId, dealerType, address, city, phone, email}`; writes `issuer_details` (If-Match not needed: Malafat is the only writer on a Malafat firm), audit `issuer.synced_from_malafat` with changed fields. Issued documents keep their snapshot (ADR-260), so a change applies from the next document. While a field is managed, portal/phone `PUT /v1/issuer` is already refused (point 7).
9. **MUT-724.** Add BOOKKEEPER to both enums; one audit row per changed membership role (`membership.role_changed {from, to, source: malafat_sync}`) in `syncMembers`; OpenAPI + portal `schema.d.ts` regenerated.

## Portal and phone (MUT-727, MUT-728; layout waits for Basel's wireframe pick)
- Issue from an Owed, a payment, or free-standing (client + matter required on a Malafat firm), credit notes, by Partners and Bookkeepers; Submitters see no Documents entry.
- Setup shown read-only with "Managed in Malafat" and "Open in Malafat" (existing copy family: "This office's name and members are managed in Malafat.").
- Unavailable issue states say why: two-step off (MTB3A's own, MUT-710 prompt), setup unfinished in Malafat ("Finish setup in Malafat"). MUT-722's hint points to Malafat on a Malafat firm.
- `invoicingWorthAsking` (portal) and `issue_offer_gate.dart`/`setup_hint_gate.dart` (phone) stop excluding `managedInMalafat` when the server answers setup with `managedBy`.

## Telemetry
Server-side (PostHog, release-only per ADR-236): `document_issued` gains `surface` (`portal|phone|malafat`) and `managedBy`; new `issuing_refused {reason, surface}`; `issuing_setup_changed {managedBy, field}` on Malafat writes; `firm_details_synced {fields}`. Events go in `docs/analytics/events.json` in the ticket that sends them.

## Plans and caps
MUT-1722 (in progress elsewhere): the Malafat profile runs at the Firm row; documents count against it as on any Business profile. MUT-1368 (ADR-512) keeps `isMalafatFirm` = `memberSyncAt` and excludes issuing from the accountant office's writes; nothing here conflicts. If MUT-1368 merges first, `profileTypeOf` checks in the gate read Business instead of null; the gate change in MUT-725 must use `isMalafatFirm`, not type.

## QA scenarios (release-qa; portal feature file `qa/features/portal/invoicing-malafat.yaml`, phone `qa/features/ios/invoicing-malafat.yaml` in Flutter)
1. `portal.invoicing-malafat.partner-issues-owed`: Partner on a Malafat firm opens an Owed, issues a tax invoice, the PDF opens with the matter line.
2. `portal.invoicing-malafat.bookkeeper-receipt-credit`: Bookkeeper issues a receipt on a payment, then a credit note on an invoice.
3. `portal.invoicing-malafat.free-standing`: Partner issues a free-standing invoice; without a matter the drawer will not issue.
4. `portal.invoicing-malafat.setup-read-only`: setup shows "Managed in Malafat" and no edit controls; "Open in Malafat" link present.
5. `portal.invoicing-malafat.submitter-none`: Submitter sees no Documents entry and no issue action.
6. `portal.invoicing-malafat.two-step-off`: with two-step off, the issue action says so and leads to turning it on.
7. Phone: the same six on QA iPhone (`ios.invoicing-malafat.*`), plus Documents due refreshes after issuing.
Server contract tests (no recording): delegated issue with/without step-up, replayed `jti`, wrong tenant, Submitter 403s, `managedBy` reads, `MANAGED_IN_MALAFAT` writes, firm-details sync applies to the next document only.

## Impact, i18n, cost
Two additive migrations (`issued_documents.projectId`; `integration_step_up_keys` + `step_up_jti`). New strings ar/en/he (portal) and ar/en (phone), through `arabic-copy-pass`. No new infra or paid service.

## Build order and the adversarial review (planner, 2026-12-11)
Order: MUT-724 (+ MUT-723 docs) → MUT-725 → MUT-1738 → MUT-1739 and MUT-726 → MUT-1740 → MUT-727, MUT-728 (after Basel's wireframe pick). Malafat (mac-2): MAL-1606 after MUT-724; MAL-1608 after MUT-1738; MAL-1609 after MUT-1739; MAL-1607 after MUT-726; MAL-1670 after MUT-1740.

Findings fixed in the plan:
1. Opening the gate would make the phone offer issuing on Malafat firms before MUT-728 (the phone keys on the setup answer). → `MALAFAT_FIRM_ISSUING` stays off until MUT-727 and MUT-728 ship; a before-release line records it.
2. With setup managed in Malafat, nothing can be issued until Malafat sends the firm details (`details` step). → MAL-1670 sends them on connect; the portal and phone show "Finish setup in Malafat" (`ISSUING_SETUP_INCOMPLETE`).
3. A long-lived token claim cannot prove a fresh two-step. → signed per-call step-up (ADR-513 d3); verification runs before idempotency, so each retry needs a new assertion.
4. MUT-1368 moves firms to the Business type. → every new check keys on `isMalafatFirm` (memberSyncAt), never on profile type.
5. MUT-305 R2's shared `canIssueOn` path serves non-Malafat firms. → their behaviour stays byte-identical; MUT-725 runs the existing issuing tests unchanged.
6. The role rule may change again. → one row (`FIRM_ROLE_MATRIX.issuing`) decides; no role logic elsewhere.
