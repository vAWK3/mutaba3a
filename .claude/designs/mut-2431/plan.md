# MUT-2431: Mthool's month on the accountant's desk

Planner plan-mut-2431, 2026-12-25. One ticket of MUT-1747, split in six. Contract: `docs/contracts/payroll-hours.md`. Decision: ADR-780. Layout: `wireframes.html` (Basel's pick is open). Build details are on the tickets.

## Tickets and order

| # | Ticket | Surface | Build | Waits for |
|---|---|---|---|---|
| 1 | MUT-2431 | Server: contract, storage, events | opus | nothing |
| 2 | MUT-2574 Office staff open payroll only when granted | Server and portal | opus | nothing |
| 3 | MUT-2575 The hours for the accountant: read, notice, Waiting | Server | opus | 1, 2 |
| 4 | MUT-2576 The month in the client's Payroll | Portal | sonnet | 3, Basel's pick |
| 5 | MUT-2577 The month on the accountant's phone | Phone | sonnet | 3, Basel's pick |
| 6 | MUT-2578 Remove `PAYROLL_HOURS` | Server, portal, phone | sonnet | on for everyone and QA passed |

MTHOOL-38 can be built once 1 is merged. `PAYROLL_HOURS` goes on only after 3 and 4: before that a month would land where nobody can read it.

## How a figure could reach the business, and what closes it

| # | Way | Closed by |
|---|---|---|
| 1 | The owner's payroll routes | No hours route on the owner's door, no field on any owner answer |
| 2 | Working it out: calendar days less work, vacation and unpaid days leaves the sick days | All figures withheld, not only the sick ones |
| 3 | An owner, co-owner or team member who is also in the accountant's office | Refused by their role in the client, whatever door they use; checked on each request |
| 4 | **The owner ends the accountant's access and invites a second address of their own** | A filing belongs to the access it was sent to; the app must confirm and file again to a new one |
| 5 | Guessing with an API key: file a guess, read `unchanged` or 409 | The app's service token only; the answer never says which figure differs |
| 6 | The app's read routes and events | States, days and ids only |
| 7 | Push, bell, mail, Waiting | Client's name, month and a count of employees. Never an employee's name, "sick", or what changed. Nobody with a role in the client is told |
| 8 | Audit rows (read by API keys with `audit:read`, and by the owner's own tools) | Ids, month, version, outcome. `payroll_hours` joins `SESSION_ONLY_ENTITY_TYPES` |
| 9 | Logs, Sentry, validation errors that echo the body | Field names join the log redaction; refusals name the field, not the value; a test posts a marker value and searches the log |
| 10 | Analytics | Counts in bands and an enum. No ids |
| 11 | Exports: records export, period pack, list export, accounting export, a closed profile's archive | None reads the table. A test lists who may import the repository |
| 12 | Claude (MCP), support AI, support desk, operator pages | `sessionOnly` in the store guard refuses agents and keys; support and operator code doesn't import it. An operator can see that a filing exists, not what it says |
| 13 | Database access, backups, a query in a hurry | One sealed value; the key is in Secret Manager |
| 14 | An accountant whose access ended | Checked on each request; the portal drops its cached month on a 404; pushes carry ids, so an old one opens nothing |
| 15 | Office staff the head hasn't let into payroll | Ticket 2 (Basel's rule of 2026-12-15, never built) |
| 16 | The Payroll page's print or copy by an accountant who sends it on | Can't be closed in software. No download in v1 |
| 17 | **The payslip PDF: it usually prints sick days, and the owner can open it** | Not closed. Basel's question 1 |

`otherLeaveDays` needs the same care and gets it: see 2.

## Data (ticket 1)

One additive migration, table `payroll_hours_filings`:

| Column | Note |
|---|---|
| `id` uuid | `filingId` |
| `organizationId`, `employeeId` | FKs, cascade; unique with `month` |
| `month` varchar(7) | CHECK as `payslips` |
| `provider` | which app filed it |
| `grantId` uuid null | `accountant_grants`, SET NULL: then nobody reads it |
| `version` int, `figuresSealed` text, `figuresDigest` varchar(64) | digest = HMAC of the canonical figures with the ids, so it can't be tried offline |
| `firstFiledAt`, `figuresAt`, `updatedAt` | `figuresAt` moves only on a new version |
| `stateVersion` int, `announcedState`, `announcedPayslipId`, `announcedPaidOn` | what the app was last told |

Indexes: `(organizationId, month)`, `(grantId)`. No backfill. Rollback: switch off, drop the table.

Kept: the current version only, plus the earlier value of the figures that changed (inside the sealed value). Deleted with the employee seven years after their last day (ADR-396 d7), with the profile, and hidden on the employee's soft delete.

## Surfaces (ADR-744)

| Action | Portal | Phone |
|---|---|---|
| See a client's month of hours | Payroll in the client's book | The same month as a list and a sheet |
| File the payslip | As today | Share or choose a PDF, in the sheet |
| Know that hours arrived | Bell, Waiting | Push, Waiting |

Copying a month into payroll software is desktop work; the phone is for looking up and filing one payslip.

## The accountant's way through

1. Hears once per client and month that the hours are in (a later version within the day doesn't push again; Waiting shows it).
2. Opens it from the notice, Waiting, or the Payslips count on the desk. It lands in the client's Payroll on that month.
3. Reads each employee's figures while typing them into their payroll software; opens a person for the days, sick dates and balances.
4. Uploads the payslip on the row or in the panel. The row turns to Filed and Mthool hears.
5. The hours change later: the row says Hours changed, shows the earlier figure, and offers Replace payslip.
6. The client leaves Waiting when every filed employee has a payslip newer than their hours.

States: loading (skeleton) · nothing filed (the list as today, no hours columns) · some filed ("No hours yet" on the others) · all filed · hours changed · not shown to you · unreachable (Retry; payslips still load) · offline on the phone (last list, "Offline"; no figures kept on disk) · access ended (the book says so, as today).

## Layout: a choice is needed

Today's Payroll row has a name, a documents count and a payslip. Ten figures per person, dates and a day list have no pattern in the portal, so Basel picks:

- **A. One table (recommended).** Every figure a column, unused columns left out, the days in the drawer that opens today. The accountant copies a month across many people into other software; the research (`mut-989/research.md`, Mthool's `mthool-1/research.md`) says one file per month with the same layout and totals per person. It adds columns to a table and a part to a drawer that exist.
- **B. One employee at a time.** A wide panel with Next.
- **C. List and sheet side by side.** A new layout.

Someone who also belongs to the client sees the same screen in all three: names and payslips, hours "Not shown to you".

No illustration, motion, haptic or sound is needed: it is a work table.

## Words

Formal; Levantine months in Arabic; ar and he are drafts for the Review Desk.

| Key | ar | en | he |
|---|---|---|---|
| push, bell | وصلت ساعات العمل عن {month}: {client} | {client}: hours for {month} are in | {client}: התקבלו שעות העבודה לחודש {month} |
| Waiting row | ساعات {month} · {n} موظفين | Hours for {month} · {n} employees | שעות {month} · {n} עובדים |
| Waiting group | ساعات بانتظار القسائم | Hours waiting for payslips | שעות הממתינות לתלושים |
| part | ساعات العمل | Hours | שעות עבודה |
| days | أيام العمل | Days | ימי עבודה |
| hours | الساعات | Hours | שעות |
| overtime 1, 2 | إضافية 125% / 150% | Overtime 125% / 150% | נוספות 125% / 150% |
| rest day | يوم الراحة | Rest day | יום מנוחה |
| vacation | إجازة سنوية | Vacation | חופשה |
| sick | إجازة مرضية | Sick | מחלה |
| unpaid | إجازة غير مدفوعة | Unpaid leave | חופשה ללא תשלום |
| other | إجازات أخرى | Other leave | היעדרות אחרת |
| paid holidays | أعياد مدفوعة | Paid holidays | ימי חג בתשלום |
| left | الرصيد {n} | {n} left | יתרה {n} |
| sick dates, continues | تواريخ الإجازة المرضية، مستمرة | Sick dates, continues | תאריכי מחלה, נמשכת |
| by day | حسب اليوم | By day | לפי יום |
| not known | غير معروف | Not known | לא ידוע |
| changed, was | تغيّرت الساعات، سابقًا {n} | Hours changed, was {n} | השעות עודכנו, קודם {n} |
| replace | استبدال القسيمة | Replace payslip | החלפת תלוש |
| none yet | لم تصل الساعات | No hours yet | טרם התקבלו שעות |
| hidden | غير معروض لك | Not shown to you | לא מוצג לך |
| office switch (ticket 2) | رواتب العملاء | Clients' payroll | שכר הלקוחות |

Arabic and Hebrew plurals go through the portal's plural keys. The 125% and 150% names are Israel's bands and come from the country pack.

## Questions for Basel

1. **May the owner go on opening payslips in MTB3A?** A payslip usually prints the sick days used that month and what is left, without dates. Recommended: yes, change nothing. The payslip is the employer's own document and they have to give it to the employee; the rule then covers dates and Mthool's figures. A lawyer should confirm before Mthool's HR is on for real clients.
2. **Must Mthool's HR manager confirm the accountant before the first filing, and again when the accountant changes?** Recommended: yes. The owner chooses the accountant in MTB3A, so an owner could otherwise name themselves and read the sick dates. MTB3A already refuses a changed accountant either way; the question is who may confirm the new one in Mthool.
3. **Layout A, B or C?** Recommended: A.

## Review of this plan

Checked against `/plan-eng-review`'s list, by the planner alone. Changed because of it: hiding only sick fields (leaks by subtraction); an accountant swap (4); API keys (5); events hooked on expense writes (replaced by a comparison); the per-minute job exists only with `PARTNER_WEBHOOKS` on, so reads compare first and the switch needs it in production; the 1 MiB body cap (300 employees); scan state (an infected payslip must not read as filed); a reconnect losing changes (announced values move only when an event was recorded).

Not verified: how many businesses use Payroll in production, and whether `PAYROLL` and `PARTNER_WEBHOOKS` are on there.

## Decided by Basel, 2026-12-25

- **Layout A, one table**, "but make sure drawer also has period (month) because it's important context, and for days showing the hours worked, make hover show start/end time as well". The drawer's header has the month beside the name. A day's times show on hover, on keyboard focus and on tap, one shift per line; a shift that was closed automatically is marked.
- **Payslips:** owners go on opening them, settled legally: sick days accumulated, taken this month and the new balance, never dates.
- **The accountant** is confirmed by Mthool's HR manager before the first filing and after a change (Mthool enforces it).
- Session times are sealed and read like the other hours: only through the access they were filed to.
