# MUT-1753 and MUT-2554: Sign in with Barmajiyat in MTB3A's server, made safe, then an owner from the start

Planner, 2026-12-25. Planning only: building isn't approved. Read in code at mini-crm `origin/mac-main` d11136ce2, barmajiyat-platform 83e466a, mthool 6dc8a24, makhzan f0380fa. Nothing was run; every gap below is read in code, not tried.

## 1. What is true today

MUT-1753 as written is mostly shipped, under BAR-38, BAR-55, BAR-69, BAR-77 and BAR-85. `IDENTITY_PROJECT_ID` has been on in production since 2026-12-22 (api 0.39.0, `docs/operations/before-release.md`).

| Ticket said | Today | Where |
|---|---|---|
| Verify the Identity token on every route | Replaced by ADR-719: the token is exchanged once for MTB3A's own session. It is never a bearer on `/v1` | `routes/identity-sign-in.ts`, `identity/token.ts` |
| A local user keyed by `barmajiyat_uid` | Table `barmajiyat_identities` (uid unique, user unique) | migration `20261220120000` |
| Link by verified email only | Replaced by ADR-711 d5 and ADR-720 d3: proof of control. A mailed code when both sides verified the same address, else the MTB3A password | `/v1/auth/identity/link`, `/link/code` |
| No self-registration | Replaced by ADR-720 d5: a Barmajiyat account may start MTB3A | `/v1/auth/identity/signup` |
| Sessions, step-up, operator gate, store guard accept Identity tokens | Not needed: they read MTB3A's session | ADR-719 d1 |
| Partner backends send the person's token with the service token | Not built. MUT-2554 is the first use | `routes/partner-provisioning.ts` |
| Old sign-in keeps working | Yes, all of it | |
| Audit `identity.sign_in` | `user.signed_in` with `method: identity`, plus `user.identity_linked` | `auth/sign-in.ts` |

Portal (`IdentityReturnPage.tsx`) and phone (`identity_repository.dart`) both use it already.

**So the work left is not "accept Barmajiyat". It is closing the gaps in what is live, and what has to exist before the old sign-in goes off (BAR-49).**

## 2. Gaps found in the live code

| # | Gap | Effect |
|---|---|---|
| G1 | `/link` writes the link, then `beginOrIssue` asks for the second step | Someone with only the password of an account that has two-step on can attach their own Barmajiyat account. They still can't get in, but the link stays, blocks the owner's own link, and opens the account the day Barmajiyat's second step is accepted instead of ours. Malafat's link already does this right (MUT-835, ADR-421) |
| G2 | Nothing tells the person that an account was connected | A takeover through linking is silent. `new_device` may fire for the session, nothing names the link |
| G3 | A new password doesn't touch the link | Someone who got in once with a stolen password keeps a way in after the owner resets it |
| G4 | The token's age isn't checked on `/v1/auth/identity`, `/signup` or the password link | A token up to an hour old opens a session, including after "Sign out everywhere else" or a disabled account at Barmajiyat. The page contract says apps require 10 minutes; Makhzan does check |
| G5 | `/signup` ignores `SELF_SIGNUP_ENABLED`, the throwaway-address screen and the review rule, and writes account and link in separate steps | A way to sign up outside today's rules. A lost race leaves an account with no link |
| G6 | A key fetch that fails reads as "token not valid" (401) | When Google's keys can't be read, people are told their sign-in is wrong instead of "try again" |
| G7 | `token.ts` reads only `second_factor`. An authenticator app arrives as `firebase.sign_in_second_factor` | With `TEAM_CONFIRM_STRONG` on, an admin who used an authenticator app is refused |
| G8 | An account past its closing date, or waiting for review, isn't told apart on the identity path | No access is gained (the next request is refused), but the answer is wrong |
| G9 | Closing the account, adding a passkey and changing the second step ask for an MTB3A password. A person who came from Barmajiyat has a random one nobody knows | They must set a password first. After the old sign-in is off there is nothing to ask for |
| G10 | Barmajiyat's "Sign out everywhere else", a password change there, or a closed account there don't reach MTB3A | MTB3A sessions go on until they run out |

**Found outside this repo, and it comes first (P1).** barmajiyat-platform `services/passkey`: `POST /v1/passkeys/register/options` accepts an account whose address isn't verified, because "another way in" counts a password (`ways-in.ts`). So:

1. Someone makes a Barmajiyat account with your address and their password, straight against Firebase, and never verifies it.
2. They add their own passkey to it.
3. Later you reset the password, or sign in with Google. The address becomes verified, their password is gone, **their passkey stays**.
4. You connect MTB3A. They sign in with the passkey.

MTB3A can't see this. Fix there: no passkey until the address is verified, and remove every passkey when an address goes from unverified to verified. Then list the passkeys made before their account was verified. BAR-107 (the page asks for a code) doesn't close it, since the attacker doesn't use the page.

## 3. When a Barmajiyat account may become an existing MTB3A user

Rule: the person proves the MTB3A account, once, in this sign-in, and passes its second step. An address, name or phone alone never does it.

| Case | Answer |
|---|---|
| Same address, verified on both sides | A code mailed to it. MTB3A checks its own `emailVerifiedAt` and the token's `email_verified`. The provider doesn't matter: Google, Apple, a code or a reset mail all end in `email_verified`, and the code is asked in every case |
| Same address, not verified on one side | MTB3A password |
| Different address | MTB3A password (ADR-720 d3), or the operator (MUT-1880) |
| Address changed at Barmajiyat later | Nothing happens: the link is the uid |
| Address changed in MTB3A | The link stays |
| Recycled address (someone else has the mailbox now) | They can receive the code. That is the same power MTB3A's own reset mail gives today; the second step still stands. The owner is told by mail, which goes to the same mailbox, and in the app |
| Aliases (`a+b@`, dots) | Different addresses. MTB3A never folds them. Full-width letters are folded on both sides (`normalizeEmail`) |
| Two MTB3A users on one address | Can't exist: the address is unique |
| One person with two MTB3A users | The first one linked keeps the Barmajiyat account. The second needs the operator. Accounts never merge |
| Account with a passkey | The password or the code. The old passkey goes on working until BAR-49 |
| Account with two-step on | The link is written only after the second step passes (G1) |
| Disabled, closed, past its date | Refused like a wrong password. Nothing written |
| Closing, inside its 30 days | May sign in and link; reaches only "keep my account", as today |
| Waiting for review | The existing "waiting for our review" answer. Nothing written |
| No password yet (made by an accountant or operator) | Their setup link first. Never linked by address |
| Locked by the operator (no password hash) | Refused, as today |
| Co-owner, member, office staff, accountant | The link is the person's. Roles and businesses don't change |
| Operator | Never by themselves: by the operator script only, with Basel present. An existing link stays |

## 4. Threats

| # | Attack | Closed by | Ticket |
|---|---|---|---|
| T1 | Stolen MTB3A password, attacker links their own Barmajiyat account | Second step before the link; mail and in-app notice; a reset removes the link. With no second step the password already opens the account today | 1753, 2584 |
| T2 | Victim's address registered at Barmajiyat first, passkey planted | P1 in the platform; MTB3A's second step stays on until it is fixed | P1 |
| T3 | Token with an unverified address | Learns nothing (`accountExists` false), can't use the code door | live |
| T4 | Recycled mailbox | As the reset mail today; second step; notice | live, 2584 |
| T5 | Guessing passwords through `/link` | Same per-address lockout and per-IP limit as sign-in; plus 10 tries an hour per Barmajiyat account | live, 1753 |
| T6 | Guessing the mailed code | The code service locks it; MTB3A answers 429 | live |
| T7 | Asking which addresses have accounts | Same refusal for all; existence said only to a verified owner of the address | live |
| T8 | An old or copied token | 10 minutes from the real sign-in; the fragment is removed at once; never logged | 1753 |
| T9 | Another Barmajiyat app's server uses a person's token at MTB3A | All apps share one audience, so for 10 minutes it could. First-party servers only, so accepted. To close it: the page names the app inside the token (platform, later) | accepted |
| T10 | Forged or foreign token | Issuer, audience, signature, RS256 only | live, 1753 |
| T11 | Login CSRF, planting a session | `state` kept in the tab; same-origin check on every web call | live |
| T12 | A partner's service token names an owner | It can't: the owner is only the uid inside a verified token | 2554 |
| T13 | A stolen service token with the attacker's own token takes an old business that has no owner | A call never sets the owner of a business that already exists; only the operator does | 2554 |
| T14 | A new business freezes the owner's other books | The businesses that were open stay open (§6) | 2554 |
| T15 | A second step at Barmajiyat taken as ours too early | MTB3A asks its own until MUT-2063, which waits for P1 | 2063 |
| T16 | Operator console through Barmajiyat | A Barmajiyat session never carries the operator's passkey check, so it can't write | live |
| T17 | Signed out or closed at Barmajiyat, MTB3A still open | MUT-2585 | 2585 |
| T18 | Sign-up around the rules | Same switch, screen and review as `/v1/signups` | 1753 |
| T19 | Two requests at once | Unique uid and user in the database; link in one transaction; a lost race answers 409, not 500 | 1753 |

## 5. What the old words mean when the sign-in happened at Barmajiyat

| | Meaning |
|---|---|
| Second step | MTB3A's own is still asked when it is on, whatever Barmajiyat did. Twice is annoying and safe. MUT-2063 lets Barmajiyat's count (passkey, authenticator, mailed code) once P1 is fixed |
| Issuing gate | Needs `twoFactorAt` on the session. A Barmajiyat session gets it only by MTB3A's second step |
| Fresh check | MUT-2586: "Confirm it's you" on the Barmajiyat page, same account, 10 minutes, wherever MTB3A asks for its own password |
| Operator writes | MTB3A passkey only, until MUT-2065. BAR-49 must leave `/v1/operator/step-up` on |
| Session length | MTB3A's, unchanged, web and phone |
| Sign out in MTB3A | Ends MTB3A only |
| "Sign out everywhere" at Barmajiyat | Reaches MTB3A within a minute or so (MUT-2585). Pending Basel |
| Notices | New device as today; new: a Barmajiyat account was connected |
| Logs | `auth_event` with user id, method, short reason. Never an address, token or uid. Analytics: `signed_in {method}` only |

## 6. MUT-2554: an owner from the start

**Proof.** `POST /partner/v1/{provider}/profiles` takes the person's Identity token in `Authorization: Bearer`, beside `X-Service-Token` (ADR-541 d3, and the Team service's two keys). The owner is the `sub` of that token. There is no body field for it, so the service token alone can't name anyone. No header: today's behaviour, unchanged. A bad token: 401, nothing made.

The address in the token isn't used at all, so it needn't be verified.

**What happens**

| The person | Owner | When |
|---|---|---|
| Is linked to an MTB3A user | That user, at once | In the same transaction that makes the business |
| Isn't linked yet, or has no MTB3A account | Recorded as waiting, by uid | The moment that Barmajiyat account signs in to MTB3A, links or starts there. No question asked |

Waiting covers the case that can't be solved at sign-up: the address already has an MTB3A account, and we may not attach it by address. It also makes no account for someone who never opens MTB3A. Pending Basel (Q1).

**Team.** Right after, MTB3A registers the business in the Team service with owner = uid, also while the owner is waiting. That is what MTHOOL-184 needs. If the service doesn't answer, the reconciler does it within 5 minutes. The uid stays the same after the person arrives, so the Team owner never changes.

**The frozen-books trap.** On a plan with a business limit, `billing/business-cap.ts` turns **every** business of an owner read-only when there are more than the limit and none was chosen. A business made in Mthool would freeze the books the owner already uses. So when a business is added this way and no choice is stored, the ones that were open are stored as the choice, in the same transaction. The new one is read-only in MTB3A's own screens; Mthool goes on as before (ADR-547 d12). The limit never refuses the business. Pending Basel (Q2).

**Never**
- An existing owner is never replaced. `KEPT`.
- A business that exists without an owner doesn't get one from this call. `NONE`, and it is on the operator's list (T13).
- Nothing is matched by name or address.

**Older ones.** `npm --prefix server run partner:owners` lists businesses connected to an app without an owner and without one waiting (ids, app, date). `partner:owners -- --org <id> --uid <uid>` (dry run, then `--apply`) records the person as waiting; it completes when that account signs in. Mthool can give the uid of its own owner; Basel checks the pair.

**Later.** MUT-1893 takes over who is on the team and their access. `ownerUserId` stays, for billing and closing an account. The waiting table is still needed for people who haven't opened MTB3A. BAR-131 (an organization that began in Makhzan) reuses the same header and check.

**Malafat.** Its server holds the token only during the exchange, so MAL-1767 must send it then, or ask with `mode=confirm`. A business with an owner can't hold an organization API key (`OWNED_PROFILE`): Malafat has to be on the service token for these. MAL-1707 is.

## 7. Order

```
P1 platform: no passkey on an unverified address        (mac-2, not filed)
1  MUT-1753  safe linking, fresh tokens, sign-up rules   can start now
2  MUT-2584  tell the person; a reset ends the link       after 1
3  MUT-2554  owner from the start                         after 1
   ---- MTHOOL-184, MTHOOL-176 can go on; pilot move (BAR-193) may start: needs P1, 1, 2 ----
4  MUT-2585  Barmajiyat's sign-out reaches MTB3A          after 1 and a platform read
5  MUT-2586  "Confirm it's you" instead of our password   after 1
6  MUT-2063  Barmajiyat's second step counts              after P1, 1
   ---- BAR-49, old sign-in off: needs 1 to 6, MUT-1893, MUT-1784 ----
   BAR-50, old code deleted
```


**Accept both, move people, remove the old.**

| Step | Way back |
|---|---|
| Accept both (live) | Unset `IDENTITY_PROJECT_ID`: the button goes, everyone uses the old way. Links stay, harmless. **A person who started from Barmajiyat has no password**: they use the mailed code or "Forgot password" |
| Move people (BAR-90, BAR-193) | `transfer rollback --links` for operator links; the old sign-in works throughout |
| Old sign-in off (BAR-49) | `LEGACY_SIGN_IN` back on, no deploy |
| Old code deleted (BAR-50) | None |

**If Barmajiyat's sign-in is down.** Before BAR-49: the old ways. After: people already signed in go on (MTB3A checks its own session); new sign-ins wait, or the flag goes back on. Google's keys unreadable: 503 "try again", not "wrong". The code service down: the password proves the link.

**Meanwhile**

| Client | Sign-in |
|---|---|
| Portal | Barmajiyat button first, old form below |
| Phone | Same; Barmajiyat gives a device session like any other. Old builds only know the old ways |
| Connected agents (MCP) | Unchanged: consent runs in the portal session, however it began. A password change or reset ends them, as today; MUT-2585 adds a closed account and a password change at Barmajiyat |
| Malafat and Mthool acting as the person (ADR-254) | Unchanged |

## 8. Decided here (technical)

1. The link waits inside the existing second-step challenge (`firstStep` is JSON), so the portal, the phone and the contract don't change, and no migration.
2. Sign-in and sign-up need a sign-in at most 10 minutes old (`auth_time`, 60 s of skew). Linking allows 30, because it carries its own proof and people look for a password.
3. No new switch. The fixes repair what is live and must not be switchable, and the partner header is opt-in by sending it. `IDENTITY_PROJECT_ID` stops being optional in BAR-50, which removes the "off" state. MUT-2585 has one switch by nature (its service address); the removal is the same BAR-50 line.
4. A reset by mail ends a link made with the password, not one made with the mailbox: whoever can reset already holds that mailbox.
5. No screen changes. The notice uses the shipped security alert (mail and in-app line, MUT-1151); refusals use the shipped texts of `/identity/return`. So no wireframes. MUT-2586's buttons belong to MUT-1784, with wireframes there.

## 9. Documents to update

- ADR draft beside this file; numbered at merge. Amends ADR-541 d2, ADR-719, ADR-547 d3.
- Privacy text: MUT-2401 is still open while the sign-in is live. MUT-2554 adds one fact: MTB3A keeps the Barmajiyat id of a business owner who hasn't opened MTB3A. Add it to MUT-2401's wording.
- `docs/operations/account-transfer-mtb3a.md` and the platform's `pilot-move.md`: P1, MUT-1753 and MUT-2584 come before the groundwork day.
- `bar-38-hosted-page-contract.md`: the 10-minute rule is now enforced here.
- `barmajiyat-identity.md` still says DRAFT.
- QA catalog: `qa/features/portal/barmajiyat-sign-in.yaml` is all manual. The server side can be recorded against a local key set.

## 10. Review of this plan

| Checked | Result |
|---|---|
| Someone locked out by the fixes | A slow person (over 30 minutes between signing in and linking) starts again. An operator must be linked by script. Nobody loses a way in they have |
| Links already made without a second step | A read-only check lists them (MUT-1753, AC 9) |
| A reset removes a link of a business owner | The Team service knows the owner by uid. Linking the same account again restores it; a different one shows as `OWNER_CHANGED` and needs the operator |
| Pilot move | Its operator links send no notice; `move/start` (BAR-193 text 2) makes password links and will. Its copy should expect that mail |
| Release under test | Nothing here is in it |
| Not verified | Whether open sign-up is on in production (decides how much G5 matters today); whether any link exists in production; how old phone builds show a new refusal |
