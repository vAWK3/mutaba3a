# BAR-39 Team service v0: one team per business (ADMIN/MEMBER)

Status: DRAFT for Basel's approval (2026-12-20). No code written.
Source: ADR-711 d1 to d3, d9, d10; ADR-541; Jira BAR-39 (epic BAR-37, plan BAR-38, Confluence PM page 45580289 section 13).
Depends on: MUT-1875 (Terraform import of `barmajiyat-identity`). Does not wait for MUT-1753 or MAL-1691.
Not this: the employee directory (MUT-1882, MUT-1822), app roles, the backfill and MIRROR outbox (BAR-46), Mthool screen (BAR-47).

## 1. Problem

Who may open a business is stored twice: Malafat's tenant users and MTB3A's members, filled by Malafat's push (`PUT /v1/integration/members`, MUT-594). A removal reaches MTB3A only when the push runs. v0 is the one place that answers "who is on this business's team", reachable from both apps, with removal effective in every app within one minute.

## 2. Acceptance criteria (from BAR-39)

1. A person added once can open the business in MTB3A and Malafat with the role each app gives them.
2. A person removed once is refused in every app for that business within one minute (open sessions and delegated tokens included) and keeps their other businesses.
3. A role change in one app does not change the role in the other.
4. No member list is pushed between apps (the push is deleted in R4).
5. Admin removal waits for another admin's approval; member removal is immediate; the owner and the last ADMIN are refused.
6. Every change writes an audit line and an event.

## 3. Proposed solution

A Cloud Run service `team-service` in `barmajiyat-identity`, Firestore in an EU region (europe-west1, where MTB3A production runs), min instances 0.

### Data (Firestore)

| Collection | Key | Fields |
|---|---|---|
| `orgs/{orgId}` | orgId = MTB3A profile id | `ownerRef`, `source` (LEGACY, MIRROR, TEAM; used by BAR-46), `createdAt` |
| `orgs/{orgId}/members/{memberId}` | uid, or `memberRef` until claimed | `uid?`, `memberRef?` (MTB3A user id), `role` ADMIN or MEMBER, `status` INVITED, ACTIVE, REMOVED, `invitedBy`, `addedAt`, `removedAt?`, `removedBy?` |
| `orgs/{orgId}/requests/{id}` | | `kind` REMOVE_ADMIN or DEMOTE_ADMIN, `targetId`, `requestedBy`, `expiresAt` (24 h), `state` PENDING, APPROVED, DENIED, EXPIRED |
| `events/{seq}` (global) | append-only, one increasing sequence across all orgs (feed cursor is one number) | `type`, `actor`, `target`, `at`, `app`, `detail` |

No app role is stored anywhere. Events are never updated or deleted.

### API (all JSON, OpenAPI described, versioned `/v1`)

| Route | Who | Does |
|---|---|---|
| `GET /v1/orgs/{orgId}/members` | any team member | list |
| `GET /v1/orgs/{orgId}/members/me` | a person | their role and status (the one-minute access check apps call) |
| `POST /v1/orgs/{orgId}/members` | ADMIN | add or invite |
| `PATCH /v1/orgs/{orgId}/members/{id}` | ADMIN | change team role |
| `DELETE /v1/orgs/{orgId}/members/{id}` | ADMIN, or the person themselves | remove (MEMBER immediate; ADMIN creates a request) |
| `POST /v1/orgs/{orgId}/requests/{id}/approve` and `/deny` | another ADMIN | resolve |
| `GET /v1/feed?after={seq}` | an app service credential | per-minute pull of events for cleanup (ADR-557 pull pattern) |

Every write needs two credentials: the person's Identity ID token and the calling app's service credential. The second key, the app's own rules, is evaluated by the calling app before it calls the service (an app may narrow, never widen); the service enforces the team role.

### Rules (ADR-711 d2)

- ADMIN adds, invites, removes, changes team roles; MEMBER reads.
- Removing a MEMBER: immediate. Removing or demoting an ADMIN: needs another ADMIN's approval (neither requester nor target); the profile owner acts alone; expires after 24 hours; audited; other admins notified (through each app's mail). Leaving yourself needs no approval unless you are the last ADMIN. No eligible approver goes to the operator.
- The profile owner and a business's last ADMIN cannot be removed.
- Default team role when seeded (BAR-46): owner and co-owner ADMIN; everyone else MEMBER.

### Outage behaviour (d10)

The service answers `members/me` with the last-known state cached by the caller for at most 10 minutes. New sign-ins, invitations and unconfirmed members are refused while it is down. The caller side is built in BAR-46 and the app tickets; v0 ships the contract and a `cacheTtlSeconds` in the response.

## 4. Where the code lives

`BAR-41` (repo layout and registry for shared services) is still open and decides this. Options: (a) a new repo `barmajiyat-team` (the BAR-1 shared service standard's template), (b) a folder in `mini-crm/server/services/team` sharing CI. Recommendation: a new repo, because Malafat and Mthool consume it and it must deploy independently of MTB3A's `api-v*` tags. **Decided: new repo (Basel, 2026-12-20).**

## 5. Reuse and impact

- Reuse: Identity ID-token verification middleware design (brief `barmajiyat-identity.md` section 2), the audit-line shape of `server/src/audit`, the pull-feed pattern of ADR-557, `Hono` + `zod-openapi` conventions.
- New: the service, its Terraform (in the Identity project), a typed client package for apps.
- Touches nothing in MTB3A until BAR-46. No migration. No UI (server only).

## 6. Infra and cost

Cloud Run at min 0 and Firestore EU: expected within free tiers at pilot size (Firestore free: 1 GiB, 50k reads and 20k writes a day; the per-minute feed polls by apps are the main reads: 3 apps x 1,440 a day is about 4,300 reads). Estimate under £1 a month; the billing export (see `docs/operations/infra-map-and-costs.md`, gap 1) must be on to confirm. Terraform in the Identity project requires MUT-1875 first. Enabling the Cloud Run, Firestore and Artifact Registry APIs in `barmajiyat-identity` is a billing-visible change and needs Basel's go.

## 7. i18n

Server only. Error codes are stable strings (`LAST_ADMIN`, `OWNER_PROTECTED`, `APPROVAL_REQUIRED`, `NOT_A_MEMBER`); the apps own the Arabic, English and Hebrew wording through their glossary entries.

## 8. QA scenarios (release-qa, API; `qa/features/api/team.yaml`)

1. Add a person to a business once; that person's `members/me` answers ACTIVE in both apps' calls.
2. Remove a MEMBER; within one minute the feed carries the removal and `members/me` answers REMOVED; the person's other business still answers ACTIVE.
3. Demote ADMIN A as ADMIN B without a second approver: pending request; approve as a third ADMIN: done; the request expires after 24 h if untouched.
4. Remove the owner, and remove the last ADMIN: both refused with their codes.
5. Change a role through one app; the other app's own role for that person is unchanged.
6. Every call above leaves an event and an audit line; events cannot be edited.

Specs: `qa/features/portal` is not used (server only); API-level specs under `server/` test files tagged per `release-qa` API convention (confirm with the skill before writing).

## 9. Test plan (TDD)

Unit: role matrix, last-ADMIN and owner guards, approval state machine (including expiry and approver != requester != target), event sequencing. Integration on the Firestore emulator: the six scenarios above. Contract: OpenAPI generated and checked in CI.

## 10. Open questions

- O1 DECIDED (Basel, 2026-12-20): a new repo `barmajiyat-team` under `~/Work/Barmajiyat`, deployed independently of MTB3A (BAR-41 records it). Local git only until Basel says otherwise; no push.
- O2 The one-minute budget: pull every 60 s, or push a Pub/Sub hint on removal and pull as fallback? Pull-only meets "within about a minute" and is simpler; push cuts the median.
- O3 Which Firestore region exactly: europe-west1 (matches MTB3A) or a multi-region `eur3`?
- O4 Who is the "operator" for no-eligible-approver cases (the ops app MUT-2064 does not exist yet): a Jira ticket for now.
- O5 Enable the Cloud Run, Firestore and Artifact Registry APIs in `barmajiyat-identity`, and the Identity Platform upgrade question stays separate.
