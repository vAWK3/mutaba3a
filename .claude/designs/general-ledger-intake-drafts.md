# General ledger: ticket drafts (pm-intake, 2026-12-05)

**Created 2026-12-05.** Epic **MUT-1277**. L1 MUT-1279 · L2 MUT-1280 · L3 MUT-1281 · L4 MUT-1282 · L5 MUT-1283 · L6 MUT-1284 · L7 MUT-1285 · L8 MUT-1286 · L9 MUT-1287 · L10 MUT-1288 · L11 MUT-1289 · L12 MUT-1290. Jira holds the live text; this file keeps the decisions and the reasoning.

## Basel's decisions (2026-12-05, in chat)

- **G1 · Books of record.** The ledger is the business's books; the accountant works in MTB3A, and the חשבשבת export becomes optional. Overrides ADR-099 ID9 ("a double-entry general ledger: rejected").
- **G2 · Accrual basis.** Entries are stored by income, bill and expense dates. Cash-basis views are derived. Amends ADR-422 d2 (cash basis, provisional).
- **G3 · Who sees it.** Owners never see debits or credits. Accountants (accountant grant) and firm Bookkeepers see the chart of accounts, journal, trial balance and manual entries.
- **G4 · Currency and history.** Each profile's ledger runs in its `defaultCurrency` at the rate on the transaction date (FxDailyRate). Every line keeps its original amount and currency (ADR-004 holds). Existing records are replayed in to set opening balances.
- **G5 · Order.** Right after pilot end (MUT-1101), next to Sondok phase 0 (MUT-1175): first in `after_pilot`, ahead of MUT-1175.

## Provisional defaults (stand unless Basel changes them)

- **P1** Business profiles only. Personal profiles get no ledger.
- **P2** Signed-in only. Local mode (`src/hosted/local`) posts nothing (MUT-290: nothing moves signed-out records into an account).
- **P3** A closed month locks every posting, income and payments included. Overrides ADR-099 d11 (income not locked).
- **P4** Nothing is edited or deleted. A correction is a reversal plus a new entry, and an edit to a source record does the same.
- **P5** Entry numbers are gap-free per profile per year.
- **P6** Phone: no change. Phone writes post through the server.
- **P7** Modules send business events, never journal lines. The accountant maps each event type to accounts.
- **P8** MUT-1162 (חשבשבת export, ranked before pilot end) is built on today's derived journal and switches to the ledger in L11.

## Questions for Narabnd's accountant (asked in L1, block nothing but L2's template)

1. The chart-of-accounts template per dealer type (licensed, exempt, company, nonprofit), mapped to form 6111 codes.
2. Whether the uniform file's B100 follows the accrual books, or stays cash basis as ADR-422 has it.
3. Card sales: one card-clearing account per acquirer, or one in total.
4. Whether payroll arrives as one summary entry per run (from Hilan, Michpal or the accountant).

---

## Epic

**Summary:** General ledger: MTB3A keeps double-entry books that every module posts into
**Priority:** High · **Labels:** `ledger`, `erp`

**Problem:** MTB3A has no stored ledger. ADR-099 rejected one, and the uniform file builds a cash-basis journal only on export (ADR-422). Without books of record MTB3A can't be the financial base Sondok, procurement, inventory, payroll and project costing post into, and the accountant still keeps the real books elsewhere. The pending Tax Authority registration already declares double-entry books.

**Scope (in):**
- A chart of accounts per profile.
- A journal and its posting engine.
- Posting rules for every existing record, and a replay of history.
- Reconciliation with the customer and supplier ledgers (subledgers).
- Month and year close on the ledger.
- Manual entries and ledger reports.
- The accountant's ledger views.
- The uniform file and exports read from the ledger.
- A posting API for partner modules.

**Scope (out):**
- Procurement, inventory, payroll calculation and manufacturing modules (each its own epic once a paying client asks).
- Owner-facing ledger screens (G3).
- Phone work (P6).
- Personal profiles (P1).
- Local mode (P2).
- Bank-feed reconciliation beyond today's statement upload.

**Acceptance criteria:**
- [ ] Every money write on a business profile posts a balanced entry in the same transaction, and an edit or delete posts a reversal.
- [ ] Replaying an existing profile gives a balanced trial balance. The customer and supplier control accounts equal the open receivables and open bills, per currency.
- [ ] An accountant sees the chart of accounts, journal, trial balance, account card, P&L and balance sheet in ar, en and he, and can post a manual entry.
- [ ] The uniform file's B100/B110 come from the stored journal.
- [ ] A partner app posts a business event through the API, idempotently.

**Links:** relates MUT-1156 (derived journal), MUT-1162 (חשבשבת export), MUT-1175 (Sondok), MUT-1055 (books check), MUT-566 (issuing), MUT-713 (firm invoicing, Bookkeeper), MUT-989 (payroll documents). Overrides ADR-099 ID9 and d11; amends ADR-422 d2.

---

## Children

Sizes: S ≤1 week, M 1–3 weeks, L 3–6 weeks, for one developer with Claude.

### L1. Design brief, ADR and accountant sign-off for the ledger (Task, S)
- **Scope:**
  - Write the design brief at `.claude/designs/general-ledger.md`, with a QA scenarios section.
  - Write an ADR recording G1–G5 and P1–P8, with override logs for ADR-099 ID9 and d11 and the ADR-422 d2 amendment.
  - Write the posting-rule table: every source record × event (create, edit, delete, approve, pay, refund, credit, convert) → lines.
  - Put the four questions above to Narabnd's accountant.
- **Acceptance criteria:**
  - [ ] The brief and the ADR are merged.
  - [ ] The posting-rule table covers every model that moves money (Receivable, Payment, PaymentAllocation, Refund, ReceivableCredit, IssuedDocument, Expense, Bill, BillPayment, Conversion, BankStatementConfirm).
  - [ ] The accountant's answers are recorded, or the provisional defaults are named.
- **Blocks:** L2–L12.

### L2. Server: chart of accounts per profile (Story, M)
- **Scope:**
  - Account: code, names in ar, en and he, type (asset, liability, equity, income, expense), normal side, parent, form 6111 code, system flag, archived.
  - Templates per dealer type, seeded when a business profile is created or replayed.
  - System accounts: customers control, suppliers control, VAT out, VAT in, cash, bank, card clearing, goods received not billed, retained earnings, FX gain and loss, rounding.
  - Accountants and Bookkeepers can add, rename and archive accounts.
- **Acceptance criteria:**
  - [ ] Each dealer type gets its template.
  - [ ] A system account can't be archived.
  - [ ] An account with lines can't be deleted, only archived.
  - [ ] Owners and Submitters get 403.
  - [ ] OpenAPI is updated.

### L3. Server: journal and posting engine (Story, L)
- **Scope:**
  - JournalEntry: a number gap-free per profile per year, date, source type and id, memo, reversal-of, actor, posted-at.
  - JournalLine: account; debit or credit in home-currency minor units; original amount, currency and rate (with the rate's source and date); dimensions (customer, vendor, project, employee, device, branch).
  - Rules:
    - Balanced, enforced by a deferred DB constraint.
    - Immutable: no UPDATE or DELETE, reversals only.
    - Idempotent per source event (unique source key).
    - Refused in a closed month (`PERIOD_CLOSED`).
    - FX rounding goes to the rounding account.
  - Posting runs behind the repository port, in the same transaction as the source write.
- **Acceptance criteria:**
  - [ ] An unbalanced entry is refused by the database.
  - [ ] Posting the same source event twice yields one entry.
  - [ ] A posting in a closed month fails the whole write.
  - [ ] A foreign-currency line carries its original amount and the rate used.
  - [ ] `test:db` covers the constraints.

### L4. Server: posting rules for every existing record (Story, L)
- **Scope:** wire L3 into every money write, per L1's table.
  - Accrual income: Dr customers / Cr income / Cr VAT out on the income date.
  - Payments and allocations; credits; refunds.
  - Issued documents (320, 305, 330, 400), with no double count against the receivable they settle.
  - Approved expenses only.
  - Bills (Dr expense + VAT in / Cr suppliers) and bill payments. A bill-posted expense posts nothing extra (ADR-099 D7).
  - Conversions, with FX difference.
  - Bank-statement confirms, through the records they create.
  - Edits and deletes post reversals.
- **Acceptance criteria:**
  - [ ] Each row of L1's table has a test from the source write to the expected lines.
  - [ ] After a full fixture month the trial balance is balanced.
  - [ ] Pending and rejected expenses post nothing.
  - [ ] Phone and portal writes post the same entries.

### L5. Server: replay history into the ledger (Story, M)
- **Scope:**
  - A per-profile replay job that is resumable, idempotent and has a dry run.
  - It posts every existing record in date order and opens closed years into retained earnings.
  - An operator CLI and an audit event.
- **Acceptance criteria:**
  - [ ] A dry run reports entries and totals without writing.
  - [ ] A replayed profile is balanced, and its control accounts equal its open receivables and bills per currency.
  - [ ] A second run changes nothing.
  - [ ] Run against a prod-shaped copy before rollout (in the runbook).

### L6. Server: ledger checks in books check (Story, S)
- **Scope:** new books-check rules (MUT-1055):
  - A control account differs from its subledger.
  - A source record has no entry.
  - An entry has no source and isn't manual.
- **Acceptance criteria:**
  - [ ] Each rule fires on a seeded gap and stays silent on clean books.
  - [ ] Findings carry counts, never amounts or names (ADR-432).

### L7. Server: month and year close on the ledger (Story, M)
- **Scope:**
  - A closed month locks every posting (P3).
  - Year close posts the closing entry (income and expense to retained earnings).
  - Reopen needs a reason and is audited; an adjusting entry in an open period is the alternative.
  - Close is blocked while L6 has open findings.
- **Acceptance criteria:**
  - [ ] Income, payment, expense and manual writes in a closed month all get `PERIOD_CLOSED`.
  - [ ] After year close the income and expense accounts open at zero.
  - [ ] Reopen and reclose leave the trial balance unchanged.

### L8. Server: manual journal entries (Story, M)
- **Scope:**
  - Accountants and Bookkeepers create an entry: lines, memo, attachments and dimensions.
  - They can reverse it; they can't edit it.
  - System accounts that have a subledger (customers, suppliers) can't take manual lines, so subledgers can't drift.
- **Acceptance criteria:**
  - [ ] Unbalanced entries are refused.
  - [ ] Owners get 403.
  - [ ] A manual line on a control account is refused.
  - [ ] The entry is audited with its actor.

### L9. Server: reports from the ledger (Story, M)
- **Scope:**
  - Trial balance, account card (כרטסת), P&L and balance sheet.
  - Filters: period, dimension (project, branch), and cash or accrual view (G2).
  - Outputs: API, CSV and PDF in ar, en and he.
- **Acceptance criteria:**
  - [ ] The reports agree with each other on fixture data (P&L net = change in retained earnings before close).
  - [ ] The cash view matches ADR-422's cash rules on the same data.
  - [ ] PDFs render right to left in Arabic and Hebrew.

### L10. Portal: the accountant's ledger views (Story, L)
- **Scope:**
  - In the accountant desk (`/client-books/$profileId`) and for firm Bookkeepers: Chart of accounts, Journal, Trial balance, Account card, P&L, Balance sheet.
  - A manual-entry drawer (drawer-first).
  - Patterns follow DESIGN.md.
  - Owners see nothing new (G3).
- **Acceptance criteria:**
  - [ ] Each view loads, filters by period and dimension, and exports.
  - [ ] A manual entry posts from the drawer and shows in the journal.
  - [ ] The views are absent for owners and Submitters.
  - [ ] ar, en and he, right to left.
  - [ ] Release-QA features in `qa/features/portal/ledger.yaml` with passing specs.

### L11. Server: uniform file and accounting exports read from the ledger (Story, M)
- **Scope:**
  - B100/B110 and the trial balance in `report.html` come from the stored journal and chart (basis per the accountant's answer 2).
  - MUT-1162's חשבשבת export reads the ledger (P8).
  - ADR-422's builder is removed.
- **Acceptance criteria:**
  - [ ] The simulator accepts the file.
  - [ ] B110 balances equal the trial balance.
  - [ ] A re-export of a closed period is identical (it no longer changes after a late payment).

### L12. Server: posting API for partner modules (Story, M)
- **Scope:**
  - `POST /v1/ledger/events` takes typed business events: daily close (Z), drawer over or short, card settlement, goods received, stock movement, payroll run summary.
  - The idempotency key is required.
  - A new `ledger:post` scope, limited to one profile, over OAuth or device credentials (MUT-1176).
  - The accountant maps each event type to accounts (P7); an unmapped event is refused with a clear code.
  - OpenAPI is updated.
- **Acceptance criteria:**
  - [ ] A Sondok Z close posts one entry.
  - [ ] Replaying the same key returns the same entry.
  - [ ] A token without the scope, or for another profile, is refused.
  - [ ] A card settlement clears card clearing into bank, with the fee to expense.
- **Relates:** MUT-1175, MUT-1176.

## Build order

L1 → L2 → L3 → L4 → L5 → (L6, L7, L8, L9 in parallel) → L10, L11 → L12 (before Sondok's Z close needs it).
