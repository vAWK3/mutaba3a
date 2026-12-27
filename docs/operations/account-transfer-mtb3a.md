# Account transfer: every MTB3A user onto a Barmajiyat Identity account

Epic BAR-37, story "Transfer existing MTB3A and Malafat accounts to Barmajiyat Identity". Status: DESIGN plus tooling, 2026-12-21. Nothing here has run against production: Basel runs the commands in section 9.
Decisions it rests on: ADR-711 (d5 link by proof of control, d3 source flag), ADR-719 (MTB3A exchanges the token for its own session), ADR-720 (page, providers), ADR-721 (passkeys re-enrol), Confluence PM 45580289 sections 12.4 to 13.
The Malafat twin of this page uses the same section numbers (1 to 11); only sections 2, 3 and 4 differ in content.

Goal: within about a week every existing MTB3A person can sign in with a Barmajiyat account, so MTB3A's own password and passkey sign-in can be switched off (R3) and later deleted (R4).

## 1. Facts

| Fact | Source | Consequence |
|---|---|---|
| MTB3A passwords are **argon2id** PHC strings (`users.passwordHash`, `@node-rs/argon2`). | `server/prisma/schema.prisma`, `server/src/auth/users.ts` | Identity Toolkit `accounts:batchCreate` / `auth:import` accepts HMAC, MD5, SHA, PBKDF, scrypt, standard scrypt and bcrypt. **Not argon2.** Option 1 (import the hash, same password) is impossible. This closes design brief open question O4. |
| 28 people: 27 ACTIVE, 1 DISABLED; 19 email verified, 9 not; 0 without a password; 1 operator. | census report 2026-12-20 (counts only) | Small enough to move by hand-checked batch, not a mass migration. |
| 11 hold passkeys (not only Sader); 1 has an authenticator-app second step, 1 the email second step. | census | Passkeys cannot move (RP ID `mtb3a.com` to `brmajiyat.com`, ADR-721); a TOTP secret cannot move either. Re-enrol. |
| 20 businesses (17 with one member, 3 with two), 29 personal profiles, 3 businesses with two owners, 0 live invitations. | census | Team rows are keyed by MTB3A user id until claimed (`memberRef`); see uid choice below. |
| 1 Malafat person has the same address as an MTB3A person, and that MTB3A address is **not verified**. | census overlap | One Identity user per person: the plan must reuse an existing Identity uid by email, and must not trust the unverified side. |
| `/v1/auth/identity`, `/link`, `/link/code`, `/signup` exist. Link proofs are `PASSWORD`, `EMAIL`, `OPERATOR` (`barmajiyat_identities.proof`). | `server/src/routes/identity-sign-in.ts` | Everything the transfer needs on the server exists; the transfer only does in bulk, with an operator proof, what a person would do one by one. |
| `audit_events` row `user.signed_in` carries `metadata.method` (`password`, `passkey`, `email-code`, `identity`). | `server/src/auth/sign-in.ts` | The R3 gate ("no legacy sign-in for N days") is measurable today from the database, with no PostHog dependency. |

## 2. Options

1. **Import with the password hash, same password.** Not available: argon2id. Re-hashing needs the plaintext, which we only see at sign-in. Rejected.
2. **Invite and claim (link by proof of control, ADR-711 d5).** Works for everyone, one person at a time, and needs each person to act before R3.
3. **Passkeys.** Do not move. Everyone re-enrols under `brmajiyat.com` after claiming. Part of the claim, not an alternative to it.
4. **Lazy password bridge** (MTB3A verifies the argon2 password at first sign-in and sets it on the Identity user through the Admin API, so the person types the same password). Possible, but it puts Identity Admin credentials on the MTB3A API and adds a password path we are about to delete. Rejected for a one-week job with 28 people; "Forgot password" on the Barmajiyat page gives the same result with a mailbox proof.

### Recommendation: provision, pre-link the verified, claim the rest

One mechanism, two halves:

- **Provision (operator, bulk, once):** create every ACTIVE person's Identity user with `localId = MTB3A user id`, the same email, **no password**, `emailVerified` copied from MTB3A (never raised). A person already in Identity by email (the Malafat import) is reused, never duplicated.
- **Pre-link (operator, bulk):** for people whose address MTB3A verified, write the `barmajiyat_identities` row now (`proof = OPERATOR`). They sign in on the Barmajiyat page by mailbox (Forgot password, or Google/Apple with that address), set a password, and land in their own account with no link screen.
- **Claim (person, by hand):** everyone else (unverified address, passkey-only, uid conflict) signs in to Identity, MTB3A answers `needs_link`, and they prove control with the old password or a mailed code (the existing `/link` route). No bulk trust is extended to an address MTB3A never verified.

Why this over invite-and-claim only: with 28 people a single operator batch removes the "Barmajiyat account must exist first" step for 27 people, keeps uid equal to the MTB3A user id (so the Team backfill's `memberRef` rows are already correct and no Team row has to be rewritten), and leaves the unproven part to proof of control. Why this over a mass import: nothing sensitive is imported (no password material), so there is nothing to leak or to roll back except accounts and link rows.

**uid choice:** `uid = MTB3A users.id` (a UUID, 36 characters, within the 128 limit). Exception: if Identity already holds the address (verified), that uid is reused and the Team rows for that person are re-keyed by `team:backfill -- --reconcile` (run it after the links).

## 3. Per-person states

The plan assigns each MTB3A user exactly one state (first match wins) plus flags.

| State | Rule | Provision | Pre-link | What the person does |
|---|---|---|---|---|
| `DISABLED` | `status != ACTIVE` | no | no | Nothing. Re-enabling later runs the plan again. |
| `LINK_EXISTING` | Identity already has this address, verified, and no other MTB3A user is linked to that uid | no (reuse uid) | yes if MTB3A verified, else claim | Signs in with the existing Barmajiyat account. |
| `CONFLICT` | Identity has the address under a uid already linked to a different MTB3A user, or the address maps to an unverified Identity user | no | no | Operator decides (pair tool, section 7). Never automatic. |
| `IMPORTABLE_VERIFIED` | ACTIVE, MTB3A `emailVerifiedAt` set | yes (`emailVerified: true`) | yes | Forgot password on the Barmajiyat page, then normal sign-in. |
| `NEEDS_CLAIM` | ACTIVE, address not verified in MTB3A | yes (`emailVerified: false`) | **no** | Signs in on the Barmajiyat page (verifies the mailbox there), then proves the old password or a code in MTB3A. |

Flags (not states, they combine with any of the above):

- `passkey` (11 today): re-enrol under `brmajiyat.com` after sign-in; the legacy passkey stays valid until R3 only.
- `passwordUnknown`: `passwordChosen = false` (device-code or Sign in with Malafat accounts). The old password cannot be the proof, so this person is moved to the mailbox proof; never `NEEDS_CLAIM` by password.
- `twoFactor` (2): the authenticator or email second step is set again on the Barmajiyat account page; the MTB3A one stays until R3.
- `operator` (1): moved last and by hand with Basel present; the operator console gate is re-checked on Identity claims after the transfer.
- `personalOnly`: the person has a personal profile and no business membership. Gets an Identity account like everyone else; no Team row exists for them (ADR-722: personal profiles have no team).
- `owner` / `coOwner`: owns or co-owns a business; priority in the order (section 5) and counted by the R3 gate.
- `unclaimedAccountant`: created by an accountant, never set a password (`passwordHash IS NULL`): treated as `NEEDS_CLAIM` with a mailbox proof only.

Duplicates: two MTB3A users cannot share an address (unique), so a duplicate is the same address across apps (the Malafat person: `LINK_EXISTING` or `CONFLICT`) or one human with two addresses. The second is invisible to any script and is **not guessed**: the operator pairs them by hand with proof of both (decision 4).

## 4. Why this meets the week

Counts at the 2026-12-20 census: 28 people, of whom at most 19 are `IMPORTABLE_VERIFIED`, at least 8 `NEEDS_CLAIM`, 1 `DISABLED`. The batch is minutes; the week is spent waiting for people. Every owner of a business is contacted individually (20 businesses, at most about 25 distinct owners and members). The long pole is the 8 or so who must act twice (mailbox, then proof) and the 11 who re-enrol passkeys.

## 5. Cutover sequence

Days are from D0 = the day Basel runs step 1. A day is a working target, not a promise.

| Day | Step | Who | Reversible by |
|---|---|---|---|
| before | Identity Platform upgraded, Email/Password and Google enabled, passkey, email-code and `id.brmajiyat.com` deployed (BAR-57, console steps), return URL for MTB3A confirmed (BAR-53). MTB3A API deployed with the Identity routes (already on main). | Basel | n/a |
| before | The platform's P1 fix, MUT-1753 and MUT-2584 are live (ADR-782). From then on a person who connects by password or mailed code gets a mail about it; `transfer:link` sends none. An operator is connected by script only. | Basel | n/a |
| D0 | `transfer:export-plan` (read only), review the counts, check `CONFLICT` and the operator. | Basel | nothing written |
| D0 | `transfer:import --apply`: provision. Writes a manifest of exactly what was created. | Basel | `transfer:rollback --identity` |
| D0 | `transfer:link --apply`: pre-link `IMPORTABLE_VERIFIED` and `LINK_EXISTING`. | Basel | `transfer:rollback --links` |
| D0 | `transfer:verify`: report must show zero mismatches. Then `team:backfill -- --reconcile` (dry run, then apply): drift zero. | Basel | n/a |
| D0 to D1 | Message each person (owners first): what to do, one line. Operator account last. | Basel | n/a |
| D1 to D5 | Daily `transfer:verify`: who has not signed in through Identity; owners first. Hand-help: pair tool for different-email people, send claim help. | Basel | n/a |
| D5 | R3 pre-check (section 8). If it fails, the failing people are named and the date moves; nothing is switched off. | Basel decides | n/a |
| D7 | R3: `LEGACY_SIGN_IN` off (BAR-49), phone minimum build raised only if the nudge ran a full release. | Basel | flag back on within minutes |
| later | R4 deletes the legacy code (BAR-50). | | no |

## 6. Kill switch and rollback

- **Before R3, nothing is switched off:** the old sign-in works the whole time, so any step above can be abandoned with no person locked out. This is the main safety.
- **Provision rollback** (`transfer:rollback --identity`): deletes only the Identity users in the manifest, and **refuses any that have signed in** (they are real accounts now) unless `--include-signed-in` is given. Users that were reused (`LINK_EXISTING`) are never in the manifest and are never deleted.
- **Link rollback** (`transfer:rollback --links`): deletes only `barmajiyat_identities` rows with `proof = OPERATOR` for users in the plan, one audit line each (`user.identity_unlinked`); the person falls back to the old password.
- **One person:** the same two commands with `--only <userId>`.
- **Identity down at R3:** `LEGACY_SIGN_IN` back on (the code stays until R4).
- A wrong pre-link (someone else controls the mailbox): unlink as above, then the person re-claims by password proof. The window is small because a pre-link exists only for a mailbox MTB3A verified.

## 7. Operator tools that already exist, and what is missing

Exist: `/v1/auth/identity/link` (password or mailbox), operator unlink is the rollback script. Missing and **not built here**: the migration board of PM section 12.4 (MUT-1880) and the pair tool. For 28 people `transfer:verify` replaces the board; the pair tool is a manual step (two ids on the command line of `transfer:link --pair`, not built: Basel names the two accounts and we do it as a reviewed one-off).

## 8. The gate before the old sign-in is switched off (R3)

All must hold, measured by `transfer:verify --gate-days N`:

1. Every ACTIVE person is in a final state: linked, **and** the Identity user exists with the same address. (`unlinked ACTIVE = 0`.)
2. Every owner of a business has signed in through Identity at least once (`sign-in method identity` after the link).
3. **No legacy sign-in for N days:** zero `user.signed_in` audit events with `metadata.method` in (`password`, `passkey`, `email-code`) in the last N days, other than excluded probe users given with `--allow-user`.
4. Every person with a `passkey` flag has a Barmajiyat passkey **or** a Barmajiyat password (`manage` page); counted from the passkey service, reported by hand (the passkey store is not in MTB3A's database).
5. Drift between MTB3A and the Team service is zero (`team:backfill -- --reconcile`).
6. Rollback tested: `LEGACY_SIGN_IN` back on proven once on the preview before the real switch.

**N:** ADR-711 d17 says 30 days. That cannot fit one week. With 28 named people and the flag reversible in minutes, the recommended gate is **N = 5 days** (conditions 1 to 5 plus a named check of each person not seen), not 30. This is Basel's decision (section 11); the script takes N as an argument and prints the number, so the number stays one line to change.

## 9. Commands (Basel runs them; the agent never touches production)

All scripts are dry-run unless `--apply`. Output to the terminal is counts and opaque ids only. Plan, manifest and detail files hold addresses: they are written mode 0600 into a folder outside every repository (the same guard the census uses).

```bash
# 0. folder and token (the token is yours, short lived, never stored)
OUT=~/Work/_census/transfer-mtb3a
export IDENTITY_PROJECT=barmajiyat-identity
export IDENTITY_ACCESS_TOKEN="$(gcloud auth print-access-token)"   # account with Firebase Authentication Admin
export DATABASE_URL=...                                            # read replica or production, as for the census

npm --prefix server run transfer -- export-plan --out $OUT          # read only; counts; writes plan.json
npm --prefix server run transfer -- import   --out $OUT             # dry run: counts of what would be created
npm --prefix server run transfer -- import   --out $OUT --apply     # provision; writes manifest.json
npm --prefix server run transfer -- link     --out $OUT             # dry run
npm --prefix server run transfer -- link     --out $OUT --apply     # pre-link (needs a writable DATABASE_URL)
npm --prefix server run transfer -- verify   --out $OUT --gate-days 5
npm --prefix server run transfer -- rollback --out $OUT --links              # dry run; add --apply
npm --prefix server run transfer -- rollback --out $OUT --identity           # dry run; add --apply
```

Shared helpers for the Malafat twin: `server/src/scripts/account-transfer/identity-api.ts` has no MTB3A imports (Identity Toolkit batch create, lookup and batch delete over REST with a bearer token, batching, redacted errors, a manifest). The Malafat script can copy it as is, or barmajiyat-platform can adopt it as a package later; it is not placed there from this repository.

## 10. Risks

- **Unverified-address trust.** Pre-linking only verified addresses keeps ADR-711 d5. The residual risk is a mailbox MTB3A verified long ago and the owner lost; the unlink script and the audit line cover it.
- **Identity user exists but nobody can reach the mailbox.** The person is stuck on the new side, but the old sign-in still works until R3: the gate (1 and 3) names them before the switch.
- **Passkey holders (11).** The biggest human cost: they must re-enrol; those whose only strong method is the passkey are the first to message.
- **Email deliverability of the Identity reset mail** is the one dependency of the verified path; test with Basel's own two accounts on D0 before messaging anyone.
- **Malafat overlap ordering.** If the Malafat import runs first, its uids win (`LINK_EXISTING`); if this one runs first, the Malafat script must look up by email first. Both plans use the same lookup-by-email rule; run the Malafat import after this one's `export-plan`, never concurrently.
- **Team rows after a uid that is not the user id:** the reconciler changes the owner's id in the team (Team 0.16.0, ADR-795 d7); on an older Team service it skips the business (`OWNER_CHANGED`), so run the backfill after the links, not before. Affects only `LINK_EXISTING` owners (zero today unless the overlapping person owns a business; the plan counts it).
- **Production access:** the scripts need an Identity admin token and a database URL with the right to write link rows; the read steps never write.

## 11. For Basel to decide

1. N for the R3 gate: 5 days (recommended) or 30 (ADR-711 d17, does not fit the week).
2. The `OPERATOR` proof for pre-links of verified addresses (new use of the existing enum value; recommended) or claim-only for everyone.
3. Who runs the Malafat import against Identity first (this plan assumes MTB3A's `export-plan` first, import order free).
4. The operator account and the one Malafat-overlap person: named by hand, before D0.
