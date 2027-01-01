import { create } from 'zustand';
import type { PostHogConfig } from 'posthog-js';
import { ANALYTICS_CONTRACT } from '../../lib/analytics/contract';
import { POSTHOG_KEY } from '../../lib/analytics/posthogKey';
import { APP_VERSION } from '../../lib/appVersion';
import { api, type ConsentState } from '../api/client';
import { USAGE_CONSENT } from '../consent/catalog';
import type { MoneyInEvent } from './moneyIn';

/**
 * The portal's opt-in, anonymous usage counts (MUT-155, ADR-090). Nothing is
 * loaded or sent until the signed-in person turns sharing on. Since MUT-1115 (ADR-386) the person's answer is kept
 * with the account: `/v1/me` `consents` decides whether to ask and what the answer is; this browser's record is a
 * cache (and, for a v1 choice made before, uploaded once as `legacy`). Another account signing in is asked for
 * itself (README rule 6). Every event leaves through the
 * contract guard (rule 1). This is the only portal file that imports posthog-js.
 *
 * The SDK starts opted out (`opt_out_capturing_by_default`) and is opted in
 * only while the choice is on, so deleting its consent record silences every
 * open tab, not just this one (review F1). Each step that waits for the SDK
 * to load checks the choice again afterwards, so an opt-out or sign-out made
 * meanwhile wins (review F2).
 */

/** Where this browser keeps the signed-in person's choice: `{ owner: <user id>, choice }`. Never sent. */
export const USAGE_RECORD_KEY = 'mutaba3a-portal-usage';

export type UsageChoice = 'on' | 'off';
export type UsagePrompt = 'first_run' | 'settings';
/** MUT-1491 (contract 2.65.0, epic MUT-1402): To review. Counts and closed lists only; never an amount, a name or file text. */
export type ReviewEvent = 'review_suggestion_shown' | 'review_opened' | 'review_item_opened' | 'review_item_confirmed' | 'review_item_rerouted' | 'review_item_dismissed' | 'review_undo' | 'review_also_in_opened' | 'home_review_group_opened' | 'agent_expense_reviewed' | 'claude_review_opened';
/* MUT-1391 (contract 2.247.0): claude_review_opened, no property of its own. */
/* MUT-2236 (contract 2.215.0): agent_expense_reviewed {action confirm | confirm_all | delete, count}; never an amount, a name or an id. */
/** MUT-2270 (contract 2.253.0, epic MUT-2250): the accountant review desk's reviewer page. Never a title, text, option or name. */
export type ReviewDeskEvent = 'review_list_opened' | 'review_desk_item_opened' | 'review_answered' | 'review_approved' | 'review_changes_asked' | 'review_confirmed' | 'review_decision_undone' | 'operator_review_created';
/** MUT-1256: features no ledger counts. Two currencies, one currency or one view at most; never an amount, a name or an id. */
export type FeatureUseEvent = 'conversion_recorded' | 'expense_group_created' | 'bill_created' | 'invoicing_setup_completed' | 'home_view_changed' | 'connect_approved' | 'two_factor_enabled';
/** MUT-1564 / MUT-2439 (contract 2.258.0, epic MUT-1561): a question about one record. Closed lists and booleans only; never the text, the record, a name or an amount. */
export type DocumentInquiryEvent = 'document_inquiry_composer_opened' | 'document_inquiry_sent' | 'document_inquiry_opened' | 'document_inquiry_replied' | 'document_inquiry_closed';
/** MUT-2540 (contract 2.266.0, epic MUT-2445): the sidebar. Closed lists only; never the profile, its name or an id. */
export type NavEvent = 'nav_place_opened' | 'create_menu_opened';
/* MUT-2546 (contract 2.279.0): the search over every page, analytics/searchAnalytics.ts. Never what was typed. */
export type SearchEvent = 'portal_search_opened' | 'portal_search_answered' | 'portal_search_result_opened';
/* MUT-2542 (contract 2.268.0): Waiting for you, analytics/waitingAnalytics.ts. */
export type WaitingEvent = 'waiting_opened' | 'waiting_item_opened' | 'waiting_next_taken';
/* MUT-2543 (contract 2.269.0): the accountant's round, analytics/clientBookAnalytics.ts. */
export type ClientRoundEvent = 'client_period_reviewed' | 'client_book_panel_opened';
/* MUT-2547 (contract 2.270.0): Unassigned, analytics/unassignedAnalytics.ts. */
export type UnassignedEvent = 'unassigned_opened' | 'unassigned_marked' | 'unassigned_files_assigned' | 'unassigned_files_moved' | 'unassigned_files_deleted';
/* MUT-2568 (contract 2.278.0): a delivery note marked not for invoice, analytics/noteMark.ts. */
export type NoteMarkEvent = 'delivery_note_mark_changed';
/* MUT-2545 (contract 2.273.0): the Quotes page and its rounds, analytics/quoteRounds.ts. */
export type QuoteRoundEvent = 'quotes_viewed' | 'quote_draft_saved' | 'quote_round_sent';
/* MUT-2622 (contract 2.299.0): money in on You, analytics/moneyIn.ts. */
/* MUT-2461 (contract 2.289.0): goals, analytics/goalAnalytics.ts. The kind only; never a name, an amount or a date. */
export type GoalEvent = 'goal_started' | 'goal_saved' | 'goal_abandoned' | 'goal_month_confirmed' | 'goal_month_changed' | 'goal_month_skipped' | 'goal_money_taken_out' | 'goal_reached';
/** MUT-2690: an accountant's document request on the client's side (docs/analytics/events.json). */
export type DocumentRequestEvent = 'doc_request_opened' | 'doc_request_document_sent' | 'doc_request_declined';
export type PortalEvent = DocumentRequestEvent | BillingAddressEvent | MoneyInEvent | GoalEvent | NavEvent | SearchEvent | NoteMarkEvent | QuoteRoundEvent | WaitingEvent | ClientRoundEvent | UnassignedEvent | DocumentInquiryEvent | BudgetEvent | FeatureUseEvent | LedgerEvent | ReviewEvent | ReviewDeskEvent | PageLayoutEvent | SupplierCreditEvent | 'receipt_kind_corrected' | 'income_recorded' | 'expense_recorded' | 'payment_recorded' | 'payment_applied' | 'payment_withholding_saved' | 'bill_payment_recorded' | 'report_viewed' | 'statement_made' | 'coverage_ending_viewed' | TrialCardPromptEvent | BillingOfferEvent | AccountantEvent | SetupPasskeyEvent | PasskeyOfferEvent | 'accountant_plan_offer_shown' | 'accountant_plan_subscribed' | PlanEvent | PilotEvent | GuideEvent | PartnerEvent | PromptEvent | CheckinEvent | RhythmEvent | MemberEvent | ReceiptEmailEvent | InvoiceCopiesEvent | CoOwnerEvent | PayrollEvent | 'expense_decided' | 'month_closed' | 'month_reopened' | AccountantMessageEvent | AccountantThreadEvent | 'vat_summary_opened' | StatementEvent | 'save_moment_closed' | MomentEvent | BooksCheckEvent | 'receipt_preview_opened' | ReceiptsLibraryEvent | AccountantTrialEvent | 'income_view_opened' | 'expense_view_opened' | 'suggestion_shown' | 'suggestion_accepted' | 'expense_paid_answered' | 'bill_term_days_changed' | 'payment_account_added' | 'payment_account_picked' | 'bill_receipt_asked' | 'bill_receipt_added' | 'bill_receipt_later' | EmptyGuideEvent | SupportEvent | TaxIdentityEvent | ClientSearchEvent | 'issued_document_action' | ClientIdentityEvent | ClientManagerEvent | 'document_sent' | BusinessDetailsEvent | HelpEvent | 'settings_opened' | 'setting_info_opened' | 'customer_saved' | 'send_after_issue_opened' | 'send_after_issue_closed' | 'language_changed' | ClientDocumentsEvent | AllocationStepEvent | PilotReadEvent | DocumentFirstEvent | DocumentsListEvent | 'profile_settings_opened' | 'more_item_opened' | 'quick_entry_completed' | LetterheadEvent | MalafatIssuingEvent | 'brand_saved' | 'welcome_mail_step_opened' | ChequeEvent | Form101Event | DocumentHistoryEvent | InvoicingIdentityEvent | MoneyNextStepEvent | IssueHelpEvent | IssueFirstEvent | MoneyListEvent | AccountantRequestEvent | AllocationCheckEvent | BellEvent | VatAtRiskEvent | HomeEvent | 'default_profile_chosen' | 'personal_hidden' | 'personal_shown' | LinkedPapersEvent | CategoryEvent | ReminderEvent | CollectionEvent | 'pay_methods_changed' | QuoteAcceptEvent | BusinessPaperEvent | PriceListEvent | RepeatEvent | CustomerStepEvent | DocumentCurrencyEvent | 'entity_home_opened' | 'team_access_lost' | BillChangeEvent | TaxAuthorityEvent | 'mail_prefs_changed' | ProjectEvent | ExpenseEventEvent | MyDocumentsEvent | SupplierListEvent | 'barmajiyat_bill_opened' | 'barmajiyat_page_opened';
/** MUT-1457 (epic MUT-1462, ADR-475): projects. Never a name, a date, an amount or an id. */
/** MUT-2472 (MUT-2470, contract 2.259.0): events (the expense groups). Never a name, a date or an id. */
export type ExpenseEventEvent = 'expense_event_created' | 'expense_event_viewed' | 'expense_event_entry_marked';
export type ProjectEvent = 'project_created' | 'project_entry_added' | 'matter_created' | 'matters_opened';
/** MUT-2415 (contract 2.245.0, epic MUT-2343): a saved change to a bill, or its deletion. */
export type BillChangeEvent = 'bill_edited' | 'bill_deleted';
/** MUT-2415: the Tax Authority connection (taxAuthorityAnalytics.ts). */
export type TaxAuthorityEvent = 'tax_authority_connect_started' | 'tax_authority_connect_finished' | 'tax_authority_disconnected';
/** MUT-2214 (contract 2.204.0, epic MUT-2005): the owner's side of a quote's acceptance. Never the quote, the customer, a name or an amount. */
/** MUT-1955 (contract 2.214.0, epic MUT-566): the currency chosen on a document, and a locked currency's line. Never the currency, an amount or a rate. */
export type DocumentCurrencyEvent = 'document_currency_changed' | 'document_currency_locked_shown';
export type QuoteAcceptEvent = 'quote_link_created' | 'quote_marked_accepted';
/** MUT-2212 (contract 2.204.0, epic MUT-2005): a payment reminder was sent. Never the customer, the number or the text. */
export type ReminderEvent = 'customer_reminder_sent';
/** MUT-2324 (contract 2.228.0, epic MUT-2321): Collections. Closed lists and booleans only; never a customer, an amount or a date. */
export type CollectionEvent = 'collection_todo_row_opened' | 'collection_chase_card_opened' | 'collection_start_tapped' | 'collection_level_tapped';
/** MUT-2224 (contract 2.204.0, epic MUT-2005, server MUT-2012): a business paper saved or shared by link. Closed lists and booleans only; never a file name, a number or the link. */
export type BusinessPaperEvent = 'business_paper_saved' | 'business_paper_shared';
/** MUT-1520 (contract 2.257.0, epic MUT-1513): budgets. Closed lists, counts and booleans only; never an amount or a name. */
export type BudgetEvent = 'budget_built' | 'budget_suggestions_accepted' | 'budget_question_set_toggled' | 'budget_line_added' | 'budget_line_edited' | 'budget_line_removed' | 'budget_approved' | 'budget_approval_undone' | 'budget_month_viewed' | 'budget_glimpse_opened' | 'budget_limit_reached' | 'fiscal_year_set';
/** MUT-2217 (contract 2.204.0, epic MUT-2005): the price list. Closed lists only; never a name or a price. */
export type PriceListEvent = 'saved_item_picked' | 'saved_item_created' | 'saved_item_archived';
/** MUT-2219 (contract 2.204.0, epic MUT-2005): repeat schedules. Never the customer, an amount or a date. */
export type RepeatEvent = 'document_repeat_set' | 'document_repeat_changed' | 'document_repeat_skipped' | 'document_repeat_offer_declined';
/** MUT-2178 (contract 2.187.0, epic MUT-2175): papers from outside MTB3A beside a document, bill or expense. Closed lists and booleans only; never a number, an amount or a file name. */
export type LinkedPapersEvent = 'paper_linked' | 'paper_unlinked' | 'linked_documents_opened';
/** MUT-2070 (epic MUT-2025, contract from MUT-2069): layout C's lists, their bucket rows and the To pay offer. Closed lists only. */
export type MoneyListEvent = 'money_list_viewed' | 'money_bucket_opened' | 'bill_suggestion_acted' | 'undocumented_shown_changed' | 'list_filtered';
/** MUT-2002 (contract 2.165.0, MUT-2001, epic MUT-1403): accountant client requests. Closed lists and booleans only; never an address, a name or an id. */
export type AccountantRequestEvent = 'accountant_request_sent' | 'accountant_request_answered' | 'accountant_invite_answered';

/** MUT-1957 (contract 2.154.0, epic MUT-566, ADR-558): the result card after money was recorded. Closed lists only; never an amount, a name, a number or an id. */
export type MoneyNextStepEvent = 'money_next_step_shown' | 'money_next_step_acted';

/**
 * MUT-1952 (contract 2.155.0, epic MUT-566, ADR-560): a refused issue's banner actions, Ask for help (opened, sent, failed)
 * and the choices on a held allocation number. Closed lists and booleans only; never the text, a name, a number or an amount.
 */
/** MUT-574 (contract 2.163.0): the allocation number check. */
export type AllocationCheckEvent = 'allocation_number_checked' | 'allocation_number_filled';
/** MUT-2141 (contract 2.181.0): Issue document leads; the types and the starts it counts. */
/** MUT-2171 (contract 2.189.0, epic MUT-2133): the Document types switch and More types. Closed lists and booleans only. */
export type DocumentTypesEvent = 'document_types_setting_changed' | 'issue_more_types_opened';
export type IssueFirstEvent = DocumentTypesEvent | 'issue_document_started' | 'issue_type_changed' | 'record_without_document_tapped' | DocumentFlowEvent;
/** MUT-2142 (contract 2.182.0): the document page's next step and linked documents. */
export type DocumentFlowEvent = 'document_next_step_shown' | 'document_next_step_taken' | 'document_chain_opened';
export type IssueHelpEvent = 'issue_refusal_action' | 'issue_help_opened' | 'issue_help_sent' | 'issue_help_not_sent' | 'issue_allocation_decision' | 'issue_held_panel_opened';

/** MUT-1909 (contract 2.147.0, epic MUT-1586): a document's history and internal notes. Closed lists only; never the text, a name, a number or an amount. */
export type DocumentHistoryEvent = 'document_history_opened' | 'document_note_added' | 'document_note_edited' | 'document_note_deleted';

/** MUT-1415 (the entries MUT-1443, MUT-1478 and MUT-1623 added to the contract, epic MUT-1401): cheques. Closed lists and counts only; never a number, bank, branch, account, name or amount. */
export type ChequeEvent = 'cheque_recorded' | 'cheque_read' | 'cheque_state_changed' | 'cheques_to_clear_opened' | 'cheque_own_recorded' | 'cheque_details_added';

/** MUT-2551 (contract 2.265.0, epic MUT-2445): the Suppliers list. A closed list and a boolean; never a name or a number. */
export type SupplierListEvent = 'suppliers_list_opened' | 'supplier_added';

/** MUT-1809 (contract 2.125.0, epic MUT-1402): applying a supplier credit note. Closed lists, counts and booleans only; never an amount, a supplier or a number. */
export type SupplierCreditEvent = 'supplier_credit_suggested' | 'supplier_credit_applied' | 'credit_note_kept' | 'supplier_credit_unapplied' | 'supplier_credit_refused';

/**
 * MUT-727 (contract 2.113.0, epic MUT-713): invoicing on a Malafat firm. `malafat_fix_opened` (which item and where the link
 * sat) and `malafat_setup_returned` (how many items were missing before the person left for Malafat and after they came
 * back). Closed lists and counts only; never a value, a name or a link.
 */
export type MalafatIssuingEvent = 'malafat_fix_opened' | 'malafat_setup_returned';
/** MUT-1796 (contract 2.179.0, epic MUT-1402): the VAT line on Needs receipt. Closed lists only; never an amount, a supplier or a month. */
export type VatAtRiskEvent = 'vat_at_risk_shown' | 'vat_at_risk_opened' | 'vat_at_risk_add' | 'vat_at_risk_later' | 'vat_at_risk_cleared';
/** MUT-1883 (contract 2.176.0): a Save on the business's Branding page, by tab, with how many fields it changed. Never a value. */
export type BrandTabSaved = 'identity' | 'documents' | 'mail';
export function trackBrandSaved(tab: BrandTabSaved, fields: number): void {
  if (fields > 0) void trackPortal('brand_saved', { tab, fields });
}

/** MUT-2107 (contract 2.209.0, epic MUT-2105): Page and font. Closed lists and booleans only; never a margin or size value. */
export type PageLayoutEvent = 'brand_page_layout_opened' | 'brand_page_layout_saved' | 'brand_page_layout_reset';
export function trackPageLayout(event: PageLayoutEvent, properties: Record<string, string | boolean> = {}): void {
  void trackPortal(event, properties);
}

/** MUT-1712 (contract 2.107.0, epic MUT-1403; MUT-1732 adds accountant_thread_started, 2.108.0): accountant-client conversations. Closed lists and booleans only; never the text, a name or an id. MUT-1714 (contract 2.157.0): accountant_thread_message_sent gains has_file (boolean), sent by the conversation drawer with MUT-1999. */
export type AccountantThreadEvent = 'accountant_thread_opened' | 'accountant_thread_message_sent' | 'accountant_thread_blocked' | 'accountant_thread_started';

/** MUT-1615 (contract 2.94.0, epic MUT-1611): the letterhead picker. Closed lists and booleans only; never an image or the signer's name. */
export type LetterheadEvent = 'letterhead_style_changed' | 'letterhead_accent_changed' | 'letterhead_signature_set' | 'letterhead_preview_opened';
export function trackLetterhead(event: LetterheadEvent, properties: Record<string, string | boolean> = {}): void {
  void trackPortal(event, properties);
}

/** MUT-1652 (contract 2.87.0, epic MUT-1650): the document-first pages. A bucketed count, where, or which bucket; never an amount, a vendor or a month. */
export type DocumentFirstEvent = 'needs_receipt_month_waived' | 'needs_receipt_unwaived' | 'no_receipt_bucket_opened' | 'receivable_written_off' | 'receivable_write_off_undone';
/** MUT-1288 (contract 2.244.0, epic MUT-1277): the accountant's ledger. Closed lists and counts only; never an amount, an account, a memo, a name or an id. */
export type LedgerEvent = 'ledger_view_opened' | 'ledger_drilled' | 'ledger_manual_entry_posted' | 'ledger_mapping_changed' | 'ledger_exported' | 'ledger_books_open_started' | 'ledger_year_closed';
export function trackLedger(event: LedgerEvent, properties: Record<string, string | number> = {}): void {
  void trackPortal(event, properties);
}
/** MUT-1451 (epic MUT-1400): the client book's documents gallery. Closed lists only; never a name, an amount or an id. */
export type ClientDocumentsEvent = 'client_documents_opened' | 'client_document_previewed' | 'client_documents_filtered';
/** MUT-1062 (contract 2.39.0, epic MUT-1055): the books check on the portal. Never an amount, a vendor, a document number or a hash. */
/**
 * MUT-1334 (epic MUT-1331): the Receipts page. `receipts_filtered` (booleans per filter and the sort; never a
 * date), and MUT-1333's `receipts_selected_downloaded` (`count`, `mode`: ids|filter) and `receipts_zip_refused` (`reason`: too_many | too_large | other).
 */
export type ReceiptsLibraryEvent = 'receipts_filtered' | 'receipts_selected_downloaded' | 'receipts_zip_refused';
/** MUT-1353 (contract 2.45.0, epic MUT-1351): the accountant's trial on the desk, and the client seeing it in Billing. Never a date or a name. */
export type AccountantTrialEvent = 'desk_trial_given' | 'desk_trial_changed' | 'billing_accountant_trial_viewed';
/** MUT-1635 (contract 2.89.0, epic MUT-1585): the issued documents list. Closed lists and booleans only; never a term, a month, a number or a count. */
export type DocumentsListEvent = 'documents_list_filtered' | 'document_preview_opened' | 'documents_bulk_sent' | 'documents_zip_downloaded' | 'documents_zip_refused';
export function trackDocumentsList(event: DocumentsListEvent, properties: Record<string, string | number | boolean> = {}): void {
  void trackPortal(event, properties);
}
export function trackReceipts(event: ReceiptsLibraryEvent, properties: Record<string, string | number | boolean> = {}): void {
  void trackPortal(event, properties);
}
/** MUT-1578 (contract 2.66.0, plan mut-1580-1578): the (i) on "I issue my invoices in another program", the transfer question answered or put off, and the printed account moved. Never a bank or a digit. */
/** MUT-1642: the manual allocation-number step at issue (pilot: whether testers get stuck). */
/**
 * MUT-1695 (contract 2.99.0, epic MUT-1101): what the pilot read needs beside the first-invoice milestone. A document
 * issued (type, where its allocation number came from), an issue refused (type, the server's reason from a closed
 * list), a receipt file stored, the uniform file downloaded. Never a number, a client, an amount or a message.
 */
export type PilotReadEvent = 'document_issued' | 'document_issue_refused' | 'receipt_filed' | 'uniform_file_downloaded' | 'fx_rate_overridden';
/** The refusal reasons the contract lists (lower case); any other reason is `other`. */
export const ISSUE_REFUSAL_CODES = ['allocation_number_required', 'allocation_number_moved', 'allocation_refused', 'allocation_held', 'tax_authority_not_connected', 'issuer_details_required', 'issuing_setup_incomplete', 'certificate_not_valid', 'date_before_last_document', 'credit_exceeds_original', 'exceeds_outstanding', 'mixed_allocation', 'plan_limit', 'customer_tax_id_required', 'profile_tax_details_required', 'currency_not_supported', 'fx_rate_unavailable', 'fx_rate_invalid', 'fx_rate_not_applicable', 'fx_rate_fixed_by_original', 'zero_rated_needs_foreign_customer', 'vat_treatment_not_applicable', 'accountant_approval_required', 'tax_authority_unavailable', 'allocation_grant_number_moved', 'allocation_number_invalid', 'allocation_not_needed', 'date_before_original', 'date_before_credit_note', 'original_paid', 'total_not_positive', 'quantity_invalid', 'discount_invalid', 'original_changed', 'matter_required', 'project_customer_mismatch', 'entry_mismatch', 'external_invoice_attached', 'exempt_dealer_tax_invoice', 'lines_required', 'too_many_lines', 'description_required', 'description_too_long', 'amount_invalid', 'currency_mismatch', 'amount_mismatch', 'receipt_pays_invoice', 'receipt_reversed', 'receipt_already_documented', 'request_settled', 'cheque_details_required', 'reference_required', 'vat_id_invalid', 'feature_off', 'field_not_allowed_for_type', 'customer_or_skip_required', 'valid_until_invalid', 'not_a_quote', 'quote_fully_converted', 'quote_cancelled', 'quote_replaced', 'quote_accepted', 'quote_invoiced', 'repeat_already_issued', 'quote_target_not_allowed', 'quote_mismatch', 'quote_changed', 'share_invalid', 'share_exceeds_remaining', 'convert_outcome_required', 'paid_part_not_allowed', 'payment_or_payments', 'vat_treatment_fixed_by_original', 'country_locked', 'billing_country_required', 'country_from_billing', 'field_not_for_country', 'tax_not_set', 'tax_rate_required', 'tax_rate_not_on_original', 'tax_rate_set_by_country', 'app_update_required', 'jurisdiction_not_live', 'validation_failed', 'conflict', 'not_found', 'idempotency_key_required', 'idempotency_key_reused', 'insufficient_scope', 'unauthenticated', 'session_expired', 'read_only_profile', 'role', 'period_closed', 'rate_limited', 'operation_in_progress', 'internal', 'unknown', 'network'] as const;
/** MUT-1952 (contract 2.155.0): the copy deck's groups, as the contract lists them; any other group is `other`. */
export const ISSUE_REFUSAL_GROUP_VALUES = ['allocation_refused', 'allocation_held', 'tax_authority_unavailable', 'allocation_grant_number_moved', 'tax_authority_not_connected', 'issuing_setup_incomplete', 'lines_count', 'description', 'price_negative', 'currency', 'fx_rate_format', 'cheque_details', 'paid_by', 'vat_id', 'not_issued', 'session', 'role', 'period_closed', 'rate_limited', 'in_progress', 'server', 'offline', 'fx_rate_unavailable', 'prompt'] as const;
export function issueRefusalGroup(group: string): string {
  const lower = group.toLowerCase();
  return ISSUE_REFUSAL_GROUP_VALUES.find((g) => g === lower) ?? 'other';
}
export function issueRefusalCode(reason: string | undefined): string {
  const lower = reason?.toLowerCase();
  return ISSUE_REFUSAL_CODES.find((code) => code === lower) ?? 'other';
}
export type AllocationStepEvent = 'allocation_manual_entered' | 'allocation_step_abandoned' | 'allocation_skipped_shown' | 'issue_client_form_opened' | 'issue_client_form_closed' | 'customer_tax_id_required_shown';
/** MUT-1956 (contract 2.212.0, ADR-558): the issue drawer's customer step. */
export type CustomerStepEvent = 'customer_step_shown' | 'customer_step_done' | 'customer_step_closed';
export type BusinessDetailsEvent = 'issues_elsewhere_info_opened' | 'business_details_answered' | 'payment_account_print_mark_moved' | 'issue_document_transfer';
/** MUT-1409 (epic MUT-1400, contract 2.57.0): the business type answered at setup, from the Home prompt or in Business details, or put off. Never a number or a name. */
/** MUT-1964 (contract 2.153.0): Invoicing step 1 reads the business details. A state and a door only; never a value. */
export type InvoicingIdentityEvent = 'invoicing_identity_shown' | 'invoicing_identity_change_opened';
/** MUT-2420 (contract 2.305.0, ADR-785): a business's billing address. Never the country, a name or a number. */
export type BillingAddressEvent = 'billing_details_prompt_shown' | 'billing_details_confirmed';
export type TaxIdentityEvent = 'tax_identity_answered' | 'tax_identity_later' | 'tax_details_required_shown' | 'tax_details_owner_reminded';
/* MUT-1856 (contract 2.140.0): `tax_details_required_shown` (role, missing_count, malafat) and `tax_details_owner_reminded` (missing_count); never a number or a name. */
/** MUT-1408 (contract 2.58.0): the desk or the Who step's search found a client. Which field matched, never the query. */
export type ClientSearchEvent = 'client_search_used' | 'desk_search_result_opened';
/** MUT-1412 (contract 2.69.0): the accountant's client drawer and Full details (clientIdentityAnalytics.ts). */
/** MUT-1552: an office partner's manager changes (contract 2.110.0). */
export type ClientManagerEvent = 'client_manager_set' | 'client_manager_reassigned' | 'office_set_up' | 'office_member_invited' | 'office_member_joined' | 'office_payroll_access_changed';
export type ClientIdentityEvent = 'client_drawer_opened' | 'client_details_opened' | 'client_number_set' | 'tax_identity_edited' | 'value_copied';
export function trackClientSearch(matchedField: string, place: 'desk' | 'who'): void {
  void trackPortal('client_search_used', { matched_field: matchedField, place });
}
/** MUT-1838 (contract 2.262.0): a result of the desk's search was opened. Never the query, a name, a number or an amount. */
export function trackDeskResultOpened(kind: 'client' | 'document', matchedField: string): void {
  void trackPortal('desk_search_result_opened', { kind, matched_field: matchedField });
}
/** MUT-1806 (contract 2.120.0): a step link of the welcome mail was opened. The step only: no id, no profile. */
export type WelcomeStep = 'client' | 'income' | 'owed';
export function trackWelcomeStepOpened(step: WelcomeStep): void {
  void trackPortal('welcome_mail_step_opened', { step });
}
export type BooksCheckEvent =
  | 'books_check_run'
  | 'books_check_report_opened'
  | 'books_check_finding_applied'
  | 'books_check_fix_all'
  | 'books_check_fix_all_undone'
  | 'books_check_finding_dismissed'
  | 'books_check_teaser_seen'
  | 'books_check_upgrade_clicked'
  | 'books_check_window_changed'
  | 'books_check_returned'
  // MUT-2091 (contract 2.195.0, epic MUT-2086): a row's record opened, saved, deleted, or taken out of an R2 group.
  | 'books_check_record_opened'
  | 'books_check_record_edited'
  | 'books_check_record_deleted'
  | 'books_check_record_removed'
  | 'books_check_record_undone';
export function trackBooksCheck(event: BooksCheckEvent, properties: Record<string, string> = {}): void {
  void trackPortal(event, properties);
}
/** MUT-1332 (contract 2.43.0, epic MUT-1331): a receipt opened from the gallery: its kind and whether its card had a thumbnail. */
export function trackReceiptPreviewOpened(type: 'image' | 'pdf', hasThumb: boolean): void {
  void trackPortal('receipt_preview_opened', { type, has_thumb: hasThumb });
}
/**
 * MUT-731 (ADR-284): Starter's limits (MUT-735 §2.9: the funnel is the clients', never the server's). A limit reached
 * (`plan_cap_reached`, `limit`), Upgrade shown (`plan_upgrade_offered`, `limit`) and pressed (`plan_upgrade_chosen`,
 * `from`, `to`), and Continue free on Starter after a cancel (`starter_continue_chosen`).
 */
export type PlanEvent = 'plan_cap_reached' | 'plan_upgrade_offered' | 'plan_upgrade_chosen' | 'starter_continue_chosen' | 'plan_change_previewed' | 'plan_change_confirmed' | 'plan_change_undone' | 'plan_gift_shown' | 'plan_gift_accepted' | 'onboarding_plan_shown' | 'onboarding_plan_chosen';
/**
 * MUT-758 (ADR-298, contract 2.13.0): the free pilot's events, tagged by the `pilot_` prefix. Billing opened
 * (`days_left`), plans viewed, Write to us pressed, the first scan and first invoice (`hours_since_start`), and a usage
 * line at 90% (`limit`). MUT-1663 (contract 2.93.0): every one carries `cohort` (`pilotCohortOf`), never the slug.
 * Release-only and opt-in like every portal event.
 */
export type PilotEvent = 'pilot_billing_opened' | 'pilot_plans_viewed' | 'pilot_contact_tapped' | 'pilot_first_scan_saved' | 'pilot_first_invoice_issued' | 'pilot_usage_near_cap' | PilotEndEvent;
/**
 * MUT-1109 (contract 2.29.0, ADR-388 amends ADR-298): the pilot-end funnel. Defined here so MUT-1106 fires them typed: the mail
 * landing (`stage`, `cohort`), the recap seen (`place`), Continue to payment (`plan`, `interval`, `offer`), the paid
 * confirmation, and the first open after the grace without a plan. `cohort` is the operator's slug with dashes as
 * underscores, or `other` when the contract doesn't list it (`pilotCohortOf`).
 */
export type PilotEndEvent = 'pilot_end_mail_opened' | 'pilot_recap_viewed' | 'pilot_checkout_started' | 'pilot_converted' | 'pilot_dropped_to_starter';
/** The contract's `cohort` value for an operator-set cohort slug: listed cohorts by name, anything else `other`. */
export function pilotCohortOf(slug: string | null | undefined): string {
  const value = (slug ?? '').replaceAll('-', '_');
  const listed = (ANALYTICS_CONTRACT.events['pilot_end_mail_opened']?.properties?.['cohort']?.values ?? []) as string[];
  return listed.includes(value) ? value : 'other';
}
/**
 * MUT-561: an owner invited an accountant (`accountant_invited`), stopped one or cancelled an invite (`accountant_revoked`,
 * `was`), made a share link (`share_link_created`: period, expires_in_days) or turned one off (`share_link_revoked`); and the owner's Download a period (`period_downloaded`, MUT-314). Definitions:
 * MUT-575's contract.
 */
/** MUT-1004 (contract 2.21.0, MUT-1005): the daily check-in's ask and settings on the portal. */
export type CheckinEvent = 'daily_checkin_prompt_shown' | 'daily_checkin_prompt_answered' | 'daily_checkin_setting_changed';
/** MUT-604 (contract MUT-1005): the owner set the accountant's rhythm (`cadence`, `place`); never the due day. */
export type RhythmEvent = 'reporting_rhythm_set';
export type AccountantEvent = 'accountant_invited' | 'accountant_revoked' | 'share_link_created' | 'share_link_revoked' | 'period_downloaded';
/** MUT-418: the trial's card prompt, from the first-run step (`prompt: first_run`) or the Home banner (`prompt: banner`). */
export type TrialCardPromptEvent = 'trial_card_prompt_shown' | 'trial_card_prompt_accepted' | 'trial_card_prompt_skipped';
/** MUT-619: the setup page's passkey step, offered and answered (`link`: setup | reset | signup; `_not_created` adds `reason`). */
export type SetupPasskeyEvent = 'setup_passkey_offered' | 'setup_passkey_created' | 'setup_passkey_not_now' | 'setup_passkey_not_created';
/** BAR-77 (contract 2.216.0): the Home passkey card, shown (`offers_left`), added, or answered Not now. Never the account or the passkey. */
export type PasskeyOfferEvent = 'passkey_offer_shown' | 'passkey_offer_accepted' | 'passkey_offer_dismissed';
/** MUT-525 (D10): the launch offer seen (`billing_offer_shown`), and Continue opening a Stripe Checkout (`billing_checkout_started`). */
export type BillingOfferEvent = 'billing_offer_shown' | 'billing_checkout_started';

/** MUT-674 (contract 2.15.0): a guide's drawer opened, and Done pressed at its foot. Each carries only the guide's id. */
export type GuideEvent = 'guide_opened' | 'guide_finished';
/** MUT-1243: the "?" Help drawer (`feature`; a topic adds `guide`, a search adds `results_bucket`). Sent through `help/helpTelemetry.ts`. */
export type HelpEvent = 'help_opened' | 'help_topic_opened' | 'help_search_used' | 'help_topic_gap';
/** MUT-1432 (contract 2.50.0): the empty page's guide row. `page` and `guide` are the contract's enum values (guide ids with dashes as underscores); never an amount or a name. */
export type EmptyGuideEvent = 'empty_guide_shown' | 'empty_guide_opened' | 'empty_guide_hidden';
/** MUT-1226 (contract 2.38.0): a moment from the arbiter fully on screen for 1 s (`moment`, `moment_class`, `channel`, `slot`), and answered (`moment`, `answer`). */
export type MomentEvent = 'moment_shown' | 'moment_answered' | 'tips_level_changed' | 'ai_consent_answered';
/** MUT-611 (contract 2.22.0): the one feature prompt shown (`id`), and answered (`id`, `answer`). */
export type PromptEvent = 'prompt_shown' | 'prompt_answered';
/** MUT-582 (contract 2.19.0): the Partner area opened, and the link taken (`method`). The consented instance, like every signed-in event. */
export type PartnerEvent = 'partner_page_viewed' | 'partner_link_copied';
/** MUT-982/983/984 (epic MUT-977, contract 2.26.0): accountant messages. Counts and closed lists only: never a text, a client or a name. */
export type AccountantMessageEvent = 'acct_msg_send_started' | 'acct_msg_step_viewed' | 'acct_msg_sent' | 'acct_msg_scheduled_cancelled' | 'acct_msg_template_saved' | 'acct_msg_test_sent' | 'client_acct_msg_opened' | 'client_acct_msg_muted' | 'accountant_messages_pill_tapped';
/** MUT-1077 (contract 2.25.0): receipts by email: the drawer opened (`from`), the address copied, an address added (`verified`), the first-run card seen and dismissed. */
export type ReceiptEmailEvent = 'receipt_email_sheet_opened' | 'receipt_email_address_copied' | 'receipt_email_sender_added' | 'receipt_email_onboarding_seen' | 'receipt_email_onboarding_dismissed';
/** MUT-1297 (contract 2.42.0): the invoice copies address copied (`place`: row | drawer) and turned on or off (`on`). Never the address. */
export type InvoiceCopiesEvent = 'invoice_copies_address_copied' | 'invoice_copies_switched';
/** MUT-793/794 (contract 2.24.0, MUT-1135): a statement's Confirm (row counts only), its Undo, and an expense marked No receipt. */
export type StatementEvent = 'statement_confirmed' | 'statement_confirm_undone' | 'needs_receipt_waived' | 'statement_rows_moved' | StatementArchiveEvent | StatementPlaceEvent;
/** MUT-2550 (contract 2.267.0, epic MUT-2445): the Statements and Currency exchange places. A closed list only; never an amount, a name or a file. */
export type StatementPlaceEvent = 'statements_list_opened' | 'statement_rows_opened' | 'conversion_delete_undone';
/** MUT-1496 (contract 2.104.0, epic MUT-1493): the statements archive. A closed list each; never an amount, a name or a file. */
export type StatementArchiveEvent = 'statement_view_changed' | 'statement_file_opened' | 'statement_preview_opened' | 'statement_deleted';

/**
 * MUT-995 (epic MUT-989, contract 2.28.0, ux.md §7): payroll. Counts only: never a name, an ID number, a file name, a
 * month or an amount. `payroll_document_uploaded` carries `by` (owner | accountant), `payroll_payslip_uploaded` carries
 * `mode` (single | bulk).
 */
export type PayrollEvent = 'payroll_employee_added' | 'payroll_employee_ended' | 'payroll_document_uploaded' | 'payroll_link_created' | 'payroll_link_revoked' | 'payroll_payslip_uploaded' | 'payroll_bulk_confirmed' | 'payroll_payslip_read' | 'payroll_salary_expense_confirmed' | 'payroll_payslip_ask_opened' | 'payroll_hours_viewed' | 'payroll_hours_employee_opened';
/**
 * MUT-1905 (story MUT-1887, contract 2.142.0 and 2.143.0, ADR-546): the employer's side of Form 101. The tax year and,
 * for an invitation, where the code goes (mobile | email); never the employee, the contact or the profile.
 */
export type Form101Event = 'form101_invited' | 'form101_review_opened' | 'form101_defective_seen';
export function trackForm101(event: Form101Event, properties: { tax_year: number; contact_kind?: 'mobile' | 'email' }): void {
  void trackPortal(event, properties);
}
/** MUT-1130 (contract 2.23.0): a firm owner invited someone (`member_invited`, `role`), and an invitee joined (`invite_accepted`, `days_to_accept`). */
/** MUT-959: an operator turned team access on for a person (the server answered 200). Never the person. */
export type MemberEvent = 'member_invited' | 'invite_accepted' | 'team_access_granted';
/** MUT-1099 (contract 2.29.0): co-owners and the handover (MUT-834, Q2 = B). Never the address, a name or the profile. */
export type CoOwnerEvent =
  | 'co_owner_invited'
  | 'co_owner_invite_cancelled'
  | 'co_owner_accepted'
  | 'co_owner_declined'
  | 'co_owner_removed'
  | 'co_owner_left'
  | 'handover_requested'
  | 'handover_cancelled'
  | 'handover_declined'
  | 'handover_accepted'
  | 'profile_handed_over';
/** Where the launch offer was shown. The contract calls it `place`: `surface` is a shared property. */
export type OfferPlace = 'drawer' | 'banner';

interface UsageState {
  /** null: not answered; 'unavailable': this build has no key, so nothing is ever asked or sent. */
  choice: UsageChoice | null | 'unavailable';
  owner: string | null;
  /** MUT-1115: the server's copy says to ask this person now (never true without it: a launch with no consents doesn't ask). */
  ask: boolean;
}

export const usePortalUsage = create<UsageState>(() => ({ choice: null, owner: null, ask: false }));

/** The slice of posthog-js the portal uses. */
interface PostHogLike {
  init: (key: string, options: Partial<PostHogConfig>, name?: string) => unknown;
  capture: (event: string, properties?: Record<string, unknown>) => unknown;
  opt_out_capturing: () => void;
  opt_in_capturing: (options?: { captureEventName?: false | null }) => void;
  has_opted_out_capturing: () => boolean;
  reset: (resetDeviceId?: boolean) => void;
}

let sdk: PostHogLike | null = null;
/** MUT-1694 (contract 2.100.0): the pilot tester's cohort, kept in memory only (never stored) and stamped on every event by the guard. */
let testerCohort: string | undefined;
/** The billing read shows a pilot (running, in its grace, or a co-owner's): its operator slug becomes the contract's `pilot_cohort`; null clears it. */
export function setTesterCohort(slug: string | null): void {
  testerCohort = slug === null ? undefined : pilotCohortOf(slug);
}
/** MUT-2860: the store reviewers are looking; the guard drops every event. */
let reviewersQuiet = false;
export function setReviewersQuiet(quiet: boolean): void {
  reviewersQuiet = quiet;
}
let loading: Promise<PostHogLike | null> | null = null;
let openedCounted = false;
/** True once this page has opted out: turning it on again starts a fresh ID. */
let silencedInThisPage = false;
let listening = false;

/** Loads the SDK, the contract and its guard together, once per page, and initialises it opted out. */
function loadSdk(): Promise<PostHogLike | null> {
  loading ??= (async () => {
    try {
      const [sdkModule, { documentLocale, posthogInitOptions }] = await Promise.all([import('posthog-js'), import('../../lib/analytics/posthogConfig')]);
      const posthog = sdkModule.default as unknown as PostHogLike;
      posthog.init(
        POSTHOG_KEY,
        posthogInitOptions(() => ({ surface: 'portal', appVersion: APP_VERSION, locale: documentLocale(), ...(testerCohort ? { pilotCohort: testerCohort } : {}), ...(reviewersQuiet ? { silent: true } : {}) })),
      );
      sdk = posthog;
      return posthog;
    } catch {
      // An ad blocker or a network failure must never break the portal
      return null;
    }
  })();
  return loading;
}

/** posthog-js's name for the public pages' own instance: never the consented default one, whatever happens on this page. */
const PUBLIC_INSTANCE = 'public';
let publicLoading: Promise<PostHogLike | null> | null = null;

/** The public pages' instance, once per page: cookieless (the landing's way), so it stores nothing and needs no consent. */
function loadPublicInstance(): Promise<PostHogLike | null> {
  publicLoading ??= (async () => {
    try {
      const [sdkModule, { documentLocale, posthogInitOptions }] = await Promise.all([import('posthog-js'), import('../../lib/analytics/posthogConfig')]);
      const posthog = sdkModule.default as unknown as PostHogLike;
      const options = posthogInitOptions(() => ({ surface: 'portal', appVersion: APP_VERSION, locale: documentLocale(), cookieless: true, ...(reviewersQuiet ? { silent: true } : {}) }));
      return (posthog.init(POSTHOG_KEY, options, PUBLIC_INSTANCE) as PostHogLike | undefined) ?? null;
    } catch {
      return null;
    }
  })();
  return publicLoading;
}

/**
 * MUT-562 (ADR-250): the public pages' counts, a share link's page and an accountant invite's page, sent the
 * landing's cookieless way (their own instance, nothing stored, no person id, no consent prompt) and only from a release build
 * (the gate behind POSTHOG_KEY). Never a token, PIN, email, name or profile id: only the contract's enums.
 */
export type PublicPageEvent =
  | { event: 'share_link_opened'; properties: { period: 'last_1_month' | 'last_2_months' | 'last_3_months' | 'whole_profile' } }
  | { event: 'accountant_accepted'; properties: { via: 'signed_in' | 'signup' } }
  // MUT-2214 (contract 2.204.0): a quote's public page opened (the state it showed), and Accept pressed with a name long enough. Never the name, the quote or an amount.
  | { event: 'quote_page_viewed'; properties: { state: 'open' | 'accepted' | 'expired' | 'closed' } }
  | { event: 'quote_accept_clicked'; properties: Record<string, never> }
  | { event: 'period_downloaded'; properties: { place: 'link_page'; file: 'report' | 'receipts' | 'documents'; months?: number } }
  // MUT-565 (contract 2.8.0): the accept-invite page's 4th-client card, and the Accountant plan's Checkout started from it
  | { event: 'accountant_plan_offer_shown'; properties: { place: 'invite' } }
  | { event: 'billing_checkout_started'; properties: { plan: 'accountant'; interval: 'month'; currency: 'ILS' | 'USD' } }
  // MUT-618 (contract 2.10.0): "Email me a sign-in code" on /sign-in, before anyone is signed in
  | { event: 'sign_in_code_requested'; properties: { resend: boolean } }
  | { event: 'sign_in_code_signed_in'; properties: Record<string, never> }
  | { event: 'sign_in_code_refused'; properties: { reason: 'wrong' | 'expired' | 'too_many_tries' | 'rate_limited' | 'under_review' } }
  // MUT-582 (contract 2.19.0): a partner's /join page, and a sign-up completed through it or not. Never the code or the partner.
  | { event: 'partner_link_opened'; properties: Record<string, never> }
  | { event: 'partner_signup_attributed'; properties: { referred: boolean } }
  // MUT-365 (contract 2.44.0): the /signup plan picker. Only the contract's enums; never the email.
  | { event: 'pricing_viewed'; properties: { offer: boolean } }
  | { event: 'pricing_period_switched'; properties: { period: 'month' | 'year' } }
  | { event: 'pricing_plan_chosen'; properties: { plan: 'starter' | 'solo' | 'business' | 'firm'; period: 'month' | 'year'; currency: 'ILS' | 'USD'; offer: boolean } }
  // MUT-2319 (contract 2.220.0, epic MUT-2316): the email-first sign-in's method buttons and the sign-up's Next. Never the address.
  | { event: 'sign_in_method_chosen'; properties: { method: 'code' | 'passkey' | 'password'; again: boolean } }
  | { event: 'signup_submitted'; properties: { marketing_opt_in: boolean } }
  // MUT-2054 (contract 2.250.0): a mail's page turned the weekly guide off or back on. Never the token or the address.
  | { event: 'mail_prefs_changed'; properties: { category: 'weekly_guide'; state: 'on' | 'off'; place: 'mail_link' } };

export function countPublicPage({ event, properties }: PublicPageEvent): void {
  if (!POSTHOG_KEY) return;
  void loadPublicInstance().then((instance) => {
    try {
      instance?.capture(event, properties);
    } catch {
      // Counting must never break the page
    }
  });
}

/** MUT-582: the /join page was opened. Cookieless and consent-free (nothing stored); never carries the code. */
export function trackPartnerLinkOpened(): void {
  countPublicPage({ event: 'partner_link_opened', properties: {} });
}

/** MUT-582: a sign-up completed; `referred` is the sign-up response's flag. Call only when the response carries it (program off: nothing to count). */
export function trackPartnerSignupAttributed(referred: boolean): void {
  countPublicPage({ event: 'partner_signup_attributed', properties: { referred } });
}

/** MUT-582: the Partner area opened (anonymous, opt-in). Once per page view is the caller's. */
export function trackPartnerPageViewed(): void {
  void trackPortal('partner_page_viewed', {});
}

/** MUT-582: the partner took his link by `method` (anonymous, opt-in). MUT-583 (contract 2.19.0): `download` = Download QR. */
export type PartnerLinkMethod = 'copy' | 'share' | 'qr' | 'download';
export function trackPartnerLinkCopied(method: PartnerLinkMethod): void {
  void trackPortal('partner_link_copied', { method });
}

function readRecord(): { owner: string; choice: UsageChoice } | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(USAGE_RECORD_KEY) ?? 'null');
    if (parsed && typeof parsed === 'object') {
      const { owner, choice } = parsed as Record<string, unknown>;
      if (typeof owner === 'string' && (choice === 'on' || choice === 'off')) return { owner, choice };
    }
  } catch {
    // Unreadable storage or a malformed record: treat as not asked
  }
  return null;
}

/** An answer the server hasn't taken yet (offline, a failed request): sent again at the next sign-in or opening. */
export const USAGE_PENDING_KEY = 'mutaba3a-portal-usage-pending';
type ConsentSource = 'prompt' | 'settings' | 'legacy';
interface PendingAnswer {
  owner: string;
  version: number;
  choice: 'yes' | 'no';
  source: ConsentSource;
}

function readPending(owner: string): PendingAnswer | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(USAGE_PENDING_KEY) ?? 'null') as PendingAnswer | null;
    return parsed && parsed.owner === owner ? parsed : null;
  } catch {
    return null;
  }
}

function writePending(pending: PendingAnswer | null) {
  try {
    if (pending) localStorage.setItem(USAGE_PENDING_KEY, JSON.stringify(pending));
    else localStorage.removeItem(USAGE_PENDING_KEY);
  } catch {
    // Storage refused: the answer is kept for this page only
  }
}

/** Sends one answer to the server; a failure leaves it pending. Returns the consent as the server now has it. */
async function sendAnswer(answer: PendingAnswer): Promise<ConsentState | null> {
  try {
    const state = await api.answerConsent(USAGE_CONSENT.id, { version: answer.version, choice: answer.choice, source: answer.source, surface: 'portal' });
    writePending(null);
    return state;
  } catch {
    writePending(answer);
    return null;
  }
}

function writeRecord(owner: string, choice: UsageChoice) {
  try {
    localStorage.setItem(USAGE_RECORD_KEY, JSON.stringify({ owner, choice }));
  } catch {
    // Private windows can refuse storage; the choice then lasts for this page only
  }
}

/**
 * The choice this browser holds for `owner`, as any tab last wrote it. An "on" belongs to the browser (accepted once,
 * kept across sign-outs and accounts, never asked again); an "off" belongs to the person who chose it.
 */
function storedChoiceFor(owner: string): UsageChoice | null {
  const record = readRecord();
  if (!record) return null;
  return record.choice === 'on' || record.owner === owner ? record.choice : null;
}

/** Still on for the same person, in this tab and in storage (another tab may have turned it off). */
function stillOn(owner: string): boolean {
  const state = usePortalUsage.getState();
  return state.choice === 'on' && state.owner === owner && storedChoiceFor(owner) === 'on';
}

/** Deletes PostHog's own keys (the random ID, its consent record, the window and session marks) from this browser. */
function forgetPosthogStorage() {
  for (const store of [globalThis.localStorage, globalThis.sessionStorage]) {
    try {
      for (const key of Object.keys(store)) if (/^(__)?ph_/.test(key)) store.removeItem(key);
    } catch {
      // Nothing stored, or storage refused: nothing to delete
    }
  }
}

/** Opts the SDK out, then resets its identity, without sending anything (ticket order; the SDK stays opted out). */
function silenceSdk() {
  if (!sdk) return;
  sdk.opt_out_capturing();
  sdk.reset(true);
  silencedInThisPage = true;
}

function clearEverything() {
  silenceSdk();
  forgetPosthogStorage();
  try {
    localStorage.removeItem(USAGE_RECORD_KEY);
  } catch {
    // Storage refused: nothing was kept
  }
}

/** Opts a loaded SDK in for this person; a fresh random ID if this page opted out before. */
function optIn(posthog: PostHogLike) {
  if (!posthog.has_opted_out_capturing()) return;
  if (silencedInThisPage) posthog.reset(true);
  posthog.opt_in_capturing({ captureEventName: false });
  silencedInThisPage = false;
}

/** Another tab changed the choice: follow it here, sending nothing. */
function followOtherTab() {
  const { owner, choice } = usePortalUsage.getState();
  if (!owner || choice === 'unavailable') return;
  const stored = storedChoiceFor(owner);
  if (stored === choice) return;
  usePortalUsage.setState({ choice: stored });
  if (stored === 'on') return;
  silenceSdk();
  // sessionStorage is per tab: the tab that turned it off can't reach this one's
  forgetPosthogStorage();
}

function listenToOtherTabs() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('storage', onStorage);
}

function onStorage(event: StorageEvent) {
  if (event.key === USAGE_RECORD_KEY || event.key === null) followOtherTab();
}

type Resolved = { choice: UsageChoice | null; ask: boolean };

function resolvedFrom(state: ConsentState): Resolved {
  if (!state.answer) return { choice: null, ask: state.ask };
  return { choice: state.answer.choice === 'yes' ? 'on' : 'off', ask: state.ask };
}

/** The answer an upload stands for when the server can't be reached: kept, never asked about again this visit. */
function assumed(consent: ConsentState, answer: PendingAnswer): ConsentState {
  return { ...consent, answer: { version: answer.version, choice: answer.choice, answeredAt: new Date().toISOString() }, ask: false };
}

/**
 * What the server's copy and this browser's cache make of the person's answer: the choice to act on, and whether to
 * ask. Synchronous unless an answer has to be uploaded first (one the last visit couldn't deliver, or a v1 choice kept
 * from before MUT-1115, sent once as `legacy`; the server's rule then decides whether to ask).
 */
function resolveUsage(userId: string, consent: ConsentState | null | undefined, record: { owner: string; choice: UsageChoice } | null): Resolved | Promise<Resolved> {
  const own = record && record.owner === userId ? record : null;
  if (!consent) {
    // No server copy this launch (offline, an error, an older server): never ask; the cache sets the status
    return { choice: own?.choice ?? (record?.choice === 'on' ? 'on' : null), ask: false };
  }
  const pending = readPending(userId);
  const upload = pending ?? (!consent.answer && own ? ({ owner: userId, version: 1, choice: own.choice === 'on' ? 'yes' : 'no', source: 'legacy' } satisfies PendingAnswer) : null);
  if (!upload) return resolvedFrom(consent);
  return sendAnswer(upload).then((state) => resolvedFrom(state ?? assumed(consent, upload)));
}

/**
 * Called once the signed-in person is known, with their `usage_analytics` consent from `/v1/me` (MUT-1115). The answer
 * on the server wins: a yes starts the SDK and counts this opening; a no, or none yet, keeps everything off, and
 * another person's cached "on" is silenced before this person answers.
 */
export async function syncPortalUsage(userId: string, consent?: ConsentState | null): Promise<void> {
  if (!POSTHOG_KEY) {
    usePortalUsage.setState({ choice: 'unavailable', owner: userId, ask: false });
    return;
  }
  listenToOtherTabs();
  const record = readRecord();
  const resolved = resolveUsage(userId, consent, record);
  const { choice, ask } = resolved instanceof Promise ? await resolved : resolved;
  if (choice !== 'on' && record?.choice === 'on' && consent) {
    // This person's answer isn't a yes, but this browser was on (another account, or turned off elsewhere)
    clearEverything();
  } else if (record && record.choice === 'off' && record.owner !== userId) {
    // Another person's "off" is theirs alone: this person is asked for themselves
    clearEverything();
  }
  if (consent && choice !== null) writeRecord(userId, choice);
  usePortalUsage.setState({ choice, owner: userId, ask });
  if (choice !== 'on' || openedCounted) return;
  openedCounted = true;
  const posthog = await loadSdk();
  if (!posthog || !stillOn(userId)) return;
  optIn(posthog);
  posthog.capture('portal_opened');
}

/** The person's answer, from the ask or the You › App switch. Kept with the account (MUT-1112), and on this browser. */
export async function choosePortalUsage(choice: UsageChoice, prompt: UsagePrompt): Promise<void> {
  const { owner, choice: current } = usePortalUsage.getState();
  if (!POSTHOG_KEY || !owner || current === 'unavailable') return;
  writeRecord(owner, choice);
  usePortalUsage.setState({ choice, ask: false });
  // Delivered beside the analytics below, never in front of it: an unreachable server must not hold the answer back
  const delivery = sendAnswer({ owner, version: USAGE_CONSENT.version, choice: choice === 'on' ? 'yes' : 'no', source: prompt === 'first_run' ? 'prompt' : 'settings' });
  try {
    await applyChoice(owner, choice, current, prompt);
  } finally {
    await delivery;
  }
}

async function applyChoice(owner: string, choice: UsageChoice, current: UsageState['choice'], prompt: UsagePrompt): Promise<void> {
  if (choice === 'on') {
    if (current === 'on') return;
    const posthog = await loadSdk();
    // Turned off or signed out while the SDK loaded: that answer wins
    if (!posthog || !stillOn(owner)) return;
    optIn(posthog);
    openedCounted = true;
    posthog.capture('analytics_opted_in', { prompt });
    return;
  }
  if (current === 'on' && sdk && !sdk.has_opted_out_capturing()) {
    // The one last note (D5), sent at once (request_batching is off), then the ID goes
    sdk.capture('analytics_opted_out');
  }
  silenceSdk();
  forgetPosthogStorage();
}

/**
 * Sign-out on this tab or another: nothing is sent for the signed-out page, and the random ID goes (MUT-778, as the
 * privacy policy says). A kept "on" stays on this browser, so the next sign-in counts again under a fresh ID without
 * asking (another account with its own answer on the server follows that answer); an "off" is forgotten too (rule 6).
 */
export function endPortalUsage(): void {
  if (readRecord()?.choice === 'on') {
    silenceSdk();
    forgetPosthogStorage();
  } else {
    clearEverything();
  }
  openedCounted = false;
  usePortalUsage.setState({ choice: null, owner: null, ask: false });
}

/**
 * Counts a confirmed save; does nothing unless the signed-in person turned
 * sharing on. Right after a reload the SDK may still be loading: the save
 * waits for it rather than being lost (review F3).
 */
export async function trackPortal(event: PortalEvent, properties: Record<string, unknown>): Promise<void> {
  const { owner, choice } = usePortalUsage.getState();
  if (choice !== 'on' || !owner) return;
  if (!stillOn(owner)) {
    followOtherTab();
    return;
  }
  const posthog = sdk ?? (await loading);
  if (!posthog || !stillOn(owner)) return;
  try {
    optIn(posthog);
    posthog.capture(event, properties);
  } catch {
    // Counting must never break a save
  }
}

/** The plan events already counted on this page: each limit's notice counts once per page view (a re-render isn't a new one). */
const planEventsCounted = new Set<string>();

/** MUT-731: counts a plan event (anonymous, opt-in); the notices' two once per page view per limit. */
export function trackPlanEvent(event: PlanEvent, properties: Record<string, string> = {}): void {
  const once = event === 'plan_cap_reached' || event === 'plan_upgrade_offered' || event === 'plan_gift_shown';
  const key = `${event}|${JSON.stringify(properties)}`;
  if (once && planEventsCounted.has(key)) return;
  if (once) planEventsCounted.add(key);
  void trackPortal(event, properties);
}

/** MUT-758: counts a pilot event. Once-per-opening and once-per-account are the callers' (the panel, the milestones). */
/** Every pilot event carries the cohort's contract value (MUT-1663, ADR-298 D1 as amended); typed so none can leave without it. */
export type PilotEventProperties = { cohort: string } & Record<string, string | number>;
export function trackPilotEvent(event: PilotEvent, properties: PilotEventProperties): void {
  void trackPortal(event, properties);
}

/** MUT-628 (contract 2.37.0): how the portal's save confirmation closed. An undone entry sent nothing, so it is never also counted as recorded. */
export type SaveMomentOutcome = 'confirmed' | 'auto_confirmed' | 'undone' | 'backgrounded';
export function trackSaveMoment(kind: 'expense' | 'income', outcome: SaveMomentOutcome): void {
  void trackPortal('save_moment_closed', { kind, outcome, entry_point: 'drawer' });
}

/** MUT-674: counts a guide event (anonymous, opt-in); `guide` is the guide file's id. Once per opening is the drawer's, which owns what an opening is. */
/**
 * MUT-1384 (contract 2.51.0, epic MUT-1238): Ask for help opened (`door`), a question accepted (`door`, `category`,
 * `has_context`), and a thread with an unread team reply opened. Never the text, the email or an id.
 */
/** MUT-2084 (contract 2.172.0): the bell's list opened, and a row of it opened (bellAnalytics.ts). */
export type BellEvent = 'bell_opened' | 'bell_item_opened' | 'bell_marked_all_read';
/** MUT-2145 (contract 2.186.0, epic MUT-2131): the business Home on the portal; MUT-2146 (contract 2.190.0, ADR-641): its This month reveal, `home_figures_hidden` carrying how it was hidden, never an amount. Counts and closed lists only; never a name, a number or an amount. */
/** MUT-2090 (contract 2.192.0, epic MUT-2085): the Add lane's `home_add_action` and `statement_day_set`; closed values only, never a day, a tail or a name. */
export type HomeEvent = 'home_viewed' | 'home_document_opened' | 'home_customer_opened' | 'home_figures_revealed' | 'home_figures_hidden' | 'home_add_action' | 'statement_day_set';
export type SupportEvent = 'support_ask_opened' | 'support_message_sent' | 'support_reply_seen' | 'support_call_picked' | 'support_call_link_opened';
export function trackSupport(event: SupportEvent, properties: Record<string, string | boolean> = {}): void {
  void trackPortal(event, properties);
}

export function trackGuide(event: GuideEvent, guide: string): void {
  // The contract's enum values are snake_case, so a guide's id goes with its dashes as underscores.
  // MUT-1432: an opening from an empty page's guide row says so, once (`guide_opened` carries `source: 'empty_page'`).
  const source = event === 'guide_opened' && pendingGuideSource === guide ? { source: 'empty_page' } : {};
  if (event === 'guide_opened') pendingGuideSource = null;
  void trackPortal(event, { guide: guide.replaceAll('-', '_'), ...source });
}

let pendingGuideSource: string | null = null;
/** MUT-1432: the next `guide_opened` for `guide` came from an empty page's guide row. */
export function markGuideFromEmptyPage(guide: string): void {
  pendingGuideSource = guide;
}

/** MUT-1432: counts an empty page guide row event (opt-in, anonymous). */
export function trackEmptyGuide(event: EmptyGuideEvent, page: string, guide?: string): void {
  void trackPortal(event, guide ? { page, guide: guide.replaceAll('-', '_') } : { page });
}

/** MUT-611: counts a feature prompt event; `tip` is the catalog id with its capitals as underscores (the contract's enum values). Once per showing is the banner's. */
export function trackPrompt(event: 'prompt_shown', id: string): void;
export function trackPrompt(event: 'prompt_answered', id: string, answer: 'show_me' | 'not_now'): void;
export function trackPrompt(event: PromptEvent, id: string, answer?: 'show_me' | 'not_now'): void {
  const contractId = id.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  void trackPortal(event, answer ? { tip: contractId, answer } : { tip: contractId });
}

/** MUT-793/794: counts a statement event (anonymous, opt-in); a statement's rows, amounts and names never go with it. */
export function trackStatementEvent(event: StatementEvent, properties: Record<string, number> = {}): void {
  void trackPortal(event, properties);
}

/** The offer/place pairs already counted on this page: `billing_offer_shown` is once per page view per place (D10). */
const offersShown = new Set<string>();

/** Counts the launch offer shown at `place`, once per page view; `offer` is the contract's name for it. */
export function trackOfferShown(offer: string, place: OfferPlace): void {
  const key = `${offer}|${place}`;
  if (offersShown.has(key)) return;
  offersShown.add(key);
  void trackPortal('billing_offer_shown', { offer, place });
}

export function resetPortalUsageForTests() {
  offersShown.clear();
  planEventsCounted.clear();
  sdk = null;
  testerCohort = undefined;
  loading = null;
  publicLoading = null;
  openedCounted = false;
  silencedInThisPage = false;
  if (listening) window.removeEventListener('storage', onStorage);
  listening = false;
  usePortalUsage.setState({ choice: null, owner: null, ask: false });
}

/** The ledger's answers (the server's MomentEventInput list), which are also the contract's `answer` values. */
export type MomentAnswer = 'later' | 'accept' | 'stop' | 'keep' | 'fewer' | 'turn_off' | 'ignored' | 'fewer_like_this' | 'undo';
export type MomentSlotName = 'after_save' | 'idle' | 'launch';

/** MUT-1226: the contract's `moment` value is the catalog id with its dots as underscores. */
const momentValue = (id: string): string => id.replace(/\./g, '_');

/** MUT-1226 (contract 2.38.0): a moment was fully on screen for 1 s. Once per showing. */
export function trackMomentShown(id: string, momentClass: string, slot: MomentSlotName): void {
  void trackPortal('moment_shown', { moment: momentValue(id), moment_class: momentClass, channel: 'portal', slot });
}

/** MUT-1226 (contract 2.38.0): the person answered a moment. */
export function trackMomentAnswered(id: string, answer: MomentAnswer): void {
  void trackPortal('moment_answered', { moment: momentValue(id), answer });
}

/** MUT-1647 (contract 2.173.0): the AI reading ask was answered, after the answer is stored. `approach` none = the Settings switch. */
export function trackAiConsentAnswered(answer: 'yes' | 'later' | 'no', at: 'onboarding' | 'prompt' | 'settings', approach: 'start' | 'review' | 'home' | 'none'): void {
  void trackPortal('ai_consent_answered', { answer, at, approach });
}

/** MUT-2124 (contract 2.183.0, epic MUT-2120): a person chose the profile logging starts in, after the server accepted it. A kind, never a name or an id. */
export function trackDefaultProfileChosen(kind: 'personal' | 'business', source: 'settings' | 'first_entry' | 'invite'): void {
  void trackPortal('default_profile_chosen', { kind, source });
}

/** MUT-2125 (contract 2.183.0, epic MUT-2120): Personal was hidden, once the server accepted it. No name, no id. */
export function trackPersonalHidden(): void {
  void trackPortal('personal_hidden', {});
}

/** MUT-2125 (contract 2.183.0): Personal was shown again (Show Personal, the switch, or Undo), once the server accepted it. */
export function trackPersonalShown(): void {
  void trackPortal('personal_shown', {});
}

export type TipsLevelName = 'more' | 'normal' | 'fewer' | 'off';

/** MUT-1248 (contract 2.39.0): the person set the Tips level under You › Notifications. Only a real change is counted. */
export function trackTipsLevelChanged(from: TipsLevelName, to: TipsLevelName): void {
  if (from === to) return;
  void trackPortal('tips_level_changed', { from, to, source: 'settings' });
}

/** MUT-2138, MUT-2139 (contract 2.202.0): categories. Counts and closed lists only; never a name. */
/** MUT-2434 (contract 2.251.0, epic MUT-1371): a To-review file deleted on the portal (`place`, `count_bucket`), and a large Documents zip prepared by the job (`place`, `outcome`, `seconds_bucket`). Never a file, a name or a period. */
export type MyDocumentsEvent = 'receipt_deleted' | 'documents_zip_prepared';
export type CategoryEvent = 'category_created' | 'category_offer_applied' | 'categories_review_shown' | 'categories_review_completed' | 'categories_review_skipped' | 'expense_client_switch_toggled';
/** MUT-2138 (contract 2.202.0): a person added a category from a picker. Where, and the group: never the name. */
export type CategoryCreatedPlace = 'expense_form' | 'receipt_review' | 'bill' | 'statement' | 'settings' | 'budget';
export function trackCategoryCreated(place: CategoryCreatedPlace, group: string): void {
  void trackPortal('category_created', { place, group });
}

/** BAR-77: the Add a passkey card on Home. `notNowCount` is how many of the three offers the person already spent. */
export function trackPasskeyOffer(event: 'passkey_offer_shown', notNowCount: number): void;
export function trackPasskeyOffer(event: 'passkey_offer_accepted' | 'passkey_offer_dismissed'): void;
export function trackPasskeyOffer(event: PasskeyOfferEvent, notNowCount = 0): void {
  void trackPortal(event, event === 'passkey_offer_shown' ? { offers_left: notNowCount <= 0 ? 'three' : notNowCount === 1 ? 'two' : 'one' } : {});
}
