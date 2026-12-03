# MUT-1097 technical plan (epic-ops planner, 2026-12-03)

Source of truth: the Jira tickets (descriptions + "Plan (epic-ops planner)" comments). This file is the long form.
Repos: mini-crm (server + portal), mutaba3a-flutter (phone). Base: `origin/mac-main` at mini-crm ac9dc9fb8,
flutter 52276344.

## What exists (read 2026-12-03)

- `server/src/co-owners.ts`: `MAX_PROFILE_OWNERS = 3`, `ownerIdsOf`, `grantOwnerRefusal`, `removeOwnerDecision`,
  `profileOwnersOf`. `memberships.grantOwner` / `removeOwner` run under `lockOrganization` (prisma.ts ~2532).
- `DELETE /v1/profiles/{profileId}/owners/{userId}` (routes/profiles.ts): leave / remove; creator → `CREATOR_CANNOT_LEAVE`.
- Operator add: `grant:user --role owner` → `POST /admin/v1/users/{id}/memberships` (routes/admin-users.ts).
- Accountant invite (MUT-559, ADR-245), the pattern mirrored: `AccountantGrant` table (digest token, 14-day
  `inviteExpiresAt`, PENDING/ACTIVE/REVOKED/LEFT), routes/accountants.ts (invite, list, revoke, public `check` with
  `nativeToo`, session `accept`, public `signup` with Turnstile + terms), link `…/accountant-invite#<token>` (token in
  the fragment, D3), mail template `accountant-invite` (en/ar/he in email/templates/copy.ts), AASA path
  `/accountant-invite*` (routes/well-known.ts `ALLOWED_APPLINKS_PATHS`, smoke.ts), portal
  `src/hosted/pages/accountant-invite/AcceptInvitePage.tsx` + `inviteState.ts`, phone `AppLinkListener`
  (`AccountantInviteAppLink`) → `AccountantInviteAcceptScreen` with the token in memory only (`pendingInviteProvider`).
- Purge (MUT-333): `accounts/purge-plan.ts` already passes a shared Business profile to a co-owner
  (`transferTargetOf`, audit `organization.owner_transferred` reason `account_deleted`).
- Plan table (MUT-702) already has a `partners` field (Starter 0) that nothing enforces yet: MUT-704's job.
- Portal Owners: `src/hosted/components/ProfileOwnersSection.tsx`; phone: `lib/presentation/screens/settings/profile_owners_section.dart`.
- QA: `qa/features/portal/profiles.yaml` (co-owner-*), flutter `qa/features/ios/profiles.yaml` (`co-owners`),
  seed `qa/scripts/qa-coowner-state.sh` (flutter) — QA pair qa-coowner@ / qa-coowner-creator@ on "QA Shared Co".
- Usage: no co-owner events in PostHog 304889; 1 accountant invite/accept in 60 days. Sentry: nothing on owners.

## Technical decisions (taken by the planner, RULES §3)

T1. **A new table `OwnerInvite`, not `AccountantGrant` and not a pending Membership.** Different life (accept makes a
    Membership, accountant grants are read-only access), different refusals and seat rule. Columns: `id`,
    `organizationId` (cascade), `kind` (`CO_OWNER` | `HANDOVER`), `inviteEmail` (normalised), `locale` (en|ar|he),
    `invitedByUserId` (SET NULL), `targetUserId` (HANDOVER only: the co-owner asked to take over), `status`
    (`PENDING` | `ACCEPTED` | `DECLINED` | `CANCELLED`), `tokenDigest` (unique, nullable, cleared when it ends),
    `expiresAt` (+14 days, computed expiry, no sweep job), `acceptedUserId`, `endedAt`, `createdAt`. Index
    (`organizationId`, `status`). Partial unique index: one PENDING `CO_OWNER` invite per (`organizationId`,
    `inviteEmail`) and one PENDING `HANDOVER` per organization. Added to `prisma-purge-tables.ts` (catalog test).
T2. **Seats under the row lock.** `ownerInvites.invite` and `.accept` lock the organization (`lockOrganization`),
    count owners (`ownerIdsOf`) + live PENDING CO_OWNER invites (unexpired), and refuse at `ownerCapOf(org)`;
    `ownerCapOf` returns `MAX_PROFILE_OWNERS` today and is the one place MUT-704 makes per-plan. Accept counts the
    seat its own invite holds, so an accept at a full table still succeeds. Shared pure rules in
    `server/src/co-owner-invites.ts` (both stores, the firm.ts / co-owners.ts pattern).
T3. **Exact address only** at accept (`normalizeEmail` equality). No colleague-domain rule (ADR-245 D4 is for
    read-only accountants; ownership is stronger). 403 `INVITE_EMAIL_MISMATCH` {maskedEmail}.
T4. **Routes** (routes/owner-invites.ts, mounted like accountants):
    - `POST /v1/profiles/{profileId}/owner-invites` {email, locale?} → 201 `OwnerInvite` (session, Idempotency-Key).
    - `DELETE /v1/profiles/{profileId}/owner-invites/{inviteId}` → 204 (cancel; creator only).
    - `POST /v1/owner-invites/check` {token} (public, `publicGuard(c, nativeToo=true)`): profileName, inviterName,
      maskedEmail, kind, state `open|expired`, expiresAt, termsVersion. Unknown / used / declined / cancelled: one
      404 with `details.reason` `INVITE_USED|INVITE_CANCELLED|INVITE_DECLINED|INVITE_NOT_FOUND` (the AC asks for
      distinct reasons; the token itself is the secret, so naming the state leaks nothing new).
    - `POST /v1/owner-invites/accept` {token} (session): membership OWNER via the same transaction (see T5).
      409 `ALREADY_OWNER` (accept of an owner: idempotent 200 if this invite was accepted by them), 409
      `OWNER_LIMIT`, 409 `ROLE_CHANGE_NOT_SUPPORTED`, 409 `USER_DISABLED`.
    - `POST /v1/owner-invites/decline` {token} (public: the token proves the mail was received; no sign-in needed).
    - `POST /v1/owner-invites/signup` {token, password, displayName?, acceptedTermsVersion, turnstileToken, …}
      (public, portal only; same Turnstile + terms as `/v1/accountant-invites/signup`): ACTIVE account + personal
      profile + OWNER membership in one transaction; no session (sign in after, as accountant signup). Trial: per Q3.
      The phone signs up through its own ADR-378 email-code signup and then calls `accept` (the address is proved by
      the code), so no phone-specific signup route.
    - Creator view: `/v1/me` and the profile responses gain `ownerInvites: [{id, email, expiresAt, kind,
      targetUserId}] | null` (null unless you are the creator) and `ownerLimit: number`. No separate GET list.
    - All under `PERSON_OR_MALAFAT`/session security like accountants; added to the organization-independent route
      set and the reviewed self-service paths (`REVIEWED_SELF_SERVICE_PATHS`), to `no-self-registration` exceptions
      deliberately, and to the PERSON_LEVEL_GATE / closing allowlist as `blocked` (a closing account invites nothing).
T5. **Accept transaction** (prisma + memory): lock org → invite PENDING, unexpired, digest match → refusal via
    `grantOwnerRefusal` with the invite's seat excluded → `membership.create(OWNER)` → invite ACCEPTED, digest null
    → end any ACTIVE `AccountantGrant` of that user on the org (status LEFT, audit `accountant.left` reason
    `became_owner`) → audits `membership.granted` {role OWNER, via: invite} + `owner_invite.accepted`. Refactor:
    `grantOwner`'s body becomes `grantOwnerTx(tx, …)` reused by the admin path and accept (DRY).
T6. **Refusals at invite** (pure `ownerInviteRefusal`): `NOT_CREATOR` (403 READ_ONLY_PROFILE), `PERSONAL_PROFILE`,
    `NOT_BUSINESS`, `NOT_CO_OWNABLE`, `MANAGED_IN_MALAFAT` (memberSyncAt set), `SELF_INVITE`, `ALREADY_OWNER`,
    `ALREADY_INVITED`, `ROLE_CHANGE_NOT_SUPPORTED` (address belongs to a member with another role), `USER_DISABLED`
    (address belongs to a disabled account), `OWNER_LIMIT`, `INVITE_ADDRESS_REFUSED` (disposable/relay, reuse
    `isRefusedInviteDomain`), 429 `RATE_LIMITED` (own limiter key `owner-invite:<userId>`, 20/hour).
T7. **Mail**: template `owner-invite` (en/ar/he; mood hello like accountant-invite): subject + one line + button +
    expiry date; sent only to the invitee, never returned to the creator. Link `<portal>/owner-invite#<token>`.
    `owner-handover` template for Q2=B (to the co-owner asked to take over). Failures logged, invite stays PENDING.
T8. **AASA**: add `/owner-invite*` to `ALLOWED_APPLINKS_PATHS` and smoke.ts; well-known test updated. Apple's CDN
    caches ~1 day: deploy the API before the phone release that relies on it.
T9. **Kill switch** `OWNER_INVITES` env (default false, Terraform prod flag set true at release like
    ACCOUNTANT_ACCESS): every new route answers 404 when off and `ownerInvites` is null, so clients hide Invite.
    No per-user feature: Basel opened this to everyone ("most clients have partners").
T10. **Account closure** (MUT-333): `POST /v1/me/closure` cancels the person's PENDING invites they sent (status
     CANCELLED) in its transaction; purge deletes rows by `invitedByUserId` SET NULL (FK) and PENDING invites to the
     person's address stay valid only for a new account — leave them (they expire).
T11. **Handover (MUT-834)**: store `profiles.handOver({organizationId, fromUserId, toUserId, at, audit})` under the
     row lock: from = creator, to = current OWNER co-owner, `handoverRefusal` (pure) checks `MAX_OWNED_PROFILES`
     for `to` (`PROFILE_LIMIT`) and the Starter business limit (`PLAN_LIMIT` businesses, MUT-731 helper), then sets
     `ownerUserId = to`, keeps `from` as an OWNER member (creates the membership if the creator had none), audit
     `organization.owner_transferred` {fromUserId, toUserId, reason: handover|operator|account_deleted}. Purge's
     transfer calls the same store primitive (DRY; its reason stays `account_deleted`). Routes:
     - Q2=B (recommended): `POST /v1/profiles/{id}/handover` {toUserId} creates a PENDING `HANDOVER` OwnerInvite
       (mail `owner-handover`, token link `/owner-invite#…` with kind HANDOVER, plus `/v1/me` shows it to the target
       as `handoverOffer`), `DELETE …/handover` cancels, `POST /v1/owner-invites/accept` on a HANDOVER invite runs
       `handOver` (the accepter must be the target, signed in). Declining works like an invite. The target can also accept in the app without the mail link:
       `POST /v1/owner-invites/{inviteId}/accept-handover` (session, target only); `/v1/me` `handoverOffer` shows it.
     - Q2=A: `POST /v1/profiles/{id}/handover` {toUserId} runs `handOver` at once, mails the new creator.
     - Operator: `users transfer-owner --organization-id --to <email>` → `POST /admin/v1/organizations/{id}/handover`
       (immediate, reason operator). `profile-rows.sh purge-user` suggests transfer-owner instead of refusing.
     After a handover, `DELETE …/owners/{me}` works for the old creator (they are a co-owner now).
T12. **Versions**: API_VERSION takes the next minor above main at merge (main is 1.240.0-partner on 2026-12-03);
     one ADR "Co-owner invites and handover" amending ADR-163 D3 (self-service invite) and D4 (handover) and closing
     TD-194; number = next free at merge (≥ 380; check every open branch). OpenAPI regenerated
     (`npm run openapi`), `openapi:check`, portal `schema.d.ts`, Flutter API models regenerated.
T13. **Tests**: pure rules (`co-owner-invites.test.ts`): every refusal; seats at cap − 1, cap, cap + 1 with 0/1/2
     pending; expired invite frees its seat. Store contract (`store-contract-owner-invites.ts`, both stores): invite,
     cancel, decline, accept, race of two accepts at the last seat (one wins), accept after cancel → reason. Routes
     (`routes-owner-invites.test.ts`): auth, 404 when OWNER_INVITES off, Idempotency replay, mail sent with the
     right locale, mismatch, signup path, closure cancels. Purge catalog test. Handover: refusal matrix, PLAN_LIMIT,
     audit, purge reuse. `test:db` for the Postgres contract.
T14. **Telemetry** (clients; events carry `surface`): `owner_invite_sent`, `owner_invite_cancelled`,
     `owner_invite_accepted` {via: signed_in|signup}, `owner_invite_declined`, `co_owner_removed`,
     `handover_requested`, `handover_accepted` / `profile_handed_over`. Phone through the telemetry gate.

## Tickets and build order

1. **MUT-1098** server invites (T1–T10, T12–T13) — Build: opus (auth/permissions, row-lock concurrency, new
   table). Size M (server tests + test:db). Blocks 1099, 1100, 834.
2. **MUT-834** server + operator handover (T11) — Build: opus (ownership + billing moves). Size M. Depends on
   MUT-1098 (shares the table and accept route) and on Basel's Q2. Blocks the handover parts of 1099/1100.
3. **MUT-1099** portal (Invite, pending + Cancel, Remove unchanged, Hand over, `/owner-invite` page) — Build:
   sonnet. Size M (portal tests + Playwright QA). Waits for the wireframe pick.
4. **MUT-1100** phone (same + link → accept screen; AASA from 1098) — Build: sonnet. Size L (simulator QA).
   Waits for the pick.

1099 ∥ 1100 after 1098; their handover parts after 834.

## QA scenarios

- Server: none recorded (API); route + contract tests.
- Portal `qa/features/portal/profiles.yaml`: extend with `co-owner-invite` (creator invites → pending row → partner
  accepts in a second context → both see owners), `co-owner-invite-cancel`, `co-owner-invite-signup` (new address
  signs up from the link), `co-owner-invite-wrong-account`, `co-owner-invite-expired` (seeded expired invite),
  `co-owner-handover` (request → accept → old creator leaves). FakeApi gains ownerInvites.
- Phone `qa/features/ios/profiles.yaml` feature `co-owners`: scenarios `invite`, `cancel`, `remove`,
  `accept-link` (seed creates an invite and the flow opens the link through `xcrun simctl openurl`, signed in as the
  partner), `accept-wrong-account`, `offline-disabled`, `handover`. Seed: extend `qa/scripts/qa-coowner-state.sh`
  with an `--invite` mode that sends the invite through the API as the creator and reads the link from the local
  server's dev mail outbox (the portal-live specs' `outboxOf` path), so no QA-only route is added. Runs against local mini-crm :8787, telemetry off.

## Amendments from ux.md (2026-12-03)

- A1. `ownerInvites` on `/v1/me` / profile responses is shown to **every owner** (co-owners read it, only the main owner
  acts: ux D6), with `state: pending | declined | ended` (ended = expired unaccepted). Declined and ended rows stay until
  dismissed and hold no seat. New column `dismissedAt`; `DELETE /v1/profiles/{id}/owner-invites/{inviteId}` cancels a
  pending invite and dismisses a declined/ended one (main owner only). Accepted and cancelled rows are not listed.
- A2. Mails: `owner-invite` (to the invitee), `owner-invite-accepted` (to the main owner: "{name} joined {profile}"),
  and with MUT-834 `owner-handover` (B, to the receiver) and `owner-handed-over` (to the old main owner). Language: the
  inviter's app language at send time. Copy in ux.md §8.
- A3. Telemetry names follow the contract's `<object>_<past verb>`: `co_owner_invited`, `co_owner_invite_cancelled`,
  `co_owner_accepted {via}`, `co_owner_declined`, `co_owner_removed`, `co_owner_left`, `handover_requested`,
  `handover_cancelled`, `handover_declined`, `handover_accepted`, `profile_handed_over {mode}`; `surface` is the super
  property. Contract bump in both repos (`docs/analytics/events.json`, `analytics_contract.dart`) in the UI tickets.
- A4. MUT-834: removing the receiver or the receiver leaving ends a pending handover (same transaction).
- A5. UI label "Main owner" replaces "Created this profile" (ux F1); API field `owners[].creator` stays (rename is UI
  only).
