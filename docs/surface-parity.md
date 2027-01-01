# Surface parity matrix: portal and phone

How to read this file:
- **Status** is one of `both`, `gap: phone` (portal has it, phone lacks it), `gap: portal` (phone has it, portal lacks it), `not built` (neither surface has it: product backlog, not a parity gap), `partial` (one surface does only part of the action; Notes say which part), `exempt: store | role | hardware | security`, `n/a` (the action does not apply to the other surface; Notes give the reason, Basel approved). A trailing `?` means not fully verified in code.
- **Rule (ADR-744):** every action has at least one way on every surface; ways may differ and be several; depth for power users may differ. The only exemptions are store rules, role, hardware or OS, and security. "Later", "not yet" and "follow-up" are gaps, not exemptions.
- **Portal** column: route or drawer under `src/hosted` (`P/` = `/p/$profileId`). **Phone** column: screen in `mutaba3a-flutter`. `none` means no way found.
- **Ticket** is the Jira key that closes the row (epic MUT-2343, label `phone-parity`; "existing" means an older ticket already covers it). A gap with no ticket, or an exemption with no reason, fails the future `parity:check`.
- **Keep it current:** a change that adds, moves or removes an action updates its row in the same commit; closing a gap changes the row to `both`.
- **Scope:** person-facing actions on the portal and the phone. Out of scope: actions only available through the API or an integration (Malafat agreements, retainers, fee proposals) until MTB3A gets a screen for them, and recipient pages opened from a link (share, statement, quote, paper, upload, Form 101, mail-off, sender check), which are web by design; the actions that create and manage those links are in the matrix. Non-goal: a signed-out mode on the phone.
- **Navigation (MUT-2540, ADR-757):** with `portal_nav` on, a business's settings, team and price list open from P/business and the addresses below don't change. Where a place sits is layout, not an action, so it has no row.
- **Waiting for you (MUT-2542, ADR-758):** with `portal_nav` on, the portal's review, approve, documents due, needs receipt and bills due lists open from P/waiting, and an accountant's from /client-books/waiting. The phone's page is MUT-2515. The actions are the ones listed below.
- **Marking in Waiting for you (MUT-2767, ADR-812):** the portal marks Without receipt and Not for invoice from P/waiting, one or several, with Undo (`gap: phone` until MUT-2767's phone part). The marks themselves are the ones listed below.
- **The accountant's round (MUT-2543, ADR-761):** with `portal_nav` on, a client's VAT period, contact, details and conversation open from their book, and the desk keeps its filters and place. The actions are the ones listed below.
- **Unassigned (MUT-2547, ADR-762):** with `portal_nav` on, a business's files nobody recognised open from P/unassigned.
- **Quotes (MUT-2545, ADR-764):** with `portal_nav` on, quotes and their rounds open from P/quotes.
- **Search (MUT-2546, ADR-765):** with `portal_nav` on, Search everything is in the top bar of every page.
- **Income and Expenses (MUT-2539, ADR-763):** with `portal_nav` on, a business's written-off amounts and another program's invoices are in P/owed, and the copies address opens from P/business. The actions are the ones listed below.
- **The phone's two bars (MUT-2509, ADR-759):** with `phone_nav` on, the phone's way in changes and nothing a person can do is added or removed; its bars, + menu, Waiting for you and Business page replace the Capture bar and More. The rows below say "with `phone_nav` on" where the way in moves. Home totals stay on Home.
- **Approval notices (MUT-2525, ADR-767):** with `approval_notices` on, both bells get the two rows and the push reaches phones; the phone opens them and offers the switch from MUT-2526 (`gap: phone` until then). The portal has no web push.
- **Invited again (MUT-2781, ADR-835):** the portal’s invite forms say what a former member had before sending; the phone sends NEW_ONLY by default and shows no notice (`gap: phone` until its phone part).
- **Someone joined (MUT-2528, ADR-771):** the portal’s bell shows the row and the phone gets the push; the phone shows the row, the welcome after accepting and the firm invite link from MUT-2528’s phone part (`gap: phone` until then). The portal has no web push.
- **Books by month (MUT-2519, ADR-773):** a phone screen (`gap: phone` until its phone part); the portal has no such page and is not planned to by this ticket. The portal’s bell shows “Taken by your accountant”; the phone gets the push, and the row from its phone part.
- **Invoices from another program (MUT-2523, ADR-781):** Waiting for you shows invoice copies as their own group, Invoices, under Check on both surfaces’ server answer; the phone draws them under Documents, with the one-by-one run, from its phone part (`gap: phone` for the run until then; the portal reviews them in To review as before). The notice that copies arrived is the phone’s push and, on both, the bell’s row.
- Decision: ADR-744 in `.claude/DECISIONS.md`.
- Confluence copy (summary, every gap, the both-surface actions, open questions): https://barmajiyat.atlassian.net/wiki/spaces/MTB3A/pages/46792705 . Update it in the same change as this file.

## Summary

| Area | both | gap: phone | gap: portal | not built | partial | exempt | n/a | Total |
|---|---|---|---|---|---|---|---|---|
| Home | 16 | 1 | 1 | 0 | 1 | 0 | 0 | 19 |
| Owed and income | 22 | 2 | 0 | 1 | 1 | 0 | 0 | 26 |
| Payments and cheques | 11 | 0 | 0 | 0 | 1 | 0 | 0 | 12 |
| Customers | 14 | 4 | 0 | 1 | 2 | 0 | 0 | 21 |
| Expenses | 25 | 1 | 0 | 0 | 0 | 1 | 0 | 27 |
| Bills | 9 | 3 | 0 | 0 | 0 | 0 | 0 | 12 |
| Receipts | 21 | 1 | 0 | 0 | 1 | 3 | 0 | 26 |
| Statements | 9 | 1 | 0 | 0 | 1 | 0 | 0 | 11 |
| Conversions | 3 | 1 | 0 | 0 | 0 | 0 | 0 | 4 |
| Documents and issuing | 34 | 3 | 0 | 0 | 0 | 0 | 0 | 37 |
| Budget | 0 | 7 | 0 | 0 | 0 | 0 | 0 | 7 |
| You and goals | 0 | 0 | 0 | 11 | 0 | 0 | 0 | 11 |
| Reports and VAT | 10 | 4 | 0 | 0 | 0 | 0 | 0 | 14 |
| Profile settings | 18 | 4 | 0 | 1 | 1 | 0 | 0 | 24 |
| Sharing and owners | 11 | 0 | 0 | 0 | 0 | 0 | 0 | 11 |
| Firm | 2 | 4 | 0 | 0 | 1 | 0 | 0 | 7 |
| Employees | 8 | 3 | 0 | 0 | 1 | 0 | 0 | 12 |
| Account and security | 25 | 2 | 1 | 0 | 1 | 5 | 1 | 35 |
| Auth and onboarding | 11 | 2 | 0 | 0 | 0 | 1 | 1 | 15 |
| Billing | 4 | 1 | 0 | 0 | 0 | 1 | 0 | 6 |
| Support and messages | 12 | 1 | 0 | 0 | 0 | 0 | 0 | 13 |
| Accountant desk | 14 | 16 | 1 | 0 | 3 | 1 | 0 | 35 |
| Operator | 0 | 0 | 0 | 0 | 0 | 1 | 0 | 1 |
| **All** | **279** | **58** | **3** | **13** | **14** | **13** | **2** | **382** |

## Home

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Home | Open Home to-do groups (review, approve, issue, overdue, bills due, VAT period, not closed, books check, no tax ID) | P/ Home | Home > Needs you; with `phone_nav` on, the same cards open Waiting for you with the filter on (MUT-2515) | partial | phone lacks to-approve, not-closed and clients-without-tax-ID groups. Phone Needs you covers confirm, issue, undo, cheques, late, statements; no to-approve, not-closed or no-tax-ID groups Related: MUT-2085/2131 Done (Home Add lane/layout A); no ticket for the three missing groups | MUT-2362 |
| Home | Switch Home view (Receipts & to-dos / In & out) | P/?view= (HomeViewSwitch, HomeInOut) | Home month section (month_section.dart) + needs_you_section; no switch, both on one page | both | Portal pages/home/HomeViewSwitch.tsx + HomeInOut.tsx (?view=in-out: received, owed now); phone screens/home/sections/month_section.dart shows the month's income/expenses on Home (reveal, GET /v1/summaries/activity) with the to-dos on the same page, so no switch but the same facts are reachable; depth differs (portal has the explicit switch) |  |
| Home | Find any record or page of a business, or of all of them, from one search (portal_nav) | top bar, `/` | none | gap: phone | No ticket yet (MUT-2546's report) | |
| Home | Show Home totals behind a privacy reveal | Home reveal (ADR-641) | none | both | Re-audited 2026-12-22: lib/presentation/providers/month_figures_providers.dart, event home_figures_revealed (emitters portal, ios, android, contract 2.190.0); Jira MUT-2166 is Done. | MUT-2166 Done, MUT-2146 Done |
| Home | Ask for the missing business type on Home | Home card (ADR-474) | none | both | Re-audited 2026-12-22: Phone has moment presenter ask.business_type in lib/presentation/moments/moment_host.dart (BusinessTypePresenter, showBusinessTypePromptSheet in screens/settings/business_type_prompt_sheet.dart) and analytics event ask_business_type in analytics_contract.dart; matrix note "portal only" is wrong. | MUT-1437 (Done, phone), MUT-1409 (Done, portal) |
| Home | Drop or pick a receipt on Home | Home drop zone | Quick actions > Add receipt | both |  | |
| Home | Add a quick entry (income, expense, receipt, cheque, invoice, statement) | Add menu (with `portal_nav` on, + over any page, `?create=`: also bill, currency exchange, quote, delivery note, customer, employee, project, event; MUT-2541) | More sheet and section Add; with `phone_nav` on, the + on the bar (MUT-2512) | both |  | |
| Home | Accept an accountant's request to share a profile | ?request= AcceptRequestDrawer | Request card / sheet on Home | both |  | |
| Home | Decline an accountant's request | AcceptRequestDrawer | Request card / sheet | both |  | |
| Home | Answer the daily check-in offer | CheckinOfferCard (Home To-do) | Check-in moment sheet (moment_host, daily_checkin_sheet) | both | Portal pages/home/CheckinOfferCard.tsx answers via useAnswerCheckinPrompt (POST /v1/me/prompts/dailyCheckin/answer); phone presentation/moments/moment_host.dart ask.daily_checkin + reminders/daily_checkin_sheet.dart answer through domain/services/moments/prompt_answers.dart. |  |
| Home | Set reporting rhythm | RhythmCard | Rhythm sheet | both |  | |
| Home | Dismiss or work through Get started | GetStartedCard | Get started card | both |  | |
| Home | Remind the owner of missing tax details | MissingTaxDetailsCard (NoTaxIdGroup), API tax-identity/remind | issue_tax_details_card.dart remind button | both | portal MissingTaxDetailsCard.tsx (reminderHolds, API tax-identity/remind); phone screens/invoicing/issue_tax_details_card.dart:104 calls tax_identity_repository remind() |  |
| Home | Review late-to-pay clients | LateToPayCard | Late to pay card | both |  | |
| Home | Answer a feature prompt or empty-state guide | FeaturePromptBanner | feature_prompt_repository | both |  | |
| Home | Mark all notifications read | Shell bell, "Mark all read" | Notifications screen and Waiting for you, "Mark all read" (MUT-2619) | both |  | |
| Home | Open notifications and act on one | Shell bell | Notifications screen; with `phone_nav` on, the bell on every main page opens Waiting for you, News (MUT-2515; unread news with nothing waiting puts a dot on it, accountants included, MUT-2492) | both |  | |
| Home | Dismiss a security alert | SecurityAlertNotice | security_alert_repository | both |  | |
| Home | See streak and milestones | none (celebration.milestone id only; no streak/milestone UI) | Streak badge (streak_badge.dart), milestone celebration (celebration_moment.dart) | gap: portal | Phone has capture/home/streak_badge.dart, streak_repository.dart (GET /v1/expenses/streak), income_milestones.dart, celebration_moment.dart; portal only lists the id 'celebration.milestone' in moments/portalMoments.ts and has no streak or income-milestone UI (api/schema.d.ts has the streak endpoint, no hook/screen calls it; PilotMilestones.tsx is pilot-only) Decided 2026-12-22: portal ticket (milestone celebration and streak badge via the moments system). Related: MUT-339 Done (streaks, phone), MUT-340 Done (income milestones), MUT-1193 Done (streak reminder switch), MUT-933 Backlog (firm streak scoping); no ... | MUT-2367 |
| Home | Mark a cheque cleared from Home | To clear | Home card | both |  | |

## Owed and income

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Owed and income | View Owed overview | P/owed | Income pane (Owed, Received, All) | both |  | |
| Owed and income | Choose an income view (Owed, Documents, Payments) | ?view= | Income tabs | both |  | |
| Owed and income | Add income (owed or received) | ?newIncome= | Capture keypad, Income kind | both |  | |
| Owed and income | Edit income | ?income= | Row sheet > Edit | both |  | |
| Owed and income | Delete or discard income | Income drawer | Row sheet > Delete | both |  | |
| Owed and income | Record a payment on an entry | ?settle= | Owed item > Record payment | both |  | |
| Owed and income | Record one payment across several entries of one client | ?settleClient= | Customer > Record payment | both |  | |
| Owed and income | Settle several entries in a batch | Receivables selection | none | partial | phone settles several of one client's entries; no multi-select across the list. Phone settles one client's entries at once; no multi-select across the list Related: MUT-1957 Done; no ticket for cross-list select | MUT-2363 |
| Owed and income | Settle and issue the document in one step | RecordPaymentDrawer | Record payment sheet | both |  | |
| Owed and income | Apply an existing payment or credit to an entry | ?applyPayment= | Row sheet > Apply | both |  | |
| Owed and income | Write off an entry; undo a write-off | ?writeOff=, Written-off list | Row sheet, Written off sheet | both |  | |
| Owed and income | Re-date an income or a payment | RedateDrawer | Row sheet > Change date | both |  | |
| Owed and income | Reverse a payment | Payment row | Row sheet > corrections | both |  | |
| Owed and income | Reduce or cancel an Owed with a reason | Entry drawer > Reduce amount owed / Cancel (CorrectionPane via RedateDrawer) | Row sheet > corrections (correction_sheet.dart) | both | Portal components/CorrectionPane.tsx (reduce/cancel, reason required, opened from RedateDrawer, credits endpoint); phone screens/recent/recent_actions.dart + correction_sheet.dart (corrections.reduce/cancel with reason). |  |
| Owed and income | Filter and group receivables | P/receivables | List filter sheet | both |  | |
| Owed and income | Mark an entry Not for invoice / back to invoice | NotForInvoiceAction | Row sheet; To issue | both |  | |
| Owed and income | Move an income entry to another profile | none (expense and receipt only) | none (expense, receipt, statement rows only) | not built | Decided 2026-12-22 (Basel): build for both. The brief must settle issued documents, allocation numbers and payments. Feature ticket, not a parity gap. | MUT-2371 |
| Owed and income | Remind a client about money owed | RemindDrawer | Remind sheet (WhatsApp, mail, copy) | both |  | |
| Owed and income | Undo a reminder | Remind toast | Remind sheet | both |  | |
| Owed and income | See which documents have no allocation number and add one | P/owed filter, document page, Add number | none | gap: phone | MUT-2801 |
| Owed and income | Choose a copy or a certified copy on a download | CopyChoiceMenu | none | gap: phone | MUT-2801 |
| Owed and income | Send reminders to several clients at once | BulkSendDrawer | Late to pay queue, one by one | both | Re-audited 2026-12-22: The portal's BulkSendDrawer is the bulk send of issued documents (MUT-1595). The phone has the same: lib/domain/models/documents_bulk.dart, screens/invoicing/documents_bulk_widgets.dart, CHANGELOG "Select documents, send them or share them as one zip" (MUT-1637), event documents_bulk_sent (ios, android). The phone's Remind sheet (MUT-2213) ticks several late documents of one customer; the portal RemindDrawer is per customer too, so the row's description is wrong. | MUT-1637 Done, MUT-2213 Done |
| Owed and income | Set a repeat on income | RepeatDrawer | Repeat sheet (flag repeat_documents) | both |  | |
| Owed and income | Skip, change or stop a repeat date | RepeatDueRow | Repeat sheet | both |  | |
| Owed and income | Issue a repeat's document when due | IssueRepeatRow | Repeat issue start | both |  | |
| Owed and income | Link an unsorted payment to a client | PaymentsList | Row sheet > Link client | both |  | |

## Payments and cheques

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Payments and cheques | List payments with filters | P/payments | Income > Received | both |  | |
| Payments and cheques | Add a payment by cheque | ?by=cheque | Cheque review sheet | both |  | |
| Payments and cheques | Add cheque details later | ChequeDetailsAdder | Cheque block | both |  | |
| Payments and cheques | Read a cheque from a photo | ChequeDropZone | Cheque scan | both |  | |
| Payments and cheques | Confirm a scanned cheque | ConfirmChequeDrawer | To clear out | both |  | |
| Payments and cheques | Dismiss a scanned cheque | ToConfirmGroup | To clear out | both |  | |
| Payments and cheques | Clear a cheque (deposited, cleared, returned) | To clear | To clear out | both |  | |
| Payments and cheques | Mark a cheque bounced (reason, fee) | BounceDrawer | Cheque bounce sheet | both |  | |
| Payments and cheques | Hand a cheque over to a supplier | chequeHandOver (own-cheque card > Record as payment) | what_it_pays_sheet.dart (cheque_review_sheet > Record as a payment) | both | Portal components/cheques/chequeHandOver.ts hands an own cheque to BillPayPane / ExpenseDrawer (MUT-1827); phone screens/cheques/what_it_pays_sheet.dart (MUT-1624/2116) opens What does it pay? then bill_payment_sheet or the expense sheet with the cheque filled, set as ownChequeHandlerProvider |  |
| Payments and cheques | Bundle several cheques under one receipt | bundleReceipt (income and payment drawers) | Cheque review sheet > bundle (POST /cheque-bundles) | both | Portal components/cheques/bundleReceipt.ts used by IncomeCaptureDrawer/RecordPaymentDrawer; phone screens/cheques/cheque_review_sheet.dart:468 calls ChequesRepository.bundle (POST /v1/cheque-bundles). |  |
| Payments and cheques | Record a cheque as a payment | useRecordAsPayment | What it pays sheet | both |  | |
| Payments and cheques | See all cheques, both directions and every state, with search and filters (portal_nav) | P/cheques | To clear lists (open ones only) | partial | phone lacks cleared and returned cheques, search and filters | MUT-2549 |

## Customers

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Customers | List and search clients | P/clients | Customers pane; with `phone_nav` on, Income > Customers (MUT-2517) | both |  | |
| Customers | Add a client | ?newClient | Client form | both |  | |
| Customers | List customers who owe money or are late (portal_nav) | P/clients ?state= | none | gap: phone | No ticket yet (MUT-2546's report); not checked on the phone | |
| Customers | List suppliers with what is to pay and spent this year (portal_nav) | P/suppliers | Expenses > Suppliers | partial | phone list shows expense counts only | MUT-2551 |
| Customers | Add a supplier by hand (portal_nav) | P/suppliers ?newSupplier=1 | none | gap: phone |  | MUT-2551 |
| Customers | Say "I don't know this one" on a file to review (portal_nav) | P/waiting review drawer | none | gap: phone |  | MUT-2547 |
| Customers | See, assign, move or delete unassigned files, one or many (portal_nav) | P/unassigned | none | gap: phone |  | MUT-2547 |
| Customers | Edit a client (details, contact, tax) | CustomerForm | Client > Details > Edit | both |  | |
| Customers | Look up a client business by number | AddClientView | Client form registry lookup | both |  | |
| Customers | View client detail (owed, payments, documents) | P/clients/$id | Client screen | both |  | |
| Customers | Add or pick a matter on a client | ProjectPicker (add/pick) + ClientMatters read-only tab | Target picker matter step (pick); no matter list on client screen | partial | phone picks a matter in target_picker_sheet but cannot add one and has no matter list on the client screen. portal picks and adds in drawers, no matter list on phone. portal ProjectPicker.tsx adds/picks a matter inside income drawers (canCreate) and ClientMatters.tsx is a read-only Matters tab (Malafat owns matters); phone capture/target_picker_sheet.dart has Profile>Client>Matter step to pick, no matter list on the client screen (screens/customer) Decided 2026-12-22: ticket for add a matter in the phone picker; the read-only matter list follows as a smaller ticket. Related: MUT-1895 (Backlog, Malafat matters read-only on phone), MUT-848 (Done, picker bug); no ticket for add-matter in phone picker | MUT-2365, MUT-2366 |
| Customers | Read Malafat's matters with their money, add one, open it in Malafat | P/matters, the customer's Matters tab | none | gap: phone | MUT-2612 (ADR-793): matters are apart from projects; the phone follows | MUT-2613 |
| Customers | Set a client's payment ways | CustomerPayMethods | Customer ways sheet | both |  | |
| Customers | Clear a client's payment ways | CustomerPayMethods | Customer ways sheet (reset) | both |  | |
| Customers | Set per-client reminders | CustomerReminders (customer page, Remind + history) | customer_remind_section.dart / customer_remind_sheet.dart | both | Portal components/reminders/CustomerReminders.tsx + RemindButton (draft, record, undo, history via data/reminderQueries.ts) and phone screens/customer/customer_remind_section.dart + customer_remind_sheet.dart (customer_reminders_repository.dart: POST /v1/customers/{id}/reminders/draft, /reminders, undo); both are remind-now plus history, not a per-client schedule (none exists on either surface) |  |
| Customers | Set a client's documents preference | Client page > Business details > DocumentsPreferenceField; DocumentsPreferenceAsk | Client Details tab (picker) and documents_preference_sheet | both | Portal components/DocumentsPreferenceField.tsx (in ClientBusinessDetails, updateCustomer) plus DocumentsPreferenceAsk.tsx; phone screens/customer/customer_details_tab.dart picker sheet and invoicing/documents_preference_sheet.dart. |  |
| Customers | Make and download a client statement (PDF, sheet) | StatementDrawer | Send statement sheet | both |  | |
| Customers | Create, turn off or restore a live statement link | StatementLinkSection | Statement link section | both |  | |
| Customers | Export customers or suppliers to file | ExportListButton, P/profiles export | Your data > Export; with `phone_nav` on, Business > Import and export (MUT-2518) | both |  | |
| Customers | Import contacts from file | P/profiles import | Your data > Import; with `phone_nav` on, Income > Customers, or Business > Import and export (MUT-2517, 2518) | both |  | |
| Customers | Open a supplier's page | P/vendors/$id | none (supplier list in filter only) | gap: phone | Phone notes list it as missing Related: MUT-2251 Done (portal vendor home), MUT-867 Backlog (vendors page rename/merge/delete, labels phone+portal) | MUT-2280 (existing) |
| Customers | Browse suppliers | Expenses supplier filter | Suppliers list | both |  | |
| Customers | Delete or merge customers and suppliers | none found | none | not built | Decided 2026-12-22 (Basel): build merge, delete only when a contact has no records; plan for both surfaces from the start (ADR-744 point 4). Feature ticket, not a parity gap. | MUT-2370 |

## Expenses

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Expenses | List expenses with filters | P/expenses | Recent feed, filter sheet | both |  | |
| Expenses | Switch expense view (list, documents, groups, receipts, bills) | ?view= | Expenses tabs | both |  | |
| Expenses | Add an expense | ?newExpense= | Capture keypad | both |  | |
| Expenses | Edit an expense | ?expense= | Row sheet > Edit | both |  | |
| Expenses | Delete an expense | ExpenseDrawer | Row sheet > Delete | both |  | |
| Expenses | Pick or suggest a vendor | VendorPicker | Vendor picker | both |  | |
| Expenses | Pick or add a category | CategoryPicker | Category picker | both |  | |
| Expenses | Add an allocation number to an expense | ExpenseAllocationNumberRow (expense drawer, create+edit) | expense_form_sheet.dart allocation field (Recent edit sheet, firm profile) + allocation check screen | both | Portal expenseForm/ExpenseAllocationNumberRow.tsx in HostedExpenseFields (create and edit); phone widgets/expense_form_sheet.dart allocationNumberField, passed by screens/recent/recent_actions.dart (plain expense edit, firm profiles) and allocation_check_screen.dart |  |
| Expenses | Check an allocation number with the Tax Authority | AllocationCheckDrawer | Allocation check | both |  | |
| Expenses | Set expense VAT | ExpenseVatRow | VAT sheet | both |  | |
| Expenses | Set how an expense was paid (account, cheque) | PaidHowRow | Payment accounts in capture | both |  | |
| Expenses | Set withholding on a payment received | WithholdingField and ShortfallQuestion in RecordPaymentDrawer; WithholdingPane on a recorded payment; ShortInvoice on a bank statement row (MUT-2763; phone follows on the same ticket) | Record payment sheet withholdingPercent (payments received only; none on expenses) | both | Withholding exists only on payments received on both sides (server routes/receivables.ts; portal WithholdingField used only in RecordPaymentDrawer; phone recent_providers.dart withholdingPercent); neither surface has it on expenses, so there is no expense action to be missing on the phone. Row should be re-worded to "Set withholding on a payment received". |  |
| Expenses | Move an expense to another profile | MoveExpenseDrawer | Move expense sheet | both |  | |
| Expenses | Approve or reject an expense in the approval queue | P/expenses/approve | none | gap: phone | Approver action; role stays the same on both (ADR-099) Related: MUT-1190 Done (submitter side only); no ticket for approver action | MUT-2345 |
| Expenses | Resubmit a rejected expense | ExpenseDrawer Resubmit (submitter only) | Row sheet > Resubmit, resubmit_queue.dart | both | role: firm submitter. portal ExpenseDrawer.tsx:464,558 saves as Resubmit when submitter and REJECTED; phone domain/services/resubmit_queue.dart plus row sheet |  |
| Expenses | Retry an unsent entry or receipt | none (portal has no unsent state) | Row sheet > Retry | exempt: hardware | Offline queue exists only on the phone | |
| Expenses | Filter by supplier and dates | SupplierDateFilters | Filter sheet | both |  | |
| Expenses | Create an expense group | ?newGroup | Group form sheet | both |  | |
| Expenses | Create, edit or delete an expense group | GroupDrawer | Group form sheet | both |  | |
| Expenses | Add expenses to a group | AddToGroupDrawer | Row sheet > Add to group | both |  | |
| Expenses | Leave an expense out of a group, end a group today | ExpenseGroupDetail (leave out) + GroupDrawer (end date) | group_screen.dart (Leave out, End today) | both | Portal pages/views/ExpenseGroupDetail.tsx has Leave out / Remove / Bring back / Add, and the group Edit drawer (components/groups/GroupDrawer.tsx) sets the end date (no one-tap End today); phone screens/groups/group_screen.dart has onLeaveOut and _endToday (PATCH endOn) |  |
| Expenses | Manage categories (create, rename, archive, restore) | CategoriesDrawer | Categories tab | both |  | |
| Expenses | Review suggested categories | CategoryReview | Category review | both |  | |
| Expenses | Create or edit a payment account (card, bank) | profile Accounts (PaymentAccountsSection) | payment_accounts_sheet (Add and Edit) | both | Portal components/paymentAccounts/PaymentAccountsSection.tsx (createPaymentAccount/updatePaymentAccount); phone widgets/payment_accounts_sheet.dart calls repo.create/update (data/repositories/payment_accounts_repository.dart POST/PATCH). |  |
| Expenses | Handle expenses without a receipt or document | ?withoutReceipt | Needs receipt | both |  | |
| Expenses | Attach a document to an expense | WaysToAttach | Attach expense sheet | both |  | |
| Expenses | Accept a vendor or client suggestion | suggestion engine | Review suggestion line | both |  | |

## Bills

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Bills | List bills we owe | Expenses ?view=bills | Bills screen | both |  | |
| Bills | Create a bill from scratch | ?newBill | none | gap: phone | Phone only makes a bill from an expense Related: none found (MUT-1469 Done covers pay only) | MUT-2344 |
| Bills | Edit a bill | BillEditPane | none | gap: phone | Related: none (MUT-310 Done is view and pay only) | MUT-2344 |
| Bills | Delete a bill | BillDrawer Delete | none | gap: phone | portal BillDrawer.tsx useDeleteBill (only while nothing paid); phone bills_repository.dart has list, searchOpen, bill, makeBill, recordPayment and no delete Related: none found | MUT-2344 |
| Bills | Turn an expense or receipt into a bill | ReceiptBillForm | Make bill flow | both |  | |
| Bills | Pay a bill | BillPayPane | Bill payment sheet | both |  | |
| Bills | Pay a bill by cheque | BillPayPane | Bill cheque section | both |  | |
| Bills | Reverse a bill payment | BillPaymentRow | Bill sheet | both |  | |
| Bills | Create a supplier credit | review drawer credit-note flow (useCreditNoteReview) + BillCreditPane | credit_note_sheet.dart (create) + bill_credit_section.dart (apply) | both | Portal pages/review/useCreditNoteReview.ts calls api.createSupplierCredit (POST /v1/supplier-credits) from the review drawer, and components/bills/BillCreditPane.tsx applies/reverses; phone screens/review/credit_note_sheet.dart calls supplier_credits_repository.create, and screens/bills/bill_credit_section.dart + credit_actions.dart apply/reverse |  |
| Bills | Apply, keep or reverse a supplier credit | CreditLineRow | Credit actions | both |  | |
| Bills | Link a paper to a bill or expense; unlink | LinkToDrawer | Link-to sheet | both |  | |
| Bills | Set bill term days | Profile settings > billTermDays (ProfileEditForm) | Profile details > BillTermDaysSection | both | Portal components/ProfileEditForm.tsx billTermDays field (business profiles); phone screens/settings/bill_term_days_section.dart inside profile_details_screen.dart. |  |

## Receipts

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Receipts | Upload a receipt (files, camera, drop) | ReceiptUploader | Receipts tab, scanner | both |  | |
| Receipts | Review a receipt and file it | ReceiptReview | Receipt review sheet | both |  | |
| Receipts | Approve a receipt | ReceiptReview | /receipts/approve called | both |  | |
| Receipts | Delete a receipt | ReceiptReview Delete (To review, with Undo) and the To review selection bar (MUT-430) | Receipt delete (undo) | both |  | |
| Receipts | Move a receipt to another profile | MoveReceiptDrawer | Move receipt sheet | both |  | |
| Receipts | Refile a receipt (income, expense, not a document) | ReceiptRefileMenu (to another expense) | Attach expense sheet, viewer menu refile | both | phone refile target is an expense or back to To review. portal ReceiptRefileMenu.tsx refiles to another expense; phone receipt_viewer_screen.dart _refile via attach_expense_sheet showRefileExpenseSheet, receipts_library_repository.refile (expenseId null allowed); income/not-a-document are review-time decisions on both, not refile |  |
| Receipts | Mark the document kind of a receipt | DocumentKindChip (review row + drawer) | linked_papers_rows.dart (To review kind picker) | both | Portal pages/review/DocumentKindChip.tsx (changeKind in ReviewPage.tsx); phone screens/linked/linked_papers_rows.dart:723 calls linked_papers_repository.setKind (PATCH /v1/receipts/{id} documentKind) on a To-review file |  |
| Receipts | Download a receipt or original email | ReceiptPreview | Receipt viewer, original email | both |  | |
| Receipts | Download all receipts as one zip | ReceiptsGallery | none found | partial | phone has the period Documents zip (receipts + issued documents for whole months, screens/period_download) and issued-document zip (MUT-1637), but no receipts-only or all-matching zip from the receipts list. Re-audited 2026-12-22: period_download.dart doc comment "Documents zip (receipts + issued documents)"; portal ReceiptsGallery useReceiptsZip with ids or filter; receipts_library_repository only has single downloadUrl. Related: MUT-1333/1336/1331 Done (portal+server); MUT-1170 Done (period zip server); MUT-1637 Done (phone docs zip) | MUT-2364 |
| Receipts | Filter and sort receipts | ReceiptFilterBar | Receipts tab filters | both |  | |
| Receipts | Select several receipts and act on them | ReceiptSelectionBar (select, select all, Download zip) | Period download by whole months only; no multi-select of receipts | gap: phone | Re-audited 2026-12-22: The portal's ReceiptSelectionBar and the events receipts_selected_downloaded and receipts_zip_refused are portal-only. The phone's receipts_tab.dart has no multi-select (it has only _selectedId for the viewer). Its only bulk download is the period download. Multi-select exists for issued documents, not receipts. Related: MUT-970 Backlog (bulk edit receipts, iPad Select mode), MUT-1333 Done (portal), MUT-1343 Backlog | MUT-970 (existing) |
| Receipts | Waive a receipt (not needed) | NeedsReceiptPage | Needs receipt | both |  | |
| Receipts | Waive or unwaive a month of missing receipts | NeedsReceiptPage | Needs receipt | both |  | |
| Receipts | Add supplier invoices (upload) | ?addInvoices | Invoice add sheet | both |  | |
| Receipts | Review an uploaded invoice | InvoiceReviewDrawer | Invoice review sheet | both |  | |
| Receipts | Approve, discard, edit or move an uploaded invoice to receipts | InvoicesPage, InvoiceReviewDrawer | Invoices screen, Invoice review sheet | both |  | |
| Receipts | Turn invoice copies by email on or off, replace the address | ?copies | Invoice copies screen | both |  | |
| Receipts | Turn receipts by email on or off; manage allowed senders | ?emailReceipts ReceiptEmailDrawer | Receipt email sheet | both |  | |
| Receipts | Turn receipt AI reading on or off | ReceiptAiSwitchRow | Receipt AI tile | both |  | |
| Receipts | Answer the receipt AI offer | ReceiptAiOffer | Receipt AI offer | both |  | |
| Receipts | Take in a file or text from the share sheet | none (upload instead) | Share intake | exempt: hardware | Share sheet is the phone's way; portal uploads files | |
| Receipts | Scan a receipt with the camera | Uploader | Scanner | exempt: hardware | Portal accepts the file; scanner is the phone's way | |
| Receipts | Add an expense by voice (Siri) | none | Voice onboarding | exempt: hardware |  | |
| Receipts | Review agent-suggested rows in To review | P/review | To review | both |  | |
| Receipts | Confirm all reviewed rows at once | ReviewDrawer / agent group Confirm all | To review > confirm all | both | portal Review agent group «Expenses from Claude» has Confirm all (ReviewAgentExpenses test, one request); phone screens/review/to_review_screen.dart agentConfirmAllKey, action confirm_all |  |
| Receipts | Apply a credit note from a review row | CreditNotePanel | Credit note sheet | both |  | |

## Statements

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Statements | Upload a bank or card statement | P/expenses/statements | Statement screen | both |  | |
| Statements | Review and edit a statement's rows and account | StatementPage | Statement screen | both |  | |
| Statements | Confirm a statement (rows to profiles) | StatementPage | Statement screen | both |  | |
| Statements | Link money in to a recorded payment, choose which when several fit | StatementPage (Entry) | - | web only | The phone follows a suggested link and Confirm counts it; it can't change it, choose among several, or show the payment afterwards. Follow-up to file. | MUT-2558 |
| Statements | Save a statement schedule | PaymentAccountLine / StatementsAction (useSetStatementDay) | statement_actions.dart + payment_accounts_sheet.dart (statement_day_actions.dart) | both | The schedule is each account's expected statement day: portal components/paymentAccounts/PaymentAccountLine.tsx + pages/home/add/StatementsAction.tsx use useSetStatementDay (data/statementScheduleQueries.ts); phone providers/statement_day_actions.dart (used by home/sections/statement_actions.dart and widgets/payment_accounts_sheet.dart) PATCHes statementDay via payment_accounts_repository.dart |  |
| Statements | Undo a confirmed statement | StatementsArchive | Statement screen | both |  | |
| Statements | Delete a statement | StatementsArchive (Delete with confirm) | Statements screen, large page | both | phone screens/statements/statements_large_page.dart (MUT-1497) |  |
| Statements | Open a statement's file or thumbnail | StatementsArchive Open file + thumbnail | Statements screen (shelves, large page, file) | both | phone screens/statements/statements_screen.dart and statement_file_screen.dart (MUT-1497) |  |
| Statements | Set a VAT-at-risk line to later, or add its document | VatAtRiskLine | VAT risk line and add sheet | both |  | |
| Statements | Move a statement to another profile | StatementPage.tsx (per-row profile Select, bulk move) | statement_screen.dart (move bar, Move to {name}) | both | Portal pages/statements/StatementPage.tsx moveRows (row picker, bulk, suggested profile, moveItem); phone domain/models/bank_statement.dart moveItems + screens/statements/statement_screen.dart (statement-move-bar, Move to profile, MUT-1358) |  |
| Statements | Filter and search statements by bank or card, account and month, and see how many rows are left to match (portal_nav) | P/statements | Statements screen (no filters) | partial | phone lacks the filters, search and the to-match count | MUT-2550 |
| Statements | See a confirmed statement's rows and the record each became (portal_nav) | P/statements/:id | none | gap: phone |  | MUT-2550 |

## Conversions

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Conversions | List currency conversions | P/conversions | Convert sheet, Exchange | both |  | |
| Conversions | Add a conversion | ?newConversion | Convert sheet | both |  | |
| Conversions | Edit or delete a conversion; view FX rates | ConversionDrawer | Convert sheet, FX rates sheet | both |  | |
| Conversions | Search exchanges, and delete one with Undo (portal_nav) | P/conversions | none | gap: phone |  | MUT-2550 |

## Documents and issuing

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Documents and issuing | List issued and received documents | P/documents | Issued documents | both |  | |
| Documents and issuing | Issue a document (invoice, receipt, quote, credit note, delivery note, payment request) | ?issueDocument | Issue wizard | both |  | |
| Documents and issuing | Preview a document before issuing | previewDocument | Issue screen preview | both |  | |
| Documents and issuing | Issue first, then match the payment | IssueFirstActions (Income page, lead card) | To issue list > issue_document_entry | both | Portal components/IssueFirstActions.tsx (Issue document primary + Record without document) via useIssueFirstLead; phone home_actions.dart issue target and the documents-due ("To issue") providers (documents_due_providers.dart, issue_document_entry.dart). |  |
| Documents and issuing | Issue a due document | DocumentsDuePage | To issue | both |  | |
| Documents and issuing | Attach an invoice made elsewhere | AttachExternalInvoiceDrawer | To attach, external invoice sheet | both |  | |
| Documents and issuing | Remove an external invoice | ExternalInvoiceColumn | External invoice sheet | both |  | |
| Documents and issuing | Open an issued document | /documents/issued/$id | Issued document screen | both |  | |
| Documents and issuing | Send a document by email | SendDocumentDrawer | Send sheet | both |  | |
| Documents and issuing | Send several documents | IssuedSelectionBar | Documents list > Select | both |  | |
| Documents and issuing | Download or print the PDF | IssuedActionBar | View and share PDF | both |  | |
| Documents and issuing | Download several documents as a zip | IssuedSelectionBar | Share as one zip | both |  | |
| Documents and issuing | Download a period's documents | PeriodDownloads | Period download | both |  | |
| Documents and issuing | Convert a quote to an invoice | convertStart | Quote convert sheet | both |  | |
| Documents and issuing | Create a credit note | CreditNotePanel | Issued document actions | both |  | |
| Documents and issuing | Cancel a payment request or a quote | IssuedActionBar | Issued document screen | both |  | |
| Documents and issuing | Document notes (add, edit, delete, restore) and history | DocumentNotes, DocumentHistory | Notes section, History screen | both |  | |
| Documents and issuing | Create a quote accept link | QuoteAcceptBlock | Quote accept card | both |  | |
| Documents and issuing | Mark a quote accepted by hand | QuoteAcceptBlock | Quote accept card | both |  | |
| Documents and issuing | Remove a quote acceptance | QuoteAcceptBlock Undo | none | gap: phone | portal QuoteAcceptBlock.tsx Undo (api removeQuoteAcceptance); phone quote_accept_card.dart and invoicing_repository only markQuoteAccepted Related: MUT-2215 Done (share link, mark accepted); no ticket for remove | MUT-2348 |
| Documents and issuing | See quotes by state, search and filter them (portal_nav) | P/quotes | none | gap: phone |  | MUT-2545 |
| Documents and issuing | Send a new round of a quote and see its rounds (portal_nav) | Quote page | none | gap: phone | phone proposal: look up and send the latest round, not negotiate | MUT-2545 |
| Documents and issuing | Save, open and delete an unsent quote (portal_nav) | IssueDocumentDrawer | none | gap: phone |  | MUT-2545 |
| Documents and issuing | Make a delivery note | DeliveryNoteBlock | Issue wizard (delivery note) | both |  | |
| Documents and issuing | Make the invoice of one delivery note, from the notes not invoiced yet (portal_nav) | P/owed, To issue | none | gap: phone | No ticket yet (MUT-2539's report) | |
| Documents and issuing | Mark a delivery note not for invoice, or bring it back (portal_nav; MUT-2568) | P/owed, To issue; the note's page | none | gap: phone | No ticket yet (MUT-2568's report) | |
| Documents and issuing | Set the monthly delivery-note line | DeliveryNoteMonthLine (client page; row's DeliveryNoteBlock is the document page status/quantities/cancel) | issue_note_cards.dart (deliveryNoteMonthProvider) | both | Not a setting: it is a read-only line "This month: N notes · quantities" on the client page; portal pages/views/issued/DeliveryNoteMonthLine.tsx and phone providers/invoicing_providers.dart deliveryNoteMonthProvider shown in screens/invoicing/issue_note_cards.dart:653; both derive it from the month's delivery notes (action name in the matrix is a misnomer, rename to View the monthly delivery-note line) |  |
| Documents and issuing | Set the business's own tax and a rate per line (outside Israel) | Invoicing setup > CoreDetailsStep, IssueDocumentDrawer line options | none | gap: phone | Dark behind `core_invoicing` (MUT-2420) | MUT-907 |
| Documents and issuing | Set a document to repeat | RepeatBlock | Repeat sheet | both |  | |
| Documents and issuing | Save lines for next time | SaveForNextSheet | After-issue sheet | both |  | |
| Documents and issuing | Override the exchange rate when issuing | RateOverridePopover | FX rate card | both |  | |
| Documents and issuing | Choose delivery method and consents | SendDocumentDrawer | Send sheet | both |  | |
| Documents and issuing | Link papers to an issued document | LinkedDocuments | Link-to sheet | both |  | |
| Documents and issuing | Record a payment from an issued document | RecordPaymentDrawer | Issued document > Record payment | both |  | |
| Documents and issuing | Say which invoice a receipt or an invoice-receipt is for, or that its payment is recorded already, before issuing | IssueDocumentDrawer (RecordedMoneyQuestion) | none | gap: phone | The server's questions (ADR-828); issuing without asking works as before | MUT-2829 |
| Documents and issuing | Take a payment put on an invoice by "Same payment" off it again | The toast; the invoice's page (PaymentsOnInvoice) | none | gap: phone | | MUT-2829 |
| Documents and issuing | Enter an allocation number by hand when issuing | ManualAllocationPanel in IssueDocumentDrawer | Manual allocation card | both | Portal components/ManualAllocationPanel.tsx (used in IssueDocumentDrawer.tsx); phone screens/invoicing/manual_allocation_card.dart in issue_document_screen.dart. |  |
| Documents and issuing | Choose the bank transfer account that prints | PayMethodsDrawer | Transfer card | both |  | |
| Documents and issuing | Record what a client already paid on a credit note | IssueDocumentDrawer paidPart (not CreditNotePanel) | Paid-part card | both | portal IssueDocumentDrawer.tsx handles paidPart/ORIGINAL_PAID (CreditNotePanel.tsx is the supplier-credit review panel, wrong component name); phone invoicing/paid_part_card.dart via issue_document_screen.dart |  |
| Documents and issuing | Open the price list | P/price-list | Price list | both |  | |
| Documents and issuing | Add, edit, archive or restore a saved price item | PriceItemDrawer, PriceListPage | Price list | both |  | |
| Documents and issuing | Add document lines from the price list | PriceLinesCard | Price list picker | both |  | |
| Documents and issuing | Store and share business papers (replace, remove, link with expiry) | Papers section | Business papers | both |  | |

## Budget

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Budget | See the month's budget against what was spent and received | P/budget | none | gap: phone | Dark behind `budget` (MUT-1513). On You: MUT-2465 | MUT-2296, MUT-2465 |
| Budget | Build a budget from suggestions and questions | P/budget, BudgetBuilderDrawer | none | gap: phone | Dark behind `budget` (MUT-1513) | MUT-2296 |
| Budget | Add, change, remove or restore a budget line, transfers between own profiles included | P/budget, BudgetLineDrawer | none | gap: phone | Dark behind `budget` (MUT-1513) | MUT-2296 |
| Budget | Approve a budget, and undo | P/budget | none | gap: phone | Dark behind `budget` (MUT-1513) | MUT-2296 |
| Budget | Read spending by category against the approved budget | P/expenses?view=categories | none | gap: phone | Dark behind `budget` (MUT-1513) | MUT-2296 |
| Budget | Set the month the financial year starts in | P/profiles/$editId, FiscalYearRow | none | gap: phone | Dark behind `budget` (MUT-1513) | MUT-2296 |
| Budget | Prepare or read a client's budget (accountant) | /client-books/$profileId?view=budget | none | gap: phone | Dark behind `budget` (MUT-1513) | MUT-2296 |

## You and goals

Planned, ADR-750. The phone comes first; the portal's tickets are filed.

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| You and goals | Open You apart from the businesses | none | none | not built | Phone MUT-2450, portal MUT-2455 | MUT-2450, MUT-2455 |
| You and goals | Choose whether an entry goes to You or a business | none | none | not built | Phone MUT-2451, portal MUT-2455 | MUT-2451, MUT-2455 |
| You and goals | Pay yourself from a business: record, edit, undo | none | none | not built | Phone MUT-2453, portal MUT-2454 | MUT-2453, MUT-2454 |
| You and goals | Set, edit, pause or delete a goal; choose the main one | none | Goals (MUT-2461), behind `portal_nav` and `savings_goals` | portal built, dark | Phone MUT-2457 | MUT-2457, MUT-2461 |
| You and goals | Set aside, change or skip the month's amount; add or take out money | none | Goals (MUT-2461), behind `portal_nav` and `savings_goals` | portal built, dark | Phone MUT-2458 | MUT-2458, MUT-2461 |
| You and goals | Mark a goal bought and link the expense | none | Goals (MUT-2461), behind `portal_nav` and `savings_goals` | portal built, dark | Phone MUT-2458 | MUT-2458, MUT-2461 |
| You and your year | See, add, change or remove a regular income or cost; add or put away a suggestion | none | none yet (MUT-2466), API `/v1/regular-items` behind `your_year` | API built, dark | Phone after the portal | MUT-2462, MUT-2466 |
| You and goals | Answer whether the money is still set aside | none | Goals (MUT-2461), behind `portal_nav` and `savings_goals` | portal built, dark | Phone MUT-2458 | MUT-2458, MUT-2461 |
| You and goals | Money in: add with a kind, change the kind, answer and undo a regular month, payslip | Money in (`/owed` on You, MUT-2622), Waiting for you and Home, behind `money_in` | per the phone half of MUT-2622 | portal built, dark | Businesses keep Income | MUT-2622 |
| You and goals | Turn goal reminders off | none | none | not built | Phone MUT-2459, portal MUT-2461 | MUT-2459, MUT-2461 |
| You and goals | Confirm regular income and costs for the year | none | none | not built | Phone MUT-2464, portal MUT-2466 | MUT-2464, MUT-2466 |
| You and goals | See the next 12 months, a month's costs and the income needed | none | none | not built | Phone MUT-2465, portal MUT-2466 | MUT-2465, MUT-2466 |

## Reports and VAT

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Reports and VAT | View period reports for a profile | P/reports | Reports; with `phone_nav` on, Business > Reports (MUT-2518) | both |  | |
| Reports and VAT | Choose period, currency and scope | ReportControls | Reports period control | both |  | |
| Reports and VAT | View the withholding summary | WithholdingCard (total, each client's payments); Home's line for the year (MUT-2763; phone follows on the same ticket) | Reports | both |  | |
| Reports and VAT | View the Glance across profiles | /p/$profileId/reports with All profiles switch (ReportsPage) | reports_screen.dart (cross-profile Glance by default) | both | Phone screens/reports/reports_screen.dart is the Glance across the person's profiles (GET /v1/summaries/verdict via verdict_repository.dart, domain/services/glance.dart, outsideProfiles); portal ReportsPage at /p/$id/reports with the All profiles switch (router.tsx:350, MUT-175) |  |
| Reports and VAT | Download a period's data | PeriodDownloads | Period download | both |  | |
| Reports and VAT | Open and run a books check | P/check | Receipts > Check | both |  | |
| Reports and VAT | Apply, dismiss, restore or undo a finding | PairCard | Finding sheet | both |  | |
| Reports and VAT | Fix all findings and undo | BooksCheckBatchBanner | Books check screen | both |  | |
| Reports and VAT | Compare two books-check records and choose what to keep | ComparePane | none | gap: phone | Contract 1.671.0-mut2819 (`resolve`). Two records only; three documents or more keep PairCard | MUT-2819 |
| Reports and VAT | One page per month with five steps (review, statements, missing receipts, books check, close) | P/books, P/books/{month} | none yet | gap: phone | With `portal_nav` on. Server contract 1.672.0-mut2817 (`GET /v1/books/months`). Reopening a month is on the portal only for now | MUT-2817 |
| Reports and VAT | Set the books-check window | BooksCheck | none (repo has setWindow, no screen) | both | Re-audited 2026-12-22: lib/presentation/screens/receipts/books_check/books_check_screen.dart has the picker (booksCheckWindowLabel, _setWindow calling repository.setWindow); event books_check_window_changed lists ios and android (phone MUT-1665, contract 2.116.0). The old "none" is wrong. | MUT-1654, MUT-1665 (statuses not checked, event contract says shipped) |
| Reports and VAT | Close a month | P/firm/close | none | gap: phone | ADR-099 firm-books plan Related: MUT-1192 (Done, refusal only), MUT-1285 (Planned, server month and year close on ledger), MUT-971 (Backlog), MUT-312 (portal, done earlier) | MUT-2349 |
| Reports and VAT | Reopen a closed month | MonthClosePage | none | gap: phone | Related: MUT-312 Done (portal), MUT-1192 Done (phone half = refusal only), MUT-1452 Backlog | MUT-2349 |
| Reports and VAT | View the VAT summary | P/firm/vat | none (VAT desk is for accountants) | gap: phone |  | MUT-2350 |
| Reports and VAT | Mark a VAT period done | VatPeriodGroup | VAT desk | both |  | |
| Reports and VAT | Download the uniform file of a period | UniformFileExport | none | gap: phone | Related: MUT-1289 Planned (server), MUT-1695 (portal, per the event description) | MUT-2350 |

## Profile settings

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Profile settings | Open the business on the shared Barmajiyat page (MUT-2507) | Business, top row | Business, top row | both |  | |
| Profile settings | Create a profile (type) and preview a type change | ProfileCreateDrawer, ProfileEditForm | Profile new, Profile details | both |  | |
| Profile settings | Confirm or change a business's billing address | ?billingAddress= BillingAddressDrawer; Home notice; Billing | none | gap: phone | Dark behind `core_invoicing` (MUT-2420) | MUT-907 |
| Profile settings | Switch the current profile | ProfileChip (with `portal_nav` on, the name in the top bar only switches; MUT-2540) | Profile chip; with `phone_nav` on, the name in the top bar (MUT-2513) | both |  | |
| Profile settings | Manage and hide profiles (hide Personal) | ?manageProfiles (with `portal_nav` on, You can't be hidden; MUT-2455) | Hide Personal switch | both |  | |
| Profile settings | Set the default profile | Logging starts in (LoggingStartsInRows, WhereLoggingStartsDialog) | Account > Ways (setDefaultProfile) | both | Portal components/LoggingStartsInRows.tsx calls api.updateProfilePreferences({defaultProfileId}); phone providers/profile_preference_providers.dart setDefaultProfile (Account > Ways). |  |
| Profile settings | Edit profile details (name, logo, currencies, type) | P/profiles/$id | Profile > Details | both |  | |
| Profile settings | See, save and confirm a business's billing details | API only (MUT-2418); screens in MUT-2420 | none (MUT-907) | not built | GET, PUT /v1/profiles/{profileId}/billing-details. Nothing reads them yet. | MUT-2420, MUT-907 |
| Profile settings | Edit business details and tax identity | BusinessDetailsDrawer | Business details | both |  | |
| Profile settings | Choose a business type | BusinessTypeChoice | Business type choice | both |  | |
| Profile settings | Choose where logging starts | WhereLoggingStartsDialog | Where logging starts sheet | both |  | |
| Profile settings | Edit, remove or share a business paper (link, stop link) | Papers section, PaperShareDrawer | Business papers | both |  | |
| Profile settings | Accountant: read a client's business papers and add a document type by name | Client books → a client → Full details → Business papers | none | gap: phone | Types are renamed and removed in Makhzan only. The owner's custom rows reach the portal now, the phone with this ticket's phone part. | MUT-2400 |
| Client books | Accountant: ask a client to sign a PDF | API only (MUT-2688); page in MUT-2691 | none (MUT-2693) | gap: both | POST /v1/clients/{profileId}/signature-requests. The check when a PDF is picked waits for MAKH-87. | MUT-2691 |
| Client books | Saved document lists, and one ask sent to many clients | API only (MUT-2689); page in MUT-2402 | none | gap: portal | /v1/clients/document-request-lists, …/document-request-batches | MUT-2402 |
| Client books | Hear that a request was answered | bell row; opens the request on the client's page | push only; row and tap in MUT-2692 | both | GET /v1/me/notifications `document_request_answered` (API 1.673.0-mut2694) | MUT-2696 |
| Client books | See across clients which document requests need the office | Waiting for you; opens the request on the client's page | rows open the client's book; the request's page is MUT-2692 | both | GET /v1/clients/waiting `document_request` (API 1.673.0-mut2694) | MUT-2694 |
| Client books | Owner: read an office's document requests, send files, decline, confirm the first answer with a code, open the document to sign, take the signed copy | `?asked=<id>` over any page; Home › Your accountant, Waiting for you, the bell (MUT-2690), off | Document request screen (MUT-1851), off | both | GET /v1/document-requests, …/files, …/decline, …/confirmation, …/sign-link, …/signed-copy. Behind CLIENT_ANSWERS and its named offices; needs MAKH-87 and MAKH-99. | MUT-2690 |
| Client books | Accountant: ask a client for documents, follow the request, add what came to business papers | Client books: a client → Documents → Request documents; a desk row → Request documents | none | gap: phone | Portal built (MUT-1850); it shows where Makhzan is on for the office. The client answers by link; in the app, MUT-1851. The requests left this month and the owner's link to Makhzan's plan page are in the same drawer (MUT-2591). | MUT-1850 |
| Profile settings | Edit the logo | BrandSection | Invoicing setup (logo) | both |  | |
| Profile settings | Edit letterhead, signature and stamp | BrandSection, LetterheadDesign | Letterhead preview only | partial | phone has logo, page layout and font only; no signature image, stamp or sign-by-hand line. Phone has logo, page and font; no signature or stamp (/issuer/signature, /issuer/stamp not called) Related: MUT-1633 (Done, server), MUT-1618 (Done, portal-side feature); no phone ticket | MUT-2351 |
| Profile settings | Edit page layout and font | PageLayoutDrawer | Page and font screen | both |  | |
| Profile settings | Set payment ways shown on documents | PayMethodsDrawer | Business ways sheet | both |  | |
| Profile settings | Set up invoicing (steps, defaults, language, VAT) | InvoicingSetupPage | Invoicing setup | both |  | |
| Profile settings | Set document types and starting numbers | DocumentTypesSection | Document types, starting number | both |  | |
| Profile settings | Answer the numbering question | InvoicingSteps | Invoicing setup | both |  | |
| Profile settings | Mark that I issue elsewhere | IssuesElsewhereSection | Issues elsewhere switch | both |  | |
| Profile settings | Connect or disconnect Tax Authority allocation | InvoicingSetupPage | none ("Connect in the portal") | gap: phone | Not hardware; a browser hand-off may serve (open question) Decided 2026-12-22: stays a gap; ticket for an in-app browser OAuth flow. Related: MUT-574 / MUT-566 epic (check); no phone connect ticket found | MUT-2346 |
| Profile settings | Send the uniform file and refresh its status | UniformFileSend | none | gap: phone | Related: MUT-1183 Backlog (send by API), MUT-1326 Backlog, MUT-2306 Backlog | MUT-2350 |
| Profile settings | Choose active businesses over the plan cap | PickActiveBusinessDialog | Pick active business | both |  | |
| Profile settings | Manage Malafat firm members | Team, P/firm (MembersPage; MUT-2618) | none | gap: phone | Related: none (MUT-597 is a design choice) | MUT-2352 |
| Profile settings | Choose a profile's accounting export card map | none in portal UI | none | not built | Server routes only. Decided 2026-12-22: no new ticket; MUT-1162 gets a comment that its UI brief needs a Surfaces section for portal and phone. | MUT-1162 (comment) |

## Sharing and owners

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Sharing and owners | Invite a co-owner | ProfileOwnersSection | Profile > Owners | both |  | |
| Sharing and owners | End an invite, remove a co-owner, leave, hand over; accept or decline an owner invite or hand-over | ProfileOwnersSection, /owner-invite | Profile > Owners, Owner invite accept | both |  | |
| Sharing and owners | Ask a co-owner to add someone | ProfileOwnersSection (Ask link when invites off) | profile_owners_section.dart (Ask to add) | both | Portal components/ProfileOwnersSection.tsx:571 shows an Ask link (support.openAsk subject owners) when invites are off, same as phone screens/settings/profile_owners_section.dart:599 (asksToAddOwner > Help ask owners); both open the support Ask with the topic filled in |  |
| Sharing and owners | Invite an accountant | InviteAccountantDrawer | Accountant > Invite | both |  | |
| Sharing and owners | Change an accountant's write access | AccountantsColumn | Accountant access | both |  | |
| Sharing and owners | Revoke an accountant | AccountantsColumn | Accountant access | both |  | |
| Sharing and owners | Create a read-only share link | NewShareLinkDrawer | Share link create flow | both |  | |
| Sharing and owners | Revoke a share link | LinksColumn | Links tab | both |  | |
| Sharing and owners | Download a period for the accountant | DownloadPeriodRow | Period download | both |  | |
| Sharing and owners | Accept an accountant invite | /accountant-invite | Accountant invite accept | both |  | |
| Sharing and owners | Join with a code | /join/$code (JoinPage) | /join/<code> deep link > Create an account (PendingPartnerCode) | both | Portal router /join/$code -> pages/join/JoinPage.tsx (signed out, partnerCode sent on sign-up); phone app.dart:709 holds the code from the /join/<code> deep link in PendingPartnerCode (partner_join_providers.dart) for Create an account. Join firm sheet (invitation) is a separate action. |  |

## Firm

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Firm | Invite a firm member | P/firm InviteDrawer | none | gap: phone | Related: MUT-1131 (Done, accept only), MUT-1774 (Backlog, office team section), MUT-1100 (Done, co-owner invite, a different feature) | MUT-2352 |
| Firm | Resend or revoke a firm invite | MemberRow | none | gap: phone | Related: MUT-1131 Done (accept), MUT-1100 Done (co-owner invite/cancel), MUT-1130 (portal firm invites) | MUT-2352 |
| Firm | Give a role to somebody on the Barmajiyat team with none here | MemberRow (Team) | People > Team, a tap on the row | both |  | MUT-1893 |
| Firm | Change a member's role | MemberRow | none | gap: phone | No phone ticket of its own | MUT-2352 |
| Firm | Remove a member | MemberRow | none | partial | the phone removes a co-owner and cancels an accountant invite, not a firm member. Re-audited 2026-12-22: Phone profile_owners_section.dart and accountant_access_screen.dart (cancel invite, stop access); the event co_owner_invite_cancelled lists ios and android; CHANGELOG MUT-1100 "remove a co-owner". No firm-member removal (MemberRow equivalent). Related: MUT-1100 Done, MUT-1131 Done (accept an invitation only) | MUT-2352 |
| Firm | Accept, decline or redeem a firm invitation | /firm-invite | Join firm sheet | both |  | |
| Firm | Set a firm approval rule | MembersPage | none | gap: phone |  | MUT-2352 |

## Employees

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Employees | List employees | P/profiles/$id/employees | Employees screen | both |  | |
| Employees | Add or edit an employee and salary | EmployeeDrawer, SalaryStep | Employee form | both |  | |
| Employees | Invite an employee to Form 101; revoke the invitation | Form101Part | Form 101 invite | both |  | |
| Employees | Review, accept or reject a submitted Form 101 | Form101ReviewDrawer | Form 101 review | both |  | |
| Employees | Upload a signed Form 101 | Form101ReviewDrawer | "Sign from a computer" | gap: phone | Related: MUT-1907 Done (phone Form 101) | MUT-2353 |
| Employees | Download a Form 101 PDF or archive | Form101ReviewDrawer pdf + Form101Part archive | form101_review_screen (copy PDF) + form101_part (archive) | both | portal Form101ReviewDrawer.tsx api.form101Pdf download, Form101Part.tsx useForm101Archive; phone settings/employees/form101_review_screen.dart form101CopyProvider (copyPdf) and form101_part.dart form101ArchiveProvider, so a screen exists |  |
| Employees | Upload an employee document; set its status | EmployeeDocuments | Employee > Documents | both |  | |
| Employees | Create or revoke an employee upload link | EmployeeDocuments | employee_screen.dart (createLink, revokeLink) | both | Portal pages/employees/EmployeeDocuments.tsx useCreateUploadLink/useRevokeUploadLink (POST/DELETE .../upload-link); phone screens/settings/employees/employee_screen.dart:162 createLink and :188 revokeLink via payroll_repository.dart |  |
| Employees | Upload a payslip and read it | EmployeePayslips | none (list and download only) | partial | phone lists and downloads payslips, and uploads checklist documents, but cannot file a payslip or read its pay. Re-audited 2026-12-22: payroll_repository.dart payslips() and payslipDownload() only; uploadDocument is for checklist items; events payroll_payslip_read has ios/android emitters in contract but no caller in lib; payroll_payslip_uploaded is portal only. Related: MUT-1985 Backlog (phone file and read payslip), MUT-1946 Backlog (Add tile), MUT-999 Done (employees list and payslips) | MUT-1985 (existing) |
| Employees | Link a payslip to a salary expense | EmployeePayslips | none | gap: phone | ADR-628: owed Related: MUT-1985 Backlog (phone: file a payslip, read pay into a salary expense), MUT-1946 Backlog (Payslip Add tile), MUT-1575 (portal) | MUT-1985 (existing) |
| Employees | Withdraw a payslip | EmployeePayslips | none | gap: phone | Related: MUT-999 (Done, phone employees and payslips read), MUT-1985 (Backlog, phone file a payslip as owner) | MUT-1985 (existing) |
| Employees | View and download a payslip | EmployeePayslips | Employee > Payslips | both |  | |

## Account and security

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Account and security | Change password | ChangePasswordDrawer | Change password | both |  | |
| Account and security | Add, rename or remove a passkey | PasskeysDrawer | Passkeys | both |  | |
| Account and security | Set the passkey prompt preference | PasskeySuggestion | Passkey suggestion | both |  | |
| Account and security | Turn two-step on, confirm, renew recovery codes | TwoFactorDrawer | Two-step screen | both |  | |
| Account and security | Turn two-step on or off; renew recovery codes | TwoFactorDrawer | Two-step screen | both |  | |
| Account and security | Answer a two-step challenge when issuing | TwoFactorIssuingPrompt (opens two-step drawer) | two_factor_issuing_prompt + two_factor_screen (/me/two-factor/challenge) | both | Portal twoFactor/TwoFactorIssuingPrompt.tsx opens the two-step drawer; phone widgets/two_factor_issuing_prompt.dart shown from issue_document_screen.dart on twoFactorSetup errors, challenge via two_factor_repository.dart (screens/settings/two_factor_screen.dart). |  |
| Account and security | Set my phone number | PhoneDrawer | Phone sheet | both |  | |
| Account and security | Connect Claude (agent access) | ConnectClaudeDrawer | none | gap: phone | Related: MUT-434 Done (server+portal Connect Claude), MUT-1393 Planned (phone: Claude lines in To review + Claude on/off switch in Settings), MUT-432 epic I... | MUT-2354 |
| Account and security | Revoke a connected app | ConnectedAppsDrawer | Connected apps | both |  | |
| Account and security | See the apps connected to a business I own, and manage them on its Barmajiyat page (MUT-2620, MUT-1784) | ConnectedAppsDrawer › Connected to a business | Connected apps | both |  | |
| Account and security | See which email signs me in, where MTB3A’s mail goes and each business’s own (MUT-1784) | Settings › Sign-in & security | Sign-in and security | both |  | |
| Account and security | Approve or deny an app connection | /connect/approve | none (disconnect only) | gap: phone | portal /connect/approve page; phone has connected_apps_repository (list, disconnect) and no approve/deny screen (grep of screens finds none) | MUT-2354 |
| Account and security | Link or use Malafat sign-in | /malafat | Malafat section | both |  | |
| Account and security | Change language | Settings language | Language control | both |  | |
| Account and security | Change timezone | TimezoneChoice | Profile details | both |  | |
| Account and security | Set Malafat suggestions | MalafatPortal (switch; Settings) | malafat_section.dart (switch) | both | Portal components/MalafatPortal.tsx useChangeMalafatSuggestions (switch + dismiss, data/malafatSuggestions.ts); phone screens/settings/malafat_section.dart with MalafatSwitchController.setOn > malafat_suggestions_repository.setOff (PATCH) |  |
| Account and security | Set phone reminders and push kinds | PhoneRemindersGroup | Notifications settings | both |  | |
| Account and security | Set email preferences | MailPrefsGroup | Mail prefs group | both |  | |
| Account and security | Mute accountant messages | AccountantMessageMutes | Conversation thread, mutes | both |  | |
| Account and security | Set the daily check-in | DailyCheckinGroup | Reminders settings | both |  | |
| Account and security | Turn usage analytics on or off | UsageSwitchRow | Account > Privacy | both |  | |
| Account and security | Answer a consent ask | ConsentAsk | receipt_ai_asks (sheet and signup step) | both | Portal consent/ConsentAsk.tsx (receipt AI, usage asks, moments); phone widgets/consent/receipt_ai_asks.dart (answerReceiptAiAsk) shown from moments/moment_host.dart and signup_flow_screen.dart, plus providers/consent_providers.dart. |  |
| Account and security | Download my data | HostedYourDataDrawer | Opens the web | partial | Phone hands off to the web Related: none found | MUT-2355 |
| Account and security | Download the phone apps | AppDownloadRows | none | exempt: hardware | Link to the store apps; meaningless on the phone itself | |
| Account and security | Accept updated terms | /terms-update | Terms update screen | both |  | |
| Account and security | Sign out | Settings End (with `portal_nav` on, a row of Settings itself; MUT-2540) | Account > End | both |  | |
| Account and security | Close account | ?closeAccount | Close account screen | both |  | |
| Account and security | Keep the account (undo closure) | AccountClosingPage | Account closing screen | both |  | |
| Account and security | Turn app lock on or off | none | App lock tile | exempt: hardware | Biometrics | |
| Account and security | Unlock the app | none | Lock screen | exempt: hardware | Biometrics | |
| Account and security | Turn on push for desk alerts | none | Push ask | exempt: hardware |  | |
| Account and security | Update the app | none | Update nudge, force update | exempt: hardware |  | |
| Account and security | Manage shortcuts (edit, reorder, remove) | none | Shortcuts screen | gap: portal | phone settings/shortcuts_screen.dart and shortcut_edit_screen.dart; no shortcuts feature in portal src/hosted (only unrelated PartnerLinkBar match) Decided 2026-12-22: low-priority portal ticket (pin and reorder entries in the Add menu). Related: MUT-1934, MUT-1927, MUT-1938 Done (phone), MUT-1928 epic Done; no portal ticket | MUT-2368 |
| Account and security | Set what the app opens on | none (opens on default profile Home; no setting) | Account > Ways to record > Opens on (account_ways_screen.dart) | n/a | Decided 2026-12-22: the choice exists only because the phone has a keypad capture screen; the portal has one landing page. |  |
| Account and security | Open privacy policy and terms | footer links | Account > About | both |  | |

## Auth and onboarding

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Auth and onboarding | Sign in with password | /sign-in | Sign-in screen | both |  | |
| Auth and onboarding | Sign in with an email code | /sign-in | Email code step | both |  | |
| Auth and onboarding | Sign in with a passkey | /sign-in | Sign-in screen | both |  | |
| Auth and onboarding | Compulsory Barmajiyat step (ADR-810, off) | BarmajiyatDoorPage | `/barmajiyat` (BarmajiyatRequiredScreen) | both | Phones follow from the build the server names. | |
| Auth and onboarding | Sign in with Barmajiyat identity | /sign-in (ADR-721) | none (no /auth/identity call) | both | Re-audited 2026-12-22: identity_repository.dart POSTs /auth/identity, /auth/identity/link, /signup; screens/auth/sign_in_screen.dart imports identity.dart, identity_providers.dart and identity/identity_widgets.dart; barmajiyat_passkey_repository.dart (BAR-55). Matrix said none. | BAR-55, BAR-58, BAR-59 (not MUT); MUT-1893 Backlog (team read) |
| Auth and onboarding | Sign in with Malafat | /malafat | Malafat widgets | both |  | |
| Auth and onboarding | Complete two-step sign-in | /sign-in | Two-step step | both |  | |
| Auth and onboarding | Sign up | /signup | Opens the web | both | Re-audited 2026-12-22: lib/presentation/screens/auth/sign_up_screen.dart (SignUpView, terms and marketing boxes), CHANGELOG MUT-2320 (epic MUT-2316), plus the partner-link Create an account path (MUT-584, MUT-1044) and screens/signup/. The old "Opens the web" is wrong. | MUT-2320, MUT-584 Done, MUT-1044 Done |
| Auth and onboarding | Choose a plan at sign-up | /choose-plan | none | exempt: store | ADR-181 | |
| Auth and onboarding | Choose Private or Business | /start | /welcome | both |  | |
| Auth and onboarding | Set up the first business | /start/$step | Business setup flow | both |  | |
| Auth and onboarding | Set up with a setup link or claim code | /setup (SetupPage, ClaimCodeStep) | none | gap: phone | Portal /setup -> pages/auth/SetupPage.tsx with ClaimCodeStep.tsx and SetupPasskeyStep.tsx; phone has no setup-link or claim-code screen (claim code appears only on the accountant side, client_books/desk_customers.dart, which shows it). Related: MUT-842, MUT-844 (Backlog, server hardening only); none for phone coverage | MUT-2356 |
| Auth and onboarding | Recover an account | /recover | Opens the web | gap: phone | Related: none found | MUT-2356 |
| Auth and onboarding | Create an account as a partner invitee | /accountant-invite signup | Partner create view | both | portal pages/accountant-invite/AcceptInvitePage.tsx (signup then accept); phone screens/auth/partner_create_view.dart (plus accountant_invite_accept_screen, owner_invite_accept_screen) |  |
| Auth and onboarding | Take the private tour | SignupScanTour in sign-up | signup/private_tour.dart | both | Portal pages/auth/SignupScanTour.tsx (private-path receipt screens in sign-up); phone screens/signup/private_tour.dart ("the portal's three receipt screens"). |  |

## Billing

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Billing | View plan, status, trial and usage | ?billing | Billing screen | both | Re-audited 2026-12-22: lib/domain/services/billing_view.dart: cancelAtPeriodEnd gives EndingPanel(endsAt) at line 235; status paused gives NeedsHelpPanel (contact us) at line 259; also incomplete, trialing, past_due, unpaid. The matrix claim of no paused and no cancelling line is wrong. Usage not re-checked. | none found |
| Billing | Subscribe, change, pause, cancel, pay or retry a plan; solo trial | BillingDrawer, BillingPlanPicker, BillingCancelFlow | Opens the web, shows state only | exempt: store | ADR-181, ADR-330: the phone never takes payment or shows offers | |
| Billing | Choose or keep the Starter plan after a pilot | StarterPlan | Pilot Starter sheet | both |  | |
| Billing | Accept an over-cap gift | BillingDrawer | Over-cap gift sheet | both |  | |
| Billing | See the pilot welcome or recap | PilotWelcomeDrawer | Pilot sheets | both |  | |
| Billing | Open a business's bill on business.brmajiyat.com (owner) | P/business, profile settings | none | gap: phone | MUT-2706: left out of the phone until Basel decides whether store payment rules allow a link to a page that sells plans. | MUT-2706 |

## Support and messages

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Support and messages | Ask for help | ?ask | Help > Ask sheet | both |  | |
| Support and messages | Reply in a support thread | ?thread | Support thread | both |  | |
| Support and messages | View my questions | YourQuestions | Help | both |  | |
| Support and messages | Accept a support call offer | CallOffer | none | gap: phone | portal support/CallOffer.tsx (pick a time, confirm number); phone conversations screens contain no call offer/booking Related: MUT-1245 Done (portal, server, support) | MUT-2357 |
| Support and messages | Open a guide | ?guide | Help guides | both |  | |
| Support and messages | Open feature help | ?help | Help | both |  | |
| Support and messages | Browse accountant conversations | ?talks | Messages screen; with `phone_nav` on, Waiting for you > Messages (MUT-2515) | both |  | |
| Support and messages | Open and reply in a conversation | ?talk | Conversation thread | both |  | |
| Support and messages | Attach a file or document to a message | AttachMenu | Attach sheet | both |  | |
| Support and messages | Answer the accountant's question on a record (line, file, add as receipt, I don't have it) | inquiries/RecordQuestionSection (expense, Received and document pages; ?inquiry) | record_question_section on the expense, Received and issued document; a push, Home, the bell and Messages open it (photo or file) | both | Portal MUT-2439, phone MUT-1565, dark behind DOCUMENT_INQUIRIES | |
| Support and messages | Ask a client about a record, add a reason, close | inquiries/RecordQuestionSection (client book panes, gallery, Books check) | record_question_section on the client entry sheet, and the inbox’s question row | both | Portal MUT-1564, MUT-2440, phone MUT-2441, dark behind DOCUMENT_INQUIRIES | |
| Support and messages | Mute or block a conversation | ConversationDrawer (⋯ menu: Mute, Block) + AccountantMessageMutes | conversation_thread_screen.dart (overflow: Mute, Block, Unblock) | both | Portal conversations/ConversationDrawer.tsx has the client's mute switch (useSetMessageMute) and Block/Unblock (useBlockAccountant > conversationsApi.block); phone screens/conversations/conversation_thread_screen.dart has muteKey, blockKey, unblockKey; mutes also listed in portal components/AccountantMessageMutes.tsx (YouNotifications) |  |
| Support and messages | Start a conversation as the owner | ?talk (ConversationDrawer from ProfileSheet; with `portal_nav` on, from Business, P/business) | Conversation start (_StartRow, profile chip) | both | Portal conversations/ConversationDrawer.tsx opened from shell/ProfileSheet.tsx and ClientConversationRow/ProfileConversationRow (?talk); phone screens/conversations/conversation_list_screen.dart _StartRow and widgets/profile_chip.dart route to AppRoutes.startConversation. |  |

## Accountant desk

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Accountant desk | List client books | /client-books | Client books | both |  | |
| Accountant desk | Search clients and their documents from any page of the desk (portal_nav) | top bar, `/` | none | gap: phone | No ticket yet (MUT-2546's report) | |
| Accountant desk | Add a customer of the office | AddCustomerDrawer | Desk customers | both |  | |
| Accountant desk | Edit a customer of the office | EditCustomerDrawer | none (add and resend link only) | gap: phone | portal client-books/EditCustomerDrawer.tsx; phone accountant_customers_repository.dart has list, add, freshLink only (no edit) | MUT-2358 |
| Accountant desk | Resend a customer link, change email, extend trial | CustomerDrawer | Resend link, copy code | partial | phone lacks change email and extend trial. Phone has link and code; no email change or trial Related: MUT-1353 Done (portal trial), MUT-1351 Done (epic), MUT-2001 | MUT-2358 |
| Accountant desk | Send an invite to a client | SendInviteDrawer | none | partial | phone can add a customer by email (POST /accountant/customers, mails a setup link and code; existing address returns exists) but has no connection-request send, resend or cancel, no pending-invites list. Re-audited 2026-12-22: accountant_customers_repository.dart add/freshLink, desk_customers.dart, AddCustomerOutcome only CustomerAdded/CustomerExists (no requested); analytics_contract.dart comment says desk sends no accountant_request_sent. Portal SendInviteDrawer uses sendAccountantRequest. Related: MUT-563 Done (owner shares profile), MUT-773 (customers), MUT-2003 phone side is the owner accepting only | MUT-2358 |
| Accountant desk | View, cancel, resend invites and requests | InvitesTab | none | gap: phone | Related: MUT-2002 (portal tab); no phone ticket found | MUT-2358 |
| Accountant desk | Set up the office | OfficeSetupDrawer | none | gap: phone | Related: MUT-1551 (epic MUT-1368, portal, per event description) | MUT-2359 |
| Accountant desk | Assign or reassign an account manager | ManagerPicker | none | gap: phone | Related: MUT-1549, MUT-1552 Done (portal), MUT-1774 Backlog (phone desk list shows manager), MUT-1540 epic In Progress | MUT-2359 |
| Accountant desk | Let a staff member open clients' payroll, or stop it | Team › the member's row (MemberRow) | none | gap: phone | Office owners only (MUT-2574) | MUT-2359 |
| Accountant desk | See a client's month of hours from their HR app | ClientPayroll › the month's table, EmployeeHours in the drawer | none | gap: phone | Behind PAYROLL_HOURS (MUT-2575, MUT-2576); never for anyone with a role in the business (ADR-780) | MUT-2577 |
| Accountant desk | Set client numbering | ClientNumbers | Desk numbering | both |  | |
| Accountant desk | Open a client's book | /client-books/$id | Client book screen | both |  | |
| Accountant desk | Add income or an expense in a client's book | ClientBookPage | Client record sheet | both |  | |
| Accountant desk | View an entry's details and receipts | ClientDocumentsGallery | Client entry sheet | both |  | |
| Accountant desk | Edit a client's business details | ClientDetailsPage | Client details | both |  | |
| Accountant desk | Run a client's books check | /client-books/$profileId/check (ClientBooksCheckPage, read-only) | none under screens/client_books (books check only on own profile) | gap: phone | Portal router.tsx:784 /client-books/$profileId/check renders ClientBooksCheckPage (read-only view of the client's own books check, link on ClientBookPage); phone books check exists only on the person's own profile (screens/receipts/books_check/*, books_check_repository.dart) and nothing under screens/client_books references it Related: none (MUT-1063 and MUT-1789 are own-profile phone views) | MUT-2360 |
| Accountant desk | Set a client's fee and add a charge | FeeDrawer | none | gap: phone | Related: MUT-1727 Done, MUT-1730 Done (no phone ticket) | MUT-2360 |
| Accountant desk | Set a client's VAT period | VatPeriodDrawer | VAT desk | both |  | |
| Accountant desk | Mark a client's VAT period done or reviewed | VatBadge; ClientPeriodStrip in the client's book | VAT client card | both |  | |
| Accountant desk | Ask a client for missing VAT documents | VatPeriodDrawer > Ask for more (from VatBadge, ClientPeriodStrip) | vat_desk review (confirm / ask for more) | both | Portal pages/client-books/VatPeriodDrawer.tsx (Ask for more with note, limit 2); phone screens/vat/vat_desk.dart calls VatPeriodsRepository.review (POST /v1/clients/{id}/vat-periods/{key}/review, confirm or ask for more). |  |
| Accountant desk | Set a client's contact phone | ClientContactDrawer | Phone sheet | both |  | |
| Accountant desk | Link a desk customer to a client book | FeeDrawer set customer link (not ClientDrawer) | none | gap: phone | portal client-books/FeeDrawer.tsx useSetCustomerLink (not ClientDrawer, which only links to details); phone client_books_repository and accountant_customers_repository have no link-customer call | MUT-2360 |
| Accountant desk | View a client's holds, payables, balance | ClientHolds, ClientPayables, ClientBooksBalance (ClientBookPage) | client_book_screen.dart entries/invoices + desk_summary.dart only; no holds, payables, balance | gap: phone | Portal pages/client-books/ClientBookPage.tsx renders ClientHolds (accountant decides issue without number / ask review / cancel, data/allocationHolds.ts), ClientPayables and ClientBooksBalance (api.booksBalance, payablesSummary); phone screens/client_books/client_book_screen.dart has Entries and Invoices tabs plus desk_summary.dart (VAT period, counts), and allocation_holds_repository.dart is owner-side only (open + cancel in issue_document_screen.dart); no holds, payables or balance for a client Related: MUT-799 Done (server/portal payables read); no phone ticket | MUT-2360 |
| Accountant desk | Stop reading a client's books | ClientDrawer | Client More sheet | both |  | |
| Accountant desk | Download a client's period | DownloadPeriodRow | Client More sheet | both |  | |
| Accountant desk | Send a templated message to clients | Messages tab | none | gap: phone | Related: MUT-1819 Done (read-only), MUT-985 Done (client receives), MUT-981 series server | MUT-2361 |
| Accountant desk | Preview, test, cancel or retry a message send | Messages tab | none | gap: phone | Related: MUT-1818 Done (portal tab), MUT-1817 Done (wireframes) | MUT-2361 |
| Accountant desk | Create, edit or archive a message template | Messages tab | none | gap: phone | Related: MUT-982 (Done, portal), MUT-980 (Done, server) | MUT-2361 |
| Accountant desk | Copy a message starter | Messages tab | none | gap: phone | Related: MUT-977 Done (epic, portal templates), MUT-988 Done, MUT-1453 Backlog | MUT-2361 |
| Accountant desk | Send an accountant request to an owner | ClientBookCustomers | none | partial | same as row 13, phone adds customer via POST /accountant/customers but cannot send, resend or cancel a connection request. Re-audited 2026-12-22: accountant_requests_repository.dart has list, accept, decline (owner side, MUT-2003); events accountant_request_sent lists ios/android but lib has no sender. Related: MUT-2001 server/portal; MUT-2003 phone owner side; no phone sender ticket found | MUT-2358 |
| Accountant desk | Manage the partner link and QR | PartnerTab | none | gap: phone | Related: MUT-582 Done (events), MUT-584 Done (join link only) | MUT-2359 |
| Accountant desk | Accept partner terms | PartnerTermsCard | none | gap: phone | Related: MUT-1065 (Done, operator marks partner terms final) | MUT-2359 |
| Accountant desk | Take a client's card | TakeCardPane | Opens the web desk | exempt: store | Payment | |
| Accountant desk | Mute client messages | AccountantMessageMutes | Thread menu | both |  | |
| Accountant desk | Approve a client's expense or month close | /firm/close | none | gap: phone | Related: MUT-312 Done (portal), MUT-1192 Done (refusal only) | MUT-2349 |
| Accountant desk | Call or email a client | ClientDrawer > Copy phone, Copy email (no call/mail link) | Client details > mailto/tel (desk_contact.dart) | gap: portal | Re-audited 2026-12-22: portal ClientDrawer shows Copy only, no mailto: or tel: under pages/client-books; phone desk_contact.dart opens mailto:/tel:. Direction reversed: portal is the one lacking. | MUT-2369 |

## Operator

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Operator | Operator tools (signups, accounts, partners, support, product news, moments, usage) | /operator/* | none | exempt: role | Staff only | |

## Decisions (2026-12-22, Basel)

Open questions settled one by one; each row's Notes carry its decision.

1. **Tax Authority connect on the phone:** a gap; ticket for an in-app browser OAuth flow.
2. **Merge and delete customers and suppliers; move income to another profile:** build both for both surfaces (`not built`, feature tickets). **Add a matter:** phone ticket.
3. **Accounting export card map:** `not built`; comment on MUT-1162 that its UI brief needs a Surfaces section; no separate ticket.
4. **Agreements, retainers, fee proposals:** out of scope (integration-only); see Scope.
5. **Carry-over and signed-out mode:** gone (MUT-2548, ADR-756): the portal, like the phone, needs an account.
6. **Phone-only actions:** portal tickets for streak and milestones and for arranging shortcuts (low priority); "opens on" is `n/a`.
7. **Recipient pages:** out of scope; see Scope.
8. **Billing states:** partial; small phone ticket for paused and cancelling.
9. **Tickets:** grouped by feature, one epic MUT-2343 (label `phone-parity`, 28 children MUT-2344 to MUT-2371); each ticket lists the matrix rows it closes.
10. **Billing states (question 8):** moot after the second pass: the phone's `billing_view.dart` already shows the paused and cancelling states, so the row is `both`.

A second skeptical pass on 2026-12-22 (phone code, tests, changelog, event contract, Jira) corrected 14 rows; a first-pass `both` is more reliable than a first-pass gap, but the `both` rows were not re-checked.
