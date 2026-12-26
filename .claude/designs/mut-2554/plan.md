# MUT-2554: a business made by an app has its owner from the start (server)

Replaces section 6 of `.claude/designs/mut-1753/plan.md` (branch `plan/mut-1753`), written before Basel approved the setup flow (2026-12-26). The person has a Barmajiyat account and makes the business in the same setup, so they own it at once.

## What changed from the first plan

| First plan | Now | Why |
|---|---|---|
| Unlinked person: the business waits (`WAITING`, table `partner_owner_waits`) | Not built. No migration | The call makes the person's MTB3A account when they have none. When their address already has an MTB3A account that is not connected, the call refuses and makes nothing: they connect it, then the app calls again. Neither case leaves a business waiting |
| No person in the call: as today | An existing connection is still answered. A **new** business is refused, 422 `OWNER_REQUIRED` | MUT-2651: no organization without an owner. `directory/connect.ts` calls only for tenants the operator already connected, so it goes on working. `directory/sync.ts` (`ensureProfile`) works for connected tenants; for a business with no profile it must wait for its owner's sign-in |
| Only new businesses | `profileId` in the call: the person picks a business they own | Step 3 of the approved flow |

## The call

`POST /partner/v1/{provider}/profiles`, `X-Service-Token` (the app) and `Authorization: Bearer <Barmajiyat ID token>` (the person).

1. Service token, then the person's token (when sent): 401 `TOKEN_INVALID`, 401 `TOKEN_STALE` (signed in over 10 minutes ago, the limit ADR-782 already sets), 503 when it can't be checked. Nothing is made.
2. The tenant is already connected: 200 with the stored state. `owner` is `SET` (this person), `KEPT` (someone else) or `NONE` (no owner: only the operator gives one).
3. `profileId` sent: the business must be one this person created (else 404). It is connected and answered, `owner: SET`. Not for Malafat, whose connection changes what the business pays: the operator does that.
4. New business: no person, 422 `OWNER_REQUIRED`. Otherwise the person's MTB3A account is found, or made: free plan, no trial, no pilot. Business, connection, owner, OWNER membership, business role and audit are one transaction.
5. The Team service gets the business with the person as owner before the answer (3 seconds at most). `teamRegistered` says whether it did; if not, the reconciler does it.

The owner is the subject of the checked token. No field names an owner. The address is read only to make a new account, and only when Barmajiyat verified it.

## Business limit (criterion 9)

`billing/business-cap.ts` makes every business read-only when an owner on the free plan has more than one and has not chosen. In the same transaction, under the person's row lock: if nothing valid is chosen and the businesses they had fit the free plan's count, those are stored as the choice. The new one is read-only in MTB3A; the app goes on. Someone already past the count is left alone: they had to choose before this call too. Applies on a pilot as well, so its end freezes nothing.

## The list behind "pick a business you have"

`GET /partner/v1/{provider}/businesses`, the same two tokens. The businesses the person created, with this app's own tenant id where already connected. `account` says `CONNECTED`, `NONE` or `CONNECT_FIRST` (their verified address has an MTB3A account that is not connected yet). Co-owned businesses and Malafat firms are left out.

## `partner:owners`

Lists app businesses without an owner (ids, app, date). `--org` with `--uid` sets one; dry run unless `--apply`; audited; registers the business in the Team service. Refuses a business that has an owner, one whose members come from Malafat, one with a live API key, and a Barmajiyat account with no MTB3A account (they sign in to MTB3A once first).

## Code

- `identity/start-account.ts`: the token check, "can this account be used" and the account start, moved out of `routes/identity-sign-in.ts` and shared.
- `repositories`: `partnerProfiles` (`provision`, `connectOwned`, `assignOwner`, `listOwnerless`), Postgres and memory.
- `identity/team-register.ts`: seeds one business if the Team service has none.
- `routes/partner-provisioning.ts`, `scripts/partner-owners.ts`.

## Not in this ticket

Approving the app without an operator (MUT-2559), organizations that began in Makhzan (BAR-131), any screen.

## Release order

1. Mthool sends the token at sign-up. Today's API ignores the header, so nothing breaks.
2. This API. From here a call without a person can't make a business.
3. `partner:owners` for the businesses without an owner.

## QA scenarios

Server only; API tests cover them: a connected person; someone new; an address with an unconnected account; a free-plan owner whose first business stays open; picking a business; the same call twice and two at once; an old business without an owner; Team service down.
