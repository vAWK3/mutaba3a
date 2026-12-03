# Accountant messages: design brief (MUT-978, epic MUT-977)

Basel's pick, 2026-12-03: **A, Desk drawer.** «أرسل رسالة» on Client books opens a right-side drawer with four numbered steps; the client reads from a "From your accountant" row on You (phone and portal). Cadence and caps: yes, as proposed (built in MUT-981, ADR-392 to 394).
Sources, read-only: `mut-977/research.md` (similar apps), `mut-977/ux.md` (IA, flows F1 to F6, states, copy deck), `mut-977/plan.md` (data model, API, rules, telemetry), `mut-977/wireframes.html` (alternatives A, B, C; A is the pick, the other two stay as the record). ADRs: 392 to 394 (MUT-981), 423 to 425 (this ticket).

## Problem and acceptance criteria
An accountant tells many clients the same thing (send receipts, VAT due, office closed) and today does it by hand on WhatsApp. They write or pick a template, choose who, check, send or schedule; each client reads it in the app, and gets a push, or an email without a device. One-way; a client can mute email and WhatsApp per accountant. Criteria are on MUT-979 to 985.

## Components and API
Portal accountant: `src/hosted/pages/client-books/messages/` (library, editor, send flow, Scheduled, Sent) under `?messages=` on `/client-books` (the drawer) and the desk's Messages tab. Portal client: `src/hosted/pages/you/AccountantMessagesPage.tsx`, route `/messages/$id`, mute switches in You › Notifications, the mail-off page. Phone: `lib/presentation/screens/accountant_messages/`. API: `plan.md` §3; types are generated into `src/hosted/api/schema.d.ts`.
Error states: 404 (flag off: no entry), 402/409 `PLAN_LIMIT` (MUT-733 copy through `PlanLimitNotice`), 409 `RECIPIENTS_CHANGED` (back to Check), 422 `AMOUNT_NOT_ALLOWED`, `QUIET_HOURS`, `PAST`, 429 (20 sends a day).

## Reuse (COMPONENT_REGISTRY)
| Need | Reuse |
|---|---|
| Right-side drawer | `src/hosted/components/Drawer.tsx`, URL-driven like `?vat=` (VatPeriodDrawer) |
| Over the cap | `PlanLimitNotice` (MUT-731/733) |
| Client picker | `ClientPicker` |
| Mail-off page | `pages/mail-off/MailOffPage.tsx` (ADR-384 d2: asks before acting) |
| Push | `PushKind accountant_message`, phone `push_navigation.dart` |
| Variable fill | the server's `fill()` only; the portal shows its preview |
| Malafat prior art | MAL-468/473 saved replies |

## i18n and cost
ar first, then en and he (he behind the ADR-376 flag); copy deck `ux.md` §6, minimal labels. Levantine months through `getLocale`. Cost: Resend and FCM only; WhatsApp is the accountant's own Meta bill (ADR-425).

## QA scenarios (feature ids)
- `qa/features/portal/accountant-messages.yaml`: `templates-copy-edit`, `templates-test-send` (MUT-982); `send-now`, `schedule-cancel`, `retry-one`, `over-cap` (MUT-983).
- `qa/features/portal/client-messages.yaml`: `read-from-list`, `email-deep-link`, `mute-stops-email`, `one-click-unsubscribe` (MUT-984).
- `qa/features/ios/accountant-messages.yaml`: `list-and-read`, `push-opens-message`, `mute-switch` (MUT-985).
