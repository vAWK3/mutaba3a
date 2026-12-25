# What barmajiyat-platform needs (texts for mac-2 or Basel to file in BAR; not filed)

From the MUT-1753 plan, 2026-12-25. Read in code at `origin/mac-main` 83e466a, not tried live. Suggested parent: BAR-37.

## P1. A passkey can be added before the address is verified, and outlives the owner taking the account back

**Bug · High · security.** Comes before the pilot move and before MUT-2063.

**What happens.** `POST /v1/passkeys/register/options` (`services/passkey/src/app.ts`) needs a recent sign-in and "another way in". `hasOtherWayIn` (`ways-in.ts`) counts a password, so an account with an unverified address passes.

1. Someone makes an account with another person's address and their own password, straight against Firebase. The page's code step (BAR-107) is never seen.
2. They add a passkey.
3. The real owner resets the password, or signs in with Google. The address becomes verified and the first password is gone. The passkey stays.
4. The owner connects MTB3A, Malafat, Mthool or Makhzan. The other person signs in with the passkey, which every app takes as strong proof.

**Acceptance criteria**
1. `register/options` and `register/verify` refuse an account whose address isn't verified, read from Identity and not from the token. If Identity can't be read, they refuse.
2. When an address goes from unverified to verified, however it happens, passkeys made before that stop working. Checked at sign-in, so a reset mail or Google is covered too.
3. The same is checked for what else could be left behind on such an account: the email second step and its address, a pending address change, an authenticator app.
4. A read-only operator script lists accounts whose passkey is older than their verification. Counts and ids only.
5. Tests for each case, with a passkey planted before a reset and before a Google sign-in.

**To decide in its plan:** Identity keeps no "verified at". Either store the first time the service sees the address verified, or store on each passkey that the address was verified when it was made and refuse those without the mark. The second is simpler; passkeys made before the change need the script's check once.

**Build:** opus.

## P2. Tell an app since when a person's sign-ins are valid

**Story · Medium.** MUT-2585 needs it, before BAR-49.

One read by service key: up to 100 uids in, `[{ uid, validSince, disabled }]` out; unknown uids as `disabled: true`. The Team service already reads `validSince` for itself (`services/team/src/revocation.ts`), so it fits there. No address in the answer. Rate limited like the other by-uid reads.

**Build:** sonnet.

## P3. Later: the token names the app it was made for

Every app accepts the same audience, so for 10 minutes one app's server could use a person's token at another. All are ours today, so this is accepted. If an outside app ever signs in with Barmajiyat, the page should return a token that carries the app's name, and each app should check it.
