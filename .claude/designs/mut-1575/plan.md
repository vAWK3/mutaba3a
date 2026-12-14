# MUT-1575 Payroll: file a payslip, read its pay into a salary expense, say how it was paid

epic-ops builder build-mut-1575, 2026-12-14. Epic MUT-989. Every technical choice is the planner's (RULES §3); product questions are in the Epic Inbox. Build: sonnet. Branch `feature/mut-1575-payslip-salary-expense` from `origin/mac-main` 41e2918ff.

## 1. What exists (so this stays small)

* Payslips (MUT-994, ADR-396 d10): file per employee and month, signed PUT, complete, 60 s download, audited, metered. Filing is accountant-only (`assertAccountantAction`); the owner's door answers 403 `NOT_ACCOUNTANT_ACTION`.
* Expenses: `POST /v1/expenses` already takes `paidWith` (CASH, BANK, CARD, CHEQUE, OTHER) and `paymentAccountId` (ADR-481, ADR-482), enforces the month close, the approval and the office-writer mark (ADR-512: the accountant writes through the client's profile with `X-Mutaba3a-Profile`), and takes an Idempotency-Key.
* Salaries is a preset category (`salaries`, `presetNameKeys`); a profile's category list carries `presetKey`.
* Books check (R1..R15; R15 is the Form 101 precedent), Needs receipt (R4), the desk's month status (`monthStatusOf`).
* The server already has `pdfjs-dist` (thumbnail worker) and a hardened reader pattern (fixed-message errors, no cause).

## 2. Decisions (technical, taken)

1. **Reading runs on our server, on the PDF text layer only.** In memory, inside one request, with `pdfjs-dist` (no eval, no fonts, no worker), after the file is READY and scanned CLEAN. No OCR sidecar, no LLM, no third party. A scanned (image-only) payslip yields `NONE`: the person types the amount. The text, the amount and the employee's name never reach a log, Sentry, analytics or an audit row; errors are fixed-message codes (the `OcrReadError` pattern). MUT-1006's scope (LLM when OCR misses, opt-in, paid plans) is **not** extended to payslips: the page carries the employee's ID number and pay, so no model sees it. ADR-562 records this (amends ADR-396 d5 and the "no pay read" line).
2. **A read proposes, never writes.** `POST …/payslips/{payslipId}/read` answers `{ status: READ | UNSURE | NONE, netMinor, currency, readMonth, monthAgrees, employeeAgrees, candidates[] }`. Amount: the line labelled net pay in Arabic, Hebrew or English (`נטו לתשלום`, `שכר נטו`, `صافي الراتب`, `Net pay`); exactly one such figure = READ, several different = UNSURE (nothing proposed), none = NONE. `monthAgrees` and `employeeAgrees` are booleans (the employee's first and last name, or the ID's last 4 digits, found in the text); the text itself is never returned. Currency is always the profile's (a payslip in another currency is the person's to type).
3. **Match, else create, never twice.** `candidates` = live, approved Salaries-category expenses of the profile, same currency and amount, dated in the payslip month or the next one, not linked to a live payslip. Portal: one candidate is pre-selected and shown with "Attach to this expense" (one tap); none = "Create expense". Creating uses the **existing** `POST /v1/expenses` with `Idempotency-Key = payslip:{payslipId}`, so a retry returns the same expense. Then `PUT …/payslips/{payslipId}/expense {expenseId}` links it. The link is one live payslip per expense and one expense per payslip (partial unique index), idempotent for the same pair, 409 `EXPENSE_ALREADY_LINKED` otherwise. No salary figure is stored on the employee or the payslip (ADR-396 d1, ADR-517 d2): the amount lives on the expense only.
4. **Link, not a copy.** `payslips.expense_id` (nullable FK, ON DELETE SET NULL). A replacement payslip inherits the link in the same transaction; a withdrawn one leaves the expense asking for a payslip (R16).
5. **How paid** is the expense's own `paidWith` + `paymentAccountId`, asked in the same step with the existing How-paid control (MUT-1420, MUT-1473). "Not paid yet" = `paidWith` null (the expense stays unanswered; R10 already reminds). A bank-transfer confirmation attaches as a receipt of the expense (existing route), offered after BANK.
6. **Paid / Unpaid** is derived: a month is Paid when its live payslip links an expense whose `paidWith` is set, Unpaid when linked with none, otherwise no status. Payslip view gains `salary: { expenseId, paid } | null`; the desk row gains `paid` (count).
7. **A Salaries expense with no payslip asks for it: Books check R16** (`ADD_PAYSLIP`), one SUGGESTED finding per such expense, its fix opens the Payslips part with the month filled from the expense date. R4 stops listing Salaries expenses (R16 is their one reminder, as R12 is for bills); Needs receipt never lists an expense a live payslip is linked to. "Later" is simply leaving the finding (Books check's own dismiss exists).
8. **Owner files.** `assertAccountantAction` goes for start, complete and withdraw; both doors use the same service; the audit `as` field already says who. Bookkeepers and submitters stay refused (ADR-395 d2).
9. **Analytics, shipped with the ticket** (events.json first): `payroll_payslip_read` {status}, `payroll_salary_expense_confirmed` {mode: created|attached, how_paid}, `payroll_payslip_ask_opened` {source: books_check}. Never a name or an amount.
10. **Phone** (mutaba3a-flutter): the same two calls plus the existing expense routes; a separate Flutter ticket is filed from this one (a child of MUT-989) and builds after this branch merges and the client is regenerated. This branch is server + portal.

## 3. Acceptance map

| AC | Proof |
|---|---|
| owner uploads, net pay read, expense proposed with the employee's month and the profile currency | server read test (text-layer fixtures ar/he/en), portal test, flow `payroll-owner-payslip-salary` |
| confirming creates exactly one expense | idempotency-key test + unique link test + flow |
| existing matching Salaries expense is attached, none created | candidates test + attach flow |
| Salaries expense without payslip asked once, "later" = Books check reminder | R16 test, R4 suppression test, flow |
| a failed or unsure read leaves the amount to type, payslip still files | NONE/UNSURE tests; portal keeps the typed field |
| how-paid offers cash, card, cheque, bank transfer, not paid yet, and the account | portal test, flow |
| accountant files the same way, Paid/Unpaid on the desk | accountant door test, month-status test |
| no salary or bank field on the employee | schema untouched; test asserts the employee view and Prisma model have no such field |

## 4. Slices

S1 owner may file (door, tests, OpenAPI). S2 migration `expense_id` + link route + view `salary` + desk `paid`. S3 reader (`payroll/payslip-reader.ts`) + route. S4 R16 + R4/Needs-receipt changes. S5 portal: Payslips part (owner files, confirm step, Paid/Unpaid chip, desk column), Books check R16 card. S6 events.json, i18n ar/en/he (minimal copy), release-qa feature + flow, `before-release.md` (none needed beyond the migration), ADR-562.

Risks: pdfjs text order for RTL payslips (fixtures from the three layouts; UNSURE rather than a guess); R4 suppression changes Needs receipt counts for Salaries rows (tested).
