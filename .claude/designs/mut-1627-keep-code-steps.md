# MUT-1627 — Keep the code page open while the app or tab is away

Ticket: MUT-1627 (Story, epic MUT-1372). Decision: ADR-491. Basel, 2026-12-10: a 10-minute window, sensitive changes included.

## Problem
Every page that asks for a code (the emailed sign-in code, the sign-in's second step, a change to two-step sign-in) disappeared as soon as the person left to read the code.

Causes found:
- **Portal:** the step lived only in React state. A phone browser (and desktop Chrome's Memory Saver) reloads a background tab, so the page came back on the sign-in form or the drawer's first pane. The 2FA setup step already survived this (MUT-710, 3 minutes in sessionStorage); nothing else did.
- **Phone:** App Lock sends the app to `/lock` when it goes to the background, which rebuilds the screen on return and loses its state; the system may also close the app while the person is in Mail. Only the 2FA setup step was kept (3 minutes, Keychain).

## Acceptance criteria
- Phone and portal: a code page is still open after leaving for up to 10 minutes; on the phone, unlocking returns to it.
- After the window, the step is gone (the form or the first pane shows) and nothing typed is kept.
- Coming back sends no second code and asks no new challenge.
- Sensitive changes (turn off, new recovery codes, switch method) get the same 10 minutes.
- No code, digit or password is written to storage or logs.

## Solution
- **Portal:** `session/keptStep.ts`, one generic kept step (sessionStorage, 10 minutes from the last time the page was left, shape check, own-window check, fail-soft). Used by `pages/auth/signInResume.ts` (code step: email + sentAt; second step: challenge), `twoFactor/confirmResume.ts` (userId + action + challenge, fed to the challenge query as `initialData`) and `twoFactor/enrolmentResume.ts` (rebuilt on it, now 10 minutes). `SignInCodeStep` takes `sentAt` (open on the code field, no ask) and `onSent`.
- **Phone:** `CodeStepStore` (Keychain key `code_step_v1`, 10 minutes, `touch()` from `app.dart`'s background handler). `SignInScreen` keeps and resumes the code step and the second step; `EmailCodeStep` takes `sentAt` and `onSent`; `TwoFactorScreen` keeps and resumes the `_Prove` pane. `TwoFactorEnrolmentStore.resumeWindow` is 10 minutes.
- Every way out of a step drops it: Use my password instead, Back to sign in, Cancel, closing the drawer, a pane change, signing in.

## Reuse
Extends MUT-710's enrolment resume instead of a second mechanism; one portal helper, one phone store.

## Security
- Kept: the step's own tokens (challenge, enrolment), already held by the page for its lifetime. Never the answer.
- Bounded by the shorter of 10 minutes and the server's own expiry. Per tab (portal) or in the Keychain (phone).
- The server's limits are unchanged: 5 tries per challenge, 10-minute challenge, rate limits.

## Not in scope
Malafat's linked second step (its ticket lives only on screen), the recovery-codes pane, App Lock itself.

## i18n
No new strings.

## Cost / infra
None.

## QA scenarios
1. **portal-selfservice.signin.email-code-resume:** ask for a sign-in code, reload, type the code: the code step is back for the same address, with one mail in the outbox, and the code signs in.
2. **portal-selfservice.two-factor.change-resume:** with two-step on by email, start Turn off, reload, type the password and the mail's code: the Turn off pane is back with no second mail, and turning off works.
3. **portal-selfservice.two-factor.sign-in-resume:** password sign-in on an account with two-step, reload, type the app's code: the second step is back and the code lands on Home.

Specs are recorded at the sprint's QA (builder sprint, Basel 2026-12-09).
