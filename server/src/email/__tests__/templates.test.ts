import { describe, expect, it } from 'vitest';
import { TEMPLATE_IDS, type MailTemplateId, type TemplateVars } from '../ports.js';
import { renderMail } from '../templates/index.js';
import { mailDay } from '../templates/copy.js';
import { pilotDay } from '../templates/pilot-end-copy.js';
import { cardTrialDay } from '../templates/card-trial-copy.js';
import type { CustomerTemplateId } from '../templates/look.js';
import { COPY } from '../templates/copy.js';
import { ASSETS, COMPANY, SENDER_LINE, WORDS, hrefsOf, linksOf, picturesOf, preheaderOf, seen } from '../../test/mail-html.js';
import { readable } from '../../test/mail-text.js';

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
/** MUT-1852: the receipts button of the earlier-welcome opens a new mail to the receipts address. */
const MAILTO_LINKS = (vars: object): string[] => [
  ...('receipts' in vars && vars.receipts ? [`mailto:${(vars.receipts as { address: string }).address}`] : []),
  ...('supportAddress' in vars ? [`mailto:${String(vars.supportAddress)}`] : []),
];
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

  it('has no scripts, no pictures but the shared design’s and no links but the ones passed in', () => {
    for (const mail of [en, ar]) {
      expect(mail.html).not.toMatch(/<script|<link|url\(|background-image/i);
      // The one style element only recolours for a phone in dark mode.
      expect(mail.html.match(/<style>[\s\S]*?<\/style>/g)).toHaveLength(1);
      for (const img of picturesOf(mail.html)) expect(attrOf(img, 'src')).toMatch(new RegExp(`^${ASSETS}`));
      const allowed = [...LINKS_OF(vars), ...MAILTO_LINKS(vars)];
      for (const href of hrefsOf(mail.html)) expect(allowed).toContain(href);
      for (const url of seen(mail.html).match(/https?:\/\/\S+/g) ?? []) expect(LINKS_OF(vars)).toContain(url);
    }
  });

  it('puts each link in the text part, and behind something to press (or on screen) in the HTML', () => {
    for (const link of LINKS_OF(vars)) {
      for (const mail of [en, ar]) {
        expect(mail.text).toContain(link);
        // Pressed, or (an address inside a sentence, which was never a link) read on screen.
        if (!seen(mail.html).includes(link)) expect(hrefsOf(mail.html)).toContain(link);
        for (const a of linksOf(mail.html)) expect(a.label).toBeTruthy();
      }
    }
  });

  it('never carries an amount, a currency or a date', () => {
    const allowed = NUMERIC_VARS[id] ?? [];
    for (const mail of [en, ar]) {
      for (const part of [mail.subject, mail.text]) {
        // The English brand name, MTB3A, is the one digit a mail always carries.
        let rest = part.split('MTB3A').join('').split(COMPANY).join('');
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
    expect(mail.html).toContain('&#60;script&#62;');
    const declined = renderMail('account-declined', 'ar', { supportAddress: 'a<b>@example.test' });
    expect(declined.html).not.toContain('a<b>');
  });

  it.each(['ar', 'en', 'he'] as const)('MUT-2883: %s account-declined opens a new mail to support from the address in the sentence', (locale) => {
    const { html } = renderMail('account-declined', locale, SAMPLE['account-declined']);
    expect(linksOf(html)).toContainEqual({ href: 'mailto:help@example.test', label: 'help@example.test' });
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
    expect(renderMail('review-digest', 'ar', SAMPLE['review-digest']).html).toContain('<span dir="ltr">npm --prefix server run signups:review</span>');
    expect(renderMail('account-declined', 'ar', SAMPLE['account-declined']).html).toContain('<span dir="ltr">help@example.test</span>');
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
    expect(hrefsOf(ending.html)).toContain(SUBSCRIBE);
    expect(ending.text).toContain(`Add a card\n${SUBSCRIBE}`);
    expect(linksOf(ending.html)).toContainEqual({ label: 'Add a card', href: SUBSCRIBE });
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
    expect(en.text).toContain(`${enLine}\n\nGet 50% off a year\n${SUBSCRIBE}`);
    expect(ar.text).toContain(`${arLine}\n\nاحصل على خصم 50%\n${SUBSCRIBE}`);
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
    expect(readable(en.text)).toContain('Renews on: November 12, 2027');
    expect(readable(en.text)).toContain('New price: ₪290 a year, plus VAT where it applies');
    expect(en.text).toContain(`Manage billing\n${vars.manageLink}`);
    expect(en.text).toContain("Don't want to renew? Cancel any time before November 12, 2027 from Manage billing. You keep the year you paid for.");
    expect(seen(en.html)).toContain('New price ₪290 a year, plus VAT where it applies');
    expect(ar.text).toContain('السعر الجديد:');
    expect(ar.text).toContain('₪290');
    expect(ar.text).toContain('إدارة الدفع');
    expect(ar.html).toContain('dir="rtl"');
  });
});

/**
 * MUT-468 (plan §5, regression contract R2/D3): the frame, now the shared Barmajiyat design (BAR-357, MUT-2849) with its
 * approved footers (barmajiyat-platform docs/bar-357/legal-wording.md). The rules above stay unchanged. These add the
 * headline and preview line, the footer, size and dark mode, and pin every subject to today's wording.
 */
const WEBSITE = 'https://site.example.test';
const RECIPIENT = 'person@example.test';
const FRAME = { to: RECIPIENT, websiteOrigin: WEBSITE };
const CUSTOMER_IDS = TEMPLATE_IDS.filter((id): id is CustomerTemplateId => id !== 'review-digest');
/** Approved footers: the Privacy link and "who added this address" are on invitations only. */
const INVITE_IDS: MailTemplateId[] = ['accountant-invite', 'accountant-request', 'firm-invite', 'owner-invite', 'owner-handover', 'customer-setup', 'customer-setup-cancelled'];
/** Advertising (s.30A): the footer names the advertiser and its contact. */
const OFFER_IDS: MailTemplateId[] = ['comeback-offer', 'product-news', 'earlier-welcome', 'weekly-guide'];
/** Every mail a person can turn off; each keeps its way out. */
const OPT_OUT_IDS: MailTemplateId[] = [
  'comeback-offer', 'monthly-summary', 'accountant-unclaimed-digest', 'vat-period-client', 'vat-period-accountant-digest', 'period-ready', 'receipts-requested',
  'accountant-accepted', 'quote-accepted', 'quote-changes-asked', 'daily-checkin', 'accountant-message', 'client-message', 'document-inquiry', 'pilot-end-d30',
  'pilot-end-d14', 'pilot-end-d7', 'pilot-end-d1', 'pilot-end-end', 'pilot-end-grace-over', 'earlier-welcome', 'product-news', 'weekly-guide',
  'tax-identity-changed', 'tax-details-reminder', 'office-write-notice', 'review-open',
];
const PROMOTIONAL = { en: 'This is a promotional email from MTB3A', ar: 'هذه رسالة إعلانية من متابعة', he: 'זוהי הודעה שיווקית מ-MTB3A' };
const bodyOf = (id: MailTemplateId, locale: 'en' | 'ar' | 'he' = 'en') => (COPY[id][locale] as (v: never) => { details?: unknown; optOut?: { href: string } })(SAMPLE[id] as never);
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
  'plan-change-scheduled': { en: 'Your MTB3A plan changes to Pro on December 15, 2026', ar: 'يتغيّر برنامج اشتراكك في متابعة إلى «احترافي» يوم 15 كانون الأول 2026' },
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
  'card-trial-charged': { en: 'Your MTB3A Pro plan has started', ar: 'بدأ اشتراكك في برنامج «احترافي» في متابعة' },
  'review-open': { en: '3 to review from MTB3A', ar: '3 للمراجعة من متابعة' },
  'accountant-message': { en: 'A message from Hadi Khatib', ar: 'رسالة من \u2068Hadi Khatib\u2069' },
  'document-inquiry': { en: 'A question from Khoury Accounting about an expense', ar: 'سؤال من \u2068Khoury Accounting\u2069 عن مصروف' },
  'client-message': { en: 'New message from Sader Studio', ar: 'رسالة جديدة من \u2068Sader Studio\u2069' },
  'office-write-notice': { en: 'Your accountant can now add and edit in your books', ar: 'أصبح بإمكان محاسبك الإضافة والتعديل في دفاترك' },
  'tax-identity-changed': { en: 'Hadi Khatib changed your business details', ar: 'غيّر Hadi Khatib تفاصيل مصلحتك' },
  'tax-details-reminder': { en: 'Complete the business details of “Sader Studio” to issue', ar: 'أكمِل تفاصيل «Sader Studio» للإصدار' },
};
const attrOf = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

describe.each(TEMPLATE_IDS)('the promotional line (MUT-2877): %s', (id) => {
  it.each(['en', 'ar', 'he'] as const)('is in the footer of an offer, above the advertiser, and on no other mail (%s)', (locale) => {
    const mail = renderMail(id, locale, SAMPLE[id] as never, FRAME);
    for (const part of [seen(mail.html), seen(mail.text)]) {
      expect(part.includes(`${PROMOTIONAL[locale]} ${SENDER_LINE.trim()}`)).toBe(OFFER_IDS.includes(id));
      if (!OFFER_IDS.includes(id)) expect(part).not.toContain(PROMOTIONAL[locale]);
    }
  });
});

describe.each(CUSTOMER_IDS)('MUT-468 frame: %s', (id) => {
  const vars = SAMPLE[id];
  const mails = LOCALES.map((locale) => ({ locale, mail: renderMail(id, locale, vars as never, FRAME) }));

  it('draws only the shared design’s pictures, each with a size', () => {
    for (const { mail } of mails) {
      const imgs = picturesOf(mail.html);
      expect(imgs.length).toBeGreaterThan(0);
      for (const img of imgs) {
        expect(attrOf(img, 'src')).toMatch(new RegExp(`^${ASSETS}`));
        expect(img).toContain('alt="');
        expect(Number(attrOf(img, 'width'))).toBeGreaterThan(0);
        expect(Number(attrOf(img, 'height'))).toBeGreaterThan(0);
      }
    }
  });

  it('links only to the links passed in and, on an invitation alone, the Privacy page in its own language', () => {
    for (const { locale, mail } of mails) {
      const privacy = `${WEBSITE}/privacy?lang=${locale}`;
      for (const href of hrefsOf(mail.html)) expect([...LINKS_OF(vars), ...MAILTO_LINKS(vars), privacy]).toContain(href);
      expect(hrefsOf(mail.html).includes(privacy)).toBe(INVITE_IDS.includes(id));
      expect(mail.text.includes(`${WORDS[locale].privacy}\n${privacy}`)).toBe(INVITE_IDS.includes(id));
    }
  });

  it('opens with a hidden preview line before the headline', () => {
    for (const { mail } of mails) {
      expect(preheaderOf(mail.html)).toBeTruthy();
      expect(mail.html.indexOf('display:none')).toBeLessThan(mail.html.indexOf('<h1'));
    }
  });

  it('says in the footer who it is from: the app, then the company or, on advertising, the advertiser and contact', () => {
    for (const { locale, mail } of mails) {
      const signature = WORDS[locale].signature(locale === 'ar' ? 'متابعة' : 'MTB3A');
      // A letter to a business's customer is the business's: no company line.
      const company = id === 'issued-document' ? WORDS[locale].signature('') : OFFER_IDS.includes(id) ? SENDER_LINE : COMPANY;
      for (const part of [seen(mail.html), mail.text]) {
        expect(part).toContain(signature);
        expect(part).toContain(company.trim());
        if (id === 'issued-document') expect(part).not.toContain(COMPANY);
        expect(part.includes('info@mtb3a.com')).toBe(OFFER_IDS.includes(id) || LINKS_OF(vars).some((l) => l.includes('info@mtb3a.com')));
      }
    }
  });

  it('keeps the way out of every mail that can be turned off, in both parts', () => {
    for (const { locale, mail } of mails) {
      const off = bodyOf(id, locale).optOut?.href;
      expect(off !== undefined).toBe(OPT_OUT_IDS.includes(id));
      if (off) {
        expect(linksOf(mail.html)).toContainEqual({ label: WORDS[locale].stop, href: off });
        expect(mail.text).toContain(`${WORDS[locale].stop}\n${off}`);
      } else {
        expect(seen(mail.html)).not.toContain(WORDS[locale].stop);
      }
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

  it('keeps the operator digest plain: no way out to press and no Privacy link', () => {
    const digest = renderMail('review-digest', 'en', SAMPLE['review-digest'], FRAME).html;
    expect(digest).not.toContain('/privacy');
    expect(seen(digest)).not.toContain(WORDS.en.stop);
  });

  it('drops the Privacy link without a website origin, and reads with pictures off', () => {
    const vars = SAMPLE['owner-invite'];
    expect(renderMail('owner-invite', 'en', vars, FRAME).html).toContain('/privacy');
    expect(renderMail('owner-invite', 'en', vars, { to: RECIPIENT }).html).not.toContain('/privacy');
    // Pictures off: the headline, the button and the link in the text part are all text.
    const mail = renderMail('finish-signup', 'en', SAMPLE['finish-signup'], FRAME);
    const withoutPictures = mail.html.replace(/<img\b[^>]*>/g, '');
    expect(withoutPictures).toContain('<h1');
    expect(hrefsOf(withoutPictures)).toContain(LINK);
    expect(mail.text).toContain(LINK);
  });

  it('escapes a hostile passkey name', () => {
    const mail = renderMail('passkey-added', 'en', { passkeyName: '<b>evil</b>', signInLink: 'https://portal.example.test/' }, { ...FRAME, to: 'a<script>@example.test' });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).not.toContain('<b>evil</b>');
    expect(seen(mail.html)).toContain('<b>evil</b>');
  });

  it('shows the passkey name and the deletion day as rows, in both parts; no other mail has such rows unless listed', () => {
    const passkey = renderMail('passkey-added', 'en', SAMPLE['passkey-added'], FRAME);
    expect(seen(passkey.html)).toContain('Passkey iCloud Keychain');
    expect(readable(passkey.text)).toContain('Passkey: iCloud Keychain');
    const closing = renderMail('account-closing', 'ar', SAMPLE['account-closing'], FRAME);
    const day = mailDay(SAMPLE['account-closing'].deleteOn, 'ar');
    expect(seen(closing.html)).toContain(`يوم الحذف ${readable(day)}`);
    expect(readable(closing.text)).toContain(`يوم الحذف: ${readable(day)}`);
    for (const id of CUSTOMER_IDS.filter((t) => t !== 'passkey-added' && t !== 'account-closing' && t !== 'offer-renewing-soon' && t !== 'coowner-coverage-ending' && t !== 'comeback-offer' && t !== 'accountant-invite' && t !== 'period-ready' && t !== 'accountant-accepted' && t !== 'quote-accepted' && t !== 'quote-changes-asked' && t !== 'tax-identity-changed' && t !== 'tax-details-reminder' && t !== 'receipts-requested' && t !== 'monthly-summary' && t !== 'plan-change-scheduled' && t !== 'receipt-sender-verify' && t !== 'security-alert' && !t.startsWith('pilot-end-') && !t.startsWith('card-trial-') && t !== 'support-alert-p1' && t !== 'support-nudge' && t !== 'support-digest' && t !== 'support-weekly')) {
      expect(bodyOf(id).details).toBeUndefined();
    }
  });

  it('puts the headline in the text part too', () => {
    expect(renderMail('account-ready', 'en', SAMPLE['account-ready'], FRAME).text).toContain('Your account is ready');
    expect(renderMail('account-ready', 'ar', SAMPLE['account-ready'], FRAME).text).toContain('حسابك جاهز');
  });
});

/** MUT-468 review fixes (specialist T1/T4, adversarial 3/4). */
describe('MUT-468 frame: review fixes', () => {
  it.each(CUSTOMER_IDS)('%s: no amount, currency or date in the HTML-only text either (preview line, footer, alt text)', (id) => {
    const allowed = NUMERIC_VARS[id] ?? [];
    for (const locale of LOCALES) {
      const html = renderMail(id, locale, SAMPLE[id] as never, FRAME).html;
      let rest = seen(html).split('MTB3A').join('').split(COMPANY).join('');
      // A link's `&` is an entity in the HTML and becomes a space once entities are removed: strip that form too (MUT-613's two-parameter link)
      for (const link of LINKS_OF(SAMPLE[id])) rest = rest.split(link).join('');
      for (const n of allowed) rest = rest.split(n).join('');
      expect(rest).not.toMatch(CURRENCY);
      expect(rest).not.toMatch(/[\d٠-٩۰-۹]/u);
      // Alt text is read aloud and shown with images off; it is attribute text, so check it on its own.
      for (const img of picturesOf(html)) expect(attrOf(img, 'alt')?.split('MTB3A').join('')).not.toMatch(/[\d٠-٩۰-۹]/u);
    }
  });

  it('keeps only the origin of a website origin given with a path or query, and refuses a non-http one', () => {
    const vars = SAMPLE['owner-invite'];
    const html = renderMail('owner-invite', 'en', vars, { websiteOrigin: `${WEBSITE}/some/page?a="b` }).html;
    expect(hrefsOf(html)).toContain(`${WEBSITE}/privacy?lang=en`);
    expect(html).not.toContain('?a=');
    expect(() => renderMail('owner-invite', 'en', vars, { websiteOrigin: 'javascript:alert(1)' })).toThrow(/link/i);
  });

  it('isolates a details value so a Latin name reads correctly inside an Arabic mail', () => {
    const html = renderMail('passkey-added', 'ar', { passkeyName: 'YubiKey 5C (USB)', signInLink: 'https://portal.example.test/' }, FRAME).html;
    expect(html).toContain('<span dir="ltr">YubiKey 5C (USB)</span>');
  });

  it('holds the card at its width in Outlook desktop, which ignores max-width', () => {
    const html = renderMail('finish-signup', 'en', SAMPLE['finish-signup'], FRAME).html;
    expect(html).toContain('<!--[if mso]><table role="presentation" width="480" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->');
    expect(html.match(/<!--\[if !?mso\]>/g)?.length).toBe(html.match(/<!\[endif\]-->/g)?.length);
  });
});

/**
 * BAR-357: the mail follows the phone's dark mode: both metas say it can, and the one style element recolours it
 * (replaces MUT-468's "light only", whose opaque header art is gone). `<html lang dir>` stays as the contract above pins it.
 */
describe('the shared design: light and dark', () => {
  it.each(TEMPLATE_IDS)('%s follows dark mode', (id) => {
    for (const locale of LOCALES) {
      const html = renderMail(id, locale, SAMPLE[id] as never, FRAME).html;
      expect(html).toContain('<meta name="color-scheme" content="light dark">');
      expect(html).toContain('<meta name="supported-color-schemes" content="light dark">');
      expect(html).toContain('@media (prefers-color-scheme:dark)');
      expect(html).toContain(`<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">`);
    }
  });
});

describe('monthly-summary (MUT-535, ADR-259)', () => {
  const vars = SAMPLE['monthly-summary'];
  const en = renderMail('monthly-summary', 'en', vars, FRAME);
  const ar = renderMail('monthly-summary', 'ar', vars, FRAME);

  it('shows each profile’s month per currency, never summed or converted, with its overview link', () => {
    const text = readable(en.text);
    expect(text).toContain('Sader Studio');
    expect(text).toContain('Received in November: ₪12,400 · $900');
    expect(text).toContain('Still owed: ₪3,200 · $450.50');
    expect(text).toContain('Late: ₪1,100 · $200 (3 entries)');
    expect(text).toContain('Open Sader Studio\nhttps://portal.example.test/p/0b7d4f2e-6a1c-4c8e-9f3a-2d5b7e9c1a40');
    expect(seen(en.html)).toContain('Received in November ₪12,400 · $900');
    expect(text).toContain('as of December 1, 2026');
  });

  it('writes Arabic with Levantine months, every amount and name isolated', () => {
    expect(ar.subject).toBe('تشرين الثاني في متابعة');
    expect(ar.text).toContain('تشرين الثاني 2026 باختصار');
    expect(readable(ar.text)).toContain('المستلَم في تشرين الثاني: ₪12,400 · $900');
    expect(readable(ar.text)).toContain('المتأخر: ₪1,100 · $200 (3 قيود)');
    expect(readable(ar.text)).toContain('فتح Sader Studio');
    expect(ar.html).toContain('dir="rtl"');
  });

  it('names what is empty rather than leaving a row blank', () => {
    const empty = renderMail('monthly-summary', 'en', { ...vars, profiles: [{ ...vars.profiles[0]!, cameIn: [], overdue: [], overdueCount: 0 }] }, FRAME);
    expect(readable(empty.text)).toContain('Received in November: Nothing recorded');
    expect(readable(empty.text)).toContain('Late: Nothing late');
    const arEmpty = renderMail('monthly-summary', 'ar', { ...vars, profiles: [{ ...vars.profiles[0]!, owed: [], overdue: [], overdueCount: 0 }] }, FRAME);
    expect(readable(arEmpty.text)).toContain('المتأخر: لا يوجد شيء متأخر');
  });

  it('carries the yearly line only when given one (MUT-531)', () => {
    expect(readable(en.text)).toContain('Switch to yearly and save ₪58 a year');
    expect(readable(ar.text)).toContain('الانتقال إلى الاشتراك السنوي وتوفير ₪58 في السنة');
    const none = renderMail('monthly-summary', 'en', { ...vars, yearly: null }, FRAME);
    expect(none.text).not.toContain('yearly');
  });

  it('can be turned off from the footer and the text part (AC3)', () => {
    const off = 'https://portal.example.test/mail-off#tok_ABC123def';
    expect(linksOf(en.html)).toContainEqual({ label: WORDS.en.stop, href: off });
    expect(en.text).toContain(`${WORDS.en.stop}\n${off}`);
    expect(ar.text).toContain(`${WORDS.ar.stop}\n${off}`);
  });

  it('counts entries in Arabic grammar', () => {
    const count = (n: number) => readable(renderMail('monthly-summary', 'ar', { ...vars, profiles: [{ ...vars.profiles[0]!, overdueCount: n }] }, FRAME).text);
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
        for (const part of [seen(mail.html), mail.text]) {
          expect(part).toContain(SENDER_LINE);
          expect(part).not.toContain('Narabnd');
        }
        const stop = linksOf(mail.html).find((a) => a.label === WORDS[locale].stop);
        expect(stop?.href).toContain('mail-off?mail=offers#tok_ABC123def');
        expect(mail.text).toContain(`${WORDS[locale].stop}\n${stop?.href}`);
      });
    }
  }

  it('no other mail names an advertiser’s contact', () => {
    for (const id of CUSTOMER_IDS.filter((t) => !OFFER_IDS.includes(t))) {
      const mail = renderMail(id, 'en', SAMPLE[id] as never, FRAME);
      expect(mail.subject).not.toContain('פרסומת');
      expect(mail.text).not.toContain(SENDER_LINE);
    }
  });
  it('the earlier-welcome how-to carries the record-income-and-expenses guide word for word, its steps numbered (MUT-1852)', async () => {
    const { readFileSync } = await import('node:fs');
    const guide = JSON.parse(readFileSync(new URL('../../../../src/content/guides/record-income-and-expenses.json', import.meta.url), 'utf8')) as {
      title: Record<string, string>; note: Record<string, string>; steps: { text: Record<string, string> }[];
    };
    for (const locale of ['en', 'ar', 'he'] as const) {
      const mail = renderMail('earlier-welcome', locale, SAMPLE['earlier-welcome'] as never, FRAME);
      const parts = [seen(mail.html), readable(mail.text)];
      for (const part of parts) {
        expect(part).toContain(guide.title[locale]!);
        guide.steps.forEach((step, i) => expect(part).toContain(`${i + 1}. ${step.text[locale]!}`));
        expect(part).toContain(guide.note[locale]!);
      }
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
