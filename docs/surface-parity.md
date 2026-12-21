# Surface parity matrix: portal and phone

How to read this file:
- **Status** is one of `both`, `gap: phone` (portal has it, phone lacks it), `gap: portal` (phone has it, portal lacks it), `partial` (one surface does only part of the action; Notes say which part), `exempt: store | role | hardware | security`. A trailing `?` means not fully verified in code.
- **Rule (ADR-725):** every action has at least one way on every surface; ways may differ and be several; depth for power users may differ. The only exemptions are store rules, role, hardware or OS, and security. "Later", "not yet" and "follow-up" are gaps, not exemptions.
- **Portal** column: route or drawer under `src/hosted` (`P/` = `/p/$profileId`). **Phone** column: screen in `mutaba3a-flutter`. `none` means no way found.
- **Ticket** is empty until the gap is filed (label `phone-parity` on the phone's ticket). A gap with no ticket, or an exemption with no reason, fails the future `parity:check`.
- **Keep it current:** a change that adds, moves or removes an action updates its row in the same commit; closing a gap changes the row to `both`.
- Decision: ADR-725 in `.claude/DECISIONS.md`.

## Summary

| Area | both | gap: phone | gap: portal | partial | exempt | of which unverified (?) | Total |
|---|---|---|---|---|---|---|---|
| Home | 12 | 4 | 1 | 1 | 0 | 4 | 18 |
| Owed and income | 20 | 1 | 1 | 2 | 0 | 2 | 24 |
| Payments and cheques | 10 | 1 | 0 | 0 | 0 | 2 | 11 |
| Customers | 14 | 1 | 1 | 1 | 0 | 4 | 17 |
| Expenses | 23 | 2 | 1 | 0 | 1 | 5 | 27 |
| Bills | 8 | 3 | 1 | 0 | 0 | 3 | 12 |
| Receipts | 20 | 3 | 0 | 0 | 3 | 4 | 26 |
| Statements | 5 | 3 | 1 | 0 | 0 | 4 | 9 |
| Conversions | 3 | 0 | 0 | 0 | 0 | 0 | 3 |
| Documents and issuing | 32 | 2 | 1 | 0 | 0 | 5 | 35 |
| Reports and VAT | 9 | 5 | 0 | 0 | 0 | 1 | 14 |
| Profile settings | 18 | 3 | 0 | 1 | 0 | 2 | 22 |
| Sharing and owners | 9 | 1 | 1 | 0 | 0 | 2 | 11 |
| Firm | 1 | 5 | 0 | 0 | 0 | 0 | 6 |
| Employees | 8 | 4 | 0 | 0 | 0 | 2 | 12 |
| Account and security | 23 | 3 | 2 | 1 | 5 | 6 | 34 |
| Auth and onboarding | 8 | 5 | 1 | 0 | 1 | 4 | 15 |
| Billing | 4 | 0 | 0 | 0 | 1 | 0 | 5 |
| Support and messages | 10 | 1 | 0 | 0 | 0 | 3 | 11 |
| Accountant desk | 14 | 16 | 1 | 2 | 1 | 6 | 34 |
| Public links | 2 | 0 | 0 | 0 | 0 | 0 | 2 |
| Operator | 0 | 0 | 0 | 0 | 1 | 0 | 1 |
| **All** | **253** | **63** | **12** | **8** | **13** | **59** | **349** |

## Home

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Home | Open Home to-do groups (review, approve, issue, overdue, bills due, VAT period, not closed, books check, no tax ID) | P/ Home | Home > Needs you | partial | Phone Needs you covers confirm, issue, undo, cheques, late, statements; no to-approve, not-closed or no-tax-ID groups | |
| Home | Switch Home view (Receipts & to-dos / In & out) | P/?view= | Home month section | gap: phone? | Phone Home has a month block, not the In & out table | |
| Home | Show Home totals behind a privacy reveal | Home reveal (ADR-641) | none | gap: phone | ADR-641 names the phone as MUT-2166, not built | |
| Home | Ask for the missing business type on Home | Home card (ADR-474) | none | gap: phone | ADR-474 amendment said portal only | |
| Home | Drop or pick a receipt on Home | Home drop zone | Quick actions > Add receipt | both |  | |
| Home | Add a quick entry (income, expense, receipt, cheque, invoice, statement) | Add menu | More sheet and section Add | both |  | |
| Home | Accept an accountant's request to share a profile | ?request= AcceptRequestDrawer | Request card / sheet on Home | both |  | |
| Home | Decline an accountant's request | AcceptRequestDrawer | Request card / sheet | both |  | |
| Home | Answer the daily check-in offer | CheckinOfferCard | Feature prompt / Notifications settings | both? | Phone answers through /me/prompts | |
| Home | Set reporting rhythm | RhythmCard | Rhythm sheet | both |  | |
| Home | Dismiss or work through Get started | GetStartedCard | Get started card | both |  | |
| Home | Remind the owner of missing tax details | NoTaxIdGroup | none found | gap: phone? | API /profiles/{id}/tax-identity/remind not called by the phone | |
| Home | Review late-to-pay clients | LateToPayCard | Late to pay card | both |  | |
| Home | Answer a feature prompt or empty-state guide | FeaturePromptBanner | feature_prompt_repository | both |  | |
| Home | Open notifications and act on one | Shell bell | Notifications screen | both |  | |
| Home | Dismiss a security alert | SecurityAlertNotice | security_alert_repository | both |  | |
| Home | See streak and milestones | none found | Streak badge, milestone celebration | gap: portal? | Not verified in the portal | |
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
| Owed and income | Settle several entries in a batch | Receivables selection | none | partial | Phone settles one client's entries at once; no multi-select across the list | |
| Owed and income | Settle and issue the document in one step | RecordPaymentDrawer | Record payment sheet | both |  | |
| Owed and income | Apply an existing payment or credit to an entry | ?applyPayment= | Row sheet > Apply | both |  | |
| Owed and income | Write off an entry; undo a write-off | ?writeOff=, Written-off list | Row sheet, Written off sheet | both |  | |
| Owed and income | Re-date an income or a payment | RedateDrawer | Row sheet > Change date | both |  | |
| Owed and income | Reverse a payment | Payment row | Row sheet > corrections | both |  | |
| Owed and income | Reduce or cancel an Owed with a reason | no UI found | Row sheet > corrections | gap: portal? | Server has /payments/{id}/correct; portal UI not found | |
| Owed and income | Filter and group receivables | P/receivables | List filter sheet | both |  | |
| Owed and income | Mark an entry Not for invoice / back to invoice | NotForInvoiceAction | Row sheet; To issue | both |  | |
| Owed and income | Move an income entry to another profile | MoveToProfileDrawer | none found for income | gap: phone? | Phone moves expenses and files Unsorted entries only | |
| Owed and income | Remind a client about money owed | RemindDrawer | Remind sheet (WhatsApp, mail, copy) | both |  | |
| Owed and income | Undo a reminder | Remind toast | Remind sheet | both |  | |
| Owed and income | Send reminders to several clients at once | BulkSendDrawer | Late to pay queue, one by one | partial | Phone has no multi-select send for reminders | |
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
| Payments and cheques | Hand a cheque over to a supplier | chequeHandOver | none found | gap: phone? |  | |
| Payments and cheques | Bundle several cheques under one receipt | bundleReceipt | /cheque-bundles called by phone repo | both? | No screen found; endpoint is called | |
| Payments and cheques | Record a cheque as a payment | useRecordAsPayment | What it pays sheet | both |  | |

## Customers

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Customers | List and search clients | P/clients | Customers pane | both |  | |
| Customers | Add a client | ?newClient | Client form | both |  | |
| Customers | Edit a client (details, contact, tax) | CustomerForm | Client > Details > Edit | both |  | |
| Customers | Look up a client business by number | AddClientView | Client form registry lookup | both |  | |
| Customers | View client detail (owed, payments, documents) | P/clients/$id | Client screen | both |  | |
| Customers | Add or pick a matter on a client | ClientMatters | Target picker (create matter) | partial? | Phone creates and picks; no matter list or archive on the client screen found | |
| Customers | Set a client's payment ways | CustomerPayMethods | Customer ways sheet | both |  | |
| Customers | Clear a client's payment ways | CustomerPayMethods | Customer ways sheet (reset) | both |  | |
| Customers | Set per-client reminders | CustomerReminders | Remind section | both? |  | |
| Customers | Set a client's documents preference | none found | Client Details tab | gap: portal? | Phone calls /documents-due client preference | |
| Customers | Make and download a client statement (PDF, sheet) | StatementDrawer | Send statement sheet | both |  | |
| Customers | Create, turn off or restore a live statement link | StatementLinkSection | Statement link section | both |  | |
| Customers | Export customers or suppliers to file | ExportListButton, P/profiles export | Your data > Export | both |  | |
| Customers | Import contacts from file | P/profiles import | Your data > Import | both |  | |
| Customers | Open a supplier's page | P/vendors/$id | none (supplier list in filter only) | gap: phone | Phone notes list it as missing | |
| Customers | Browse suppliers | Expenses supplier filter | Suppliers list | both |  | |
| Customers | Delete or merge customers and suppliers | none found | none found | both? | Neither surface; see Open questions | |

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
| Expenses | Add an allocation number to an expense | ExpenseAllocationNumberRow | Receipt review sheet | both? | Phone adds it in receipt review; plain expense edit not checked | |
| Expenses | Check an allocation number with the Tax Authority | AllocationCheckDrawer | Allocation check | both |  | |
| Expenses | Set expense VAT | ExpenseVatRow | VAT sheet | both |  | |
| Expenses | Set how an expense was paid (account, cheque) | PaidHowRow | Payment accounts in capture | both |  | |
| Expenses | Set withholding on an expense | WithholdingField | none found (phone withholds on payments received only) | gap: phone? |  | |
| Expenses | Move an expense to another profile | MoveExpenseDrawer | Move expense sheet | both |  | |
| Expenses | Approve or reject an expense in the approval queue | P/expenses/approve | none | gap: phone | Approver action; role stays the same on both (ADR-099) | |
| Expenses | Resubmit a rejected expense | none found | Row sheet > Resubmit | gap: portal? |  | |
| Expenses | Retry an unsent entry or receipt | none (portal has no unsent state) | Row sheet > Retry | exempt: hardware | Offline queue exists only on the phone | |
| Expenses | Filter by supplier and dates | SupplierDateFilters | Filter sheet | both |  | |
| Expenses | Create an expense group | ?newGroup | Group form sheet | both |  | |
| Expenses | Create, edit or delete an expense group | GroupDrawer | Group form sheet | both |  | |
| Expenses | Add expenses to a group | AddToGroupDrawer | Row sheet > Add to group | both |  | |
| Expenses | Leave an expense out of a group, end a group today | ExpenseGroupDetail | Group screen | both? | Portal side not checked row by row | |
| Expenses | Manage categories (create, rename, archive, restore) | CategoriesDrawer | Categories tab | both |  | |
| Expenses | Review suggested categories | CategoryReview | Category review | both |  | |
| Expenses | Create or edit a payment account (card, bank) | profile Accounts | payment_accounts_repository, no screen read | both? |  | |
| Expenses | Handle expenses without a receipt or document | ?withoutReceipt | Needs receipt | both |  | |
| Expenses | Attach a document to an expense | WaysToAttach | Attach expense sheet | both |  | |
| Expenses | Accept a vendor or client suggestion | suggestion engine | Review suggestion line | both |  | |

## Bills

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Bills | List bills we owe | Expenses ?view=bills | Bills screen | both |  | |
| Bills | Create a bill from scratch | ?newBill | none | gap: phone | Phone only makes a bill from an expense | |
| Bills | Edit a bill | BillEditPane | none | gap: phone |  | |
| Bills | Delete a bill | BillDrawer | none | gap: phone? |  | |
| Bills | Turn an expense or receipt into a bill | ReceiptBillForm | Make bill flow | both |  | |
| Bills | Pay a bill | BillPayPane | Bill payment sheet | both |  | |
| Bills | Pay a bill by cheque | BillPayPane | Bill cheque section | both |  | |
| Bills | Reverse a bill payment | BillPaymentRow | Bill sheet | both |  | |
| Bills | Create a supplier credit | BillCreditPane | Bill credit section | both? | Repo has create; screen not read | |
| Bills | Apply, keep or reverse a supplier credit | CreditLineRow | Credit actions | both |  | |
| Bills | Link a paper to a bill or expense; unlink | LinkToDrawer | Link-to sheet | both |  | |
| Bills | Set bill term days | none found | Settings bill term days | gap: portal? |  | |

## Receipts

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Receipts | Upload a receipt (files, camera, drop) | ReceiptUploader | Receipts tab, scanner | both |  | |
| Receipts | Review a receipt and file it | ReceiptReview | Receipt review sheet | both |  | |
| Receipts | Approve a receipt | ReceiptReview | /receipts/approve called | both |  | |
| Receipts | Delete a receipt | ReceiptCard | Receipt delete (undo) | both |  | |
| Receipts | Move a receipt to another profile | MoveReceiptDrawer | Move receipt sheet | both |  | |
| Receipts | Refile a receipt (income, expense, not a document) | ReceiptRefileMenu | Attach expense sheet, viewer menu | both? | Phone refiles to an expense; income and not-a-document not confirmed | |
| Receipts | Mark the document kind of a receipt | DocumentKindChip | none found | gap: phone? |  | |
| Receipts | Download a receipt or original email | ReceiptPreview | Receipt viewer, original email | both |  | |
| Receipts | Download all receipts as one zip | ReceiptsGallery | none found | gap: phone |  | |
| Receipts | Filter and sort receipts | ReceiptFilterBar | Receipts tab filters | both |  | |
| Receipts | Select several receipts and act on them | ReceiptSelectionBar | none found | gap: phone? |  | |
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
| Receipts | Confirm all reviewed rows at once | ReviewDrawer | To review > confirm all | both? |  | |
| Receipts | Apply a credit note from a review row | CreditNotePanel | Credit note sheet | both |  | |

## Statements

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Statements | Upload a bank or card statement | P/expenses/statements | Statement screen | both |  | |
| Statements | Review and edit a statement's rows and account | StatementPage | Statement screen | both |  | |
| Statements | Confirm a statement (rows to profiles) | StatementPage | Statement screen | both |  | |
| Statements | Save a statement schedule | StatementPage | none found | gap: phone? |  | |
| Statements | Undo a confirmed statement | StatementsArchive | Statement screen | both |  | |
| Statements | Delete a statement | StatementsArchive | none found | gap: phone? |  | |
| Statements | Open a statement's file or thumbnail | StatementsArchive | none found | gap: phone? |  | |
| Statements | Set a VAT-at-risk line to later, or add its document | VatAtRiskLine | VAT risk line and add sheet | both |  | |
| Statements | Move a statement to another profile | none found | Statement screen | gap: portal? |  | |

## Conversions

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Conversions | List currency conversions | P/conversions | Convert sheet, Exchange | both |  | |
| Conversions | Add a conversion | ?newConversion | Convert sheet | both |  | |
| Conversions | Edit or delete a conversion; view FX rates | ConversionDrawer | Convert sheet, FX rates sheet | both |  | |

## Documents and issuing

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Documents and issuing | List issued and received documents | P/documents | Issued documents | both |  | |
| Documents and issuing | Issue a document (invoice, receipt, quote, credit note, delivery note, payment request) | ?issueDocument | Issue wizard | both |  | |
| Documents and issuing | Preview a document before issuing | previewDocument | Issue screen preview | both |  | |
| Documents and issuing | Issue first, then match the payment | IssueFirstActions | To issue | both? |  | |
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
| Documents and issuing | Remove a quote acceptance | QuoteAcceptBlock | none found | gap: phone? |  | |
| Documents and issuing | Make a delivery note | DeliveryNoteBlock | Issue wizard (delivery note) | both |  | |
| Documents and issuing | Set the monthly delivery-note line | DeliveryNoteBlock | none found | gap: phone? |  | |
| Documents and issuing | Set a document to repeat | RepeatBlock | Repeat sheet | both |  | |
| Documents and issuing | Save lines for next time | SaveForNextSheet | After-issue sheet | both |  | |
| Documents and issuing | Override the exchange rate when issuing | RateOverridePopover | FX rate card | both |  | |
| Documents and issuing | Choose delivery method and consents | SendDocumentDrawer | Send sheet | both |  | |
| Documents and issuing | Link papers to an issued document | LinkedDocuments | Link-to sheet | both |  | |
| Documents and issuing | Record a payment from an issued document | RecordPaymentDrawer | Issued document > Record payment | both |  | |
| Documents and issuing | Enter an allocation number by hand when issuing | none found | Manual allocation card | gap: portal? |  | |
| Documents and issuing | Choose the bank transfer account that prints | PayMethodsDrawer | Transfer card | both |  | |
| Documents and issuing | Record what a client already paid on a credit note | CreditNotePanel | Paid-part card | both? |  | |
| Documents and issuing | Open the price list | P/price-list | Price list | both |  | |
| Documents and issuing | Add, edit, archive or restore a saved price item | PriceItemDrawer, PriceListPage | Price list | both |  | |
| Documents and issuing | Add document lines from the price list | PriceLinesCard | Price list picker | both |  | |
| Documents and issuing | Store and share business papers (replace, remove, link with expiry) | Papers section | Business papers | both |  | |

## Reports and VAT

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Reports and VAT | View period reports for a profile | P/reports | Reports | both |  | |
| Reports and VAT | Choose period, currency and scope | ReportControls | Reports period control | both |  | |
| Reports and VAT | View the withholding summary | WithholdingCard | Reports | both |  | |
| Reports and VAT | View the Glance across profiles | /reports | Reports (per profile) | both? | Phone cross-profile view not confirmed | |
| Reports and VAT | Download a period's data | PeriodDownloads | Period download | both |  | |
| Reports and VAT | Open and run a books check | P/check | Receipts > Check | both |  | |
| Reports and VAT | Apply, dismiss, restore or undo a finding | PairCard | Finding sheet | both |  | |
| Reports and VAT | Fix all findings and undo | BooksCheckBatchBanner | Books check screen | both |  | |
| Reports and VAT | Set the books-check window | BooksCheck | none (repo has setWindow, no screen) | gap: phone | ADR-497 addendum: the phone picker is owed | |
| Reports and VAT | Close a month | P/firm/close | none | gap: phone | ADR-099 firm-books plan | |
| Reports and VAT | Reopen a closed month | MonthClosePage | none | gap: phone |  | |
| Reports and VAT | View the VAT summary | P/firm/vat | none (VAT desk is for accountants) | gap: phone |  | |
| Reports and VAT | Mark a VAT period done | VatPeriodGroup | VAT desk | both |  | |
| Reports and VAT | Download the uniform file of a period | UniformFileExport | none | gap: phone |  | |

## Profile settings

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Profile settings | Create a profile (type) and preview a type change | ProfileCreateDrawer, ProfileEditForm | Profile new, Profile details | both |  | |
| Profile settings | Switch the current profile | ProfileChip | Profile chip | both |  | |
| Profile settings | Manage and hide profiles (hide Personal) | ?manageProfiles | Hide Personal switch | both |  | |
| Profile settings | Set the default profile | server default (MUT-2120) | Account > Ways | both? |  | |
| Profile settings | Edit profile details (name, logo, currency, type) | P/profiles/$id | Profile > Details | both |  | |
| Profile settings | Edit business details and tax identity | BusinessDetailsDrawer | Business details | both |  | |
| Profile settings | Choose a business type | BusinessTypeChoice | Business type choice | both |  | |
| Profile settings | Choose where logging starts | WhereLoggingStartsDialog | Where logging starts sheet | both |  | |
| Profile settings | Edit, remove or share a business paper (link, stop link) | Papers section, PaperShareDrawer | Business papers | both |  | |
| Profile settings | Edit the logo | BrandSection | Invoicing setup (logo) | both |  | |
| Profile settings | Edit letterhead, signature and stamp | BrandSection, LetterheadDesign | Letterhead preview only | partial | Phone has logo, page and font; no signature or stamp (/issuer/signature, /issuer/stamp not called) | |
| Profile settings | Edit page layout and font | PageLayoutDrawer | Page and font screen | both |  | |
| Profile settings | Set payment ways shown on documents | PayMethodsDrawer | Business ways sheet | both |  | |
| Profile settings | Set up invoicing (steps, defaults, language, VAT) | InvoicingSetupPage | Invoicing setup | both |  | |
| Profile settings | Set document types and starting numbers | DocumentTypesSection | Document types, starting number | both |  | |
| Profile settings | Answer the numbering question | InvoicingSteps | Invoicing setup | both |  | |
| Profile settings | Mark that I issue elsewhere | IssuesElsewhereSection | Issues elsewhere switch | both |  | |
| Profile settings | Connect or disconnect Tax Authority allocation | InvoicingSetupPage | none ("Connect in the portal") | gap: phone | Not hardware; a browser hand-off may serve (open question) | |
| Profile settings | Send the uniform file and refresh its status | UniformFileSend | none | gap: phone |  | |
| Profile settings | Choose active businesses over the plan cap | PickActiveBusinessDialog | Pick active business | both |  | |
| Profile settings | Manage Malafat firm members | MalafatMembersSection | none | gap: phone |  | |
| Profile settings | Choose a profile's accounting export card map | none in portal UI | none | both? | Server routes exist; no UI on either (open question) | |

## Sharing and owners

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Sharing and owners | Invite a co-owner | ProfileOwnersSection | Profile > Owners | both |  | |
| Sharing and owners | End an invite, remove a co-owner, leave, hand over; accept or decline an owner invite or hand-over | ProfileOwnersSection, /owner-invite | Profile > Owners, Owner invite accept | both |  | |
| Sharing and owners | Ask a co-owner to add someone | none found | Owners "Ask to add" | gap: portal? |  | |
| Sharing and owners | Invite an accountant | InviteAccountantDrawer | Accountant > Invite | both |  | |
| Sharing and owners | Change an accountant's write access | AccountantsColumn | Accountant access | both |  | |
| Sharing and owners | Revoke an accountant | AccountantsColumn | Accountant access | both |  | |
| Sharing and owners | Create a read-only share link | NewShareLinkDrawer | Share link create flow | both |  | |
| Sharing and owners | Revoke a share link | LinksColumn | Links tab | both |  | |
| Sharing and owners | Download a period for the accountant | DownloadPeriodRow | Period download | both |  | |
| Sharing and owners | Accept an accountant invite | /accountant-invite | Accountant invite accept | both |  | |
| Sharing and owners | Join with a code | /join/$code | Join firm sheet (invitation only) | gap: phone? |  | |

## Firm

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Firm | Invite a firm member | P/firm InviteDrawer | none | gap: phone |  | |
| Firm | Resend or revoke a firm invite | MemberRow | none | gap: phone |  | |
| Firm | Change a member's role | MemberRow | none | gap: phone |  | |
| Firm | Remove a member | MemberRow | none | gap: phone |  | |
| Firm | Accept, decline or redeem a firm invitation | /firm-invite | Join firm sheet | both |  | |
| Firm | Set a firm approval rule | MembersPage | none | gap: phone |  | |

## Employees

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Employees | List employees | P/profiles/$id/employees | Employees screen | both |  | |
| Employees | Add or edit an employee and salary | EmployeeDrawer, SalaryStep | Employee form | both |  | |
| Employees | Invite an employee to Form 101; revoke the invitation | Form101Part | Form 101 invite | both |  | |
| Employees | Review, accept or reject a submitted Form 101 | Form101ReviewDrawer | Form 101 review | both |  | |
| Employees | Upload a signed Form 101 | Form101ReviewDrawer | "Sign from a computer" | gap: phone |  | |
| Employees | Download a Form 101 PDF or archive | Form101Waiting | form101_repository pdf, no screen | both? |  | |
| Employees | Upload an employee document; set its status | EmployeeDocuments | Employee > Documents | both |  | |
| Employees | Create or revoke an employee upload link | EmployeeDocuments | payroll createLink, revokeLink | both? |  | |
| Employees | Upload a payslip and read it | EmployeePayslips | none (list and download only) | gap: phone |  | |
| Employees | Link a payslip to a salary expense | EmployeePayslips | none | gap: phone | ADR-628: owed | |
| Employees | Withdraw a payslip | EmployeePayslips | none | gap: phone |  | |
| Employees | View and download a payslip | EmployeePayslips | Employee > Payslips | both |  | |

## Account and security

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Account and security | Change password | ChangePasswordDrawer | Change password | both |  | |
| Account and security | Add, rename or remove a passkey | PasskeysDrawer | Passkeys | both |  | |
| Account and security | Set the passkey prompt preference | PasskeySuggestion | Passkey suggestion | both |  | |
| Account and security | Turn two-step on, confirm, renew recovery codes | TwoFactorDrawer | Two-step screen | both |  | |
| Account and security | Turn two-step on or off; renew recovery codes | TwoFactorDrawer | Two-step screen | both |  | |
| Account and security | Answer a two-step challenge when issuing | TwoFactorIssuingPrompt | /me/two-factor/challenge called | both? |  | |
| Account and security | Set my phone number | PhoneDrawer | Phone sheet | both |  | |
| Account and security | Connect Claude (agent access) | ConnectClaudeDrawer | none | gap: phone |  | |
| Account and security | Revoke a connected app | ConnectedAppsDrawer | Connected apps | both |  | |
| Account and security | Approve or deny an app connection | /connect/approve | none | gap: phone? | Consent page may open in the phone browser; no app screen | |
| Account and security | Link or use Malafat sign-in | /malafat | Malafat section | both |  | |
| Account and security | Change language | Settings language | Language control | both |  | |
| Account and security | Change timezone | TimezoneChoice | Profile details | both |  | |
| Account and security | Set Malafat suggestions | Settings | malafat_suggestions_repository | both? |  | |
| Account and security | Set phone reminders and push kinds | PhoneRemindersGroup | Notifications settings | both |  | |
| Account and security | Set email preferences | MailPrefsGroup | Mail prefs group | both |  | |
| Account and security | Mute accountant messages | AccountantMessageMutes | Conversation thread, mutes | both |  | |
| Account and security | Set the daily check-in | DailyCheckinGroup | Reminders settings | both |  | |
| Account and security | Turn usage analytics on or off | UsageSwitchRow | Account > Privacy | both |  | |
| Account and security | Answer a consent ask | ConsentAsk | consent_repository | both? |  | |
| Account and security | Download my data | HostedYourDataDrawer | Opens the web | partial | Phone hands off to the web | |
| Account and security | Restore my data from a file | HostedYourDataDrawer | none | gap: phone |  | |
| Account and security | Download the phone apps | AppDownloadRows | none | exempt: hardware | Link to the store apps; meaningless on the phone itself | |
| Account and security | Accept updated terms | /terms-update | Terms update screen | both |  | |
| Account and security | Sign out | Settings End | Account > End | both |  | |
| Account and security | Close account | ?closeAccount | Close account screen | both |  | |
| Account and security | Keep the account (undo closure) | AccountClosingPage | Account closing screen | both |  | |
| Account and security | Turn app lock on or off | none | App lock tile | exempt: hardware | Biometrics | |
| Account and security | Unlock the app | none | Lock screen | exempt: hardware | Biometrics | |
| Account and security | Turn on push for desk alerts | none | Push ask | exempt: hardware |  | |
| Account and security | Update the app | none | Update nudge, force update | exempt: hardware |  | |
| Account and security | Manage shortcuts (edit, reorder, remove) | none | Shortcuts screen | gap: portal? | Phone shortcut chips for saved entries | |
| Account and security | Set what the app opens on | none | Account > Ways | gap: portal? |  | |
| Account and security | Open privacy policy and terms | footer links | Account > About | both |  | |

## Auth and onboarding

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Auth and onboarding | Sign in with password | /sign-in | Sign-in screen | both |  | |
| Auth and onboarding | Sign in with an email code | /sign-in | Email code step | both |  | |
| Auth and onboarding | Sign in with a passkey | /sign-in | Sign-in screen | both |  | |
| Auth and onboarding | Sign in with Barmajiyat identity | /sign-in (ADR-721) | none (no /auth/identity call) | gap: phone | BAR-58, BAR-59 | |
| Auth and onboarding | Sign in with Malafat | /malafat | Malafat widgets | both |  | |
| Auth and onboarding | Complete two-step sign-in | /sign-in | Two-step step | both |  | |
| Auth and onboarding | Sign up | /signup | Opens the web | gap: phone |  | |
| Auth and onboarding | Choose a plan at sign-up | /choose-plan | none | exempt: store | ADR-181 | |
| Auth and onboarding | Choose Private or Business | /start | /welcome | both |  | |
| Auth and onboarding | Set up the first business | /start/$step | Business setup flow | both |  | |
| Auth and onboarding | Set up with a setup link or claim code | /setup | none | gap: phone? |  | |
| Auth and onboarding | Recover an account | /recover | Opens the web | gap: phone |  | |
| Auth and onboarding | Create an account as a partner invitee | /accountant-invite signup | Partner create view | both? |  | |
| Auth and onboarding | Carry data over from signed-out use | /carry-over | none | gap: phone? | Signed-out mode exists on the portal only | |
| Auth and onboarding | Take the private tour | none | Private tour | gap: portal? |  | |

## Billing

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Billing | View plan, status, trial and usage | ?billing | Billing screen | both |  | |
| Billing | Subscribe, change, pause, cancel, pay or retry a plan; solo trial | BillingDrawer, BillingPlanPicker, BillingCancelFlow | Opens the web, shows state only | exempt: store | ADR-181, ADR-330: the phone never takes payment or shows offers | |
| Billing | Choose or keep the Starter plan after a pilot | StarterPlan | Pilot Starter sheet | both |  | |
| Billing | Accept an over-cap gift | BillingDrawer | Over-cap gift sheet | both |  | |
| Billing | See the pilot welcome or recap | PilotWelcomeDrawer | Pilot sheets | both |  | |

## Support and messages

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Support and messages | Ask for help | ?ask | Help > Ask sheet | both |  | |
| Support and messages | Reply in a support thread | ?thread | Support thread | both |  | |
| Support and messages | View my questions | YourQuestions | Help | both |  | |
| Support and messages | Accept a support call offer | CallOffer | none found | gap: phone? |  | |
| Support and messages | Open a guide | ?guide | Help guides | both |  | |
| Support and messages | Open feature help | ?help | Help | both |  | |
| Support and messages | Browse accountant conversations | ?talks | Messages screen | both |  | |
| Support and messages | Open and reply in a conversation | ?talk | Conversation thread | both |  | |
| Support and messages | Attach a file or document to a message | AttachMenu | Attach sheet | both |  | |
| Support and messages | Mute or block a conversation | AccountantMessageMutes | Thread menu | both? | Block not confirmed in the portal | |
| Support and messages | Start a conversation as the owner | ?talk | Conversation start | both? |  | |

## Accountant desk

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Accountant desk | List client books | /client-books | Client books | both |  | |
| Accountant desk | Add a customer of the office | AddCustomerDrawer | Desk customers | both |  | |
| Accountant desk | Edit a customer of the office | EditCustomerDrawer | none | gap: phone? |  | |
| Accountant desk | Resend a customer link, change email, extend trial | CustomerDrawer | Resend link, copy code | partial | Phone has link and code; no email change or trial | |
| Accountant desk | Send an invite to a client | SendInviteDrawer | none | gap: phone |  | |
| Accountant desk | View, cancel, resend invites and requests | InvitesTab | none | gap: phone |  | |
| Accountant desk | Set up the office | OfficeSetupDrawer | none | gap: phone |  | |
| Accountant desk | Assign or reassign an account manager | ManagerPicker | none | gap: phone |  | |
| Accountant desk | Set client numbering | ClientNumbers | Desk numbering | both |  | |
| Accountant desk | Open a client's book | /client-books/$id | Client book screen | both |  | |
| Accountant desk | Add income or an expense in a client's book | ClientBookPage | Client record sheet | both |  | |
| Accountant desk | View an entry's details and receipts | ClientDocumentsGallery | Client entry sheet | both |  | |
| Accountant desk | Edit a client's business details | ClientDetailsPage | Client details | both |  | |
| Accountant desk | Run a client's books check | /client-books/$id/check | none found | gap: phone? |  | |
| Accountant desk | Set a client's fee and add a charge | FeeDrawer | none | gap: phone |  | |
| Accountant desk | Set a client's VAT period | VatPeriodDrawer | VAT desk | both |  | |
| Accountant desk | Mark a client's VAT period done or reviewed | VatBadge | VAT client card | both |  | |
| Accountant desk | Ask a client for missing VAT documents | VatBadge | VAT client card | both? |  | |
| Accountant desk | Set a client's contact phone | ClientContactDrawer | Phone sheet | both |  | |
| Accountant desk | Link a desk customer to a client book | ClientDrawer | none | gap: phone? |  | |
| Accountant desk | View a client's holds, payables, balance | ClientHolds | Client book summary | partial? |  | |
| Accountant desk | Stop reading a client's books | ClientDrawer | Client More sheet | both |  | |
| Accountant desk | Download a client's period | DownloadPeriodRow | Client More sheet | both |  | |
| Accountant desk | Send a templated message to clients | Messages tab | none | gap: phone |  | |
| Accountant desk | Preview, test, cancel or retry a message send | Messages tab | none | gap: phone |  | |
| Accountant desk | Create, edit or archive a message template | Messages tab | none | gap: phone |  | |
| Accountant desk | Copy a message starter | Messages tab | none | gap: phone |  | |
| Accountant desk | Send an accountant request to an owner | ClientBookCustomers | none | gap: phone |  | |
| Accountant desk | Manage the partner link and QR | PartnerTab | none | gap: phone |  | |
| Accountant desk | Accept partner terms | PartnerTermsCard | none | gap: phone |  | |
| Accountant desk | Take a client's card | TakeCardPane | Opens the web desk | exempt: store | Payment | |
| Accountant desk | Mute client messages | AccountantMessageMutes | Thread menu | both |  | |
| Accountant desk | Approve a client's expense or month close | /firm/close | none | gap: phone |  | |
| Accountant desk | Call or email a client | none | Client details | gap: portal? | mailto and tel links | |

## Public links

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Public links | View or unlock a shared book, statement, quote or business paper link (public page) | /share, /s, /q, /bp | Phone browser | both | Public page, no sign-in; opens in any browser (open question 7) | |
| Public links | Use an upload link, fill Form 101, turn off mail, verify a sender, check a device (public pages) | /u, /101, /mail-off, /verify-sender, /device-check | Phone browser | both | Public pages; open in any browser | |

## Operator

| Area | Action | Portal (route/drawer) | Phone (screen) | Status | Notes | Ticket |
|---|---|---|---|---|---|---|
| Operator | Operator tools (signups, accounts, partners, support, product news, moments, usage) | /operator/* | none | exempt: role | Staff only | |

## Open questions

1. **Tax Authority connection on the phone** (Profile settings): the connect step is an OAuth redirect. It is not hardware, so it is marked a gap; a hand-off to the phone's browser may be enough. Decide whether it counts as "security: ceremony on one surface".
2. **Delete or merge customers and suppliers:** neither surface has it (the phone notes say so; no portal UI found). Marked `both?` as "absent on both"; say whether it is wanted.
3. **Accounting export (card map, missing items)** has server routes (`/profiles/{id}/accounting-export/*`) and no UI found on either surface. Not listed as an action until a UI exists.
4. **Accountant fees, agreements, retainers, fee proposals** have server routes; the portal has the Fees tab only. Not verified whether the portal UI covers agreements; rows may be missing.
5. **Phone-only actions marked `gap: portal?`** (streak and milestones, resubmit a rejected expense, reduce or cancel an Owed, client documents preference, shortcuts, "app opens on", bill term days, manual allocation number, ask a co-owner to add someone, move a statement, private tour, call or email a client): the portal may reach them another way. Needs a portal pass.
6. **Signed-out local mode and carry-over:** a portal-only mode (ADR-097, ADR-100). Marked `gap: phone?`; the phone's offline queue is the nearest thing. Decide whether the phone needs a signed-out mode or whether sign-up on the phone closes it.
7. **Public pages** (share, statement, quote, paper, upload, Form 101, mail-off) are marked `both` because they open in the phone's browser. If the rule needs an in-app screen, they become gaps.
8. **Billing rows:** marked `exempt: store`. "View plan, status and usage" stays `both`; check the phone also shows the pending-change and pause states the portal shows.
9. **Rows with `?`** were matched by repository or endpoint name only (cheque bundles, payment accounts, supplier credit create, Form 101 PDF, employee upload link, Malafat suggestions, consent ask, two-step at issuing, Glance, refile kinds). Screens not read.
10. **Row granularity:** the portal list was merged to action level; a few clusters (Home groups, firm and desk actions) may need splitting when tickets are filed.
