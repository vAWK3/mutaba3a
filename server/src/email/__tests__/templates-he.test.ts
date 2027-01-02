import { describe, expect, it } from 'vitest';
import { TEMPLATE_IDS, type MailTemplateId, type TemplateVars } from '../ports.js';
import { renderMail } from '../templates/index.js';
import { COPY, mailDay } from '../templates/copy.js';
import { BRAND_NAME } from '../templates/layout.js';
import { artFor, LOOK, type CustomerTemplateId } from '../templates/look.js';
import { SENDER_LINE, WORDS } from '../../test/mail-html.js';
import { readable } from '../../test/mail-text.js';

/**
 * MUT-685 (MUT-682 D5, D6, D12, D15): every mail exists in Hebrew, right to left, in a font stack that can show
 * Hebrew, with he-IL dates. A Hebrew string that is missing fails here, not in a person's inbox.
 */
const LINK = 'https://portal.example.test/setup#tok_ABC123def';
const SUBSCRIBE = 'https://portal.example.test/?billing=true&step=subscribe';
const EXPORT = 'https://portal.example.test/?yourData=true';
const FRAME = { to: 'person@example.test', artOrigin: 'https://app.example.test', websiteOrigin: 'https://site.example.test' };
const HEBREW = /[֐-׿]/;
/** A person is never addressed as a pronoun in Hebrew copy (D15). */
const PRONOUN = /(^|[\s>(])(אתה|אתם|אתן)(?![֐-׿])/u;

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
  'card-failed': { updateLink: 'https://portal.example.test/?billing=true', accountantFreeClients: 0 },
  'card-failed-reminder': { daysLeft: 5, readOnlyAfter: true, starterAfter: false, updateLink: 'https://portal.example.test/?billing=true', accountantFreeClients: 0 },
  'product-news': { month: { year: 2026, month: 12 }, subject: 'Receipts now read themselves', headline: 'החודש', paragraphs: [['Scan a receipt and the amount, date and shop fill in.'], ['\u2022 Plans: ', { ltr: 'https://example.test/news' }]], offLink: 'https://portal.example.test/mail-off?mail=product-news#tok' },
  'weekly-guide': { guideId: 'receipts-by-email', link: 'https://portal.example.test/?guide=receipts-by-email', offLink: 'https://portal.example.test/mail-off?mail=weekly-guide#tok_ABC123def' },
  'comeback-offer': {
    stage: 'day-30', firstMonth: 1900, listMonth: 2900, firstYear: null, listYear: null, currency: 'ILS',
    subscribeLink: SUBSCRIBE, offLink: 'https://portal.example.test/off#t',
  },
  'accountant-invite': { ownerName: 'Dana', profileName: 'Sader Studio', link: LINK, expiresOn: { year: 2026, month: 11, day: 20 } },
  'firm-invite': { inviterName: 'Dana', firmName: 'Saleh & Co', link: LINK },
  'owner-invite': { inviterName: 'Dana', profileName: 'Sader Studio', link: LINK, expiresOn: { year: 2026, month: 12, day: 17 } },
  'owner-invite-accepted': { name: 'Dana', profileName: 'Sader Studio', link: LINK },
  'owner-handover': { name: 'Dana', profileName: 'Sader Studio', link: LINK, expiresOn: { year: 2026, month: 12, day: 17 } },
  'owner-handed-over': { name: 'Dana', profileName: 'Sader Studio', link: LINK },
  'sign-in-code': { code: '123456', validMinutes: 10 },
  'two-factor-code': { code: '123456', validMinutes: 10 },
  'two-factor-changed': { change: 'enabled', method: 'totp', signInLink: 'https://portal.example.test/' },
  'security-alert': { kind: 'new_device', device: 'Safari · macOS', profileName: null, link: 'https://portal.example.test/recover' },
  'monthly-summary': {
    month: { year: 2026, month: 11 }, asOf: { year: 2026, month: 12, day: 1 }, yearly: null, offLink: 'https://portal.example.test/off#t',
    profiles: [{ name: 'Sader Studio', link: 'https://portal.example.test/p/1', cameIn: [{ currency: 'ILS', amount: '12400' }], owed: [{ currency: 'ILS', amount: '3200' }], overdue: [{ currency: 'ILS', amount: '1100' }], overdueCount: 3, invoiceSplit: null }],
  } as never,
  'tax-authority-reconnect': { stage: 'soon', daysLeft: 10, profileName: 'Sader Studio', link: LINK },
  'form101-decision': { employerName: 'Studio Haddad', taxYear: 2027, decision: 'accepted' },
  'plan-change-scheduled': { plan: 'solo', changesOn: { year: 2026, month: 12, day: 15 }, manageLink: 'https://portal.example.test/?billing=true' },
  'customer-setup': { accountantName: 'Dana', businessName: 'Sader Studio', link: LINK, validDays: 14, reminder: false },
  'customer-setup-cancelled': { accountantName: 'Dana', businessName: 'Sader Studio' },
  'period-ready': { profileName: 'Sader Studio', period: { kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10 }, expenses: 41, withReceipt: 38, link: 'https://portal.example.test/client-books/x?from=2026-09&to=2026-10', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#t' },
  'receipts-requested': { accountantName: 'Sami Haddad', profileName: 'Sader Studio', period: { kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10 }, count: 3, note: null, link: 'https://portal.example.test/p/x/expenses/receipts', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#t' },
  'accountant-request': { officeName: 'Haddad', link: LINK, expiresOn: { year: 2026, month: 11, day: 20 }, newAccount: false },
  'quote-accepted': { quoteNumber: 'QT-0012', acceptedName: 'Rana Khoury', profileName: 'Sader Studio', link: 'https://portal.example.test/p/x/documents', offLink: 'https://portal.example.test/mail-off?mail=document-notices#t' },
  'quote-changes-asked': { quoteNumber: 'QT-0012', profileName: 'Sader Studio', link: 'https://portal.example.test/p/x/documents', offLink: 'https://portal.example.test/mail-off?mail=document-notices#t' },
  'accountant-accepted': { accountantName: 'Sami Haddad', profileName: 'Sader Studio', link: 'https://portal.example.test/p/x/you/sharing', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#t' },
  'accountant-unclaimed-digest': { waiting: 2, removingSoon: 1, deskLink: 'https://portal.example.test/desk', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  'vat-period-client': { businessName: 'Sader Studio', period: { kind: 'MONTHLY', year: 2026, firstMonth: 10, lastMonth: 10 }, dueOn: { year: 2026, month: 11, day: 15 }, link: LINK, reminder: false, offLink: 'https://portal.example.test/mail-off?mail=period-notices#tok_ABC123def' },
  'vat-period-accountant-digest': { ended: 2, deskLink: 'https://portal.example.test/desk', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  'receipt-sender-verify': { ownerName: 'Dana', email: 'dana@studio.example', profileName: 'Sader Studio', link: LINK, hours: 72 },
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
  'support-reply': { staffName: null, lines: ['נא להתנתק ולהיכנס מחדש.', 'אם זה עדיין נכשל, נא לעדכן אותנו.'], link: 'https://portal.example.test/support/abc' },
  'support-alert-p1': { category: 'signin', priority: 'P1', replyBy: { day: { year: 2026, month: 12, day: 9 }, time: '14:30' }, minutesLeft: 125, link: 'https://portal.example.test/operator/support/abc', incidentProcedure: null },
  'support-nudge': { stage: 'due_soon', category: 'security', priority: 'P1', replyBy: { day: { year: 2026, month: 12, day: 9 }, time: '14:30' }, minutesLeft: 40, link: 'https://portal.example.test/operator/support/abc', incidentProcedure: 'docs/operations/incident-procedure.md' },
  'support-digest': { waiting: 7, late: 2, p1: 1, link: 'https://portal.example.test/operator/support' },
  'support-weekly': { from: { year: 2026, month: 12, day: 1 }, to: { year: 2026, month: 12, day: 7 }, last: { opened: 12, withinPromisePercent: 92, p1MedianMinutes: 95, threadsPerCustomer: 0.4, costPerCustomerMinor: 250, outcomes: { product_fix: 2, guide: 4, answer: 6 } }, before: { opened: 9, withinPromisePercent: null, p1MedianMinutes: null, threadsPerCustomer: null, costPerCustomerMinor: null, outcomes: { product_fix: 0, guide: 0, answer: 0 } } },
  'support-call-booked': { kind: 'callback', at: { day: { year: 2026, month: 12, day: 15 }, time: '10:00' }, link: 'https://portal.example.test/operator/support/abc' },
  'support-call-reminder': { kind: 'callback', at: { day: { year: 2026, month: 12, day: 15 }, time: '10:00' }, link: 'https://portal.example.test/operator/support/abc' },
  'daily-checkin': { variant: 2, link: 'https://portal.example.test/capture', offLink: 'https://portal.example.test/mail-off#tok_ABC123def' },
  'receipt-email-cap-reached': { used: 50, cap: 50, month: { year: 2026, month: 12 }, until: { year: 2027, month: 1, day: 1 }, plansLink: LINK },
  'receipt-email-no-plan': { plansLink: LINK },
  'invoice-copies-held': { held: 3, until: { year: 2027, month: 1, day: 1 }, plansLink: LINK },
  'upgrade-confirmed': { address: 'receipts@mtb3a.cloud' },
  'receipt-email-gmail-confirm': { email: 'office@studio.example', link: LINK },
  // MUT-1356: a card trial's reminders and its first charge (ADR-528).
  'card-trial-7-days': { plan: 'solo', interval: 'month', price: 2900, currency: 'ILS', endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', manageLink: 'https://portal.example.test/?billing=true' },
  'card-trial-3-days': { plan: 'solo', interval: 'month', price: 2900, currency: 'ILS', endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', manageLink: 'https://portal.example.test/?billing=true' },
  'card-trial-last-day': { plan: 'solo', interval: 'month', price: 2900, currency: 'ILS', endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', manageLink: 'https://portal.example.test/?billing=true' },
  'earlier-setup': { link: LINK, validDays: 7 },
  'earlier-welcome': { featureLink: 'https://portal.example.test/help/scan-a-receipt', receipts: { address: 'receipts@example.test', guideLink: 'https://portal.example.test/help/receipts-by-email' }, stores: { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=com.example' }, offLink: 'https://portal.example.test/mail-off?mail=product-news#tok_ABC123def' },
  'card-trial-charged': { plan: 'solo', amount: 3393, currency: 'ILS', chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', nextDate: { year: 2027, month: 1, day: 22 }, manageLink: 'https://portal.example.test/?billing=true', invoiceLink: 'https://invoice.stripe.com/i/acct_1/test_inv' },
  'review-open': { count: 3, titles: ['פיקדון שמוחזר', 'שיק שחזר', 'מספר הקצאה'], more: 0, link: 'https://portal.example.test/client-books/reviews?item=0b9f6d4e-1c2a-4f3b-9d8e-7a6b5c4d3e21&via=email', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  'issued-document': { businessName: 'קפה נור', docType: 'TAX_INVOICE', documentNumber: '1042', link: LINK, validDays: 30 },
  'accountant-message': { accountantName: 'Hadi Khatib', lines: ['שלום סאמר,', 'נא לשלוח את הקבלות של התקופה.'], link: LINK, offLink: LINK },
  'document-inquiry': { senderName: 'Khoury Accounting', record: { kind: 'expense', date: '2026-12-12', party: 'Delek', number: null, hasFile: false }, reasons: ['missing_receipt'], link: LINK, offLink: LINK },
  'client-message': { profileName: 'Sader Studio', link: LINK, offLink: LINK },
  'tax-details-reminder': { bookkeeperName: 'Rana Haddad', profileName: 'Sader Studio', fields: ['businessType', 'companyNumber'], link: LINK, offLink: LINK },
  'office-write-notice': { link: LINK, offLink: LINK },
  'tax-identity-changed': { accountantName: 'Hadi Khatib', profileName: 'Sader Studio', fields: ['incomeTaxTrack', 'withholdingFileNumber'], link: LINK, offLink: LINK },
};

describe.each(TEMPLATE_IDS)('Hebrew template %s', (id) => {
  const vars = SAMPLE[id] as never;
  const mail = renderMail(id, 'he', vars, FRAME);

  it('is Hebrew, in subject, text and html', () => {
    expect(mail.subject).toMatch(HEBREW);
    expect(mail.text).toMatch(HEBREW);
    expect(mail.subject).not.toBe(renderMail(id, 'en', vars, FRAME).subject);
    expect(mail.subject).not.toBe(renderMail(id, 'ar', vars, FRAME).subject);
  });

  it('is right to left with a Hebrew font stack', () => {
    expect(mail.html).toContain('<html lang="he" dir="rtl">');
    // The system's own fonts, which all show Hebrew; 'Arial Hebrew' by name would bring old-style digits.
    expect(mail.html).toContain("font-family:-apple-system,'Segoe UI',Tahoma,Arial,sans-serif");
    expect(mail.html).not.toContain('Arial Hebrew');
    expect(mail.html).toContain(`text-align:right`);
  });

  it('names the product in Latin letters and never addresses a person as a pronoun', () => {
    expect(BRAND_NAME.he).toBe('MTB3A');
    expect(mail.text).toContain(WORDS.he.signature('MTB3A'));
    expect(mail.text).not.toMatch(PRONOUN);
  });

  it('has no empty Hebrew heading, intro or action label', () => {
    const body = (COPY[id] as Record<'he', (v: never) => { headline?: string; intro: unknown[][]; action?: { label: string } }>).he(vars);
    // A headline-only mail (owner-invite-accepted: the headline says it all) has an empty intro by design.
    if (body.headline === undefined) expect(body.intro.length).toBeGreaterThan(0);
    for (const paragraph of body.intro) expect(paragraph.length).toBeGreaterThan(0);
    if (body.headline !== undefined) expect(body.headline).toMatch(HEBREW);
    if (body.action) expect(body.action.label).toMatch(HEBREW);
  });
});

describe('Hebrew art', () => {
  it.each(Object.keys(LOOK) as CustomerTemplateId[])('%s names both pictures in Hebrew and mirrors art that has a direction', (id) => {
    const { header, chip } = artFor(LOOK[id], 'he');
    expect(header.alt).toMatch(HEBREW);
    expect(chip.alt).toMatch(HEBREW);
    expect(header.file).toBe(artFor(LOOK[id], 'ar').header.file);
  });
});

describe('Hebrew dates and counts', () => {
  it('writes the day as he-IL does, with Western digits', () => {
    expect(mailDay({ year: 2026, month: 11, day: 23 }, 'he')).toBe('23 בנובמבר 2026');
    const mail = renderMail('account-closing', 'he', SAMPLE['account-closing'], FRAME);
    expect(mail.subject).toContain('23 בנובמבר 2026');
    expect(mail.text).toContain('23 בנובמבר 2026');
  });

  it('counts hours, days and minutes as Hebrew nouns', () => {
    const hours = (n: number) => renderMail('reset-password', 'he', { link: LINK, validHours: n }).text;
    expect(hours(1)).toContain('שעה אחת');
    expect(hours(2)).toContain('שעתיים');
    expect(hours(5)).toContain('5 שעות');
    const days = (n: number) => renderMail('trial-ending-soon', 'he', { daysLeft: n, subscribeLink: SUBSCRIBE }).subject;
    expect(days(1)).toContain('יום אחד');
    expect(days(2)).toContain('יומיים');
    expect(days(3)).toContain('3 ימים');
    const minutes = (n: number) => renderMail('sign-in-code', 'he', { code: '123456', validMinutes: n }).text;
    expect(minutes(1)).toContain('דקה אחת');
    expect(minutes(2)).toContain('שתי דקות');
    expect(minutes(10)).toContain('10 דקות');
  });
});

describe('Hebrew monthly summary and finish-signup (MUT-685 AC6)', () => {
  it('keeps the shekel amount left to right inside the Hebrew line', () => {
    const mail = renderMail('monthly-summary', 'he', SAMPLE['monthly-summary'], FRAME);
    expect(mail.text).toContain('⁨₪12,400⁩');
    expect(mail.text).toContain('נובמבר 2026');
    expect(mail.html).toContain('dir="rtl"');
  });

  it('says באיחור for the late total, and that nothing is late (MUT-2581)', () => {
    const vars = SAMPLE['monthly-summary'] as TemplateVars['monthly-summary'];
    const mail = renderMail('monthly-summary', 'he', vars, FRAME);
    const none = renderMail('monthly-summary', 'he', { ...vars, profiles: [{ ...vars.profiles[0]!, overdue: [], overdueCount: 0 }] }, FRAME);
    expect(readable(mail.text)).toContain('באיחור: ₪1,100 (3 רשומות)');
    expect(readable(none.text)).toContain('באיחור: אין חוב באיחור');
  });

  it('names the sender in a Hebrew promotional mail and leaves the advertisement label out of its subject (MUT-2050)', () => {
    const mail = renderMail('comeback-offer', 'he', SAMPLE['comeback-offer'], FRAME);
    expect(mail.subject).not.toContain('פרסומת');
    expect(mail.text).toContain(SENDER_LINE);
    expect(mail.text).not.toContain('Narabnd');
  });
});
