/**
 * MUT-333 (ADR-188): every table the hard delete of a closed account knows, by name. A test:db reads the catalog
 * (`prisma-account-purge-catalog.test.ts`) and fails when a table with an "organizationId" column, or any foreign key
 * to users, is missing here: a new table can't be left behind by a purge nobody updated.
 */

/** Profile tables, children before parents: everything in a deleted profile goes, in this order (then the profile). */
export const PURGE_PROFILE_TABLES = [
  // MUT-1443: a cheque names its payment, bill payment or expense (RESTRICT), so it goes before all of them.
  'cheques',
  // MUT-1953: an allocation number granted for an issue that may never have become a document (no foreign keys).
  'allocation_grants',
  // MUT-1952: an issue the Tax Authority held, waiting for the accountant's decision (no foreign keys).
  'allocation_holds',
  // MUT-1483: cheques read from email and waiting to be confirmed; the read fields name the drawer and payee. Plain ids, no foreign keys to the rows above.
  'cheque_intakes',
  // MUT-1800: an application names its credit, bill and expense (RESTRICT), so it goes before all of them.
  'supplier_credit_applications',
  'agreement_supplements',
  'retainer_charges',
  'retainer_versions',
  'installments',
  'expense_group_overrides',
  'expense_receipts',
  // MUT-1800: a credit is named by its receipt (gone above) and names its vendor (below).
  'supplier_credits',
  'agreements',
  'payment_allocations',
  // MUT-643: refunds and their sources are ledger rows, purged with the profile (sources before refunds).
  'refund_sources',
  'refunds',
  'payments',
  // MUT-308: an allocation names its posted expense, so it goes first; the posted expenses before the payments and bills
  // they name; the bills' receipts already went above.
  'bill_allocations',
  'expenses',
  'bill_payments',
  'bills',
  'bill_payment_counters',
  'projects',
  'receivable_credits',
  'vendor_names',
  'api_keys',
  // MUT-1751: what was switched on for the profile, and its answer's version.
  'profile_entitlements',
  'entitlement_versions',
  // MUT-1176: partner apps' paired devices; issued documents keep the device's number and name.
  'partner_devices',
  // MUT-1970: the partner outbox names its connection (no foreign keys), so it goes before the integrations.
  'partner_events',
  'business_identity_versions',
  'integrations',
  'audit_events',
  'idempotency_keys',
  'external_references',
  // MUT-2274: a customer's chosen ways to pay name the customer, so they go first (also ON DELETE CASCADE); the profile's
  // ways to pay and their version go with it.
  'customer_pay_methods',
  'pay_methods',
  'pay_method_sets',
  // MUT-665: a client's statement links go with the profile (before the customers they name; also ON DELETE CASCADE).
  'statement_links',
  // MUT-2010: a quote's public links and its acceptance go with the profile (also ON DELETE CASCADE); the quote itself is retained.
  'quote_links',
  'quote_acceptances',
  // MUT-2545: what a customer asked to change on it, and the quotes not sent yet.
  'quote_change_requests',
  'quote_drafts',
  // MUT-2568: delivery notes marked not for invoice (also ON DELETE CASCADE); the notes are retained.
  'delivery_note_marks',
  // MUT-2012: business papers and their links go with the profile (also ON DELETE CASCADE); the files with the bucket prefix.
  // MUT-2496: what was owed to Makhzan of them; `makhzan_erasures` says that all of it goes there too.
  'makhzan_paper_copies',
  'makhzan_paper_switches',
  'business_paper_links',
  'business_papers',
  // MUT-2400: the profile's copies of the custom document types it uses (also ON DELETE CASCADE).
  'business_paper_kinds',
  // MUT-2398: documents an accountant's office asked for through Makhzan, and their files' rows (also ON DELETE CASCADE);
  // the files are attachments (kind REQUESTED_DOCUMENT), which the profile's attachments purge takes with their objects.
  'document_request_files',
  'document_requests',
  // MUT-2689: an office's document lists and batches, and a client out of every batch (also ON DELETE CASCADE).
  'document_request_batch_clients',
  'document_request_batches',
  'document_request_lists',
  // MUT-2008: repeat schedules and their occurrence facts go with the profile (also ON DELETE CASCADE); issued documents are retained.
  'repeat_occurrences',
  'repeat_schedules',
  // MUT-507: the profile's walk-in-customers marker names a customer, so it goes first (also ON DELETE CASCADE).
  'walk_in_customers',
  // MUT-2043: a customer's last payment reminder names the customer, so it goes first (also ON DELETE CASCADE).
  'customer_reminders',
  // MUT-2006: the history of those reminders, the same way.
  'customer_reminder_log',
  // MUT-2322: a customer's collection sequences name the customer, so they go first (also ON DELETE CASCADE); the
  // profile's collection policy goes with it.
  'collection_sequences',
  'collection_policies',
  // MUT-2341: who put a Home item away until tomorrow (also ON DELETE CASCADE).
  'home_dismissals',
  // MUT-2323: a collection file's decisions and its evidence rows name the customer (also ON DELETE CASCADE); the
  // evidence files are attachments (kind CASE_EVIDENCE), which the profile's attachments purge takes with their objects.
  'case_evidence',
  'collection_cases',
  // MUT-2009: a contact import and its per-row answers name the file's people; the file is under the profile's bucket prefix.
  'contact_imports',
  'customers',
  'vat_rates',
  'receivables',
  'attachments',
  'vendors',
  'expense_categories',
  'memberships',
  'fee_proposals',
  'conversions',
  'expense_groups',
  // MUT-1456: which project each group became (no foreign keys).
  'mut1456_group_project_map',
  'entitlement_grants',
  'payment_counters',
  // MUT-478
  'receivable_counters',
  // MUT-559: accountants' access to the deleted profile (also ON DELETE CASCADE).
  'accountant_grants',
  // MUT-306: invitations into the deleted firm (also ON DELETE CASCADE).
  'firm_invitations',
  // MUT-1098: invites to own the deleted profile (also ON DELETE CASCADE).
  'owner_invites',
  // MUT-560: share links to the deleted profile (their viewers cascade; also ON DELETE CASCADE).
  'share_links',
  // MUT-594: the firm's Malafat seats (also ON DELETE CASCADE).
  'external_identities',
  // MUT-646: where the invoicing setup stood (the details and logos it points at are kept, below).
  // MUT-1740: Malafat's brand pack, with the profile.
  'issuer_brand_locales',
  'issuer_brand_packs',
  // MUT-1883: the business profile's brand.
  'business_brand_locales',
  'business_brand',
  'issuing_setup',
  // MUT-647: invoices issued elsewhere (their files are the profile's attachments, deleted with it).
  'external_invoices',
  // MUT-571: the profile's Tax Authority tokens go with it (nothing issued depends on them).
  'tax_authority_connections',
  // MUT-1321: a period's uniform-file sends (metadata only), purged with the profile.
  'uniform_file_transmissions',
  // MUT-735 (ADR-281): the deleted profile's usage events (the person's own, on any profile, go by subjectKey too).
  'usage_events',
  // MUT-782 (ADR-343): the profile's chosen VAT period and each announced period's state.
  'vat_period_records',
  'vat_period_settings',
  // MUT-992 (ADR-396 d6): the profile's employees and their checklist items (items first; also ON DELETE CASCADE). Their
  // files are rows of `attachments` (below) with objects under the profile's prefix.
  'employee_checklist_items',
  // MUT-993: the employees' upload links (before the employees they name; also ON DELETE CASCADE).
  'employee_upload_links',
  // MUT-2431: months of hours filed to the accountant (also ON DELETE CASCADE, with the profile and with the employee).
  'payroll_hours_filings',
  // MUT-994: the payslips (before the employees they name; also ON DELETE CASCADE).
  'payslips',
  // MUT-1901: the Form 101 children, attachments, versions and invitations (before the employees they name; also ON DELETE
  // CASCADE). Their files are rows of `attachments` under the profile's prefix.
  'form101_children',
  'form101_attachments',
  'form101_versions',
  'form101_invitations',
  // MUT-1882: payroll's extension and the directory's change feed go before the directory rows they name.
  'employee_payroll',
  'people_events',
  'directory_employees',
  // MUT-1406 (ADR-474): the business profile's tax identity (also ON DELETE CASCADE).
  'profile_tax_identities',
  // MUT-1164: the profile's accounting-export cards and card map (also ON DELETE CASCADE).
  'accounting_cards',
  'accounting_card_maps',
  // MUT-1640: the profile's background jobs (also ON DELETE CASCADE).
  'background_jobs',
  // MUT-1290: the partner apps' ledger events (also ON DELETE CASCADE).
  'gl_partner_events',
  // MUT-1285: the closed years (also ON DELETE CASCADE).
  'gl_fiscal_years',
  // MUT-1283: what earlier records added to the opening entry (also ON DELETE CASCADE).
  'gl_opening_records',
  // MUT-1281: the journal, lines before entries (the purge sets app.gl_purge, or the triggers refuse), before the accounts they name.
  'gl_entry_attachments',
  'gl_lines',
  'gl_entries',
  'gl_entry_counters',
  // MUT-1280: the books' mappings, then the accounts they name, then the books row (also ON DELETE CASCADE).
  'gl_mappings',
  'gl_accounts',
  'gl_books',
  // MUT-1407: every accountant's number, notes and identity-seen stamp for the deleted profile (also ON DELETE CASCADE).
  'accountant_client_records',
  // MUT-791: statements being read, and what they read (also ON DELETE CASCADE; files under the profile's prefix).
  'bank_statement_reads',
  // MUT-792: the rows the profile took from statements, as hashed keys (also ON DELETE CASCADE).
  'bank_statement_row_keys',
  // MUT-1135: the profile's statement Confirms (after expenses, which point at them; also ON DELETE CASCADE).
  'bank_statement_confirms',
  // MUT-1472: the profile's cards and bank accounts, after everything that names one (expenses, payments, bill payments,
  // statement reads and Confirms; the foreign keys are RESTRICT).
  'payment_accounts',
  // MUT-2007: a profile's saved items go with it (also ON DELETE CASCADE).
  'saved_items',
  // MUT-1515: budgets, their lines and each line's history (also ON DELETE CASCADE, as a transfer line to a deleted profile is).
  'budget_line_changes',
  'budget_lines',
  'budgets',
  // MUT-2456: goals and the money set aside (also ON DELETE CASCADE).
  'savings_goal_entries',
  'savings_goals',
  // MUT-2622: the months answered of a regular amount, before the items they belong to.
  'regular_months',
  // MUT-2462: what is regular, and the suggestions put away (also ON DELETE CASCADE).
  'regular_items',
  'regular_dismissals',
  // BAR-46: what the business's team in the Team service was last known as (also ON DELETE CASCADE).
  'business_teams',
  // MUT-2898: its details in the Team service still to be taken (also ON DELETE CASCADE).
  'team_details_carries',
  // MUT-2505: who manages employees there, and the setup's write lease (also ON DELETE CASCADE).
  'setup_people_editors',
  'setup_write_leases',
  // MUT-2418: the business's billing address (also ON DELETE CASCADE).
  'organization_billing_details',
  // MUT-2452: what the deleted business's owners took (also ON DELETE CASCADE).
  'own_withdrawals',
  // MUT-1072: receipts-by-email senders pointing to the deleted profile, whoever's (also ON DELETE CASCADE).
  'receipt_email_senders',
  // MUT-1073: forwarded emails (after expense_receipts, which point at them; also ON DELETE CASCADE; their .eml files
  // are under the profile's prefix).
  'inbound_emails',
  // MUT-1060: the books check's rows (findings before their Fix-all batches and runs; also ON DELETE CASCADE).
  'books_check_findings',
  'books_check_fix_alls',
  'books_check_runs',
  'books_check_dismissals',
  // MUT-981: the accountant messages the deleted profile's owners received (their deliveries go with them; also ON DELETE CASCADE).
  'accountant_messages',
  // MUT-507: invoice-inbox items; nothing points at them (their file goes with the profile's prefix).
  'income_invoices',
  // MUT-1297: the copies emails (after income_invoices, which point at them) and the addresses (after their emails);
  // also ON DELETE CASCADE; kept originals are under the profile's prefix.
  'invoice_copy_emails',
  'invoice_copy_addresses',
  // MUT-1714: the files on conversation messages (before their threads; also ON DELETE CASCADE; the bytes are under the profile's prefix).
  'support_message_files',
  // MUT-1240: support threads asked from inside the deleted profile (their messages cascade; also ON DELETE CASCADE).
  'support_threads',
  // MUT-1725 (ADR-512 d5): who wrote or amended each row in the deleted client book (also ON DELETE CASCADE). Rows the
  // deleted profile's own office wrote in other books keep no office (SET NULL).
  'office_entries',
] as const;

/** Tables with an "organizationId" column the profile delete deliberately leaves to the database or keeps. */
export const PURGE_PROFILE_TABLES_EXEMPT: Readonly<Record<string, string>> = {
  billing_subscriptions: 'SET NULL: a subscription is its payer’s; the closing person’s own are deleted with their billing account',
  storage_purges: 'the queue of deleted profiles whose bucket prefix still has to be emptied (R1)',
  makhzan_erasures: 'the queue of what deleted profiles still have at Makhzan, until it confirms (MUT-2496)',
  // MUT-568 (ADR-260, Basel 2026-11-22): issued documents and the details printed on them outlive the account; no
  // foreign keys hold them, a trigger refuses their deletion, and MUT-644's sweep removes each document 7 years after
  // its own date, the profile's own rows with the last (ADR-277 as amended 2026-11-25).
  issuer_details: 'kept 7 years, until its last document goes: the business details printed on its issued documents (MUT-644)',
  issued_document_counters: 'kept 7 years, until its last document goes: numbering of the retained documents (MUT-644)',
  issued_day_closes: 'kept 7 years, until its last document goes: the day closes over its issued documents, INSERT-only (MUT-1274, MUT-644)',
  issued_day_close_counters: 'kept 7 years, until its last document goes: numbering of the day closes (MUT-1274)',
  issued_documents: 'kept 7 years from each document\'s date: legal records, INSERT-only (MUT-644)',
  issued_document_lines: 'kept 7 years from each document\'s date: legal records, INSERT-only (MUT-644)',
  issued_document_payment_lines: 'kept 7 years from each document\'s date: how a receipt was paid, INSERT-only (MUT-1481, MUT-644)',
  issued_document_copies: 'kept 7 years from each document\'s date: legal records, INSERT-only (MUT-644)',
  issued_document_deliveries: 'kept 7 years from each document\'s date: the delivery state of a copy MTB3A emailed (MUT-1435, MUT-644)',
  issued_document_cancellations: 'kept 7 years from each document\'s date: a payment request\'s cancellation, INSERT-only (MUT-662, MUT-644)',
  quote_conversions: 'kept 7 years from each document\'s date: what a document issued from a quote covers of it, INSERT-only (MUT-1975, MUT-644)',
  issued_document_clearances: 'kept 7 years from each document\'s date: the tax authority\'s clearance of it (Israel: the allocation number), INSERT-only (MUT-924, MUT-644)',
  issued_document_notes: 'kept 7 years from each document\'s date: internal notes on it, never printed or sent; deleted with it (MUT-1599, MUT-644)',
  issued_cancellation_counters: 'kept 7 years, until its last document goes: numbering of the retained cancellations (MUT-662, MUT-644)',
  issuer_logos: 'kept 7 years, until its last document goes: the logo each retained document prints (MUT-646, MUT-644)',
  issuer_sign_images: 'kept 7 years, until its last document goes: the signature and stamp each retained document prints (MUT-1633, MUT-644)',
  issued_document_originals: 'kept 7 years from each document\'s date: each retained document\'s signed original, INSERT-only (MUT-641, MUT-644)',
  issued_document_original_undelivered: 'kept 7 years from each document\'s date, with its original: a download of it that broke off, until the next takes it (MUT-2800)',

  digital_document_consents: 'kept 7 years, until its last document goes: customers\' consent to digital documents, INSERT-only (MUT-1184, MUT-644)',

  // MUT-644 (ADR-277 D5): the sweep's own log; it outlives the rows it records.
  issuing_retention_events: 'the retention log of closed profiles\' issued documents: sweeps and exported archives (MUT-644)',
};

/**
 * MUT-644 (ADR-277 D4, amended 2026-11-25): what the retention sweep deletes one document at a time, 7 years after its
 * own date, each with the column naming the document: the document itself, its lines, copies, kept original and
 * cancellation.
 */
export const RETAINED_ISSUING_DOCUMENT_TABLES = [
  ['issued_document_lines', 'documentId'],
  ['issued_document_payment_lines', 'documentId'],
  ['issued_document_copies', 'documentId'],
  ['issued_document_deliveries', 'documentId'],
  ['issued_document_originals', 'documentId'],
  ['issued_document_original_undelivered', 'documentId'],
  ['issued_document_cancellations', 'documentId'],
  ['quote_conversions', 'documentId'],
  ['issued_document_notes', 'documentId'],
  ['issued_document_clearances', 'documentId'],
  ['issued_documents', 'id'],
] as const;

/** The profile's own retained rows, deleted with its last document (or by an erasure, D7). */
export const RETAINED_ISSUING_PROFILE_TABLES = ['issuer_details', 'issued_document_counters', 'issued_cancellation_counters', 'issuer_logos', 'issuer_sign_images', 'digital_document_consents', 'issued_day_closes', 'issued_day_close_counters'] as const;

/** Every retained issuing table: exactly the "kept 7 years" exemptions above (a unit test pins it). */
export const RETAINED_ISSUING_TABLES = [...RETAINED_ISSUING_DOCUMENT_TABLES.map(([table]) => table), ...RETAINED_ISSUING_PROFILE_TABLES] as const;

/**
 * What the purge does with every column that points at users (`table.column`):
 *   delete    — the person's own row goes;
 *   anonymize — on profiles that survive, the column is set to null (D7);
 *   owner     — the profile they created: transferred (D6) or deleted with its rows.
 */
export const PURGE_USER_COLUMNS: Readonly<Record<string, 'delete' | 'anonymize' | 'owner'>> = {
  'account_setup_tokens.userId': 'delete',
  // MUT-2768: the person's names for vendors (ON DELETE CASCADE).
  'person_vendor_aliases.userId': 'delete',
  'billing_accounts.userId': 'delete',
  'entitlement_grants.userId': 'delete',
  // MUT-752: a pilot grant the person referred stays on its tester, with no referrer named (SET NULL).
  'entitlement_grants.referredByUserId': 'anonymize',
  // MUT-1352 (ADR-469): a trial the person gave as an accountant stays on its customer, with no giver named (SET NULL).
  'entitlement_grants.givenByUserId': 'anonymize',
  // MUT-532: the person's pauses, stay offer, cancels and switches (also ON DELETE CASCADE).
  'billing_retention_events.userId': 'delete',
  // MUT-734: the person's plan changes (also ON DELETE CASCADE).
  'billing_plan_changes.userId': 'delete',
  // MUT-1102 (ADR-388): the pilot-end notices sent to the person (also ON DELETE CASCADE, and with their grant's).
  'pilot_end_notices.userId': 'delete',
  'inbox_entries.userId': 'delete',
  // MUT-2341: the person's dismissed Home items (also ON DELETE CASCADE).
  'home_dismissals.userId': 'delete',
  // MUT-2052 (ADR-745): the campaign mails sent to the person, with their clicks (also ON DELETE CASCADE).
  'mail_sends.userId': 'delete',
  // MUT-2339: the day of the person's last collections push (also ON DELETE CASCADE).
  'collection_push_log.userId': 'delete',
  // BAR-38 (ADR-711): the person's link to their Barmajiyat Identity account (ON DELETE CASCADE).
  'barmajiyat_identities.userId': 'delete',
  // MUT-2009: who uploaded an import, on a profile that survives (SET NULL).
  'contact_imports.createdByUserId': 'anonymize',
  'memberships.userId': 'delete',
  'passkeys.userId': 'delete',
  // MUT-780: the person's phone push tokens (also ON DELETE CASCADE).
  'push_devices.userId': 'delete',
  // MUT-980: the accountant's message templates and their office name (also ON DELETE CASCADE; the bodies go with their template).
  'accountant_message_templates.accountantUserId': 'delete',
  'accountant_message_settings.accountantUserId': 'delete',
  // MUT-981: the accountant's sends and both sides of a mute go with the person; the messages they received go with them;
  // messages they wrote stay with their readers, without the accountant's id (SET NULL; the name sent with it stays).
  'accountant_message_sends.accountantUserId': 'delete',
  'accountant_messages.recipientUserId': 'delete',
  'accountant_messages.accountantUserId': 'anonymize',
  // MUT-1711: a message's deliveries to the person go with them (also ON DELETE CASCADE).
  'accountant_message_deliveries.recipientUserId': 'delete',
  'accountant_message_mutes.recipientUserId': 'delete',
  'accountant_message_mutes.accountantUserId': 'delete',
  // MUT-2001 (ADR-626): the requests an accountant sent go with them (also ON DELETE CASCADE); requests sent to the person
  // stay with their accountant without the person: their id (SET NULL), address and note are cleared.
  'accountant_client_requests.accountantUserId': 'delete',
  'accountant_client_requests.targetUserId': 'anonymize',
  // MUT-1072: the person's receipts-by-email senders (also ON DELETE CASCADE).
  'receipt_email_senders.userId': 'delete',
  // MUT-1060: who ran a books check, applied or dismissed a finding: the rows stay with their profile, naming no one (SET NULL).
  'books_check_runs.requestedByUserId': 'anonymize',
  'books_check_findings.appliedByUserId': 'anonymize',
  'books_check_dismissals.dismissedByUserId': 'anonymize',
  'books_check_fix_alls.appliedByUserId': 'anonymize',
  // MUT-1112: the person's consent answers (also ON DELETE CASCADE); consent_counts name no one.
  'consent_answers.userId': 'delete',
  // MUT-2318 (ADR-724): the history of the person's marketing_email answers (also ON DELETE CASCADE).
  'consent_events.userId': 'delete',
  // MUT-2375 (ADR-728): who recorded it for someone else (an accountant); the other person's history stays, naming no one (SET NULL).
  'consent_events.recordedByUserId': 'anonymize',
  // MUT-1240: the person's support threads go with them (their messages cascade; also ON DELETE CASCADE). Threads an
  // operator owned, and the replies they wrote, stay without their id (SET NULL).
  // M3 (epic MUT-1238 security review): threads whose requesterEmail is the person's address go too (prisma.ts purge).
  'support_threads.userId': 'delete',
  'support_threads.ownerId': 'anonymize',
  'support_messages.authorUserId': 'anonymize',
  // MUT-1714: who uploaded a file on a message; the file stays with its thread, naming no one (SET NULL).
  'support_message_files.uploadedByUserId': 'anonymize',
  'support_thread_views.operatorUserId': 'delete',
  // MUT-1711 / MUT-1245: an operator's or member's thread read marks go with them; a call they offered, and the counterparty of an
  // accountant thread, stay on the surviving thread without their id (SET NULL).
  'support_thread_reads.userId': 'delete',
  'support_calls.offeredByUserId': 'anonymize',
  'support_threads.counterpartyUserId': 'anonymize',
  // MUT-1563: who closed a document inquiry; the thread stays, naming no one (SET NULL).
  'support_threads.closedByUserId': 'anonymize',
  // MUT-2257 (ADR-661): a review item assigned to the person stays, with no reviewer (SET NULL); their public name and
  // title on reviewed pages go with them (also ON DELETE CASCADE).
  'review_items.reviewerUserId': 'anonymize',
  'reviewer_profiles.userId': 'delete',
  // MUT-1224 (ADR-441): the person's moments ledger (also ON DELETE CASCADE).
  'moment_events.userId': 'delete',
  // MUT-2083 (ADR-631): the bell's reminder events and request read receipts (also ON DELETE CASCADE).
  'notification_events.userId': 'delete',
  // MUT-1002: the daily check-in send log.
  'daily_checkin_sends.userId': 'delete',
  // MUT-1073: the emails the person's senders forwarded (also ON DELETE CASCADE).
  'inbound_emails.userId': 'delete',
  'sessions.userId': 'delete',
  'signup_reviews.userId': 'delete',
  'terms_acceptances.userId': 'delete',
  'user_feature_grants.userId': 'delete',
  // MUT-580: the person's own referral and their partner links go; referrals they brought keep their counts (partnerKey).
  'referrals.referredUserId': 'delete',
  'referrals.partnerUserId': 'anonymize',
  'partner_links.partnerUserId': 'delete',
  // MUT-585: the partner's acceptances go with him.
  'partner_terms_acceptances.userId': 'delete',
  // MUT-581: paid invoices are payment truth: they stay, with no person (card and payer cleared in the purge).
  'billing_invoices.userId': 'anonymize',
  // MUT-434: the person's agent grants (their codes and tokens cascade) and the consent requests they decided.
  'oauth_grants.userId': 'delete',
  'oauth_authorization_requests.userId': 'delete',
  // MUT-594/595: the person's links to Malafat; the firm's next member sync adds them back as pending seats.
  'external_identities.userId': 'delete',
  // MUT-595: the person's Sign in with Malafat attempts (also ON DELETE CASCADE).
  'malafat_sign_ins.userId': 'delete',
  // MUT-618: the person's emailed sign-in codes (also ON DELETE CASCADE).
  'sign_in_codes.userId': 'delete',
  // MUT-710: the person's two-step sign-in, recovery codes and pending challenges (also ON DELETE CASCADE).
  'two_factor.userId': 'delete',
  'two_factor_recovery_codes.userId': 'delete',
  'two_factor_challenges.userId': 'delete',
  // MUT-1151: the person's security alerts and sign-in devices (also ON DELETE CASCADE).
  'security_alerts.userId': 'delete',
  'sign_in_devices.userId': 'delete',
  'user_idempotency_keys.userId': 'delete',
  'webauthn_challenges.userId': 'delete',
  // MUT-559: the person's grants as an accountant go with them; invites they sent as an owner lose their name.
  'accountant_grants.accountantUserId': 'delete',
  'accountant_client_records.accountantUserId': 'delete',
  // MUT-1549: the staff member who manages a client for the office stays off the record when they go (SET NULL).
  'accountant_client_records.managerUserId': 'anonymize',
  // MUT-1549: an office member's client scope goes with them (also ON DELETE CASCADE).
  'office_member_scopes.userId': 'delete',
  // MUT-1725: the person who recorded or amended an office-written row in a book that survives is forgotten (SET NULL).
  'office_entries.createdByUserId': 'anonymize',
  'office_entries.updatedByUserId': 'anonymize',
  'accountant_numbering_ranges.accountantUserId': 'delete',
  'accountant_grants.invitedByUserId': 'anonymize',
  // MUT-306: firm invitations the person sent or decided stay with the firm, without their name.
  'firm_invitations.invitedByUserId': 'anonymize',
  'firm_invitations.decidedByUserId': 'anonymize',
  // MUT-1098: owner invites on surviving profiles keep their history with no person named (SET NULL). A PENDING invite to
  // the person's address stays: it can only be accepted by a new account on that address, and it expires (plan T10).
  'owner_invites.invitedByUserId': 'anonymize',
  'owner_invites.acceptedUserId': 'anonymize',
  'owner_invites.targetUserId': 'anonymize',
  // MUT-665: a statement link the person made on a profile that survives stays, revocable by the remaining owners.
  'statement_links.createdByUserId': 'anonymize',
  // MUT-763: accounts an accountant provisioned for customers stay, with no accountant on record (SET NULL).
  'users.provisionedByUserId': 'anonymize',
  // MUT-560: links the person created on profiles that survive stay, revocable by the remaining owners.
  'share_links.createdByUserId': 'anonymize',
  // MUT-791: a statement the person uploaded stays the profile's until it expires (7 days).
  'bank_statement_reads.uploadedByUserId': 'anonymize',
  'conversions.createdByUserId': 'anonymize',
  'expense_groups.createdByUserId': 'anonymize',
  'expense_receipts.approvedByUserId': 'anonymize',
  'expense_receipts.uploadedByUserId': 'anonymize',
  // MUT-507: an inbox item on a profile that survives keeps its money and outcome, without the person (SET NULL).
  'income_invoices.uploadedByUserId': 'anonymize',
  'income_invoices.approvedByUserId': 'anonymize',
  // MUT-1297: a copies address on a profile that survives stays; the person no longer owns it (SET NULL).
  'invoice_copy_addresses.ownerUserId': 'anonymize',
  'expenses.createdByUserId': 'anonymize',
  'organizations.firmRequestedByUserId': 'anonymize',
  // MUT-2651: the firm stays; its next member is named at commit (mut2651 triggers).
  'organizations.firmOwnerUserId': 'anonymize',
  'payments.createdByUserId': 'anonymize',
  // MUT-308: bills and bill payments the person entered on a firm that survives keep their money, lose the name.
  'bills.createdByUserId': 'anonymize',
  'bill_payments.createdByUserId': 'anonymize',
  'organizations.ownerUserId': 'owner',
  'organizations.personalOwnerUserId': 'owner',
};

/** Columns that name a person with no foreign key (R14): anonymized the same way. */
export const PURGE_UNKEYED_USER_COLUMNS = [
  // MUT-2010: who made a quote link, and who marked a quote accepted; plain ids, no foreign key.
  'quote_links.createdByUserId',
  'quote_acceptances.recordedByUserId',
  // MUT-2545: who saved a quote not sent yet.
  'quote_drafts.createdByUserId',
  // MUT-2568: who marked a delivery note not for invoice.
  'delivery_note_marks.markedByUserId',
  // MUT-2012: who saved a business paper or shared it; plain ids.
  'business_papers.createdByUserId',
  'business_paper_links.createdByUserId',
  // MUT-2400: who added a custom document type to a profile; a plain id.
  'business_paper_kinds.createdByUserId',
  // MUT-2398: who asked for the documents; a plain id.
  'document_requests.createdByUserId',
  // MUT-2689: who saved a list, sent a batch, or asks a client of it; plain ids.
  'document_request_lists.createdByUserId',
  'document_request_batches.createdByUserId',
  'document_request_batch_clients.userId',
  // MUT-2008: who made a repeat schedule; a plain id.
  'repeat_schedules.createdByUserId',
  'receivables.createdByUserId',
  'usage_events.actorUserId',
  // MUT-782 (ADR-343): who chose a profile's VAT period, said Done, and reviewed a period; plain ids, no foreign key.
  'vat_period_settings.setByUserId',
  // MUT-2418: who confirmed the billing details; a plain id.
  'organization_billing_details.confirmedByUserId',
  'vat_period_records.doneByUserId',
  'vat_period_records.reviewedByUserId',
  // MUT-1135: who confirmed a statement; a plain id, no foreign key.
  'bank_statement_confirms.confirmedByUserId',
  // MUT-1151: the incident register keeps its rows, without the person they were about.
  'security_incidents.subjectUserId',
  // MUT-992: who added an employee, and who last set a checklist item (owner or accountant); plain ids, no foreign key.
  'directory_employees.createdByUserId',
  'directory_employees.linkedUserId',
  'employee_checklist_items.statusByUserId',
  // MUT-993: who made an upload link; a plain id.
  'employee_upload_links.createdByUserId',
  // MUT-1901: who started or reviewed a Form 101, and who sent the employee's invitation; plain ids.
  'form101_versions.createdByUserId',
  'form101_versions.reviewedByUserId',
  'form101_invitations.createdByUserId',
  // MUT-994: the accountant who filed a payslip; a plain id.
  'payslips.uploadedByUserId',
  // MUT-1406: who first gave a business profile's type; a plain id.
  'profile_tax_identities.answeredByUserId',
  // MUT-1281: who posted a manual journal entry; a plain id.
  'gl_entries.actorId',
  // MUT-1164: who last set a card; a plain id.
  'accounting_cards.updatedBy',
  // MUT-1599: who wrote an internal note on an issued document; a plain id (the note stays, without its author).
  'issued_document_notes.createdByUserId',
  // MUT-2043: who last reminded a customer to pay; a plain id (the date stays, without who).
  'customer_reminders.remindedByUserId',
  // MUT-2006: who sent a reminder; a plain id.
  'customer_reminder_log.remindedByUserId',
  // MUT-2322: who started a collection sequence, who last changed the collection policy; plain ids.
  'collection_sequences.startedByUserId',
  'collection_policies.updatedByUserId',
  // MUT-2323: who dismissed or acted on a collection file, who added evidence; plain ids.
  'collection_cases.dismissedByUserId',
  'collection_cases.actedByUserId',
  'case_evidence.createdByUserId',
  // MUT-1472: who added a card or bank account; a plain id.
  'payment_accounts.createdByUserId',
  // MUT-2007: who saved an item; a plain id.
  'saved_items.createdByUserId',
  // MUT-2452: who took the money; a plain id. The business keeps the amount and the date.
  'own_withdrawals.personUserId',
  // MUT-1515: who approved, prepared, added or changed a budget; plain ids (the figures stay).
  'budgets.approvedByUserId',
  'budgets.preparedByUserId',
  'budget_lines.createdByUserId',
  'budget_lines.changedByUserId',
  'budget_line_changes.userId',
  // MUT-2274: who turned the bank account on for customers, who last changed the ways to pay; plain ids.
  'pay_methods.bankSharedConfirmedByUserId',
  'pay_method_sets.updatedByUserId',
  'customer_pay_methods.updatedByUserId',
  // MUT-1443: who recorded a cheque; a plain id.
  'cheques.createdByUserId',
  // MUT-1800: who made a supplier credit, applied it and undid it; plain ids.
  'supplier_credits.createdByUserId',
  'supplier_credit_applications.createdByUserId',
  'supplier_credit_applications.reversedByUserId',
  // MUT-1321: who sent a period's uniform files; a plain id, no foreign key.
  'uniform_file_transmissions.createdByUserId',
  // MUT-2257 (ADR-661): who decided or recorded a review decision, and who acted in the review audit; plain ids. These rows are
  // append-only: the purge nulls them under mutaba3a.review_bypass (the trigger's one exception). The public name a
  // decision captured (reviewerPublic) stays: it is the record of what a public page says, shown with his consent.
  'review_decisions.reviewerUserId',
  'review_decisions.recordedByUserId',
  'review_events.actorId',
] as const;
