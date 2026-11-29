# MUT-309 — Portal: vendor bills

Status: **approved by Basel 2026-11-29** ("Yes, build it": D1–D7 as recommended), recorded as ADR-361. **Built the same day, not yet run** (no tests, typecheck, lint, build or QA in the building session).
Epic MUT-298. Parent brief `.claude/designs/firm-books.md` (§8, DR1, DR3, DR7; approved 2026-10-19, ADR-099). API: MUT-308, ADR-360, brief `.claude/designs/mut-308-bills-api.md` (merged to local `main` 2026-11-29, API `1.219.0-mut308`). Phone twin: MUT-310 (Flutter, built in parallel; shared names in §7).
Wireframe: `.claude/designs/mut-309-portal-bills-wireframe.html` (desktop portal + phone reference, en/ar, light/dark).

## 1. Problem and acceptance criteria

A firm records a vendor bill that is due later, pays it in parts and sees what it owes. MUT-308 built the API; the portal has no screen for it.

From the ticket:
- **AC1** A receipt becomes a bill in one step, and the receipt links to it.
- **AC2** A partial payment shows what is left; overdue bills are marked.
- **AC3** The Owed page shows **We owe** per currency, on firm profiles only.
- **AC4** Release-QA specs pass.

Added by this brief (from DR3 and MUT-308 §9):
- **AC5** A bill is added by hand too.
- **AC6** Aging per currency: not due · 1–30 · 31–60 · over 60 days late.
- **AC7** A payment can be reversed with a reason; the bill owes that money again.
- **AC8** An expense posted by a bill payment opens read-only, says "From bill · {vendor}" and links to the bill.
- **AC9** Home's Waiting lane lists bills overdue or due this week, by vendor and days, with no amounts.

## 2. Who sees it

- Bills exist only where `profile.firm === true` and `profile.access.bills !== 'none'` (ADR-360 d1). A non-firm profile shows no Bills tab, no We owe and no Home group. Signed out (local mode) never has a firm (ADR-360 d8), so nothing here runs over IndexedDB.
- A read-only profile (`useWriteGate().writable === false`) lists and opens bills but offers no Add, Edit, Record payment, Reverse or Delete.
- Roles (MUT-305): SUBMITTER has `access.bills = 'none'`, so the same check hides everything. No role logic here.

## 3. Screens (drawer-first)

| # | Where | What |
|---|---|---|
| S1 | **Spent › Bills** tab, `/p/$id/expenses/bills` | Aging strip per currency, status filter, the list. Primary: **Add bill**. |
| S2 | **New bill** drawer, `?newBill=1` | Vendor, amount + currency, VAT (collapsed, as DR14), bill date, due date, title, vendor's invoice no., category, notes. |
| S3 | **Bill** drawer, `?bill=<id>` | Details pane: status, Total · Paid · Left, VAT, dates, payments, receipt. Footer: Delete (only while unpaid), Edit, **Record payment**. |
| S4 | Bill drawer, pane `?bill=<id>&billPane=pay` | Amount (defaults to what is left), date (today), method (Bank transfer / Cash), reference. "Left after this" line. |
| S5 | Bill drawer, pane `?bill=<id>&billPane=edit` | The S2 fields; money fields and the bill date read-only once anything is paid (B308-11). |
| S6 | A payment row in S3 | **Reverse payment**: confirms in place with a required reason (`InPlaceConfirm appearance="row"`, CorrectionPane's rule). |
| S7 | **Review receipt** page, firm only | An **Expense · Bill** switch above the form. Bill swaps in the bill fields (due date, vendor's invoice no.); the primary becomes **Save bill**. The receipt stays large beside it. |
| S8 | **Owed** page `/p/$id/owed`, firm only | A **We owe** strip (We owe · Overdue) beside the existing strip, now titled **Owed to us**. One currency switch over both. "Bills ›" opens S1. |
| S9 | **Home**, Waiting lane, firm only | A **Bills due** group: vendor, "12 days late" / "Due 3 Dec"; overdue first, then due within 7 days; See all opens S1 filtered. No amounts. |
| S10 | **Expense** drawer, posted expense | Read-only (the existing `readOnly` drawer), a line "From bill · {vendor} ›" that opens S3; the Expenses list marks the row with a neutral **Bill** badge. |

Panes swap inside the one Bill drawer (DESIGN.md: no drawer on a drawer). The list row opens S3; nothing navigates to a page.

### S1 detail
- Tabs: Expenses · Groups · Receipts (n) · **Bills** (D2).
- Strip (per currency, `hp-strip` like Owed): **We owe** · **Overdue**, then the four aging buckets as a quiet row of label + amount. The currency switch (`SegmentedTabs`) shows only when more than one currency has open bills.
- Filter `?status=`: **Open** (default) · **Overdue** · **Paid**.
- Columns: Vendor (title under it, `dir="auto"`) · Due (date) · Status (pill) · Amount · Left. Open rows sort soonest due first (the API's order).
- Empty: "No bills yet" + Add bill. Filtered empty: the existing `NoMatch`.

### Status pills (DR7, adjusted by D3)
| State | When | Badge |
|---|---|---|
| Overdue · 12 days late | open, due before today | `badge-overdue` (rose) |
| Due in 3 days / Due today | open, due within 7 days | `badge-warning` (butter) |
| Partly paid | open, paid > 0, not overdue or due soon | `badge-neutral` |
| Paid | settled | `badge-paid` (mint) |
| (none) | open, unpaid, due later | no pill (DR7: the quiet state has no pill) |

The word always carries the meaning; colour only helps.

## 4. Decisions for Basel (defaults recommended)

| # | Question | Recommended | Alternative |
|---|---|---|---|
| D1 | Where does a receipt become a bill? | **An Expense · Bill switch on the Review receipt page** (S7). The receipt stays large beside the form, the Next receipt flow keeps working, and it is one step (AC1). | A "Make it a bill" button that opens the New bill drawer with the receipt's fields (wireframe S2, "from receipt" state). Matches the ticket's "one drawer" wording but hides the receipt behind the drawer. |
| D2 | Tab order | **Append Bills**: Expenses · Groups · Receipts · Bills. DR1's order was written before the Receipts tab existed. | DR1's: Expenses · Receipts · Bills · Groups (reorders tabs people know). |
| D3 | "Due soon" colour | **Butter (warning).** DESIGN.md (2026-10-27, later than DR7) gives peach no UI role on the web. Told MUT-310. | Peach as DR7 said (breaks DESIGN.md). |
| D4 | Pay several bills of one vendor at once | **Not now**: one bill per payment from its drawer. The API already takes `allocations[]`; a "Pay vendor" pane is a follow-up. | Build the multi-bill pane now. |
| D5 | Default due date on a new bill | **Bill date + 30 days**, editable. | Empty and required. |
| D6 | "Due soon" window | **7 days** (MUT-310's "due this week"). | 3 days. |
| D7 | Home group | **Yes, Bills due on Home** (DR3, AC9), no amounts. | Leave Home alone in MUT-309. |

## 5. Reuse (COMPONENT_REGISTRY)

| Need | Reuse |
|---|---|
| Tabs | `SectionTabs` via `useExpensesTabs()` (add the Bills tab there) |
| List | `HostedTable`, `QueryView` (`Skeleton`, `Empty`, `Unreachable`), `ShowMore`, `NoMatch`, `PageHeader`, `useAnchoredList`, `SavedNotice` / `useSavedFlashRows` |
| Strip and currency switch | `.hp-strip`, `Stat` (lift out of `OverviewPage` into `components/MoneyStrip.tsx` so S1 and S8 share it), `SegmentedTabs` |
| Drawer | `Drawer` (with `readOnly`), footer recipe, `ProfileBanner`-style banner slot, `InPlaceConfirm` / `useConfirmStep` |
| Bill fields | `HostedExpenseFields`' vendor picker, amount + currency, category Select and VAT row (DR14). The bill form is a thin `BillFields` that composes those parts plus Bill date, Due date and Vendor's invoice no. |
| Payment pane | `RecordPaymentDrawer`'s method radio, date and amount fields (as parts, not the drawer: its allocation is receivable-only) |
| Reverse | `CorrectionPane`'s reason rule and copy (`hosted.correct.*`) |
| Pills | `Badge` variants; a small `BillStatusBadge` (DR7's `StatusPill` for bills) |
| Home | `HomeGroup`, `.hp-home-people` (as `OverdueGroup`) |
| Money | `DecimalAmount` (`<bdi>`), `formatDay`, `todayInZone` |
| Retry safety | `useAttemptKey` (Idempotency-Key per attempt) as expenses and payments do |

New: `data/billQueries.ts`, `data/billRules.ts` (pure), `pages/views/BillsList.tsx`, `components/BillDrawer.tsx` (+ panes `BillDetailsPane`, `BillPayPane`, `BillEditPane`), `components/billForm/BillFields.tsx`, `components/BillStatusBadge.tsx`, `components/MoneyStrip.tsx`, `pages/home/BillsDueGroup.tsx`. Each is registered.

## 6. Data and state

- `api/client.ts`: `bills(profileId, query)`, `bill(id)`, `createBill(body, key)`, `updateBill(id, body, version)`, `deleteBill(id)`, `recordBillPayment(body, key)`, `reverseBillPayment(id, reason, key)`, `payablesSummary(asOf?)`, on the generated `schema.d.ts` types.
- `billQueries.ts`: `useBills` (infinite, cursor), `useBill`, `usePayablesSummary`, `useBillsDue` (Home: `status=OPEN&dueOnOrBefore=today+7`), and the mutations. After any write, invalidate `bills`, `bill`, `payables`; after a payment or reversal also `expenses` and the expense summaries (posting creates and removes expenses); after create-from-receipt and delete also `receipts` (the receipt is filed or freed).
- `billRules.ts` (pure, the bulk of the unit tests): `billsVisible(profile)`, `billTone(bill, today)`, `daysLabelOf(bill, today)`, `defaultDueDate(issueDate)`, `payAmountError(amount, outstanding)`, `leftAfter(outstanding, amount)`, `homeBillsDue(bills, today, limit)`, `billFormErrors`.
- URL search (`data/filters.ts`): `parseBillsPage` → `status`, `currency`, `vendorId`, `bill`, `billPane`, `newBill`, `anchor`.
- Router: `billsRoute` under `profileRoute`, path `/expenses/bills`, keeping the Spent pill lit like Groups and Receipts.

## 7. Copy (en / ar), shared with MUT-310

| Key idea | en | ar |
|---|---|---|
| Tab, page | Bills | فواتير الموردين |
| Add | Add bill | إضافة فاتورة |
| Totals | We owe · Overdue | علينا · المتأخر |
| Owed page, existing strip | Owed to us | لنا |
| Sections / filter | Open · Overdue · Paid | المفتوحة · المتأخرة · المدفوعة |
| Home group | Bills due | فواتير مستحقة |
| States | Unpaid · Partly paid · Paid | غير مدفوعة · مدفوعة جزئيًا · مدفوعة |
| Days | 12 days late · Due in 3 days · Due today · Due 3 Dec | متأخرة 12 يومًا · تستحق بعد 3 أيام · تستحق اليوم · تستحق في 3 كانون الأول |
| Amounts | Total · Paid · Left · Left after this | الإجمالي · المدفوع · المتبقي · المتبقي بعد هذه الدفعة |
| Fields | Vendor · Bill date · Due date · Vendor's invoice no. · Title · Category · Notes | المورّد · تاريخ الفاتورة · تاريخ الاستحقاق · رقم فاتورة المورّد · العنوان · الفئة · ملاحظات |
| Pay | Record payment · Bank transfer · Cash · Reference | تسجيل دفعة · تحويل بنكي · نقدًا · المرجع |
| Reverse | Reverse payment · Reason | عكس الدفعة · السبب |
| Posted expense | From bill · {vendor} | من فاتورة مورّد · {vendor} |
| Receipt switch | Expense · Bill · Save bill | مصروف · فاتورة مورّد · حفظ الفاتورة |
| Aging | Not due · 1–30 days · 31–60 days · Over 60 days | غير مستحقة · 1–30 يومًا · 31–60 يومًا · أكثر من 60 يومًا |
| Empty | No bills yet | لا فواتير بعد |

Errors (field or banner, never toast-only):
- `ALLOCATION_EXCEEDS_OUTSTANDING` → under Amount: "More than what's left ({amount})" / "أكثر من المتبقي ({amount})".
- `DUE_BEFORE_ISSUE` → under Due date: "Before the bill date" / "قبل تاريخ الفاتورة".
- `BILL_HAS_PAYMENTS` → banner: "Paid in part, so the amount can't change." / "دُفع جزء منها، فلا يتغيّر المبلغ."
- `VERSION_MISMATCH`, `ALREADY_REVERSED` → banner and refetch (the existing "Showing the latest" sentences).
- `RECEIPT_ALREADY_FILED` → the review page's existing "already filed" toast with its Open action (now "Open bill" when it is a bill).

Rules: all strings in `src/hosted/i18n/{en,ar}.json` under `hosted.bills.*`; plurals through `useTp`; months via `getLocale` (Levantine); Western digits; amounts `<bdi>`; vendor names `dir="auto"`. Hebrew (ADR-354, MUT-686) adds `he.json` keys when that file lands; the missing-key test will name them. No explainer lines (minimal UI copy). The compliance phrase guard (firm-books §14) covers the new keys.

## 8. RTL, 375 px, a11y

- Logical properties only; the drawer springs from the inline end; the switch in S7 mirrors.
- 375 px: the strip wraps to two lines, the aging row stacks, the table pins Left with `stickyEnd`, drawer full width, footer buttons stack (≤ 480 px).
- Pills carry words; the drawer is named by the vendor; the payments list is a `<ul>` with each row's Reverse a 44 px text button; after Record payment, focus returns to the drawer title and a polite live region says "Payment recorded · {amount} left".

## 9. Impact

- Touches `ExpenseDrawer` (posted read-only + link), `ExpensesList` (Bill badge), `ReceiptReview` (switch), `OverviewPage` (We owe strip, strip extracted), `HomeTodo` (group), `useExpensesTabs`, `router.tsx`, `filters.ts`, `client.ts`. Non-firm profiles render exactly as today.
- No server change, no migration, no local-mode change. `PERIOD_CLOSED` (MUT-312) is not handled here; when it lands its banner (DR4) goes in the same banner slot.
- Cost: none beyond three extra reads on firm profiles (bills list, payables summary, Home's due list).

## 10. QA scenarios (`qa/features/portal/bills.yaml`, specs `qa/specs/portal/bills.spec.ts`)

Each needs a firm profile in the QA seed (check `qa/` seed; add a firm owner fixture if none).

| id | Steps (as the user says them) | Promised outcome | tier |
|---|---|---|---|
| `bills.add-by-hand` | Open Spent › Bills, Add bill: vendor, ₪1,170, due in 30 days, Save | The bill is listed, Unpaid, due date shown; We owe reads ₪1,170 | standard |
| `bills.from-receipt` | Open a To-review receipt, switch to Bill, set the due date, Save bill | The receipt leaves To review; the bill lists it; opening the bill shows the receipt | standard |
| `bills.pay-in-two-parts` | Open the bill, Record payment ₪500, then Record payment of the rest | Partly paid with ₪670 left, then Paid; Expenses lists two expenses "From bill", ₪1,170 in all | standard |
| `bills.reverse-reopens` | Reverse the second payment with a reason | Partly paid again, ₪670 left; its expense is gone from Expenses | standard |
| `bills.posted-expense-read-only` | Open an expense that came from a bill | Read-only, "From bill · {vendor}", the link opens the bill | standard |
| `bills.overdue-marked` | A bill due 10 days ago | "10 days late" rose pill; in the Overdue filter; aging puts it in 1–30 | standard |
| `bills.we-owe` | Open Owed with open bills in ILS and USD | Owed to us and We owe side by side; switching currency switches both; never summed | standard |
| `bills.home-due` | Open Home with one overdue bill and one due in 3 days | Bills due lists both by vendor and days, no amounts; See all opens Bills | standard |
| `bills.not-on-personal` | Open a non-firm profile | No Bills tab, no We owe, no Bills due | standard |
| `bills.arabic-rtl` | Switch to Arabic, open Bills and a bill | Right to left; Levantine months; amounts read correctly | standard |

`paths` cover `src/hosted/pages/views/BillsList.tsx`, `src/hosted/components/Bill*.tsx`, `src/hosted/components/billForm/**`, `src/hosted/data/bill*.ts`, `src/hosted/pages/home/BillsDueGroup.tsx`, `src/hosted/components/MoneyStrip.tsx`. Existing features whose paths now include touched files (receipts review, Owed overview, expenses drawer) get the paths added, and their flows are re-run only if the change can alter them (non-firm paths are unchanged).

## 11. Tests first (unit/component, Vitest; written before the code)

- `data/__tests__/billRules.test.ts`: visibility (firm × access × local), tone for every state and the 7-day edge, day labels (today, 1, many), default due date (month ends), pay amount errors (zero, over, exact), Home ordering and limit.
- `pages/__tests__/BillsList.test.tsx`: tab only on firm; strip per currency; filter; row opens drawer; read-only hides Add.
- `components/__tests__/BillDrawer.test.tsx`: create body (with and without VAT); details math; pay pane defaults and over-amount error; edit locks money once paid; reverse needs a reason; delete only unpaid; error mapping.
- `pages/__tests__/ReceiptReviewBill.test.tsx`: switch only on firm; Save bill sends `receiptId`; already-filed path.
- `pages/__tests__/OverviewWeOwe.test.tsx`, `pages/__tests__/HomeBillsDue.test.tsx`, an `ExpenseDrawer` posted case, and the i18n missing-key test (automatic).

Nothing is run in the building session (Basel's rule for 2026-11-29); a Sonnet QA session runs everything.
