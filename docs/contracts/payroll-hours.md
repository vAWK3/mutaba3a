# Payroll hours: an approved month on the accountant's desk (MUT-2431)

**Status:** built on the server, off (`PAYROLL_HOURS`). For Mthool (MTHOOL-38). It replaces the proposal in Mthool's ADR 0006; what differs is at the end.

An HR app files each employee's approved month to the business's accountant. The accountant files the payslip, someone pays it, and the app reads both back. Nothing here is a ledger posting: money goes through `payroll-posting.md`.

Once a month is filed, MTB3A is the truth for payslip and payment.

## The door

- The app's service token only (`X-Service-Token`), scope `payroll:file`. No API key, person's token or device may hold it: an owner could be handed a key, file a guess, and learn from the answer whether it was right.
- The profile must be a business connected to the app. Otherwise 404, the same as when the switch is off.
- **No answer to the app ever carries a figure.** It sent them; it reads back only states.

| Route under `/partner/v1/{provider}/profiles/{profileId}/payroll` | What |
|---|---|
| `GET /accountants` | Who a month can be filed to |
| `PUT /hours/{month}` | File or replace employees' months |
| `GET /hours/{month}` | State of every employee filed for the month |
| `GET /filings/{filingId}` | State of one |

## Who receives it

`GET /accountants` → `{ "items": [ { "id": "…", "name": "Khoury Accounting", "since": "2026-10-04" } ] }`

- `id` is the access the business gave that accountant. Ended and given again, it is a new id, even for the same accountant.
- `name` is the office's, or the accountant's own where there is no office.
- Someone who belongs to the business in any role doesn't count. If nobody else can read the client's payroll, the list is empty.

Every filing names one `accountantId`, and only people working through that access read it. The owner chooses the business's accountant, so a new one must not inherit sick dates: the app files again to the new id.

## File a month

`PUT …/payroll/hours/2026-11`

```json
{
  "schemaVersion": 3,
  "month": "2026-11",
  "accountantId": "5b0e…",
  "employees": [ {
    "employeeId": "…", "version": 2, "amended": true,
    "days": 18, "minutes": 8640,
    "perDay": [ { "date": "2026-11-01", "minutes": 480, "sessions": [
      { "start": "2026-11-01T08:02:00+02:00", "end": "2026-11-01T16:02:00+02:00", "autoClosed": false } ] } ],
    "overtimeMinutes": { "band1": 0, "band2": 0, "rest": 0 },
    "vacationDays": 0.5, "vacationLeft": 7.5,
    "sickDays": 2, "sickLeft": 40,
    "sickPeriods": [ { "from": "2026-11-29", "to": null, "days": 2 } ],
    "unpaidLeaveDays": 1, "otherLeaveDays": 0, "paidHolidayDays": 0
  } ]
}
```

| Field | Rule |
|---|---|
| `month` | Same as the path; not after the current month in the business's time zone |
| `employees` | 1 to 300, each once. Employees left out are untouched, so a larger business sends several calls |
| `employeeId` | The directory's id |
| `version` | 1 or more, per employee and month |
| `minutes`, `perDay` | Whole minutes; at most 31 days, each once, inside the month, 0 to 2880 (a session counts whole on the day it started, so a day can pass 24 hours); `perDay` adds up to `minutes` |
| `perDay[].sessions` | The shifts behind the day, in order: `start` and `end` with the time zone offset, `end` after `start` and possibly on the next day; `autoClosed` true = nobody checked out, so the end is not a real check-out. 1 to 50, or null = not known. Shown beside the hours, never checked against `minutes`, which is the figure that counts |
| Days | 0 to 31 (balances −999 to 999), at most two decimals |
| `overtimeMinutes`, `vacationLeft`, `sickLeft`, `paidHolidayDays` | null = not known |
| `sickPeriods` | `from` may be in an earlier month; `to` null = goes on after the month; `days` are this month's |

Unknown fields are refused, so a name, a reason or a salary can't be sent by mistake. A refusal names the field, never its value.

All or nothing. 200 with, per employee:

`{ "employeeId": "…", "filingId": "…", "version": 2, "outcome": "filed", "state": "hours_filed" }`

| Sent | Outcome |
|---|---|
| First time | `filed` |
| Same version, same figures, same accountant | `unchanged`: nothing written, nobody told |
| Same version, same figures, another accountant | `moved`: the new accountant reads it, the earlier one doesn't |
| Higher version | `replaced`: the earlier figures are gone from MTB3A |

`version` with the comparison is the idempotency: no `Idempotency-Key`. A lost answer is asked for by sending the same request again. `filingId` stays the same for an employee and month through every version.

A higher version is taken in any state. A payslip filed before it stays filed, is marked older than the hours (`payslipOutdated`), and the accountant is asked to replace it.

## Refusals

| Answer | Meaning | What the app does |
|---|---|---|
| 404 `NOT_FOUND` | Not connected, not a business, or off on this server | Month stays Approved; offer email |
| 409 `CONFLICT`, `NO_ACCOUNTANT` | Nobody to file to | Month stays Approved; say so; offer email |
| 409 `CONFLICT`, `ACCOUNTANT_CHANGED` | `accountantId` is not a current one | Read `/accountants`, have the new one confirmed, send again |
| 409 `CONFLICT`, `VERSION_OLD` | A higher version is on the desk (`details.employeeIds`) | Read the month, send the current version |
| 409 `CONFLICT`, `VERSION_REUSED` | Same version, other figures (`details.employeeIds`, never which figure) | Raise the version |
| 422 `VALIDATION_FAILED`, `EMPLOYEE_UNKNOWN` | Not in this business's directory, or deleted (`details.employeeIds`) | List them; file the others without them |
| 422 `VALIDATION_FAILED`, `EMPLOYEE_NOT_ACTIVE_IN_MONTH` | Employment doesn't touch the month (`details.employeeIds`) | Same |
| 422 `VALIDATION_FAILED`, `DAY_TOO_LONG` | A day over 2880 minutes (`details.employeeIds`, never the day or the figure) | Same |
| 422 `VALIDATION_FAILED`, `MONTH_IN_FUTURE`, or a field | Doesn't fit | Fix |
| 401, 403 `INSUFFICIENT_SCOPE`, 503 `PARTNER_SERVICE_NOT_CONFIGURED` | The app's credential | Operator |
| 429, 5xx | Try later | Retry with the same body |

`reason` is in `details.reason`. The 409s and employee 422s list every employee concerned, at most 300 ids. Limits: 300 employees and 1 MiB a call; 120 filings and 1,200 reads an hour per profile.

## Read the state

`GET …/payroll/filings/{filingId}`; `GET …/payroll/hours/{month}` answers `{ "month", "items": [ … ] }` with the same object:

```json
{ "filingId": "…", "employeeId": "…", "month": "2026-11", "version": 2,
  "state": "paid", "stateVersion": 4,
  "accountantCurrent": true,
  "payslipFiledAt": "2026-12-05T08:12:00.000Z", "payslipOutdated": false,
  "paidOn": "2026-12-09",
  "url": "https://…/p/{profileId}/you/employees?employee={employeeId}" }
```

| `state` | When |
|---|---|
| `hours_filed` | No live payslip for the employee and month |
| `payslip_filed` | A live payslip whose file passed the scan |
| `paid` | That payslip is linked to a live expense that says how it was paid |

- `paidOn` is the expense's date. A day, because MTB3A doesn't keep the moment it was marked paid.
- Who filed the payslip, the accountant or the owner, makes no difference; neither does filing it before the hours arrived.
- `url` opens the employee for someone who may see payroll in MTB3A; for anyone else it is a 404. No file is served to the app.
- `accountantCurrent` false: the accountant it was filed to no longer has access, and nobody reads the hours until they are filed again.

## Events

On the existing feed and signed webhook (MUT-1783): `entityId` is the filing, `version` its `stateVersion`. Ids only. Sent only to apps that may hold `payroll:file`.

| Type | Fires when |
|---|---|
| `payroll.payslip_filed` | The state becomes `payslip_filed` from `hours_filed`, or another payslip replaces the live one |
| `payroll.paid` | The state becomes `paid` |
| `payroll.reverted` | The state goes back: payslip withdrawn; expense deleted, unlinked, or no longer saying how it was paid |

- Sent at once after a payslip is filed, withdrawn or linked; within a minute after anything else (an edit to the expense, a scan result). The minute's check runs with `PARTNER_WEBHOOKS`; reading a state or the feed checks first, so both are always up to date.
- Changes that cancel out inside that minute may send nothing. `hours_filed` to `paid` in one step sends only `payroll.paid`.
- **Set the state from what you read, not from the event's name.** `stateVersion` only rises: keep the highest seen and ignore a lower one.
- Catch-up: the feed from the last `seq`, or `GET /hours/{month}`.
- There is no event for a whole month: the app knows whom it filed.

## When things change

| What | What happens |
|---|---|
| Accountant's access ends | They lose the hours on their next request. States and events go on. Filing to them: `ACCOUNTANT_CHANGED` or `NO_ACCOUNTANT` |
| New accountant | Reads payslips as today, but no hours filed to the earlier one until the app files them again |
| Business disconnects the app | Every route is 404 and no event is recorded. The accountant keeps the months already filed. After reconnecting, changes made meanwhile are sent |
| Employee deleted | The filing is hidden with them and answers 404 |
| 7 years after the employee's last day | Filing deleted with the rest of their payroll records |
| Business profile closed | Deleted with it |

## Who may read the figures

Only someone who (1) works through the access it was filed to, (2) may see that client's payroll, and (3) has no role in the business itself. Not only the sick fields: hours per day beside the other leave show the days nobody accounts for, and those are the sick days. `otherLeaveDays` gets the same care for the same reason, and because it can hold unpaid leave only HR may name.

They read them at `GET /v1/clients/{profileId}/payroll/hours?month=YYYY-MM`, signed in to MTB3A (MUT-2575):

- `{ "access": "full", "month", "items": [ { "employeeId", "filingId", "version", "figuresAt", "payslipOutdated", "figures", "changed" } ] }`. `figures` is what was filed, `perDay[].sessions` included; `changed` holds the earlier value of the totals the current version changed, or null. An empty `items`: nothing is filed to them for the month.
- `{ "access": "hidden", "month" }` for an accountant who also has a role in the business.
- 404 for everybody else, and from the next request once access ends. Each read is audited once per person, client, month and UTC day.

They are told the month arrived (push and bell: the client's name and the month) at most once in 24 hours per client and month, and it stays in Waiting for you until every filed employee has a payslip newer than their hours. An `unchanged` call tells nobody.

There is no route that shows them to the business: the owner's door says nothing about hours, not even that they were withheld.

## What differs from Mthool's ADR 0006

1. `schemaVersion` 3 with `accountantId`, and `GET /accountants`: Mthool must show who receives the month before the first filing and after a change.
2. Service token only, never a key.
3. Refusals are `CONFLICT` or `VALIDATION_FAILED` with a `details.reason`. `ACCOUNTANT_CHANGED` is new.
4. `outcome` gains `moved`.
5. Read answer: `state`, `stateVersion`, `paidOn` (a day, not `paidAt`), `payslipOutdated`, `accountantCurrent`. Reading a whole month is new.
6. At most 300 employees a call. A day over 2880 minutes is refused with the employees' ids (`DAY_TOO_LONG`), so the app can file the others.
7. `perDay` gains `sessions`, for the accountant to see when a day started and ended (Basel, 2026-12-25). No place, note, reason or editor.
8. The owner reads no figures at all in MTB3A, not only no sick fields.
