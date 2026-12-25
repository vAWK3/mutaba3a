# Opening a business's books (general ledger replay)

MUT-1283. How the operator opens the books of a business that already has records in MTB3A, and what to check. Accountants can do it themselves only once `general_ledger_accountant_open` is on.

## What it does

1. Opens the books with the chart of the business type. The first day is 1 January of this year.
2. Fetches the exchange rates the records need.
3. Adds up every record from before that day into one opening entry. Earlier income and expense go to retained earnings.
4. Posts this year's records one by one, in date order, also into months already closed.
5. Marks the books active.

What the owner took (Pay yourself, MUT-2531) is among the records, `own_withdrawal` in the dry run: owner's drawings (3200) against the bank, never an expense. Those of earlier years stay in drawings inside the opening entry. It comes in whether `own_withdrawals` is on or off. Open the books only with a server release that has MUT-2531 (API 1.611.0 or later).

Records written meanwhile post by themselves. Stopping it, or running it again, changes nothing.

## Before the flag goes on: rehearse on a copy

Do this once, with a fresh copy of production, before `general_ledger = true` in `production.tfvars`.

1. Restore the latest backup into a local database (`npm run backup:restore-drill` in `server/` shows how) and apply the migrations.
2. For each business you will open first: the dry run, the run, then the checks below.
3. Write down how long the largest one took.

The copy holds real people's records. Delete the database when you are done.

## Open one business

From `server/`, with the Cloud SQL proxy up (`npm run db:proxy`) and `DATABASE_URL` set to it:

```bash
npm run gl:replay -- --org <profile id> --dry-run
```

It writes nothing. Read:

- **left out, refused by its posting rule**: stop, and open a bug with the record's type and id. The books would lack it.
- **left out, no exchange rate stored**: fine when its day is in the list of days the run fetches first.
- **the accounts**: does the bank or cash balance look possible? A business that never recorded its opening bank balance shows a wrong one; the accountant corrects it with a journal entry.
- **2900 Suspense**: money the owner took, in books that open as a company or a nonprofit. The accountant says whether it was a salary, a dividend or a loan.

Then:

```bash
npm run gl:replay -- --org <profile id>
```

It ends with `DONE` and the counts. If it stops half way, run it again, or leave it: the server goes on from there within a minute.

## Check it

- Run books check on the business. No finding of the kinds R22 (control account), R23 (record not in the books), R24 (entry without a record) or R26 (exchange rate).
- With the accountant: this year's trial balance totals are zero at opening and closing, and Customers and Suppliers match what is owed.

## If something is wrong

Books can't be edited or closed again from the app. Until the accountant has written in them, they can be removed and opened again: ask a developer. The records themselves are never touched by any of this.

| The job says | It means |
|---|---|
| `FAILED` | Six steps in a row failed. The error is in Sentry. Fix it, then run the command again |
| `withoutRate` above 0 | The rate provider did not answer for those days. Run `POST /jobs/v1/fx-rates/store` or wait for the morning, then use "post again" on books check's findings |
