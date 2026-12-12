# Design brief: one business profile, plans rest on limits (no "firm" kind)

Status: Part I approved (D1–D7); Part II (§11–§22) joint design for MUT-1428, planned 2026-12-11 by the epic-ops planner, product decisions by Basel in MUT-1428 comments 16177, 16755, 17074, 17076. Date: 2026-11-29; amended 2026-12-10 (§2a, D5 to D7 decided by Basel 2026-12-10). Ticket: none yet (propose an epic under the plans work, MUT-702/731/949).
Origin: Basel, 2026-11-29: "remove the separation between business and firm; pricing and plans rest on invoice/scan limits, roles, users, members, not on naming."

## 1. Problem

Today a business becomes a "firm" through a flag (`Organization.firmEnabledAt`, ADR-099 decision 1, MUT-300): the owner asks (`POST /v1/profiles/{id}/firm-request`), an operator enables it (`/v1/operator/firm-requests/*`, `OperatorFirmsPage`). The flag switches on roles (OWNER / BOOKKEEPER / SUBMITTER), expense approval, bills, month close and invites. Firm features never key off `ProfileType`, so the code already treats firm as a capability, not a kind. What remains is a gate with a name:

- a manual operator step before a paying person can add a bookkeeper;
- two words for one thing in the UI, the API (`firm`), analytics (`VERDICT_PROFILE_KINDS` has FIRM) and Malafat (MUT-721: "Malafat binds only to Firm profiles");
- a plan tier called Firm (₪249) that people read as "the kind of profile I need", while what it sells is limits.

## 2. Proposal

**One kind of profile: Business** (plus the built-in Personal one). A business is capable of everything a firm is today. What a person gets is decided by their plan's limits and by facts about the profile (does it have members), never by a flag someone has to switch on.

1. **Capabilities from facts.** Roles exist as soon as a profile has a second person. Inviting a member is the act that "turns on the team"; no request, no operator.
2. **Settings, not modes.** Expense approval (off by default), month close and bills are per-profile settings any owner can reach. Approval and month close only matter once there are members, so the settings stay out of sight until then (no explainer text).
3. **Plans are limit tables.** Add the missing axis, members, to `PLAN_LIMITS` (data, operator-editable under MUT-949). Plan names stay as labels; nothing in the code branches on a plan's name except through its limits and `PLAN_FEATURES`.
4. **Malafat is its own axis**, not a profile kind: "connected to Malafat" (Integration MALAFAT, `memberSyncAt`, `writerOfRecord`). It may bind to any owned Business profile that is not the built-in Personal one. MUT-721 changes from "Firm only" to "Business only".

## 2a. Amendment 2026-12-10 (Basel): team access is a per-user flag, only on Business profiles

Basel, 2026-12-10: "not only firms: a business-profile setting like invite teams, and a user flag to turn the feature on for them or not; personal profiles stay personal."

- **A per-user feature flag `team_access`** (`UserFeatureGrant`, `server/src/features.ts`, granted by the operator, off until granted), checked on the profile's **owner**, like `invoicing` (MUT-568) and `accountant_access` (MUT-577): co-owners, bookkeepers and submitters see what the owner's flag allows. It replaces "an operator enables firm features on this profile" and the owner's firm request.
- **Only Business profiles.** The built-in personal profile and any profile typed PERSONAL never take members (409 `PERSONAL_PROFILE` / `NOT_BUSINESS`, as owner-invites already refuse). They stay personal whatever the flag says.
- **Where the owner meets it:** a "Team" section on the Business profile (the Members section of §5), shown once the owner holds the flag. Invite Bookkeeper or Submitter, remove, resend, revoke: the MUT-306/MUT-1130 flow, unchanged. A person without the flag sees nothing.
- **The gate:** `teamFeaturesOn(organization)` becomes `teamFeaturesOn(organization, ownerHasTeamAccess)`: on for a Business profile whose owner holds `team_access`, or whose members Malafat syncs (`memberSyncAt`). Members already on a profile keep their roles if the owner's flag is later removed (invites stop, existing members stay; D6, decided).
- **Plans stay the second gate.** Once MUT-959 lands, the `members` limit and `PLAN_FEATURES` still apply on top: the flag says "may use teams", the plan says "how many". During the pilot the flag alone is enough (no plan check).
- **Operator:** the existing per-user feature screen gains `team_access` (label, sub and turn-off copy in `hosted.operator.features.team_access.*`). The Firms screen and the firm request are removed by MUT-960.

### 2b. What `firmEnabledAt` does today, and what replaces it (for D5)

The flag started as "this business is a firm" and now carries four unrelated jobs:

| Job | Where it reads the flag | Replacement |
|---|---|---|
| Team: roles, invites, members, default role of a new membership (`BOOKKEEPER` instead of `OWNER`) | `teamFeaturesOn`, `firmRoleOf`, `roleForNewMembership` | `team_access` on the owner (§2a); the role comes from the invitation, never from a default |
| Approval and month close | `approvalRequired`, `periodLockApplies` | per-profile settings; they matter only while a profile has members, so they stay out of sight until then; the month lock stays on while a watermark is set (already true today) |
| Books-grade fields: VAT and allocation number on expenses, vendor VAT defaults, "can't claim" counts on the accountant desk | `expenseContextOf().firm`, `vendorDefaults`, `clientDeskCounts` | Business profile type (what Bills did in MUT-1448/ADR-480: "business profiles only; firm-only before"); nothing to do with teams |
| Malafat sync turns it on as a side effect | `prisma.ts` integration enable | not needed: `memberSyncAt` already opens teams |

Decided (D5, Basel 2026-12-10): retire `firmEnabledAt`. It has already stopped being the gate for Bills, and the books-grade fields were never about teams. After this, "firm" survives only as a plan label and Malafat's own word.

## 3. Plan limits (numbers are proposals; Basel sets them)

| Limit | Starter | Solo | Business | Firm |
|---|---|---|---|---|
| businesses | 1 | 1 | 3 | 6 |
| partners (co-owners) | 0 | 0 | 2 | 2 |
| **members** (Bookkeeper and Submitter seats, new) | 0 | 0 | 3 | 15 |
| documents / month | 3 | 50 | 250 | 1000 |
| scans / month | 12 | 100 | 500 | 2000 |
| Tax Authority connection | no | yes | yes | yes |

- Members count per person (the plan holder), across their businesses, like `businesses`; to confirm against how partners are counted.
- Hitting `members` returns 409 `PLAN_LIMIT` with `limit: 'members'` and the next plan, exactly like partners, documents and scans (`plan-limit.ts`, `MESSAGES`).
- Malafat-covered profiles carry no plan and no limits, as today (`source = MALAFAT`).
- Approval, month close, bills, VAT, approval flow: no separate gate. Decision D2.

## 4. Migration

Data:
- Drop `firmEnabledAt`, `firmRequestedAt`, `firmRequestedByUserId` (and their CHECKs) after a release in which nothing reads them. Existing firms need no data change: their memberships, roles, approval setting and `closedThroughMonth` already live on their own columns.
- A profile with firm on and no members today simply becomes a business with the same settings.
- Pending firm requests: cleared by the migration; the person just invites. Operator firm-request list is removed.
- Operator-provisioned firms (no `ownerUserId`, `kind: 'FIRM'` in `personal-profile.ts`) become businesses with an OWNER member; check each with `profile-rows.sh` before dropping the kind.

API and contract:
- `firm: boolean` and `firmRequestedAt` leave `HostedProfile` and `/v1/me` access; `type` stays `PERSONAL | BUSINESS`. Two-step contract bump: stop sending, then remove (older phone builds still read `firm`; check the minimum supported app).
- Remove `POST /v1/profiles/{id}/firm-request` and `/v1/operator/firm-requests/*` after the phone no longer calls them.
- Analytics: `VERDICT_PROFILE_KINDS` drops FIRM; keep history readable.

Billing:
- Plan tiers (SOLO / BUSINESS / FIRM / ACCOUNTANT) stay as they are, with stored subscriptions untouched. Open question D3: `FIRM` subscriptions that are bound to an organization (`FIRM_WITHOUT_ORG` in `stripe/mirror.ts`) versus person-level plans. Audit before changing the binding.

## 5. Wording

| Today | Becomes |
|---|---|
| "Firm features", "Request firm", "Firm enabled" | gone; a "Members" section on the business (Arabic «الفريق», to confirm; Hebrew to translate) |
| "Firm profile" label under a profile's name | "Business" |
| "Malafat firm" | "Connected to Malafat" (Malafat's own word for its customers stays Malafat's) |
| Plan name "Firm" | stays as the plan label; the plans page lists its limits |

Copy rules: minimal (Basel 2026-11-26), Arabic first, no "how it works" hints, i18n keys only; keep the Matter label «الملف».

## 6. Scope

Server: schema + migration, `writability.ts` and `firm-roles.ts` (role matrix keyed by membership, not flag), `plans.ts` + `plan-limit.ts` (members), invite and member routes, operator routes and screens, summaries verdict kinds, Stripe mirror audit.
Portal: remove the firm request in `profileRules.ts` (`firmRequestState`), `YouProfiles`, members UI, operator Firms page, plan page rows, i18n ar/en/he.
Phone: stop reading `firm`, members UI, copy. Separate checkout.
Not in scope: Malafat repo (contract notes only), website, pricing numbers beyond §3.
Count: 47 files under `server/src` and `src/hosted` mention the firm flag today; the build session starts with that audit.

## 7. Interaction with in-flight work

- MUT-712/713 are written for "Firm profiles". Sequence this after MUT-712 merges. Until then, MUT-712 should read capability through one helper rather than add new `firmEnabledAt` checks.
- MUT-721 and the MUT-723 role table are re-worded, not re-designed.

## 8. QA scenarios (release-qa, `portal` and `ios`)

1. Owner of a plain business invites a Bookkeeper; no request or operator step; the member sees expenses only as the role allows.
2. Business at its members limit invites one more; refused with the plan prompt naming the next plan.
3. Owner turns on approval; a Submitter's expense waits; an Owner approves it.
4. Existing former-firm profile opens with its roles, approval setting and closed months intact.
5. Malafat-connected business still shows name, type and members as read-only and takes money by role (MUT-712 rules).

## 9. Decisions for Basel

- D1: members numbers in §3.
- D2: approval, month close and bills open to every business (default), or Business and up only?
- D3: do FIRM subscriptions stay bound to one organization, or become person-level like the other tiers?
- D4: Arabic and Hebrew word for the members section.
- D5 DECIDED (Basel, 2026-12-10): retire `firmEnabledAt` as in §2b (team to `team_access`, books-grade fields to Business type, approval and month close to settings).
- D6 DECIDED: when an owner's `team_access` is removed, existing members keep their access; only new invites stop.
- D7 DECIDED: the flag alone is enough during the pilot; the plan `members` limit (MUT-959) is switched on later.
- Open: §3 numbers here (members Business 3, Firm 15) differ from MUT-959's text (2 and 6, "approved 2026-11-29"). Confirm which stands.

## 10. Override log

Overrides ADR-099 decision 1 ("a firm is an organization with `firmEnabledAt`, enabled by an operator") and the MUT-300 request flow; since 2026-12-10 the replacement is the per-user `team_access` flag on a Business profile's owner (§2a), not capability from membership alone. Does not touch ADR-099 roles, approval, bills or month close, only who may turn them on. Adjusts MUT-721 (Malafat binds to Business, not Firm).

---

# Part II — One account for the accountant: the office is a business, clients' books are where it works (MUT-1428, 2026-12-11)

Epic MUT-1368. Joins MUT-1428 (design), MUT-959–963, MUT-839, MUT-843, MUT-846, MUT-747 (Accountant plan, price later), MUT-1721 (30-day trial), MUT-1722 (Malafat at Firm caps), and re-plans MUT-1540 (office staff, account manager; children MUT-1547–1552). Shape, research and UX: `.claude/designs/mut-1368/` (`shape.md`, `research.md`, `ux.md`, `wireframes.html`). ADR: ADR-512 (proposed, renumber at merge).

Where Part I and Part II differ, Part II wins: §3's numbers are replaced by §13, and D3 is answered by §13.3.

## 11. Decided by Basel (not asked again)

| # | Decision | Source |
|---|---|---|
| B1 | One staff model: the accountant's office **is** the office's own Business profile; office staff are that business's members (`team_access`). | 17074 |
| B2 | One person plan; the desk is free; clients never count. | 17074 |
| B3 | Desk placement per ADR-472: Client books stays a corner in the portal and a row in More on the phone; the office is a profile in the chip. | 16177, 17074 |
| B4 | Members / co-owners: Starter 0/0, Solo 0/0, Business 2/2, Firm 5/3, Accountant 5/3. | 17076 |
| B5 | Accountant plan now: a custom plan (desk, client books, the office's own books), subscribed at 0, Firm-level caps; client books uncapped; MUT-747 sets the price. | 17076 |
| B6 | A Firm subscription is no longer bound to one business (MUT-962). | 17076 |
| B7 | Malafat covers only the connected profile, at Firm caps; the person's other profiles follow their own plan (MUT-1722). | 17076 |
| B8 | New self-service and owner-invite co-owner sign-ups get 30 days of Business (MUT-1721). | 17076, memory |
| B9 | Default accountant view = clients and their books; the accountant **records and amends** for clients. Overrides ADR-245 (read-only) and closes desk v2 Part C (C1). | 17076 |
| B10 | A separate "bill clients" entry; the client book ↔ office customer link is a must, top priority. | 17076 |
| B11 | A separate view for the office's own books, tertiary. | 17076 |
| B12 | MUT-1540's 2026-12-09 decisions stand: the client owner never sees which staff member has access; staff count is metered, no seat limit; client numbers, ranges and notes belong to the office. | MUT-1540 |

## 12. The model in one picture

```
Person (User) ── plan: ACCOUNTANT (₪0 subscription, Firm caps)
   │ owner/co-owner
   ▼
Office = Business profile (Organization, type BUSINESS, accountantOffice = true)
   ├─ members: partners = OWNER (≤3 co-owners), staff = BOOKKEEPER/SUBMITTER (≤5)
   ├─ its own books (expenses, income, customers…)  ← "Office books", tertiary
   ├─ customers ── Customer "Cohen Ltd" ◄──────┐ link (B10)
   └─ client grants (AccountantGrant.officeId) │
          └─ client profile "Cohen Ltd" ───────┘  (AccountantClientRecord.officeId + customerId)
                 ├─ client number, notes (office's)
                 ├─ account manager (an office member)
                 └─ fee (cadence, amount) → posts owed income on the office's books
```

## 13. Plans

1. **The limits table** (data, MUT-950 resolver `plan-limits.ts`; code `PLAN_LIMITS` as fallback). `members` already exists end to end (`PlanLimits.members`, `LIMIT_FIELDS`, `firm-members.ts` `seatsOf`, `firm.ts` `staffSeatsUsed`/`takesStaffSeat`, 409 `PLAN_LIMIT` `limit: members`); MUT-959 changes numbers and the gate, not the mechanism: `partners` (co-owners) Starter 0, Solo 0, Business 2, Firm 3, Accountant 3; `members` Starter 0, Solo 0, Business 2, Firm 5, Accountant 5. Today's code has `business.members 0`, `firm.partners 2`: both change. Members count per profile owner across their businesses (like `businesses`), pending invites included; owners never count as members.
2. **The Accountant plan reaches profiles** (amends ADR-251 d2; today `profileFacts` strips every ACCOUNTANT fact and `LIMITED_PLANS` has no accountant row): an ACCOUNTANT subscription now entitles the person's own Business profiles with the Firm row of limits (a new `accountant` row in the limits data, seeded equal to Firm, editable on its own). Client books stay outside every count and cap; `ACCOUNTANT_PLAN`'s client cap (ADR-251 d3/d4) is retired: `clientBooks.cap` is always null.
3. **Subscribed at 0** (B5): a Stripe product `tier: accountant` with a ₪0/$0 monthly price (`accountant_pilot_monthly_{ils,usd}`), Checkout with `payment_method_collection: 'if_required'`, so no card is asked. Offered once the operator approves the accountant (`accountant_access`), from the accountant set-up's last step and from You › Plan. Later price changes move these subscriptions with a Stripe price migration (MUT-747).
4. **Firm is a person's plan** (B6, MUT-962): `BillingSubscription.organizationId` stops being written, FIRM entitles the payer's profiles like Business; existing bound rows migrate (before/after coverage per profile).
5. **Co-owner coverage** (MUT-839, decided): a co-owned profile is covered by its creator's plan only (Basel 2026-12-11; MUT-839 won't do). MUT-846 warns co-owners whenever that coverage is ending.
6. **Malafat** (B7, MUT-1722): `MALAFAT` entitlement carries the Firm row; the Malafat profile never counts toward the person's own `businesses`; `currentPlanOf` keeps ignoring it.
7. **Trial** (B8, MUT-1721): self-service (`auth/self-service.ts` `signupAccountOutcome`) and owner-invite (`routes/owner-invites.ts:544`, `OWNER_INVITE_SIGNUP_TRIAL`) sign-ups start a BUSINESS trial even with `STARTER_PLAN` on; `TRIAL_DAYS` 14 → 30 (`billing/entitlement.ts:77`), then Starter (`starterOrReadOnly`). `TRIAL_LOCK_DAYS` stays 30 for the pre-Starter path. Trial mails re-dated.

## 14. The office

0. **Access is the office profile's, by invitation.** A client's grant names the office profile (`officeOrganizationId`); the invite goes to the office (by its email or the office's invite link), any office owner accepts, and `accountantUserId` is only who accepted (audit). No person ever holds a client grant. People reach clients only by being invited to the office profile (members).
1. **What marks it.** `organizations.accountantOfficeAt` (timestamp, null = not an office). Set when an approved accountant names their office at set-up (`/setup` accountant step, MUT-1400) or picks one of their owned Business profiles. One office per person as owner; a person may be staff in another office.
2. **No profile yet** (decided, Basel 2026-12-11): set-up creates the Business profile from the office name and tax identity they enter; it appears in the chip like any profile.
3. **Who works the desk.** Every member of the office profile with `team_access` on its owner. Partners = OWNER memberships (co-owners). Staff = BOOKKEEPER (records in clients' books) or SUBMITTER (no desk access; submits office expenses only).
4. **What moves to the office** (MUT-1540 B12): `accountant_grants.officeOrganizationId` (who holds the access), `accountant_client_records` keyed `(officeOrganizationId, organizationId)`, `accountant_numbering_ranges` keyed `(officeOrganizationId, category)`, VAT-period and message settings. `accountantUserId` stays on the grant as "accepted by" (audit, and the office-of-one fallback during migration).
5. **Migration.** Each accountant with an ACTIVE or PENDING grant gets an office: their one owned Business profile, else a new one named from their accountant set-up. Rows are copied, then reads switch, then the old keys are dropped one release later. Reversible until the drop. Pilot: verify per row with `profile-rows.sh`.
6. **Staff metering.** `office_member_count` is derived (count of memberships), recorded daily in `plan_usage` for limits later; no seat limit now. The Accountant plan's `members 5` is the only cap.

## 15. Who opens which client (MUT-1540)

1. `accountant_client_records.managerUserId` (an office member or null).
2. Partners (office OWNERs) open every client. Staff (BOOKKEEPER) open the clients they manage. An owner may switch "all clients" on for a staff member (`office_member_scopes.allClients`), for the auditor (decided, Basel 2026-12-11).
3. `selectProfile`'s accountant branch: the person is a member of an office that holds an ACTIVE grant on the named profile, and is an owner, or the manager, or all-clients. Anything else is the same 404 as a profile that was never theirs.
4. The client owner sees the office (its name), never staff names (B12). Audit rows on the client's profile name the office; the staff member's id is kept in the office's own audit.
5. Removing a member unassigns their clients (owners get them); bulk reassign is one transaction.
6. Alerts for a client (message replies, VAT-period reviews, receipts by email, books-check notices) go to its manager, else every office owner. Quiet hours unchanged.

## 16. Writing for clients (B9; overrides ADR-245 d3, closes desk v2 Part C1)

1. **The grant carries a level**: `accountant_grants.canWrite` (boolean). New invites: on by default, with a switch on the owner's invite and in Sharing. Existing grants become writing on the day it ships, with one notice to each client owner and the switch to turn it off in Sharing (decided, Basel 2026-12-11).
2. **Why the profile path, not `/v1/clients` doors.** Today's accountant writes (payroll ADR-395, VAT periods ADR-343, tax identity ADR-474) are separate `/v1/clients/{profileId}/…` routes on the unguarded store. That fits one narrow job each; recording and amending entries would duplicate every expense, income, payment, customer and receipt route. So the office writes through the same profile routes the owner uses (`X-Mutaba3a-Profile` = the client), and the three refusal layers become an allowlist. The existing `/v1/clients` doors stay.
3. **One gate, an allowlist of areas.** `assertAccountantMayCall` lets a write through only when the grant can write and the route's `requireScope` tags are all in `ACCOUNTANT_WRITE_SCOPES`: expenses, attachments/receipts, income, payments, receivables (owed), customers, vendors, categories, inbox filing, statements import, month close (already decided 2026-12-10 #8). Never: issuing tax documents (Part C2), sharing, members, billing, profile settings, tax identity (its own door, ADR-474), delete profile, Malafat. The store guard (layer 3) takes the same allowlist. An untagged write is refused, so a new route stays closed until tagged.
   Touches: `AccountantGrant.canWrite`, `accountantScopes(grant)` (`writability.ts` `ACCOUNTANT_DOMAINS` gains `:write` for the allowlisted domains), `assertAccountantMayCall`, `accountantStoreGuard` (`store-guard.ts`), route tags, and an accountant-aware branch where code asks `firmRoleOf`/`ownsProfile`/money roles (the office acts with BOOKKEEPER-equivalent money rights, never OWNER rights). Portal and phone stop treating `ACCOUNTANT_READ_ONLY` as "always" and read `canWrite`.
   Decided (Basel 2026-12-11): with writing on, the office sees every expense, not only those with a receipt (ADR-258's narrow lifts for writing grants), so it can find and fix what it recorded.
4. **Writer of record.** Every row the office writes carries `createdByUserId` / `updatedByUserId` (the person; `createdByUserId` exists on Expense, Payment, Bill, BillPayment and ADJUSTMENT receivables today, added where missing: Income, Customer, Attachment) and `actingOfficeId`; the client sees an "office wrote this" icon on the row (tooltip / long-press carries "Added by ‹office›", per MUT-1142's source-behind-an-icon rule) and the full line with date and 24-hour time in the drawer and history. The icon is ordered from Claude Design (moments pass). Audit `accountant.recorded`, `accountant.amended`, `accountant.deleted` on the client's profile with the office id.
5. **Whose plan.** The client's: writes count against the client profile's caps (documents, scans); a LOCKED or READ_ONLY client is read-only for the office too (ADR-181 door unchanged).
6. **Closed month.** The office writes inside an open month; a closed month refuses as for the owner (ADR-099 lock); the office may reopen (decision #8).
7. **Telemetry.** `accountant_entry_recorded`, `accountant_entry_amended` with `area`, never names or amounts.

## 17. Bill clients (B10, top priority)

1. **The link.** `accountant_client_records.customerId` → a `Customer` on the office profile. Unique per office. Made automatically when a grant is accepted (or by migration for existing clients): match an office customer by tax ID (digest of the client's sealed ID, ADR-474) else by exact name, else create one from the client's tax identity (legal name, business number, type). The office can relink or unlink in the client drawer. Unlinking never deletes the customer.
2. **Both ways.** The API carries the office's owed figure per client; the desk shows only a «أتعاب متأخرة» chip when the client's fees are late (status only when wrong); amounts live on Bill clients, per row, never summed. The office customer page shows "Client book ›".
3. **Fees.** A fee per client: amount (minor units, currency, VAT treatment), cadence `MONTHLY | BIMONTHLY | YEARLY`, start month, billing day; or none (per service only). Built on the retainer engine (`Agreement` RECURRING + `RetainerCharge` + `RetainerVersion`, `retainers/schedule.ts` `chargeMonths`, unique per agreement and service month): `agreements.intervalMonths` (1, 2, 12; CHECK, default 1) makes `chargeMonths` step by the interval from `startMonth`; `amountMinor` stays the amount per charge. No other cadence code exists today (no quarterly/annual). The agreement's project is one auto-created matter per linked client («خدمات محاسبة», hidden from the projects flag's UI).
4. **Per service.** A one-off charge on the client: an owed entry on the office's books for the linked customer, with a label (e.g. «تقرير سنوي»).
5. **What billing makes.** Owed income (`Receivable`) on the office's books, dated the billing day; it shows in the office's Income › Owed like any owed income. Issuing the tax document for it is the office's normal To issue flow (MUT-1585), never automatic. Billing adds owed income only (decided, Basel 2026-12-11); a batch "issue all for this period" comes later.
6. **Bill clients view.** Reached from the desk (a tab or a corner, by the wireframe pick): clients with fee, cadence, next billing, owed to the office; set fee, add a one-off charge. No totals strip (money totals stay off home; this is a page, per-row amounts only).

## 18. The office's own books (B11)

The office profile in the chip, like any Business profile: Home, Income, Expenses, Customers. Nothing new beyond the Bill clients link landing there. The office's Team section (members, roles, manager counts) is its profile settings page (ADR-472), not a desk page; MUT-1551's "Team page in the desk" is replaced by the profile's Team section, with a shortcut from the desk.

## 19. Navigation

- **Portal:** a person who has an office lands on Client books (`/client-books`) after sign-in, and returns there from a client book with Back. The corner stays (ADR-472 d1). Inside a client book: the client's name and a "Client book" band replace the chip (the chip still switches to the office or other profiles). Exact layout: the wireframe pick. The desk splits and filters by business type (ADR-474), with All / My clients; the arrows follow the current split.
- **Phone:** Client books in ✦ More (ADR-472 / MUT-1657). Phone v1 for the office: open a client's book, record an expense from a receipt, see it marked; Bill clients and Team stay web for now (Basel 2026-12-11, accountant mainly on web).
- **Client side (phone and portal):** "Added by ‹office›" on rows; Sharing shows the office and the write switch.

## 20. API and contract (one bump per ticket, additive first)

- `/v1/me`: `office {profileId, role, scope}` for desk members; `clients[]` rows gain `managerUserId`, `canWrite`, `customerId`; `clientBooks.cap` always null.
- `/v1/offices/{id}/members` reuses `/v1/profiles/{id}/members` (MUT-306/1130) — no new members API. New: `PUT /v1/clients/{id}/manager`, `POST /v1/clients/manager-reassign`, `PUT /v1/clients/{id}/customer-link`, `GET|PUT /v1/clients/{id}/fee`, `POST /v1/clients/{id}/charges`, `GET /v1/clients/billing`.
- `HostedProfile`: `accountantOffice: boolean`; `firm` stops (Part I §4, two steps).
- Rows written by an office: `createdBy {kind: 'office', name}` on expense, income, payment, receivable, customer reads.

## 21. Flags

`TEAM_ACCESS` is the per-user flag (MUT-959). New server switches (Terraform, default off): `ACCOUNTANT_OFFICE` (office, staff, managers, alerts), `ACCOUNTANT_WRITE` (§16), `CLIENT_FEES` (§17). Off = today's behaviour exactly. The 30-day trial and plan numbers need no flag (config + data).

## 22. QA scenarios (release-qa `portal`, and `ios` where marked)

1. *Office of five*: an approved accountant names the office at set-up; the office profile appears in the chip; they invite a co-owner partner and three staff; the sixth member is refused with the plan named.
2. *Manager per client*: an owner sets a manager; that staff member sees only their clients under "My clients"; another staff member opening the client by URL gets not-found.
3. *Alerts follow the manager*: a client replies to a message; the manager is notified, the other staff member is not.
4. *Record for a client* (portal + ios): the office opens a client book, records an expense from a receipt, amends its amount; the client sees "Added by ‹office›" on the row.
5. *Write limits*: inside a client book there is no issue-document action and no Sharing; a closed month refuses the edit until reopened.
6. *Client turns writing off*: the owner switches writing off in Sharing; the office can still read, and its record button is gone.
7. *Link and bill*: accepting a new client creates the office customer with the client's name and number; a monthly fee posts owed income on the office's books on the billing day; a bimonthly fee skips the odd month; a one-off charge posts once.
8. *Office books*: switching to the office profile shows its own income with the posted fees.
9. *Business team without an operator* (Part I scenarios 1–4, with §13 numbers): a Business owner with `team_access` invites two members; the third is refused naming Firm.
10. *Accountant plan at 0*: the accountant subscribes with no card; Billing shows the Accountant plan at 0; their office profile has Firm caps.
11. *Malafat at Firm caps*: a Malafat profile at Firm's document cap is refused; the person's other business stays on its own plan.
12. *Trial*: a new self-service sign-up shows Business, 30 days; an owner-invite co-owner sign-up too.
13. *Migration*: an existing accountant keeps every client, number, note and range, now under their office.
