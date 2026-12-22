# MUT-2316 · Research: email-first sign-in and sign-up with consent

Planner: epic-ops, 2026-12-22. The design pick (option C) and the copy were approved by Basel on 2026-12-20 (`mut-2317-wireframes.html`, `mut-2317-copy.md`), so this research backs the plan and the build; it does not reopen the pick.

## The person

A freelancer or a small-firm owner, Arabic first, usually on the phone, sometimes on the laptop at the office. They open MTB3A to log something quickly or because a mail or an accountant sent them a link. Sign-in is an interruption between them and the thing they came to do. Today they meet a screen with up to nine controls (email, password, passkey, code link, forgot password, Malafat, create account, terms, continue on this device, help). Pilot users ask Basel on WhatsApp which one to press. New sign-ups agree to terms only after the email link, in one box, with no marketing choice.

## Similar flows (patterns, from product knowledge; not re-verified on live pages in this pass)

| App | Flow | Take | Avoid |
|---|---|---|---|
| Google account | Identifier first, then the method page for that account | One field first; the next step is one decision | Per-account method lookup tells a stranger an email has an account |
| Microsoft account | Email, then "Other ways to sign in" (code, passkey, password) | "Another way" back to the list | Several screens before the person can act |
| Slack | Email, then a 6-digit code; password is secondary | Code as the main path, auto-submit on the last digit | Hiding password entirely (power users want it) |
| Notion | Email, then "Continue with email" sends a code, password if set | Same screen for sign-in and sign-up until the email is known | Ambiguous "Continue" covering two different outcomes |
| Linear | Email, then code or passkey; passkey autofill in the field | Browser passkey autofill (conditional UI) inside the email field | Showing passkey to browsers that cannot do it |
| Stripe Dashboard | Email + password, separate pages for passkey | Clear error per method | Long single form |
| Israeli/Arab apps (Green Invoice, iCount, Qoyod) | Email + password form, terms checkbox on sign-up | Unticked required terms box on sign-up is the norm locally | Pre-ticked marketing box (illegal under Israel's spam law, Communications Law §30A) |

## Content

- Method buttons named by what they are: "Email code", "Passkey", "Password". Arabic: «رمز عبر البريد الإلكتروني» (not «البريد» alone, which can read as post), «مفتاح المرور», «كلمة المرور».
- Consent: two separate boxes, the required one first; the optional one says "optional" in muted text. Links open the exact page in a new tab.
- Next is «التالي» (glossary G10: «متابعة» is the brand).

## Steal

1. Identifier first, method second (Google, Microsoft).
2. Code as the primary filled button; all three one tap (Slack, Notion).
3. Auto-submit on the sixth digit; "Another way" back (Microsoft, Slack).
4. Passkey autofill in the email field where supported (Linear).
5. Unticked, separate optional marketing box (local norm, legal requirement).

## Avoid

1. A per-email method lookup (enumeration). We always show all three; a method the account lacks answers with the same generic message as a wrong credential.
2. Pre-ticked or bundled consent.
3. Explainer lines under the buttons (minimal-copy rule).

## Usage data

PostHog project 304889, last 30 days, raw (test traffic not filtered): `sign_in_code_requested` 1, `sign_in_code_signed_in` 1, `portal_welcome_choice` 11 (8 people). There is no event for password or passkey sign-in and none for sign-up, so per-method use and sign-up drop-off cannot be measured today; volumes are too small to steer the design anyway (Basel is the only paying-scale user, see memory "No payers yet"). The new events (`signin_method_chosen`, `signin_completed` with `method`, `signup_consent_submitted`) give the baseline from the first release.
