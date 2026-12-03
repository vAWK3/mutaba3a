# MUT-1097 Shape (epic-ops planner, 2026-12-03)

## Problem
Only the operator can add a co-owner (`grant:user --role owner`, ADR-163 D3), and the creator can never leave
(`CREATOR_CANNOT_LEAVE`, TD-194). Partners who want one set of books for one business have to ask us, and a creator
who steps out of the business is stuck owning it. Basel ranked this right after MUT-1 (2026-12-03): most clients
have partners.

## Who
Two or three partners of an established small business (an office, a clinic, a shop, a contractor). One of them
created the Business profile and pays for it; the others each have their own MTB3A account (or will make one from
the invite) and their own private personal profile.

## Jobs
- When my partner and I agree to keep the books together, I want to invite them from the business's Owners section
  with their email, so they record on the same profile from their own phone.
- When I get the invite, I want to open it on the device in my hand, sign in or make an account, and land on the
  shared profile, so I start recording at once.
- When an invite went to the wrong address or the partner changed their mind, I want to cancel it, so the seat frees up.
- When a partner leaves the business, I want to remove them; their records stay.
- When I leave the business, I want to hand it over to a partner and then leave, without writing to support.

## Success, and the events that show it (clients send them; the API has no PostHog client)
- `co_owner_invited` → `co_owner_accepted {via: signed_in|signup}` (different people, so the conversion and time to
  accept are counted on the server, operator console); `co_owner_invite_cancelled`, `co_owner_declined`,
  `co_owner_removed`, `co_owner_left`, `handover_requested|accepted|declined|cancelled`, `profile_handed_over {mode}`
  (`surface` is the super property).
- Share of active Business profiles with ≥ 2 owners (server count, operator console).
- Baseline: none. PostHog project 304889 has no co-owner events at all and 1 `accountant_invited` / 1
  `accountant_accepted` in 60 days (pilot volume). Co-owners exist today only where the operator added them.
- Sentry: nothing on profile owners in the last 90 days.

## v1 scope
- MUT-1098 server: invite by email, check, accept (signed in, or sign up from the link on the portal), decline,
  cancel; pending invites hold a seat; mail en/ar/he; ADR-163 amendment; AASA `/owner-invite*`.
- MUT-834 server + operator: the creator hands the profile over to a co-owner, then may leave; closure and purge
  reuse the same rule; `users transfer-owner` for the operator.
- MUT-1099 portal: Invite, pending rows with Cancel, Hand over, `/owner-invite` accept page.
- MUT-1100 phone: the same in Settings › Profiles › profile › Owners, and the `/owner-invite` link opens the app.

## Later
- Resend an invite (today: cancel and invite again).
- Per-plan partner caps (MUT-704; the seat check takes the cap from one function so it plugs in).
- Billing coverage by any co-owner (MUT-839 / TD-193).
- Co-owner notice of who recorded what (TD-237).

## Out of scope
Co-owners inviting (creator only); firm staff roles and invites (MUT-305/306); Malafat-synced firms; personal
profiles; sharing a link the creator can copy (the mail goes only to the invitee).

## Risks
- Seat races: two invites or an accept and an invite at the last seat → all seat changes run under the
  organization's row lock (the `grantOwner` lock), pending invites counted.
- Wrong account: the invitee is signed in as someone else on the device → accept only for the exact invited
  address (no colleague-domain rule, unlike accountants), a clear "signed in as …" state with Switch account.
- Handover moves billing (coverage follows `profileOwnerOf`): a new creator without a plan would lapse the shared
  profile to read-only. See Q2.
- Invite mail in spam: the pending row shows the address and expiry, and Cancel + invite again resends.
- An accountant of the profile who becomes a co-owner: their accountant grant ends in the accept transaction.

## Open product questions (each with the planner's recommendation, pending Basel)
- Q1 (pick, wireframes): where Invite, pending invites and Hand over live on portal and phone, and the accept page
  shape. Recommended **A**: everything stays in the Owners section people already know (wireframes.html; B = a
  Partners page per business, C = partner avatars at the profile switcher).
- Q2 (decision): does the partner accept a handover? Recommended **B: yes**. The creator asks, the partner gets an
  email and a pending "Take over <business>" in their Owners section, and the handover happens when they accept
  (14 days; the creator can cancel). Billing moves to them, and QuickBooks and Xero both ask the recipient to accept
  for that reason (research.md). At accept, it is refused if the partner's plan can't take one more business
  (409 PLAN_LIMIT / PROFILE_LIMIT), so the shared books never lapse to read-only. A = at once, no acceptance, one email.
- Q3 (decision): an account made from a co-owner invite. Recommended: active at once (the link proves the
  address) and the same free trial as any new account; the shared profile needs no plan of theirs.
