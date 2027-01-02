import type { components, paths } from './schema';
import { setServerCurrencies } from '../format/currencies';
import { recordRequestId } from '../support/requestIds';
import type { ServerErrorCode } from './serverErrorCodes';
import type { Language } from '../../lib/i18n/types';

/**
 * The portal's only door to data (hosted-portal.md §7.1): same-origin `fetch`
 * with the session cookie, typed by `schema.d.ts` (generated from the server's
 * OpenAPI document; `npm run hosted:types:check` fails on drift). The active
 * hosted profile travels as `X-Mutaba3a-Profile`; the identity routes carry none.
 */

export type Schemas = components['schemas'];
export type Me = Schemas['Me'];
/** MUT-2630 / MUT-2634: Billing by business, and its packs. */
export type BusinessBill = Schemas['BusinessBill'];
export type BusinessPack = Schemas['BusinessPack'];
export type BusinessPackName = BusinessPack['pack'];
export type BusinessPackPreview = Schemas['BusinessPackPreview'];
/** MUT-1115: one consent as /v1/me carries it: the version, the person's answer, and whether to ask now. */
export type ConsentState = Schemas['ConsentState'];
/** MUT-1075 (epic MUT-1067): receipts by email. */
export type ReceiptEmail = Schemas['ReceiptEmail'];
export type ReceiptEmailSender = Schemas['ReceiptEmailSender'];
export type ReceiptEmailArrival = Schemas['ReceiptEmailArrival'];
/** MUT-1415 (epic MUT-1401, ADR-493): cheques received and paid with. */
export type Cheque = Schemas['Cheque'];
export type ChequeRow = Schemas['ChequeRow'];
export type ChequeRead = Schemas['ChequeReadResponse'];
export type ChequeInput = Schemas['ChequeInput'];
export type ChequeBundleRequest = Schemas['ChequeBundleRequest'];
export type ChequeBundleResponse = Schemas['ChequeBundleResponse'];
export type ChequeChange = Schemas['ChequeChangeResponse'];
export type ChequeDirection = Schemas['ChequeDirection'];
/** MUT-1483: a cheque that arrived by email and waits To confirm, what the person edits on confirm, and what confirming did. */
export type ChequeIntake = Schemas['ChequeIntake'];
export type ConfirmChequeIntakeRequest = Schemas['ConfirmChequeIntakeRequest'];
export type ChequeIntakeOutcome = Schemas['ChequeIntakeOutcome'];
export type ChequeReturnReasons = Schemas['ChequeReturnReasons'];
/** MUT-2057 (MUT-2216): what a bounce records of the return; the whole body is optional. */
export type BounceChequeRequest = Schemas['BounceChequeRequest'];
/** MUT-2009 (MUT-2222): customers and suppliers imported from a CSV or Excel file. */
/** MUT-2551. */
export type SupplierOverviewItem = Schemas['SupplierOverviewItem'];
export type ContactImportKind = Schemas['ContactImportKind'];
export type ContactImportField = NonNullable<Schemas['ContactImportField']>;
export type ContactImportMapping = Partial<Record<ContactImportField, number>>;
export type ContactImportCreated = Schemas['ContactImportCreated'];
export type ContactImportPreview = Schemas['ContactImportPreview'];
export type ContactImportOutcome = ContactImportPreview['rows'][number]['outcome'];
export type ContactImportDecision = NonNullable<Schemas['ContactImportCommitRequest']['decisions']>[string];
export type ContactImportResult = Schemas['ContactImportResult'];
/** MUT-2211 (MUT-2222): a list exported as CSV or Excel. */
export type ListExportRequest = Schemas['ListExportRequest'];
export type ListExportStarted = Schemas['ListExportStarted'];
export type ChequeAction = 'deposit' | 'undo-deposit' | 'clear' | 'undo-clear' | 'bounce' | 'undo-bounce' | 'return' | 'undo-return';
/** MUT-2274/2277: ways to pay. */
export type PayMethod = Schemas['PayMethod'];
export type PayMethodList = Schemas['PayMethodList'];
export type PayMethodInput = Schemas['PayMethodInput'];
export type CustomerPayMethods = Schemas['CustomerPayMethods'];

/** MUT-2006/2212 (epic MUT-2005): payment reminders to a customer. */
export type ReminderDraft = Schemas['CustomerReminderDraft'];
export type ReminderDraftRequest = Schemas['CustomerReminderDraftRequest'];
export type ReminderRecordRequest = Schemas['CustomerReminderRecordRequest'];
export type ReminderRecorded = Schemas['CustomerReminderRecorded'];
export type ReminderHistory = Schemas['CustomerReminderHistory'];
/** MUT-2322/2323/2333/2338 (epic MUT-2321): Collections. */
export type CustomerCollections = Schemas['CustomerCollections'];
export type CollectionCurrency = CustomerCollections['currencies'][number];
export type CollectionSequence = NonNullable<Schemas['CollectionSequence']>;
export type CollectionStage = Schemas['CollectionStage'];
export type CollectionLevel = Schemas['CollectionLevel'];
export type CollectionPolicy = Schemas['CollectionPolicy'];
export type PutCollectionPolicyRequest = Schemas['PutCollectionPolicyRequest'];
export type CollectionListItem = Schemas['CollectionListItem'];
export type CollectionFile = Schemas['CollectionFile'];
export type CollectionEvidence = Schemas['CollectionFileEvidence'];
export type CollectionEvidenceKind = CollectionEvidence['kind'];
export type PauseCollectionRequest = Schemas['PauseCollectionRequest'];
export type ContactAttemptRequest = Schemas['ContactAttemptRequest'];
export type HomeCard = Schemas['HomeCard'];
export type HomeCollectionStep = Schemas['HomeCollectionStep'];
/** MUT-980/981 (epic MUT-977): accountant messages. */
export type MessageTemplate = Schemas['MessageTemplate'];
export type MessageStarter = Schemas['MessageStarter'];
export type MessageBodies = Schemas['MessageBodies'];
export type MessageVariable = Schemas['PreviewMessageResponse']['missing'][number];
export type MessageLocale = Schemas['PreviewMessageResponse']['locale'];
export type MessageFilter = Schemas['MessageFilter'];
export type MessageContent = Schemas['MessageContent'];
export type MessageRecipients = Schemas['MessageRecipients'];
export type MessageRecipient = Schemas['MessageRecipient'];
export type MessageSend = Schemas['MessageSend'];
export type MessageSendDetail = Schemas['MessageSendDetail'];
export type MessageDelivery = Schemas['MessageDelivery'];
export type CreateMessageSendRequest = Schemas['CreateMessageSendRequest'];
export type MessageMute = Schemas['MessageMute'];
export type VerifyReceiptEmailSenderResponse = Schemas['VerifyReceiptEmailSenderResponse'];
/** MUT-324: Me.terms is null where no terms apply (signed out); the generated type must keep that null, or callers lose the check. */
export type MeTermsMayBeNull = AssertTrue<null extends Me['terms'] ? true : false>;
type AssertTrue<T extends true> = T;
export type HostedProfile = Schemas['HostedProfile'];
/** MUT-448: one cross-profile read for the Reports Glance (MUT-447, ADR-204). */
export type Verdict = Schemas['Verdict'];
/** MUT-115: one of the person's passkeys. */
export type Passkey = Schemas['Passkey'];
export type RemoveProfileOwnerResponse = Schemas['RemoveProfileOwnerResponse'];
export type ProfileOwner = Schemas['ProfileOwner'];
/** MUT-995 (epic MUT-989, ADR-395/396): payroll. One shape through both doors (the owner's and the accountant's). */
export type EmployeeSummary = Schemas['EmployeeSummary'];
export type Employee = Schemas['Employee'];
export type PayrollChecklistItem = Schemas['PayrollChecklistItem'];
export type EmployeeDocumentStatus = Schemas['EmployeeDocumentStatus'];
export type ChecklistGroup = Schemas['ChecklistGroup'];
export type CreateEmployeeRequest = Schemas['CreateEmployeeRequest'];
export type UpdateEmployeeRequest = Schemas['UpdateEmployeeRequest'];
export type Payslip = Schemas['Payslip'];
export type PayslipReading = Schemas['PayslipReading'];
export type PayrollDownload = Schemas['PayrollDownload'];
export type PayrollMonthStatus = Schemas['PayrollMonthStatus'];
export type BusinessPapers = Schemas['BusinessPapers'];
/** A fixed kind's row, or (MUT-2400) a custom type's: the same shape, `name` besides. */
export type BusinessPaperRow = BusinessPapers['items'][number] | NonNullable<BusinessPapers['custom']>[number];
export type BusinessPaperKind = BusinessPaperRow['kind'];
export type BusinessPaperVersion = NonNullable<Schemas['BusinessPaperVersion']>;
export type BusinessPaperLink = Schemas['BusinessPaperAnyLink'];
export type BusinessPaperLinks = { items: BusinessPaperLink[]; custom?: BusinessPaperLink[] };
export type BusinessPaperTypes = Schemas['BusinessPaperTypes'];
export type BusinessPaperTypeRequest = Schemas['BusinessPaperTypeRequest'];
export type BusinessPaperUpload = Schemas['BusinessPaperUpload'];
export type BusinessPaperUploadRequest = Schemas['BusinessPaperUploadRequest'];
export type BusinessPaperPutRequest = Schemas['BusinessPaperPutRequest'];
export type BusinessPaperPatchRequest = Schemas['BusinessPaperPatchRequest'];
export type UploadLinkCreated = Schemas['UploadLinkCreated'];
export type UploadLinkCheck = Schemas['UploadLinkCheck'];
/** MUT-1850 (server MUT-2398): what an accountant's office asks a client for. */
export type DocumentRequest = Schemas['DocumentRequest'];
export type RequestedDocument = Schemas['RequestedDocument'];
export type DocumentRequestSummary = Schemas['DocumentRequestSummary'];
export type DocumentRequestOptions = Schemas['DocumentRequestOptions'];
/** MUT-2591: the office's Makhzan requests this month. */
export type DocumentRequestUsage = Schemas['DocumentRequestUsage'];
export type NewDocumentRequest = Schemas['NewDocumentRequest'];
export type DocumentRequestLink = Schemas['DocumentRequestLink'];
export type ClientDocumentRequestCounts = Schemas['ClientDocumentRequestCounts']['clients'][number];
export type AddedAllToPapers = Schemas['AllAddedToPapers'];
const requestsOf = (profileId: string, requestId?: string) => `/v1/clients/${encodeURIComponent(profileId)}/document-requests${requestId ? `/${encodeURIComponent(requestId)}` : ''}`;
const requestedDocument = (profileId: string, requestId: string, documentId: string) => `${requestsOf(profileId, requestId)}/documents/${encodeURIComponent(documentId)}`;
/** Which door a payroll call goes through: the owner's profile route, or an accountant's client route (ADR-395). */
export interface PayrollDoor {
  kind: 'profile' | 'client';
  profileId: string;
}
/**
 * MUT-1288 (epic MUT-1277, ADR-564 d7): which door a ledger call goes through: an accountant's client route, or the firm's
 * Bookkeeper on the open profile. Owners have neither.
 */
export interface LedgerDoor {
  kind: 'client' | 'profile';
  profileId: string;
}
const ledgerPath = (door: LedgerDoor, path: string) => (door.kind === 'client' ? `/v1/clients/${encodeURIComponent(door.profileId)}/ledger${path}` : `/v1/ledger${path}`);
/** The Bookkeeper's door reads the selected profile; the accountant's names the client in the path. */
const ledgerOn = (door: LedgerDoor) => (door.kind === 'profile' ? { profileId: door.profileId } : {});
export interface LedgerReportQuery extends Record<string, string | undefined> {
  from: string;
  to: string;
  basis?: 'cash';
}
export type LedgerReportName = 'trial-balance' | 'account-card' | 'profit-and-loss' | 'balance-sheet';
export type LedgerBooksState = Schemas['LedgerBooksState'];
export type LedgerAccount = Schemas['LedgerAccount'];
export type LedgerMapping = Schemas['LedgerMapping'];
export type LedgerTrialBalance = Schemas['LedgerTrialBalance'];
export type LedgerProfitAndLoss = Schemas['LedgerProfitAndLoss'];
export type LedgerBalanceSheet = Schemas['LedgerBalanceSheet'];
export type LedgerAccountCard = Schemas['LedgerAccountCard'];
export type LedgerEntry = Schemas['LedgerEntry'];
export type LedgerEntrySummary = Schemas['LedgerEntrySummary'];
export type LedgerManualEntry = Schemas['LedgerManualEntry'];
export type LedgerHeldEvent = Schemas['LedgerHeldEvent'];
export type LedgerYears = Schemas['LedgerYears'];
const payrollBase = (door: PayrollDoor) => `/v1/${door.kind === 'profile' ? 'profiles' : 'clients'}/${encodeURIComponent(door.profileId)}/payroll`;
const employeePath = (door: PayrollDoor, employeeId: string) => `${payrollBase(door)}/employees/${encodeURIComponent(employeeId)}`;
export interface PayrollFileBody {
  filename: string;
  mimeType: Schemas['StartPayrollUploadRequest']['mimeType'];
  sizeBytes: number;
}
/** MUT-562 (MUT-559/575's routes): a client book an accountant reads, as /v1/me and GET /v1/clients list it. */
export type AccountantClient = Schemas['AccountantClient'];
export type AccountantClientWithStats = Schemas['AccountantClientWithStats'];
export type AccountantInviteCheck = Schemas['AccountantInviteCheck'];
export type AccountantInviteSignupRequest = Schemas['AccountantInviteSignupRequest'];
export type AccountantInviteSignup = Schemas['AccountantInviteSignup'];
/** MUT-1099 (MUT-1098/834's routes): co-owner invites and handover. */
export type OwnerInvite = Schemas['OwnerInvite'];
export type OwnerInviteCheck = Schemas['OwnerInviteCheck'];
export type OwnerInviteAccepted = Schemas['OwnerInviteAccepted'];
export type OwnerInviteSignupRequest = Schemas['OwnerInviteSignupRequest'];
export type OwnerInviteSignup = Schemas['OwnerInviteSignup'];
export type HandoverOffer = Schemas['HandoverOffer'];
export type HandoverAnswer = Schemas['HandoverAnswer'];
/** MUT-562 (MUT-575): one row of a profile's money-date feed (GET /v1/profile-entries), the /v1/entries shape. */
export type Entry = Schemas['Entry'];
export type EntryPage = Schemas['EntryPage'];
/** MUT-562 (MUT-560's visitor routes): what a share link's page reads. */
export type ShareLinkUnlock = Schemas['ShareLinkUnlock'];
export type ShareLinkEntry = Schemas['ShareLinkEntry'];
export type ShareLinkEntryPage = Schemas['ShareLinkEntryPage'];
export type ShareLinkSummary = Schemas['ShareLinkSummary'];
export type ShareLinkReceiptList = Schemas['ShareLinkReceiptList'];
export type ShareLinkEntriesRequest = Schemas['ShareLinkEntriesRequest'];
/** MUT-562 (MUT-314's routes): a period download's ticket, minted per file, posted to the stream by a form. */
export type PeriodDownloadTicket = Schemas['PeriodDownloadTicket'];
/** The downloads the portal mints: the report and the Documents zip (MUT-1173; the receipts-only zip is no longer offered). */
export type PeriodDownloadType = Exclude<PeriodDownloadTicket['type'], 'vat-detailed'>;
/** MUT-1173 (MUT-1640): the Documents zip prepared in the background: `preparing` (with `progress` once a batch is done), `ready` (with a 15-minute link) or `failed`. */
export type DocumentsZipJob = Schemas['DocumentsZipJob'];
/** MUT-1323: a profile's downloads: the period's files, and the detailed VAT report (PCN874) of one VAT period (never a link's). */
export type ProfileDownloadType = PeriodDownloadType | 'vat-detailed';
/** MUT-1323: the latest ended VAT period whose detailed VAT report may be downloaded (period status, the desk). */
export type VatDetailedPeriod = Schemas['VatDetailedPeriod'];
/**
 * MUT-562 (MUT-565's contract, ADR-251, not merged here yet): read defensively, so every Accountant-plan surface shows
 * only when the server sends these fields. They become generated types when MUT-565 merges.
 */
export interface AccountantPlanState {
  state: 'NONE' | 'ACTIVE' | 'GRACE' | 'LAPSED';
  source: 'OPERATOR' | 'STRIPE' | null;
  until: string | null;
  cancelAtPeriodEnd: boolean;
}
export interface ClientBooksSummary {
  count: number;
  freeLimit: number;
  cap: number | null;
  readable: number;
  plan: AccountantPlanState;
}
export interface AccountantPlanBilling extends AccountantPlanState {
  interval: 'month' | 'year' | null;
  currency: string | null;
  catalog: { ILS: { month: number } | null; USD: { month: number } | null };
}
/** `/v1/me` as MUT-565 extends it. */
export type MeWithClientBooks = Me & { clientBooks?: ClientBooksSummary };
/** A client row as MUT-565 extends it. */
export type ClientRowWithPlan = { needsPlan?: boolean };
/** MUT-561 (MUT-559's routes): an accountant invited to, or reading, one of the owner's profiles. */
export type AccountantGrant = Schemas['AccountantGrant'];
export type AccountantGrantList = Schemas['AccountantGrantList'];
export type InviteAccountantRequest = Schemas['InviteAccountantRequest'];
/** MUT-2002 (MUT-1425, ADR-626): the desk's Invites list (both directions) and the requests a client receives. */
export type AccountantInviteRow = Schemas['AccountantInviteRow'];
export type AccountantInviteList = Schemas['AccountantInviteList'];
export type ReceivedAccountantRequest = Schemas['ReceivedAccountantRequest'];
export type AcceptedAccountantRequest = Schemas['AcceptedAccountantRequest'];
/** MUT-561 (MUT-560's routes): the owner's share links on one profile. */
export type ShareLink = Schemas['ShareLink'];
export type ShareLinkList = Schemas['ShareLinkList'];
export type ShareLinkCreated = Schemas['ShareLinkCreated'];
export type ShareLinkPeriod = Schemas['ShareLinkPeriod'];
export type CreateShareLinkRequest = Schemas['CreateShareLinkRequest'];
export type MalafatSuggestions = Schemas['MalafatSuggestions'];
/** MUT-418: the person's answers to the trial's card prompt. */
export type TrialPrompt = Schemas['TrialPrompt'];
export type TrialPromptAction = Schemas['TrialPromptChange']['action'];
/** MUT-370: the "Add a passkey" suggestion, as the server decides it. */
export type PasskeyPrompt = Schemas['PasskeyPrompt'];
export type PasskeyPromptAction = Schemas['PasskeyPromptChange']['action'];
export type MalafatSuggestionsChange = Schemas['MalafatSuggestionsChange'];
export type Currency = Schemas['Currency'];
export type Customer = Schemas['Customer'];
export type CreateCustomerRequest = Schemas['CreateCustomerRequest'];
export type UpdateCustomerRequest = Schemas['UpdateCustomerRequest'];
export type BusinessLookup = Schemas['BusinessLookup'];
export type IssuerDetails = Schemas['IssuerDetails'];
export type IssuerDetailsRequest = Schemas['IssuerDetailsRequest'];
export type IssuerDefaultsRequest = Schemas['IssuerDefaultsRequest'];
export type IssuingSetup = Schemas['IssuingSetup'];
/** MUT-1883 (ADR-542): the business profile as one record, and a partial update of the brand's own fields. */
export type BusinessBrand = Schemas['BusinessBrand'];
export type BusinessBrandUpdate = Schemas['UpdateBusinessBrandRequest'];
export type HoldContactsRequest = components['schemas']['HoldContactsRequest'];
/** MUT-1615: the letterhead picker's preview request, and which of the two sign images a call is about. */
export type LetterheadPreviewRequest = Schemas['LetterheadPreviewRequest'];
export type SignImageKind = 'signature' | 'stamp';
export type IssuingNumberingRequest = Schemas['IssuingNumberingRequest'];
export type IssuingSettings = Schemas['IssuingSettings'];
export type IssuingSettingsPatch = Schemas['IssuingSettingsPatch'];
export type DocumentTypeSetting = Schemas['DocumentTypeSetting'];
export type IssuedDocument = Schemas['IssuedDocument'];
export type IssuedDocumentPage = Schemas['IssuedDocumentPage'];
export type IncomeAmountsPage = Schemas['IncomeAmounts'];
export type IncomeAmountItem = Schemas['IncomeAmountItem'];
export type UndocumentedAmount = Schemas['UndocumentedAmount'];
/** MUT-1909 (epic MUT-1586): a document's log and its internal notes. */
export type IssuedDocumentEvent = Schemas['IssuedDocumentEvent'];
export type IssuedDocumentNote = Schemas['IssuedDocumentNote'];
/** MUT-1435/MUT-1411: send an issued document to a customer by email, and the consent that covers the address. */
export type SendIssuedDocumentRequest = Schemas['SendIssuedDocumentRequest'];
export type SentIssuedDocument = Schemas['SentIssuedDocument'];
export type DigitalConsents = Schemas['DigitalConsents'];
export type IssuedDocumentListItem = Schemas['IssuedDocumentListItem'];
/** MUT-1594/1596: the list's query: the client page's filters, the chip, search, sort and the cursor. */
export interface IssuedDocumentsQuery {
  customerId?: string;
  docType?: IssuedDocType;
  currency?: string;
  from?: string;
  to?: string;
  state?: 'unpaid' | 'overdue' | 'paid' | 'cancelled';
  /** MUT-1975: with docType QUOTE, only quotes in this state. */
  quoteState?: 'open' | 'partly' | 'converted' | 'expired' | 'cancelled';
  /** MUT-2214: with docType QUOTE, only quotes that were accepted (QUOTE_ACCEPT). */
  accepted?: 'true';
  notSent?: 'true';
  /** MUT-2069 (layout C): only the documents that each stand for one amount, with `paidBy`. */
  billing?: 'true';
  q?: string;
  sort?: 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';
  cursor?: string | null;
}
const countsQuery = (query: IssuedDocumentsQuery) => {
  const { state, sort, cursor, quoteState, accepted, ...rest } = query;
  void quoteState;
  void accepted;
  void state;
  void sort;
  void cursor;
  return rest;
};
/** MUT-664: the ledger card (כרטסת). */
export type CustomerStatement = Schemas['CustomerStatement'];
export type StatementLine = Schemas['StatementLine'];
export type StatementDocumentTag = Schemas['StatementDocumentTag'];
export type IssuedDocumentPreview = Schemas['IssuedDocumentPreview'];
export type IssueDocumentRequest = Schemas['IssueDocumentRequest'];
export type IssuedDocType = Schemas['IssuedDocType'];
/** MUT-2151/2141: the type the issue form opens on, and where it came from. */
export type TypeSuggestion = Schemas['TypeSuggestion'];
/** MUT-1868 (ADR-544): what the issue drawer shows and asks for; `currency.foreign` and `vatTreatments` carry the foreign-currency gate. */
export type IssuingRules = Schemas['IssuingRules'];
export type IssuedFx = Schemas['IssuedFx'];
/** MUT-1607: the due date a new invoice starts with, as days after its date and where it came from. */
export type DueSuggestion = Schemas['DueSuggestion'];
export type IssuingStyles = Schemas['IssuingStyles'];
// MUT-660: documents due.
export type DocumentsDue = Schemas['DocumentsDue'];
export type DueItem = Schemas['DueItem'];
/** MUT-1652: the Without receipt / Without document buckets (MUT-1651, ADR-497). */
export type WithoutBucketCurrency = Schemas['WithoutBucketCurrency'];
export type WithoutReceiptBucket = Schemas['WithoutReceiptBucket'];
export type WithoutDocumentBucket = Schemas['WithoutDocumentBucket'];
export type WithoutDocumentItem = Schemas['WithoutDocumentItem'];
/** MUT-1662: won't be paid. */
export type WriteOffResponse = Schemas['WriteOffResponse'];
export type UndoWriteOffResponse = Schemas['UndoWriteOffResponse'];
export type WrittenOffBucket = Schemas['WrittenOffBucket'];
export type WrittenOffItem = Schemas['WrittenOffItem'];
export type DueKind = Schemas['DueKind'];
export type DueReason = Schemas['DueReason'];
export type DueEntryRef = Schemas['DueEntryRef'];
export type IssueDueRef = Schemas['IssueDueRef'];
export type IssueDueResult = Schemas['IssueDueResult'];
/** The component is nullable where a client has none of its own; a choice itself never is. */
export type DocumentsPreference = NonNullable<Schemas['DocumentsPreference']>;
export type InvoiceSplitRow = Schemas['InvoiceSplitRow'];
export type NotForInvoiceEntry = Schemas['NotForInvoiceEntry'];
export type ExternalInvoice = Schemas['ExternalInvoice'];
export type ExternalInvoiceReading = Schemas['ExternalInvoiceReading'];
export type ExternalEntryKind = Schemas['ExternalEntryKind'];
export type TaxAuthorityStatus = Schemas['TaxAuthorityStatus'];
/** MUT-574: the Tax Authority's answer for an allocation number (the More tool, the expense drawer, To review). */
export type AllocationCheck = Schemas['AllocationCheck'];
export type AllocationCheckRequest = Schemas['AllocationCheckRequest'];
export type AllocationCheckExpenseRequest = Schemas['AllocationCheckExpenseRequest'];
export type AllocationMismatchField = AllocationCheck['mismatches'][number]['field'];
/** MUT-574 phase 2 (ADR-629): the last check an expense keeps. */
export type ExpenseAllocationCheck = NonNullable<Schemas['Expense']['allocationCheck']>;
/** MUT-1321: one send of a period's unified files to the Tax Authority. */
export type UniformFileTransmission = Schemas['UniformFileTransmission'];
export type CreateProjectRequest = Schemas['CreateProjectRequest'];
export type Project = Schemas['Project'];
/** MUT-2612: a Malafat matter with its money. */
export type Matter = Schemas['Matter'];
export type Receivable = Schemas['Receivable'];
export type Payment = Schemas['Payment'];
export type Allocation = Schemas['Allocation'];
export type Attachment = Schemas['Attachment'];
export type OrganizationSummary = Schemas['OrganizationSummary'];
export type CurrencySummary = Schemas['CurrencySummary'];
export type CustomerSummaryRow = Schemas['CustomerSummaryRow'];
export type CustomerSummary = Schemas['CustomerSummary'];
export type ActivitySummary = Schemas['ActivitySummary'];
/** MUT-1322 (ADR-705): withholding tax per client over a range. */
export type WithholdingSummary = Schemas['WithholdingSummary'];
export type ProjectSummary = Schemas['ProjectSummary'];
export type ProjectSummaryResponse = Schemas['ProjectSummaryResponse'];
export type ProjectCurrencyFigures = Schemas['ProjectCurrencyFigures'];
export type UpdateProjectRequest = Schemas['UpdateProjectRequest'];
export type ProjectEntriesRequest = Schemas['ProjectEntriesRequest'];
export type ProjectEntriesAdded = Schemas['ProjectEntriesAdded'];
export type ProjectEntryChange = Schemas['ProjectEntryChange'];
export type ItemStatus = Schemas['ItemStatus'];
export type CustomerSummaryStatus = Schemas['CustomerSummaryStatus'];
/** MUT-309 (ADR-360): a firm's vendor bills, their payments and what it owes. */
export type Bill = Schemas['Bill'];
/** MUT-1491: a To review row (MUT-1489). */
export type ReviewItem = Schemas['ReviewItem'];
export type ReceiptDocumentKind = NonNullable<Schemas['ReceiptDocumentKind']>;
/** MUT-2178: Linked papers. */
export type IssuedPaper = Schemas['IssuedPaper'];
export type LinkTarget = Schemas['LinkTarget'];
export type LinkedItem = Schemas['LinkedItem'];
export type ReviewCounts = Schemas['ReviewCounts'];
export type ProfileHome = Schemas['HomePayload'];
export type ReviewConfirmResult = Schemas['ReviewConfirmResult'];
export type BillDetail = Schemas['BillDetail'];
/** MUT-1809 (epic MUT-1402, ADR-529): supplier credits set against bills and expenses. */
export type SupplierCredit = Schemas['SupplierCredit'];
export type SupplierCreditSuggestions = Schemas['SupplierCreditSuggestions'];
export type SupplierCreditSuggestion = Schemas['SupplierCreditSuggestion'];
export type SupplierCreditLine = Schemas['SupplierCreditLine'];
export type CreateSupplierCreditRequest = Schemas['CreateSupplierCreditRequest'];
export type ApplySupplierCreditRequest = Schemas['ApplySupplierCreditRequest'];
export type BillPayment = Schemas['BillPayment'];
export type PaymentAccount = Schemas['PaymentAccount'];
export type PaymentAccountKind = Schemas['PaymentAccountKind'];
export type CreatePaymentAccountRequest = Schemas['CreatePaymentAccountRequest'];
export type UpdatePaymentAccountRequest = Schemas['UpdatePaymentAccountRequest'];
export type UpdateStatementReadRequest = Schemas['UpdateStatementReadRequest'];
export type VendorLastPayment = Schemas['VendorLastPayment'];
export type MakeBillFromExpenseRequest = Schemas['MakeBillFromExpenseRequest'];
export type RecordedBillPayment = Schemas['RecordedBillPayment'];
export type CreateBillRequest = Schemas['CreateBillRequest'];
export type UpdateBillRequest = Schemas['UpdateBillRequest'];
export type CreateBillPaymentRequest = Schemas['CreateBillPaymentRequest'];
export type PayablesSummary = Schemas['PayablesSummary'];
export type PayablesBlock = PayablesSummary['currencies'][number];
export type Expense = Schemas['Expense'];
export type ExpenseDetail = Schemas['ExpenseDetail'];
/** MUT-1664: an expense as a list row, with the receipt it shows. */
export type ExpenseListItem = Schemas['ExpenseRow'];
export type ExpenseFirstReceipt = NonNullable<Schemas['ExpenseFirstReceipt']>;
export type ExpenseCategory = Schemas['ExpenseCategory'];
export type CreateExpenseCategoryRequest = Schemas['CreateExpenseCategoryRequest'];
export type UpdateExpenseCategoryRequest = Schemas['UpdateExpenseCategoryRequest'];
export type MadeIn = Schemas['MadeIn'];
export type VendorSuggestion = Schemas['VendorSuggestion'];
export type ExpenseReceipt = Schemas['ExpenseReceipt'];
/**
 * MUT-303: one receipt as GET returns it, with its vendor's defaults (D6). Optional here: the receipt query also
 * serves a cached list item, which carries none.
 */
export type ReceiptDetail = ExpenseReceipt & Partial<Pick<Schemas['ReceiptDetail'], 'vendorDefaults' | 'allocationNumberExpected' | 'checks' | 'suggest'>>;
export type ExpenseSummary = Schemas['ExpenseSummary'];
export type CreateExpenseRequest = Schemas['CreateExpenseRequest'];
export type UpdateExpenseRequest = Schemas['UpdateExpenseRequest'];
export type CreateReceiptUploadRequest = Schemas['CreateReceiptUploadRequest'];
export type CreateReceiptUploadResponse = Schemas['CreateReceiptUploadResponse'];
/** MUT-1062 (epic MUT-1055): the books check's report and its one-tap fixes. */
export type BooksCheckLatest = Schemas['BooksCheckLatest'];
/** MUT-1654 (ADR-497 D11): the Books check period: this month, the last 3 months (the default), the last 12. */
export type BooksCheckWindow = Schemas['BooksCheckWindow'];
export type BooksCheckRun = Schemas['BooksCheckRun'];
export type BooksCheckFinding = Schemas['BooksCheckFinding'];
/** MUT-2819: what the side-by-side comparison of a finding draws, and the choices it saves. */
export type BooksCheckComparison = Schemas['BooksCheckComparison'];
export type ResolveBooksCheckFindingRequest = Schemas['ResolveBooksCheckFindingRequest'];
export type BooksCheckRule = Schemas['BooksCheckRule'];
export type ReceiptCheck = Schemas['ReceiptCheck'];
export type BooksCheckSubjects = Schemas['BooksCheckSubjects'];
export type BooksCheckReceiptSubject = Schemas['BooksCheckReceiptSubject'];
export type BooksCheckExpenseSubject = Schemas['BooksCheckExpenseSubject'];
export type BooksCheckBatch = Schemas['BooksCheckBatch'];
export type BooksCheckApplied = Schemas['BooksCheckApplied'];
export type BooksCheckFixAll = Schemas['BooksCheckFixAll'];
export type BooksCheckFixAllUndo = Schemas['BooksCheckFixAllUndo'];
export type BooksCheckFindingUndo = Schemas['BooksCheckFindingUndo'];
/** MUT-260: the receipts library (MUT-255's /v1/receipts). */
export type ReceiptListItem = Schemas['ReceiptListItem'];
export type ReceiptCounts = Schemas['ReceiptCounts'];
export type ReceiptFilingStatus = Schemas['ReceiptFilingStatus'];
export type ReceiptDisposition = 'attachment' | 'inline';
/** MUT-1332: the original, or its server-made WebP thumbnail. */
export type ReceiptVariant = 'original' | 'thumbnail';
/** MUT-793 (epic MUT-790): a bank or card statement read into rows, reviewed here, confirmed once. */
export type StatementRead = Schemas['StatementRead'];
/** MUT-2550: a confirmed statement's row and the record it became. */
export type StatementRow = Schemas['StatementRows']['rows'][number];
export type StatementList = Schemas['StatementList'];
export type StatementScheduleItem = Schemas['StatementScheduleItem'];
export type StatementSchedule = Schemas['StatementSchedule'];
export type StatementListItem = Schemas['StatementListItem'];
/** MUT-1495/1496: a short-lived signed link to a statement's file or its first-page thumbnail. */
export type StatementFileLink = Schemas['StatementFileLink'];
export type StatementTransaction = Schemas['StatementTransaction'];
export type StatementUndecidedRow = Schemas['StatementUndecidedRow'];
export type StatementUnreadableRow = Schemas['StatementUnreadableRow'];
export type StatementChoicesRequest = Schemas['StatementChoicesRequest'];
export type StatementConfirmResult = Schemas['StatementConfirmResult'];
export type NeedsReceiptPage = Schemas['NeedsReceiptPage'];
/** MUT-1796 (MUT-1795): the VAT that might be lost on the period's Needs receipt rows. */
export type VatAtRisk = Schemas['VatAtRisk'];
export type NeedsInvoiceItem = Schemas['NeedsInvoiceItem'];
export type ApproveReceiptRequest = Schemas['ApproveReceiptRequest'];
export type ApproveReceiptResponse = Schemas['ApproveReceiptResponse'];
export type MoveReceiptResponse = Schemas['MoveReceiptResponse'];
/** MUT-589 (ADR-255): moving a saved expense, with its receipts. */
export type ExpenseMovePreview = Schemas['ExpenseMovePreview'];
export type ExpenseMoveChange = Schemas['ExpenseMoveChange'];
export type MoveExpenseResponse = Schemas['MoveExpenseResponse'];
export type CreateLibraryReceiptUploadRequest = Schemas['CreateLibraryReceiptUploadRequest'];
/** MUT-509 (MUT-507's inbox, ADR-448): invoices issued elsewhere, read and approved into Owed / Received. */
export type IncomeInvoice = Schemas['IncomeInvoice'];
export type IncomeInvoiceFields = Schemas['IncomeInvoiceFields'];
export type IncomeInvoiceDocType = NonNullable<Schemas['IncomeInvoiceDocType']>;
export type IncomeInvoiceSuggestion = NonNullable<Schemas['IncomeInvoiceSuggestion']>;
export type IncomeInvoiceDailyGroup = Schemas['IncomeInvoiceDailyGroup'];
export type IncomeInvoicePage = Schemas['IncomeInvoicePage'];
export type IncomeInvoiceCounts = Schemas['IncomeInvoiceCounts'];
/** MUT-1297 (ADR-458): the profile's address for invoice copies and what its recent emails became. */
export type InvoiceCopies = Schemas['InvoiceCopies'];
export type InvoiceCopyEmail = Schemas['InvoiceCopyEmail'];
export type InvoiceCopyEmails = Schemas['InvoiceCopyEmails'];
export type InvoiceCopyOutcome = InvoiceCopyEmail['outcome'];
export type IncomeInvoiceListStatus = NonNullable<Query<'/v1/income-invoices'>['status']>;
export type UpdateIncomeInvoiceRequest = Schemas['UpdateIncomeInvoiceRequest'];
export type StartIncomeInvoiceUploadsRequest = Schemas['StartIncomeInvoiceUploadsRequest'];
export type StartIncomeInvoiceUploadsResponse = Schemas['StartIncomeInvoiceUploadsResponse'];
export type CompleteIncomeInvoiceUploadsResponse = Schemas['CompleteIncomeInvoiceUploadsResponse'];
export type ApproveIncomeInvoicesRequest = Schemas['ApproveIncomeInvoicesRequest'];
export type ApproveIncomeInvoiceItem = Schemas['ApproveIncomeInvoiceItem'];
export type ApproveIncomeInvoiceDailyTotal = Schemas['ApproveIncomeInvoiceDailyTotal'];
export type ApproveIncomeInvoicesResponse = Schemas['ApproveIncomeInvoicesResponse'];
export type ApproveIncomeInvoiceResult = Schemas['ApproveIncomeInvoiceResult'];
export type MoveIncomeInvoiceToReceiptsResponse = Schemas['MoveIncomeInvoiceToReceiptsResponse'];
export type Conversion = Schemas['Conversion'];
export type CreateConversionRequest = Schemas['CreateConversionRequest'];
export type UpdateConversionRequest = Schemas['UpdateConversionRequest'];
export type ExpenseGroup = Schemas['ExpenseGroup'];
export type ExpenseGroupDetail = Schemas['ExpenseGroupDetail'];
export type ExpenseGroupSummary = Schemas['ExpenseGroupSummary'];
export type CreateExpenseGroupRequest = Schemas['CreateExpenseGroupRequest'];
export type UpdateExpenseGroupRequest = Schemas['UpdateExpenseGroupRequest'];
export type ExpenseGroupMark = Schemas['ExpenseGroupOverrideMode'];
export type FxRatesResponse = Schemas['FxRatesResponse'];
export type CreateIncomeRequest = Schemas['CreateIncomeRequest'];
export type IncomeResponse = Schemas['IncomeResponse'];
/** MUT-1957: what a Received save answers: the entry, plus `next` (the result card's one input). */
export type IncomeCaptureResponse = Schemas['IncomeCaptureResponse'];
/** MUT-1957 (ADR-558): the server's next step after money was recorded. */
export type NextStep = Schemas['NextStep'];
export type PaymentMethod = Schemas['PaymentMethod'];
export type SettleReceivableRequest = Schemas['SettleReceivableRequest'];
/** The generated type loses the `null` of a nullable reference; null removes what was withheld. */
export type SetPaymentWithholdingRequest = Omit<Schemas['SetPaymentWithholdingRequest'], 'withholding'> & { withholding: Schemas['WithholdingInput'] | null };
export type ReversePaymentRequest = Schemas['ReversePaymentRequest'];
export type CreditRequest = Schemas['CreditRequest'];
export type CreditResponse = Schemas['CreditResponse'];
export type Credit = Schemas['Credit'];
export type CreditsResponse = Schemas['CreditsResponse'];
export type UpdateIncomeRequest = Schemas['UpdateIncomeRequest'];
export type UpdatePaymentRequest = Schemas['UpdatePaymentRequest'];
export type SettleReceivableResponse = Schemas['SettleReceivableResponse'];
export type SettleAndIssueRequest = Schemas['SettleAndIssueRequest'];
/** MUT-85 (ADR-372): one payment over several Owed entries of a client, one document per entry in the same step. */
export type LookalikePayment = Schemas['LookalikePayment'];
export type LookalikePayments = Schemas['LookalikePayments'];
export type LookalikesQuery = Query<'/v1/payments/lookalikes'>;
/** MUT-2829: what to ask before a receipt or an invoice-receipt is issued. */
export type RecordedMoney = Schemas['RecordedMoney'];
export type RecordedMoneyQuery = Query<'/v1/issuing/recorded-money'>;
export type SettleBatchRequest = Schemas['SettleBatchRequest'];
export type SettleBatchResponse = Schemas['SettleBatchResponse'];
/** MUT-1015 (ADR-373): apply money logged as Received to Owed entries (an allocation of that payment). */
export type ApplyPaymentRequest = Schemas['ApplyPaymentRequest'];
export type ApplyPaymentResponse = Schemas['ApplyPaymentResponse'];
export type SettleAndIssueResponse = Schemas['SettleAndIssueResponse'];
export type ProfileType = Schemas['ProfileType'];
export type CreateProfileRequest = Schemas['CreateProfileRequest'];
/** MUT-1409 (epic MUT-1400, ADR-474): a business profile's tax identity, through the owner's door. */
export type TaxIdentity = Schemas['TaxIdentity'];
export type UpdateTaxIdentityRequest = Schemas['UpdateTaxIdentityRequest'];
/** MUT-2420 (ADR-785): a business's own billing address; its country picks the rules. */
export type BillingDetails = Schemas['BillingDetails'];
export type SaveBillingDetailsRequest = Schemas['SaveBillingDetailsRequest'];
/** MUT-1412: the accountant's door to a client's identity, the client record (number, notes) and the numbering ranges. */
export type ClientTaxIdentity = Schemas['ClientTaxIdentity'];
export type ClientRecord = Schemas['ClientRecord'];
export type UpdateClientRecordRequest = Schemas['UpdateClientRecordRequest'];
export type ClientNumbering = Schemas['ClientNumbering'];
export type UpdateClientNumberingRequest = Schemas['UpdateClientNumberingRequest'];
export type ClientNumberProposal = Schemas['ClientNumberProposal'];
export type BusinessType = NonNullable<Schemas['BusinessType']>;
export type IncomeTaxTrack = Schemas['IncomeTaxTrack'];
export type ProfileActivity = Schemas['ProfileActivity'];
export type TaxIdentityField = Schemas['TaxIdentityField'];
export type TaxIdentityIssuingField = Schemas['TaxIdentityIssuingField'];
export type TaxDetailsReminder = Schemas['TaxDetailsReminder'];
export type UpdateProfileRequest = Schemas['UpdateProfileRequest'];
export type UpdateProfileResponse = Schemas['UpdateProfileResponse'];
export type ProfileTypeChange = Schemas['ProfileTypeChange'];
export type SetupLinkCheck = Schemas['SetupLinkCheckResponse'];
/** MUT-710: a second step to answer: TWO_FACTOR_REQUIRED's details, and POST /v1/me/two-factor/challenge's answer. */
export type TwoFactorChallenge = OkJson<'/v1/me/two-factor/challenge', 'post'>;
/** MUT-368: which self-service doors the server opens. */
export type SelfServiceDoors = Schemas['SelfServiceDoors'];
/** MUT-596: Sign in with Malafat's next step, or the person signed in. */
export type MalafatSignInState = Schemas['MalafatSignInState'];
/** BAR-38 (ADR-720): Sign in with Barmajiyat. */
export type IdentityState = Schemas['IdentitySignInState'];
export type MalafatConsentRequest = Schemas['MalafatConsentRequest'];
/** MUT-596: Malafat acting for the person in one firm (You › Connected apps). */
export type ConnectedApp = Schemas['ConnectedApp'];
/** MUT-2620: an app connected to businesses the person owns. */
export type BusinessApp = Schemas['BusinessAppList']['items'][number];
/** MUT-596: who is on a profile, read-only; a Malafat firm's seats. */
export type ProfileMembers = Schemas['ProfileMembers'];
export type BusinessSummary = Schemas['BusinessSummary'];
/** MUT-1130 (MUT-306): one row of that list, a member or a pending invitation. */
export type ProfileMember = Schemas['ProfileMember'];
export type FirmRole = NonNullable<Schemas['MembershipRole']>;
export type FirmInviteRequest = Schemas['FirmInviteRequest'];
export type FirmInviteSent = Schemas['FirmInviteSent'];
export type FirmInvitationCheck = Schemas['FirmInvitationCheck'];
export type FirmInvitationRedeemRequest = Schemas['FirmInvitationRedeemRequest'];
export type FirmInvitationAccepted = Schemas['FirmInvitationAccepted'];
/** MUT-1130: an invitation to a firm waiting for the signed-in person (`GET /v1/me` `invitations`). */
export type MeFirmInvitation = Schemas['MeFirmInvitation'];
export type SignupRequest = Schemas['SignupRequest'];
export type AccountRecoveryRequest = Schemas['AccountRecoveryRequest'];
export type SignInCodeRequest = Schemas['SignInCodeRequest'];
/** MUT-368: the redeem's answer; `status` PENDING_REVIEW is a signup waiting for the operator (MUT-367). */
export type SetupLinkRedeemed = Schemas['SetupLinkRedeemResponse'];
export type BillingOverview = Schemas['BillingOverview'];
/** MUT-525: the launch offer on GET /v1/billing (the generated field is `BillingOffer | unknown`, its nullable union). */
export type BillingOffer = Schemas['BillingOffer'];
/** MUT-702 Part B: the billing address on GET /v1/billing (generated as `BillingAddress | unknown`, its nullable union). */
export type BillingAddress = Schemas['BillingAddress'];
/** MUT-702 Part B: one plan on sale (GET /v1/billing `plans`). */
export type BillingPlan = Schemas['BillingPlan'];
export type CheckoutSessionRequest = Schemas['CheckoutSessionRequest'];
export type BillingRedirect = Schemas['BillingRedirect'];
/** A profile's entitlement as /v1/me sends it (MUT-532's `paused` is absent from an older server). */
export type BillingEntitlement = NonNullable<HostedProfile['billing']>;
/** MUT-531: the switch to yearly: its line on GET /v1/billing, Stripe's preview and the switch's answer. */
export type BillingYearlySwitch = Schemas['BillingYearlySwitch'];
export type YearlySwitchPreview = Schemas['YearlySwitchPreview'];
export type YearlySwitchResult = Schemas['YearlySwitchResult'];
/** MUT-734: change plan (up now, down at the period end, to Starter). */
export type PlanChangeTarget = Schemas['PlanChangeTarget'];
export type PlanChangePreview = Schemas['PlanChangePreview'];
export type PlanChangeResult = Schemas['PlanChangeResult'];
export type PlanChange = Schemas['PlanChange'];
export type BillingRetention = Schemas['BillingRetention'];
export type PauseResult = Schemas['PauseResult'];
export type PauseEndResult = Schemas['PauseEndResult'];
export type CancellationResult = Schemas['CancellationResult'];
export type StayOfferResult = Schemas['StayOfferResult'];
export type CancellationReason = Schemas['CancellationRequest']['reason'];
/** MUT-460: the operator console's signup reviews (MUT-459's /v1/operator). */
export type SignupReview = Schemas['SignupReview'];
export type OperatorSignupReviewList = Schemas['OperatorSignupReviewList'];
export type SignupReviewDecision = Schemas['SignupReviewDecision'];
export type SignupReviewVerb = 'approve' | 'decline' | 'resend';
/** MUT-461: the operator console's accounts (/v1/operator/accounts). */
/** MUT-527: the list of every account (no `email`); the exact-email answer stays for other callers, unused here. */
export type OperatorAccountList = Schemas['OperatorAccountList'];
export type OperatorAccountSearch = Schemas['OperatorAccountSearch'];
export type OperatorAccountListItem = Schemas['OperatorAccountListItem'];
export type OperatorAccount = Schemas['OperatorAccount'];
export type OperatorProvisioningApproval = Schemas['OperatorProvisioningApproval'];
export type OperatorProvisioningRequest = Schemas['OperatorProvisioningRequest'];
export type OperatorAccountView = Schemas['OperatorAccountView'];
export type OperatorAccountStatusResponse = Schemas['OperatorAccountStatusResponse'];
export type RevokeSessionsResponse = Schemas['RevokeSessionsResponse'];
export type IssueSetupLinkResponse = Schemas['IssueSetupLinkResponse'];
/** MUT-462: billing grants and feature flags in the operator console. */
export type EntitlementGrant = Schemas['EntitlementGrant'];
export type OperatorBillingGrantList = Schemas['OperatorBillingGrantList'];
export type OperatorCreateBillingGrantRequest = Schemas['OperatorCreateBillingGrantRequest'];
/** MUT-735 (ADR-281): Operator › Usage. */
export type OperatorUsageOverview = Schemas['OperatorUsageOverview'];
export type OperatorUsagePeople = Schemas['OperatorUsagePeople'];
export type OperatorUsagePerson = OperatorUsagePeople['items'][number];
export type OperatorAccountUsage = Schemas['OperatorAccountUsage'];
export type OperatorAccountPartner = Schemas['OperatorAccountPartner'];
/** MUT-1065: the partner terms' status in Operator › Partners (DRAFT or FINAL, acceptances, history). */
export type OperatorPartnerTerms = Schemas['OperatorPartnerTerms'];
export type PartnerTermsState = Schemas['PartnerTermsState'];
export type PartnerReport = Schemas['PartnerReport'];
export type PartnerFunnelRow = Schemas['PartnerFunnelRow'];
export type PartnerReferralList = Schemas['PartnerReferralList'];
export type PartnerReferralRow = Schemas['PartnerReferralRow'];
export type PartnerLink = Schemas['PartnerLink'];
/** MUT-583: the Partner tab's read (terms state; then link, counts, named clients, others). */
export type PartnerView = Schemas['PartnerView'];
export type PartnerCounts = Schemas['PartnerCounts'];
export type PartnerNamedClient = Schemas['PartnerNamedClient'];
export type PartnerTermsAcceptRequest = Schemas['PartnerTermsAcceptRequest'];
export type ReferralSource = Schemas['ReferralSource'];
export interface PartnerReportQuery {
  from: string;
  to: string;
  source: ReferralSource | undefined;
}
export type OperatorUsageRoutes = Schemas['OperatorUsageRoutes'];
export type OperatorMoments = Schemas['OperatorMomentsResponse'];
export type OperatorMomentPerson = Schemas['OperatorMomentPerson'];
export type OperatorMoment = Schemas['OperatorMoment'];
export type OperatorMomentStats = Schemas['OperatorMomentStats'];
export type ProductNewsList = Schemas['ProductNewsList'];
/** MUT-2052: Operator › Mail. */
export type OperatorMailList = Schemas['OperatorMailList'];
export type ProductNewsIssue = Schemas['ProductNewsIssue'];
export type ProductNewsRun = Schemas['ProductNewsRun'];
export type ProductNewsDraft = Schemas['ProductNewsDraftRequest'];
export type OperatorPilotEnding = Schemas['OperatorPilotEnding'];
export type OperatorPilotEndingRow = Schemas['OperatorPilotEndingRow'];
export type UsageMeterView = Schemas['UsageMeterView'];
export type UsagePlan = OperatorUsagePerson['plan'];
export type UsagePeopleFilter = 'near' | 'capped' | 'over';
export type UsageCsvView = 'overview' | 'people' | 'routes';
/** Why a setup link can't be used (MUT-235): the check's non-valid states, and `details.state` on a 410. */
export type SetupLinkRefusal = Exclude<SetupLinkCheck['state'], 'valid'>;

export type ApiErrorCode = ServerErrorCode | 'NETWORK' | 'UNKNOWN';

type Query<P extends keyof paths> = paths[P] extends { get: { parameters: { query?: infer Q } } } ? NonNullable<Q> : never;
type OkJson<P extends keyof paths, M extends 'get' | 'post'> = paths[P][M] extends {
  responses: { [S in 200 | 201]?: { content: { 'application/json': infer T } } };
}
  ? T
  : never;

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: unknown;
  readonly requestId: string | null;
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    details: unknown = null,
    requestId: string | null = null,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** The one request field a refusal names, `details.field` (MUT-903). */
export function apiErrorField(error: ApiError): string | undefined {
  const details = error.details as { field?: unknown } | null;
  return typeof details?.field === 'string' ? details.field : undefined;
}

/**
 * Why the server refused: `details.reason` on a 409 CONFLICT or 422
 * VALIDATION_FAILED, which carry the specific reason there, not in `code`.
 * One reader for every error mapper (MUT-183 R3, TD-125).
 */
export function apiErrorReason(error: ApiError): string | undefined {
  const details = error.details as { reason?: unknown } | null;
  return typeof details?.reason === 'string' ? details.reason : undefined;
}

/**
 * Which request fields a 422 VALIDATION_FAILED names (MUT-368, review P1-2): the validator's issues (`details` is
 * their list, each with a `path`) or a route's own `details.fields`. Empty when it names none.
 */
export function apiErrorFields(error: ApiError): string[] {
  const details = error.details as unknown;
  if (Array.isArray(details)) {
    return details.flatMap((issue) => {
      const head = (issue as { path?: unknown } | null)?.path;
      return Array.isArray(head) && typeof head[0] === 'string' ? [head[0]] : [];
    });
  }
  const fields = (details as { fields?: unknown } | null)?.fields;
  return Array.isArray(fields) ? fields.filter((field): field is string => typeof field === 'string') : [];
}

/**
 * MUT-227: which end of a date range a DATE_INVALID crossed. 'past' is the server's ten-year floor; undefined from
 * an older server or a malformed date.
 */
export function apiErrorBound(error: ApiError): 'past' | 'future' | undefined {
  const bound = (error.details as { bound?: unknown } | null)?.bound;
  return bound === 'past' || bound === 'future' ? bound : undefined;
}

const SECONDS_PER_MINUTE = 60;

/** A 429's wait in whole minutes, at least one, for "try again in N minutes" (sign-in and setup pages). */
export function retryMinutes(error: ApiError): number {
  return Math.max(1, Math.ceil((error.retryAfterSeconds ?? SECONDS_PER_MINUTE) / SECONDS_PER_MINUTE));
}

/**
 * MUT-464: the language the portal shows, sent as `Accept-Language` on every call so the server names seeded expense
 * categories in it. Set by HostedLanguageProvider.
 */
let requestLanguage: Language | null = null;

export function setRequestLanguage(language: Language | null): void {
  requestLanguage = language;
}

type UnauthorisedHandler = (error: ApiError) => void;
let unauthorisedHandler: UnauthorisedHandler | null = null;

/** Registers the one place a 401 is handled (the session layer); returns the unregister function. */
export function setUnauthorisedHandler(handler: UnauthorisedHandler): () => void {
  unauthorisedHandler = handler;
  return () => {
    if (unauthorisedHandler === handler) unauthorisedHandler = null;
  };
}

/**
 * MUT-262 (D3): a password change rotates the session cookie, so a request sent with the old cookie can come back 401
 * after the change committed. Each request remembers the credential generation it was sent under; a successful change
 * bumps it. A 401 waits for any change in flight to settle and ends the session only if its generation is still current.
 * The phone follows the same rule (MUT-208).
 */
let credentialGeneration = 0;
let credentialChange: Promise<void> | null = null;

async function rotatingCredential<T>(call: () => Promise<T>): Promise<T> {
  const change = call();
  const settled = change.then(
    () => {
      credentialGeneration += 1;
    },
    () => undefined,
  );
  credentialChange = settled;
  try {
    return await change;
  } finally {
    await settled;
    if (credentialChange === settled) credentialChange = null;
  }
}

async function reportUnauthorised(error: ApiError, sentUnder: number, waitForChange: boolean): Promise<void> {
  if (waitForChange && credentialChange) await credentialChange;
  if (sentUnder === credentialGeneration) unauthorisedHandler?.(error);
}

type QueryValue = string | number | boolean | null | undefined;

interface RequestOptions {
  profileId?: string;
  /** MUT-562: an array is a repeatable parameter (`kinds=expense&kinds=received`). */
  query?: Record<string, QueryValue | readonly QueryValue[]>;
  body?: unknown;
  signal?: AbortSignal;
  /** Client-generated key for a write that must not replay (MUT-42 §14.2). Omitted for receipt-upload starts, which are idempotent by nature — a repeat leaves an unlisted PENDING row. */
  idempotencyKey?: string;
  /** The `version` read before an optimistic PATCH; sent as `If-Match`, refused with 409 on a stale value. */
  ifMatchVersion?: string;
  /** MUT-646: a file sent as it is (the logo), in place of a JSON `body`. */
  file?: Blob;
  /** MUT-2222: a multipart form (the contact import's file and kind); the browser sets the boundary. */
  form?: FormData;
  /** MUT-1904: the employee's Form 101 session (`X-Form101-Session`), kept in the page's memory only. */
  form101Session?: string;
  /** MUT-628: the request may outlive the page (fetch keepalive): a save held behind the save confirmation, sent as the tab closes. */
  keepalive?: boolean;
}

const SIGN_IN_PATH = '/v1/sessions';
/** MUT-115: passkey sign-in; like the password sign-in, its 401 is a refused credential, never an ended session. */
const PASSKEY_SIGN_IN_PATH = '/v1/sessions/passkey';
/** MUT-618: sign-in with an emailed code; its 401s (wrong, expired, too many tries) are refused codes, never an ended session. */
const CODE_SIGN_IN_PATH = '/v1/sessions/code';
/** MUT-710: the second step of a sign-in; its refusals are refused codes, never an ended session. */
const TWO_FACTOR_SIGN_IN_PATH = '/v1/sessions/two-factor';
/** MUT-460: the server's largest page (server/src/pagination.ts MAX_LIMIT). */
const OPERATOR_LIST_LIMIT = 200;
/** MUT-527: the account list's page (the server's default; at most 100). */
const OPERATOR_ACCOUNTS_PAGE = 50;
const SIGN_IN_PATHS: ReadonlySet<string> = new Set([SIGN_IN_PATH, PASSKEY_SIGN_IN_PATH, CODE_SIGN_IN_PATH, TWO_FACTOR_SIGN_IN_PATH]);
const CHANGE_PASSWORD_PATH = '/v1/me/password';
/**
 * MUT-562: a share link's visitor routes answer 401 SHARE_VIEW_EXPIRED when the visitor's 8 hours end. That is the
 * link page's own PIN-again state, never the end of whoever is signed in on this browser.
 */
// MUT-2600: a setup link takes no session either; its 401 is about the Barmajiyat proof sent with it.
const SESSIONLESS_401 = /^\/v1\/((share-links|form-101)\/|account-setup(\/|$))/;
function withQuery(path: string, query?: Record<string, QueryValue | readonly QueryValue[]>): string {
  const params = new URLSearchParams();
  for (const [key, given] of Object.entries(query ?? {})) {
    for (const value of Array.isArray(given) ? given : [given]) {
      if (value === undefined || value === null || value === '') continue;
      params.append(key, String(value));
    }
  }
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

function retryAfter(response: Response, details: unknown): number | null {
  const header = response.headers.get('retry-after');
  // Not an amount: Retry-After is a whole number of seconds, already checked to be digits.
  // eslint-disable-next-line no-restricted-syntax
  if (header && /^\d+$/.test(header)) return Number.parseInt(header, 10);
  const fromDetails = (details as { retryAfterSeconds?: unknown } | null)?.retryAfterSeconds;
  return typeof fromDetails === 'number' ? fromDetails : null;
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON (a proxy error page, an empty body): handled below.
  }
  const error = (body as { error?: { code?: unknown; message?: unknown; details?: unknown; requestId?: unknown } } | null)?.error;
  if (!error || typeof error.code !== 'string') {
    return new ApiError(response.status, 'UNKNOWN', `HTTP ${response.status}`, null, null, retryAfter(response, null));
  }
  // MUT-1384 (AC5): the last failed calls' ids, for a support question's context pack.
  if (typeof error.requestId === 'string') recordRequestId(error.requestId);
  return new ApiError(
    response.status,
    error.code as ServerErrorCode,
    typeof error.message === 'string' ? error.message : error.code,
    error.details ?? null,
    typeof error.requestId === 'string' ? error.requestId : null,
    retryAfter(response, error.details),
  );
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * The request and its errors, without reading the body: `request` reads it as JSON; MUT-325's export
 * reads a records file and receipt bytes as they stream. Throws `ApiError` for any non-2xx, as `request` always has.
 */
export async function send(method: Method, path: string, options: RequestOptions & { accept?: string } = {}): Promise<Response> {
  const headers: Record<string, string> = { Accept: options.accept ?? 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.file) headers['Content-Type'] = options.file.type;
  if (options.form) delete headers['Content-Type'];
  if (options.profileId) headers['X-Mutaba3a-Profile'] = options.profileId;
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;
  if (options.ifMatchVersion) headers['If-Match'] = options.ifMatchVersion;
  if (options.form101Session) headers['X-Form101-Session'] = options.form101Session;
  if (requestLanguage) headers['Accept-Language'] = requestLanguage;

  const url = withQuery(path, options.query);
  const sentUnder = credentialGeneration;
  const init: RequestInit = {
    method,
    credentials: 'same-origin',
    headers,
    body: options.form ?? options.file ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    signal: options.signal,
    ...(options.keepalive ? { keepalive: true } : {}),
  };

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(0, 'NETWORK', 'The request did not reach the server');
  }

  if (!response.ok) {
    const error = await toApiError(response);
    const isSignIn = method === 'POST' && SIGN_IN_PATHS.has(path);
    // The change itself never waits on itself.
    if (error.status === 401 && !isSignIn && !SESSIONLESS_401.test(path)) await reportUnauthorised(error, sentUnder, !(method === 'POST' && path === CHANGE_PASSWORD_PATH));
    throw error;
  }
  return response;
}

export async function request<T>(method: Method, path: string, options: RequestOptions = {}): Promise<T> {
  const response = await send(method, path, options);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

type Get<P extends keyof paths> = OkJson<P, 'get'>;

/** One function per operation the portal uses (hosted-portal.md §6, §7.3). */
export type MailCategory = 'accountantNotices' | 'periodNotices' | 'dailyCheckin' | 'pilotEnd' | 'productNews' | 'weeklyGuide' | 'teamNotices';

const ownRequest = (requestId: string) => `/v1/document-requests/${encodeURIComponent(requestId)}`;
const ownDocument = (requestId: string, documentId: string) => `${ownRequest(requestId)}/documents/${encodeURIComponent(documentId)}`;

export const api = {
  /** MUT-2690: what accountants asked of this business (owners; 404 while the switch is off). */
  ownDocumentRequests: (profileId: string, signal?: AbortSignal) => request<Schemas['OwnDocumentRequestList']>('GET', '/v1/document-requests', { profileId, signal }),
  ownDocumentRequest: (profileId: string, requestId: string, signal?: AbortSignal) => request<Schemas['OwnDocumentRequestRead']>('GET', `${ownRequest(requestId)}?latest=true`, { profileId, signal }),
  sendOwnDocument: (profileId: string, requestId: string, documentId: string, files: readonly File[], idempotencyKey: string) => {
    const form = new FormData();
    for (const file of files) form.append('files', file, file.name);
    return request<Schemas['OwnDocumentRequest']>('POST', `${ownDocument(requestId, documentId)}/files`, { profileId, form, idempotencyKey });
  },
  declineOwnDocumentRequest: (profileId: string, requestId: string, reason: 'NOT_AVAILABLE' | 'NOT_FOR_ME' | 'OTHER', idempotencyKey: string) =>
    request<Schemas['OwnDocumentRequest']>('POST', `${ownRequest(requestId)}/decline`, { profileId, body: { reason }, idempotencyKey }),
  askOwnConfirmationCode: (profileId: string, requestId: string) => request<{ confirmed: boolean; email: string | null; minutes: number | null }>('POST', `${ownRequest(requestId)}/confirmation/code`, { profileId }),
  confirmOwnCode: (profileId: string, requestId: string, code: string) => request<{ confirmed: boolean }>('POST', `${ownRequest(requestId)}/confirmation`, { profileId, body: { code } }),
  /** The signing page's address: opened at once, never kept. */
  ownSignLink: (profileId: string, requestId: string) => request<{ url: string }>('POST', `${ownRequest(requestId)}/sign-link`, { profileId }),
  ownSignedCopy: (profileId: string, requestId: string, documentId: string) => request<{ url: string; expiresAt: string }>('GET', `${ownDocument(requestId, documentId)}/signed-copy`, { profileId }),
  /** MUT-1850: the desk's counts, a client's requests and what a new one can ask for. 404 where Makhzan is not connected. */
  documentRequestCounts: (signal?: AbortSignal) => request<Schemas['ClientDocumentRequestCounts']>('GET', '/v1/clients/document-requests', { signal }),
  documentRequests: (profileId: string, signal?: AbortSignal) => request<Schemas['DocumentRequestList']>('GET', requestsOf(profileId), { signal }),
  documentRequestOptions: (profileId: string, signal?: AbortSignal) => request<DocumentRequestOptions>('GET', `${requestsOf(profileId)}/options`, { signal }),
  /** Null: nothing to show (204). */
  documentRequestUsage: async (profileId: string, signal?: AbortSignal) => (await request<DocumentRequestUsage | undefined>('GET', `${requestsOf(profileId)}/usage`, { signal })) ?? null,
  documentRequest: (profileId: string, requestId: string, signal?: AbortSignal) => request<DocumentRequest>('GET', requestsOf(profileId, requestId), { signal }),
  askForDocuments: (profileId: string, body: NewDocumentRequest, idempotencyKey: string) => request<DocumentRequest>('POST', requestsOf(profileId), { body, idempotencyKey }),
  /** The link, and the code where there is no email. Every call makes a new code; `renew` ends the link too. Shown once, never cached. */
  documentRequestLink: (profileId: string, requestId: string, renew: boolean) => request<DocumentRequestLink>('POST', `${requestsOf(profileId, requestId)}/link`, { body: { renew } }),
  remindDocumentRequest: (profileId: string, requestId: string, idempotencyKey: string) => request<DocumentRequest>('POST', `${requestsOf(profileId, requestId)}/remind`, { idempotencyKey }),
  cancelDocumentRequest: (profileId: string, requestId: string, idempotencyKey: string) => request<DocumentRequest>('POST', `${requestsOf(profileId, requestId)}/cancel`, { idempotencyKey }),
  sendDocumentBack: (profileId: string, requestId: string, documentId: string, body: Schemas['SendDocumentBackRequest'], idempotencyKey: string) =>
    request<DocumentRequest>('POST', `${requestedDocument(profileId, requestId, documentId)}/send-back`, { body, idempotencyKey }),
  requestedDocumentFile: (profileId: string, requestId: string, documentId: string) => request<Schemas['RequestedDocumentDownload']>('GET', `${requestedDocument(profileId, requestId, documentId)}/file`),
  addRequestedToPapers: (profileId: string, requestId: string, documentId: string, body: Schemas['AddToPapersRequest'], idempotencyKey: string) =>
    request<Schemas['AddedToPapers']>('POST', `${requestedDocument(profileId, requestId, documentId)}/add-to-papers`, { body, idempotencyKey }),
  addAllRequestedToPapers: (profileId: string, requestId: string, idempotencyKey: string) => request<AddedAllToPapers>('POST', `${requestsOf(profileId, requestId)}/add-to-papers`, { idempotencyKey }),
  me: async (options: { signal?: AbortSignal } = {}) => {
    const me = await request<Get<'/v1/me'>>('GET', '/v1/me', { signal: options.signal });
    // MUT-2421: the pickers offer what this server accepts.
    setServerCurrencies(me?.currencies);
    return me;
  },
  /** MUT-2124 (ADR-638): the person's preferences on /v1/me: the profile logging starts in, and (MUT-2125) hiding Personal. A key left out is unchanged. */
  updateProfilePreferences: (body: Schemas['UpdateProfilePreferencesRequest']) => request<Schemas['ProfilePreferences']>('PATCH', '/v1/me', { body }),
  signIn: (body: Schemas['SignInRequest']) => request<OkJson<'/v1/sessions', 'post'>>('POST', SIGN_IN_PATH, { body }),
  signOut: () => request<void>('DELETE', '/v1/sessions/current'),
  /** MUT-115: the person's passkeys, oldest first, and the most they may hold. */
  listPasskeys: (signal?: AbortSignal) => request<Schemas['PasskeyList']>('GET', '/v1/passkeys', { signal }),
  /** MUT-115 (D4): 403 RECENT_SIGN_IN_REQUIRED past 10 minutes since sign-in unless `currentPassword` is sent. */
  passkeyCreationOptions: (currentPassword?: string) =>
    request<Schemas['PasskeyCreationChallenge']>('POST', '/v1/passkeys/creation-options', { body: currentPassword === undefined ? {} : { currentPassword } }),
  addPasskey: (body: Schemas['AddPasskeyRequest']) => request<Schemas['Passkey']>('POST', '/v1/passkeys', { body }),
  renamePasskey: (id: string, name: string) => request<Schemas['Passkey']>('PATCH', `/v1/passkeys/${encodeURIComponent(id)}`, { body: { name } }),
  /** MUT-115 (A2): also signs out every other session this passkey opened. */
  removePasskey: (id: string) => request<void>('DELETE', `/v1/passkeys/${encodeURIComponent(id)}`),
  /** MUT-370: Not now on the passkey suggestion (hidden 30 days; the third retires it). */
  changePasskeyPrompt: (action: PasskeyPromptAction) => request<PasskeyPrompt>('PATCH', '/v1/me/passkey-prompt', { body: { action } }),
  /**
   * MUT-460: the operator's waiting signups, oldest first, and when this session's passkey step-up lapses. One page of
   * the most the server gives (200): the queue is reviewed daily, never that long.
   */
  operatorSignupReviews: (signal?: AbortSignal) =>
    request<OperatorSignupReviewList>('GET', '/v1/operator/signup-reviews', { query: { state: 'pending', limit: OPERATOR_LIST_LIMIT }, signal }),
  /** MUT-737: the decided signups (the history once open sign-up retires the review), newest page the server gives. */
  operatorSignupHistory: (signal?: AbortSignal) =>
    request<OperatorSignupReviewList>('GET', '/v1/operator/signup-reviews', { query: { state: 'decided', limit: OPERATOR_LIST_LIMIT }, signal }),
  /** MUT-460: approve, decline, or mail an approved signup again. The server keys each mail; 403 RECENT_SIGN_IN_REQUIRED wants a step-up. */
  decideSignupReview: (userId: string, verb: SignupReviewVerb) =>
    request<SignupReviewDecision>('POST', `/v1/operator/signup-reviews/${encodeURIComponent(userId)}/${verb}`),
  /** MUT-461: an account by its exact email; no match is `account: null` (never a 404). */
  /** MUT-527: one page of every account, newest sign-in first; `q` is any part of the email or name. */
  /** MUT-757: `pilot` keeps the accounts that ever held a pilot grant, each with its first-scan / first-invoice ticks. */
  operatorAccounts: (page: { q: string; cursor: string | null; pilot?: boolean }, signal?: AbortSignal) =>
    request<OperatorAccountList>('GET', '/v1/operator/accounts', { query: { q: page.q, cursor: page.cursor, limit: OPERATOR_ACCOUNTS_PAGE, pilot: page.pilot ? '1' : undefined }, signal }),
  /** MUT-757: the grant form's accountant, by exact email (MUT-461's search); no match is `account: null`. */
  operatorAccountByEmail: (email: string, signal?: AbortSignal) => request<OperatorAccountSearch>('GET', '/v1/operator/accounts', { query: { email }, signal }),
  /** MUT-461: one account as the operator sees it; 404 details.reason ACCOUNT_NOT_FOUND when it's gone. */
  operatorAccount: (userId: string, signal?: AbortSignal) => request<OperatorAccountView>('GET', `/v1/operator/accounts/${encodeURIComponent(userId)}`, { signal }),
  /** MUT-461: disable or enable an account; the answer says what the disable ended. 403 RECENT_SIGN_IN_REQUIRED wants a step-up. */
  setOperatorAccountStatus: (userId: string, verb: 'disable' | 'enable') =>
    request<OperatorAccountStatusResponse>('POST', `/v1/operator/accounts/${encodeURIComponent(userId)}/${verb}`),
  /** MUT-461: sign an account out everywhere (sessions and connected agents). */
  revokeOperatorAccountSessions: (userId: string) => request<RevokeSessionsResponse>('POST', `/v1/operator/accounts/${encodeURIComponent(userId)}/sessions/revoke`),
  /** MUT-461: a one-time setup link, in this answer only; `lock` stops the password and signs out now. */
  issueOperatorSetupLink: (userId: string, body: { lock: boolean; validHours: number }) =>
    request<IssueSetupLinkResponse>('POST', `/v1/operator/accounts/${encodeURIComponent(userId)}/setup-link`, { body }),
  /** MUT-462: an account's billing grants, newest first, revoked ones included. */
  operatorBillingGrants: (userId: string, signal?: AbortSignal) =>
    request<OperatorBillingGrantList>('GET', `/v1/operator/accounts/${encodeURIComponent(userId)}/billing-grants`, { signal }),
  /** MUT-462: cover the person's own profiles; 409 OWN_ACCOUNT on your own. */
  createOperatorBillingGrant: (userId: string, body: OperatorCreateBillingGrantRequest) =>
    request<EntitlementGrant>('POST', `/v1/operator/accounts/${encodeURIComponent(userId)}/billing-grants`, { body }),
  revokeOperatorBillingGrant: (userId: string, grantId: string) =>
    request<Schemas['RevokeEntitlementGrantResponse']>('DELETE', `/v1/operator/accounts/${encodeURIComponent(userId)}/billing-grants/${encodeURIComponent(grantId)}`),
  /** MUT-462, MUT-2621: a feature on or off for the person, with why (idempotent). */
  setOperatorFeature: (userId: string, feature: string, on: boolean, reason: string) =>
    request<Schemas['OperatorFeatureStateResponse']>('PUT', `/v1/operator/accounts/${encodeURIComponent(userId)}/features/${encodeURIComponent(feature)}/state`, { body: { on, reason } }),
  /** MUT-764: whether the person may create customer accounts, their two daily limits and today's counts. */
  operatorProvisioning: (userId: string, signal?: AbortSignal) =>
    request<OperatorProvisioningApproval>('GET', `/v1/operator/accounts/${encodeURIComponent(userId)}/accountant-provisioning`, { signal }),
  /** MUT-764: approve (a full replace: a null limit is the default); needs a fresh step-up. */
  approveOperatorProvisioning: (userId: string, body: OperatorProvisioningRequest) =>
    request<OperatorProvisioningApproval>('PUT', `/v1/operator/accounts/${encodeURIComponent(userId)}/accountant-provisioning`, { body }),
  /** MUT-764: withdraw the approval; the limits are kept. */
  withdrawOperatorProvisioning: (userId: string) =>
    request<OperatorProvisioningApproval>('DELETE', `/v1/operator/accounts/${encodeURIComponent(userId)}/accountant-provisioning`),
  /** MUT-735 (ADR-281): Operator › Usage, read from the usage ledger; `month` absent = this month. */
  operatorUsageOverview: (month: string | undefined, signal?: AbortSignal) => request<OperatorUsageOverview>('GET', '/v1/operator/usage/overview', { query: { month }, signal }),
  operatorUsagePeople: (page: { month: string | undefined; filter: UsagePeopleFilter | undefined; cursor: string | null }, signal?: AbortSignal) =>
    request<OperatorUsagePeople>('GET', '/v1/operator/usage/people', { query: { month: page.month, filter: page.filter, cursor: page.cursor, limit: OPERATOR_ACCOUNTS_PAGE }, signal }),
  operatorAccountUsage: (userId: string, signal?: AbortSignal) => request<OperatorAccountUsage>('GET', `/v1/operator/accounts/${encodeURIComponent(userId)}/usage`, { signal }),
  /** MUT-585: the account's partner facts (his accepted partner terms, for the features section); 404 while the program is off. */
  operatorAccountPartner: (userId: string, signal?: AbortSignal) => request<OperatorAccountPartner>('GET', `/v1/operator/accounts/${encodeURIComponent(userId)}/partner`, { signal }),
  /** MUT-581 + MUT-1020: the partner funnel for a range, optionally one source (the organic baseline is never filtered). */
  operatorPartners: (query: PartnerReportQuery, signal?: AbortSignal) => request<PartnerReport>('GET', '/v1/operator/partners', { query: { ...query }, signal }),
  operatorPartnerReferrals: (partnerId: string, query: PartnerReportQuery, signal?: AbortSignal) =>
    request<PartnerReferralList>('GET', `/v1/operator/partners/${encodeURIComponent(partnerId)}/referrals`, { query: { ...query }, signal }),
  /** The export (needs a fresh step-up): the file and its name. */
  operatorPartnersCsv: async (query: PartnerReportQuery) => {
    const response = await send('GET', '/v1/operator/partners/export.csv', { query: { ...query }, accept: 'text/csv' });
    const filename = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? 'partners.csv';
    return { blob: await response.blob(), filename };
  },
  /** MUT-580: a new code for the partner; the old link opens nothing from then on (needs a fresh step-up). */
  operatorRotatePartnerLink: (userId: string) => request<PartnerLink>('POST', `/v1/operator/accounts/${encodeURIComponent(userId)}/partner-link/rotate`),
  /** MUT-1065: the current partner terms' status. */
  operatorPartnerTerms: (signal?: AbortSignal) => request<OperatorPartnerTerms>('GET', '/v1/operator/partner-terms', { signal }),
  /** MUT-1065: make the partner terms final or back to draft (needs a fresh step-up; 409 CONFLICT reason TERMS_ACCEPTED). */
  operatorSetPartnerTermsState: (state: PartnerTermsState) => request<OperatorPartnerTerms>('PUT', '/v1/operator/partner-terms/status', { body: { state } }),
  /** MUT-1108: pilot testers whose pilot ends within 30 days or is in its grace. */
  /** MUT-1232: every catalog moment with its switch and its 30 and 90 day numbers. */
  operatorMoments: (signal?: AbortSignal) => request<OperatorMoments>('GET', '/v1/operator/moments', { signal }),
  operatorMomentPerson: (email: string, signal?: AbortSignal) => request<OperatorMomentPerson>('GET', `/v1/operator/moments/person?email=${encodeURIComponent(email)}`, { signal }),
  /** MUT-1224: one moment on or off on every surface (idempotent; needs the operator step-up). */
  setOperatorMoment: (momentId: string, enabled: boolean) => request<Schemas['OperatorMomentSwitchResponse']>('PUT', `/v1/operator/moments/${encodeURIComponent(momentId)}`, { body: { enabled } }),
  /** MUT-1233: the monthly product-news issues; saving, approving and sending need the operator step-up. */
  operatorProductNews: (signal?: AbortSignal) => request<ProductNewsList>('GET', '/v1/operator/product-news', { signal }),
  saveOperatorProductNews: (month: string, draft: ProductNewsDraft) => request<ProductNewsIssue>('PUT', `/v1/operator/product-news/${month}`, { body: draft }),
  approveOperatorProductNews: (month: string) => request<ProductNewsIssue>('POST', `/v1/operator/product-news/${month}/approve`),
  sendOperatorProductNews: (month: string) => request<ProductNewsRun>('POST', `/v1/operator/product-news/${month}/send`),
  /** MUT-2052: what each campaign mail did (sent, bounced, clicked, converted, opted out). */
  operatorMail: (signal?: AbortSignal) => request<OperatorMailList>('GET', '/v1/operator/mail', { signal }),
  operatorPilotEnding: (signal?: AbortSignal) => request<OperatorPilotEnding>('GET', '/v1/operator/pilot-ending', { signal }),
  operatorUsageRoutes: (signal?: AbortSignal) => request<OperatorUsageRoutes>('GET', '/v1/operator/usage/routes', { signal }),
  /** The CSV export (needs a fresh step-up): the file and its name. */
  operatorUsageCsv: async (query: { view: UsageCsvView; month: string | undefined; filter: UsagePeopleFilter | undefined }) => {
    const response = await send('GET', '/v1/operator/usage/export.csv', { query, accept: 'text/csv' });
    const filename = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? `usage-${query.view}.csv`;
    return { blob: await response.blob(), filename };
  },
  /** MUT-460: the operator's passkey step-up (MUT-459): options for the system sheet, then the assertion. */
  operatorStepUpOptions: () => request<Schemas['PasskeySignInChallenge']>('POST', '/v1/operator/step-up/options'),
  operatorStepUp: (body: Schemas['PasskeySignInRequest']) => request<Schemas['OperatorStepUp']>('POST', '/v1/operator/step-up', { body }),
  /** MUT-434: the agent asking to connect, for the consent page (404 once answered or expired). */
  oauthRequest: (requestId: string, signal?: AbortSignal) => request<Schemas['OAuthAuthorizationRequest']>('GET', `/v1/oauth/requests/${encodeURIComponent(requestId)}`, { signal }),
  /** MUT-434: allow or deny; either way the answer is where to send the browser (409 when already answered). MUT-2237: an approve may narrow `scopes` and carry `acknowledgeUnverified`. */
  decideOauthRequest: (requestId: string, body: Schemas['OAuthDecisionRequest']) =>
    request<Schemas['OAuthDecision']>('POST', `/v1/oauth/requests/${encodeURIComponent(requestId)}/decision`, { body }),
  /** MUT-434: connected agents and the MCP address (403 FEATURE_NOT_ENABLED without agent_access). */
  listOauthGrants: (signal?: AbortSignal) => request<Schemas['OAuthGrantList']>('GET', '/v1/oauth/grants', { signal }),
  /** MUT-434: the agent loses access on its next call. */
  revokeOauthGrant: (grantId: string) => request<void>('DELETE', `/v1/oauth/grants/${encodeURIComponent(grantId)}`),
  /** MUT-1158: the person's own Claude switch. Off disconnects every agent they hold; on needs a fresh connect. */
  setAgentAccess: (on: boolean) => request<Schemas['AgentAccess']>('PUT', '/v1/me/agent-access', { body: { on } }),
  /** MUT-115: a single-use sign-in challenge (public). */
  passkeyChallenge: (signal?: AbortSignal) => request<Schemas['PasskeySignInChallenge']>('POST', '/v1/passkey-challenges', { signal }),
  signInWithPasskey: (body: Schemas['PasskeySignInRequest']) => request<OkJson<'/v1/sessions/passkey', 'post'>>('POST', PASSKEY_SIGN_IN_PATH, { body }),
  /** MUT-237: revokes every other session, web and device; this one stays signed in under a new cookie (MUT-262). */
  changePassword: (body: Schemas['ChangePasswordRequest']) => rotatingCredential(() => request<void>('POST', CHANGE_PASSWORD_PATH, { body })),
  /** MUT-333: starts 30 days of grace; every other session is signed out, this one sees only the closing page. */
  closeAccount: (body: Schemas['CloseAccountRequest']) => request<Schemas['CloseAccountResponse']>('POST', '/v1/me/closure', { body }),
  /** MUT-333: Keep my account, within the grace. Idempotent. */
  keepAccount: () => request<Schemas['KeepAccountResponse']>('DELETE', '/v1/me/closure'),
  /** MUT-235/236: the setup-link token travels in the body only, never in a URL. */
  /** MUT-769 (MUT-765 B9): the claim code of an accountant's link, before the password; 403 CLAIM_CODE_WRONG (`details.triesLeft`) or CLAIM_CODE_LOCKED. */
  checkClaimCode: (body: Schemas['SetupLinkClaimCodeRequest'], signal?: AbortSignal) =>
    request<Schemas['SetupLinkClaimCodeResponse']>('POST', '/v1/account-setup/claim-code', { body, signal }),
  checkSetupLink: (token: string, signal?: AbortSignal) =>
    request<SetupLinkCheck>('POST', '/v1/account-setup/check', { body: { token }, signal }),
  redeemSetupLink: (body: Schemas['SetupLinkRedeemRequest'], signal?: AbortSignal) =>
    request<SetupLinkRedeemed>('POST', '/v1/account-setup', { body, signal }),
  /** MUT-596 (MUT-595): whether an address is a Malafat office (404 when not, or when Sign in with Malafat is off). */
  malafatOffice: (tenant: string, signal?: AbortSignal) => request<Schemas['MalafatOffice']>('GET', '/v1/auth/malafat/office', { query: { tenant }, signal }),
  /** MUT-596: the result code Malafat's return carries in the fragment; single use. A signed_in answer sets the session cookie. */
  /** BAR-38: the Barmajiyat page's ID token for an MTB3A session: signed_in, or needs_link with what the link screens show. */
  /** BAR-77: a passkey sign-in that did not finish, for analytics (enums only). 204. */
  passkeyCeremony: (report: Schemas['PasskeyCeremonyReport']) => request<void>('POST', '/v1/auth/identity/passkey-ceremony', { body: report }),
  identitySignIn: (idToken: string) => request<IdentityState>('POST', '/v1/auth/identity', { body: { idToken, client: 'web' } }),
  identityLink: (body: { idToken: string; email: string; password?: string; code?: string; barmajiyatEmail?: string }) => request<IdentityState>('POST', '/v1/auth/identity/link', { body: { ...body, client: 'web' } }),
  identityLinkCode: (idToken: string, email: string) => request<{ sent: true; resendAfterSeconds: number }>('POST', '/v1/auth/identity/link/code', { body: { idToken, email, client: 'web' } }),
  /** The Barmajiyat door: links the account whose session is open. 403 RECENT_SIGN_IN_REQUIRED (PASSWORD_NEEDED) asks for its password. */
  barmajiyatLink: (body: Schemas['BarmajiyatLinkRequest']) => request<Me>('POST', '/v1/me/barmajiyat-link', { body }),
  /** MUT-2586: the token of the Barmajiyat page's `mode=confirm`; for 10 minutes this session needs no password to close the account. */
  confirmBarmajiyat: (idToken: string) => request<Schemas['BarmajiyatConfirmed']>('POST', '/v1/sessions/current/confirm', { body: { idToken } }),
  identitySignup: (body: Omit<Schemas['IdentitySignupRequest'], 'client'>) => request<IdentityState>('POST', '/v1/auth/identity/signup', { body: { ...body, client: 'web' } }),
  malafatExchange: (result: string) => request<MalafatSignInState>('POST', '/v1/auth/malafat/exchange', { body: { result } }),
  /** MUT-596: prove the MTB3A account that has the email, with its password or a passkey assertion. */
  malafatLink: (body: Schemas['MalafatLinkRequest']) => request<MalafatSignInState>('POST', '/v1/auth/malafat/link', { body }),
  /** MUT-835: the second step of the link's proof, for an account with two-step sign-in on. */
  malafatLinkTwoFactor: (body: Schemas['MalafatLinkTwoFactorRequest']) => request<MalafatSignInState>('POST', '/v1/auth/malafat/link/two-factor', { body }),
  /** MUT-596: consent; creates or links the account and signs in. */
  malafatConsent: (body: MalafatConsentRequest) => request<MalafatSignInState>('POST', '/v1/auth/malafat/consent', { body }),
  /** MUT-596 (MUT-593): Malafat's connections, one per firm (404 while Malafat access is off on this server). */
  listConnectedApps: (signal?: AbortSignal) => request<Schemas['ConnectedAppList']>('GET', '/v1/me/connected-apps', { signal }),
  /** MUT-2620: the apps connected to the businesses the person owns. */
  listBusinessApps: (signal?: AbortSignal) => request<Schemas['BusinessAppList']>('GET', '/v1/me/business-apps', { signal }),
  /** MUT-596: ends every connection of that app in that firm; its next call fails. */
  revokeConnectedApp: (grantId: string) => request<void>('DELETE', `/v1/me/connected-apps/${encodeURIComponent(grantId)}`),
  /** MUT-596: who is on the profile (a Malafat firm's seats, managed in Malafat). MUT-1893: an owner also gets who is on the business's Barmajiyat team with no role here. */
  profileMembers: (profileId: string, signal?: AbortSignal) => request<ProfileMembers>('GET', '/v1/members?include=team', { profileId, signal }),
  /** MUT-1893: a first role for somebody on the business's Barmajiyat team. */
  addTeamMember: (profileId: string, body: Schemas['AddTeamMemberRequest']) => request<Schemas['MemberRole']>('POST', '/v1/members', { profileId, body }),
  businessSummary: (profileId: string, signal?: AbortSignal) => request<BusinessSummary>('GET', '/v1/business-summary', { profileId, signal }),
  // MUT-1130 (MUT-306): a firm owner invites, re-sends, withdraws, re-roles and removes; an invitee checks, redeems, accepts or declines.
  inviteFirmMember: (profileId: string, body: FirmInviteRequest) => request<FirmInviteSent>('POST', '/v1/members/invitations', { profileId, body }),
  resendFirmInvite: (profileId: string, invitationId: string) =>
    request<FirmInviteSent>('POST', `/v1/members/invitations/${encodeURIComponent(invitationId)}/resend`, { profileId }),
  revokeFirmInvite: (profileId: string, invitationId: string) => request<void>('POST', `/v1/members/invitations/${encodeURIComponent(invitationId)}/revoke`, { profileId }),
  setMemberRole: (profileId: string, userId: string, role: FirmRole) =>
    request<Schemas['MemberRole']>('PATCH', `/v1/members/${encodeURIComponent(userId)}`, { profileId, body: { role } }),
  removeMember: (profileId: string, userId: string) => request<void>('DELETE', `/v1/members/${encodeURIComponent(userId)}`, { profileId }),
  checkFirmInvitation: (token: string, signal?: AbortSignal) => request<FirmInvitationCheck>('POST', '/v1/invitations/check', { body: { token }, signal }),
  redeemFirmInvitation: (body: FirmInvitationRedeemRequest) => request<Schemas['FirmInvitationRedeemed']>('POST', '/v1/invitations/redeem', { body }),
  acceptFirmInvitation: (invitationId: string) => request<FirmInvitationAccepted>('POST', `/v1/invitations/${encodeURIComponent(invitationId)}/accept`),
  declineFirmInvitation: (invitationId: string) => request<void>('POST', `/v1/invitations/${encodeURIComponent(invitationId)}/decline`),
  /** MUT-368: which self-service doors this server opens (public; says nothing about any account). */
  selfService: (signal?: AbortSignal) => request<SelfServiceDoors>('GET', '/v1/self-service', { signal }),
  /** MUT-366/368: always 202 {status:"sent"} for an address, whatever exists; 404 while signup is closed. */
  /** MUT-583: the partner's own Partner tab (404 unless he is an active partner). */
  partner: (signal?: AbortSignal) => request<PartnerView>('GET', '/v1/partner', { signal }),
  /** MUT-585/583: accept the current partner terms (idempotent; 409 TERMS_VERSION_STALE names the current one; 409 TERMS_NOT_FINAL while a draft, MUT-1065). */
  acceptPartnerTerms: (body: PartnerTermsAcceptRequest) => request<Schemas['PartnerTermsAccepted']>('POST', '/v1/partner/terms', { body }),
  /** MUT-580: whether a partner's /join code opens a link now (public; never names the partner). */
  joinCode: (code: string, signal?: AbortSignal) => request<Schemas['JoinCodeCheck']>('GET', `/v1/join/${encodeURIComponent(code)}`, { signal }),
  signup: (body: SignupRequest, signal?: AbortSignal) => request<Schemas['SelfServiceAccepted']>('POST', '/v1/signups', { body, signal }),
  /**
   * MUT-2319 (ADR-724): the terms version the sign-up boxes name. No signed-out route says it, so this asks POST /v1/signups
   * with a version that cannot be current: the server checks `consent` before the bot check, mails nothing, and answers
   * 409 TERMS_VERSION_STALE naming `details.current`. Null when it cannot be learnt (the caller then waits for a real 409).
   */
  currentTermsVersion: async (signal?: AbortSignal): Promise<string | null> => {
    try {
      await api.signup({ email: 'terms-probe@example.com', turnstileToken: 'terms-probe', consent: { termsVersion: '1970-01-01', marketingEmail: false } }, signal);
    } catch (error) {
      const current = error instanceof ApiError && error.code === 'TERMS_VERSION_STALE' ? (error.details as { current?: unknown } | null)?.current : null;
      return typeof current === 'string' ? current : null;
    }
    return null;
  },
  /** MUT-366/368: always 202 {status:"sent"}; mails a link only to an account that can use one. */
  recoverAccount: (body: AccountRecoveryRequest, signal?: AbortSignal) =>
    request<Schemas['SelfServiceAccepted']>('POST', '/v1/account-recovery', { body, signal }),
  /** MUT-618: always 202 {status:"sent"}; mails a code only to an account that could sign in. */
  requestSignInCode: (body: SignInCodeRequest, signal?: AbortSignal) => request<Schemas['SelfServiceAccepted']>('POST', '/v1/sign-in-codes', { body, signal }),
  /** MUT-618: 401 SIGN_IN_CODE_WRONG / _EXPIRED / _TOO_MANY_TRIES, 403 ACCOUNT_UNDER_REVIEW, 429. */
  signInWithCode: (body: Schemas['CodeSignInRequest']) => request<OkJson<'/v1/sessions/code', 'post'>>('POST', CODE_SIGN_IN_PATH, { body }),
  /** MUT-710 (D2): the second step of a sign-in the first step began (TWO_FACTOR_REQUIRED); answers what the first step would have. */
  finishTwoFactorSignIn: (body: Schemas['TwoFactorFinishRequest']) => request<OkJson<'/v1/sessions/two-factor', 'post'>>('POST', TWO_FACTOR_SIGN_IN_PATH, { body }),
  /** MUT-710 (D5): mail a new code for an email-method challenge (once per 30 s, 5 per challenge; 429 past it). */
  resendTwoFactorCode: (challengeToken: string) => request<Schemas['TwoFactorEmailCodeResponse']>('POST', '/v1/two-factor/email-code', { body: { challengeToken } }),
  /** MUT-710 (D11): a challenge for a setup link's person, before the new password (the email method mails its code now). */
  setupLinkTwoFactor: (token: string) => request<Schemas['SetupLinkTwoFactor']>('POST', '/v1/account-setup/two-factor', { body: { token } }),
  /** MUT-710 (D8): whether two-step sign-in is on, how, and how many recovery codes are left. */
  twoFactorState: (signal?: AbortSignal) => request<Schemas['TwoFactorState']>('GET', '/v1/me/two-factor', { signal }),
  /** MUT-710: a challenge for the signed-in person's current second step, needed to switch, renew codes or turn off. */
  twoFactorChallenge: () => request<TwoFactorChallenge>('POST', '/v1/me/two-factor/challenge'),
  /** MUT-710 (D8): starts turning it on (or switching method); confirm within 10 minutes. */
  startTwoFactorEnrolment: (body: Schemas['TwoFactorEnrolmentRequest']) => request<Schemas['TwoFactorEnrolment']>('POST', '/v1/me/two-factor/enrolment', { body }),
  /** MUT-710 (D8): turns it on; the ten recovery codes are in this answer only. Other sessions are signed out. */
  confirmTwoFactorEnrolment: (body: Schemas['TwoFactorConfirmRequest']) => request<Schemas['TwoFactorRecoveryCodes']>('POST', '/v1/me/two-factor/enrolment/confirm', { body }),
  /** MUT-710 (D9): ten new recovery codes; the old ones stop working. */
  renewRecoveryCodes: (body: Schemas['TwoFactorManageRequest']) => request<Schemas['TwoFactorRecoveryCodes']>('POST', '/v1/me/two-factor/recovery-codes', { body }),
  /** MUT-710 (D8): 409 TWO_FACTOR_REQUIRED_FOR_ISSUING while a profile the person owns issues or is connected to the Tax Authority. */
  turnOffTwoFactor: (body: Schemas['TwoFactorManageRequest']) => request<void>('DELETE', '/v1/me/two-factor', { body }),
  /** MUT-191: off replaces; dismissals are added to what the account holds. */
  /** MUT-684 (D18): the signed-in person's language, which emails and pushes follow. */
  changeLocale: (locale: 'en' | 'ar' | 'he') => request<{ locale: 'en' | 'ar' | 'he' }>('PATCH', '/v1/me/locale', { body: { locale } }),
  changeMalafatSuggestions: (body: MalafatSuggestionsChange) => request<MalafatSuggestions>('PATCH', '/v1/me/malafat-suggestions', { body }),
  /** MUT-535 (D7): whether the monthly summary mail reaches the signed-in person (You › Account's switch). */
  monthlySummaryMail: (signal?: AbortSignal) => request<Schemas['MonthlySummaryMail']>('GET', '/v1/me/monthly-summary-mail', { signal }),
  /** MUT-1115 (MUT-1112): one answer to a person-scope consent, kept with the account; answers the consent as /v1/me shows it. */
  answerConsent: (consentId: string, body: Schemas['AnswerConsentRequest']) => request<Schemas['ConsentState']>('PUT', `/v1/me/consents/${consentId}`, { body }),
  /** MUT-1013: AI receipt reading on or off; `readFirst` (the review offer) names the To-review receipt to read first. */
  setReceiptAi: (body: Schemas['SetReceiptAiRequest']) => request<Schemas['ReceiptAi']>('PUT', '/v1/me/receipt-ai', { body }),
  /** MUT-1647: Not now (or accept) on the AI reading ask due now; `approach` must be `receiptAi.ask` (409 ASK_NOT_DUE otherwise). */
  answerReceiptAiAsk: (answer: 'later' | 'accept', approach: 'start' | 'review' | 'home') =>
    request<Schemas['PromptState']>('POST', '/v1/me/prompts/receiptAi/answer', { body: { answer, approach } }),
  /** MUT-1013: "Not now" on the review's offer, answered once for every device. */
  dismissReceiptAiOffer: () => request<Schemas['ReceiptAi']>('POST', '/v1/me/receipt-ai/offer-dismissed', {}),
  setMonthlySummaryMail: (on: boolean) => request<Schemas['MonthlySummaryMail']>('PATCH', '/v1/me/monthly-summary-mail', { body: { on } }),
  /** MUT-787 (ADR-363): You › Account's business switch; only `business` (the accountant role is the operator's). */
  /** MUT-675/676 (ADR-344): the Get started steps that apply to the person, which are done, and whether they dismissed the card. */
  getStarted: (signal?: AbortSignal) => request<Schemas['GetStarted']>('GET', '/v1/me/get-started', { signal }),
  /** MUT-611 (ADR-384): the one feature prompt to offer now on the portal, or null. */
  nextPrompt: (signal?: AbortSignal) => request<Schemas['NextPromptResponse']>('GET', '/v1/me/prompts/next?surface=portal', { signal }),
  /** MUT-1226 (ADR-443): the one moment to show now, or null (`exclude`: ids this page cannot render now). */
  nextMoment: (query: { slot: 'after_save' | 'idle' | 'launch'; entry: 'app' | 'deeplink'; candidates: readonly string[]; exclude: readonly string[]; profileId?: string | null }, signal?: AbortSignal) => {
    const params = new URLSearchParams({ surface: 'portal', slot: query.slot, entry: query.entry });
    if (query.profileId) params.set('profileId', query.profileId);
    if (query.candidates.length > 0) params.set('candidates', query.candidates.join(','));
    if (query.exclude.length > 0) params.set('exclude', query.exclude.join(','));
    return request<Schemas['MomentsNextResponse']>('GET', `/v1/me/moments/next?${params.toString()}`, { signal });
  },
  /** MUT-1226: shown / answered / suppressed rows; idempotent per clientEventId. */
  postMomentEvents: (events: Schemas['MomentEventInput'][]) => request<Schemas['MomentEventsResponse']>('POST', '/v1/me/moments/events', { body: { events } }),
  /** MUT-611: Show me how = accept, Not now = stop; each ends the prompt for good, on every device. */
  /** MUT-1152 (MUT-1151): every security alert up to `through` (the newest shown one's `at`) leaves Me. Idempotent. */
  securityAlertsSeen: (through: string) => request<void>('POST', '/v1/me/security-alerts/seen', { body: { through } }),
  answerFeaturePrompt: (key: string, answer: 'accept' | 'stop') => request<Schemas['PromptState']>('POST', `/v1/me/prompts/${encodeURIComponent(key)}/answer`, { body: { answer } }),
  /** MUT-1432: Hide (`stop`) or its Undo on an empty page's guide row, `emptyGuide.<page>`. */
  answerEmptyGuide: (key: string, answer: 'stop' | 'undo') => request<Schemas['PromptState']>('POST', `/v1/me/prompts/${encodeURIComponent(key)}/answer`, { body: { answer } }),
  /** Dismiss the card for good, on every device; idempotent, so no Idempotency-Key. The steps stay listed for the hub. */
  dismissGetStarted: () => request<Schemas['GetStarted']>('POST', '/v1/me/get-started/dismiss'),
  /** MUT-1075: the address, your addresses and this month's count; `profileId` (an accountant's client) shows only that profile's. 404: receipts by email is off for you. */
  receiptEmail: (profileId?: string, signal?: AbortSignal) => request<ReceiptEmail>('GET', '/v1/receipt-email', { query: { profileId }, signal }),
  /** MUT-1077: the first-run card was dismissed (once per person, every device). */
  setReceiptEmailEnabled: (enabled: boolean) => request<Schemas['ReceiptEmailEnabled']>('PUT', '/v1/receipt-email/enabled', { body: { enabled } }),
  receiptEmailIntroSeen: () => request<Schemas['ReceiptEmailIntroSeen']>('POST', '/v1/receipt-email/intro-seen'),
  receiptEmailArrivals: (signal?: AbortSignal) => request<Schemas['ReceiptEmailArrivals']>('GET', '/v1/receipt-email/arrivals', { signal }),
  addReceiptEmailSender: (body: Schemas['AddReceiptEmailSenderRequest'], idempotencyKey: string) => request<ReceiptEmailSender>('POST', '/v1/receipt-email/senders', { body, idempotencyKey }),
  resendReceiptEmailSender: (senderId: string) => request<ReceiptEmailSender>('POST', `/v1/receipt-email/senders/${encodeURIComponent(senderId)}/resend`),
  moveReceiptEmailSender: (senderId: string, profileId: string) => request<ReceiptEmailSender>('PATCH', `/v1/receipt-email/senders/${encodeURIComponent(senderId)}`, { body: { profileId } }),
  removeReceiptEmailSender: (senderId: string) => request<void>('DELETE', `/v1/receipt-email/senders/${encodeURIComponent(senderId)}`),
  /** MUT-1075: the verification link's token (its #fragment), signed in or out. */
  verifyReceiptEmailSender: (token: string) => request<VerifyReceiptEmailSenderResponse>('POST', '/v1/receipt-email/verify', { body: { token } }),
  /** MUT-535 (D8): the mail's opt-out page; the token from the link's fragment, in the body. 404: the link no longer works. */
  mailPreference: (token: string, on: boolean) => request<Schemas['MonthlySummaryMail']>('POST', '/v1/mail-preferences/monthly-summary', { body: { token, on } }),
  /** MUT-1004 (MUT-1002): the daily check-in: email, time, days, whether it is offered, live phones, whether to show the offer. */
  dailyCheckin: (signal?: AbortSignal) => request<Schemas['DailyCheckinPrefs']>('GET', '/v1/me/reminders/daily-checkin', { signal }),
  updateDailyCheckin: (body: Schemas['UpdateDailyCheckinRequest']) => request<Schemas['DailyCheckinPrefs']>('PUT', '/v1/me/reminders/daily-checkin', { body }),
  /** MUT-1004: the person's soft asks (MUT-603) and whether each is due. */
  userPrompts: (signal?: AbortSignal) => request<Schemas['UserPromptsResponse']>('GET', '/v1/me/prompts', { signal }),
  /** MUT-1004: the check-in ask's soft answer (Not now hides it 14 days, at most 3; Turn on and stop end it). */
  answerCheckinPrompt: (answer: 'later' | 'accept' | 'stop') => request<Schemas['PromptState']>('POST', '/v1/me/prompts/dailyCheckin/answer', { body: { answer } }),
  /** MUT-604 (MUT-603): the profile's rhythm, current and previous period, counts, accountant state and soft asks. */
  periodStatus: (profileId: string, signal?: AbortSignal) => request<Schemas['PeriodStatusResponse']>('GET', `/v1/profiles/${encodeURIComponent(profileId)}/period-status`, { signal }),
  /** MUT-604: the owner says how often the accountant wants the records; 409 SET_BY_ACCOUNTANT when the accountant chose it. */
  setReportingRhythm: (profileId: string, body: Schemas['SetReportingRhythmRequest']) => request<Schemas['ReportingRhythm']>('PUT', `/v1/profiles/${encodeURIComponent(profileId)}/reporting-rhythm`, { body }),
  /** MUT-604: a profile's soft ask (`rhythm`, `inviteAccountant`): Later hides it 30 days (at most 3), Save/Not sure end it. */
  answerProfilePrompt: (profileId: string, key: 'rhythm' | 'inviteAccountant', answer: 'later' | 'accept' | 'stop') =>
    request<Schemas['PromptState']>('POST', `/v1/profiles/${encodeURIComponent(profileId)}/prompts/${key}/answer`, { body: { answer } }),
  /** MUT-604: the person's reminder kinds, best time and days off (mirrors the phone). */
  reminderPrefs: (signal?: AbortSignal) => request<Schemas['ReminderPrefs']>('GET', '/v1/me/reminders', { signal }),
  updateReminderPrefs: (body: Schemas['UpdateReminderPrefsRequest']) => request<Schemas['ReminderPrefs']>('PUT', '/v1/me/reminders', { body }),
  /** MUT-615: the reminder mail categories (You › Notifications' Email group). */
  mailPrefs: (signal?: AbortSignal) => request<Schemas['MailPrefs']>('GET', '/v1/me/mail-prefs', { signal }),
  setMailPref: (category: MailCategory, on: boolean) => request<Schemas['MailCategoryState']>('PUT', '/v1/me/mail-prefs', { body: { category, on } }),
  /** MUT-615: the mail-off page of a reminder mail category; 404: the link no longer works. */
  categoryMailPreference: (token: string, category: MailCategory, on: boolean) => request<Schemas['MailCategoryState']>('POST', '/v1/mail-preferences/category', { body: { token, category, on } }),
  /** MUT-2053: "Stop all marketing mail" on the weekly guide's mail-off page; 404: the link no longer works. */
  marketingOff: (token: string) => request<Schemas['OfferMail']>('POST', '/v1/mail-preferences/marketing-off', { body: { token } }),
  /** MUT-2052: the portal path a campaign mail's `/go/<token>` link leads to; always one, whatever the token. */
  openMailLink: (token: string) => request<Schemas['MailLinkTarget']>('POST', `/v1/mail-links/${encodeURIComponent(token)}`),
  /** ADR-279: the come-back offer's unsubscribe page (promotional mail only). */
  offerMailPreference: (token: string, on: boolean) => request<Schemas['OfferMail']>('POST', '/v1/mail-preferences/offers', { body: { token, on } }),
  /** MUT-418: answer the first-run trial step, or hide the Home trial banner for 3 days. */
  changeTrialPrompt: (action: TrialPromptAction) => request<TrialPrompt>('PATCH', '/v1/me/trial-prompt', { body: { action } }),
  /** MUT-324: the signed-in person accepts the current terms, read in `locale`. Idempotent per version. */
  acceptTerms: (body: Schemas['TermsAcceptanceRequest']) => request<Schemas['TermsStatus']>('POST', '/v1/me/terms-acceptance', { body }),
  /** MUT-362: Settings › Billing. Person-level: no profile header; signed in only. */
  billing: (options: { signal?: AbortSignal } = {}) => request<BillingOverview>('GET', '/v1/billing', { signal: options.signal }),
  /** Null where businesses aren't billed one by one (404). */
  billingBusinesses: (options: { signal?: AbortSignal } = {}) =>
    request<Schemas['BusinessBills']>('GET', '/v1/billing/businesses', { signal: options.signal }).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }),
  previewPack: (profileId: string, pack: BusinessPackName, quantity: number) => request<BusinessPackPreview>('POST', `/v1/billing/businesses/${profileId}/packs/${pack}/preview`, { body: { quantity } }),
  /** `carriedMinor`: the preview's (MUT-2827). When more is owed by now it is refused with PRICE_CHANGED. */
  putPack: (profileId: string, pack: BusinessPackName, quantity: number, carriedMinor?: number) => request<BusinessBill>('PUT', `/v1/billing/businesses/${profileId}/packs/${pack}`, { body: { quantity, ...(carriedMinor ? { carriedMinor } : {}) } }),
  removePack: (profileId: string, pack: BusinessPackName) => request<BusinessBill>('DELETE', `/v1/billing/businesses/${profileId}/packs/${pack}`),
  startCheckout: (body: CheckoutSessionRequest) => request<BillingRedirect>('POST', '/v1/billing/checkout-session', { body }),
  openBillingPortal: (body: Schemas['PortalSessionRequest']) => request<BillingRedirect>('POST', '/v1/billing/portal-session', { body }),
  /** MUT-533 (D5): back from Stripe's card form, pay the past-due invoice on the card just saved. */
  retryCardPayment: () => request<Schemas['CardRetryResponse']>('POST', '/v1/billing/card-retry'),
  /** MUT-531: what switching to yearly charges today, then the switch at that preview's proration date. */
  yearlySwitchPreview: (options: { signal?: AbortSignal } = {}) => request<YearlySwitchPreview>('GET', '/v1/billing/yearly-switch', { signal: options.signal }),
  switchToYearly: (body: Schemas['YearlySwitchRequest']) => request<YearlySwitchResult>('POST', '/v1/billing/yearly-switch', { body }),
  /** MUT-532: the cancel flow: what it may offer, pause, Resume now, cancel, Keep my plan, the stay offer. */
  billingRetention: (options: { signal?: AbortSignal } = {}) => request<BillingRetention>('GET', '/v1/billing/retention', { signal: options.signal }),
  pausePlan: (body: Schemas['PauseRequest']) => request<PauseResult>('POST', '/v1/billing/pause', { body }),
  endPause: () => request<PauseEndResult>('DELETE', '/v1/billing/pause'),
  cancelPlan: (body: Schemas['CancellationRequest']) => request<CancellationResult>('POST', '/v1/billing/cancellation', { body }),
  keepPlan: () => request<CancellationResult>('DELETE', '/v1/billing/cancellation'),
  takeStayOffer: (body: Schemas['StayOfferRequest']) => request<StayOfferResult>('POST', '/v1/billing/stay-offer', { body }),
  /** MUT-731 (ADR-284): Continue free on Starter after a cancel. */
  chooseStarter: () => request<Schemas['StarterChoice']>('POST', '/v1/billing/starter'),
  /** MUT-731 (Basel Q5): the business kept active on Starter. */
  setActiveBusinesses: (organizationIds: string[]) => request<Schemas['ActiveBusinesses']>('PUT', '/v1/billing/active-businesses', { body: { organizationIds } }),
  /** MUT-755 (ADR-296): the pilot Welcome was closed (Later, its action or ✕); idempotent, the first instant is kept. */
  pilotWelcomeSeen: () => request<Schemas['PilotWelcomeSeen']>('POST', '/v1/billing/pilot-welcome'),
  /** MUT-1215 (ADR-440): a client saw the grace end; the first call answers `first: true` (that client sends `pilot_dropped_to_starter`), later ones `false`. */
  pilotDroppedSeen: () => request<Schemas['PilotDroppedSeen']>('POST', '/v1/billing/pilot-dropped-seen'),
  /** MUT-777 (ADR-333): the tester's one yes to watched sessions; idempotent, the first yes is kept. */
  pilotWatchConsent: () => request<Schemas['PilotWatchConsent']>('POST', '/v1/billing/pilot-watch-consent'),
  /** MUT-734: what a change to `plan` would do (the amount charged now, or the date and the businesses to keep). */
  previewPlanChange: (plan: Schemas['PlanChangeTarget']) => request<Schemas['PlanChangePreview']>('POST', '/v1/billing/plan-change/preview', { body: { plan } }),
  /** MUT-734: change plan at the preview's `prorationAt` and amount; past the target's business count, the ones kept. */
  changePlan: (body: Schemas['PlanChangeRequest']) => request<Schemas['PlanChangeResult']>('POST', '/v1/billing/plan-change', { body }),
  /** MUT-733: take the once-ever over-cap gift for a meter at its cap (a partner names the business: the owner's gift). */
  acceptOverCapGift: (body: Schemas['OverCapGiftRequest']) => request<Schemas['OverCapGift']>('POST', '/v1/billing/over-cap-gift', { body }),
  /** MUT-734: take a scheduled change back before its day. */
  undoPlanChange: () => request<{ change: Schemas['PlanChange'] }>('DELETE', '/v1/billing/plan-change'),

  organizationSummary: (profileId: string, query: Query<'/v1/summaries/organization'> = {}) =>
    request<Get<'/v1/summaries/organization'>>('GET', '/v1/summaries/organization', { profileId, query }),
  customerSummary: (profileId: string, customerId: string) =>
    request<Get<'/v1/summaries/customers/{customerId}'>>('GET', `/v1/summaries/customers/${encodeURIComponent(customerId)}`, { profileId }),
  customers: (profileId: string, query: Query<'/v1/customers'> = {}) =>
    request<Get<'/v1/customers'>>('GET', '/v1/customers', { profileId, query }),
  /** MUT-286: the client picker's Add «name», on a profile the person owns (session `customers:write`, MUT-65). */
  createCustomer: (profileId: string, body: CreateCustomerRequest, idempotencyKey: string) =>
    request<Customer>('POST', '/v1/customers', { profileId, body, idempotencyKey }),
  /** MUT-642: a client's VAT or company number and address, with the version read (If-Match). */
  updateCustomer: (profileId: string, customerId: string, version: number, body: UpdateCustomerRequest) =>
    request<Customer>('PATCH', `/v1/customers/${encodeURIComponent(customerId)}`, { profileId, body, ifMatchVersion: String(version) }),
  /** MUT-642: a company or nonprofit by its number. */
  businessLookup: (profileId: string, number: string) =>
    request<BusinessLookup>('GET', '/v1/business-lookup', { profileId, query: { number } }),
  /** MUT-646: the invoicing setup. Every call is 404 where issuing is off for the profile. */
  /** MUT-727: `returnTo` (a page of this portal) rides on a Partner's Fix in Malafat links, so Malafat can send the person back. */
  issuingSetup: (profileId: string, signal?: AbortSignal, returnTo?: string) => request<IssuingSetup>('GET', '/v1/issuing/setup', { profileId, signal, ...(returnTo ? { query: { returnTo } } : {}) }),
  issuingIntroSeen: (profileId: string) => request<IssuingSetup>('POST', '/v1/issuing/setup/intro-seen', { profileId }),
  issuer: (profileId: string, signal?: AbortSignal) => request<IssuerDetails>('GET', '/v1/issuer', { profileId, signal }),
  /** MUT-1868: the jurisdiction pack's rules for the issue drawer (404 where issuing is off). */
  issuingRules: (profileId: string, signal?: AbortSignal) => request<IssuingRules>('GET', '/v1/issuing/rules', { profileId, signal }),
  /** MUT-2141: the document type the issue form opens on, for a client or (none) the business. */
  typeSuggestion: (profileId: string, customerId: string | undefined, signal?: AbortSignal) =>
    request<TypeSuggestion>('GET', '/v1/issuing/type-suggestion', { profileId, signal, ...(customerId ? { query: { customerId } } : {}) }),
  /** No version creates the details; a version replaces them (409 VERSION_MISMATCH when stale). */
  saveIssuer: (profileId: string, version: number | null, body: IssuerDetailsRequest) =>
    request<IssuerDetails>('PUT', '/v1/issuer', { profileId, body, ...(version === null ? {} : { ifMatchVersion: String(version) }) }),
  /** MUT-2791: phone, email and website while there are no issuer details; those take them when created (409 once they exist). */
  holdBusinessContacts: (profileId: string, body: HoldContactsRequest) => request<BusinessBrand>('PUT', '/v1/business-brand/contacts', { profileId, body }),
  saveIssuerDefaults: (profileId: string, version: number, body: IssuerDefaultsRequest) =>
    request<IssuerDetails>('PUT', '/v1/issuer/defaults', { profileId, body, ifMatchVersion: String(version) }),
  /** MUT-1883: the business profile as one record (404 on a personal profile). */
  businessBrand: (profileId: string, signal?: AbortSignal) => request<BusinessBrand>('GET', '/v1/business-brand', { profileId, signal }),
  /** MUT-1883: a partial update of the brand's own fields; `version` is the record's (409 VERSION_MISMATCH when stale, BRAND_IMPORT_PENDING while a pack is kept). */
  saveBusinessBrand: (profileId: string, version: number, body: BusinessBrandUpdate) => request<BusinessBrand>('PUT', '/v1/business-brand', { profileId, body, ifMatchVersion: String(version) }),
  issuingSettings: (profileId: string, signal?: AbortSignal) => request<IssuingSettings>('GET', '/v1/issuing/settings', { profileId, signal }),
  /** MUT-2171 (MUT-2143): the owner's Document types switches (null returns one to what the records say). */
  patchIssuingSettings: (profileId: string, body: IssuingSettingsPatch) => request<IssuingSettings>('PATCH', '/v1/issuing/settings', { profileId, body }),
  /** MUT-2171: the first number of a type, before any document of it exists (the footer's Change on a first delivery note). */
  setStartingNumber: (profileId: string, docType: IssuedDocType, start: number) => request<unknown>('PUT', `/v1/issuing/starting-numbers/${docType}`, { profileId, body: { start } }),
  answerNumbering: (profileId: string, body: IssuingNumberingRequest) => request<IssuingSetup>('PUT', '/v1/issuing/numbering', { profileId, body }),
  /** The current logo's bytes; 404 when there is none. */
  issuerLogo: async (profileId: string, signal?: AbortSignal) => (await send('GET', '/v1/issuer/logo', { profileId, signal, accept: 'image/png, image/jpeg' })).blob(),
  /** A PNG or JPEG of at most 256 KB (413 beyond; 422 LOGO_NOT_AN_IMAGE when it isn't one). */
  saveIssuerLogo: (profileId: string, file: Blob) => request<void>('PUT', '/v1/issuer/logo', { profileId, file }),
  removeIssuerLogo: (profileId: string) => request<void>('DELETE', '/v1/issuer/logo', { profileId }),
  /** MUT-1615 (MUT-1633 routes): the signature and stamp images, a PNG or JPEG of at most 256 KB like the logo. */
  saveIssuerSignImage: (profileId: string, kind: SignImageKind, file: Blob) => request<void>('PUT', `/v1/issuer/${kind}`, { profileId, file }),
  removeIssuerSignImage: (profileId: string, kind: SignImageKind) => request<void>('DELETE', `/v1/issuer/${kind}`, { profileId }),
  issuerSignImage: async (profileId: string, kind: SignImageKind, signal?: AbortSignal) => (await send('GET', `/v1/issuer/${kind}`, { profileId, signal, accept: 'image/png, image/jpeg' })).blob(),
  /** MUT-1615: a fixed sample document in the unsaved letterhead choices, as a draft PDF (404 while the second look is off). */
  letterheadPreviewPdf: async (profileId: string, body: LetterheadPreviewRequest, signal?: AbortSignal): Promise<Blob & { pageCount: number | null }> => {
    const response = await send('POST', '/v1/issuing/letterhead/preview/pdf', { profileId, body, signal, accept: 'application/pdf' });
    // MUT-2106: the sample's page count is the server's (X-Page-Count), the one source for the chip (MUT-2107).
    // Not an amount: a page count.
    // eslint-disable-next-line no-restricted-syntax
    const count = Number(response.headers.get('X-Page-Count'));
    return Object.assign(await response.blob(), { pageCount: Number.isInteger(count) && count > 0 ? count : null });
  },
  /** MUT-570: issued documents. Every call is 404 where issuing is off for the profile. */
  /** MUT-571: the profile's Tax Authority connection; 404 where this server has none configured. */
  /** MUT-574: a draft check; keeps nothing. 409 TAX_AUTHORITY_NOT_CONNECTED, 422 ISSUER_DETAILS_REQUIRED / ALLOCATION_NUMBER_INVALID, 404 TAX_AUTHORITY_OFF. */
  allocationCheck: (profileId: string, body: AllocationCheckRequest, signal?: AbortSignal) => request<AllocationCheck>('POST', '/v1/allocation-numbers/check', { profileId, body, signal }),
  /** MUT-574 phase 2: the same check for a saved expense; the expense keeps the answer (`allocationCheck`). */
  expenseAllocationCheck: (profileId: string, expenseId: string, body: AllocationCheckExpenseRequest = {}) =>
    request<AllocationCheck>('POST', `/v1/expenses/${encodeURIComponent(expenseId)}/allocation-check`, { profileId, body }),
  taxAuthorityStatus: (profileId: string, signal?: AbortSignal) => request<TaxAuthorityStatus>('GET', '/v1/issuing/tax-authority', { profileId, signal }),
  /** The Tax Authority's sign-in address for this profile (state signed, 10 minutes). */
  taxAuthorityConnect: (profileId: string) => request<Schemas['TaxAuthorityConnect']>('POST', '/v1/issuing/tax-authority/connect', { profileId }),
  taxAuthorityDisconnect: (profileId: string) => request<void>('DELETE', '/v1/issuing/tax-authority', { profileId }),
  /** MUT-1321: send a period's unified files to the Tax Authority (owner; 409/422/502 carry a `reason`). */
  uniformFileSend: (profileId: string, body: { from: string; to: string }) => request<UniformFileTransmission>('POST', '/v1/issuing/uniform-file/transmissions', { profileId, body }),
  uniformFileTransmissions: (profileId: string, signal?: AbortSignal) => request<Schemas['UniformFileTransmissionList']>('GET', '/v1/issuing/uniform-file/transmissions', { profileId, signal }),
  /** Reads the Tax Authority's answer for one send now and stores it. */
  uniformFileRefresh: (profileId: string, id: string) => request<UniformFileTransmission>('POST', `/v1/issuing/uniform-file/transmissions/${id}/refresh`, { profileId, body: {} }),
  /** MUT-647: invoices issued elsewhere, attached to an Owed or a Received (404 where issuing is off). */
  externalInvoices: (profileId: string, entryKind: ExternalEntryKind, entryIds: readonly string[], signal?: AbortSignal) =>
    request<Schemas['ExternalInvoiceList']>('GET', '/v1/issuing/external-invoices', { profileId, query: { entryKind, entryIds: entryIds.join(',') }, signal }),
  /** MUT-1451: every invoice issued elsewhere dated in `from`…`to` (inclusive), newest first. */
  externalInvoicesBetween: (profileId: string, range: { from: string; to: string }, signal?: AbortSignal) =>
    request<Schemas['ExternalInvoiceList']>('GET', '/v1/issuing/external-invoices', { profileId, query: range, signal }),
  /** Reads a file (number, date, total) without storing it. */
  readExternalInvoice: (profileId: string, file: Blob) => request<ExternalInvoiceReading>('POST', '/v1/issuing/external-invoices/read', { profileId, file }),
  attachExternalInvoice: (profileId: string, query: { entryKind: ExternalEntryKind; entryId: string; number: string; documentDate: string; filename: string }, file: Blob) =>
    request<ExternalInvoice>('POST', '/v1/issuing/external-invoices', { profileId, query, file }),
  externalInvoiceFile: (profileId: string, id: string) => request<Schemas['ExternalInvoiceFile']>('GET', `/v1/issuing/external-invoices/${encodeURIComponent(id)}/file`, { profileId }),
  removeExternalInvoice: (profileId: string, id: string) => request<void>('DELETE', `/v1/issuing/external-invoices/${encodeURIComponent(id)}`, { profileId }),
  issuingStyles: (profileId: string, signal?: AbortSignal) => request<IssuingStyles>('GET', '/v1/issuing/styles', { profileId, signal }),
  /** MUT-664: one page of a client's ledger card in one currency (newest first for the portal). */
  /** MUT-774: each client's closing balance per currency (MUT-664's statement with no period); negative = in credit. */
  customerBalances: (profileId: string, signal?: AbortSignal) => request<Get<'/v1/customer-balances'>>('GET', '/v1/customer-balances', { profileId, signal }),
  customerStatement: (profileId: string, customerId: string, query: Query<'/v1/customers/{customerId}/statement'>, signal?: AbortSignal) =>
    request<CustomerStatement>('GET', `/v1/customers/${encodeURIComponent(customerId)}/statement`, { profileId, query, signal }),
  issuedDocuments: (profileId: string, query: IssuedDocumentsQuery = {}, signal?: AbortSignal) =>
    request<IssuedDocumentPage>('GET', '/v1/issued-documents', { profileId, query: { limit: 50, ...query }, signal }),
  /** MUT-2387: Income with the amounts no document stands for merged in by date (MUT-2386); newest first only. */
  incomeAmounts: (profileId: string, query: Query<'/v1/income/amounts'> = {}, signal?: AbortSignal) =>
    request<IncomeAmountsPage>('GET', '/v1/income/amounts', { profileId, query: { limit: 50, ...query }, signal }),
  /** MUT-1635: how many documents each status chip holds, for the same filters minus the state. */
  issuedDocumentCounts: (profileId: string, query: IssuedDocumentsQuery = {}, signal?: AbortSignal) =>
    request<Schemas['IssuedDocumentCounts']>('GET', '/v1/issued-documents/counts', { profileId, query: countsQuery(query), signal }),
  /** MUT-1636: send up to 50 documents; `dryRun` answers what would happen and needs no key. */
  sendIssuedBatch: (profileId: string, body: Schemas['SendBatchRequest'], idempotencyKey: string | null, signal?: AbortSignal) =>
    request<Schemas['SendBatchResult'] | Schemas['SendBatchDryRun']>('POST', '/v1/issued-documents/send-batch', { profileId, body, ...(idempotencyKey ? { idempotencyKey } : {}), signal }),
  /** MUT-1636: a ticket for a zip of up to 200 documents. */
  mintIssuedZip: (profileId: string, body: Schemas['IssuedZipTicketRequest']) => request<Schemas['IssuedZipTicket']>('POST', '/v1/issued-documents/zip-ticket', { profileId, body }),
  /** MUT-2799, MUT-2800: what to show before these documents are downloaded or sent. Reads only. */
  downloadCheck: (profileId: string, body: Schemas['DownloadCheckRequest'], signal?: AbortSignal) => request<Schemas['DownloadCheck']>('POST', '/v1/issued-documents/download-check', { profileId, body, signal }),
  missingAllocations: (profileId: string, signal?: AbortSignal) => request<Schemas['MissingAllocations']>('GET', '/v1/issued-documents/without-allocation', { profileId, signal }),
  recordAllocation: (profileId: string, documentId: string, body: Schemas['LateAllocationRequest']) =>
    request<Schemas['LateAllocation']>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/allocation-number`, { profileId, body }),
  issuedDocument: (profileId: string, documentId: string, signal?: AbortSignal) =>
    request<IssuedDocument>('GET', `/v1/issued-documents/${encodeURIComponent(documentId)}`, { profileId, signal }),
  /** MUT-1909 (server MUT-1598): the document's log, oldest first. */
  documentEvents: (profileId: string, documentId: string, signal?: AbortSignal) =>
    request<Schemas['IssuedDocumentEvents']>('GET', `/v1/issued-documents/${encodeURIComponent(documentId)}/events`, { profileId, signal }),
  /** MUT-1909 (server MUT-1599): the internal notes, oldest first. */
  documentNotes: (profileId: string, documentId: string, signal?: AbortSignal) =>
    request<Schemas['IssuedDocumentNotes']>('GET', `/v1/issued-documents/${encodeURIComponent(documentId)}/notes`, { profileId, signal }),
  /** The same key returns the same note, so a retry after a dropped connection never makes two. */
  addDocumentNote: (profileId: string, documentId: string, body: string, idempotencyKey: string) =>
    request<IssuedDocumentNote>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/notes`, { profileId, body: { body }, idempotencyKey }),
  editDocumentNote: (profileId: string, documentId: string, noteId: string, body: string) =>
    request<IssuedDocumentNote>('PATCH', `/v1/issued-documents/${encodeURIComponent(documentId)}/notes/${encodeURIComponent(noteId)}`, { profileId, body: { body } }),
  deleteDocumentNote: (profileId: string, documentId: string, noteId: string) =>
    request<void>('DELETE', `/v1/issued-documents/${encodeURIComponent(documentId)}/notes/${encodeURIComponent(noteId)}`, { profileId }),
  /** Undo of a delete: the note returns as it was. */
  restoreDocumentNote: (profileId: string, documentId: string, noteId: string) =>
    request<IssuedDocumentNote>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/notes/${encodeURIComponent(noteId)}/restore`, { profileId }),
  /** MUT-1975 (ADR-627): what converting a quote into `docType` would cover and the lines it starts with; writes nothing. */
  convertStart: (profileId: string, quoteId: string, query: { docType: IssuedDocType; mode: 'FULL' | 'PERCENT' | 'AMOUNT'; percent?: string; amount?: string }, signal?: AbortSignal) =>
    request<Schemas['QuoteConvertStartAnswer']>('GET', `/v1/issued-documents/${encodeURIComponent(quoteId)}/convert-start`, { profileId, query, signal }),
  /** The totals a document would have; nothing is written and no number is taken. */
  previewDocument: (profileId: string, body: IssueDocumentRequest, signal?: AbortSignal) =>
    request<IssuedDocumentPreview>('POST', '/v1/issued-documents/preview', { profileId, body, signal }),
  dueSuggestion: (profileId: string, customerId: string | null, signal?: AbortSignal) =>
    request<DueSuggestion>('GET', `/v1/issuing/due-suggestion${customerId ? `?customerId=${encodeURIComponent(customerId)}` : ''}`, { profileId, signal }),
  lastOrderRef: (profileId: string, customerId: string, signal?: AbortSignal) =>
    request<Schemas['OrderRefSuggestion']>('GET', `/v1/issuing/order-ref-suggestion?customerId=${encodeURIComponent(customerId)}`, { profileId, signal }),
  /** Irreversible: the document takes the next number. A retry with the same key returns the same document. */
  issueDocument: (profileId: string, body: IssueDocumentRequest, idempotencyKey: string) =>
    request<IssuedDocument>('POST', '/v1/issued-documents', { profileId, body, idempotencyKey }),
  /** MUT-2829: the client's recorded payments a receipt may be for, and the owed tax invoices it may pay. */
  recordedMoney: (profileId: string, query: RecordedMoneyQuery, signal?: AbortSignal) =>
    request<RecordedMoney>('GET', '/v1/issuing/recorded-money', { profileId, query, signal }),
  /** MUT-2829: what became of an issue whose answer was lost, by the key it was sent with. */
  issueRequest: (profileId: string, key: string) => request<Schemas['IssueRequestOutcome']>('GET', `/v1/issuing/requests/${encodeURIComponent(key)}`, { profileId }),
  /** MUT-2829: "Same payment" for one that has its receipt: its money pays the invoice; nothing is issued. */
  putPaymentOnInvoice: (profileId: string, documentId: string, body: Schemas['PutPaymentOnInvoice'], idempotencyKey: string) =>
    request<IssuedDocument>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/recorded-payment`, { profileId, body, idempotencyKey }),
  /** MUT-2829: its Undo. Sent again it answers the same. */
  takePaymentOffInvoice: (profileId: string, documentId: string, paymentId: string) =>
    request<IssuedDocument>('DELETE', `/v1/issued-documents/${encodeURIComponent(documentId)}/recorded-payment/${encodeURIComponent(paymentId)}`, { profileId }),
  /** MUT-660: what each income entry is due, grouped by client (or the entries marked not for invoice). */
  documentsDue: (profileId: string, query: { view: 'to-issue' | 'not-for-invoice'; olderThanMonths: number }, signal?: AbortSignal) =>
    request<DocumentsDue>('GET', '/v1/documents-due', { profileId, query, signal }),
  documentsDueCount: (profileId: string, signal?: AbortSignal) => request<{ total: number }>('GET', '/v1/documents-due/count', { profileId, signal }),
  /** Irreversible per item: one client's due documents, each issued in turn. */
  issueDue: (profileId: string, body: { customerId: string | null; items: IssueDueRef[] }, idempotencyKey: string) =>
    request<IssueDueResult>('POST', '/v1/documents-due/issue', { profileId, body, idempotencyKey }),
  markNotForInvoice: (profileId: string, body: { items: DueEntryRef[]; value: boolean }, idempotencyKey: string) =>
    request<{ changed: number }>('POST', '/v1/documents-due/not-for-invoice', { profileId, body, idempotencyKey }),
  setEntryNotForInvoice: (profileId: string, entry: DueEntryRef, value: boolean, version: number) =>
    request<NotForInvoiceEntry>('PUT', `/v1/${entry.kind === 'owed' ? 'receivables' : 'payments'}/${encodeURIComponent(entry.id)}/not-for-invoice`, { profileId, body: { value }, ifMatchVersion: String(version) }),
  /** MUT-2568: marks a delivery note not for invoice, or brings it back; answers the note. */
  setNoteNotForInvoice: (profileId: string, documentId: string, value: boolean) =>
    request<IssuedDocument>('PUT', `/v1/issued-documents/${encodeURIComponent(documentId)}/not-for-invoice`, { profileId, body: { value } }),
  /** MUT-662 (D18): cancels a payment request with a record of its own; no Undo. The same key returns the same result. */
  cancelPaymentRequest: (profileId: string, documentId: string, reason: string | null, idempotencyKey: string) =>
    request<IssuedDocument>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/cancel`, { profileId, body: { reason }, idempotencyKey }),
  /** MUT-2214 (MUT-2010): a quote's live accept link (made on the first call), Mark as accepted, its removal, and the public page's three calls. */
  quoteAcceptLink: (profileId: string, documentId: string) => request<Schemas['QuoteLink']>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/accept-link`, { profileId, body: {} }),
  markQuoteAccepted: (profileId: string, documentId: string, body: Schemas['QuoteMarkAcceptedRequest']) =>
    request<Schemas['QuoteAcceptance']>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/acceptance`, { profileId, body }),
  removeQuoteAcceptance: (profileId: string, documentId: string) => request<void>('DELETE', `/v1/issued-documents/${encodeURIComponent(documentId)}/acceptance`, { profileId }),
  /** MUT-2545 (ADR-764): the Quotes page, a quote's rounds, and quotes not sent yet; 404 while QUOTES is off. */
  quotes: (profileId: string, query: Query<'/v1/quotes'> = {}, signal?: AbortSignal) => request<Schemas['QuotePlace']>('GET', '/v1/quotes', { profileId, query: { limit: 50, ...query }, signal }),
  quoteRounds: (profileId: string, documentId: string, signal?: AbortSignal) => request<Schemas['QuoteRounds']>('GET', `/v1/issued-documents/${encodeURIComponent(documentId)}/rounds`, { profileId, signal }),
  quoteDraft: (profileId: string, draftId: string, signal?: AbortSignal) => request<Schemas['QuoteDraft']>('GET', `/v1/quote-drafts/${encodeURIComponent(draftId)}`, { profileId, signal }),
  createQuoteDraft: (profileId: string, body: Schemas['QuoteDraftBody'], idempotencyKey: string) => request<Schemas['QuoteDraft']>('POST', '/v1/quote-drafts', { profileId, body, idempotencyKey }),
  updateQuoteDraft: (profileId: string, draftId: string, version: number, body: Schemas['QuoteDraftBody']) => request<Schemas['QuoteDraft']>('PUT', `/v1/quote-drafts/${encodeURIComponent(draftId)}`, { profileId, body: { version, body } }),
  deleteQuoteDraft: (profileId: string, draftId: string) => request<{ deleted: true }>('DELETE', `/v1/quote-drafts/${encodeURIComponent(draftId)}`, { profileId }),
  viewQuoteLink: (token: string, signal?: AbortSignal) => request<Schemas['PublicQuote']>('POST', '/v1/quote-links/view', { body: { token }, signal }),
  /** `seen`: the number the page showed, so a round sent meanwhile is never accepted unread. */
  acceptQuoteLink: (token: string, name: string, seen: string) => request<Schemas['PublicQuote']>('POST', '/v1/quote-links/accept', { body: { token, name, seen } }),
  requestQuoteChanges: (token: string, note: string, seen: string) => request<Schemas['PublicQuote']>('POST', '/v1/quote-links/request-changes', { body: { token, note, seen } }),
  quoteLinkPdf: async (token: string) => (await send('POST', '/v1/quote-links/pdf', { body: { token }, accept: 'application/pdf' })).blob(),
  /** MUT-2217 (MUT-2007): the profile's price list (saved items). */
  /** MUT-1515..1517 (ADR-743): budgets, behind BUDGET (404 off). */
  budgets: (profileId: string) => request<Schemas['BudgetList']>('GET', '/v1/budgets', { profileId }),
  budget: (profileId: string, budgetId: string) => request<Schemas['BudgetWithLines']>('GET', `/v1/budgets/${encodeURIComponent(budgetId)}`, { profileId }),
  budgetMonth: (profileId: string, budgetId: string, month: string) => request<Schemas['BudgetMonth']>('GET', `/v1/budgets/${encodeURIComponent(budgetId)}/month/${encodeURIComponent(month)}`, { profileId }),
  budgetGlimpse: (profileId: string, month: string) => request<Schemas['BudgetGlimpse']>('GET', '/v1/budgets/glimpse', { profileId, query: { month } }),
  budgetSuggestions: (profileId: string, year: number) => request<Schemas['BudgetSuggestions']>('GET', '/v1/budgets/suggestions', { profileId, query: { year } }),
  budgetQuestionSets: (profileId: string) => request<{ sets: Schemas['BudgetQuestionSet'][] }>('GET', '/v1/budgets/question-sets', { profileId }),
  createBudget: (profileId: string, body: Schemas['CreateBudgetRequest'], idempotencyKey: string) => request<Schemas['BudgetWithLines']>('POST', '/v1/budgets', { profileId, body, idempotencyKey }),
  deleteBudget: (profileId: string, budgetId: string) => request<void>('DELETE', `/v1/budgets/${encodeURIComponent(budgetId)}`, { profileId }),
  approveBudget: (profileId: string, budgetId: string, version: number) => request<Schemas['Budget']>('POST', `/v1/budgets/${encodeURIComponent(budgetId)}/approve`, { profileId, ifMatchVersion: String(version) }),
  unapproveBudget: (profileId: string, budgetId: string, version: number) => request<Schemas['Budget']>('POST', `/v1/budgets/${encodeURIComponent(budgetId)}/unapprove`, { profileId, ifMatchVersion: String(version) }),
  addBudgetLines: (profileId: string, budgetId: string, body: Schemas['AddBudgetLinesRequest'], idempotencyKey: string) =>
    request<{ lines: Schemas['BudgetLine'][] }>('POST', `/v1/budgets/${encodeURIComponent(budgetId)}/lines`, { profileId, body, idempotencyKey }),
  budgetLine: (profileId: string, lineId: string) => request<Schemas['BudgetLineDetail']>('GET', `/v1/budget-lines/${encodeURIComponent(lineId)}`, { profileId }),
  updateBudgetLine: (profileId: string, lineId: string, version: number, body: Schemas['BudgetLinePatch']) =>
    request<Schemas['BudgetLine']>('PATCH', `/v1/budget-lines/${encodeURIComponent(lineId)}`, { profileId, body, ifMatchVersion: String(version) }),
  removeBudgetLines: (profileId: string, lineIds: string[]) => request<{ lineIds: string[] }>('POST', '/v1/budget-lines/remove', { profileId, body: { lineIds } }),
  restoreBudgetLines: (profileId: string, lineIds: string[]) => request<{ lines: Schemas['BudgetLine'][] }>('POST', '/v1/budget-lines/restore', { profileId, body: { lineIds } }),
  fiscalYear: (profileId: string) => request<Schemas['FiscalYearSetting']>('GET', '/v1/profile/fiscal-year', { profileId }),
  setFiscalYear: (profileId: string, body: Schemas['FiscalYearSetting']) => request<Schemas['FiscalYearSetting']>('PUT', '/v1/profile/fiscal-year', { profileId, body }),
  savedItems: (profileId: string, query: { q?: string; currency?: string; includeArchived?: 'true'; limit?: number } = {}, signal?: AbortSignal) =>
    request<{ items: Schemas['SavedItem'][] }>('GET', '/v1/saved-items', { profileId, query, signal }),
  createSavedItem: (profileId: string, body: Schemas['CreateSavedItemRequest']) => request<Schemas['SavedItem']>('POST', '/v1/saved-items', { profileId, body }),
  updateSavedItem: (profileId: string, itemId: string, version: number, body: Schemas['UpdateSavedItemRequest']) =>
    request<Schemas['SavedItem']>('PATCH', `/v1/saved-items/${encodeURIComponent(itemId)}`, { profileId, body, ifMatchVersion: String(version) }),
  archiveSavedItem: (profileId: string, itemId: string) => request<Schemas['SavedItem']>('POST', `/v1/saved-items/${encodeURIComponent(itemId)}/archive`, { profileId, body: {} }),
  restoreSavedItem: (profileId: string, itemId: string) => request<Schemas['SavedItem']>('POST', `/v1/saved-items/${encodeURIComponent(itemId)}/restore`, { profileId, body: {} }),
  /** MUT-2219 (MUT-2008): repeat schedules. A schedule only proposes; each date shows in To issue. */
  repeatSchedules: (profileId: string, query: { customerId?: string; withEnded?: 'true' } = {}, signal?: AbortSignal) =>
    request<{ items: Schemas['RepeatSchedule'][] }>('GET', '/v1/repeat-schedules', { profileId, query, signal }),
  /** MUT-2219 (gaps): the schedule set from this document, and the schedule and date it was issued for. */
  documentRepeat: (profileId: string, documentId: string, signal?: AbortSignal) =>
    request<Schemas['DocumentRepeat']>('GET', `/v1/issued-documents/${encodeURIComponent(documentId)}/repeat`, { profileId, signal }),
  createRepeatSchedule: (profileId: string, body: Schemas['CreateRepeatScheduleRequest']) => request<Schemas['RepeatSchedule']>('POST', '/v1/repeat-schedules', { profileId, body }),
  changeRepeatSchedule: (profileId: string, schedule: Schemas['RepeatSchedule'], body: Schemas['PatchRepeatScheduleRequest']) =>
    request<Schemas['RepeatSchedule']>('PATCH', `/v1/repeat-schedules/${encodeURIComponent(schedule.id)}`, { profileId, body, ifMatchVersion: String(schedule.version) }),
  repeatAction: (profileId: string, scheduleId: string, action: 'pause' | 'resume' | 'end') =>
    request<Schemas['RepeatSchedule']>('POST', `/v1/repeat-schedules/${encodeURIComponent(scheduleId)}/${action}`, { profileId, body: {} }),
  skipRepeatDate: (profileId: string, scheduleId: string, date: string) =>
    request<Schemas['RepeatSchedule']>('POST', `/v1/repeat-schedules/${encodeURIComponent(scheduleId)}/skip`, { profileId, body: { date } }),
  repeatIssueStart: (profileId: string, scheduleId: string, date: string, signal?: AbortSignal) =>
    request<Schemas['RepeatIssueStart']>('GET', `/v1/repeat-schedules/${encodeURIComponent(scheduleId)}/issue-start`, { profileId, query: { date, late: 'today' }, signal }),
  /** The draft PDF (watermarked), as a file. */
  draftPdf: async (profileId: string, body: IssueDocumentRequest) =>
    (await send('POST', '/v1/issued-documents/preview/pdf', { profileId, body, accept: 'application/pdf' })).blob(),
  /**
   * MUT-569: the uniform file (מבנה אחיד 1.31) for the documents dated `from`…`to`, as the OPENFRMT zip, with its counts
   * and file name from the response headers.
   */
  uniformFile: async (profileId: string, query: { from: string; to: string; lang: Language }) => {
    const response = await send('GET', '/v1/issuing/uniform-file', { profileId, query, accept: 'application/zip' });
    const filename = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? `OPENFRMT-${query.from}_${query.to}.zip`;
    return {
      blob: await response.blob(),
      filename,
      // Not amounts: whole counts of documents and records.
      // eslint-disable-next-line no-restricted-syntax
      documents: Number.parseInt(response.headers.get('x-uniform-file-documents') ?? '0', 10),
      // eslint-disable-next-line no-restricted-syntax
      records: Number.parseInt(response.headers.get('x-uniform-file-records') ?? '0', 10),
    };
  },
  /** A view copy: counts nothing (the original or a copy, as the record stands). */
  viewPdf: async (profileId: string, documentId: string) =>
    (await send('GET', `/v1/issued-documents/${encodeURIComponent(documentId)}/pdf`, { profileId, accept: 'application/pdf' })).blob(),
  /** A produced copy, counted: the first is the original. The key makes a retry return the same copy. */
  producePdf: async (profileId: string, documentId: string, idempotencyKey: string, mark?: 'COPY' | 'CERTIFIED_COPY') => {
    const response = await send('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/pdf`, { profileId, body: { channel: 'DOWNLOAD', ...(mark ? { mark } : {}) }, idempotencyKey, accept: 'application/pdf' });
    // MUT-2800: what the server made of it: the original comes first, whatever was asked.
    return Object.assign(await response.blob(), { mark: response.headers.get('x-document-mark') as 'ORIGINAL' | 'COPY' | 'CERTIFIED_COPY' | null });
  },
  /** MUT-1605: a printed copy, counted like a download (the browser's print dialog opens on it). */
  printPdf: async (profileId: string, documentId: string, idempotencyKey: string) =>
    (await send('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/pdf`, { profileId, body: { channel: 'PRINT' }, idempotencyKey, accept: 'application/pdf' })).blob(),
  /** MUT-1411 (server MUT-1435): the document goes to the address as a link to its PDF; the key makes a retry send once. */
  sendIssuedDocument: (profileId: string, documentId: string, body: SendIssuedDocumentRequest, idempotencyKey: string) =>
    request<SentIssuedDocument>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/send`, { profileId, body, idempotencyKey }),
  /** MUT-1411 (server MUT-1184): whether this address agreed to get documents digitally (its latest consent row). */
  documentConsents: (profileId: string, email: string) =>
    request<DigitalConsents>('GET', '/v1/issuing/document-consents', { profileId, query: { email } }),
  customer: (profileId: string, customerId: string) =>
    request<Get<'/v1/customers/{customerId}'>>('GET', `/v1/customers/${encodeURIComponent(customerId)}`, { profileId }),
  /** MUT-2612 (ADR-793): Malafat's matters, apart from projects. */
  matters: (profileId: string) => request<Get<'/v1/matters'>>('GET', '/v1/matters', { profileId }),
  projects: (profileId: string, query: Query<'/v1/projects'> = {}) =>
    request<Get<'/v1/projects'>>('GET', '/v1/projects', { profileId, query }),
  /** MUT-318: the matter picker's Add «name», on a profile the person owns (session `projects:write`, MUT-65). */
  createProject: (profileId: string, body: CreateProjectRequest, idempotencyKey: string) =>
    request<Project>('POST', '/v1/projects', { profileId, body, idempotencyKey }),
  /** MUT-1457 (ADR-475): the projects page and the project page. */
  project: (profileId: string, projectId: string) => request<Project>('GET', `/v1/projects/${encodeURIComponent(projectId)}`, { profileId }),
  updateProject: (profileId: string, projectId: string, body: UpdateProjectRequest, version: number) =>
    request<Project>('PATCH', `/v1/projects/${encodeURIComponent(projectId)}`, { profileId, body, ifMatchVersion: String(version) }),
  archiveProject: (profileId: string, projectId: string, idempotencyKey: string) => request<Project>('POST', `/v1/projects/${encodeURIComponent(projectId)}/archive`, { profileId, idempotencyKey }),
  unarchiveProject: (profileId: string, projectId: string, idempotencyKey: string) => request<Project>('POST', `/v1/projects/${encodeURIComponent(projectId)}/unarchive`, { profileId, idempotencyKey }),
  deleteProject: (profileId: string, projectId: string) => request<void>('DELETE', `/v1/projects/${encodeURIComponent(projectId)}`, { profileId }),
  projectSummary: (profileId: string, projectId: string) =>
    request<ProjectSummaryResponse>('GET', `/v1/summaries/projects/${encodeURIComponent(projectId)}`, { profileId }),
  /** Put entries on a project (moves them from another); `moved` is what Undo needs. */
  addProjectEntries: (profileId: string, projectId: string, body: ProjectEntriesRequest) =>
    request<ProjectEntriesAdded>('POST', `/v1/projects/${encodeURIComponent(projectId)}/entries`, { profileId, body }),
  removeProjectEntries: (profileId: string, projectId: string, body: ProjectEntriesRequest) =>
    request<unknown>('DELETE', `/v1/projects/${encodeURIComponent(projectId)}/entries`, { profileId, body }),
  receivables: (profileId: string, query: Query<'/v1/receivables'> = {}) =>
    request<Get<'/v1/receivables'>>('GET', '/v1/receivables', { profileId, query }),
  receivable: (profileId: string, receivableId: string) =>
    request<Get<'/v1/receivables/{receivableId}'>>('GET', `/v1/receivables/${encodeURIComponent(receivableId)}`, { profileId }),
  payments: (profileId: string, query: Query<'/v1/payments'> = {}) =>
    request<Get<'/v1/payments'>>('GET', '/v1/payments', { profileId, query }),
  payment: (profileId: string, paymentId: string) =>
    request<Get<'/v1/payments/{paymentId}'>>('GET', `/v1/payments/${encodeURIComponent(paymentId)}`, { profileId }),
  /** MUT-1415: cheques by maturity date; `toClear` keeps those still to clear; 404 while CHEQUES is off. */
  cheques: (profileId: string, query: Query<'/v1/cheques'> = {}, signal?: AbortSignal) => request<Get<'/v1/cheques'>>('GET', '/v1/cheques', { profileId, query, signal }),
  /** MUT-2009: upload the file; the answer carries the columns with the server's suggested matching (404 while CONTACT_IMPORT is off). */
  createContactImport: (profileId: string, kind: ContactImportKind, file: File, sheet?: string) => {
    const form = new FormData();
    form.append('kind', kind);
    form.append('file', file);
    if (sheet) form.append('sheet', sheet);
    return send('POST', '/v1/contact-imports', { profileId, form }).then((r) => r.json() as Promise<ContactImportCreated>);
  },
  previewContactImport: (profileId: string, importId: string, mapping: ContactImportMapping) =>
    request<ContactImportPreview>('POST', `/v1/contact-imports/${encodeURIComponent(importId)}/preview`, { profileId, body: { mapping } }),
  commitContactImport: (profileId: string, importId: string, mapping: ContactImportMapping, decisions: Record<string, ContactImportDecision>) =>
    request<ContactImportResult>('POST', `/v1/contact-imports/${encodeURIComponent(importId)}/commit`, { profileId, body: { mapping, decisions } }),
  /** MUT-2211: the file is made on the server and answers a 120-second ticket; the stream hands it over once (404 while LIST_EXPORT is off). */
  startListExport: (profileId: string, body: ListExportRequest) => request<ListExportStarted>('POST', '/v1/list-exports', { profileId, body }),
  streamListExport: async (profileId: string, ticket: string) => {
    const response = await send('POST', '/v1/list-exports/stream', { profileId, body: { ticket }, accept: '*/*' });
    return response.blob();
  },
  /** MUT-1483: emailed cheques waiting for the person (In: received and unsorted), newest first. */
  chequeIntakes: (profileId: string, signal?: AbortSignal) => request<Get<'/v1/cheques/to-confirm'>>('GET', '/v1/cheques/to-confirm', { profileId, signal }),
  confirmChequeIntake: (profileId: string, intakeId: string, version: number, body: ConfirmChequeIntakeRequest) =>
    request<ChequeIntakeOutcome>('POST', `/v1/cheques/to-confirm/${encodeURIComponent(intakeId)}/confirm`, { profileId, body, ifMatchVersion: String(version) }),
  dismissChequeIntake: (profileId: string, intakeId: string, version: number) =>
    request<ChequeIntakeOutcome>('POST', `/v1/cheques/to-confirm/${encodeURIComponent(intakeId)}/dismiss`, { profileId, ifMatchVersion: String(version) }),
  /** MUT-1478: the raw photo in, the fields it read out (nothing saved but the photo). */
  readCheque: (profileId: string, file: Blob) => request<ChequeRead>('POST', '/v1/cheques/read', { profileId, file }),
  /** MUT-1443: deposit, clear, bounce, return or their undo; If-Match is the cheque's version. */
  changeCheque: (profileId: string, chequeId: string, action: ChequeAction, version: number, dueDate?: string, body?: BounceChequeRequest) =>
    request<ChequeChange>('POST', `/v1/cheques/${encodeURIComponent(chequeId)}/${action}`, { profileId, ifMatchVersion: String(version), ...(dueDate ? { query: { dueDate } } : {}), ...(body ? { body } : {}) }),
  cheque: (profileId: string, chequeId: string, signal?: AbortSignal) => request<Get<'/v1/cheques/{chequeId}'>>('GET', `/v1/cheques/${encodeURIComponent(chequeId)}`, { profileId, signal }),
  /** MUT-2057: the bank's reasons for returning a cheque in the profile's country, as data (404 while CHEQUES is off). */
  chequeReturnReasons: (profileId: string, signal?: AbortSignal) => request<ChequeReturnReasons>('GET', '/v1/cheques/return-reasons', { profileId, signal }),
  /** MUT-2006: the facts of a reminder (overdue items in one currency, contact, statement link); nothing is recorded. */
  reminderDraft: (profileId: string, customerId: string, body: ReminderDraftRequest) =>
    request<ReminderDraft>('POST', `/v1/customers/${encodeURIComponent(customerId)}/reminders/draft`, { profileId, body }),
  /** MUT-2006: record that the person sent it; the id undoes it for ten seconds. */
  recordReminder: (profileId: string, customerId: string, body: ReminderRecordRequest) =>
    request<ReminderRecorded>('POST', `/v1/customers/${encodeURIComponent(customerId)}/reminders`, { profileId, body }),
  undoReminder: (profileId: string, reminderId: string) => request<void>('POST', `/v1/customer-reminders/${encodeURIComponent(reminderId)}/undo`, { profileId }),
  customerReminders: (profileId: string, customerId: string, signal?: AbortSignal) =>
    request<ReminderHistory>('GET', `/v1/customers/${encodeURIComponent(customerId)}/reminders`, { profileId, signal }),
  /** MUT-2322 (COLLECTIONS): a customer's collections, per currency. */
  customerCollections: (profileId: string, customerId: string, signal?: AbortSignal) =>
    request<CustomerCollections>('GET', `/v1/customers/${encodeURIComponent(customerId)}/collections`, { profileId, signal }),
  collections: (profileId: string, query: { state: 'due' | 'active' | 'paused' | 'case_ready'; cursor?: string | undefined; limit?: number }, signal?: AbortSignal) =>
    request<Schemas['CollectionList']>('GET', '/v1/collections', { profileId, query: { ...query }, signal }),
  collectionPolicy: (profileId: string, signal?: AbortSignal) => request<CollectionPolicy>('GET', '/v1/collections/policy', { profileId, signal }),
  saveCollectionPolicy: (profileId: string, version: number, body: PutCollectionPolicyRequest) =>
    request<CollectionPolicy>('PUT', '/v1/collections/policy', { profileId, body, ifMatchVersion: String(version) }),
  setCollectionLevel: (profileId: string, customerId: string, level: CollectionLevel) =>
    request<Schemas['CustomerCollectionLevel']>('PUT', `/v1/customers/${encodeURIComponent(customerId)}/collections/level`, { profileId, body: { level } }),
  startCollection: (profileId: string, customerId: string, currency: Currency, level?: CollectionLevel) =>
    request<CollectionSequence>('POST', `/v1/customers/${encodeURIComponent(customerId)}/collections/${currency}/start`, { profileId, ...(level ? { body: { level } } : {}) }),
  pauseCollection: (profileId: string, customerId: string, currency: Currency, body: PauseCollectionRequest) =>
    request<CollectionSequence>('POST', `/v1/customers/${encodeURIComponent(customerId)}/collections/${currency}/pause`, { profileId, body }),
  resumeCollection: (profileId: string, customerId: string, currency: Currency) =>
    request<CollectionSequence>('POST', `/v1/customers/${encodeURIComponent(customerId)}/collections/${currency}/resume`, { profileId }),
  stopCollection: (profileId: string, customerId: string, currency: Currency) =>
    request<CollectionSequence>('POST', `/v1/customers/${encodeURIComponent(customerId)}/collections/${currency}/stop`, { profileId }),
  logCollectionContact: (profileId: string, customerId: string, body: ContactAttemptRequest) =>
    request<Schemas['ContactAttemptRecorded']>('POST', `/v1/customers/${encodeURIComponent(customerId)}/contact-attempts`, { profileId, body }),
  closeCollectionFile: (profileId: string, customerId: string, currency: Currency) =>
    request<CollectionFile>('POST', `/v1/customers/${encodeURIComponent(customerId)}/collections/${currency}/case/act`, { profileId }),
  startCollectionEvidence: (profileId: string, customerId: string, currency: Currency, body: Schemas['CollectionEvidenceUploadRequest']) =>
    request<Schemas['CollectionEvidenceUpload']>('POST', `/v1/customers/${encodeURIComponent(customerId)}/collections/${currency}/case/evidence/upload`, { profileId, body }),
  completeCollectionEvidence: (profileId: string, customerId: string, currency: Currency, evidenceId: string) =>
    request<CollectionEvidence>('POST', `/v1/customers/${encodeURIComponent(customerId)}/collections/${currency}/case/evidence/${evidenceId}/complete`, { profileId }),
  collectionEvidenceFile: (profileId: string, customerId: string, currency: Currency, evidenceId: string) =>
    request<Schemas['CollectionEvidenceDownload']>('GET', `/v1/customers/${encodeURIComponent(customerId)}/collections/${currency}/case/evidence/${evidenceId}/file`, { profileId }),
  collectionCaseFile: async (profileId: string, customerId: string, currency: Currency, language: string) =>
    (await send('POST', `/v1/customers/${encodeURIComponent(customerId)}/collections/${currency}/case-file`, { profileId, query: { language }, accept: 'application/zip' })).blob(),
  collectionLetter: async (profileId: string, customerId: string, currency: Currency, stage: 'final' | 'prelegal', language: string) =>
    (await send('GET', `/v1/customers/${encodeURIComponent(customerId)}/collections/${currency}/letter`, { profileId, query: { stage, language }, accept: 'application/pdf' })).blob(),
  /** MUT-2341: put a Home item away until tomorrow, and back. */
  dismissHomeItem: (profileId: string, item: 'collection_steps_due') =>
    request<{ item: string; until: string }>('POST', `/v1/profiles/${encodeURIComponent(profileId)}/home/dismissals`, { body: { item } }),
  restoreHomeItem: (profileId: string, item: 'collection_steps_due') => request<void>('DELETE', `/v1/profiles/${encodeURIComponent(profileId)}/home/dismissals/${item}`),
  /** MUT-1443: several cheques from one client, one payment each, one write, under one Idempotency-Key. */
  createChequeBundle: (profileId: string, body: ChequeBundleRequest, idempotencyKey: string, keepalive = false) =>
    request<ChequeBundleResponse>('POST', '/v1/cheque-bundles', { profileId, body, idempotencyKey, keepalive }),
  attachments: (profileId: string, query: Query<'/v1/attachments'> = {}) =>
    request<Get<'/v1/attachments'>>('GET', '/v1/attachments', { profileId, query }),
  attachmentDownload: (profileId: string, attachmentId: string) =>
    request<Get<'/v1/attachments/{attachmentId}/download'>>(
      'GET',
      `/v1/attachments/${encodeURIComponent(attachmentId)}/download`,
      { profileId },
    ),

  // Expenses (MUT-44) — the portal's only write. See mut-44-expense-capture.md §4.
  expenses: (profileId: string, query: Query<'/v1/expenses'> = {}, signal?: AbortSignal) =>
    request<Get<'/v1/expenses'>>('GET', '/v1/expenses', { profileId, query, signal }),
  expense: (profileId: string, expenseId: string) =>
    request<Get<'/v1/expenses/{expenseId}'>>('GET', `/v1/expenses/${encodeURIComponent(expenseId)}`, { profileId }),
  createExpense: (profileId: string, body: CreateExpenseRequest, idempotencyKey: string, keepalive = false) =>
    request<Expense>('POST', '/v1/expenses', { profileId, body, idempotencyKey, keepalive }),
  updateExpense: (profileId: string, expenseId: string, body: UpdateExpenseRequest, version: string) =>
    request<Expense>('PATCH', `/v1/expenses/${encodeURIComponent(expenseId)}`, { profileId, body, ifMatchVersion: version }),
  // MUT-1472 (ADR-482): the profile's cards and bank accounts (last 4 digits only), and how a vendor was paid last.
  paymentAccounts: (profileId: string, options: { includeArchived?: boolean } = {}) => request<Schemas['PaymentAccountList']>('GET', options.includeArchived ? '/v1/payment-accounts?includeArchived=true' : '/v1/payment-accounts', { profileId }),
  createPaymentAccount: (profileId: string, body: CreatePaymentAccountRequest, idempotencyKey: string) =>
    request<PaymentAccount>('POST', '/v1/payment-accounts', { profileId, body, idempotencyKey }),
  updatePaymentAccount: (profileId: string, accountId: string, body: UpdatePaymentAccountRequest, version: number) =>
    request<PaymentAccount>('PATCH', `/v1/payment-accounts/${encodeURIComponent(accountId)}`, { profileId, body, ifMatchVersion: String(version) }),
  /** MUT-2251: the vendor page's details. */
  /** MUT-2551: every supplier with what is to pay and what was spent this year, most spent first. */
  supplierOverview: (profileId: string, query: Query<'/v1/suppliers/overview'> = {}, signal?: AbortSignal) =>
    request<Get<'/v1/suppliers/overview'>>('GET', '/v1/suppliers/overview', { profileId, query, signal }),
  /** MUT-2551: add a supplier by hand; the same one again is returned, not doubled. */
  createVendor: (profileId: string, body: Schemas['CreateVendorRequest']) => request<Schemas['VendorDetail']>('POST', '/v1/vendors', { profileId, body }),
  updateVendor: (profileId: string, vendorId: string, body: Schemas['UpdateVendorRequest']) => request<Schemas['VendorDetail']>('PATCH', `/v1/vendors/${vendorId}`, { profileId, body }),
  vendor: (profileId: string, vendorId: string) => request<Schemas['VendorDetail']>('GET', `/v1/vendors/${encodeURIComponent(vendorId)}`, { profileId }),
  vendorLastPayment: (profileId: string, vendorId: string) => request<VendorLastPayment>('GET', `/v1/vendors/${encodeURIComponent(vendorId)}/last-payment`, { profileId }),
  /** MUT-1468: an expense that was not paid yet becomes a bill, atomically (the expense is deleted, its receipts move). */
  makeBill: (profileId: string, expenseId: string, body: MakeBillFromExpenseRequest, version: string, idempotencyKey: string) =>
    request<Bill>('POST', `/v1/expenses/${encodeURIComponent(expenseId)}/make-bill`, { profileId, body, ifMatchVersion: version, idempotencyKey }),
  /** MUT-2206: `keepalive` sends a delete held behind an Undo toast as the tab closes. */
  deleteExpense: (profileId: string, expenseId: string, keepalive = false) =>
    request<void>('DELETE', `/v1/expenses/${encodeURIComponent(expenseId)}`, { profileId, keepalive }),
  /** MUT-307: an owner or bookkeeper approves or rejects a waiting expense (If-Match; a reason to reject). */
  decideExpense: (profileId: string, expenseId: string, body: Schemas['ExpenseDecisionRequest'], version: string) =>
    request<Expense>('POST', `/v1/expenses/${encodeURIComponent(expenseId)}/decision`, { profileId, body, ifMatchVersion: version }),
  /** MUT-312: the firm's month close: closed through, the next month, and what blocks it. */
  monthClose: (profileId: string, signal?: AbortSignal) => request<Schemas['MonthClose']>('GET', '/v1/close', { profileId, signal }),
  /** MUT-313: the VAT summary for the accountant, per currency, for one period (D9, invoice basis). */
  vatSummary: (profileId: string, query: { from: string; to: string }, signal?: AbortSignal) => request<Schemas['VatSummary']>('GET', '/v1/summaries/vat', { profileId, query, signal }),
  // MUT-2071: a business profile's balances as the books read them (the desk band).
  booksBalance: (profileId: string, query: { from: string; to: string }, signal?: AbortSignal) => request<Schemas['BooksBalance']>('GET', '/v1/summaries/books', { profileId, query, signal }),
  /** MUT-313: the rows behind one side of the summary, in one currency, newest first. */
  vatSummaryRows: (profileId: string, query: { from: string; to: string; currency: Schemas['Currency']; side: 'output' | 'input' | 'unrecorded'; cursor?: string }, signal?: AbortSignal) =>
    request<Schemas['VatSummaryRows']>('GET', '/v1/summaries/vat/rows', { profileId, query, signal }),
  closeMonth: (profileId: string, month: string) => request<Schemas['MonthClosed']>('POST', '/v1/close', { profileId, body: { month } }),
  reopenMonth: (profileId: string, month: string, reason: string) => request<Schemas['MonthClosed']>('POST', '/v1/close/reopen', { profileId, body: { month, reason } }),
  /** MUT-307: the firm owner's approval switch. */
  setFirmApproval: (profileId: string, requireApproval: boolean) =>
    request<Schemas['FirmApproval']>('PUT', '/v1/firm/approval', { profileId, body: { requireApproval } }),
  /** MUT-589 (ADR-255): what moving the expense to `targetProfileId` would change; the move's own gates. */
  expenseMovePreview: (profileId: string, expenseId: string, targetProfileId: string, signal?: AbortSignal) =>
    request<ExpenseMovePreview>('GET', `/v1/expenses/${encodeURIComponent(expenseId)}/move-preview`, { profileId, query: { profileId: targetProfileId }, signal }),
  /** MUT-589: the expense with its receipts to another profile; the attempt's Idempotency-Key, as the receipt move. */
  moveExpense: (profileId: string, expenseId: string, targetProfileId: string, expectedVersion: number, idempotencyKey: string) =>
    request<MoveExpenseResponse>('POST', `/v1/expenses/${encodeURIComponent(expenseId)}/move`, { profileId, body: { profileId: targetProfileId, expectedVersion }, idempotencyKey }),

  // MUT-175: Reports names archived categories too (`includeArchived: 'true'`)
  expenseCategories: (profileId: string, query: Query<'/v1/expense-categories'> = {}) =>
    request<Get<'/v1/expense-categories'>>('GET', '/v1/expense-categories', { profileId, query }),

  /** MUT-964: the category editor's writes; archive and restore are the same PATCH (`archived`). */
  createExpenseCategory: (profileId: string, body: CreateExpenseCategoryRequest, idempotencyKey: string) =>
    request<ExpenseCategory>('POST', '/v1/expense-categories', { profileId, body, idempotencyKey }),
  updateExpenseCategory: (profileId: string, categoryId: string, body: UpdateExpenseCategoryRequest, version: string) =>
    request<ExpenseCategory>('PATCH', `/v1/expense-categories/${encodeURIComponent(categoryId)}`, { profileId, body, ifMatchVersion: version }),

  /** MUT-2139 (ADR-647): what each template would change, the Suggested block, and the categories review (one write). */
  categoryOffers: (profileId: string) => request<Get<'/v1/expense-categories/offers'>>('GET', '/v1/expense-categories/offers', { profileId }),
  applyCategoryOffers: (profileId: string, body: Schemas['ApplyCategoryOffersRequest'], idempotencyKey: string) =>
    request<Schemas['CategoryChanges']>('POST', '/v1/expense-categories/offers/apply', { profileId, body, idempotencyKey }),
  reviewCategories: (profileId: string, body: Schemas['ReviewCategoriesRequest'], idempotencyKey: string) =>
    request<Schemas['CategoryChanges']>('POST', '/v1/expense-categories/review', { profileId, body, idempotencyKey }),

  // MUT-254: the vendor typeahead (suggestions only; saving an expense links its vendor on the server).
  vendors: (profileId: string, query: Query<'/v1/vendors'>) =>
    request<Get<'/v1/vendors'>>('GET', '/v1/vendors', { profileId, query }),

  expenseSummary: (profileId: string, query: Query<'/v1/summaries/expenses'>) =>
    request<Get<'/v1/summaries/expenses'>>('GET', '/v1/summaries/expenses', { profileId, query }),

  // MUT-175: Reports — what came in and went out over a period, with a 12-month history.
  activitySummary: (profileId: string, query: Query<'/v1/summaries/activity'>) =>
    request<Get<'/v1/summaries/activity'>>('GET', '/v1/summaries/activity', { profileId, query }),
  withholdingSummary: (profileId: string, query: Query<'/v1/summaries/withholding'>) =>
    request<Get<'/v1/summaries/withholding'>>('GET', '/v1/summaries/withholding', { profileId, query }),

  // MUT-448: the Reports Glance's one read across the person's profiles (MUT-447): no X-Mutaba3a-Profile. With no
  // from/to the server picks this month in the base profile's timezone (eng D4).
  verdict: (query: Query<'/v1/summaries/verdict'> = {}) => request<Get<'/v1/summaries/verdict'>>('GET', '/v1/summaries/verdict', { query }),

  // Receipts: start has no Idempotency-Key, like M6's attachment-upload start — a repeat
  // leaves an unlisted PENDING row rather than replaying (mut-42-hosted-expenses.md §10).
  startReceipt: (profileId: string, expenseId: string, body: CreateReceiptUploadRequest) =>
    request<CreateReceiptUploadResponse>('POST', `/v1/expenses/${encodeURIComponent(expenseId)}/receipts`, { profileId, body }),
  completeReceipt: (profileId: string, expenseId: string, receiptId: string) =>
    request<ExpenseReceipt>(
      'POST',
      `/v1/expenses/${encodeURIComponent(expenseId)}/receipts/${encodeURIComponent(receiptId)}/complete`,
      { profileId },
    ),
  deleteReceipt: (profileId: string, expenseId: string, receiptId: string) =>
    request<void>(
      'DELETE',
      `/v1/expenses/${encodeURIComponent(expenseId)}/receipts/${encodeURIComponent(receiptId)}`,
      { profileId },
    ),
  receiptDownload: (profileId: string, expenseId: string, receiptId: string) =>
    request<Get<'/v1/expenses/{expenseId}/receipts/{receiptId}/download'>>(
      'GET',
      `/v1/expenses/${encodeURIComponent(expenseId)}/receipts/${encodeURIComponent(receiptId)}/download`,
      { profileId },
    ),

  // The receipts library (MUT-260 over MUT-255's routes): session-only, hosted only (404 signed out or with the
  // library off, which is how the portal learns it is off, D4). Upload start and approve carry Idempotency-Keys.
  listReceipts: (profileId: string, query: Query<'/v1/receipts'> = {}) =>
    request<Get<'/v1/receipts'>>('GET', '/v1/receipts', { profileId, query }),
  /** MUT-1333 over MUT-1336: a ticket for a zip of chosen receipts (`ids`) or of every receipt a filter matches; posted to the period downloads' stream. */
  mintReceiptsZip: (profileId: string, body: Schemas['ReceiptZipTicketRequest']) => request<Schemas['ReceiptZipTicket']>('POST', '/v1/receipts/zip-ticket', { profileId, body }),
  receiptCounts: (profileId: string) => request<ReceiptCounts>('GET', '/v1/receipts/counts', { profileId }),
  getReceipt: (profileId: string, receiptId: string) =>
    request<ReceiptDetail>('GET', `/v1/receipts/${encodeURIComponent(receiptId)}`, { profileId }),
  libraryReceiptDownload: (profileId: string, receiptId: string, disposition: ReceiptDisposition = 'attachment', variant: ReceiptVariant = 'original') =>
    request<Get<'/v1/receipts/{receiptId}/download'>>('GET', `/v1/receipts/${encodeURIComponent(receiptId)}/download`, {
      profileId,
      // MUT-1332: the server-made thumbnail is always inline.
      query: variant === 'thumbnail' ? { variant } : disposition === 'inline' ? { disposition } : {},
    }),
  /** MUT-1143: the original email behind a receipt that came by email, as a signed PDF. */
  libraryReceiptOriginalEmail: (profileId: string, receiptId: string) =>
    request<Get<'/v1/receipts/{receiptId}/original-email'>>('GET', `/v1/receipts/${encodeURIComponent(receiptId)}/original-email`, { profileId }),
  startLibraryUpload: (profileId: string, body: CreateLibraryReceiptUploadRequest, idempotencyKey: string) =>
    request<CreateReceiptUploadResponse>('POST', '/v1/receipts/uploads', { profileId, body, idempotencyKey }),
  completeLibraryReceipt: (profileId: string, receiptId: string) =>
    request<ExpenseReceipt>('POST', `/v1/receipts/${encodeURIComponent(receiptId)}/complete`, { profileId }),
  /** A4: the best-effort cleanup after a failed PUT or complete, so a PENDING row doesn't hold the pending cap. */
  deleteLibraryReceipt: (profileId: string, receiptId: string, keepalive = false) =>
    request<void>('DELETE', `/v1/receipts/${encodeURIComponent(receiptId)}`, { profileId, keepalive }),
  /** MUT-389: a To-review receipt onto an expense that already exists (nothing is approved, no field changes). */
  fileReceipt: (profileId: string, receiptId: string, expenseId: string, idempotencyKey: string) =>
    request<Schemas['FileReceiptResponse']>('POST', `/v1/receipts/${encodeURIComponent(receiptId)}/file`, { profileId, body: { expenseId }, idempotencyKey }),
  approveReceipt: (profileId: string, receiptId: string, body: ApproveReceiptRequest, idempotencyKey: string) =>
    request<ApproveReceiptResponse>('POST', `/v1/receipts/${encodeURIComponent(receiptId)}/approve`, { profileId, body, idempotencyKey }),
  // The books check (MUT-1062 over MUT-1060/1061/1094/1219): session-only; 404 with the server switch off, 403 for a firm's submitter.
  // `window` absent = the person's remembered period (the report's own page); Home's count asks for M3 so it never moves.
  booksCheckLatest: (profileId: string, signal?: AbortSignal, window?: BooksCheckWindow) =>
    request<BooksCheckLatest>('GET', '/v1/books-check/latest', { profileId, signal, ...(window ? { query: { window } } : {}) }),
  setBooksCheckWindow: (window: BooksCheckWindow) => request<{ window: BooksCheckWindow }>('PATCH', '/v1/me/books-check-window', { body: { window } }),
  booksCheckRun: (profileId: string) => request<{ run: BooksCheckRun }>('POST', '/v1/books-check/runs', { profileId }),
  booksCheckBatch: (profileId: string, batchId: string, signal?: AbortSignal) =>
    request<BooksCheckBatch>('GET', `/v1/books-check/batches/${encodeURIComponent(batchId)}`, { profileId, signal }),
  booksCheckApply: (profileId: string, findingId: string, idempotencyKey: string, body?: { expenseId: string } | { keepIn: 'here' | 'other' } | { excludeReceiptIds: string[] }) =>
    request<BooksCheckApplied>('POST', `/v1/books-check/findings/${encodeURIComponent(findingId)}/apply`, { profileId, idempotencyKey, ...(body ? { body } : {}) }),
  /** MUT-2819: every choice of one comparison, saved together or not at all. */
  booksCheckResolve: (profileId: string, findingId: string, body: ResolveBooksCheckFindingRequest, idempotencyKey: string) =>
    request<Schemas['BooksCheckResolved']>('POST', `/v1/books-check/findings/${encodeURIComponent(findingId)}/resolve`, { profileId, body, idempotencyKey }),
  booksCheckDismiss: (profileId: string, findingId: string, idempotencyKey: string) =>
    request<{ finding: BooksCheckFinding }>('POST', `/v1/books-check/findings/${encodeURIComponent(findingId)}/dismiss`, { profileId, idempotencyKey }),
  booksCheckRestore: (profileId: string, findingId: string, idempotencyKey: string) =>
    request<{ finding: BooksCheckFinding }>('POST', `/v1/books-check/findings/${encodeURIComponent(findingId)}/restore`, { profileId, idempotencyKey }),
  booksCheckUndo: (profileId: string, findingId: string, idempotencyKey: string) =>
    request<BooksCheckFindingUndo>('POST', `/v1/books-check/findings/${encodeURIComponent(findingId)}/undo`, { profileId, idempotencyKey }),
  booksCheckFixAll: (profileId: string, runId: string, idempotencyKey: string) =>
    request<BooksCheckFixAll>('POST', `/v1/books-check/runs/${encodeURIComponent(runId)}/fix-all`, { profileId, idempotencyKey }),
  booksCheckFixAllUndo: (profileId: string, fixAllId: string, idempotencyKey: string) =>
    request<BooksCheckFixAllUndo>('POST', `/v1/books-check/fix-alls/${encodeURIComponent(fixAllId)}/undo`, { profileId, idempotencyKey }),
  /** MUT-1328: onto another expense of this profile, or back to To review (null). The same place again is a no-op. */
  refileReceipt: (profileId: string, receiptId: string, expenseId: string | null) =>
    request<ReceiptDetail>('POST', `/v1/receipts/${encodeURIComponent(receiptId)}/refile`, { profileId, body: { expenseId } }),
  /** MUT-503: to another of the person's profiles; the attempt's Idempotency-Key, as approve. */
  moveReceipt: (profileId: string, receiptId: string, targetProfileId: string, idempotencyKey: string) =>
    request<MoveReceiptResponse>('POST', `/v1/receipts/${encodeURIComponent(receiptId)}/move`, { profileId, body: { profileId: targetProfileId }, idempotencyKey }),

  // The invoice inbox (MUT-509 over MUT-507's /v1/income-invoices): session-only, hosted only; a 404 (the switch off,
  // or signed out) or a 403 (not an owner's Business profile) is how the portal learns it isn't here.
  incomeInvoiceCounts: (profileId: string) => request<IncomeInvoiceCounts>('GET', '/v1/income-invoices/counts', { profileId }),
  incomeInvoices: (profileId: string, query: Query<'/v1/income-invoices'> = {}) =>
    request<IncomeInvoicePage>('GET', '/v1/income-invoices', { profileId, query }),
  incomeInvoice: (profileId: string, id: string) => request<IncomeInvoice>('GET', `/v1/income-invoices/${encodeURIComponent(id)}`, { profileId }),
  incomeInvoiceFile: (profileId: string, id: string, disposition: ReceiptDisposition = 'attachment') =>
    request<Schemas['AttachmentDownload']>('GET', `/v1/income-invoices/${encodeURIComponent(id)}/file`, { profileId, query: disposition === 'inline' ? { disposition } : {} }),
  startIncomeInvoiceUploads: (profileId: string, body: StartIncomeInvoiceUploadsRequest, idempotencyKey: string) =>
    request<StartIncomeInvoiceUploadsResponse>('POST', '/v1/income-invoices/uploads', { profileId, body, idempotencyKey }),
  completeIncomeInvoiceUploads: (profileId: string, ids: string[], idempotencyKey: string) =>
    request<CompleteIncomeInvoiceUploadsResponse>('POST', '/v1/income-invoices/uploads/complete', { profileId, body: { ids }, idempotencyKey }),
  updateIncomeInvoice: (profileId: string, id: string, body: UpdateIncomeInvoiceRequest, version: number) =>
    request<IncomeInvoice>('PATCH', `/v1/income-invoices/${encodeURIComponent(id)}`, { profileId, body, ifMatchVersion: String(version) }),
  approveIncomeInvoices: (profileId: string, body: ApproveIncomeInvoicesRequest, idempotencyKey: string) =>
    request<ApproveIncomeInvoicesResponse>('POST', '/v1/income-invoices/approve', { profileId, body, idempotencyKey }),
  /** MUT-2793: a daily total back to To review, all of it or nothing. */
  undoDailyTotal: (profileId: string, receivableId: string, idempotencyKey: string) =>
    request<Schemas['UndoDailyTotalResponse']>('POST', `/v1/income-invoices/daily-totals/${encodeURIComponent(receivableId)}/undo`, { profileId, idempotencyKey }),
  discardIncomeInvoice: (profileId: string, id: string, idempotencyKey: string) =>
    request<IncomeInvoice>('POST', `/v1/income-invoices/${encodeURIComponent(id)}/discard`, { profileId, idempotencyKey }),
  moveIncomeInvoiceToReceipts: (profileId: string, id: string, idempotencyKey: string) =>
    request<MoveIncomeInvoiceToReceiptsResponse>('POST', `/v1/income-invoices/${encodeURIComponent(id)}/move-to-receipts`, { profileId, idempotencyKey }),
  // MUT-1297: the copies address (hosted only, behind INVOICE_COPIES; a 404 or 403 is how the portal learns it isn't here).
  invoiceCopies: (profileId: string) => request<InvoiceCopies>('GET', '/v1/invoice-copies', { profileId }),
  setInvoiceCopiesEnabled: (profileId: string, enabled: boolean) => request<InvoiceCopies>('PUT', '/v1/invoice-copies/enabled', { profileId, body: { enabled } }),
  replaceInvoiceCopiesAddress: (profileId: string, idempotencyKey: string) => request<InvoiceCopies>('POST', '/v1/invoice-copies/replace', { profileId, idempotencyKey }),
  invoiceCopyEmails: (profileId: string) => request<InvoiceCopyEmails>('GET', '/v1/invoice-copies/emails', { profileId }),

  // Bank statements (MUT-793 over MUT-791/792/1135): a 404 on the list is the server with BANK_STATEMENTS off, which is how the portal learns it is off.
  statements: (profileId: string) => request<StatementList>('GET', '/v1/bank-statements/reads', { profileId }),
  statement: (profileId: string, readId: string) => request<StatementRead>('GET', `/v1/bank-statements/reads/${encodeURIComponent(readId)}`, { profileId }),
  /** MUT-1472: link the statement's card or bank account, or add it from the suggestion and link it. */
  statementRows: (profileId: string, readId: string) => request<Schemas['StatementRows']>('GET', `/v1/bank-statements/reads/${encodeURIComponent(readId)}/rows`, { profileId }),
  updateStatementRead: (profileId: string, readId: string, body: UpdateStatementReadRequest) =>
    request<StatementRead>('PATCH', `/v1/bank-statements/reads/${encodeURIComponent(readId)}`, { profileId, body }),
  /** MUT-2180: `paymentAccountId` is the card or bank account the person pressed Add on; the server uses it only when the statement prints no digits. */
  uploadStatement: (profileId: string, file: File, paymentAccountId?: string) =>
    request<StatementRead>('POST', '/v1/bank-statements/reads', { profileId, file, ...(paymentAccountId ? { query: { paymentAccountId } } : {}) }),
  statementSchedule: (profileId: string, signal?: AbortSignal) => request<StatementSchedule>('GET', '/v1/bank-statements/schedule', { profileId, signal }),
  saveStatementChoices: (profileId: string, readId: string, body: StatementChoicesRequest, version: number) =>
    request<StatementRead>('PUT', `/v1/bank-statements/reads/${encodeURIComponent(readId)}/choices`, { profileId, body, ifMatchVersion: String(version) }),
  confirmStatement: (profileId: string, readId: string, idempotencyKey: string) =>
    request<StatementConfirmResult>('POST', `/v1/bank-statements/reads/${encodeURIComponent(readId)}/confirm`, { profileId, idempotencyKey }),
  undoStatement: (profileId: string, readId: string, idempotencyKey: string) =>
    request<StatementRead>('POST', `/v1/bank-statements/reads/${encodeURIComponent(readId)}/confirm/undo`, { profileId, idempotencyKey }),
  statementFile: (profileId: string, readId: string, disposition: 'inline' | 'attachment' = 'inline') =>
    request<StatementFileLink>('GET', `/v1/bank-statements/reads/${encodeURIComponent(readId)}/file`, { profileId, query: { disposition } }),
  statementThumbnail: (profileId: string, readId: string) => request<StatementFileLink>('GET', `/v1/bank-statements/reads/${encodeURIComponent(readId)}/thumbnail`, { profileId }),
  deleteStatement: (profileId: string, readId: string) => request<void>('DELETE', `/v1/bank-statements/reads/${encodeURIComponent(readId)}`, { profileId }),
  needsReceipt: (profileId: string, cursor?: string, filter: { vendorId?: string; from?: string; to?: string } = {}) =>
    request<NeedsReceiptPage>('GET', '/v1/expenses/needs-receipt', { profileId, query: { limit: 100, ...filter, ...(cursor ? { cursor } : {}) } }),
  /** MUT-1421: what kind of document a To-review receipt is, as the person says it (If-Match: the receipt's version). */
  setReceiptDocumentKind: (profileId: string, receiptId: string, version: number, documentKind: Schemas['ReceiptDocumentKind']) =>
    request<Schemas['ExpenseReceipt']>('PATCH', `/v1/receipts/${encodeURIComponent(receiptId)}`, { profileId, body: { documentKind }, ifMatchVersion: String(version) }),
  // To review (MUT-1489/1490/1491, epic MUT-1402): one list and one count over every intake source, in and out.
  review: (profileId: string, query: Query<'/v1/review'> = {}, signal?: AbortSignal) => request<Get<'/v1/review'>>('GET', '/v1/review', { profileId, query, signal }),
  /** MUT-2145 (MUT-2163): the business Home's read. The route names the profile, so no profile header. */
  profileHome: (profileId: string, signal?: AbortSignal) => request<Get<'/v1/profiles/{profileId}/home'>>('GET', `/v1/profiles/${encodeURIComponent(profileId)}/home`, { signal }),
  reviewCounts: (profileId: string, signal?: AbortSignal) => request<Get<'/v1/review/counts'>>('GET', '/v1/review/counts', { profileId, signal }),
  /** MUT-2542: everything that waits on the person on this profile, by filter and source; each group's first rows. */
  /** MUT-2767: one of the sections whose rows are marked together, whole. */
  waitingSection: (profileId: string, source: Schemas['WaitingSection']['source'], signal?: AbortSignal) => request<Schemas['WaitingSection']>('GET', `/v1/waiting/${source}`, { profileId, signal }),
  /** MUT-2817: `books` puts statements apart and counts Books check as the months do; an older server ignores it. */
  waiting: (profileId: string, signal?: AbortSignal) => request<Get<'/v1/waiting'>>('GET', '/v1/waiting', { profileId, query: { books: '1' }, signal }),
  /** MUT-2817: each month's five steps. */
  booksMonths: (profileId: string, year: number, signal?: AbortSignal) => request<Schemas['BooksMonths']>('GET', '/v1/books/months', { profileId, query: { year }, signal }),
  /** MUT-2519: a financial year's VAT periods, for the month page's filing day and hand-over. 404 on a personal profile. */
  booksYear: (profileId: string, year: number, signal?: AbortSignal) =>
    request<Get<'/v1/profiles/{profileId}/books-year'>>('GET', `/v1/profiles/${encodeURIComponent(profileId)}/books-year`, { query: { year }, signal }),
  /** MUT-2547: the files nobody recognised, each with a suggestion or why there is none, and the number of them. */
  unassigned: (profileId: string, signal?: AbortSignal) => request<Get<'/v1/unassigned'>>('GET', '/v1/unassigned', { profileId, signal }),
  unassignedCount: (profileId: string, signal?: AbortSignal) => request<Get<'/v1/unassigned/count'>>('GET', '/v1/unassigned/count', { profileId, signal }),
  /** MUT-2547: every write takes many files and answers for each; at most 50 in one call. */
  markUnassigned: (profileId: string, body: Schemas['UnassignedMarkRequest'], idempotencyKey: string) => request<Schemas['UnassignedResults']>('POST', '/v1/unassigned/mark', { profileId, body, idempotencyKey }),
  assignFiles: (profileId: string, body: Schemas['UnassignedAssignRequest'], idempotencyKey: string) => request<Schemas['UnassignedResults']>('POST', '/v1/unassigned/assign', { profileId, body, idempotencyKey }),
  moveFiles: (profileId: string, body: Schemas['UnassignedMoveRequest'], idempotencyKey: string) => request<Schemas['UnassignedResults']>('POST', '/v1/unassigned/move', { profileId, body, idempotencyKey }),
  deleteFiles: (profileId: string, body: Schemas['UnassignedDeleteRequest'], idempotencyKey: string) => request<Schemas['UnassignedResults']>('POST', '/v1/unassigned/delete', { profileId, body, idempotencyKey }),
  /** MUT-2542: the same across the accountant's clients (no profile header). 404 while accountant access is off. */
  clientsWaiting: (signal?: AbortSignal) => request<Get<'/v1/clients/waiting'>>('GET', '/v1/clients/waiting', { signal }),
  reviewRoute: (profileId: string, itemId: string, version: number, body: Schemas['ReviewRouteRequest'], idempotencyKey: string) =>
    request<Schemas['ReviewItem']>('POST', `/v1/review/${encodeURIComponent(itemId)}/route`, { profileId, body, idempotencyKey, ifMatchVersion: String(version) }),
  reviewConfirm: (profileId: string, items: Array<{ id: string; version: number }>, idempotencyKey: string) =>
    request<Schemas['ReviewConfirmResponse']>('POST', '/v1/review/confirm', { profileId, body: { items }, idempotencyKey }),
  /** An unsorted entry (ADR-048) filed on this profile: money out, or money in as Received. The entry's amount, day and note travel. */
  fileInboxEntry: (profileId: string, entryId: string, direction: 'IN' | 'OUT', idempotencyKey: string) =>
    request<unknown>('POST', `/v1/inbox/${encodeURIComponent(entryId)}/${direction === 'OUT' ? 'file-as-expense' : 'file-as-income'}`, { profileId, body: direction === 'OUT' ? {} : { kind: 'received' }, idempotencyKey }),
  /** MUT-1486: the VAT period the profile files for now (null: none), for the Date filter's VAT period preset. */
  expenseVatPeriod: (profileId: string, signal?: AbortSignal) => request<Get<'/v1/expenses/vat-period'>>('GET', '/v1/expenses/vat-period', { profileId, signal }),
  /** MUT-1796 (MUT-1795): the VAT that might be lost on the period's Needs receipt rows; Later hides the line for one period, per profile. */
  vatAtRisk: (profileId: string, signal?: AbortSignal) => request<Get<'/v1/expenses/vat-at-risk'>>('GET', '/v1/expenses/vat-at-risk', { profileId, signal }),
  setVatAtRiskLater: (profileId: string, periodKey: string, later: boolean) =>
    request<Schemas['VatAtRiskLaterResponse']>(later ? 'POST' : 'DELETE', '/v1/expenses/vat-at-risk/later', { profileId, body: { periodKey } }),
  setReceiptWaived: (profileId: string, expenseId: string, waived: boolean) =>
    request<Schemas['ReceiptWaivedResponse']>('POST', `/v1/expenses/${encodeURIComponent(expenseId)}/receipt-waived`, { profileId, body: { waived } }),
  // MUT-1652 (ADR-497): the document-first pages. A month of Needs receipt marked in one call and its undo; the two buckets.
  waiveNeedsReceiptMonth: (profileId: string, month: string) =>
    request<Schemas['WaiveNeedsReceiptMonthResponse']>('POST', '/v1/expenses/needs-receipt/waive-month', { profileId, body: { month } }),
  /** MUT-2767: chosen expenses, at most 500, all or nothing; answers the ones it marked. */
  waiveReceipts: (profileId: string, ids: string[]) => request<Schemas['WaiveReceiptsResponse']>('POST', '/v1/expenses/needs-receipt/waive', { profileId, body: { ids } }),
  unwaiveReceipts: (profileId: string, ids: string[]) => request<Schemas['UnwaiveReceiptsResponse']>('POST', '/v1/expenses/needs-receipt/unwaive', { profileId, body: { ids } }),
  withoutReceipt: (profileId: string, query: Query<'/v1/expenses/without-receipt'> = {}, signal?: AbortSignal) =>
    request<WithoutReceiptBucket>('GET', '/v1/expenses/without-receipt', { profileId, query, signal }),
  withoutDocument: (profileId: string, query: Query<'/v1/income/without-document'> = {}, signal?: AbortSignal) =>
    request<WithoutDocumentBucket>('GET', '/v1/income/without-document', { profileId, query, signal }),

  // Bills (MUT-309, ADR-360): firm profiles only, session only. Writes carry the attempt's Idempotency-Key or If-Match.
  bills: (profileId: string, query: Query<'/v1/bills'> = {}, signal?: AbortSignal) =>
    request<Get<'/v1/bills'>>('GET', '/v1/bills', { profileId, query, signal }),
  bill: (profileId: string, billId: string) => request<BillDetail>('GET', `/v1/bills/${encodeURIComponent(billId)}`, { profileId }),
  createBill: (profileId: string, body: CreateBillRequest, idempotencyKey: string) => request<Bill>('POST', '/v1/bills', { profileId, body, idempotencyKey }),
  updateBill: (profileId: string, billId: string, body: UpdateBillRequest, version: string) =>
    request<Bill>('PATCH', `/v1/bills/${encodeURIComponent(billId)}`, { profileId, body, ifMatchVersion: version }),
  deleteBill: (profileId: string, billId: string) => request<void>('DELETE', `/v1/bills/${encodeURIComponent(billId)}`, { profileId }),
  recordBillPayment: (profileId: string, body: CreateBillPaymentRequest, idempotencyKey: string) =>
    request<RecordedBillPayment>('POST', '/v1/bill-payments', { profileId, body, idempotencyKey }),
  reverseBillPayment: (profileId: string, billPaymentId: string, reason: string, idempotencyKey: string) =>
    request<BillPayment>('POST', `/v1/bill-payments/${encodeURIComponent(billPaymentId)}/reverse`, { profileId, body: { reason }, idempotencyKey }),
  /** MUT-1424: a bill's payments with their cheques (reversed ones too, newest first). */
  billPaymentsOf: (profileId: string, billId: string, signal?: AbortSignal) => request<Get<'/v1/bill-payments'>>('GET', '/v1/bill-payments', { profileId, query: { billId, limit: 100 }, signal }),
  /** MUT-1623 G6: cheque details for a CHEQUE bill payment saved without them; If-Match is that bill payment's version. */
  attachChequeToBillPayment: (profileId: string, body: ChequeInput, billPaymentId: string, version: number, idempotencyKey: string) =>
    request<Cheque>('POST', '/v1/cheques', { profileId, body: { ...body, billPaymentId }, ifMatchVersion: String(version), idempotencyKey }),
  /** MUT-1827 (G6): cheque details for a CHEQUE expense saved without them; If-Match is that expense's version. */
  attachChequeToExpense: (profileId: string, body: ChequeInput, expenseId: string, version: number, idempotencyKey: string) =>
    request<Cheque>('POST', '/v1/cheques', { profileId, body: { ...body, expenseId }, ifMatchVersion: String(version), idempotencyKey }),
  payablesSummary: (profileId: string, query: Query<'/v1/summaries/payables'> = {}) => request<PayablesSummary>('GET', '/v1/summaries/payables', { profileId, query }),

  // Linked papers (MUT-2175, ADR-643): papers from outside MTB3A beside an issued document, a bill or an expense; 404 while LINKED_PAPERS is off.
  linkBillPaper: (profileId: string, billId: string, receiptId: string) =>
    request<Schemas['PaperLinked']>('POST', `/v1/bills/${encodeURIComponent(billId)}/papers`, { profileId, body: { receiptId } }),
  unlinkBillPaper: (profileId: string, billId: string, receiptId: string) =>
    request<Schemas['PaperLinked']>('DELETE', `/v1/bills/${encodeURIComponent(billId)}/papers/${encodeURIComponent(receiptId)}`, { profileId }),
  billLinkMatches: (profileId: string, billId: string, signal?: AbortSignal) => request<Schemas['LinkMatches']>('GET', `/v1/bills/${encodeURIComponent(billId)}/link-matches`, { profileId, signal }),
  expenseLinkMatches: (profileId: string, expenseId: string, signal?: AbortSignal) => request<Schemas['LinkMatches']>('GET', `/v1/expenses/${encodeURIComponent(expenseId)}/link-matches`, { profileId, signal }),
  issuedLinkMatches: (profileId: string, documentId: string, signal?: AbortSignal) => request<Schemas['LinkMatches']>('GET', `/v1/issued-documents/${encodeURIComponent(documentId)}/link-matches`, { profileId, signal }),
  startIssuedPaper: (profileId: string, documentId: string, body: Schemas['CreateIssuedPaperRequest']) =>
    request<Schemas['CreateIssuedPaperResponse']>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/papers`, { profileId, body }),
  completeIssuedPaper: (profileId: string, documentId: string, attachmentId: string) =>
    request<Schemas['IssuedPaper']>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/papers/${encodeURIComponent(attachmentId)}/complete`, { profileId }),
  unlinkIssuedPaper: (profileId: string, documentId: string, attachmentId: string) =>
    request<Schemas['IssuedPaper']>('DELETE', `/v1/issued-documents/${encodeURIComponent(documentId)}/papers/${encodeURIComponent(attachmentId)}`, { profileId }),
  relinkIssuedPaper: (profileId: string, documentId: string, attachmentId: string) =>
    request<Schemas['IssuedPaper']>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/papers/${encodeURIComponent(attachmentId)}/link`, { profileId }),
  issuedPaperFromReceipt: (profileId: string, documentId: string, body: Schemas['PaperFromReceiptRequest']) =>
    request<Schemas['IssuedPaper']>('POST', `/v1/issued-documents/${encodeURIComponent(documentId)}/papers/from-receipt`, { profileId, body }),
  issuedPaperMatches: (profileId: string, query: Query<'/v1/issuing/paper-matches'> = {}, signal?: AbortSignal) => request<Get<'/v1/issuing/paper-matches'>>('GET', '/v1/issuing/paper-matches', { profileId, query, signal }),
  receiptLinkTargets: (profileId: string, receiptId: string, q: string, signal?: AbortSignal) =>
    request<Schemas['LinkTargets']>('GET', `/v1/receipts/${encodeURIComponent(receiptId)}/link-targets`, { profileId, query: q ? { q } : {}, signal }),

  // Supplier credits (MUT-1800, MUT-1809): business profiles, session only; 404 while SUPPLIER_CREDITS is off.
  supplierCreditSuggest: (profileId: string, query: { receiptId?: string; creditId?: string; vendor?: string; currency?: Currency; amount?: string; issueDate?: string }) =>
    request<SupplierCreditSuggestions>('GET', '/v1/supplier-credits/suggest', { profileId, query }),
  supplierCredits: (profileId: string, query: { vendorId?: string; currency?: Currency; status?: 'OPEN' | 'APPLIED' }) =>
    request<Schemas['SupplierCreditPage']>('GET', '/v1/supplier-credits', { profileId, query: { limit: 100, ...query } }),
  createSupplierCredit: (profileId: string, body: CreateSupplierCreditRequest, idempotencyKey: string) =>
    request<SupplierCredit>('POST', '/v1/supplier-credits', { profileId, body, idempotencyKey }),
  applySupplierCredit: (profileId: string, creditId: string, body: ApplySupplierCreditRequest, version: number, idempotencyKey: string) =>
    request<SupplierCredit>('POST', `/v1/supplier-credits/${encodeURIComponent(creditId)}/applications`, { profileId, body, idempotencyKey, ifMatchVersion: String(version) }),
  /** MUT-1826: Keep as credit on a credit applied in part: its credit note leaves To review. */
  keepSupplierCredit: (profileId: string, creditId: string) => request<SupplierCredit>('POST', `/v1/supplier-credits/${encodeURIComponent(creditId)}/keep`, { profileId }),
  reverseSupplierCredit: (profileId: string, creditId: string, applicationId: string) =>
    request<SupplierCredit>('POST', `/v1/supplier-credits/${encodeURIComponent(creditId)}/applications/${encodeURIComponent(applicationId)}/reverse`, { profileId }),

  // Income (MUT-133) — personal profiles only (data/incomeAffordances.ts). Both writes carry an
  // attempt-scoped Idempotency-Key (data/attemptKey.ts), never one minted per click.
  createIncome: (profileId: string, body: CreateIncomeRequest, idempotencyKey: string, keepalive = false) =>
    request<IncomeCaptureResponse>('POST', '/v1/income', { profileId, body, idempotencyKey, keepalive }),
  settleReceivable: (profileId: string, receivableId: string, body: SettleReceivableRequest, idempotencyKey: string) =>
    request<SettleReceivableResponse>('POST', `/v1/receivables/${encodeURIComponent(receivableId)}/settle`, { profileId, body, idempotencyKey }),
  /** MUT-661: the payment and its document in one step, under the one Idempotency-Key. */
  settleAndIssue: (profileId: string, receivableId: string, body: SettleAndIssueRequest, idempotencyKey: string) =>
    request<SettleAndIssueResponse>('POST', `/v1/receivables/${encodeURIComponent(receivableId)}/settle-and-issue`, { profileId, body, idempotencyKey }),
  /** MUT-85 (ADR-372): one transfer that pays several Owed entries; each entry's document in the same step (issue, default true). */
  settleBatch: (profileId: string, body: SettleBatchRequest, idempotencyKey: string) =>
    request<SettleBatchResponse>('POST', '/v1/receivables/settle', { profileId, body, idempotencyKey }),
  /** MUT-1015 (ADR-373): apply a Received to Owed entries; each entry's document in the same step (issue, default true). */
  applyPayment: (profileId: string, paymentId: string, body: ApplyPaymentRequest, idempotencyKey: string) =>
    request<ApplyPaymentResponse>('POST', `/v1/payments/${encodeURIComponent(paymentId)}/apply`, { profileId, body, idempotencyKey }),
  // MUT-453: correcting money a person recorded. Both carry the attempt's Idempotency-Key.
  reversePayment: (profileId: string, paymentId: string, body: ReversePaymentRequest, idempotencyKey: string) =>
    request<Payment>('POST', `/v1/payments/${encodeURIComponent(paymentId)}/reverse`, { profileId, body, idempotencyKey }),
  /** MUT-2763: what was withheld at source, on a payment already recorded; at the version the drawer loaded. */
  setPaymentWithholding: (profileId: string, paymentId: string, body: SetPaymentWithholdingRequest, version: string, idempotencyKey: string) =>
    request<Schemas['CorrectPaymentResponse']>('PUT', `/v1/payments/${encodeURIComponent(paymentId)}/withholding`, { profileId, body, ifMatchVersion: version, idempotencyKey }),
  /** MUT-1662: the unpaid rest of an Owed will not be paid; the date and reason are optional. */
  writeOffReceivable: (profileId: string, receivableId: string, body: Schemas['WriteOffRequest'], idempotencyKey: string) =>
    request<WriteOffResponse>('POST', `/v1/receivables/${encodeURIComponent(receivableId)}/write-off`, { profileId, body, idempotencyKey }),
  undoWriteOff: (profileId: string, receivableId: string, idempotencyKey: string) =>
    request<UndoWriteOffResponse>('POST', `/v1/receivables/${encodeURIComponent(receivableId)}/undo-write-off`, { profileId, body: {}, idempotencyKey }),
  writtenOff: (profileId: string, query: { limit?: number; cursor?: string } = {}, signal?: AbortSignal) =>
    request<WrittenOffBucket>('GET', '/v1/receivables/written-off', { profileId, query, signal }),
  creditReceivable: (profileId: string, receivableId: string, body: CreditRequest, idempotencyKey: string) =>
    request<CreditResponse>('POST', `/v1/receivables/${encodeURIComponent(receivableId)}/credits`, { profileId, body, idempotencyKey }),
  receivableCredits: (profileId: string, receivableId: string) =>
    request<CreditsResponse>('GET', `/v1/receivables/${encodeURIComponent(receivableId)}/credits`, { profileId }),
  // MUT-2622 (ADR-795): money in on You: the regular amounts, each month's answer, and a salary's payslip.
  regularItems: (profileId: string, signal?: AbortSignal) => request<Schemas['RegularItems']>('GET', '/v1/regular-items', { profileId, signal }),
  addRegularItem: (profileId: string, body: Schemas['NewRegularItem'], idempotencyKey: string) =>
    request<{ item: Schemas['RegularItem'] }>('POST', '/v1/regular-items', { profileId, body, idempotencyKey }),
  updateRegularItem: (profileId: string, itemId: string, version: number, body: Schemas['RegularItemPatch'], idempotencyKey: string) =>
    request<{ item: Schemas['RegularItem'] }>('PATCH', `/v1/regular-items/${encodeURIComponent(itemId)}`, { profileId, body, ifMatchVersion: String(version), idempotencyKey }),
  removeRegularItem: (profileId: string, itemId: string, version: number, idempotencyKey: string) =>
    request<{ id: string }>('DELETE', `/v1/regular-items/${encodeURIComponent(itemId)}`, { profileId, ifMatchVersion: String(version), idempotencyKey }),
  answerRegularMonth: (profileId: string, itemId: string, month: string, body: Schemas['RegularMonthReply'], idempotencyKey: string) =>
    request<{ answer: Schemas['RegularMonthAnswer'] }>('PUT', `/v1/regular-items/${encodeURIComponent(itemId)}/months/${month}`, { profileId, body, idempotencyKey }),
  undoRegularMonth: (profileId: string, itemId: string, month: string, idempotencyKey: string) =>
    request<{ answer: Schemas['RegularMonthAnswer'] }>('DELETE', `/v1/regular-items/${encodeURIComponent(itemId)}/months/${month}`, { profileId, idempotencyKey }),
  startPayslip: (profileId: string, incomeId: string, body: Schemas['PayslipUpload'], idempotencyKey: string) =>
    request<{ attachment: { id: string }; upload: { url: string; headers: Record<string, string> } }>('POST', `/v1/income/${encodeURIComponent(incomeId)}/payslip`, { profileId, body, idempotencyKey }),
  completePayslip: (profileId: string, incomeId: string, attachmentId: string) =>
    request<unknown>('POST', `/v1/income/${encodeURIComponent(incomeId)}/payslip/${encodeURIComponent(attachmentId)}/complete`, { profileId }),
  ownWithdrawals: (profileId: string, signal?: AbortSignal) => request<Schemas['OwnWithdrawalList']>('GET', '/v1/own-withdrawals', { profileId, signal }),
  payYourself: (profileId: string, body: Schemas['NewOwnWithdrawal'], idempotencyKey: string) =>
    request<Schemas['OwnWithdrawalMade']>('POST', '/v1/own-withdrawals', { profileId, body, idempotencyKey }),

  // MUT-224 (MUT-223's routes): date only, If-Match on the version the drawer loaded; no Idempotency-Key, a replay is a 409.
  redateIncome: (profileId: string, incomeId: string, body: UpdateIncomeRequest, version: string) =>
    request<IncomeResponse>('PATCH', `/v1/income/${encodeURIComponent(incomeId)}`, { profileId, body, ifMatchVersion: version }),
  redatePayment: (profileId: string, paymentId: string, body: UpdatePaymentRequest, version: string) =>
    request<Payment>('PATCH', `/v1/payments/${encodeURIComponent(paymentId)}`, { profileId, body, ifMatchVersion: version }),
  /** MUT-2560: payments already recorded that may be the same money. */
  lookalikes: (profileId: string, query: LookalikesQuery) => request<LookalikePayments>('GET', '/v1/payments/lookalikes', { profileId, query }),
  /** MUT-1956 (ADR-558): write the chosen client to a Received recorded with no client (If-Match on the version read). */
  linkPaymentClient: (profileId: string, paymentId: string, customerId: string, version: string) =>
    request<Payment>('PUT', `/v1/payments/${encodeURIComponent(paymentId)}/client`, { profileId, body: { customerId }, ifMatchVersion: version }),

  // Profiles (MUT-182/183): session routes, no X-Mutaba3a-Profile header. Create carries an
  // attempt-scoped Idempotency-Key; the PATCH sends the version read when the edit opened.
  createProfile: (body: CreateProfileRequest, idempotencyKey: string) =>
    request<HostedProfile>('POST', '/v1/profiles', { body, idempotencyKey }),
  updateProfile: (profileId: string, body: UpdateProfileRequest, version: number) =>
    request<UpdateProfileResponse>('PATCH', `/v1/profiles/${encodeURIComponent(profileId)}`, { body, ifMatchVersion: String(version) }),
  // MUT-1409 (MUT-1406): the tax identity of a business profile. PUT sends If-Match only once something is saved (version > 0).
  taxIdentity: (profileId: string, signal?: AbortSignal) => request<TaxIdentity>('GET', `/v1/profiles/${encodeURIComponent(profileId)}/tax-identity`, { signal }),
  updateTaxIdentity: (profileId: string, body: UpdateTaxIdentityRequest, version: number) =>
    request<TaxIdentity>('PUT', `/v1/profiles/${encodeURIComponent(profileId)}/tax-identity`, { body, ...(version > 0 ? { ifMatchVersion: String(version) } : {}) }),
  // MUT-2420: the billing address, owners and co-owners. Open while the business is read-only.
  billingDetails: (profileId: string, signal?: AbortSignal) => request<BillingDetails>('GET', `/v1/profiles/${encodeURIComponent(profileId)}/billing-details`, { signal }),
  saveBillingDetails: (profileId: string, body: SaveBillingDetailsRequest, version: number) =>
    request<BillingDetails>('PUT', `/v1/profiles/${encodeURIComponent(profileId)}/billing-details`, { body, ...(version > 0 ? { ifMatchVersion: String(version) } : {}) }),
  taxIdentityIdNumber: (profileId: string) => request<Schemas['TaxIdentityIdNumber']>('GET', `/v1/profiles/${encodeURIComponent(profileId)}/tax-identity/id-number`),
  taxIdentityLater: (profileId: string) => request<TaxIdentity>('POST', `/v1/profiles/${encodeURIComponent(profileId)}/tax-identity/later`),
  taxIdentitySeen: (profileId: string) => request<void>('POST', `/v1/profiles/${encodeURIComponent(profileId)}/tax-identity/seen`),
  /** MUT-1853 (Q4): a bookkeeper reminds the owners to complete the tax details; once a day per profile, the second call sends nothing. */
  remindTaxDetailsOwner: (profileId: string) => request<TaxDetailsReminder>('POST', `/v1/profiles/${encodeURIComponent(profileId)}/tax-identity/remind`),
  profileTypeChangePreview: (profileId: string, to: ProfileType) =>
    request<ProfileTypeChange>('GET', `/v1/profiles/${encodeURIComponent(profileId)}/type-change`, { query: { to } }),
  // MUT-373: yourself to leave a profile you co-own, a co-owner to remove them (the creator only); attempt-scoped key.
  removeProfileOwner: (profileId: string, userId: string, idempotencyKey: string) =>
    request<RemoveProfileOwnerResponse>('DELETE', `/v1/profiles/${encodeURIComponent(profileId)}/owners/${encodeURIComponent(userId)}`, { idempotencyKey }),
  // MUT-1099 (MUT-1098, ADR-387): the main owner invites a partner, and cancels a pending invite or dismisses a declined
  // or ended one (the same DELETE). Session routes, attempt-scoped keys; 404 while OWNER_INVITES is off.
  inviteOwner: (profileId: string, email: string, idempotencyKey: string, earlierAccess?: Schemas['EarlierAccessChoice']) =>
    request<OwnerInvite>('POST', `/v1/profiles/${encodeURIComponent(profileId)}/owner-invites`, { body: { email, earlierAccess }, idempotencyKey }),
  endOwnerInvite: (profileId: string, inviteId: string, idempotencyKey: string) =>
    request<Schemas['EndOwnerInviteResult']>('DELETE', `/v1/profiles/${encodeURIComponent(profileId)}/owner-invites/${encodeURIComponent(inviteId)}`, { idempotencyKey }),
  // MUT-834 (Q2 = B): the main owner asks a co-owner to take over, or cancels; the co-owner answers in the app.
  requestHandover: (profileId: string, toUserId: string, idempotencyKey: string) =>
    request<OwnerInvite>('POST', `/v1/profiles/${encodeURIComponent(profileId)}/handover`, { body: { toUserId }, idempotencyKey }),
  cancelHandover: (profileId: string, idempotencyKey: string) =>
    request<Schemas['CancelHandoverResult']>('DELETE', `/v1/profiles/${encodeURIComponent(profileId)}/handover`, { idempotencyKey }),
  answerHandover: (inviteId: string, answer: 'accept' | 'decline', idempotencyKey: string) =>
    request<HandoverAnswer>('POST', `/v1/owner-invites/${encodeURIComponent(inviteId)}/${answer}-handover`, { idempotencyKey }),
  // MUT-561 (MUT-559, ADR-245): the owner's accountants on one profile; session routes, no profile header. A 404 is a
  // profile that isn't theirs or a server with accountant access off; 403 NOT_OWNER a profile they belong to only.
  listAccountants: (profileId: string, signal?: AbortSignal) =>
    request<AccountantGrantList>('GET', `/v1/profiles/${encodeURIComponent(profileId)}/accountants`, { signal }),
  inviteAccountant: (profileId: string, body: InviteAccountantRequest) =>
    request<AccountantGrant>('POST', `/v1/profiles/${encodeURIComponent(profileId)}/accountants`, { body }),
  /** MUT-1728 (ADR-512 d5): the owner switches an accountant's adding and editing on or off; reading stays. 404 while ACCOUNTANT_WRITE is off. */
  setAccountantWrite: (profileId: string, grantId: string, canWrite: boolean) =>
    request<AccountantGrant>('PUT', `/v1/profiles/${encodeURIComponent(profileId)}/accountants/${encodeURIComponent(grantId)}/write`, { body: { canWrite } }),
  revokeAccountant: (profileId: string, grantId: string) =>
    request<void>('DELETE', `/v1/profiles/${encodeURIComponent(profileId)}/accountants/${encodeURIComponent(grantId)}`),
  // MUT-561 (MUT-560, ADR-247): the owner's share links. A 404 on the list is SHARE_LINKS off (or no such profile).
  listShareLinks: (profileId: string, signal?: AbortSignal) =>
    request<ShareLinkList>('GET', `/v1/profiles/${encodeURIComponent(profileId)}/share-links`, { signal }),
  createShareLink: (profileId: string, body: CreateShareLinkRequest) =>
    request<ShareLinkCreated>('POST', `/v1/profiles/${encodeURIComponent(profileId)}/share-links`, { body }),
  revokeShareLink: (profileId: string, linkId: string) =>
    request<void>('DELETE', `/v1/profiles/${encodeURIComponent(profileId)}/share-links/${encodeURIComponent(linkId)}`),

  // Conversions (MUT-161); edit and delete since MUT-194 (ADR-075), the same shape as expenses.
  conversions: (profileId: string, query: Query<'/v1/conversions'> = {}) =>
    request<Get<'/v1/conversions'>>('GET', '/v1/conversions', { profileId, query }),
  conversion: (profileId: string, conversionId: string) =>
    request<Get<'/v1/conversions/{conversionId}'>>('GET', `/v1/conversions/${encodeURIComponent(conversionId)}`, { profileId }),
  createConversion: (profileId: string, body: CreateConversionRequest, idempotencyKey: string) =>
    request<Conversion>('POST', '/v1/conversions', { profileId, body, idempotencyKey }),
  updateConversion: (profileId: string, conversionId: string, body: UpdateConversionRequest, version: string) =>
    request<Conversion>('PATCH', `/v1/conversions/${encodeURIComponent(conversionId)}`, { profileId, body, ifMatchVersion: version }),
  deleteConversion: (profileId: string, conversionId: string) =>
    request<void>('DELETE', `/v1/conversions/${encodeURIComponent(conversionId)}`, { profileId }),

  // Goals (MUT-2456, MUT-2461): You's own, session-only. Every write takes an Idempotency-Key; a change also takes If-Match.
  savingsGoals: (profileId: string, signal?: AbortSignal) => request<Schemas['SavingsGoalList']>('GET', '/v1/savings-goals', { profileId, signal }),
  /** MUT-2455: the goals with this month's actual figures, for You's Home on Show. */
  savingsMonthSoFar: (profileId: string) => request<Schemas['SavingsGoalList']>('GET', '/v1/savings-goals?soFar=true', { profileId }),
  savingsGoal: (profileId: string, goalId: string, signal?: AbortSignal) => request<Schemas['SavingsGoalDetail']>('GET', `/v1/savings-goals/${encodeURIComponent(goalId)}`, { profileId, signal }),
  createSavingsGoal: (profileId: string, body: Schemas['NewSavingsGoal'], idempotencyKey: string) => request<Schemas['SavingsGoalAnswer']>('POST', '/v1/savings-goals', { profileId, body, idempotencyKey }),
  updateSavingsGoal: (profileId: string, goalId: string, version: number, body: Schemas['SavingsGoalPatch'], idempotencyKey: string) =>
    request<Schemas['SavingsGoalAnswer']>('PATCH', `/v1/savings-goals/${encodeURIComponent(goalId)}`, { profileId, body, idempotencyKey, ifMatchVersion: String(version) }),
  deleteSavingsGoal: (profileId: string, goalId: string, version: number, idempotencyKey: string, keepalive = false) =>
    request<void>('DELETE', `/v1/savings-goals/${encodeURIComponent(goalId)}`, { profileId, idempotencyKey, ifMatchVersion: String(version), keepalive }),
  addSavingsGoalEntry: (profileId: string, goalId: string, body: Schemas['NewSavingsGoalEntry'], idempotencyKey: string) =>
    request<Schemas['SavingsGoalAnswer']>('POST', `/v1/savings-goals/${encodeURIComponent(goalId)}/entries`, { profileId, body, idempotencyKey }),
  deleteSavingsGoalEntry: (profileId: string, goalId: string, entryId: string, idempotencyKey: string) =>
    request<void>('DELETE', `/v1/savings-goals/${encodeURIComponent(goalId)}/entries/${encodeURIComponent(entryId)}`, { profileId, idempotencyKey }),
  buySavingsGoal: (profileId: string, goalId: string, version: number, expenseId: string, idempotencyKey: string) =>
    request<Schemas['SavingsGoalAnswer']>('POST', `/v1/savings-goals/${encodeURIComponent(goalId)}/bought`, { profileId, body: { expenseId }, idempotencyKey, ifMatchVersion: String(version) }),
  unbuySavingsGoal: (profileId: string, goalId: string, version: number, idempotencyKey: string) =>
    request<Schemas['SavingsGoalAnswer']>('DELETE', `/v1/savings-goals/${encodeURIComponent(goalId)}/bought`, { profileId, idempotencyKey, ifMatchVersion: String(version) }),

  // Expense groups (MUT-267/268): session-only, under the expenses scopes. Marks are idempotent PUT/DELETE with no
  // If-Match (last write wins, MUT-267 D6), so the portal orders them per expense itself (eng review R3).
  expenseGroups: (profileId: string, query: Query<'/v1/expense-groups'> = {}) =>
    request<Get<'/v1/expense-groups'>>('GET', '/v1/expense-groups', { profileId, query }),
  expenseGroup: (profileId: string, groupId: string) =>
    request<ExpenseGroupDetail>('GET', `/v1/expense-groups/${encodeURIComponent(groupId)}`, { profileId }),
  createExpenseGroup: (profileId: string, body: CreateExpenseGroupRequest, idempotencyKey: string) =>
    request<ExpenseGroup>('POST', '/v1/expense-groups', { profileId, body, idempotencyKey }),
  updateExpenseGroup: (profileId: string, groupId: string, body: UpdateExpenseGroupRequest, version: number) =>
    request<ExpenseGroup>('PATCH', `/v1/expense-groups/${encodeURIComponent(groupId)}`, { profileId, body, ifMatchVersion: String(version) }),
  deleteExpenseGroup: (profileId: string, groupId: string) =>
    request<void>('DELETE', `/v1/expense-groups/${encodeURIComponent(groupId)}`, { profileId }),
  expenseGroupSummary: (profileId: string, groupId: string) =>
    request<ExpenseGroupSummary>('GET', `/v1/expense-groups/${encodeURIComponent(groupId)}/summary`, { profileId }),
  /** `mode` null clears the mark (DELETE). */
  setExpenseGroupMark: (profileId: string, groupId: string, expenseId: string, mode: ExpenseGroupMark | null) =>
    request<unknown>(mode ? 'PUT' : 'DELETE', `/v1/expense-groups/${encodeURIComponent(groupId)}/expenses/${encodeURIComponent(expenseId)}`, {
      profileId,
      body: mode ? { mode } : undefined,
    }),

  // MUT-562 (MUT-559, ADR-245): an accountant invite, from its page. Check and signup are public (the token in the
  // body, never a URL); accept is the signed-in person's. Signup issues no session: sign in after (13231).
  checkAccountantInvite: (token: string, signal?: AbortSignal) =>
    request<AccountantInviteCheck>('POST', '/v1/accountant-invites/check', { body: { token }, signal }),
  /** MUT-2892: the invite sent from the business's setup page to the person who just signed in with Barmajiyat; null when none waits. */
  waitingAccountantInvite: (idToken: string, inviteId?: string) =>
    request<Schemas['WaitingAccountantInvite']>('POST', '/v1/accountant-invites/waiting', { body: { idToken, ...(inviteId ? { inviteId } : {}) } }),
  acceptAccountantInvite: (token: string) => request<AccountantClient>('POST', '/v1/accountant-invites/accept', { body: { token } }),
  signupFromAccountantInvite: (body: AccountantInviteSignupRequest) =>
    request<AccountantInviteSignup>('POST', '/v1/accountant-invites/signup', { body }),
  // MUT-1099: an owner invite's page (public check, decline and signup; accept signed in). The token rides in the body.
  checkOwnerInvite: (token: string, signal?: AbortSignal) => request<OwnerInviteCheck>('POST', '/v1/owner-invites/check', { body: { token }, signal }),
  acceptOwnerInvite: (token: string, idempotencyKey: string) => request<OwnerInviteAccepted>('POST', '/v1/owner-invites/accept', { body: { token }, idempotencyKey }),
  declineOwnerInvite: (token: string) => request<void>('POST', '/v1/owner-invites/decline', { body: { token } }),
  signupFromOwnerInvite: (body: OwnerInviteSignupRequest) => request<OwnerInviteSignup>('POST', '/v1/owner-invites/signup', { body }),
  // MUT-562 (MUT-575, ADR-249): the accountant's client books, with this month's stats; DELETE removes an ended one.
  clientBooks: (signal?: AbortSignal) => request<Schemas['AccountantClientList']>('GET', '/v1/clients', { signal }),
  // MUT-1838 (server MUT-1837): the issued documents of your client books that match a number, a total or a customer.
  searchClientDocuments: (query: { q: string; mine?: 'true' | undefined }, signal?: AbortSignal) => request<Schemas['ClientDocumentSearch']>('GET', '/v1/clients/documents', { query: { ...query }, signal }),
  // MUT-2546: the one search. What is typed goes in the body, never in an address.
  search: (profileId: string, body: Schemas['SearchRequest'], signal?: AbortSignal) => request<Schemas['SearchResults']>('POST', '/v1/search', { profileId, body, signal }),
  searchMyBusinesses: (body: Schemas['SearchRequest'], signal?: AbortSignal) => request<Schemas['SearchResults']>('POST', '/v1/me/search', { body, signal }),
  searchClients: (body: Schemas['ClientsSearchRequest'], signal?: AbortSignal) => request<Schemas['ClientsSearchResults']>('POST', '/v1/clients/search', { body, signal }),
  // MUT-1408: the readable clients whose profile holds this full ID number (8 or 9 digits; a digest match on the server, 30 a minute).
  clientBooksWithId: (idNumber: string, signal?: AbortSignal) => request<Schemas['AccountantClientList']>('GET', '/v1/clients', { signal, query: { idNumber } }),
  // MUT-1412 (server MUT-1407, MUT-1410): a client's identity through the accountant's door, the client number and notes, the ranges.
  clientTaxIdentity: (profileId: string, signal?: AbortSignal) => request<ClientTaxIdentity>('GET', `/v1/clients/${encodeURIComponent(profileId)}/tax-identity`, { signal }),
  updateClientTaxIdentity: (profileId: string, body: UpdateTaxIdentityRequest, version: number) =>
    request<ClientTaxIdentity>('PUT', `/v1/clients/${encodeURIComponent(profileId)}/tax-identity`, { body, ...(version > 0 ? { ifMatchVersion: String(version) } : {}) }),
  clientIdNumber: (profileId: string) => request<Schemas['TaxIdentityIdNumber']>('GET', `/v1/clients/${encodeURIComponent(profileId)}/tax-identity/id-number`),
  clientIdentitySeen: (profileId: string) => request<void>('POST', `/v1/clients/${encodeURIComponent(profileId)}/tax-identity/seen`, { body: {} }),
  nextClientNumber: (profileId: string) => request<ClientNumberProposal>('GET', `/v1/clients/${encodeURIComponent(profileId)}/next-number`),
  setClientRecord: (profileId: string, body: UpdateClientRecordRequest, version: number) =>
    request<ClientRecord>('PUT', `/v1/clients/${encodeURIComponent(profileId)}/record`, { body, ...(version > 0 ? { ifMatchVersion: String(version) } : {}) }),
  clientNumbering: (signal?: AbortSignal) => request<ClientNumbering>('GET', '/v1/clients/numbering', { signal }),
  setClientNumbering: (body: UpdateClientNumberingRequest) => request<ClientNumbering>('PUT', '/v1/clients/numbering', { body }),
  removeClientBook: (profileId: string) => request<void>('DELETE', `/v1/clients/${encodeURIComponent(profileId)}`),
  // MUT-1549 (ADR-512 d4): an office partner names a client's account manager, or moves one member's clients to another.
  setClientManager: (profileId: string, managerUserId: string | null) =>
    request<{ profileId: string; managerUserId: string | null }>('PUT', `/v1/clients/${encodeURIComponent(profileId)}/manager`, { body: { managerUserId } }),
  // MUT-2574 (ADR-395 d2): an office owner lets a staff member open clients' payroll, or stops it.
  setMemberPayroll: (userId: string, payroll: boolean) =>
    request<Schemas['OfficeMemberScope']>('PUT', `/v1/accountant-office/members/${encodeURIComponent(userId)}/scope`, { body: { payroll } }),
  // MUT-1548 (ADR-512): name one of your own Business profiles as your office, or create one.
  setUpOffice: (body: { profileId: string } | { name: string; defaultCurrency: string; timezone: string }) =>
    request<{ office: { profileId: string; role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER' } }>('PUT', '/v1/accountant-office', { body }),
  reassignClientManagers: (body: { fromUserId: string; toUserId: string | null }) => request<{ moved: number }>('POST', '/v1/clients/manager-reassign', { body }),
  // MUT-1730 (server MUT-1726, MUT-1727): bill clients. 404 on billing = CLIENT_FEES off (or no office).
  clientBilling: (signal?: AbortSignal) => request<Schemas['ClientBilling']>('GET', '/v1/clients/billing', { signal }),
  clientFee: (profileId: string, signal?: AbortSignal) => request<Schemas['ClientFeeView']>('GET', `/v1/clients/${encodeURIComponent(profileId)}/fee`, { signal }),
  setClientFee: (profileId: string, body: Schemas['SetClientFeeRequest']) => request<Schemas['ClientFeeView']>('PUT', `/v1/clients/${encodeURIComponent(profileId)}/fee`, { body }),
  addClientCharge: (profileId: string, body: Schemas['AddClientChargeRequest'], idempotencyKey: string) =>
    request<Schemas['ClientCharge']>('POST', `/v1/clients/${encodeURIComponent(profileId)}/charges`, { body, idempotencyKey }),
  setClientCustomerLink: (profileId: string, customerId: string | null) =>
    request<Schemas['ClientCustomerLink']>('PUT', `/v1/clients/${encodeURIComponent(profileId)}/customer-link`, { body: { customerId } }),
  // MUT-762 (desk v2): the accountant's own phone note for a client, and the person's own phone. Both answer 422 VALIDATION_FAILED for a bad number.
  setClientContactPhone: (profileId: string, contactPhone: string | null) =>
    request<{ contactPhone: string | null }>('PATCH', `/v1/clients/${encodeURIComponent(profileId)}`, { body: { contactPhone } }),
  setMyPhone: (phone: string | null) => request<{ phone: string | null }>('PUT', '/v1/me/phone', { body: { phone } }),
  // MUT-783 (MUT-782, ADR-343): VAT periods. The client's read and Done are profile routes; the accountant's period and
  // review live under /v1/clients (an accountant never writes through a profile). All 404 while the switch is off.
  currentVatPeriod: (profileId: string, signal?: AbortSignal) =>
    // The generated type drops `| null` on a nullable component reference (as for `currency` elsewhere); the period is null before the first one.
    request<{ period: Schemas['VatPeriodView'] | null }>('GET', `/v1/profiles/${encodeURIComponent(profileId)}/vat-periods/current`, { signal }),
  markVatPeriodDone: (profileId: string, periodKey: string) =>
    request<Schemas['VatPeriodView']>('POST', `/v1/profiles/${encodeURIComponent(profileId)}/vat-periods/${encodeURIComponent(periodKey)}/done`, { body: {} }),
  /** MUT-982 (MUT-980): the accountant's message templates, the ready-made ones, the office name and the preview. 404 while ACCOUNTANT_MESSAGES is off. */
  messageTemplates: (signal?: AbortSignal) => request<Schemas['MessageTemplateList']>('GET', '/v1/clients/message-templates', { signal }),
  messageStarters: (signal?: AbortSignal) => request<Schemas['MessageStarterList']>('GET', '/v1/clients/message-templates/starters', { signal }),
  createMessageTemplate: (body: Schemas['CreateMessageTemplateRequest']) => request<MessageTemplate>('POST', '/v1/clients/message-templates', { body }),
  copyMessageStarter: (key: string, name?: string) =>
    request<MessageTemplate>('POST', `/v1/clients/message-templates/starters/${encodeURIComponent(key)}/copy`, { body: name ? { name } : {} }),
  updateMessageTemplate: (id: string, version: number, body: Schemas['UpdateMessageTemplateRequest']) =>
    request<MessageTemplate>('PATCH', `/v1/clients/message-templates/${encodeURIComponent(id)}`, { body, ifMatchVersion: String(version) }),
  archiveMessageTemplate: (id: string) => request<void>('POST', `/v1/clients/message-templates/${encodeURIComponent(id)}/archive`, { body: {} }),
  messageSettings: (signal?: AbortSignal) => request<Schemas['MessageSettings']>('GET', '/v1/clients/message-settings', { signal }),
  testMessage: (body: Schemas['MessageTestRequest']) => request<Schemas['MessageTestResponse']>('POST', '/v1/clients/messages/test', { body }),
  previewMessage: (body: Schemas['PreviewMessageRequest'], signal?: AbortSignal) => request<Schemas['PreviewMessageResponse']>('POST', '/v1/clients/messages/preview', { body, signal }),
  /** MUT-983 (MUT-981): who a message goes to (the Check step), the send, the lists, one send, cancel and retry. */
  messageRecipients: (body: Schemas['MessageRecipientsRequest'], signal?: AbortSignal) => request<MessageRecipients>('POST', '/v1/clients/messages/recipients', { body, signal }),
  sendMessage: (body: CreateMessageSendRequest, idempotencyKey: string) => request<MessageSend>('POST', '/v1/clients/messages', { body, idempotencyKey }),
  messageSends: (state: 'scheduled' | 'sent', signal?: AbortSignal) => request<Schemas['MessageSendList']>('GET', '/v1/clients/messages', { query: { state }, signal }),
  messageSend: (id: string, signal?: AbortSignal) => request<MessageSendDetail>('GET', `/v1/clients/messages/${encodeURIComponent(id)}`, { signal }),
  cancelMessageSend: (id: string) => request<MessageSend>('POST', `/v1/clients/messages/${encodeURIComponent(id)}/cancel`, { body: {} }),
  retryMessage: (sendId: string, messageId: string) =>
    request<void>('POST', `/v1/clients/messages/${encodeURIComponent(sendId)}/messages/${encodeURIComponent(messageId)}/retry`, { body: {} }),
  /** MUT-984 (MUT-981): the per-accountant mute. MUT-1715: what a client reads is in the conversations (the old list's calls went). */
  messageMutes: (signal?: AbortSignal) => request<Schemas['MessageMuteList']>('GET', '/v1/me/accountant-message-mutes', { signal }),
  setMessageMute: (accountantUserId: string, muted: boolean) =>
    request<MessageMute>('PUT', `/v1/me/accountant-message-mutes/${encodeURIComponent(accountantUserId)}`, { body: { muted } }),
  messageMuteByLink: (token: string, muted?: boolean) =>
    request<Schemas['MessageMuteByLink']>('POST', '/v1/mail-preferences/accountant-messages', { body: { token, ...(muted === undefined ? {} : { muted }) } }),
  clientVatPeriods: (signal?: AbortSignal) => request<Schemas['ClientVatPeriodsResponse']>('GET', '/v1/clients/vat-periods', { signal }),
  setClientVatPeriod: (profileId: string, kind: Schemas['VatPeriodKind']) =>
    request<Schemas['SetVatPeriodKindResponse']>('PUT', `/v1/clients/${encodeURIComponent(profileId)}/vat-period`, { body: { kind } }),
  /** MUT-614: how many of the client's expenses in the period lack a receipt: Ask for missing receipts' default. */
  missingReceipts: (profileId: string, periodKey: string, signal?: AbortSignal) =>
    request<Schemas['MissingReceipts']>('GET', `/v1/clients/${encodeURIComponent(profileId)}/vat-periods/${encodeURIComponent(periodKey)}/missing-receipts`, { signal }),
  reviewVatPeriod: (profileId: string, periodKey: string, body: Schemas['ReviewVatPeriodRequest']) =>
    request<Schemas['VatPeriodView']>('POST', `/v1/clients/${encodeURIComponent(profileId)}/vat-periods/${encodeURIComponent(periodKey)}/review`, { body }),
  // MUT-768 (accountant channel): the accounts an approved accountant created for customers. No profile header: the
  // routes act on the person. 404 while the feature is off, 403 ACCOUNTANT_NOT_APPROVED until the operator approves.
  accountantCustomers: (signal?: AbortSignal) => request<Schemas['ProvisionedCustomers']>('GET', '/v1/accountant/customers', { query: { limit: 400 }, signal }),
  createAccountantCustomer: (body: Schemas['ProvisionCustomerRequest'], idempotencyKey: string) =>
    request<Schemas['ProvisionedCustomer'] | Schemas['ProvisionExistingAddress'] | Schemas['ProvisionRequested']>('POST', '/v1/accountant/customers', { body, idempotencyKey }),
  /** Resend the link and make a new code: one action on the server. A replay of the same key returns no code. */
  reissueCustomerLink: (userId: string, idempotencyKey: string) =>
    request<Schemas['ProvisionedLink']>('POST', `/v1/accountant/customers/${encodeURIComponent(userId)}/link`, { idempotencyKey }),
  changeCustomerEmail: (userId: string, email: string, idempotencyKey: string) =>
    request<Schemas['ProvisionedLink']>('PUT', `/v1/accountant/customers/${encodeURIComponent(userId)}/email`, { body: { email }, idempotencyKey }),
  /** MUT-2337 (ADR-728): what the customer told the accountant about marketing email; 403 CUSTOMER_CLAIMED after the claim. */
  setCustomerMarketingEmail: (userId: string, on: boolean) =>
    request<Schemas['ProvisionedMarketingEmail']>('PUT', `/v1/accountant/customers/${encodeURIComponent(userId)}/marketing-email`, { body: { on } }),
  /** MUT-2378 (MUT-2381): a step of the one marketing-email ask after sign-up; the server records it and sends its events. */
  marketingEmailAskStep: (step: Schemas['MarketingEmailAskRequest']['step'], signal?: AbortSignal) =>
    request<Schemas['MarketingEmailAskResponse']>('POST', '/v1/me/marketing-email-ask', { body: { step }, signal }),
  /** MUT-1353 (ADR-469): Change length of the trial this accountant gave; `days` counts from the trial's first day. */
  changeCustomerTrial: (userId: string, days: number, idempotencyKey: string) =>
    request<Schemas['DeskTrial']>('PUT', `/v1/accountant/customers/${encodeURIComponent(userId)}/trial`, { body: { days }, idempotencyKey }),
  // MUT-2002 (MUT-1425, ADR-626): the accountant asks any address to share; the desk's one list of both directions; the
  // client's answer. No profile header: they act on the person. 404 while ACCOUNTANT_REQUESTS is off.
  sendAccountantRequest: (body: Schemas['AccountantRequestSend'], idempotencyKey: string) =>
    request<Schemas['AccountantRequestSent']>('POST', '/v1/clients/requests', { body, idempotencyKey }),
  accountantInvites: (cursor?: string, signal?: AbortSignal) =>
    request<AccountantInviteList>('GET', '/v1/clients/requests', { query: { limit: 100, ...(cursor ? { cursor } : {}) }, signal }),
  cancelAccountantRequest: (id: string) => request<AccountantInviteRow>('POST', `/v1/clients/requests/${encodeURIComponent(id)}/cancel`),
  resendAccountantRequest: (id: string) => request<AccountantInviteRow>('POST', `/v1/clients/requests/${encodeURIComponent(id)}/resend`),
  /** An owner's invite to the accountant's verified address, answered from the desk (the token-less accept). */
  answerOwnerInvite: (grantId: string, answer: 'accept' | 'decline') =>
    request<AccountantClient | void>('POST', `/v1/clients/invites/${encodeURIComponent(grantId)}/${answer}`),
  receivedAccountantRequests: (signal?: AbortSignal) => request<{ items: ReceivedAccountantRequest[] }>('GET', '/v1/me/accountant-requests', { signal }),
  acceptAccountantRequest: (id: string, profileIds: string[]) =>
    request<AcceptedAccountantRequest>('POST', `/v1/me/accountant-requests/${encodeURIComponent(id)}/accept`, { body: { profileIds } }),
  declineAccountantRequest: (id: string) => request<void>('POST', `/v1/me/accountant-requests/${encodeURIComponent(id)}/decline`),
  /** Stripe Checkout for the customer's plan, paid by the accountant in the room. Returns where to send the browser. */
  customerCheckout: (userId: string, body: Schemas['ActivationCheckoutRequest']) =>
    request<BillingRedirect>('POST', `/v1/accountant/customers/${encodeURIComponent(userId)}/checkout-session`, { body }),
  // MUT-562 (MUT-575): one profile's money-date feed, through the profile header (a client's, read-only).
  profileEntries: (profileId: string, query: Query<'/v1/profile-entries'> = {}, signal?: AbortSignal) =>
    request<EntryPage>('GET', '/v1/profile-entries', { profileId, query, signal }),
  expenseReceiptDownload: (profileId: string, expenseId: string, receiptId: string, disposition: ReceiptDisposition = 'attachment') =>
    request<Get<'/v1/expenses/{expenseId}/receipts/{receiptId}/download'>>(
      'GET',
      `/v1/expenses/${encodeURIComponent(expenseId)}/receipts/${encodeURIComponent(receiptId)}/download`,
      { profileId, query: disposition === 'inline' ? { disposition } : {} },
    ),
  // MUT-314 (ADR-248): a period download's ticket for a profile (the owner's, MUT-561; a client's, MUT-562); the form
  // POST to the stream is data/periodDownload.ts's.
  periodDownloadTicket: (profileId: string, query: { type: ProfileDownloadType; from: string; to: string; lang?: Language; asOf?: string }) =>
    request<PeriodDownloadTicket>('GET', '/v1/period-downloads/ticket', { profileId, query }),
  // MUT-1173 (MUT-1640): the Documents zip of a period too large to stream. 404 = none started, or its file is gone: null.
  startDocumentsJob: (profileId: string, body: { from: string; to: string; lang?: Language }) => request<DocumentsZipJob>('POST', '/v1/period-downloads/documents-job', { profileId, body }),
  documentsJob: async (profileId: string, query: { from: string; to: string; lang?: Language }, signal?: AbortSignal): Promise<DocumentsZipJob | null> => {
    try {
      return await request<DocumentsZipJob>('GET', '/v1/period-downloads/documents-job', { profileId, query, signal });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
  shareLinkDownloadTicket: (body: { viewerToken: string; type: PeriodDownloadType; lang?: Language; asOf?: string }) =>
    request<PeriodDownloadTicket>('POST', '/v1/share-links/download-ticket', { body }),
  // MUT-562 (MUT-565, ADR-251): the Accountant plan's Checkout; `plan` is MUT-565's additive field (not generated here yet).
  startAccountantCheckout: (body: { country: string; buyer: 'person' | 'business'; returnPath: string }) =>
    request<BillingRedirect>('POST', '/v1/billing/checkout-session', { body: { interval: 'month', plan: 'accountant', ...body } }),

  // MUT-562 (MUT-560, ADR-247): a share link's visitor. Tokens travel in bodies only; nothing here names a profile.
  checkShareLink: (token: string, signal?: AbortSignal) => request<Schemas['ShareLinkCheck']>('POST', '/v1/share-links/check', { body: { token }, signal }),
  unlockShareLink: (body: { token: string; pin: string; viewerToken?: string }) => request<ShareLinkUnlock>('POST', '/v1/share-links/unlock', { body }),
  shareLinkEntries: (body: ShareLinkEntriesRequest, signal?: AbortSignal) => request<ShareLinkEntryPage>('POST', '/v1/share-links/entries', { body, signal }),
  shareLinkSummary: (viewerToken: string, signal?: AbortSignal) => request<ShareLinkSummary>('POST', '/v1/share-links/summary', { body: { viewerToken }, signal }),
  shareLinkReceipts: (viewerToken: string, entryKey: string) =>
    request<ShareLinkReceiptList>('POST', '/v1/share-links/expense-receipts', { body: { viewerToken, entryKey } }),

  // MUT-665: a client's statement as a PDF (hosted only), and its live statement links (the owner's).
  statementPdf: async (profileId: string, customerId: string, body: Schemas['StatementPdfRequest']) =>
    (await send('POST', `/v1/customers/${encodeURIComponent(customerId)}/statement/pdf`, { profileId, body, accept: 'application/pdf' })).blob(),
  statementLinks: (profileId: string, customerId: string, signal?: AbortSignal) =>
    request<{ links: Schemas['StatementLink'][] }>('GET', `/v1/customers/${encodeURIComponent(customerId)}/statement-links`, { profileId, signal }),
  createStatementLink: (profileId: string, customerId: string, body: Schemas['CreateStatementLinkRequest']) =>
    request<Schemas['StatementLink']>('POST', `/v1/customers/${encodeURIComponent(customerId)}/statement-links`, { profileId, body }),
  turnOffStatementLink: (profileId: string, linkId: string) => request<Schemas['StatementLink']>('DELETE', `/v1/statement-links/${encodeURIComponent(linkId)}`, { profileId }),
  restoreStatementLink: (profileId: string, linkId: string) => request<Schemas['StatementLink']>('POST', `/v1/statement-links/${encodeURIComponent(linkId)}/restore`, { profileId, body: {} }),
  // MUT-665: a live statement link's visitor. The token travels in the body only; no profile, no session needed.
  viewStatementLink: (token: string, signal?: AbortSignal) => request<Schemas['LiveStatement']>('POST', '/v1/statement-links/view', { body: { token }, signal }),
  // MUT-2274/2276: the public page's beacon (opened, or a way to pay used). No profile, no session; 204.
  statementPayEvent: (body: Schemas['StatementPayEventRequest']) => request<void>('POST', '/v1/statement-links/pay-event', { body }),
  statementLinkPdf: async (token: string) => (await send('POST', '/v1/statement-links/pdf', { body: { token }, accept: 'application/pdf' })).blob(),

  // MUT-2274/2277: ways to pay. The business's ordered set (PUT replaces it, If-Match the read version), a customer's own choice (DELETE = follow the business).
  payMethods: (profileId: string, signal?: AbortSignal) => request<Schemas['PayMethodList']>('GET', '/v1/pay-methods', { profileId, signal }),
  putPayMethods: (profileId: string, version: number, body: Schemas['PutPayMethodsRequest']) =>
    request<Schemas['PayMethodList']>('PUT', '/v1/pay-methods', { profileId, body, ifMatchVersion: String(version) }),
  customerPayMethods: (profileId: string, customerId: string, signal?: AbortSignal) =>
    request<Schemas['CustomerPayMethods']>('GET', `/v1/customers/${encodeURIComponent(customerId)}/pay-methods`, { profileId, signal }),
  putCustomerPayMethods: (profileId: string, customerId: string, payMethodIds: string[]) =>
    request<Schemas['CustomerPayMethods']>('PUT', `/v1/customers/${encodeURIComponent(customerId)}/pay-methods`, { profileId, body: { payMethodIds } }),
  clearCustomerPayMethods: (profileId: string, customerId: string) => request<void>('DELETE', `/v1/customers/${encodeURIComponent(customerId)}/pay-methods`, { profileId }),

  // MUT-2224 (epic MUT-2005, server MUT-2012): the business papers, one row per kind; the public page's view needs no profile or session.
  businessPapers: (profileId: string, signal?: AbortSignal) => request<BusinessPapers>('GET', '/v1/business-papers', { profileId, signal }),
  startBusinessPaperUpload: (profileId: string, kind: BusinessPaperKind, body: BusinessPaperUploadRequest) =>
    request<BusinessPaperUpload>('POST', `/v1/business-papers/${kind}/upload`, { profileId, body }),
  completeBusinessPaperUpload: (profileId: string, fileId: string) => request<NonNullable<Schemas['BusinessPaperFile']>>('POST', `/v1/business-papers/files/${encodeURIComponent(fileId)}/complete`, { profileId, body: {} }),
  saveBusinessPaper: (profileId: string, kind: BusinessPaperKind, body: BusinessPaperPutRequest) => request<BusinessPaperVersion>('PUT', `/v1/business-papers/${kind}`, { profileId, body }),
  updateBusinessPaperDates: (profileId: string, kind: BusinessPaperKind, body: BusinessPaperPatchRequest) => request<BusinessPaperVersion>('PATCH', `/v1/business-papers/${kind}`, { profileId, body }),
  removeBusinessPaper: (profileId: string, kind: BusinessPaperKind) => request<BusinessPaperVersion>('DELETE', `/v1/business-papers/${kind}`, { profileId }),
  restoreBusinessPaper: (profileId: string, kind: BusinessPaperKind) => request<BusinessPaperVersion>('POST', `/v1/business-papers/${kind}/restore`, { profileId, body: {} }),
  businessPaperFile: (profileId: string, kind: BusinessPaperKind) => request<{ url: string; expiresAt: string }>('GET', `/v1/business-papers/${kind}/file`, { profileId }),
  businessPaperLinks: (profileId: string, signal?: AbortSignal) => request<BusinessPaperLinks>('GET', '/v1/business-papers/links', { profileId, signal }),
  businessPaperTypes: (profileId: string, signal?: AbortSignal) => request<BusinessPaperTypes>('GET', '/v1/business-papers/types', { profileId, signal }),
  addBusinessPaperType: (profileId: string, body: BusinessPaperTypeRequest) => request<Schemas['BusinessPaperTypeAdded']>('POST', '/v1/business-papers/types', { profileId, body }),
  createBusinessPaperLink: (profileId: string, kind: BusinessPaperKind, expiresInDays: 1 | 7 | 30) =>
    request<BusinessPaperLink>('POST', `/v1/business-papers/${kind}/links`, { profileId, body: { expiresInDays } }),
  revokeBusinessPaperLink: (profileId: string, linkId: string) => request<BusinessPaperLink>('DELETE', `/v1/business-paper-links/${encodeURIComponent(linkId)}`, { profileId }),
  viewBusinessPaperLink: (token: string, signal?: AbortSignal) => request<Schemas['PublicBusinessPaper']>('POST', '/v1/business-paper-links/view', { body: { token }, signal }),

  // MUT-995 (epic MUT-989): payroll, both doors.
  payrollEmployees: (door: PayrollDoor, signal?: AbortSignal) => request<Schemas['EmployeeList']>('GET', `${payrollBase(door)}/employees`, { signal }),
  /** MUT-2576: a client's filed month of hours, the accountant's door only (health data; `no-store`, never kept). */
  payrollHours: (profileId: string, month: string, signal?: AbortSignal) =>
    request<Schemas['PayrollHoursAnswer']>('GET', `${payrollBase({ kind: 'client', profileId })}/hours?month=${encodeURIComponent(month)}`, { signal }),
  payrollEmployee: (door: PayrollDoor, employeeId: string, signal?: AbortSignal) => request<Employee>('GET', employeePath(door, employeeId), { signal }),
  createPayrollEmployee: (door: PayrollDoor, body: CreateEmployeeRequest) => request<Employee>('POST', `${payrollBase(door)}/employees`, { body }),
  updatePayrollEmployee: (door: PayrollDoor, employeeId: string, body: UpdateEmployeeRequest) => request<Employee>('PATCH', employeePath(door, employeeId), { body }),
  setPayrollItemStatus: (door: PayrollDoor, employeeId: string, itemKey: string, status: 'CONFIRMED' | 'NOT_APPLICABLE' | 'PENDING') =>
    request<PayrollChecklistItem>('PATCH', `${employeePath(door, employeeId)}/items/${encodeURIComponent(itemKey)}`, { body: { status } }),
  startPayrollItemUpload: (door: PayrollDoor, employeeId: string, itemKey: string, body: PayrollFileBody) =>
    request<Schemas['StartPayrollUploadResponse']>('POST', `${employeePath(door, employeeId)}/items/${encodeURIComponent(itemKey)}/uploads`, { body }),
  completePayrollItemUpload: (door: PayrollDoor, employeeId: string, itemKey: string, fileId: string) =>
    request<PayrollChecklistItem>('POST', `${employeePath(door, employeeId)}/items/${encodeURIComponent(itemKey)}/uploads/${encodeURIComponent(fileId)}/complete`),
  payrollItemDownload: (door: PayrollDoor, employeeId: string, itemKey: string, disposition: 'attachment' | 'inline' = 'attachment') =>
    request<PayrollDownload>('GET', `${employeePath(door, employeeId)}/items/${encodeURIComponent(itemKey)}/download`, { query: { disposition } }),
  createPayrollUploadLink: (door: PayrollDoor, employeeId: string) => request<UploadLinkCreated>('POST', `${employeePath(door, employeeId)}/upload-link`),
  revokePayrollUploadLink: (door: PayrollDoor, employeeId: string) => request<void>('DELETE', `${employeePath(door, employeeId)}/upload-link`),
  // MUT-1905 (story MUT-1887, ADR-546): the employer's Form 101, both doors. The invitation's token is in the creation answer only.
  form101Invitation: (door: PayrollDoor, employeeId: string, taxYear: number, signal?: AbortSignal) =>
    request<Schemas['Form101CurrentInvitation']>('GET', `${employeePath(door, employeeId)}/form-101/invitations`, { query: { taxYear }, signal }),
  createForm101Invitation: (door: PayrollDoor, employeeId: string, body: Schemas['CreateForm101InvitationRequest']) =>
    request<Schemas['Form101InvitationCreated']>('POST', `${employeePath(door, employeeId)}/form-101/invitations`, { body }),
  revokeForm101Invitation: (door: PayrollDoor, employeeId: string, taxYear: number) => request<void>('DELETE', `${employeePath(door, employeeId)}/form-101/invitations`, { query: { taxYear } }),
  form101Queue: (door: PayrollDoor, signal?: AbortSignal) => request<Schemas['Form101Queue']>('GET', `${payrollBase(door)}/form-101/queue`, { signal }),
  form101Archive: (door: PayrollDoor, employeeId: string, taxYear?: number, signal?: AbortSignal) =>
    request<Schemas['Form101Archive']>('GET', `${employeePath(door, employeeId)}/form-101`, { query: { taxYear }, signal }),
  form101Review: (door: PayrollDoor, employeeId: string, versionId: string, reveal = false, signal?: AbortSignal) =>
    request<Schemas['Form101Review']>('GET', `${employeePath(door, employeeId)}/form-101/versions/${encodeURIComponent(versionId)}`, { query: { reveal: reveal ? 'true' : undefined }, signal }),
  form101AttachmentDownload: (door: PayrollDoor, employeeId: string, versionId: string, attachmentId: string) =>
    request<Schemas['Form101Download']>('GET', `${employeePath(door, employeeId)}/form-101/versions/${encodeURIComponent(versionId)}/attachments/${encodeURIComponent(attachmentId)}/download`),
  form101Pdf: (door: PayrollDoor, employeeId: string, versionId: string, file: 'to-sign' | 'copy' | 'signed') =>
    request<Schemas['Form101Download']>('GET', `${employeePath(door, employeeId)}/form-101/versions/${encodeURIComponent(versionId)}/pdf`, { query: { file } }),
  /** U: the PDF signed with the employer's own certificate, as the body. */
  form101UploadSigned: (door: PayrollDoor, employeeId: string, versionId: string, file: Blob) =>
    request<Schemas['Form101VersionSummary']>('POST', `${employeePath(door, employeeId)}/form-101/versions/${encodeURIComponent(versionId)}/signed`, { file }),
  /** A: MTB3A signs on the employer's behalf. */
  form101Accept: (door: PayrollDoor, employeeId: string, versionId: string) =>
    request<Schemas['Form101VersionSummary']>('POST', `${employeePath(door, employeeId)}/form-101/versions/${encodeURIComponent(versionId)}/accept`),
  form101Reject: (door: PayrollDoor, employeeId: string, versionId: string, reason: string) =>
    request<Schemas['Form101VersionSummary']>('POST', `${employeePath(door, employeeId)}/form-101/versions/${encodeURIComponent(versionId)}/reject`, { body: { reason } }),
  payrollPayslips: (door: PayrollDoor, employeeId: string, signal?: AbortSignal) => request<Schemas['PayslipList']>('GET', `${employeePath(door, employeeId)}/payslips`, { signal }),
  payrollPayslipDownload: (door: PayrollDoor, employeeId: string, payslipId: string) =>
    request<PayrollDownload>('GET', `${employeePath(door, employeeId)}/payslips/${encodeURIComponent(payslipId)}/download`),
  /** MUT-996: the accountant's door only. Start answers `fileId` (= the payslip's id once completed); complete is for the month the upload started for. */
  startPayslipUpload: (door: PayrollDoor, employeeId: string, body: { month: string; filename: string; sizeBytes: number }) =>
    request<Schemas['StartPayrollUploadResponse']>('POST', `${employeePath(door, employeeId)}/payslips`, { body: { ...body, mimeType: 'application/pdf' } }),
  completePayslipUpload: (door: PayrollDoor, employeeId: string, payslipId: string, body: { month: string; batch?: 'SINGLE' | 'BULK' }) =>
    request<Payslip>('POST', `${employeePath(door, employeeId)}/payslips/${encodeURIComponent(payslipId)}/complete`, { body }),
  /** MUT-1575 (ADR-628): the payslip's proposed net pay (a proposal, nothing stored) and the Salaries expenses it could attach to. Either door. */
  readPayslip: (door: PayrollDoor, employeeId: string, payslipId: string) => request<PayslipReading>('POST', `${employeePath(door, employeeId)}/payslips/${encodeURIComponent(payslipId)}/read`),
  linkPayslipExpense: (door: PayrollDoor, employeeId: string, payslipId: string, expenseId: string) =>
    request<Payslip>('PUT', `${employeePath(door, employeeId)}/payslips/${encodeURIComponent(payslipId)}/expense`, { body: { expenseId } }),
  withdrawPayslip: (door: PayrollDoor, employeeId: string, payslipId: string) => request<void>('DELETE', `${employeePath(door, employeeId)}/payslips/${encodeURIComponent(payslipId)}`),
  /** MUT-996: the desk's read: per readable client, the employees active in the month and how many have a payslip. No `month` = the server's (previous month until the 15th). */
  payrollMonthStatus: (month: string | undefined, signal?: AbortSignal) => request<PayrollMonthStatus>('GET', '/v1/clients/payroll/month-status', { query: { month }, signal }),
  /** MUT-998 (epic MUT-989, ADR-396): an employee's upload link. Public, the token only ever in the body; one 404 for unknown, expired and revoked. */
  uploadLinkCheck: (token: string, signal?: AbortSignal) => request<Schemas['UploadLinkCheck']>('POST', '/v1/upload-links/check', { body: { token }, signal }),
  uploadLinkStart: (body: Schemas['UploadLinkStartRequest']) => request<Schemas['StartPayrollUploadResponse']>('POST', '/v1/upload-links/uploads', { body }),
  uploadLinkComplete: (body: Schemas['UploadLinkCompleteRequest']) => request<Schemas['UploadLinkComplete']>('POST', '/v1/upload-links/uploads/complete', { body }),

  // MUT-1288 (epic MUT-1277): the books, both doors.
  ledgerBooks: (door: LedgerDoor, signal?: AbortSignal) => request<LedgerBooksState>('GET', ledgerPath(door, '/books'), { ...ledgerOn(door), signal }),
  ledgerBooksPreview: (door: LedgerDoor, signal?: AbortSignal) => request<Schemas['LedgerBooksPreview']>('GET', ledgerPath(door, '/books/preview'), { ...ledgerOn(door), signal }),
  openLedgerBooks: (door: LedgerDoor) => request<Schemas['LedgerBooks']>('POST', ledgerPath(door, '/books'), { ...ledgerOn(door), body: {} }),
  ledgerAccounts: (door: LedgerDoor, signal?: AbortSignal) => request<Schemas['LedgerAccountList']>('GET', ledgerPath(door, '/accounts'), { ...ledgerOn(door), signal }),
  ledgerMappings: (door: LedgerDoor, signal?: AbortSignal) => request<Schemas['LedgerMappingList']>('GET', ledgerPath(door, '/mappings'), { ...ledgerOn(door), signal }),
  /** `accountId` null: back to the default account. `version`: the mapping's as read, 0 when there was none. */
  putLedgerMapping: (door: LedgerDoor, mapping: { kind: LedgerMapping['kind']; key: string; accountId: string | null; version: number }) =>
    request<LedgerMapping>('PUT', ledgerPath(door, `/mappings/${mapping.kind}/${encodeURIComponent(mapping.key)}`), { ...ledgerOn(door), body: { accountId: mapping.accountId }, ifMatchVersion: String(mapping.version) }),
  ledgerHeldEvents: (door: LedgerDoor, signal?: AbortSignal) => request<Schemas['LedgerHeldEventList']>('GET', ledgerPath(door, '/held-events'), { ...ledgerOn(door), signal }),
  ledgerEntries: (door: LedgerDoor, query: { from: string; to: string; cursor?: string; limit?: number }, signal?: AbortSignal) => request<Schemas['LedgerEntryList']>('GET', ledgerPath(door, '/entries'), { ...ledgerOn(door), query, signal }),
  ledgerEntry: (door: LedgerDoor, entryId: string, signal?: AbortSignal) => request<LedgerEntry>('GET', ledgerPath(door, `/entries/${encodeURIComponent(entryId)}`), { ...ledgerOn(door), signal }),
  postLedgerEntry: (door: LedgerDoor, body: LedgerManualEntry, idempotencyKey: string) => request<LedgerEntry>('POST', ledgerPath(door, '/entries'), { ...ledgerOn(door), body, idempotencyKey }),
  reverseLedgerEntry: (door: LedgerDoor, entryId: string, idempotencyKey: string) => request<LedgerEntry>('POST', ledgerPath(door, `/entries/${encodeURIComponent(entryId)}/reversal`), { ...ledgerOn(door), body: {}, idempotencyKey }),
  ledgerReport: <T>(door: LedgerDoor, name: LedgerReportName, query: LedgerReportQuery, signal?: AbortSignal) => request<T>('GET', ledgerPath(door, `/reports/${name}`), { ...ledgerOn(door), query, signal }),
  /** The same report as a file: its bytes and its name. */
  ledgerReportFile: async (door: LedgerDoor, name: LedgerReportName, query: LedgerReportQuery & { format: 'csv' | 'pdf'; lang: string }) => {
    const response = await send('GET', ledgerPath(door, `/reports/${name}`), { ...ledgerOn(door), query, accept: query.format === 'csv' ? 'text/csv' : 'application/pdf' });
    const filename = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? `${name}.${query.format}`;
    return { blob: await response.blob(), filename };
  },
  ledgerYears: (door: LedgerDoor, signal?: AbortSignal) => request<LedgerYears>('GET', ledgerPath(door, '/years'), { ...ledgerOn(door), signal }),
  closeLedgerYear: (door: LedgerDoor, year: number) => request<LedgerYears>('POST', ledgerPath(door, `/years/${year}/close`), ledgerOn(door)),
  reopenLedgerYear: (door: LedgerDoor, year: number, reason: string) => request<LedgerYears>('POST', ledgerPath(door, `/years/${year}/reopen`), { ...ledgerOn(door), body: { reason } }),

  /** Display-only reference rates (MUT-228, ADR-087); no profile header. */
  fxRates: (base: Currency) => request<FxRatesResponse>('GET', '/v1/fx-rates', { query: { base } }),
};
