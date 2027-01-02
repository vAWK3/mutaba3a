import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { Writable } from 'node:stream';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { createMailer, MAIL_CAP_REACHED, MAIL_LOG_UNAVAILABLE, MAIL_PROVIDER_FAILED, MAIL_PROVIDER_RATE_LIMITED, type MailerOptions } from '../mailer.js';
import { MailTransportError, TEMPLATE_IDS, UNOWNED_DOMAINS, type MailTransport, type OutgoingMail } from '../ports.js';
import { MemoryMailTransport } from '../transports/memory.js';
import { NOOP_TRANSPORT } from '../transports/noop.js';
import { hrefsOf } from '../../test/mail-html.js';

/**
 * MUT-359 A1 and A4 through the memory transport: every template in both languages goes out and reads back; a
 * suppressed or unowned address gets nothing; the global cap refuses the 501st mail in 24 h and logs `error`; one
 * recipient can't take the cap; security mail keeps its reserve; a key never sends twice.
 */
function capture() {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      for (const line of String(chunk).split('\n').filter(Boolean)) lines.push(JSON.parse(line) as Record<string, unknown>);
      done();
    },
  });
  return { logger: pino({ level: 'debug' }, stream), lines };
}

function harness(overrides: Partial<MailerOptions> = {}) {
  const store = new MemoryLedgerStore();
  const clock = { now: new Date('2026-10-23T09:00:00Z') };
  const transport = new MemoryMailTransport(() => clock.now);
  const { logger, lines } = capture();
  const mailer = createMailer({
    transport,
    store,
    logger,
    now: () => clock.now,
    fromAddress: 'no-reply@mail.example.test',
    replyTo: 'help@example.test',
    limits: { daily: 500, securityReserve: 50, perRecipient: 10 },
    ...overrides,
  });
  return { store, clock, transport, mailer, lines };
}

const LINK = 'https://portal.example.test/setup#tok';
const PILOT_END_VARS = {
  role: 'creator' as const,
  managerName: null,
  plan: 'business' as const,
  endsOn: { year: 2027, month: 2, day: 28 },
  graceEndsOn: { year: 2027, month: 3, day: 7 },
  starterOn: { year: 2027, month: 3, day: 8 },
  recap: { transactions: 137, allocationNumbers: 41, minutesSaved: 1100 },
  offer: { percentOff: 50, endsOn: { year: 2027, month: 2, day: 28 } },
  link: 'https://portal.example.test/?billing=true&pilot_mail=d7',
  offLink: 'https://portal.example.test/mail-off?mail=pilot-end#tok',
};
const vars = {
  'pilot-end-d30': PILOT_END_VARS,
  'pilot-end-d14': PILOT_END_VARS,
  'pilot-end-d7': PILOT_END_VARS,
  'pilot-end-d1': PILOT_END_VARS,
  'pilot-end-end': PILOT_END_VARS,
  'pilot-end-grace-over': PILOT_END_VARS,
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
  'finish-signup': { link: LINK, validHours: 24 },
  'account-exists': { signInLink: 'https://portal.example.test/', recoverLink: 'https://portal.example.test/recover' },
  'reset-password': { link: LINK, validHours: 1 },
  'finish-setup': { link: LINK, validHours: 72 },
  'password-changed': { first: false, signInLink: 'https://portal.example.test/' },
  'account-under-review': {},
  'account-ready': { signInLink: 'https://portal.example.test/' },
  welcome: { variant: 'signup', steps: { client: 'https://portal.example.test/start/client?from=welcome', income: 'https://portal.example.test/start/income?from=welcome', owed: 'https://portal.example.test/start/owed?from=welcome' }, stores: { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=x' } },
  'account-declined': { supportAddress: 'help@example.test' },
  'review-digest': { pending: 2, command: 'npm run signups:review', reviewLink: null },
  'trial-ending-soon': { daysLeft: 3, subscribeLink: 'https://portal.example.test/?billing=true&step=subscribe' },
  'trial-ended': { subscribeLink: 'https://portal.example.test/?billing=true&step=subscribe', exportLink: 'https://portal.example.test/?yourData=true' },
  'trial-locking-soon': { daysLeft: 1, subscribeLink: 'https://portal.example.test/?billing=true&step=subscribe', exportLink: 'https://portal.example.test/?yourData=true' },
  'account-closing': { deleteOn: { year: 2026, month: 11, day: 23 }, signInLink: 'https://portal.example.test/sign-in' },
  'coowner-coverage-ending': { profileName: 'Sader Studio', endsOn: { year: 2026, month: 12, day: 31 }, signInLink: 'https://portal.example.test/sign-in' },
  'passkey-added': { passkeyName: 'iCloud Keychain', signInLink: 'https://portal.example.test/' },
  'offer-renewing-soon': { renewsOn: { year: 2027, month: 11, day: 12 }, listAmount: 29000, currency: 'ILS', manageLink: 'https://portal.example.test/?billing=true' },
  'card-failed': { updateLink: 'https://portal.example.test/?billing=true' },
  'card-failed-reminder': { daysLeft: 6, readOnlyAfter: false, updateLink: 'https://portal.example.test/?billing=true' },
  'product-news': { month: { year: 2026, month: 12 }, subject: 'Receipts now read themselves', headline: 'This month', paragraphs: [['Scan a receipt and the amount, date and shop fill in.'], ['\u2022 Plans: ', { ltr: 'https://example.test/news' }]], offLink: 'https://portal.example.test/mail-off?mail=product-news#tok' },
  'weekly-guide': { guideId: 'receipts-by-email', link: 'https://portal.example.test/?guide=receipts-by-email', offLink: 'https://portal.example.test/mail-off?mail=weekly-guide#tok_ABC123def' },
  'comeback-offer': { stage: 'day-30', firstMonth: 900, listMonth: 2900, firstYear: 27000, listYear: 29000, currency: 'ILS', subscribeLink: 'https://portal.example.test/?billing=true&step=subscribe', offLink: 'https://portal.example.test/mail-off?mail=offers#tok' },
  'tax-authority-reconnect': { stage: 'soon', daysLeft: 6, profileName: 'Sader Studio', link: 'https://portal.example.test/p/sample-profile/you/invoicing' },
  'form101-decision': { employerName: 'Studio Haddad', taxYear: 2027, decision: 'accepted' },
  'plan-change-scheduled': { plan: 'solo', changesOn: { year: 2026, month: 12, day: 15 }, manageLink: 'https://portal.example.test/?billing=true' },
  'accountant-invite': { ownerName: 'Basel Sader', profileName: 'Sader Studio', link: 'https://portal.example.test/accountant-invite#tok_ABC123def', expiresOn: { year: 2026, month: 11, day: 20 } },
  'firm-invite': { inviterName: 'Rana Saleh', firmName: 'Saleh & Co', link: 'https://portal.example.test/firm-invite#tok_ABC123def' },
  'owner-invite': { inviterName: 'Basel Sader', profileName: 'Sader Studio', link: 'https://portal.example.test/owner-invite#tok_ABC123def', expiresOn: { year: 2026, month: 12, day: 17 } },
  'owner-invite-accepted': { name: 'Lina Haddad', profileName: 'Sader Studio', link: 'https://portal.example.test/p/0b6f1d2e-0000-4000-8000-000000000001' },
  'owner-handover': { name: 'Basel Sader', profileName: 'Sader Studio', link: 'https://portal.example.test/owner-invite#tok_ABC123def', expiresOn: { year: 2026, month: 12, day: 17 } },
  'owner-handed-over': { name: 'Lina Haddad', profileName: 'Sader Studio', link: 'https://portal.example.test/p/0b6f1d2e-0000-4000-8000-000000000001' },
  'customer-setup': { accountantName: 'Hadi Khatib', businessName: 'Café Nour', link: 'https://portal.example.test/setup#tok_ABC123def', validDays: 14 },
  'customer-setup-cancelled': { accountantName: 'Hadi Khatib', businessName: 'Café Nour' },
  'period-ready': { profileName: 'Sader Studio', period: { kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10 }, expenses: 41, withReceipt: 38, link: 'https://portal.example.test/client-books/x?from=2026-09&to=2026-10', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#t' },
  'receipts-requested': { accountantName: 'Sami Haddad', profileName: 'Sader Studio', period: { kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10 }, count: 3, note: null, link: 'https://portal.example.test/p/x/expenses/receipts', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#t' },
  'accountant-request': { officeName: 'Haddad & Co', link: 'https://portal.example.test/p/x?request=req_1', expiresOn: { year: 2026, month: 11, day: 20 }, newAccount: false },
  'quote-accepted': { quoteNumber: 'QT-0012', acceptedName: 'Rana Khoury', profileName: 'Sader Studio', link: 'https://portal.example.test/p/x/documents', offLink: 'https://portal.example.test/mail-off?mail=document-notices#t' },
  'quote-changes-asked': { quoteNumber: 'QT-0012', profileName: 'Sader Studio', link: 'https://portal.example.test/p/x/documents', offLink: 'https://portal.example.test/mail-off?mail=document-notices#t' },
  'accountant-accepted': { accountantName: 'Sami Haddad', profileName: 'Sader Studio', link: 'https://portal.example.test/p/x/you/sharing', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#t' },
  'accountant-unclaimed-digest': { waiting: 7, removingSoon: 2, deskLink: 'https://portal.example.test/client-books', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  'vat-period-client': { businessName: 'Café Nour', period: { kind: 'MONTHLY', year: 2026, firstMonth: 10, lastMonth: 10 }, dueOn: null, link: 'https://portal.example.test/sign-in', reminder: true, offLink: 'https://portal.example.test/mail-off?mail=period-notices#tok_ABC123def' },
  'vat-period-accountant-digest': { ended: 4, deskLink: 'https://portal.example.test/client-books', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok_ABC123def' },
  'receipt-sender-verify': { ownerName: 'Dana', email: 'dana@studio.example', profileName: 'Sader Studio', link: 'https://portal.example.test/verify-sender#tok', hours: 72 },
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
  'tax-details-reminder': { bookkeeperName: 'Rana Haddad', profileName: 'Sader Studio', fields: ['businessType', 'companyNumber'], link: 'https://portal.example.test/p/x?editProfile=x', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok' },
  'office-write-notice': { link: 'https://portal.example.test/p/x/profiles/x/accountant', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok' },
  'tax-identity-changed': { accountantName: 'Hadi Khatib', profileName: 'Sader Studio', fields: ['incomeTaxTrack', 'withholdingFileNumber'], link: 'https://portal.example.test/p/x?editProfile=x', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#tok' },
  'daily-checkin': { variant: 2, link: 'https://portal.example.test/capture', offLink: 'https://portal.example.test/mail-off#tok_ABC123def' },
  // MUT-618: a sign-in code, typed, never a link.
  'sign-in-code': { code: '482913', validMinutes: 10 },
  'two-factor-code': { code: '482913', validMinutes: 10 },
  'two-factor-changed': { change: 'enabled', method: 'totp', signInLink: 'https://portal.example.test/' },
  'security-alert': { kind: 'new_device', device: 'Safari · macOS', profileName: null, link: 'https://portal.example.test/recover' },
  // MUT-535: one profile, no yearly line.
  'monthly-summary': {
    month: { year: 2026, month: 11 },
    asOf: { year: 2026, month: 12, day: 1 },
    profiles: [{ name: 'Sader Studio', link: 'https://portal.example.test/p/p1', cameIn: [{ currency: 'ILS', amount: '400.00' }], owed: [], overdue: [], overdueCount: 0 }],
    yearly: null,
    offLink: 'https://portal.example.test/mail-off#tok_ABC123def',
  },
} as const;
let seq = 0;
const signup = (to: string) => ({ to, template: 'finish-signup' as const, locale: 'en' as const, vars: vars['finish-signup'], idempotencyKey: `signup-${++seq}` });

describe('mailer (memory transport)', () => {
  it('sends every template in English and Arabic and reads each back from the outbox', async () => {
    const h = harness();
    for (const template of TEMPLATE_IDS) {
      for (const locale of ['en', 'ar'] as const) {
        const result = await h.mailer.send({ to: `Rana+${template}@Studio.Example`, template, locale, vars: vars[template] as never, idempotencyKey: `${template}-${locale}` });
        expect(result.status).toBe('sent');
      }
    }
    const outbox = h.transport.list();
    expect(outbox).toHaveLength(TEMPLATE_IDS.length * 2);
    for (const mail of outbox) {
      expect(mail.to).toBe(mail.to.toLowerCase());
      // A document a business issued comes from the business (MUT-2849); everything else from MTB3A.
      const from = mail.template === 'issued-document' ? `=?UTF-8?B?${Buffer.from(vars['issued-document'].businessName).toString('base64')}?=` : mail.locale === 'ar' ? '=?UTF-8?B?2YXYqtin2KjYudip?=' : '"MTB3A"';
      expect(mail.from).toBe(`${from} <no-reply@mail.example.test>`);
      expect(mail.replyTo).toBe('help@example.test');
      expect(mail.idempotencyKey).toMatch(/^[0-9a-f]{64}$/);
      expect(mail.html).toContain(mail.locale === 'ar' ? 'dir="rtl"' : 'dir="ltr"');
    }
    expect(h.transport.list({ to: 'rana+password-changed@studio.example' })).toHaveLength(2);
  });

  it('MUT-468: draws each mail with the website origin’s Privacy link, on an invitation alone', async () => {
    const invite = (to: string) => ({ to, template: 'owner-invite' as const, locale: 'en' as const, vars: vars['owner-invite'], idempotencyKey: `invite-${++seq}` });
    const h = harness({ websiteOrigin: 'https://site.example.test' });
    await h.mailer.send(invite('Rana@Studio.Example'));
    await h.mailer.send(signup('Rana@Studio.Example'));
    const [first, second] = h.transport.list();
    expect(hrefsOf(first!.html)).toContain('https://site.example.test/privacy?lang=en');
    expect(second!.html).not.toContain('/privacy');
    // Without the origin (development, tests) the mail has no Privacy link.
    const bare = harness();
    await bare.mailer.send(invite('rana@studio.example'));
    expect(bare.transport.list()[0]!.html).not.toContain('/privacy');
  });

  it('never sends the same key twice', async () => {
    const h = harness();
    const input = signup('a@studio.example');
    expect((await h.mailer.send(input)).status).toBe('sent');
    expect(await h.mailer.send(input)).toEqual({ status: 'duplicate' });
    expect(h.transport.list()).toHaveLength(1);
  });

  it('sends nothing to a suppressed address, and spends no cap on it', async () => {
    const h = harness({ limits: { daily: 1, securityReserve: 0, perRecipient: 10 } });
    await h.store.email.suppress({ email: 'gone@studio.example', reason: 'HARD_BOUNCE', eventId: 'msg_1', at: h.clock.now });
    expect(await h.mailer.send(signup('Gone@Studio.Example'))).toEqual({ status: 'suppressed' });
    expect((await h.mailer.send(signup('here@studio.example'))).status).toBe('sent');
  });

  it('refuses an unowned domain and anything that is not one plain address', async () => {
    const h = harness();
    expect(await h.mailer.send(signup(`review@${UNOWNED_DOMAINS[0]}`))).toEqual({ status: 'refused', reason: 'UNOWNED_DOMAIN' });
    expect(await h.mailer.send(signup(`x@eu.${UNOWNED_DOMAINS[0]}`))).toEqual({ status: 'refused', reason: 'UNOWNED_DOMAIN' });
    for (const to of ['a@b.example, c@d.example', 'a@b.example\r\nBcc: c@d.example', 'Rana <a@b.example>', 'not-an-address', '']) {
      expect(await h.mailer.send(signup(to))).toEqual({ status: 'refused', reason: 'INVALID_ADDRESS' });
    }
    expect(h.transport.list()).toHaveLength(0);
  });

  it('refuses the 501st mail in 24 hours, logs error, and counts again a day later', async () => {
    const h = harness({ limits: { daily: 500, securityReserve: 0, perRecipient: 10_000 } });
    for (let i = 0; i < 500; i++) expect((await h.mailer.send(signup(`p${i}@studio.example`))).status).toBe('sent');
    expect(await h.mailer.send(signup('p500@studio.example'))).toEqual({ status: 'capped', scope: 'global' });
    const capLog = h.lines.find((l) => l.msg === MAIL_CAP_REACHED);
    expect(capLog?.level).toBe(50);
    expect(capLog).toMatchObject({ scope: 'global', cap: 500, daily: 500, template: 'finish-signup' });
    expect(JSON.stringify(h.lines)).not.toContain('p500@studio.example');

    h.clock.now = new Date(h.clock.now.getTime() + 24 * 3_600_000 + 1);
    expect((await h.mailer.send(signup('p501@studio.example'))).status).toBe('sent');
  });

  it('keeps the reserve for recovery mail: a reset still goes out when signups have used their share', async () => {
    const h = harness({ limits: { daily: 10, securityReserve: 2, perRecipient: 100 } });
    for (let i = 0; i < 8; i++) expect((await h.mailer.send(signup(`s${i}@studio.example`))).status).toBe('sent');
    expect(await h.mailer.send(signup('s8@studio.example'))).toEqual({ status: 'capped', scope: 'global' });
    const reset = (n: number) => ({ to: `r${n}@studio.example`, template: 'reset-password' as const, locale: 'ar' as const, vars: vars['reset-password'], idempotencyKey: `reset-${n}` });
    expect((await h.mailer.send(reset(1))).status).toBe('sent');
    expect((await h.mailer.send(reset(2))).status).toBe('sent');
    expect(await h.mailer.send(reset(3))).toEqual({ status: 'capped', scope: 'global' });
  });

  it('caps one recipient at the per-recipient limit and logs a warning, not an error', async () => {
    const h = harness({ limits: { daily: 500, securityReserve: 0, perRecipient: 3 } });
    for (let i = 0; i < 3; i++) expect((await h.mailer.send(signup('target@studio.example'))).status).toBe('sent');
    expect(await h.mailer.send(signup('TARGET@studio.example'))).toEqual({ status: 'capped', scope: 'recipient' });
    expect((await h.mailer.send(signup('other@studio.example'))).status).toBe('sent');
    expect(h.lines.find((l) => l.msg === MAIL_CAP_REACHED && l.scope === 'recipient')?.level).toBe(40);
  });

  it('reports a provider failure, logs it, and lets the same key send again', async () => {
    let fail: MailTransportError | null = new MailTransportError('unavailable', 'Resend answered 503', 503);
    const inner = new MemoryMailTransport();
    const flaky: MailTransport = { kind: 'resend', deliver: async (m: OutgoingMail) => { if (fail) throw fail; return inner.deliver(m); } };
    const h = harness({ transport: flaky });
    const input = signup('a@studio.example');
    expect(await h.mailer.send(input)).toEqual({ status: 'failed', reason: 'unavailable' });
    expect(h.lines.find((l) => l.msg === MAIL_PROVIDER_FAILED)?.level).toBe(50);
    fail = null;
    expect((await h.mailer.send(input)).status).toBe('sent');
  });

  it('MUT-865: a rejected send is final for its key (any template); a refused account key is not', async () => {
    let calls = 0;
    let fail = new MailTransportError('rejected', 'Resend answered 422', 422);
    const refusing: MailTransport = { kind: 'resend', deliver: async () => { calls++; throw fail; } };
    const h = harness({ transport: refusing });
    const input = signup('a@studio.example');
    expect(await h.mailer.send(input)).toEqual({ status: 'failed', reason: 'rejected' });
    expect(await h.mailer.send(input)).toEqual({ status: 'duplicate' });
    expect(calls).toBe(1);
    fail = new MailTransportError('rejected', 'Resend answered 403', 403);
    const other = signup('b@studio.example');
    await h.mailer.send(other);
    expect((await h.mailer.send(other)).status).toBe('failed');
    expect(calls).toBe(3);
  });

  it('logs a Resend rate limit apart from an outage', async () => {
    const limited: MailTransport = { kind: 'resend', deliver: async () => { throw new MailTransportError('rate_limited', 'Resend answered 429', 429); } };
    const h = harness({ transport: limited });
    expect(await h.mailer.send(signup('a@studio.example'))).toEqual({ status: 'failed', reason: 'rate_limited' });
    expect(h.lines.find((l) => l.msg === MAIL_PROVIDER_RATE_LIMITED)?.level).toBe(50);
  });

  it('treats an unexpected transport error as an unavailable provider', async () => {
    const broken: MailTransport = { kind: 'resend', deliver: async () => { throw new Error('boom'); } };
    const h = harness({ transport: broken });
    expect(await h.mailer.send(signup('a@studio.example'))).toEqual({ status: 'failed', reason: 'unavailable' });
  });

  it('with no mailer configured, sends nothing and warns once', async () => {
    const h = harness({ transport: NOOP_TRANSPORT });
    expect(h.mailer.kind).toBe('noop');
    expect(await h.mailer.send(signup('a@studio.example'))).toEqual({ status: 'disabled' });
    expect(await h.mailer.send(signup('b@studio.example'))).toEqual({ status: 'disabled' });
    expect(h.lines.filter((l) => l.level === 40)).toHaveLength(1);
  });

  it('throws on a caller bug (a link that is not http)', async () => {
    const h = harness();
    await expect(h.mailer.send({ ...signup('a@studio.example'), vars: { link: 'javascript:alert(1)', validHours: 24 } })).rejects.toThrow(/link/);
  });
  it('with the production default reserve, stops other mail at the cap less the reserve and logs that limit', async () => {
    const h = harness({ limits: { daily: 500, securityReserve: 50, perRecipient: 10_000 } });
    for (let i = 0; i < 450; i++) expect((await h.mailer.send(signup(`d${i}@studio.example`))).status).toBe('sent');
    expect(await h.mailer.send(signup('d450@studio.example'))).toEqual({ status: 'capped', scope: 'global' });
    expect(h.lines.find((l) => l.msg === MAIL_CAP_REACHED)).toMatchObject({ cap: 450, daily: 500, reserve: 50, recovery: false });
  });

  it('gives the password notice no reserve, but keeps it outside the per-recipient cap', async () => {
    const h = harness({ limits: { daily: 10, securityReserve: 2, perRecipient: 2 } });
    const notice = (n: number) => ({ to: 'owner@studio.example', template: 'password-changed' as const, locale: 'en' as const, vars: vars['password-changed'], idempotencyKey: `notice-${n}` });
    // Others used up the address's own allowance (e.g. signup or recovery requests for it): the notice still goes.
    for (let i = 0; i < 2; i++) expect((await h.mailer.send(signup('owner@studio.example'))).status).toBe('sent');
    expect(await h.mailer.send(signup('owner@studio.example'))).toEqual({ status: 'capped', scope: 'recipient' });
    for (let i = 0; i < 6; i++) expect((await h.mailer.send(notice(i))).status).toBe('sent');
    // 8 sent: the notice stops at the cap less the reserve, which stays for recovery.
    expect(await h.mailer.send(notice(6))).toEqual({ status: 'capped', scope: 'global' });
    expect((await h.mailer.send({ to: 'r@studio.example', template: 'reset-password', locale: 'en', vars: vars['reset-password'], idempotencyKey: 'reset-x' })).status).toBe('sent');
  });

  it('serializes claims, so concurrent sends to one address never pass its cap', async () => {
    const h = harness({ limits: { daily: 500, securityReserve: 0, perRecipient: 2 } });
    // A store that reads the count, yields, then writes, as the Prisma store does across its awaits.
    const claimed: string[] = [];
    h.store.email.claimDelivery = async (input) => {
      const count = claimed.filter((r) => r === input.recipientDigest).length;
      await new Promise((r) => setTimeout(r, 5));
      if (input.limit.perRecipient !== null && count >= input.limit.perRecipient) return { status: 'capped', scope: 'recipient' };
      claimed.push(input.recipientDigest);
      return { status: 'claimed', id: `c${claimed.length}` };
    };
    const results = await Promise.all(Array.from({ length: 6 }, () => h.mailer.send(signup('burst@studio.example'))));
    expect(results.filter((r) => r.status === 'sent')).toHaveLength(2);
    expect(results.filter((r) => r.status === 'capped')).toHaveLength(4);
  });

  it('reports a delivered mail as sent even when the send log can’t record it', async () => {
    const h = harness();
    h.store.email.finishDelivery = async () => { throw new Error('connection pool timeout'); };
    expect((await h.mailer.send(signup('a@studio.example'))).status).toBe('sent');
    expect(h.lines.find((l) => l.msg === MAIL_PROVIDER_FAILED)).toBeUndefined();
    expect(h.lines.find((l) => l.msg === MAIL_LOG_UNAVAILABLE)?.level).toBe(50);
  });

  it('answers failed, never throws, when the send log is down, and sends nothing', async () => {
    const h = harness();
    h.store.email.isSuppressed = async () => { throw new Error('database is down'); };
    expect(await h.mailer.send(signup('a@studio.example'))).toEqual({ status: 'failed', reason: 'unavailable' });
    expect(h.transport.list()).toHaveLength(0);
    expect(h.lines.find((l) => l.msg === MAIL_LOG_UNAVAILABLE)?.level).toBe(50);
  });

  it('keeps counting a timed-out send, which Resend may still have accepted', async () => {
    let calls = 0;
    const slow: MailTransport = { kind: 'resend', deliver: async () => { calls++; throw new MailTransportError('timeout', 'Resend did not answer within 5000 ms'); } };
    const h = harness({ transport: slow, limits: { daily: 1, securityReserve: 0, perRecipient: 10 } });
    expect(await h.mailer.send(signup('a@studio.example'))).toEqual({ status: 'failed', reason: 'timeout' });
    expect(await h.mailer.send(signup('b@studio.example'))).toEqual({ status: 'capped', scope: 'global' });
    expect(calls).toBe(1);
  });
});
