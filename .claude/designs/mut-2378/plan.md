# MUT-2378 · Plan: one more ask about marketing emails after a self-service sign-up

Planner: epic-ops, 2026-12-22. One ticket of epic MUT-2316. Jira is the source of truth. UI waits for Basel's pick (`wireframes.html`); copy in `copy.md`; sources in `research.md`.

## Where it sits

As soon as the account exists and before the first setup step, once.

- **Portal** (`/setup`, a SIGNUP link): What will you track? → password → passkey offer (when due) → **this ask** → business details or receipt tour → categories (business) → AI reading ask (when due) → first page.
- **Phone** (`/welcome`, `SignupFlowScreen`): email code → terms and app lock gates as today → **this ask** → What will you track? → business details or receipt tour → AI reading ask (when due) → Capture.

Why there: at the end it would sit against the AI reading ask, two consents in a row, right after "Scan a receipt" was tapped. On the portal it does follow the passkey offer when the device has one. That one stays where it is, because it belongs to the password just set. The Solo trial step, usage consent, voice card, app-lock offer and phone passkey offer come after the first page and don't move. The ask writes a `shown` row in the moments ledger, so the arbiter holds back other asks as it does after the AI reading step.

## Who sees it

The server decides. Due when all are true:
1. the latest `marketing_email` answer is `no` with source `signup`;
2. that answer is at most 7 days old;
3. the person's `marketingEmail` prompt was never shown;
4. the moment switch `ask.marketing_email` is on (the operator's off switch, no release needed).

Rule 1 alone leaves out people who ticked the box, accounts opened by an accountant, the operator or Malafat (MUT-2375 gives them other sources or none), accounts from before MUT-2318, and sign-ups through the older screens, where there was no box. A client shows it only inside the two sign-up flows above, never at an ordinary sign-in. Someone whose account waits for review, or who drops out before this step, isn't asked later.

## Server (MUT-2381)

- `GET /v1/me` gets `marketingEmailAsk: { due: true }`, only when due. The answers are already read for `consents`; pass them on rather than read them twice. Read `users.prompts` only when rules 1 and 2 hold, so other people cost no query.
- `POST /v1/me/marketing-email-ask` `{ step: 'shown' | 'accept' | 'decline' }`, person session only → `{ marketingEmail: boolean }`.
  - Each step spends the prompt (idempotent, under the existing row lock in `answerUserPrompt`), so a closed tab doesn't bring the screen back.
  - `accept` writes yes with the new source **`signup_ask`** and the client's surface, through `setMarketingEmail`, only while the latest answer is still the sign-up's no. Otherwise it changes nothing and answers with the current state. The check and the write are one transaction. It works after `shown`, and without it.
  - `decline` writes no consent row and no `consent_events` row.
- `prompts/policy.ts`: key `marketingEmail`, person scope, `maxShows: 1`. `POST /v1/me/prompts/marketingEmail/answer` answers 404: a yes there would record no consent.
- `consent/rules.ts` and `marketing-email.ts`: the source `signup_ask` (10 characters; the column holds 16). **No migration.**
- `moments/catalog.json`: `ask.marketing_email`, class `consent`, phone and portal, interrupting, prompt source with `needsCandidate: true`, so `GET /v1/me/moments/next` never picks it. The portal's id list (`portalMoments.ts`) gets it as not rendered by the arbiter. The phone's pinned copy moves in the phone ticket.
- `docs/analytics/events.json`, `serverEvents`: `signup_ask` in `marketing_email_consent_changed.source`; a new `marketing_ask {step: shown|accepted|declined, surface}`, once per step per person. Server events, because most people haven't answered the usage consent at this point and client events would undercount.
- OpenAPI, `API_VERSION`, portal `schema.d.ts`.

**ADR-724 addendum (draft; numbering at merge).** A self-service sign-up that left the marketing box off is asked once more, inside the sign-up flow. The yes is recorded under `signup_ask`; the no stays the sign-up's own. "Asked" lives in `users.prompts` (ADR-383), so it holds on every device, and it is spent when shown.

**Tests first:** due and not due per rule (ticked, provisioned, `existing_account`, no answer, day 8, already shown, switch off); shown on one device then not due on another; two `shown` at once; accept after shown, accept twice, accept after Settings changed the answer; decline leaves both consent tables as they were; the generic prompt route refuses the key; events once each; a store contract case on Postgres.

## Portal (MUT-2378)

- New `src/hosted/pages/auth/SignupMarketingStep.tsx`, drawn as picked. `SetupPage.tsx` `SetupForm`: after the passkey step or in its absence, and only when `signup` and `me.marketingEmailAsk?.due`, then `pathStartFor(...)`. Both ways into the path (`afterSignup` and the passkey step's `onDone`) go through one function.
- `shown` is sent when it appears, without waiting. A tap goes on at once and saves in the background with one retry. If a yes still fails, a toast says so.
- Focus goes to the heading, as in `SetupPasskeyStep`. `/v1/me` in the cache is marked not due.
- Copy in `src/hosted/i18n/{ar,en,he}.json`; `npm run i18n:glossary`.
- Tests: `SetupPage` order with and without a passkey, business and private; not shown when not due, on a claim, on recovery; one tap each way; a failed or hanging save doesn't hold the page.

## Phone (MUT-2382)

- `SignupFlowScreen`: a first stage before the choice when `me.marketingEmailAsk.due`, on `SignupPage` with both buttons pinned; `PopScope` as on the choice page. New `signup_marketing_step.dart`.
- The Me model reads the field (absent = not due). A small repository call for the route, with the same background save and snackbar.
- Copy the moments catalog and `events.json` again and move their pins. Strings in the ar, en and he `.arb` files.
- Tests: stage order, not due, one tap each way, offline goes on, 320×568 at 1.3 text scale and larger with both buttons visible, RTL.

## Checked against the plan (own adversarial pass)

- **Asked twice?** Spent on show, server-side. If `shown` never arrives (offline), the answer spends it; if neither arrives, another device could show it once more within 7 days, but only inside a sign-up flow, which `choiceMade` already closes.
- **A yes nobody gave?** Only `accept` writes, only over the sign-up's own no.
- **Old clients:** they ignore the field.
- **Dark until the epic is:** the box exists only while `email_first_sign_in` is on (off in production.tfvars). No flag of its own.
- **MUT-2375 and MUT-2377** add sources in the same files: a small merge conflict, no order needed.
- **Release order:** server first, then portal and phone.
- **Cost:** no migration, no job; at most two small requests per sign-up.

## The illustration

One still for this screen, ordered from Claude Design after the pick and the moments pass, light and dark, with a mirrored version if the drawing has a direction. A wants a large one that works both tall (desktop half card) and wide (phone top); B a wide one; C a small wide one. No existing scene is reused without Basel's word. No brief written yet.
