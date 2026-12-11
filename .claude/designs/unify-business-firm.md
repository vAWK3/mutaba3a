# Design brief: one business profile, plans rest on limits (no "firm" kind)

Status: DRAFT for Basel's approval. Date: 2026-11-29; amended 2026-12-10 (§2a, D5 to D7 decided by Basel 2026-12-10). Ticket: none yet (propose an epic under the plans work, MUT-702/731/949).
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
