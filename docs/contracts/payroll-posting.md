# Payroll posting: what an HR app sends to the books (MUT-1689)

For Mthool (MTHOOL-38) and any later HR app. The door, the idempotency rule and the change feed are the ones every partner app uses (ADR-565, MUT-1290); this page says what payroll puts through them. Field-level schemas: `LedgerEventInput` and `LedgerEventPayrollRunSummary` in `server/openapi/openapi.yaml`, listed under `x-ledger-event-types`.

## Who posts what

| What happened | Who writes it to MTB3A | How |
|---|---|---|
| A payroll run was approved | The HR app | `payroll.run_summary`, one event per run and currency |
| A payslip was filed | A person: the owner or the accountant | MTB3A's own payslip screens (ADR-628). An app files none |
| The net pay was paid | A person | The Salaries expense MTB3A makes from the payslip, or any expense |
| The authorities or the pension fund were paid | A person | An expense, or the accountant's own journal entry |

The app posts a run once it is approved and its figures are final, not when it is paid.

## Who may post

- The app's service token (`X-Service-Token`), for any business connected to the app; or the business's API key issued for the app, for that business only. Both need the scope `ledger:post`. To read the books back they need `ledger:read`.
- There is no payroll scope of its own. An app that may post events may post this one.
- Never a person's token and never a device.
- The business must be connected to the app and its books open; anything else is 404.

## Post a run

`POST /partner/v1/MTHOOL/profiles/{profileId}/ledger/events`

```http
X-Service-Token: …
Idempotency-Key: run-2026-12-v1
```

```json
{
  "type": "payroll.run_summary",
  "schemaVersion": 1,
  "occurredOn": "2026-12-31",
  "currency": "ILS",
  "reference": { "externalId": "run-2026-12" },
  "payload": {
    "period": "2026-12",
    "grossPayMinor": 2500000,
    "deductions": [
      { "kind": "income_tax", "amountMinor": 310000 },
      { "kind": "national_insurance", "amountMinor": 145000 },
      { "kind": "pension", "amountMinor": 150000 }
    ],
    "employerCosts": [
      { "kind": "national_insurance", "amountMinor": 120000 },
      { "kind": "pension", "amountMinor": 162500 },
      { "kind": "severance", "amountMinor": 150000 }
    ],
    "netPayMinor": 1895000
  }
}
```

| Field | Rule |
|---|---|
| `Idempotency-Key` | The run's own id with its version. The same one never posts twice |
| `occurredOn` | The day the pay belongs to in the books: the last day of the month it is for. Not the payment day |
| `reference.externalId` | The app's run number: letters, digits and `_ . : / # -`. `reference.label` is refused here |
| `period` | The month the pay is for |
| `grossPayMinor` | All gross pay, in agorot |
| `deductions` | What was withheld from the employees: `income_tax`, `national_insurance` (health insurance included), `pension`, `training_fund`, `other`. One row per kind |
| `employerCosts` | What the business pays on top: `national_insurance`, `pension`, `severance`, `training_fund`, `other`. One row per kind |
| `netPayMinor` | What the employees receive. Gross is the deductions and the net |

**No personal data.** Totals only: no employee, name, ID number or head count, and no field that could hold one. An unknown field is refused. A run of one employee is that person's pay all the same, so the events are read only by the accountant, the bookkeeper and the app that sent them.

## What comes back

| Answer | Meaning | What the app does |
|---|---|---|
| 201 `posted` | In the books, with its entry number | Nothing |
| 202 `held` | Kept. The accountant has not said where the parts in `roles` go | Nothing. It posts by itself, and `ledger_event.posted` says so |
| 409 `PERIOD_CLOSED` | The month is closed (`details.month`) | Show it. The owner or accountant reopens the month; then send the same event again, same key |
| 409 `CONFLICT`, `ALREADY_SUPERSEDED` | A later correction exists (`details.eventId`) | Correct that one |
| 422 `VALIDATION_FAILED` | `GROSS_DIFFERS`, `KIND_REPEATED`, `LABEL_NOT_TAKEN`, `NO_RATE`, or a field that does not fit | Fix and send again |
| 422 `IDEMPOTENCY_KEY_REUSED` | This key already carried another run | Send the change as a correction, with a new key |
| 403 `INSUFFICIENT_SCOPE`, 404 | No `ledger:post`; not connected, or the books are not open | Stop until the connection or the books change |

**A corrected run** is a new event with a new key and `"supersedes": "run-2026-12-v1"`. The old entry is reversed and the new one posted together. The next correction names this one.

**Status later:** `GET …/ledger/events/{eventId}`, or the change feed and webhook (`ledger_event.posted`, `.held`, `.reversed`; ids and a version, no amounts).

## In the books

| Part | Side | Account until the accountant maps it |
|---|---|---|
| `gross_pay` | Debit | 5400 Wages |
| `employer_<kind>` | Debit | 5410 Wage costs |
| `net_pay_due` | Credit | none: held |
| `<kind>_due` (deductions and employer costs of a kind together) | Credit | none: held |

The first run is therefore held until the accountant names the accounts for what is owed. The mapping keys are `MTHOOL:payroll.run_summary:<part>`.

## The salary expense (MUT-1575): wages count once

The run says what the month cost. The Salaries expense says the net pay left the bank. If both posted to Wages, the net pay would be counted twice. So before the first run the accountant sends both to one liability account:

1. Add an account, for example "Wages payable" (liability).
2. Map `MTHOOL:payroll.run_summary:net_pay_due` to it.
3. Map the expense category Salaries to it.

The run then owes the net pay and the Salaries expense pays it off; at the end the account is at zero, and what is left on it is pay not yet paid. A business with no HR app changes nothing: its Salaries expenses go on posting to their usual account. Mappings change only what posts afterwards.

Outside the books nothing changes: the Salaries expense stays the money that left, in the owner's Expenses and reports. The run itself never appears there.

## Who sees it

- **The accountant and the bookkeeper:** the entry, by its run number; while it waits, `GET …/ledger/held-events` with the keys to map; books check counts held events.
- **The owner:** no journal and no debit or credit (ADR-564 G3). They see the Salaries expense and the payslips, as today.

## Not in this contract

The approved month on the accountant's desk, and `payslip.filed` and `month.paid` back to the app (MTHOOL-38), are not ledger postings. They are in `payroll-hours.md` (MUT-2431, planned).
