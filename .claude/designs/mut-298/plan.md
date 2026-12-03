# MUT-298 Firm books — plan for the remaining children (epic-ops planner, mac-2, 2026-12-03)

Planner: plan-mut-298-mac2. Branch `plan/mut-298` (mini-crm, local only, never pushed).
Builds on, never re-opens: `.claude/designs/firm-books.md` (approved 2026-10-19: D1–D15, DR1–DR14, ADR-099),
`.claude/designs/mut-299-firm-books-wireframe.html` (approved frames for Members, approval queue, closed month),
`mut-305-firm-roles.md` (built), `mut-308-bills-api.md` (built, ADR-360), `mut-309-portal-bills.md` (built).
UX for the rest: `mut-298/ux.md` (U1–U10) and `mut-298/wireframes.html` (A/B/C for MUT-311 and MUT-313).

## 0. Where the epic stands

Done: MUT-299 brief, 300 firm switch, 302 VAT on expenses, 303 vendor learning, 304 portal OCR, 305 roles,
308 bills API, 309 portal bills, 310 phone bills, 557 Israeli allocation number, 801 roles cover bills.
MUT-314 moved to MUT-558 (period download, Done).

Backlog children and what holds each:

| Ticket | Holds it | Outcome of this plan |
|---|---|---|
| MUT-301 QR prefill | **Already delivered by MUT-490** (ZATCA + JoFotara TLV in `server/src/receipts/extract/qr-tlv.ts`, zxing-cpp in the sidecar, fixtures + bench) | Stays Backlog; recommend closing as duplicate (decision item) |
| MUT-306 invites/members | D13 lifted for it by Basel 2026-11-22 (after MUT-701; 5 staff per Firm subscription) | **Planned**, split into 306 (server) + 2 new UI tickets |
| MUT-307 approval | D13 pilot gate | Plan written; Backlog until Basel says the gate is passed |
| MUT-311 reimbursements | D13 + wireframe pick | Plan written; Backlog |
| MUT-312 month close | D13 | Plan written; Backlog |
| MUT-313 VAT summary | D13 + wireframe pick | Plan written; Backlog |
| MUT-315 e-invoice research | not gated (brief §19: "independent") | **Planned** |
| MUT-798 vendor credit | product rule (where the money sits, when it counts as spend) | Plan written with recommendation; Backlog until answered |
| MUT-799 accountant reads payables | product/permission rule | Plan written with recommendation; Backlog until answered |
| MUT-800 close covers bills | needs MUT-312 (D13) | Plan written; Backlog |

## 1. Shape (added to the epic)

**Problem.** Small firms collect receipts in WhatsApp, re-type them for the accountant, and can't see what they owe.
v1–v2 (capture, reading, VAT) and v4 bills are built. Firms can't yet add their own staff, check staff spending,
repay staff, lock a month, or hand over a VAT summary. The Firm plan (₪249, MUT-701) has sold "owner + 5 staff"
as coming soon since 2026-11-22.

**Who.** Owner of a small law/accounting office or agency (Ramallah, Amman, Gulf), its bookkeeper, its staff who spend.

**Jobs.**
- When I hire someone, I want to add them with a role from the portal, so they can submit receipts without me.
- When a staff member pays out of pocket, I want it counted once and owed to them until repaid.
- When the month is done, I want it locked so nobody changes what my accountant already has.
- When my accountant asks for VAT, I want one summary per currency with the rows behind it.

**Success (PostHog, opt-in MUT-152 events only):** `member_invited`, `invite_accepted` (time to accept),
`expense_decided` (approve/reject share), `staff_repaid`, `month_closed`, `month_reopened`, `vat_summary_opened`.
Firms with ≥1 staff member; months closed per firm; share of receipts needing no edit (MUT-252's 70%).

**v1 of the rest:** invites + members (306 + UI), then (after D13) approval, close, reimbursements, VAT summary,
close-covers-bills. **Later:** vendor credit (798), accountant payables (799), bulk approve (DR11), self-service firm
switch (MUT-960 "unify business and firm"). **Out:** see the brief (§ Out of scope).

**Risks.** (1) MUT-960 (unify business and firm, Backlog) will drop `firmEnabledAt`: every new gate goes through one
helper `teamFeaturesOn(org)` (today = `firmRoleOf` rule) so 960 changes one function. (2) Invite = account
creation by email: D3/D10 security rules are the contract. (3) Close lock adds a `FOR SHARE` read to firm writes:
measure in `test:db`.

**Open product questions** — one inbox decision item (Q1–Q5) plus the A/B/C pick:
- Q1 D13 status: is the pilot gate passed (or lifted) for 307/311/312/313/800? *Recommended: yes, lift it* —
  the Firm plan is on sale promising staff, and 305/308–310 already shipped.
- Q2 Bookkeeper's Arabic label "مسؤول الحسابات" instead of "محاسب" (U1). *Recommended: yes.*
- Q3 MUT-798: unallocated vendor money sits on the payment as "Our credit" per vendor and currency, and counts as
  spend only when applied to a bill. *Recommended: yes.*
- Q4 MUT-799: an accountant with access reads the firm's bills and payables (read-only), shown on the client books
  desk; not added to the period pack yet. *Recommended: yes.*
- Q5 MUT-301: close as duplicate of MUT-490. *Recommended: yes.*
- Pick: MUT-311/313 placement A/B/C (queued wireframe page). *Recommended: A.*

## 2. Build order

```
MUT-306 server ─┬─ MUT-1130 portal Members + accept page
                └─ MUT-1131 phone accept sheet + "Invited" in switcher
MUT-315 research (independent)
-- after Q1 (D13) --
MUT-307 approval ─┬─ MUT-311 reimbursements (also needs the pick)
MUT-312 close ────┼─ MUT-800 close covers bills
                  └─ MUT-313 VAT summary (needs the pick; uses 307's approval filter)
-- after Q3/Q4 -- MUT-798 vendor credit, MUT-799 accountant payables
```

Each later ticket rebases on whatever landed first; migrations are additive and ordered by merge.

## 3. Technical plans

Common to all: repo rules in `CLAUDE.md` (tests first, memory + Prisma store contract tests, `test:db`,
`openapi:check` with a version bump, ADR in `.claude/DECISIONS.md`, CHANGELOG, release-QA feature YAML with a
tagged spec). Every server write is in the store port; both stores implement it; the role matrix drift test
stays green. Heavy runs through `heavy`; `SENTRY_ENABLED=false POSTHOG_ENABLED=false`.

### MUT-306 · Server: invites, members, roles (Build: opus — auth, account creation, permissions. Size: M)

- **Data (migration `mut306_invitations`):** `SetupLinkPurpose.INVITE`; reuse `AccountSetupToken` (email-bound,
  nullable `userId`, as MUT-366 SIGNUP) for the token; new `Invitation(id, organizationId, email, role
  BOOKKEEPER|SUBMITTER|OWNER, invitedByUserId, setupTokenId, expiresAt, status PENDING|ACCEPTED|DECLINED|REVOKED|EXPIRED,
  createdAt, decidedAt)`; unique partial index `(organizationId, email) WHERE status='PENDING'`.
  Membership gets `pendingSince?` only if accept is separate from redeem; **decision: no pending membership row** —
  the Invitation row is the pending state, the Membership is created on accept (simpler, one source of truth).
- **Routes** (brief §12.2 names): `POST /v1/members/invitations` {email, role} (Idempotency-Key, `members:write`,
  rate limit 20/day per firm and 10/hour per owner via `rate-limit.ts`) → always 202 `{status:"sent", expiresAt}`
  (D3); `POST /v1/members/invitations/{id}/resend|revoke`; `GET /v1/members` extended with pending invitations
  (`kind: member|invitation`) for owners; `PATCH /v1/members/{userId}` {role} (If-Match; `memberships.setRole`
  from MUT-305, only an OWNER grants OWNER, `LAST_OWNER`); `DELETE /v1/members/{userId}` (ends that user's
  sessions scoped to the firm: revoke device sessions' profile selection, records stay attributed);
  `POST /v1/invitations/redeem` {token, password?} (new email → creates User + verified address; existing account →
  requires session of that email); `POST /v1/invitations/{id}/accept|decline`; `GET /v1/me` lists
  `invitations: [{id, firmName, role, invitedBy}]` for the "Invited" switcher state (DR12).
- **Gate:** one helper `teamFeaturesOn(org)` in `server/src/firm.ts` (= firm enabled or Malafat-synced, today's
  `firmRoleOf` rule); Malafat-synced firms answer 409 `CONFLICT` `MANAGED_IN_MALAFAT` (roster comes from Malafat).
- **Seat limit (Basel 2026-11-22: owner + 5 staff):** `PLAN_LIMITS` gains `members` (starter 0, solo 0, business 0,
  firm 5; operator-editable like the others via `plan-limits-store`). Counted: BOOKKEEPER + SUBMITTER memberships +
  PENDING invitations; owners/co-owners don't count (they're `partners`). Over → 409 `PLAN_LIMIT` `limit: 'members'`
  through `planLimitError`. Malafat-covered firms: no limit (no plan), as today.
- **Mail:** Resend `Mailer` (ADR-159, MUT-359). New template `firm-invite` (ar/en, the inviter's locale; one line + button),
  link only to the invitee's address (D10). Expiry 7 days.
- **Security:** never mint SETUP/RESET on an existing account (D3); token single-use, bound to email; same 202 for
  known/unknown email; audit `invitation.sent|resent|revoked|accepted|declined`, `member.role_changed|removed`.
  The no-self-registration test is updated deliberately (invite redemption is the one new path).
- **Records export** rule from MUT-305 (comment 12253) already enforced — add a test that a newly invited SUBMITTER
  can't export.
- **Tests first:** store contract (memory + Prisma) for invite lifecycle, seat count, last owner, uniqueness;
  route tests for every error; enumeration test (same body/timing class for known/unknown email); expiry; redeem
  for new and existing accounts; `test:db`. OpenAPI bump; ERROR_CODES unchanged except reasons.
- **Telemetry:** server emits nothing; clients send `member_invited`, `invite_accepted`.
- **ADR:** ADR-099 amendment "invites" (Invitation table as pending state; seat count rule).

### MUT-1130 · Portal: Firm › Members and the "Join {firm}?" page (Build: sonnet. Size: M)

Approved frame 3 + DR12, refined by `ux.md` §3.1 (U4 undo on role change, U9 no explainer sub-lines).
Firm nav item (owners and bookkeepers; bookkeepers see the list read-only). Invite drawer (email + role select) →
"Invitation sent" whatever happens; seat-limit refusal in the existing PlanLimitNotice shape. Rows: member, role
select (saves on change with Undo), Remove (in-place confirm); pending invites with expiry, Resend, Revoke.
Accept page: full-page "Join {firm}?" after sign-in (Accept / Decline); unusable link page (expired / used /
withdrawn). Switcher shows "Invited". Uses `src/hosted/pages/join` if it fits, else new `pages/members`.
QA: `qa/features/portal/members.yaml` ids `members.invite`, `members.accept`, `members.role-change`,
`members.seat-limit`, `members.last-owner`; ar RTL at 375 px; light/dark. Events `member_invited`,
`invite_accepted`. Depends on MUT-306.

### MUT-1131 · Phone: accept an invitation, "Invited" in the profile switcher (Build: sonnet. Size: M)

mutaba3a-flutter. Read `/v1/me` `invitations`; the switcher lists them as "Invited"; tapping opens a sheet
"Join {firm}?" Accept / Decline; after accept the firm appears with the role, submitter lands on Expenses (DR2).
Offline: the sheet says it needs a connection; nothing queued. ARB strings ar/en (copy deck `ux.md` §5).
QA: `qa/features/flutter/members.yaml` `members.accept` on QA iPhone. Depends on MUT-306.

### MUT-315 · Research: issuing e-invoices (Build: sonnet. Size: S)

Written comparison per country (Israel first per comment 2026-11-06: allocation numbers through registered
invoicing software; then ZATCA phase 2, JoFotara): obligations, certification, APIs, sandbox, cost, timeline, a
go/no-go with cost. Output `.claude/designs/mut-315-e-invoice-issuing.md` with sources and check dates. No build,
no compliance wording in product copy (D5). Web research time-boxed to 2 hours.

### MUT-307 · Approval (Build: opus — money totals correctness across every summary. Size: M) — waits on Q1

Brief §5 as written. Migration: Expense `approval` (default APPROVED), `decidedByUserId`, `decidedAt`,
`rejectionReason`; Organization `requireApproval`. `initialApprovalFor(role, org)` on the four creation paths
(POST expense, inbox file-as-expense, receipt approve, bill-payment posting → always APPROVED). `expenseWhere` /
`matchesExpense` gain `approval`; every money total passes APPROVED (summaries/expenses, group totals and excluded
totals, group summary, Home/Overview counts stay counts, period-pack report marks state). `POST
/v1/expenses/{id}/decision` (If-Match, `expenses:approve` scope added to the role matrix for OWNER/BOOKKEEPER;
drift test). DR9 resubmit (submitter edits REJECTED → PENDING). `PATCH /v1/profiles/{id}` `requireApproval`
(owner). Phone: approval pill on Recent, rejection reason, resubmit (U5); approving stays on portal. Portal:
"To approve" queue per frame 4 (DR8 a11y, no bulk DR11). Split at build time into server + portal + phone if the
builder prefers; QA `approval.flow`, `approval.reject-resubmit` (portal + flutter). Events `expense_decided`.
`PERIOD_CLOSED` on decisions arrives with MUT-312 (whichever lands second adds the check).

### MUT-312 · Month close (Build: opus — concurrency, transactional lock. Size: L) — waits on Q1

Brief §9. Migration `Organization.closedThroughMonth`. `assertOpenPeriod(org, ...dates)` behind the store port
inside the write transaction; firm writes take `SELECT … FOR SHARE` on the org row; close/reopen UPDATE it.
Covers expenses (old and new date on PATCH), approval decisions, receipt approve, inbox file-as-expense.
`POST /v1/close {month}` (only the next month; 409 `PENDING_EXPENSES` with ids ≤50 — DR10),
`POST /v1/close/reopen {month, reason}` (owner only, audited), `GET /v1/close`. New `PERIOD_CLOSED` (409) in
ERROR_CODES + OpenAPI; Malafat error mapping informed. Portal: Firm › Month close tab, ClosedMonthNotice inline
in drawers (DR4) with owner reopen link; Home "{Month} not closed" row from the 5th (U6), no amounts. Phone outbox
shows the sentence and keeps the entry editable (Change date / Delete). Concurrency test: a write racing a close
either lands before or is refused, never after. QA `close.refuse-and-reopen`, `close.blocked-pending`.
Events `month_closed`, `month_reopened`.

### MUT-800 · Close covers bills (Build: sonnet. Size: S) — after MUT-312

`assertOpenPeriod` added to `bills.create`, `bills.update` (old + new issueDate), `bills.softDelete`,
`bills.recordPayment` (paidOn), `bills.reversePayment` (payment's paidOn). Store contract tests both stores; phone
outbox already shows `PERIOD_CLOSED` once 312 lands. Closes TD-392.

### MUT-311 · Staff reimbursements (Build: opus — ledger correctness, no double count. Size: L) — waits on Q1 + pick

Brief §8.4. Migration: Expense `paidByUserId?`; Bill `kind VENDOR|STAFF` (default VENDOR), `memberUserId?`, CHECK
exactly one of vendorId/memberUserId by kind. When an out-of-pocket expense becomes APPROVED (create with approval
off, or decision), create a STAFF bill for the member in the same transaction (idempotent on expense id); deleting
or rejecting the expense before repayment soft-deletes the open staff bill; a repaid one refuses with
`POSTED_BY_BILL`-style `REIMBURSED`. STAFF bill payments post **no** expense (`posting.ts` branch); one payment
may allocate across several staff bills of one member (B308-5 analogue). `/v1/bills?kind=STAFF`; payables summary
splits vendor/staff per currency. Submitter reads only their own staff bills ("owed to me"). U2 default Paid by.
UI per Basel's pick (A recommended: Staff side of Spent › Bills). Phone: Paid by on capture + "Owed to me" line.
QA `reimburse.flow`, `reimburse.pending-not-owed`. Event `staff_repaid`.

### MUT-313 · VAT summary (Build: sonnet. Size: M) — waits on Q1 + pick

Brief §7/D9 invoice basis. `GET /v1/summaries/vat?from&to` per currency `{outputVatMinor, inputVatMinor,
netMinor, unrecordedCount}`; input = VAT on bills by issueDate + VAT on APPROVED expenses without
`billPaymentId`; output = VAT on receivables/income in range (existing VAT columns); reversed/deleted/pending
excluded; drill-down `GET /v1/summaries/vat/rows?…&side=input|output|unrecorded`. Period defaults to the profile's
VAT period setting (U7, `jurisdictions/il/vat-periods.ts`). Compliance copy guard (§14) extended to the new keys.
UI per the pick (A recommended: a VAT strip on the Owed page). QA `vat.summary`. Event `vat_summary_opened`.

### MUT-798 · Vendor credit (Build: opus — money allocation. Size: M) — waits on Q3

Per Q3 recommendation: `POST /v1/bill-payments` accepts `vendorId` with unallocated remainder (replaces B308-4 for
vendor payments; still one vendor, one currency); `BillPayment.unallocatedMinor` derived; `POST
/v1/bill-payments/{id}/allocate` applies credit to a bill later and posts the expense then (spend counted once, at
application); reversal of a partly applied payment reverses its posted expenses. Payables summary adds `creditMinor`
per vendor per currency, never netted (U8). Portal "Use credit" in the bill pay pane (bill's currency only).

### MUT-799 · Accountant reads payables (Build: sonnet. Size: S) — waits on Q4

Per Q4 recommendation: `bills` added to `ACCOUNTANT_DOMAINS` read-only; `accountant-route-matrix.test.ts` lists
the GETs; writes 403 `ACCOUNTANT_READ_ONLY`; client books desk shows "We owe" per currency for a firm client
(no totals on the desk home row, a count of overdue bills). Period pack unchanged. Closes TD-390.

## 4. Adversarial review (plan-eng-review checklist, by the planner)

1. *Invites leak account existence?* Same 202 and same work path for known/unknown (D3); test asserts identical body.
2. *Seat race:* two invites at once past the limit → count under the org row lock (`lockOrganization`).
3. *Removed member's phone outbox* keeps sending → server refuses 403 (no membership); the outbox shows "You're no
   longer in {firm}" and keeps the entry exportable. Added to MUT-1131 AC.
4. *MUT-960 drops the firm flag* → single `teamFeaturesOn` helper (risk 1).
5. *Approval vs posting:* bill-payment posted expenses always APPROVED, else payables and spend disagree. Test.
6. *Close lock deadlock:* FOR SHARE on writes + UPDATE on close only; no write takes the org row FOR UPDATE except
   existing `lockOrganization` callers — 312 must audit those (allocation) for lock order: org row first, always.
7. *Staff bill on approval toggled off later:* PENDING rows stay pending (brief §5.3), so no staff bill until decided. Test.
8. *VAT double count:* bills' VAT by issue date, posted expenses excluded (D9). Test with a half-paid bill.
9. *Copy:* no explainer lines (U9), no amounts on Home rows, compliance guard on new keys.

## 5. Records

- Jira (2026-12-03): MUT-1130 and MUT-1131 created (MUT-306 blocks both); MUT-306 rewritten; plan comments on
  306, 1130, 1131, 315, 307, 311, 312, 313, 798, 799, 800; MUT-301 marked as delivered by MUT-490.
- Planned: MUT-306, MUT-1130, MUT-1131, MUT-315 and the epic.
- Basel's inbox: decision `mut-298-1203063021-mac-2` (Q1–Q5); A/B/C pick queued at
  `~/Work/tools/epic-ops/state/publish-queue/MUT-298-wireframes.{html,json}`.
