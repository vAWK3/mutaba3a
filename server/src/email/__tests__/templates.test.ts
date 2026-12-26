import guideCopy from '../../weekly-guide/guide-copy.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { TEMPLATE_IDS, type MailTemplateId, type TemplateVars } from '../ports.js';
import { renderMail } from '../templates/index.js';
import { mailDay } from '../templates/copy.js';
import { pilotDay } from '../templates/pilot-end-copy.js';
import { cardTrialDay } from '../templates/card-trial-copy.js';
import { SECONDARY_INK, TEXT_PAIRS } from '../templates/layout.js';
import { ART_FILES, MAIL_ART_PATH, type CustomerTemplateId } from '../templates/look.js';

/**
 * MUT-359 A1 (ADR-159 §5, brief §8.4): every mail exists in English and Arabic, Arabic is RTL, nothing but the
 * links the caller passes is fetched or linked, and no mail ever carries an amount, a currency or a date.
 */
const LINK = 'https://portal.example.test/setup#tok_ABC123def';
const SUBSCRIBE = 'https://portal.example.test/?billing=true&step=subscribe';
const EXPORT = 'https://portal.example.test/?yourData=true';
/** MUT-1104: a creator's pilot-end mail variables (the same for the six stages). */
const PILOT_END_SAMPLE = {
  role: 'creator' as const,
  managerName: null,
  plan: 'business' as const,
  endsOn: { year: 2027, month: 2, day: 28 },
  graceEndsOn: { year: 2027, month: 3, day: 7 },
  starterOn: { year: 2027, month: 3, day: 8 },
  recap: { transactions: 137, allocationNumbers: 41, minutesSaved: 1100 },
  offer: { percentOff: 50, endsOn: { year: 2027, month: 2, day: 28 } },
  link: 'https://portal.example.test/?billing=true&pilot_mail=d7&step=subscribe',
  offLink: 'https://portal.example.test/mail-off?mail=pilot-end#tok_ABC123def',
};
const SAMPLE: { [T in MailTemplateId]: TemplateVars[T] } = {
  'finish-signup': { link: LINK, validHours: 24 },
  'account-exists': { signInLink: 'https://portal.example.test/', recoverLink: 'https://portal.example.test/recover' },
  'reset-password': { link: LINK, validHours: 1 },
  'finish-setup': { link: LINK, validHours: 72 },
  'password-changed': { first: false, signInLink: 'https://portal.example.test/' },
  'account-under-review': {},
  'account-ready': { signInLink: 'https://portal.example.test/' },
  welcome: { variant: 'signup', steps: { client: 'https://portal.example.test/start/client?from=welcome', income: 'https://portal.example.test/start/income?from=welcome', owed: 'https://portal.example.test/start/owed?from=welcome' }, stores: { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=x' } },
  'account-declined': { supportAddress: 'help@example.test' },
  'review-digest': { pending: 3, command: 'npm --prefix server run signups:review', reviewLink: 'https://portal.example.test/operator/signups' },
  'trial-ending-soon': { daysLeft: 3, subscribeLink: SUBSCRIBE },
  'trial-ended': { subscribeLink: SUBSCRIBE, exportLink: EXPORT },
  'trial-locking-soon': { daysLeft: 2, subscribeLink: SUBSCRIBE, exportLink: EXPORT },
  'account-closing': { deleteOn: { year: 2026, month: 11, day: 23 }, signInLink: 'https://portal.example.test/sign-in' },
  'coowner-coverage-ending': { profileName: 'Sader Studio', endsOn: { year: 2026, month: 12, day: 31 }, signInLink: 'https://portal.example.test/sign-in' },
  'passkey-added': { passkeyName: 'iCloud Keychain', signInLink: 'https://portal.example.test/' },
  'offer-renewing-soon': { renewsOn: { year: 2027, month: 11, day: 12 }, listAmount: 29000, currency: 'ILS', manageLink: 'https://portal.example.test/?billing=true' },
  'card-failed': { updateLink: 'https://portal.example.test/?billing=true' },
  'card-failed-reminder': { daysLeft: 6, readOnlyAfter: true, updateLink: 'https://portal.example.test/?billing=true' },
  'product-news': { month: { year: 2026, month: 12 }, subject: 'Receipts now read themselves', headline: 'This month', paragraphs: [['Scan a receipt and the amount, date and shop fill in.'], ['\u2022 Plans: ', { ltr: 'https://example.test/news' }]], offLink: 'https://portal.example.test/mail-off?mail=product-news#tok_ABC123def' },
  'weekly-guide': { guideId: 'receipts-by-email', link: 'https://portal.example.test/?guide=receipts-by-email', offLink: 'https://portal.example.test/mail-off?mail=weekly-guide#tok_ABC123def' },
  'comeback-offer': { stage: 'day-90', firstMonth: 900, listMonth: 2900, firstYear: 27000, listYear: 29000, currency: 'ILS', subscribeLink: 'https://portal.example.test/?billing=true&step=subscribe', offLink: 'https://portal.example.test/mail-off?mail=offers#tok_ABC123def' },
  'tax-authority-reconnect': { stage: 'soon', daysLeft: 6, profileName: 'Sader Studio', link: 'https://portal.example.test/p/sample-profile/you/invoicing' },
  'form101-decision': { employerName: 'Studio Haddad', taxYear: 2027, decision: 'accepted' },
  'plan-change-scheduled': { plan: 'solo', changesOn: { year: 2026, month: 12, day: 15 }, manageLink: 'https://portal.example.test/?billing=true' },
  'accountant-invite': { ownerName: 'Basel Sader', profileName: 'Sader Studio', link: 'https://portal.example.test/accountant-invite#tok_ABC123def', expiresOn: { year: 2026, month: 11, day: 20 } },
  'firm-invite': { inviterName: 'Rana Saleh', firmName: 'Saleh & Co', link: 'https://portal.example.test/firm-invite#tok_ABC123def' },
  'owner-invite': { inviterName: 'Basel Sader', profileName: 'Sader Studio', link: 'https://portal.example.test/owner-invite#tok_ABC123def', expiresOn: { year: 2026, month: 12, day: 17 } },
  'owner-invite-accepted': { name: 'Lina Haddad', profileName: 'Sader Studio', link: 'https://portal.example.test/p/0b6f1d2e-0000-4000-8000-000000000001' },
  'owner-handover': { name: 'Basel Sader', profileName: 'Sader Studio', link: 'https://portal.example.test/owner-invite#tok_ABC123def', expiresOn: { year: 2026, month: 12, day: 17 } },
  'owner-handed-over': { name: 'Lina Haddad', profileName: 'Sader Studio', link: 'https://portal.example.test/p/0b6f1d2e-0000-4000-8000-000000000001' },
  'customer-setup': { accountantName: 'Hadi Khatib', businessName: 'Café Nour', link: LINK, validDays: 14 },
  'customer-setup-cancelled': { accountantName: 'Hadi Khatib', businessName: 'Café Nour' },
  'period-ready': { profileName: 'Sader Studio', period: { kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10 }, expenses: 41, withReceipt: 38, link: 'https://portal.example.test/client-books/x?from=2026-09&to=2026-10', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#t' },
  'receipts-requested': { accountantName: 'Sami Haddad', profileName: 'Sader Studio', period: { kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10 }, count: 3, note: null, link: 'https://portal.example.test/p/x/expenses/receipts', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#t' },
  'accountant-request': { officeName: 'Haddad & Co', link: 'https://portal.example.test/p/x?request=req_1', expiresOn: { year: 2026, month: 11, day: 20 }, newAccount: false },
  'quote-accepted': { quoteNumber: 'QT-0012', acceptedName: 'Rana Khoury', profileName: 'Sader Studio', link: 'https://portal.example.test/p/x/documents', offLink: 'https://portal.example.test/mail-off?mail=document-notices#t' },
  'quote-changes-asked': { quoteNumber: 'QT-0012', profileName: 'Sader Studio', link: 'https://portal.example.test/p/x/documents', offLink: 'https://portal.example.test/mail-off?mail=document-notices#t' },
  'accountant-accepted': { accountantName: 'Sami Haddad', profileName: 'Sader Studio', link: 'https://portal.example.test/p/x/you/sharing', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#t' },
  'accountant-unclaimed-digest': { waiting: 7, removingSoon: 2, deskLink: 'https://portal.example.test/client-books', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  'vat-period-client': { businessName: 'Café Nour', period: { kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10 }, dueOn: { year: 2026, month: 11, day: 15 }, link: 'https://portal.example.test/sign-in', reminder: false, offLink: 'https://portal.example.test/mail-off?mail=period-notices#tok_ABC123def' },
  'vat-period-accountant-digest': { ended: 4, deskLink: 'https://portal.example.test/client-books', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  'receipt-sender-verify': { ownerName: 'Basel Sader', email: 'basel@studio.example', profileName: 'Sader Studio', link: 'https://portal.example.test/verify-sender#t=tok_ABCdef', hours: 72 },
  // MUT-1104: the pilot-end series; one sample for the six stages.
  'pilot-end-d30': PILOT_END_SAMPLE,
  'pilot-end-d14': PILOT_END_SAMPLE,
  'pilot-end-d7': PILOT_END_SAMPLE,
  'pilot-end-d1': PILOT_END_SAMPLE,
  'pilot-end-end': PILOT_END_SAMPLE,
  'pilot-end-grace-over': PILOT_END_SAMPLE,
  'accountant-trial-ending': { plan: 'business', lastDay: { year: 2027, month: 3, day: 4 }, accountantName: 'Nasser & Co', link: 'https://portal.example.test/?billing=true&step=subscribe' },
  'accountant-trial-ended': { plan: 'business', lastDay: { year: 2027, month: 3, day: 4 }, accountantName: 'Nasser & Co', link: 'https://portal.example.test/?billing=true&step=subscribe' },
  'move-notice': { day: { year: 2026, month: 12, day: 12 }, from: '23:00', to: '00:15' },
  // MUT-1374: the support desk's mail.
  'support-received': { replyBy: { day: { year: 2026, month: 12, day: 9 }, time: '14:30' } },
  'support-reply': { staffName: null, lines: ['Please sign out and in again.', 'Tell us if it still fails.'], link: 'https://portal.example.test/support/abc' },
  'support-alert-p1': { category: 'signin', priority: 'P1', replyBy: { day: { year: 2026, month: 12, day: 9 }, time: '14:30' }, minutesLeft: 125, link: 'https://portal.example.test/operator/support/abc', incidentProcedure: null },
  'support-nudge': { stage: 'due_soon', category: 'security', priority: 'P1', replyBy: { day: { year: 2026, month: 12, day: 9 }, time: '14:30' }, minutesLeft: 40, link: 'https://portal.example.test/operator/support/abc', incidentProcedure: 'docs/operations/incident-procedure.md' },
  'support-digest': { waiting: 7, late: 2, p1: 1, link: 'https://portal.example.test/operator/support' },
  'support-weekly': { from: { year: 2026, month: 12, day: 1 }, to: { year: 2026, month: 12, day: 7 }, last: { opened: 12, withinPromisePercent: 92, p1MedianMinutes: 95, threadsPerCustomer: 0.4, costPerCustomerMinor: 250, outcomes: { product_fix: 2, guide: 4, answer: 6 } }, before: { opened: 9, withinPromisePercent: null, p1MedianMinutes: null, threadsPerCustomer: null, costPerCustomerMinor: null, outcomes: { product_fix: 0, guide: 0, answer: 0 } } },
  'support-call-booked': { kind: 'callback', at: { day: { year: 2026, month: 12, day: 15 }, time: '10:00' }, link: 'https://portal.example.test/operator/support/abc' },
  'support-call-reminder': { kind: 'callback', at: { day: { year: 2026, month: 12, day: 15 }, time: '10:00' }, link: 'https://portal.example.test/operator/support/abc' },
  'daily-checkin': { variant: 2, link: 'https://portal.example.test/capture', offLink: 'https://portal.example.test/mail-off#tok_ABC123def' },
  'receipt-email-cap-reached': { used: 50, cap: 50, month: { year: 2026, month: 12 }, until: { year: 2027, month: 1, day: 1 }, plansLink: 'https://portal.example.test/plans' },
  'receipt-email-no-plan': { plansLink: 'https://portal.example.test/plans' },
  'invoice-copies-held': { held: 3, until: { year: 2027, month: 1, day: 1 }, plansLink: 'https://portal.example.test/plans' },
  'upgrade-confirmed': { address: 'receipts@mtb3a.cloud' },
  'receipt-email-gmail-confirm': { email: 'office@studio.example', link: 'https://portal.example.test/expenses/receipts' },
  // MUT-1356: a card trial's reminders and its first charge (ADR-528).
  'card-trial-7-days': { plan: 'solo', interval: 'month', price: 2900, currency: 'ILS', endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', manageLink: 'https://portal.example.test/?billing=true' },
  'card-trial-3-days': { plan: 'solo', interval: 'month', price: 2900, currency: 'ILS', endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', manageLink: 'https://portal.example.test/?billing=true' },
  'card-trial-last-day': { plan: 'solo', interval: 'month', price: 2900, currency: 'ILS', endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', manageLink: 'https://portal.example.test/?billing=true' },
  'earlier-setup': { link: LINK, validDays: 7 },
  'earlier-welcome': { featureLink: 'https://portal.example.test/help/scan-a-receipt', receipts: { address: 'receipts@example.test', guideLink: 'https://portal.example.test/help/receipts-by-email' }, stores: { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=com.example' }, offLink: 'https://portal.example.test/mail-off?mail=product-news#tok_ABC123def' },
  'card-trial-charged': { plan: 'solo', amount: 3393, currency: 'ILS', chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', nextDate: { year: 2027, month: 1, day: 22 }, manageLink: 'https://portal.example.test/?billing=true', invoiceLink: 'https://invoice.stripe.com/i/acct_1/test_inv' },
  'review-open': { count: 3, titles: ['פיקדון שמוחזר', 'שיק שחזר', 'מספר הקצאה'], more: 0, link: 'https://portal.example.test/client-books/reviews?item=0b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e21&via=email', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  'issued-document': { businessName: 'Café Nour', docType: 'TAX_INVOICE', documentNumber: '1042', link: 'https://portal.example.test/v1/document-links/abc', validDays: 30 },
  'accountant-message': { accountantName: 'Hadi Khatib', lines: ['Hello Samer,', 'Please send this period’s receipts.'], link: 'https://portal.example.test/messages/abc', offLink: 'https://portal.example.test/mail-off?mail=accountant-messages#tok_ABC123def' },
  'document-inquiry': { senderName: 'Khoury Accounting', record: { kind: 'expense', date: '2026-12-12', party: 'Delek', number: null, hasFile: false }, reasons: ['missing_receipt'], link: 'https://portal.example.test/p/abc?inquiry=t1', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok' },
  'client-message': { profileName: 'Sader Studio', link: 'https://portal.example.test/client-books?talk=abc', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  'office-write-notice': { link: 'https://portal.example.test/p/x/profiles/x/accountant', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  'tax-identity-changed': { accountantName: 'Hadi Khatib', profileName: 'Sader Studio', fields: ['incomeTaxTrack', 'withholdingFileNumber'], link: 'https://portal.example.test/p/x?editProfile=x', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  'tax-details-reminder': { bookkeeperName: 'Rana Haddad', profileName: 'Sader Studio', fields: ['businessType', 'companyNumber'], link: 'https://portal.example.test/p/x?editProfile=x', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  // MUT-618: a sign-in code, typed, never a link.
  'sign-in-code': { code: '482913', validMinutes: 10 },
  'two-factor-code': { code: '482913', validMinutes: 10 },
  'two-factor-changed': { change: 'enabled', method: 'totp', signInLink: 'https://app.example.test/' },
  'security-alert': { kind: 'new_device', device: 'Safari · macOS', profileName: null, link: 'https://app.example.test/recover' },
  // MUT-535 (ADR-259): one profile in two currencies, and the yearly line.
  'monthly-summary': {
    month: { year: 2026, month: 11 },
    asOf: { year: 2026, month: 12, day: 1 },
    profiles: [
      {
        name: 'Sader Studio',
        link: 'https://portal.example.test/p/0b7d4f2e-6a1c-4c8e-9f3a-2d5b7e9c1a40',
        cameIn: [{ currency: 'ILS', amount: '12400.00' }, { currency: 'USD', amount: '900.00' }],
        owed: [{ currency: 'ILS', amount: '3200.00' }, { currency: 'USD', amount: '450.50' }],
        overdue: [{ currency: 'ILS', amount: '1100.00' }, { currency: 'USD', amount: '200.00' }],
        overdueCount: 3,
      },
    ],
    yearly: { savings: 5800, currency: 'ILS', link: 'https://portal.example.test/?billing=true&step=switch' },
    offLink: 'https://portal.example.test/mail-off#tok_ABC123def',
  },
};
/** MUT-525: the launch offer line the trial mails carry while it runs (ADR-237). */
const OFFER = { percentOff: 50, endsOn: { year: 2027, month: 2, day: 1 } };
/** Numbers a template may print, from its own count vars; anything else numeric is a defect. */
const NUMERIC_VARS: Partial<Record<MailTemplateId, string[]>> = {
  // MUT-1563: the day of the record the accountant asks about (copy deck, Basel 2026-12-23); never its amount.
  'document-inquiry': ['12'],
  // MUT-469: the welcome's three step numbers, written as text so the order survives images off; no other digit.
  welcome: ['1', '2', '3'],
  // MUT-2055: the weekly guide's sender line (registered office number and the product's own address).
  'weekly-guide': ['65', 'info@mtb3a.com'],
  // MUT-2259: the number of review items waiting (a count, not an amount).
  'review-open': ['3'],
  // MUT-2010: the quote's printed number (a document number, not an amount).
  'quote-accepted': ['QT-0012'],
  'quote-changes-asked': ['QT-0012'],
  // MUT-1144: the receipts address is the one product address with a digit (the product's own name, not an amount).
  // MUT-1355: the trial's last day, named in the mail three days before it.
  'accountant-trial-ending': [pilotDay({ year: 2027, month: 3, day: 4 }, 'en'), pilotDay({ year: 2027, month: 3, day: 4 }, 'ar')],
  'upgrade-confirmed': ['receipts@mtb3a.cloud'],
  // MUT-1104 (ADR-388 override log): the pilot's last day, the day the tier stays to and the day Starter starts, the recap's counts and the offer's percent.
  ...Object.fromEntries(
    ['d30', 'd14', 'd7', 'd1', 'end', 'grace-over'].map((stage) => [
      `pilot-end-${stage}`,
      // Longest first, so a day's words go before the digits inside them.
      [...[{ year: 2027, month: 2, day: 28 }, { year: 2027, month: 3, day: 7 }, { year: 2027, month: 3, day: 8 }].flatMap((d) => [pilotDay(d, 'en'), pilotDay(d, 'ar')]), '137', '50', '41', '14', '30', '18', '2027', '28', '11', '1', '7', '8', '2'],
    ]),
  ),
  'finish-signup': ['24'],
  'reset-password': ['1'],
  'finish-setup': ['72'],
  'review-digest': ['3'],
  'trial-ending-soon': ['3'],
  'trial-locking-soon': ['2'],
  'card-failed-reminder': ['6'],
  // MUT-571 AC3: the days left and the Tax Authority's 90-day rule; no date.
  'tax-authority-reconnect': ['90', '6'],
  // MUT-1903: the form's name and its year.
  'form101-decision': ['101', '2027'],
  // MUT-734: the day the plan changes.
  'plan-change-scheduled': [mailDay({ year: 2026, month: 12, day: 15 }, 'en'), mailDay({ year: 2026, month: 12, day: 15 }, 'ar')],
  // MUT-534 (ADR-243, overriding ADR-159 §5): the come-back prices, longest first so none hides inside another.
  // '65' and the contact address (mtb3a) are in the sender's details (s.30A).
  // MUT-1233: the issue's month and year, in the subject and the sender line.
  'product-news': ['2026', '65', 'info@mtb3a.com'],
  // MUT-1852: the setup link's validity (validDays 7) in the one, the sender's details (s.30A) in the other.
  'earlier-setup': ['7'],
  // The sender's street number and address, and the how-to's step numbers (MUT-1852).
  'earlier-welcome': ['65', 'info@mtb3a.com', '1', '2', '3', '4'],
  'comeback-offer': ['₪290', '₪270', '₪29', '₪9', '65', 'info@mtb3a.com'],
  // MUT-1212 (ADR-433): the move's day and its window (times, never a money date).
  'move-notice': [mailDay({ year: 2026, month: 12, day: 12 }, 'en'), mailDay({ year: 2026, month: 12, day: 12 }, 'ar'), '23:00', '00:15'],
  // MUT-1374 (ADR-476): the reply-by day and time, an operator's priority and the working time left.
  'support-received': [mailDay({ year: 2026, month: 12, day: 9 }, 'en'), mailDay({ year: 2026, month: 12, day: 9 }, 'ar'), '14:30'],
  'support-reply': [],
  'support-alert-p1': [mailDay({ year: 2026, month: 12, day: 9 }, 'en'), mailDay({ year: 2026, month: 12, day: 9 }, 'ar'), '14:30', 'P1', '2'],
  'support-nudge': [mailDay({ year: 2026, month: 12, day: 9 }, 'en'), mailDay({ year: 2026, month: 12, day: 9 }, 'ar'), '14:30', 'P1', '40', '1'],
  // The digest's counts: how many wait, how many are late, how many are P1.
  'support-digest': ['7', '2', '1'],
  'support-call-booked': [mailDay({ year: 2026, month: 12, day: 15 }, 'en'), mailDay({ year: 2026, month: 12, day: 15 }, 'ar'), '10:00'],
  'support-call-reminder': [mailDay({ year: 2026, month: 12, day: 15 }, 'en'), mailDay({ year: 2026, month: 12, day: 15 }, 'ar'), '10:00', '30'],
  // MUT-1246 (ADR-478 override log): the week's numbers are the whole mail: the two days, counts, percentages, minutes and the cost per customer.
  'support-weekly': [mailDay({ year: 2026, month: 12, day: 1 }, 'en'), mailDay({ year: 2026, month: 12, day: 1 }, 'ar'), mailDay({ year: 2026, month: 12, day: 7 }, 'en'), mailDay({ year: 2026, month: 12, day: 7 }, 'ar'), '₪', ...'0123456789'.split('')],
  // MUT-333 (ADR-188): the deletion day is the one date a mail may carry, in the mail's own language.
  'account-closing': [mailDay({ year: 2026, month: 11, day: 23 }, 'en'), mailDay({ year: 2026, month: 11, day: 23 }, 'ar')],
  // MUT-846 (ADR-512): the day a shared profile's coverage by its creator ends, a calendar day, never a money date.
  'coowner-coverage-ending': [mailDay({ year: 2026, month: 12, day: 31 }, 'en'), mailDay({ year: 2026, month: 12, day: 31 }, 'ar')],
  // MUT-525 (ADR-237, overriding ADR-159 §5): a renewal notice must state its price and day.
  'offer-renewing-soon': ['₪290', mailDay({ year: 2027, month: 11, day: 12 }, 'en'), mailDay({ year: 2027, month: 11, day: 12 }, 'ar')],
  // MUT-559 (ADR-245): the last day an accountant invite works, a calendar day, never a money date.
  'accountant-invite': [mailDay({ year: 2026, month: 11, day: 20 }, 'en'), mailDay({ year: 2026, month: 11, day: 20 }, 'ar')],
  // MUT-2001: the last day a connection request can be answered, a calendar day.
  'accountant-request': [mailDay({ year: 2026, month: 11, day: 20 }, 'en'), mailDay({ year: 2026, month: 11, day: 20 }, 'ar')],
  // MUT-1098 (ADR-387): the last day an owner invite works, a calendar day, never a money date.
  'owner-invite': [mailDay({ year: 2026, month: 12, day: 17 }, 'en'), mailDay({ year: 2026, month: 12, day: 17 }, 'ar')],
  // MUT-834: the last day a handover request works.
  'owner-handover': [mailDay({ year: 2026, month: 12, day: 17 }, 'en'), mailDay({ year: 2026, month: 12, day: 17 }, 'ar')],
  'customer-setup': ['14'],
  // MUT-1435: the document's number (an identifier) and how many days its link works.
  'issued-document': ['1042', '30'],
  // MUT-1356 (ADR-528, overriding ADR-159 §5 for these mails only): the plan's price before VAT, the trial's last day and
  // the charge day with their weekdays, the card's last 4 digits, the 7 or 3 of the headline; after the charge, the amount
  // charged and the next payment's day. Longest first, so none hides inside another.
  ...Object.fromEntries(
    ['card-trial-7-days', 'card-trial-3-days', 'card-trial-last-day'].map((id) => [
      id,
      [cardTrialDay({ year: 2026, month: 12, day: 21 }, 'en'), cardTrialDay({ year: 2026, month: 12, day: 21 }, 'ar'), cardTrialDay({ year: 2026, month: 12, day: 22 }, 'en'), cardTrialDay({ year: 2026, month: 12, day: 22 }, 'ar'), '₪29', '4242', '7', '3'],
    ]),
  ),
  'card-trial-charged': [cardTrialDay({ year: 2026, month: 12, day: 22 }, 'en'), cardTrialDay({ year: 2026, month: 12, day: 22 }, 'ar'), cardTrialDay({ year: 2027, month: 1, day: 22 }, 'en'), cardTrialDay({ year: 2027, month: 1, day: 22 }, 'ar'), '₪33.93', '4242'],
  // MUT-613: the period's name and two counts (never an amount).
  'period-ready': ['2026', '41', '38'],
  // MUT-614: the period's name and the count the accountant asks for (never an amount).
  'receipts-requested': ['2026', '3'],
  'accountant-unclaimed-digest': ['7', '2'],
  // MUT-782: the period's months and the filing day (a calendar day, never a money date), and the digest's count.
  'vat-period-client': [mailDay({ year: 2026, month: 11, day: 15 }, 'en'), mailDay({ year: 2026, month: 11, day: 15 }, 'ar'), '2026'],
  'vat-period-accountant-digest': ['4'],
  // MUT-1072: how many hours the verification link works.
  'receipt-sender-verify': ['72'],
  // MUT-1073: the month's count and cap (plan-limit data, never literals in copy), and the day held mail files.
  'receipt-email-cap-reached': ['50', mailDay({ year: 2027, month: 1, day: 1 }, 'en'), mailDay({ year: 2027, month: 1, day: 1 }, 'ar'), '2026'],
  'invoice-copies-held': ['3', mailDay({ year: 2027, month: 1, day: 1 }, 'en'), mailDay({ year: 2027, month: 1, day: 1 }, 'ar')],
  // MUT-618 (ADR-256 D8): the code itself and its ten minutes; a code, never an amount or a date.
  'sign-in-code': ['482913', '10'],
  // MUT-710 (ADR-274 D5): the same as the sign-in code.
  'two-factor-code': ['482913', '10'],
  // MUT-535 (ADR-259, overriding ADR-159 §5): the person's own amounts per currency, the yearly saving, the overdue
  // count, the month's year and the day owed is read on. Longest first, so none hides inside another.
  'monthly-summary': [mailDay({ year: 2026, month: 12, day: 1 }, 'en'), mailDay({ year: 2026, month: 12, day: 1 }, 'ar'), '₪12,400', '$450.50', '₪3,200', '₪1,100', '$900', '$200', '₪58', '2026', '3'],
};
/** Every link in the vars, nested ones too (MUT-535: each profile's panel carries its own). */
const LINKS_OF = (vars: object): string[] =>
  Object.values(vars).flatMap((v): string[] => (typeof v === 'string' ? (/^https?:\/\//.test(v) ? [v] : []) : v && typeof v === 'object' ? LINKS_OF(v as object) : []));
/** MUT-469: links a mail shows only as a picture (the store badges, whose alt text names them), so no raw URL is printed for them. */
const PICTURE_LINKS = (vars: object): string[] => ('stores' in vars ? Object.values(vars.stores as Record<string, string | null>).filter((v): v is string => typeof v === 'string') : []);
/** The pictures a customer mail draws: its header and chip, and the welcome's three step chips and its store badges. */
const IMAGE_COUNT = (id: MailTemplateId, vars: object): number => (id === 'welcome' ? 2 + 3 + PICTURE_LINKS(vars).length : id === 'earlier-welcome' ? 2 + 4 + PICTURE_LINKS(vars).length : id === 'weekly-guide' ? 3 : 2);
/** MUT-1852: the receipts button of the earlier-welcome opens a new mail to the receipts address. */
const MAILTO_LINKS = (vars: object): string[] => ('receipts' in vars && vars.receipts ? [`mailto:${(vars.receipts as { address: string }).address}`] : []);
const CURRENCY = /\b(USD|ILS|NIS|EUR|GBP|JOD|AED|SAR|QAR|KWD|BHD|OMR|EGP)\b|[₪$€£]|شيكل|دولار|دينار|درهم|ريال/;
const ARABIC = /[؀-ۿ]/;

describe.each(TEMPLATE_IDS)('template %s', (id) => {
  const vars = SAMPLE[id];
  const en = renderMail(id, 'en', vars as never);
  const ar = renderMail(id, 'ar', vars as never);

  it('renders a subject, text and html in both languages', () => {
    for (const mail of [en, ar]) {
      expect(mail.subject.length).toBeGreaterThan(5);
      expect(mail.text.length).toBeGreaterThan(20);
      expect(mail.html.startsWith('<!doctype html>')).toBe(true);
    }
    expect(ar.subject).toMatch(ARABIC);
    expect(en.subject).not.toMatch(ARABIC);
    expect(ar.subject).not.toBe(en.subject);
  });

  it('marks Arabic RTL and English LTR', () => {
    expect(ar.html).toContain('<html lang="ar" dir="rtl">');
    expect(en.html).toContain('<html lang="en" dir="ltr">');
  });

  it('has no images, styles, scripts or links other than the ones passed in', () => {
    for (const mail of [en, ar]) {
      expect(mail.html).not.toMatch(/<img|<style|<script|<link|url\(|background-image/i);
      const hrefs = [...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!.replace(/&amp;/g, '&'));
      const allowed = [...LINKS_OF(vars), ...MAILTO_LINKS(vars), ...('supportAddress' in vars ? [`mailto:${vars.supportAddress}`] : [])];
      for (const href of hrefs) expect(allowed).toContain(href);
      const urls = [...mail.html.matchAll(/https?:\/\/[^\s"<]+/g)].map((m) => m[0].replace(/&amp;/g, '&'));
      for (const url of urls) expect(LINKS_OF(vars)).toContain(url);
    }
  });

  it('puts each link in the text part and, for copying, inside a left-to-right <bdi>', () => {
    for (const link of LINKS_OF(vars)) {
      for (const mail of [en, ar]) {
        expect(mail.text).toContain(link);
        if (PICTURE_LINKS(vars).includes(link)) continue;
        // The HTML part escapes the link (`&` → `&amp;`); a mail client shows and copies it unescaped.
        expect(mail.html).toContain(`<bdi dir="ltr">${link.replace(/&/g, '&amp;')}</bdi>`);
      }
    }
  });

  it('never carries an amount, a currency or a date', () => {
    const allowed = NUMERIC_VARS[id] ?? [];
    for (const mail of [en, ar]) {
      for (const part of [mail.subject, mail.text]) {
        // The English brand name, MTB3A, is the one digit a mail always carries.
        let rest = part.split('MTB3A').join('');
        for (const link of LINKS_OF(vars)) rest = rest.split(link).join('');
        for (const n of allowed) rest = rest.split(n).join('');
        expect(rest).not.toMatch(CURRENCY);
        expect(rest).not.toMatch(/[\d٠-٩۰-۹]/u);
      }
    }
  });
});

describe('account-closing (MUT-333)', () => {
  it('names the deletion day in each language and links to sign-in', () => {
    const vars = SAMPLE['account-closing'];
    const en = renderMail('account-closing', 'en', vars);
    const ar = renderMail('account-closing', 'ar', vars);
    expect(en.subject).toBe('Your MTB3A account will be deleted on November 23, 2026');
    expect(en.text).toContain('Sign in to keep my account');
    expect(ar.subject).toContain(mailDay(vars.deleteOn, 'ar'));
    expect(ar.text).toContain(vars.signInLink);
  });
});

describe('templates', () => {
  it('cover exactly the ids the port names', () => {
    expect(Object.keys(SAMPLE).sort()).toEqual([...TEMPLATE_IDS].sort());
  });

  it('escape every value they interpolate', () => {
    const hostile = 'https://portal.example.test/setup#"><script>alert(1)</script>';
    const mail = renderMail('finish-signup', 'en', { link: hostile, validHours: 24 });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    const declined = renderMail('account-declined', 'ar', { supportAddress: 'a<b>@example.test' });
    expect(declined.html).not.toContain('a<b>');
  });

  it('refuse a link that is not http(s)', () => {
    expect(() => renderMail('finish-signup', 'en', { link: 'javascript:alert(1)', validHours: 24 })).toThrow(/link/i);
  });

  it('word a first password differently from a change', () => {
    const first = renderMail('password-changed', 'en', { first: true, signInLink: 'https://portal.example.test/' });
    const changed = renderMail('password-changed', 'en', { first: false, signInLink: 'https://portal.example.test/' });
    expect(first.subject).not.toBe(changed.subject);
    expect(changed.subject.toLowerCase()).toContain('changed');
  });

  it('agree Arabic hour counts with their number', () => {
    const one = renderMail('reset-password', 'ar', { link: LINK, validHours: 1 }).text;
    const two = renderMail('reset-password', 'ar', { link: LINK, validHours: 2 }).text;
    const five = renderMail('finish-setup', 'ar', { link: LINK, validHours: 5 }).text;
    const many = renderMail('finish-setup', 'ar', { link: LINK, validHours: 72 }).text;
    expect(one).toContain('ساعة واحدة');
    expect(two).toContain('ساعتين');
    expect(five).toContain('5 ساعات');
    expect(many).toContain('72 ساعة');
  });

  it('wrap the operator command and the support address left-to-right inside Arabic', () => {
    expect(renderMail('review-digest', 'ar', SAMPLE['review-digest']).html).toContain('<bdi dir="ltr">npm --prefix server run signups:review</bdi>');
    expect(renderMail('account-declined', 'ar', SAMPLE['account-declined']).html).toContain('<bdi dir="ltr">help@example.test</bdi>');
  });

  it('MUT-419: say "within" N days, never "in" N days, and agree Arabic day counts with their number', () => {
    const ending = (n: number, locale: 'en' | 'ar') => renderMail('trial-ending-soon', locale, { daysLeft: n, subscribeLink: SUBSCRIBE });
    const locking = (n: number, locale: 'en' | 'ar') => renderMail('trial-locking-soon', locale, { daysLeft: n, subscribeLink: SUBSCRIBE, exportLink: EXPORT });
    expect(ending(3, 'en').subject).toBe('Your MTB3A free trial ends within 3 days');
    expect(ending(1, 'en').subject).toBe('Your MTB3A free trial ends within 1 day');
    expect(locking(2, 'en').subject).toBe('Your MTB3A account locks within 2 days');
    expect(ending(1, 'ar').subject).toContain('خلال يوم واحد');
    expect(ending(2, 'ar').subject).toContain('خلال يومين');
    expect(ending(3, 'ar').subject).toContain('خلال 3 أيام');
    expect(locking(3, 'ar').subject).toContain('خلال 3 أيام');
  });

  it("MUT-419: send each trial mail's actions to the portal: Add a card / Subscribe, and Download my records after the trial", () => {
    const ending = renderMail('trial-ending-soon', 'en', SAMPLE['trial-ending-soon']);
    expect(ending.html).toContain(`href="${SUBSCRIBE.replace(/&/g, '&amp;')}"`);
    expect(ending.text).toContain('Add a card:');
    expect(ending.html).not.toContain('yourData');
    for (const id of ['trial-ended', 'trial-locking-soon'] as const) {
      for (const locale of ['en', 'ar'] as const) {
        const mail = renderMail(id, locale, SAMPLE[id] as never);
        expect(mail.text).toContain(SUBSCRIBE);
        expect(mail.text).toContain(EXPORT);
      }
    }
    expect(renderMail('trial-ended', 'ar', SAMPLE['trial-ended']).text).toContain('تنزيل سجلاتي');
    expect(renderMail('trial-ended', 'en', SAMPLE['trial-ended']).subject).toBe('Your MTB3A account is read-only');
  });
});

describe('the launch offer in mail (MUT-525 DD7, DD8, DD12d)', () => {
  const TRIAL_IDS = ['trial-ending-soon', 'trial-ended', 'trial-locking-soon'] as const;
  const withOffer = <T extends (typeof TRIAL_IDS)[number]>(id: T) => ({ ...SAMPLE[id], offer: OFFER }) as TemplateVars[T];

  it.each(TRIAL_IDS)('%s: with no offer, renders exactly as before (R3)', (id) => {
    for (const locale of LOCALES) {
      expect(renderMail(id, locale, { ...SAMPLE[id], offer: null } as never, FRAME)).toEqual(renderMail(id, locale, SAMPLE[id] as never, FRAME));
    }
  });

  it.each(TRIAL_IDS)('%s: the offer is the last intro line, the action asks for it, subject and preview stay', (id) => {
    const en = renderMail(id, 'en', withOffer(id), FRAME);
    const ar = renderMail(id, 'ar', withOffer(id), FRAME);
    const enLine = `Launch offer: 50% off your first year on a yearly plan, until ${mailDay(OFFER.endsOn, 'en')}.`;
    const arLine = `عرض الإطلاق: خصم 50% على سنتك الأولى في الاشتراك السنوي، حتى ${mailDay(OFFER.endsOn, 'ar')}.`;
    expect(en.text).toContain(`${enLine}\n\nGet 50% off a year:\n${SUBSCRIBE}`);
    expect(ar.text).toContain(`${arLine}\n\nاحصل على خصم 50%:\n${SUBSCRIBE}`);
    expect(en.subject).toBe(renderMail(id, 'en', SAMPLE[id] as never).subject);
    expect(ar.subject).toBe(renderMail(id, 'ar', SAMPLE[id] as never).subject);
    // No amount anywhere in a trial mail: percent and day only (D8).
    for (const mail of [en, ar]) expect(mail.text).not.toMatch(CURRENCY);
  });

  it('the renewal notice: its day, the new yearly price plus VAT, Manage billing and how to cancel (DD8)', () => {
    const vars = SAMPLE['offer-renewing-soon'];
    const en = renderMail('offer-renewing-soon', 'en', vars, FRAME);
    const ar = renderMail('offer-renewing-soon', 'ar', vars, FRAME);
    expect(en.text).toContain('Your first year ends on November 12, 2027');
    expect(en.text).toContain('Renews on: November 12, 2027');
    expect(en.text).toContain('New price: ₪290 a year, plus VAT where it applies');
    expect(en.text).toContain(`Manage billing:\n${vars.manageLink}`);
    expect(en.text).toContain("Don't want to renew? Cancel any time before November 12, 2027 from Manage billing. You keep the year you paid for.");
    expect(en.html).toContain('data-details');
    expect(ar.text).toContain('السعر الجديد:');
    expect(ar.text).toContain('₪290');
    expect(ar.text).toContain('إدارة الدفع');
    expect(ar.html).toContain('dir="rtl"');
  });
});

/**
 * MUT-468 (plan §5, regression contract R2/D3): the frame. The rules above stay unchanged; with no art origin they
 * also prove the images-off render. These add the pictures, the headline and preview line, the footer, contrast and
 * size, and pin every subject to today's wording.
 */
const ART_ORIGIN = 'https://app.example.test';
const WEBSITE = 'https://site.example.test';
const RECIPIENT = 'person@example.test';
const FRAME = { to: RECIPIENT, artOrigin: ART_ORIGIN, websiteOrigin: WEBSITE };
const CUSTOMER_IDS = TEMPLATE_IDS.filter((id): id is CustomerTemplateId => id !== 'review-digest');
// MUT-2055: the weekly guide's pictures are the guides' own heroes, named in guide-copy.json, not in look.ts.
const GUIDE_ART_FILES = (guideCopy as { hero: string }[]).flatMap(({ hero }) => [`${hero}-2x.png`, `${hero}-rtl-2x.png`]);
const ART_URLS = [...ART_FILES, ...GUIDE_ART_FILES].map((file) => `${ART_ORIGIN}${MAIL_ART_PATH}${file}`);
const LOCALES = ['en', 'ar'] as const;
/** Today's subjects (captured before the rewrite); the frame must not change a word. */
const SUBJECTS: Record<CustomerTemplateId, Record<'en' | 'ar', string>> = {
  'finish-signup': { en: 'Finish creating your MTB3A account', ar: 'أكمل إنشاء حسابك في متابعة' },
  'account-exists': { en: 'You already have an MTB3A account', ar: 'لديك حساب في متابعة بالفعل' },
  'reset-password': { en: 'Set a new MTB3A password', ar: 'عيّن كلمة مرور جديدة لحسابك في متابعة' },
  'finish-setup': { en: 'Finish setting up your MTB3A account', ar: 'أكمل إعداد حسابك في متابعة' },
  'password-changed': { en: 'Your MTB3A password was changed', ar: 'تغيّرت كلمة مرور حسابك في متابعة' },
  'account-under-review': { en: "We're reviewing your MTB3A account", ar: 'نراجع حسابك في متابعة' },
  'account-ready': { en: 'Your MTB3A account is ready', ar: 'حسابك في متابعة جاهز' },
  welcome: { en: 'Welcome to MTB3A', ar: 'أهلًا بك في متابعة' },
  'account-declined': { en: 'About your MTB3A account request', ar: 'بخصوص طلب حسابك في متابعة' },
  'trial-ending-soon': { en: 'Your MTB3A free trial ends within 3 days', ar: 'تنتهي تجربتك المجانية في متابعة خلال 3 أيام' },
  'trial-ended': { en: 'Your MTB3A account is read-only', ar: 'حسابك في متابعة للقراءة فقط' },
  'trial-locking-soon': { en: 'Your MTB3A account locks within 2 days', ar: 'يُقفَل حسابك في متابعة خلال يومين' },
  'account-closing': { en: 'Your MTB3A account will be deleted on November 23, 2026', ar: 'سيُحذف حسابك في متابعة بتاريخ 23 تشرين الثاني 2026' },
  'passkey-added': { en: 'A passkey was added to your MTB3A account', ar: 'أُضيف مفتاح مرور إلى حسابك في متابعة' },
  'coowner-coverage-ending': { en: `The plan covering “Sader Studio” ends on ${mailDay({ year: 2026, month: 12, day: 31 }, 'en')}`, ar: `ينتهي الاشتراك الذي يغطي «Sader Studio» بتاريخ ${mailDay({ year: 2026, month: 12, day: 31 }, 'ar')}` },
  'offer-renewing-soon': { en: 'Your MTB3A first year ends on November 12, 2027', ar: 'تنتهي سنتك الأولى في متابعة يوم 12 تشرين الثاني 2027' },
  'card-failed': { en: "Your card didn't go through", ar: 'لم تنجح عملية الدفع ببطاقتك' },
  'card-failed-reminder': { en: 'Your card still isn’t going through', ar: 'ما زالت عملية الدفع ببطاقتك لا تنجح' },
  'product-news': { en: 'Receipts now read themselves · December 2026', ar: 'Receipts now read themselves · كانون الأول 2026' },
  // MUT-2053: the guide's own title until MUT-2055's approved subjects.
  'weekly-guide': { en: 'Forward receipts instead of typing them', ar: 'أعِد توجيه الإيصالات بدل كتابتها' },
  'comeback-offer': { en: 'Come back to MTB3A for ₪9 your first month', ar: 'عُد إلى متابعة بـ \u2068₪9\u2069 لشهرك الأول' },
  'accountant-invite': { en: 'Basel Sader shared “Sader Studio” with you on MTB3A', ar: 'Basel Sader يشاركك ملف «Sader Studio» في متابعة' },
  'firm-invite': { en: 'Rana Saleh invited you to “Saleh & Co” on MTB3A', ar: 'Rana Saleh يدعوك إلى «Saleh & Co» في متابعة' },
  'owner-invite': { en: 'Basel Sader invited you to Sader Studio on MTB3A', ar: 'دعاك Basel Sader إلى «Sader Studio» في متابعة' },
  'owner-invite-accepted': { en: 'Lina Haddad joined Sader Studio', ar: 'انضم Lina Haddad إلى «Sader Studio»' },
  'owner-handover': { en: 'Basel Sader asks you to take over Sader Studio', ar: 'يطلب Basel Sader نقل ملكية «Sader Studio» إليك' },
  'owner-handed-over': { en: 'Lina Haddad is now the main owner of Sader Studio', ar: 'أصبح Lina Haddad المالك الرئيسي لـ «Sader Studio»' },
  'sign-in-code': { en: '482913 is your MTB3A sign-in code', ar: 'رمز تسجيل الدخول إلى متابعة: 482913' },
  'monthly-summary': { en: 'Your November in MTB3A', ar: 'تشرين الثاني في متابعة' },
  'two-factor-code': { en: '482913 is your MTB3A two-step code', ar: 'رمز التحقق بخطوتين في متابعة: 482913' },
  'two-factor-changed': { en: 'Two-step sign-in is on for your MTB3A account', ar: 'فُعّل التحقق بخطوتين لحسابك في متابعة' },
  'security-alert': { en: 'New sign-in to your MTB3A account', ar: 'تسجيل دخول جديد إلى حسابك في متابعة' },
  'tax-authority-reconnect': { en: 'Your MTB3A connection to the Tax Authority ends within 6 days', ar: 'ينتهي ربط متابعة بسلطة الضرائب خلال 6 أيام' },
  'form101-decision': { en: 'Studio Haddad: your Form 101 for 2027 was accepted', ar: 'Studio Haddad: نموذج 101 لسنة 2027 قُبل' },
  'plan-change-scheduled': { en: 'Your MTB3A plan changes to Solo on December 15, 2026', ar: 'يتغيّر برنامج اشتراكك في متابعة إلى «مستقل» يوم 15 كانون الأول 2026' },
  'customer-setup': { en: 'Hadi Khatib set up “Café Nour” for you on MTB3A', ar: 'Hadi Khatib أعدّ لك «Café Nour» في متابعة' },
  'customer-setup-cancelled': { en: 'Your MTB3A setup link no longer works', ar: 'رابط إعداد حسابك في متابعة لم يعد يعمل' },
  'period-ready': { en: 'Sader Studio sent September – October 2026', ar: 'Sader Studio أرسل أيلول – تشرين الأول 2026' },
  'receipts-requested': { en: 'Sami Haddad asks for 3 receipts for September – October 2026', ar: 'Sami Haddad يطلب 3 إيصالات لـأيلول – تشرين الأول 2026' },
  'accountant-request': { en: 'Connection request from Haddad & Co', ar: 'طلب ربط من Haddad & Co في متابعة' },
  'quote-accepted': { en: 'Quote QT-0012 was accepted', ar: 'قُبِل عرض السعر QT-0012' },
  'quote-changes-asked': { en: 'Changes asked on quote QT-0012', ar: 'طُلب تعديل عرض السعر QT-0012' },
  'accountant-accepted': { en: 'Sami Haddad accepted your invite', ar: 'قَبِل Sami Haddad الدعوة' },
  'accountant-unclaimed-digest': { en: '7 clients haven’t claimed their MTB3A accounts', ar: '7 من عملائك لم يستلموا حساباتهم في متابعة بعد' },
  'vat-period-client': { en: 'All receipts for September – October 2026 sent?', ar: 'هل أُرسلت كل إيصالات أيلول – تشرين الأول 2026؟' },
  'vat-period-accountant-digest': { en: 'VAT periods ended for 4 clients', ar: 'انتهت فترة التقرير لـ4 من عملائك' },
  'receipt-sender-verify': { en: 'Confirm basel@studio.example for MTB3A receipts', ar: 'أكِّد basel@studio.example لإيصالات متابعة' },
  // MUT-1104: with the sample's dates (Sunday 28 February 2027) and recap.
  'pilot-end-d30': { en: 'Your pilot ends Sunday, February 28, 2027', ar: 'تنتهي تجربتك يوم الأحد، 28 شباط 2027' },
  'pilot-end-d14': { en: '14 days left · 137 transactions so far', ar: 'بقي 14 يومًا · الحركات حتى الآن: 137' },
  'pilot-end-d7': { en: '7 days left in your pilot', ar: 'بقيت 7 أيام على نهاية تجربتك' },
  'pilot-end-d1': { en: 'Your pilot ends tomorrow', ar: 'تنتهي تجربتك غدًا' },
  'pilot-end-end': { en: 'Your pilot ends today', ar: 'تنتهي تجربتك اليوم' },
  'pilot-end-grace-over': { en: "You're now on Starter", ar: 'أنت الآن على برنامج البداية' },
  'accountant-trial-ending': { en: 'Your free Business trial ends Thursday, March 4, 2027', ar: 'تجربتك المجانية لبرنامج تجاري تنتهي يوم الخميس، 4 آذار 2027' },
  'accountant-trial-ended': { en: 'Your free trial ended', ar: 'انتهت تجربتك المجانية' },
  'move-notice': { en: 'MTB3A will be unavailable on December 12, 2026, 23:00–00:15', ar: 'متابعة غير متاحة يوم 12 كانون الأول 2026 من 23:00 حتى 00:15' },
  'support-received': { en: 'We received your message', ar: 'وصلتنا رسالتك' },
  'support-reply': { en: 'Reply from MTB3A support', ar: 'رد من دعم MTB3A' },
  'support-alert-p1': { en: 'New P1 message · Sign-in', ar: 'رسالة جديدة بأولوية P1 · تسجيل الدخول' },
  'support-nudge': { en: 'Reply due soon · Security', ar: 'الرد يقترب من موعده · الأمان' },
  'support-digest': { en: 'Support · 7 waiting', ar: 'الدعم · 7 بانتظار الرد' },
  'support-call-booked': { en: 'Call booked · Callback', ar: 'حُجزت مكالمة · اتصال هاتفي' },
  'support-call-reminder': { en: 'Call in 30 minutes · Callback', ar: 'مكالمة بعد 30 دقيقة · اتصال هاتفي' },
  'support-weekly': { en: `Support numbers · ${mailDay({ year: 2026, month: 12, day: 1 }, 'en')} – ${mailDay({ year: 2026, month: 12, day: 7 }, 'en')}`, ar: `أرقام الدعم · ${mailDay({ year: 2026, month: 12, day: 1 }, 'ar')} – ${mailDay({ year: 2026, month: 12, day: 7 }, 'ar')}` },
  'daily-checkin': { en: 'Paid for anything for work today?', ar: 'دفعت شيئًا للعمل اليوم؟' },
  'receipt-email-cap-reached': { en: "Receipts by email: December 2026's limit is reached", ar: 'اكتمل حدّ الإيصالات بالبريد لشهر كانون الأول 2026' },
  'receipt-email-no-plan': { en: 'Receipts by email is on paid plans', ar: 'الإيصالات بالبريد في برامج الاشتراك المدفوعة' },
  'invoice-copies-held': { en: 'Invoice copies waiting', ar: 'نسخ فواتير تنتظر' },
  'upgrade-confirmed': { en: 'Your plan is active', ar: 'برنامج اشتراكك فعّال' },
  'receipt-email-gmail-confirm': { en: 'Gmail asks to confirm forwarding from office@studio.example', ar: 'يطلب Gmail تأكيد إعادة التوجيه من office@studio.example' },
  'issued-document': { en: 'Tax invoice 1042 · Café Nour', ar: 'فاتورة ضريبية 1042 · Café Nour' },
  // MUT-1356: the approved deck's subjects (Basel, 2026-12-12).
  'card-trial-7-days': { en: 'Your MTB3A free trial ends on Monday, December 21, 2026', ar: 'تنتهي تجربتك المجانية في متابعة يوم الاثنين، 21 كانون الأول 2026' },
  'card-trial-3-days': { en: 'Your MTB3A free trial ends on Monday, December 21, 2026', ar: 'تنتهي تجربتك المجانية في متابعة يوم الاثنين، 21 كانون الأول 2026' },
  'card-trial-last-day': { en: 'Your MTB3A free trial ends today', ar: 'تنتهي تجربتك المجانية في متابعة اليوم' },
  'earlier-setup': { en: 'Continue setting up your MTB3A account', ar: 'أكمل إعداد حسابك في متابعة' },
  // MUT-1852: the welcome carries a feature, so it is an advertisement (s.30A): the label opens its subject, like the product news.
  'earlier-welcome': { en: 'Welcome to MTB3A', ar: 'أهلًا بك في متابعة' },
  'card-trial-charged': { en: 'Your MTB3A Solo plan has started', ar: 'بدأ اشتراكك في برنامج «مستقل» في متابعة' },
  'review-open': { en: '3 to review from MTB3A', ar: '3 للمراجعة من متابعة' },
  'accountant-message': { en: 'A message from Hadi Khatib', ar: 'رسالة من \u2068Hadi Khatib\u2069' },
  'document-inquiry': { en: 'A question from Khoury Accounting about an expense', ar: 'سؤال من \u2068Khoury Accounting\u2069 عن مصروف' },
  'client-message': { en: 'New message from Sader Studio', ar: 'رسالة جديدة من \u2068Sader Studio\u2069' },
  'office-write-notice': { en: 'Your accountant can now add and edit in your books', ar: 'أصبح بإمكان محاسبك الإضافة والتعديل في دفاترك' },
  'tax-identity-changed': { en: 'Hadi Khatib changed your business details', ar: 'غيّر Hadi Khatib تفاصيل مصلحتك' },
  'tax-details-reminder': { en: 'Complete the business details of “Sader Studio” to issue', ar: 'أكمِل تفاصيل «Sader Studio» للإصدار' },
};
const tagsOf = (html: string, tag: string) => [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'g'))].map((m) => m[0]);
const attrOf = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

/** WCAG relative luminance and contrast ratio, from #RRGGBB. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

describe.each(CUSTOMER_IDS)('MUT-468 frame: %s', (id) => {
  const vars = SAMPLE[id];
  const mails = LOCALES.map((locale) => ({ locale, mail: renderMail(id, locale, vars as never, FRAME) }));

  it("loads pictures only from the portal's served art folder, each one named in look.ts, with alt text and a size", () => {
    for (const { mail } of mails) {
      const imgs = tagsOf(mail.html, 'img');
      expect(imgs).toHaveLength(IMAGE_COUNT(id, vars)); // the header art and the chip (the welcome adds its steps' chips and the badges)
      for (const img of imgs) {
        expect(ART_URLS).toContain(attrOf(img, 'src'));
        expect(attrOf(img, 'alt')?.trim()).toBeTruthy();
        expect(Number(attrOf(img, 'width'))).toBeGreaterThan(0);
        expect(Number(attrOf(img, 'height'))).toBeGreaterThan(0);
      }
      expect(mail.html).not.toMatch(/<style|<script|<link|url\(|background-image/i);
    }
  });

  it('links only to the links passed in, its pictures and the Privacy page in its own language', () => {
    for (const { locale, mail } of mails) {
      const privacy = `${WEBSITE}/privacy?lang=${locale}`;
      const hrefs = [...mail.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!.replace(/&amp;/g, '&'));
      const allowed = [...LINKS_OF(vars), ...MAILTO_LINKS(vars), ...('supportAddress' in vars ? [`mailto:${vars.supportAddress}`] : []), privacy];
      for (const href of hrefs) expect(allowed).toContain(href);
      expect(hrefs).toContain(privacy);
      const urls = [...mail.html.matchAll(/https?:\/\/[^\s"<]+/g)].map((m) => m[0].replace(/&amp;/g, '&'));
      for (const url of urls) expect([...LINKS_OF(vars), ...ART_URLS, privacy]).toContain(url);
    }
  });

  it('opens with a hidden preview line, then exactly one headline', () => {
    for (const { mail } of mails) {
      const preview = mail.html.indexOf('data-preheader');
      expect(preview).toBeGreaterThan(-1);
      expect(tagsOf(mail.html, 'h1')).toHaveLength(1);
      expect(preview).toBeLessThan(mail.html.indexOf('<h1'));
    }
  });

  it('names the recipient left-to-right and keeps the password line in the footer', () => {
    for (const { locale, mail } of mails) {
      expect(mail.html).toContain(`<bdi dir="ltr">${RECIPIENT}</bdi>`);
      // MUT-2053 (Basel's M1 mail layout): the weekly guide's footer is the recipient, Privacy and the way out, nothing else.
      if (id === 'weekly-guide') continue;
      expect(mail.html).toContain(locale === 'ar' ? 'تطلب منك متابعة كلمة المرور' : 'never asks for your password');
    }
  });

  it('keeps its subject word for word', () => {
    for (const { locale, mail } of mails) expect(mail.subject).toBe(SUBJECTS[id][locale]);
  });

  it('stays under 100 KB, so Gmail never clips it', () => {
    for (const { mail } of mails) expect(Buffer.byteLength(mail.html)).toBeLessThan(100_000);
  });
});

describe('MUT-468 frame', () => {
  it('keeps the first-password subject word for word', () => {
    const first = { first: true, signInLink: 'https://portal.example.test/' };
    expect(renderMail('password-changed', 'en', first, FRAME).subject).toBe('Your MTB3A password is set');
    expect(renderMail('password-changed', 'ar', first, FRAME).subject).toBe('عُيّنت كلمة مرور حسابك في متابعة');
  });

  it('faces directional art right to left in Arabic, and never in English', () => {
    for (const [id, file] of [['account-ready', 'mail-header-hello-milestone-firm'], ['account-closing', 'mail-header-goodbye-destructive-confirmation']] as const) {
      expect(renderMail(id, 'ar', SAMPLE[id] as never, FRAME).html).toContain(`${MAIL_ART_PATH}${file}-rtl-2x.png`);
      const en = renderMail(id, 'en', SAMPLE[id] as never, FRAME).html;
      expect(en).toContain(`${MAIL_ART_PATH}${file}-2x.png`);
      expect(en).not.toContain('-rtl-');
    }
    // Art without a direction has one file for both languages.
    expect(renderMail('finish-signup', 'ar', SAMPLE['finish-signup'], FRAME).html).toContain(`${MAIL_ART_PATH}mail-header-hello-spot-email-2x.png`);
  });

  it('keeps the operator digest plain: no pictures, no headline', () => {
    const digest = renderMail('review-digest', 'en', SAMPLE['review-digest'], FRAME).html;
    expect(digest).not.toContain('<img');
    expect(digest).not.toContain('<h1');
  });

  it('drops the Privacy link without a website origin, and every picture without an art origin', () => {
    const noSite = renderMail('finish-signup', 'en', SAMPLE['finish-signup'], { to: RECIPIENT, artOrigin: ART_ORIGIN }).html;
    expect(noSite).not.toContain('/privacy');
    const noArt = renderMail('finish-signup', 'en', SAMPLE['finish-signup'], { to: RECIPIENT, websiteOrigin: WEBSITE }).html;
    expect(noArt).not.toContain('<img');
    // The images-off render still has its headline, button and copyable link.
    expect(noArt).toContain('<h1');
    expect(noArt).toContain(`<bdi dir="ltr">${LINK}</bdi>`);
  });

  it('uses only the origin of an art origin given with a trailing slash', () => {
    const html = renderMail('finish-signup', 'en', SAMPLE['finish-signup'], { ...FRAME, artOrigin: `${ART_ORIGIN}/` }).html;
    expect(html).toContain(`src="${ART_ORIGIN}${MAIL_ART_PATH}`);
  });

  it('escapes a hostile recipient and passkey name in the footer and the details panel', () => {
    const mail = renderMail('passkey-added', 'en', { passkeyName: '<b>evil</b>', signInLink: 'https://portal.example.test/' }, { ...FRAME, to: 'a<script>@example.test' });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).not.toContain('<b>evil</b>');
    expect(mail.html).toContain('&lt;b&gt;evil&lt;/b&gt;');
  });

  it('shows the passkey name and the deletion day in a details panel and in the text part; no other mail has a panel', () => {
    const passkey = renderMail('passkey-added', 'en', SAMPLE['passkey-added'], FRAME);
    expect(passkey.html).toContain('data-details');
    expect(passkey.text).toContain('Passkey: iCloud Keychain');
    const closing = renderMail('account-closing', 'ar', SAMPLE['account-closing'], FRAME);
    expect(closing.html).toContain('data-details');
    expect(closing.text).toContain(`يوم الحذف: ${mailDay(SAMPLE['account-closing'].deleteOn, 'ar')}`);
    for (const id of CUSTOMER_IDS.filter((t) => t !== 'passkey-added' && t !== 'account-closing' && t !== 'offer-renewing-soon' && t !== 'coowner-coverage-ending' && t !== 'comeback-offer' && t !== 'accountant-invite' && t !== 'period-ready' && t !== 'accountant-accepted' && t !== 'quote-accepted' && t !== 'quote-changes-asked' && t !== 'tax-identity-changed' && t !== 'tax-details-reminder' && t !== 'receipts-requested' && t !== 'monthly-summary' && t !== 'plan-change-scheduled' && t !== 'receipt-sender-verify' && t !== 'security-alert' && !t.startsWith('pilot-end-') && !t.startsWith('card-trial-') && t !== 'support-alert-p1' && t !== 'support-nudge' && t !== 'support-digest' && t !== 'support-weekly')) {
      expect(renderMail(id, 'en', SAMPLE[id] as never, FRAME).html).not.toContain('data-details');
    }
  });

  it('puts the headline in the text part too', () => {
    expect(renderMail('account-ready', 'en', SAMPLE['account-ready'], FRAME).text).toContain('Your account is ready');
    expect(renderMail('account-ready', 'ar', SAMPLE['account-ready'], FRAME).text).toContain('حسابك جاهز');
  });

  it('reaches 7:1 (AAA) for every text colour on every background the layout puts it on', () => {
    expect(TEXT_PAIRS.length).toBeGreaterThan(0);
    for (const { fg, bg, where } of TEXT_PAIRS) expect(contrast(fg, bg), `${where}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(7);
  });

  it('never puts the secondary ink on a mood tint: the details panel is ink only', () => {
    const html = renderMail('passkey-added', 'en', SAMPLE['passkey-added'], FRAME).html;
    const panel = html.slice(html.indexOf('data-details'), html.indexOf('</table>', html.indexOf('data-details')));
    expect(panel).not.toContain(SECONDARY_INK);
  });
});

/** MUT-468 review fixes (specialist T1/T4, adversarial 3/4). */
describe('MUT-468 frame: review fixes', () => {
  /** The words a reader sees in the HTML: tags, comments and entities removed. */
  const visibleText = (html: string) => html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&#?[a-z0-9]+;/gi, ' ');

  it.each(CUSTOMER_IDS)('%s: no amount, currency or date in the HTML-only text either (preview line, footer, alt text)', (id) => {
    const allowed = NUMERIC_VARS[id] ?? [];
    for (const locale of LOCALES) {
      const html = renderMail(id, locale, SAMPLE[id] as never, FRAME).html;
      let rest = visibleText(html).split('MTB3A').join('');
      // A link's `&` is an entity in the HTML and becomes a space once entities are removed: strip that form too (MUT-613's two-parameter link)
      for (const link of [...LINKS_OF(SAMPLE[id]), ...ART_URLS, `${WEBSITE}/privacy?lang=${locale}`]) rest = rest.split(link).join('').split(link.replace(/&/g, ' ')).join('');
      for (const n of allowed) rest = rest.split(n).join('');
      expect(rest).not.toMatch(CURRENCY);
      expect(rest).not.toMatch(/[\d٠-٩۰-۹]/u);
      // Alt text is read aloud and shown with images off; it is attribute text, so check it on its own.
      for (const img of tagsOf(html, 'img')) expect(attrOf(img, 'alt')).not.toMatch(/[\d٠-٩۰-۹]/u);
    }
  });

  it('keeps only the origin of an art or website origin given with a path or query, and refuses a non-http one', () => {
    const html = renderMail('finish-signup', 'en', SAMPLE['finish-signup'], { to: RECIPIENT, artOrigin: `${ART_ORIGIN}/x?a="b`, websiteOrigin: `${WEBSITE}/some/page` }).html;
    expect(html).toContain(`src="${ART_ORIGIN}${MAIL_ART_PATH}`);
    expect(html).not.toContain('?a=');
    expect(html).toContain(`href="${WEBSITE}/privacy?lang=en"`);
    expect(() => renderMail('finish-signup', 'en', SAMPLE['finish-signup'], { artOrigin: 'javascript:alert(1)' })).toThrow(/link/i);
  });

  it('isolates a details value so a Latin name reads correctly inside an Arabic mail', () => {
    const html = renderMail('passkey-added', 'ar', { passkeyName: 'YubiKey 5C (USB)', signInLink: 'https://portal.example.test/' }, FRAME).html;
    expect(html).toContain('<bdi>YubiKey 5C (USB)</bdi>');
  });

  it('holds the card at its width in Outlook desktop, which ignores max-width', () => {
    const html = renderMail('finish-signup', 'en', SAMPLE['finish-signup'], FRAME).html;
    expect(html).toContain('<!--[if mso]><table role="presentation" width="560" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->');
    expect(html.match(/<!--\[if mso\]>/g)?.length).toBe(html.match(/<!\[endif\]-->/g)?.length);
  });
});

/**
 * MUT-468 dark-mode fix (Basel's Apple Mail check, 2026-10-27): `color-scheme: light` alone is a preference, and Apple
 * Mail still repainted the mail dark around the opaque art. Every mail opts out with `light only`, in both metas and
 * inline on the body and the outer table; the `<html lang dir>` tag stays exactly as the contract above pins it.
 */
describe('MUT-468 frame: light only, in every client that honours it', () => {
  it.each(TEMPLATE_IDS)('%s opts out of dark-mode repainting', (id) => {
    for (const locale of LOCALES) {
      const html = renderMail(id, locale, SAMPLE[id] as never, FRAME).html;
      expect(html).toContain('<meta name="color-scheme" content="light only">');
      expect(html).toContain('<meta name="supported-color-schemes" content="light only">');
      expect(html).not.toContain('<meta name="color-scheme" content="light">');
      expect(tagsOf(html, 'body')[0]).toContain('color-scheme:light only');
      expect(tagsOf(html, 'table')[0]).toContain('color-scheme:light only');
      expect(html).toContain(`<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">`);
    }
  });
});

describe('monthly-summary (MUT-535, ADR-259)', () => {
  const vars = SAMPLE['monthly-summary'];
  const en = renderMail('monthly-summary', 'en', vars, FRAME);
  const ar = renderMail('monthly-summary', 'ar', vars, FRAME);

  it('shows each profile’s month per currency, never summed or converted, with its overview link', () => {
    expect(en.text).toContain('Sader Studio');
    expect(en.text).toContain('Received in November: ₪12,400 · $900');
    expect(en.text).toContain('Still owed: ₪3,200 · $450.50');
    expect(en.text).toContain('Overdue: ₪1,100 · $200 (3 entries)');
    expect(en.text).toContain('Open Sader Studio: https://portal.example.test/p/0b7d4f2e-6a1c-4c8e-9f3a-2d5b7e9c1a40');
    expect(en.html).toContain('data-section');
    expect(en.text).toContain('as of December 1, 2026');
  });

  it('writes Arabic with Levantine months, every amount and name isolated', () => {
    expect(ar.subject).toBe('تشرين الثاني في متابعة');
    expect(ar.text).toContain('تشرين الثاني 2026 باختصار');
    expect(ar.text).toContain('المستلَم في تشرين الثاني: \u2068₪12,400\u2069 · \u2068$900\u2069');
    expect(ar.text).toContain('المتأخر: \u2068₪1,100\u2069 · \u2068$200\u2069 (3 قيود)');
    expect(ar.text).toContain('فتح \u2068Sader Studio\u2069');
    expect(ar.html).toContain('dir="rtl"');
  });

  it('names what is empty rather than leaving a row blank', () => {
    const empty = renderMail('monthly-summary', 'en', { ...vars, profiles: [{ ...vars.profiles[0]!, cameIn: [], overdue: [], overdueCount: 0 }] }, FRAME);
    expect(empty.text).toContain('Received in November: Nothing recorded');
    expect(empty.text).toContain('Overdue: Nothing overdue');
    const arEmpty = renderMail('monthly-summary', 'ar', { ...vars, profiles: [{ ...vars.profiles[0]!, owed: [], overdue: [], overdueCount: 0 }] }, FRAME);
    expect(arEmpty.text).toContain('المتأخر: لا يوجد شيء متأخر');
  });

  it('carries the yearly line only when given one (MUT-531)', () => {
    expect(en.text).toContain('Switch to yearly and save ₪58 a year:');
    expect(ar.text).toContain('الانتقال إلى الاشتراك السنوي وتوفير \u2068₪58\u2069 في السنة');
    const none = renderMail('monthly-summary', 'en', { ...vars, yearly: null }, FRAME);
    expect(none.text).not.toContain('yearly');
  });

  it('says how to turn it off, in the footer and the text part (AC3)', () => {
    expect(en.html).toContain('data-opt-out');
    expect(en.html).toContain('href="https://portal.example.test/mail-off#tok_ABC123def"');
    expect(en.text).toContain("Don't want this monthly email? Turn it off. You can turn it back on in Settings › Notifications.");
    expect(ar.text).toContain('لا تريد هذه الرسالة الشهرية؟ أوقفها. ويمكنك إعادتها من الإعدادات › الإشعارات.');
  });

  it('counts entries in Arabic grammar', () => {
    const count = (n: number) => renderMail('monthly-summary', 'ar', { ...vars, profiles: [{ ...vars.profiles[0]!, overdueCount: n }] }, FRAME).text;
    expect(count(1)).toContain('(قيد واحد)');
    expect(count(2)).toContain('(قيدان)');
    expect(count(11)).toContain('(11 قيدًا)');
  });
});

describe('the come-back offer is an advertisement (Communications Law s.30A)', () => {
  const vars = SAMPLE['comeback-offer'];
  for (const stage of ['day-30', 'day-90'] as const) {
    for (const locale of ['en', 'ar'] as const) {
      it(`${stage} in ${locale}: no label opens the subject, the sender's details are in both parts, and the unsubscribe stays`, () => {
        const mail = renderMail('comeback-offer', locale, { ...vars, stage }, FRAME);
        expect(mail.subject).not.toContain('פרסומת');
        for (const part of [mail.html, mail.text]) {
          expect(part).toContain('Barmajiyat Ltd');
          expect(part).toContain('65 London Wall');
          expect(part).not.toContain('Narabnd');
          expect(part).toContain('info@mtb3a.com');
        }
        expect(mail.html).toContain('data-sender');
        expect(mail.html).toContain('data-opt-out');
        expect(mail.text).toContain('mail-off?mail=offers#tok_ABC123def');
      });
    }
  }

  it('no other mail carries a sender block', () => {
    for (const id of CUSTOMER_IDS.filter((t) => t !== 'comeback-offer' && t !== 'product-news' && t !== 'earlier-welcome' && t !== 'weekly-guide')) {
      const mail = renderMail(id, 'en', SAMPLE[id] as never, FRAME);
      expect(mail.subject).not.toContain('פרסומת');
      expect(mail.html).not.toContain('data-sender');
    }
  });
  it('the earlier-welcome how-to carries the record-income-and-expenses guide word for word, each step with its own drawing (MUT-1852)', async () => {
    const { readFileSync, existsSync } = await import('node:fs');
    const guide = JSON.parse(readFileSync(new URL('../../../../src/content/guides/record-income-and-expenses.json', import.meta.url), 'utf8')) as {
      title: Record<string, string>; note: Record<string, string>; steps: { text: Record<string, string> }[];
    };
    for (const locale of ['en', 'ar', 'he'] as const) {
      const mail = renderMail('earlier-welcome', locale, SAMPLE['earlier-welcome'] as never, FRAME);
      expect(mail.html).toContain('data-walkthrough');
      expect(mail.html).toContain(guide.title[locale]!.replace(/&/g, '&amp;'));
      guide.steps.forEach((step, i) => {
        const text = step.text[locale]!;
        expect(mail.html).toContain(text.replace(/&/g, '&amp;'));
        expect(mail.text).toContain(`${i + 1}. ${text}`);
        const file = `step-record-${i + 1}${locale === 'en' ? '' : '-rtl'}-2x.png`;
        expect(mail.html).toContain(`${MAIL_ART_PATH}${file}`);
        expect(existsSync(new URL(`../../../../src/hosted/public/mail/v2/${file}`, import.meta.url))).toBe(true);
      });
      expect(mail.text).toContain(guide.note[locale]!);
    }
  });
});

describe('the accountant and client message mails without a name (MUT-1815)', () => {
  const vars = { lines: ['Hello'], link: 'https://portal.example.test/x', offLink: 'https://portal.example.test/y' };
  it('fall back to the generic sender in every locale', () => {
    expect(renderMail('accountant-message', 'ar', { ...vars, accountantName: ' ' }).subject).toBe('رسالة من محاسبك');
    expect(renderMail('accountant-message', 'en', { ...vars, accountantName: '' }).subject).toBe('A message from your accountant');
    expect(renderMail('accountant-message', 'he', { ...vars, accountantName: '' }).subject).toBe('הודעה מרואה החשבון');
    expect(renderMail('accountant-message', 'he', { ...vars, accountantName: 'Khatib & Co' }).subject).toBe('הודעה מ-\u2068Khatib & Co\u2069');
    const client = { profileName: '', link: vars.link, offLink: vars.offLink };
    expect(renderMail('client-message', 'ar', client).subject).toBe('رسالة جديدة من عميل');
    expect(renderMail('client-message', 'en', client).subject).toBe('New message from a client');
    expect(renderMail('client-message', 'he', client).subject).toBe('הודעה חדשה מלקוח');
  });
});
