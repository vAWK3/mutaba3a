# The weekly guide mail (MUT-2053, epic MUT-2048)

The epic's design is in `.claude/designs/mut-2048/`: `shape.md` (the problem, who, consent), `ux.md` (mail, mail-off page, settings, copy), `wireframes.html` (Basel picked A for settings and M1 for the mail, 2026-12-22), `plan.md` (T1 to T13). Decisions: ADR-745. This page is the server's part.

## What it does

Every Sunday at 10:00 Israel time (and at 14:00 for whoever the first run missed), each owner who said yes to marketing email gets one mail about one feature they do not use yet. When nothing is left to teach, they get nothing.

## Who is passed over, in this order

| `skip` | Why |
|---|---|
| `closing` | account deletion asked for |
| `new-account` | under 7 days old |
| `never-signed-in` | Basel, 2026-12-22: not in v1 (`includeNeverSignedIn`) |
| `no-consent` | no yes to `marketing_email`, or a provisioner's yes on an unclaimed account |
| `opted-out` | the guide's own switch is off |
| `not-an-owner` | an accountant with no business of their own |
| `already-sent` | this ISO week |
| `recent-news` | product news in the last 7 days |
| `suppressed` | the address bounced or complained |
| `nothing-left` | every guide is used, sent, off for them or not in their language |

## Contracts

- `POST /jobs/v1/weekly-guide/send` (job token): counts. `POST /admin/v1/weekly-guide/send {dryRun}` (admin token): counts and a row per person, no address.
- `GET /v1/me/mail-prefs` → `weeklyGuide: {on} | null` (null = show no switch). `PUT` and `POST /v1/mail-preferences/category` take `weeklyGuide`; from a mail's link the answer adds `marketingEmail: {on}`.
- `POST /v1/mail-preferences/marketing-off {token}` → `{on: false}`. Undo: `/category` with `productNews`, `on: true`.
- One-click: `?mail=weekly-guide`, turns off only the guide.

## Failures

A capped run stops and the week's next run goes on. One unreadable person is logged by id and tried again. A send that could not be written down is remembered from the ledger or from the mailer's send log, and not repeated.

## Reuse

`ladderOf` (used), Get started's facts (which features are on), `mail-links`, `recordMailSend`, the mailer's caps and send log, the mail frame, `setMarketingEmail`, the mail-off token.

## Cost and infra

One Cloud Scheduler job, a few reads per person a week, one nullable column. Shares the daily mail cap.

## i18n

Title and lead come from the guide files, in the person's language: Arabic by default, Hebrew behind `PRODUCT_NEWS_HEBREW`, else English. Subjects and buttons: MUT-2055.

## QA scenarios

1. **`portal-selfservice.weekly-guide.job`**: owners in different states → the operator's dry run → each gets the right guide or the right reason → "Stop all marketing mail" and its undo change the answer → the real run mails nobody while the order is not approved.
2. With MUT-2055 (`weekly-guide.mail-render`): the real run sends the approved mail, a second run sends nothing new, the button opens the feature.
3. With MUT-2054 and MUT-2385: the switch and the mail-off page.
