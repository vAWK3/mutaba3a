import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isPlainAddress, isUnownedDomain, TEMPLATE_IDS, type MailTemplateId, type PilotEndMailVars, type TemplateVars } from '../email/ports.js';
import { BRAND_NAME, renderMail } from '../email/templates/index.js';
import { MAIL_ART_PATH } from '../email/templates/look.js';
import { createResendTransport } from '../email/transports/resend.js';
import type { UserLocale } from '../repositories/ports.js';

/**
 * MUT-468: every mail in both languages, for review and for the client checks.
 *
 *   npm --prefix server run mail:preview
 *       Writes server/.mail-preview/: <id>.<locale>.html (pictures on, loaded from src/hosted/public<MAIL_ART_PATH>
 *       by relative path), <id>.<locale>.no-images.html, and index.html listing them. Open index.html in a browser.
 *   npm --prefix server run mail:preview -- --send <address> --yes
 *       Sends each mail, both languages, through Resend to one inbox (Gmail, Apple Mail, Outlook checks). Without
 *       --yes it only says how many mails it would send, from which address, to whom. Needs
 *       RESEND_API_KEY, MAIL_FROM_ADDRESS and PORTAL_ORIGIN (a portal that already serves this branch's MAIL_ART_PATH: art in a
 *       new folder shows broken until it is released); WEBSITE_ORIGIN
 *       optional. scripts/mail-preview.sh fills them from Secret Manager and config/hosts.json when unset.
 *       Bypasses the mailer's log and caps: it is an operator tool, one address, sample values only.
 */
const LOCALES: readonly UserLocale[] = ['ar', 'en', 'he'];
const SAMPLE_LINK = 'https://app.example.com/setup#sample-token';
const SAMPLE_SIGN_IN = 'https://app.example.com/sign-in';
const SAMPLE_PORTAL = 'https://app.example.com';
const PILOT_END_SAMPLE = (overrides: Partial<PilotEndMailVars> = {}): PilotEndMailVars => ({
  role: 'creator',
  managerName: null,
  plan: 'business',
  endsOn: { year: 2027, month: 2, day: 28 },
  graceEndsOn: { year: 2027, month: 3, day: 7 },
  starterOn: { year: 2027, month: 3, day: 8 },
  recap: { transactions: 137, allocationNumbers: 41, minutesSaved: 1100 },
  offer: { percentOff: 50, endsOn: { year: 2027, month: 2, day: 28 } },
  link: 'https://app.example.com/?billing=true&pilot_mail=d7&step=subscribe',
  offLink: 'https://app.example.com/mail-off?mail=pilot-end#sample',
  ...overrides,
});
export const SAMPLE: { [T in MailTemplateId]: TemplateVars[T] } = {
  'finish-signup': { link: SAMPLE_LINK, validHours: 24 },
  'account-exists': { signInLink: SAMPLE_SIGN_IN, recoverLink: 'https://app.example.com/recover' },
  'reset-password': { link: SAMPLE_LINK, validHours: 1 },
  'finish-setup': { link: SAMPLE_LINK, validHours: 72 },
  'password-changed': { first: false, signInLink: SAMPLE_SIGN_IN },
  'account-under-review': {},
  'account-ready': { signInLink: SAMPLE_SIGN_IN },
  welcome: { variant: 'signup', steps: { client: `${SAMPLE_PORTAL}/start/client?from=welcome`, income: `${SAMPLE_PORTAL}/start/income?from=welcome`, owed: `${SAMPLE_PORTAL}/start/owed?from=welcome` }, stores: { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=com.example' } },
  'earlier-setup': { link: SAMPLE_LINK, validDays: 7 },
  'earlier-welcome': { featureLink: 'https://example.com/help/scan-a-receipt', receipts: { address: 'receipts@example.com', guideLink: 'https://example.com/help/receipts-by-email' }, stores: { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=com.example' }, offLink: 'https://app.example.com/mail-off?mail=product-news#sample-token' },
  'account-declined': { supportAddress: 'help@example.com' },
  'review-digest': { pending: 3, command: 'npm --prefix server run signups:review', reviewLink: 'https://app.example.com/operator/signups' },
  'trial-ending-soon': { daysLeft: 3, subscribeLink: 'https://app.example.com/?billing=true&step=subscribe' },
  'trial-ended': { subscribeLink: 'https://app.example.com/?billing=true&step=subscribe', exportLink: 'https://app.example.com/?yourData=true' },
  'trial-locking-soon': { daysLeft: 2, subscribeLink: 'https://app.example.com/?billing=true&step=subscribe', exportLink: 'https://app.example.com/?yourData=true' },
  'account-closing': { deleteOn: { year: 2026, month: 11, day: 23 }, signInLink: SAMPLE_SIGN_IN },
  'coowner-coverage-ending': { profileName: 'Sader Studio', endsOn: { year: 2026, month: 12, day: 31 }, signInLink: SAMPLE_SIGN_IN },
  'passkey-added': { passkeyName: 'iCloud Keychain', signInLink: SAMPLE_SIGN_IN },
  'offer-renewing-soon': { renewsOn: { year: 2027, month: 11, day: 12 }, listAmount: 29000, currency: 'ILS', manageLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/?billing=true` },
  'card-failed': { updateLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/?billing=true` },
  'product-news': { month: { year: 2026, month: 12 }, subject: 'Receipts now read themselves', headline: 'This month', paragraphs: [['Scan a receipt and the amount, date and shop fill in.'], ['\u2022 Plans: ', { ltr: 'https://example.test/news' }]], offLink: 'https://app.example.com/mail-off?mail=product-news#sample-token' },
  'weekly-guide': { guideId: 'receipts-by-email', link: `${SAMPLE_PORTAL}/?guide=receipts-by-email`, offLink: `${SAMPLE_PORTAL}/mail-off?mail=weekly-guide#sample-token` },
  'comeback-offer': { stage: 'day-90', firstMonth: 900, listMonth: 2900, firstYear: 27000, listYear: 29000, currency: 'ILS', subscribeLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/?billing=true&step=subscribe`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=offers#sample-token` },
  'tax-authority-reconnect': { stage: 'soon', daysLeft: 6, profileName: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample-profile/you/invoicing` },
  'form101-decision': { employerName: 'Studio Haddad', taxYear: 2027, decision: 'accepted' },
  'plan-change-scheduled': { plan: 'solo', changesOn: { year: 2026, month: 12, day: 15 }, manageLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/?billing=true` },
  'accountant-invite': { ownerName: 'Basel Sader', profileName: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/accountant-invite#sample-token`, expiresOn: { year: 2026, month: 11, day: 20 } },
  'firm-invite': { inviterName: 'Rana Saleh', firmName: 'Saleh & Co', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/firm-invite#sample-token` },
  'owner-invite': { inviterName: 'Basel Sader', profileName: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/owner-invite#sample-token`, expiresOn: { year: 2026, month: 12, day: 17 } },
  'owner-invite-accepted': { name: 'Lina Haddad', profileName: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample-profile` },
  'owner-handover': { name: 'Basel Sader', profileName: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/owner-invite#sample-token`, expiresOn: { year: 2026, month: 12, day: 17 } },
  'owner-handed-over': { name: 'Lina Haddad', profileName: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample-profile` },
  'customer-setup': { accountantName: 'Hadi Khatib', businessName: 'Café Nour', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/setup#sample-token`, validDays: 14 },
  'customer-setup-cancelled': { accountantName: 'Hadi Khatib', businessName: 'Café Nour' },
  'period-ready': { profileName: 'Sader Studio', period: { kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10 }, expenses: 41, withReceipt: 38, link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/client-books/sample?from=2026-09&to=2026-10`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=accountant-notices#sample` },
  'receipts-requested': { accountantName: 'Sami Haddad', profileName: 'Sader Studio', period: { kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10 }, count: 3, note: 'Receipts for the printer and the trip', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample/expenses/receipts`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=accountant-notices#sample` },
  'accountant-request': { officeName: 'Haddad & Co', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample?request=sample`, expiresOn: { year: 2026, month: 11, day: 20 }, newAccount: false },
  'quote-accepted': { quoteNumber: 'QT-0012', acceptedName: 'Rana Khoury', profileName: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample/documents/issued/sample`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=document-notices#sample` },
  'quote-changes-asked': { quoteNumber: 'QT-0012', profileName: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample/documents/issued/sample`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=document-notices#sample` },
  'accountant-accepted': { accountantName: 'Sami Haddad', profileName: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample/profiles/sample/accountant`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=accountant-notices#sample` },
  'accountant-unclaimed-digest': { waiting: 7, removingSoon: 2, deskLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/client-books`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=accountant-notices#sample` },
  'vat-period-client': { businessName: 'Café Nour', period: { kind: 'BIMONTHLY', year: 2026, firstMonth: 9, lastMonth: 10 }, dueOn: { year: 2026, month: 11, day: 15 }, link: SAMPLE_SIGN_IN, reminder: false, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=period-notices#sample` },
  'vat-period-accountant-digest': { ended: 4, deskLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/client-books`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=accountant-notices#sample` },
  'receipt-sender-verify': { ownerName: 'Basel Sader', email: 'basel@studio.example', profileName: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/verify-sender#t=sample`, hours: 72 },
  'pilot-end-d30': PILOT_END_SAMPLE({ offer: null }),
  'pilot-end-d14': PILOT_END_SAMPLE({ offer: null }),
  'pilot-end-d7': PILOT_END_SAMPLE(),
  'pilot-end-d1': PILOT_END_SAMPLE(),
  'pilot-end-end': PILOT_END_SAMPLE(),
  'pilot-end-grace-over': PILOT_END_SAMPLE({ offer: null }),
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
  'review-open': { count: 3, titles: ['Refundable deposit: income date', 'Bounced cheque: which date counts'], more: 1, link: 'https://portal.example.test/client-books/reviews?item=abc', offLink: 'https://portal.example.test/mail-off?mail=accountant-notices#sample' },
  'support-call-reminder': { kind: 'callback', at: { day: { year: 2026, month: 12, day: 15 }, time: '10:00' }, link: 'https://portal.example.test/operator/support/abc' },
  'daily-checkin': { variant: 1, link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/capture`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off#tok` },
  'receipt-email-cap-reached': { used: 50, cap: 50, month: { year: 2026, month: 12 }, until: { year: 2027, month: 1, day: 1 }, plansLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/plans` },
  'upgrade-confirmed': { address: 'receipts@mtb3a.cloud' },
  'invoice-copies-held': { held: 3, until: { year: 2027, month: 1, day: 1 }, plansLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/plans` },
  'receipt-email-no-plan': { plansLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/plans` },
  'receipt-email-gmail-confirm': { email: 'office@studio.example', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/expenses/receipts` },
  // MUT-1356: a card trial's reminders and its first charge (ADR-528).
  'card-trial-7-days': { plan: 'solo', interval: 'month', price: 2900, currency: 'ILS', endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', manageLink: 'https://portal.example.test/?billing=true' },
  'card-trial-3-days': { plan: 'solo', interval: 'month', price: 2900, currency: 'ILS', endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', manageLink: 'https://portal.example.test/?billing=true' },
  'card-trial-last-day': { plan: 'solo', interval: 'month', price: 2900, currency: 'ILS', endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', manageLink: 'https://portal.example.test/?billing=true' },
  'card-trial-charged': { plan: 'solo', amount: 3393, currency: 'ILS', chargeDate: { year: 2026, month: 12, day: 22 }, card4: '4242', nextDate: { year: 2027, month: 1, day: 22 }, manageLink: 'https://portal.example.test/?billing=true', invoiceLink: 'https://invoice.stripe.com/i/acct_1/test_inv' },
  'issued-document': { businessName: 'Café Nour', docType: 'TAX_INVOICE', documentNumber: '1042', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/v1/document-links/sample`, validDays: 30 },
  'accountant-message': { accountantName: 'Hadi Khatib', lines: ['مرحبا سامر،', 'أرسل إيصالات الفترة من فضلك.'], link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/messages/0d8f`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=accountant-messages#tok` },
  'document-inquiry': { senderName: 'Khoury Accounting', record: { kind: 'expense', date: '2026-12-12', party: 'Delek', number: null, hasFile: false }, reasons: ['missing_receipt'], link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample?inquiry=sample`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=accountant-notices#sample` },
  'client-message': { profileName: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/client-books?talk=sample`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=accountant-notices#sample` },
  'tax-details-reminder': { bookkeeperName: 'Rana Haddad', profileName: 'Sader Studio', fields: ['businessType', 'companyNumber'], link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample?editProfile=sample&from=tax-reminder`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=accountant-notices#sample` },
  'office-write-notice': { link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample/profiles/sample/accountant`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=accountant-notices#sample` },
  'tax-identity-changed': { accountantName: 'Hadi Khatib', profileName: 'Sader Studio', fields: ['incomeTaxTrack', 'withholdingFileNumber'], link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample?editProfile=sample`, offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off?mail=accountant-notices#sample` },
  // MUT-618
  'sign-in-code': { code: '482913', validMinutes: 10 },
  'two-factor-code': { code: '482913', validMinutes: 10 },
  'two-factor-changed': { change: 'enabled', method: 'totp', signInLink: 'https://portal.example.test/' },
  'security-alert': { kind: 'new_device', device: 'Safari · macOS', profileName: null, link: 'https://portal.example.test/recover' },
  // MUT-535: two profiles, two currencies, the yearly line.
  'monthly-summary': {
    month: { year: 2026, month: 11 },
    asOf: { year: 2026, month: 12, day: 1 },
    profiles: [
      { name: 'Sader Studio', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample-profile?view=in-out`, cameIn: [{ currency: 'ILS', amount: '12400.00' }, { currency: 'USD', amount: '900.00' }], owed: [{ currency: 'ILS', amount: '3200.00' }], overdue: [{ currency: 'ILS', amount: '1100.00' }], overdueCount: 2 },
      { name: 'Personal', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/p/sample-personal?view=in-out`, cameIn: [{ currency: 'ILS', amount: '850.00' }], owed: [], overdue: [], overdueCount: 0 },
    ],
    yearly: { savings: 5800, currency: 'ILS', link: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/?billing=true&step=switch` },
    offLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/mail-off#sample-token`,
  },
  'card-failed-reminder': { daysLeft: 6, readOnlyAfter: true, updateLink: `${SAMPLE_SIGN_IN.replace(/\/sign-in$/, '')}/?billing=true` },
};
/** MUT-469: templates with a second variant get a second preview, named `<id>-<variant>`. */
export const VARIANTS: ReadonlyArray<{ name: string; id: MailTemplateId; vars: TemplateVars[MailTemplateId] }> = [
  { name: 'welcome-approved', id: 'welcome', vars: { ...SAMPLE.welcome, variant: 'approved', signInLink: SAMPLE_SIGN_IN } },
  { name: 'welcome-card-trial', id: 'welcome', vars: { ...SAMPLE.welcome, trial: { plan: 'solo', endDate: { year: 2026, month: 12, day: 22 } } } },
];
const SAMPLE_RECIPIENT = 'rana@example.com';
/** Rendered with this origin, then rewritten to a relative path so the files open offline. */
const PLACEHOLDER_ORIGIN = 'https://art.invalid';
const RESEND_PAUSE_MS = 600;

const serverDir = fileURLToPath(new URL('../../', import.meta.url));
const artDir = join(serverDir, '..', 'src', 'hosted', 'public', ...MAIL_ART_PATH.split('/').filter(Boolean));

function writePreviews(outDir: string, websiteOrigin: string | undefined): string[] {
  mkdirSync(outDir, { recursive: true });
  const artPath = `${relative(outDir, artDir)}/`;
  const files: string[] = [];
  const previews = [...TEMPLATE_IDS.map((id) => ({ name: id as string, id, vars: SAMPLE[id] })), ...VARIANTS];
  for (const { name: base, id, vars: sample } of previews) {
    for (const locale of LOCALES) {
      const vars = sample as never;
      const withArt = renderMail(id, locale, vars, { to: SAMPLE_RECIPIENT, artOrigin: PLACEHOLDER_ORIGIN, websiteOrigin });
      const noArt = renderMail(id, locale, vars, { to: SAMPLE_RECIPIENT, websiteOrigin });
      const name = `${base}.${locale}`;
      writeFileSync(join(outDir, `${name}.html`), withArt.html.split(`${PLACEHOLDER_ORIGIN}${MAIL_ART_PATH}`).join(artPath));
      writeFileSync(join(outDir, `${name}.no-images.html`), noArt.html);
      writeFileSync(join(outDir, `${name}.txt`), `Subject: ${withArt.subject}\n\n${withArt.text}\n`);
      files.push(name);
    }
  }
  const links = files.map((name) => `<li>${name}: <a href="${name}.html">pictures</a> · <a href="${name}.no-images.html">no pictures</a> · <a href="${name}.txt">text</a></li>`);
  writeFileSync(join(outDir, 'index.html'), `<!doctype html><meta charset="utf-8"><title>${BRAND_NAME.en} mail preview</title><ul>${links.join('')}</ul>`);
  return files;
}

async function sendAll(to: string, confirmed: boolean): Promise<number> {
  const { RESEND_API_KEY, MAIL_FROM_ADDRESS, PORTAL_ORIGIN, WEBSITE_ORIGIN } = process.env;
  if (!RESEND_API_KEY || !MAIL_FROM_ADDRESS || !PORTAL_ORIGIN) {
    console.error('[mail:preview] --send needs RESEND_API_KEY, MAIL_FROM_ADDRESS and PORTAL_ORIGIN');
    return 1;
  }
  if (!isPlainAddress(to) || isUnownedDomain(to)) {
    console.error(`[mail:preview] refusing to send to ${JSON.stringify(to)}`);
    return 1;
  }
  const count = TEMPLATE_IDS.length * LOCALES.length;
  if (!confirmed) {
    console.log(`[mail:preview] would send ${count} sample mails from ${MAIL_FROM_ADDRESS} to ${to}, outside the mailer's caps and log. Add --yes to send.`);
    return 1;
  }
  const transport = createResendTransport({ apiKey: RESEND_API_KEY });
  const run = Date.now();
  for (const id of TEMPLATE_IDS) {
    for (const locale of LOCALES) {
      const mail = renderMail(id, locale, SAMPLE[id] as never, { to, artOrigin: PORTAL_ORIGIN, websiteOrigin: WEBSITE_ORIGIN });
      const idempotencyKey = createHash('sha256').update(`mail-preview:${run}:${id}:${locale}`).digest('hex');
      await transport.deliver({ ...mail, to, from: `${BRAND_NAME.en} <${MAIL_FROM_ADDRESS}>`, replyTo: null, template: id, locale, idempotencyKey });
      console.log(`[mail:preview] sent ${id} (${locale})`);
      await new Promise((resolve) => setTimeout(resolve, RESEND_PAUSE_MS));
    }
  }
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const send = argv.indexOf('--send');
  if (send >= 0) return sendAll(argv[send + 1] ?? '', argv.includes('--yes'));
  const outDir = join(serverDir, '.mail-preview');
  const files = writePreviews(outDir, process.env.WEBSITE_ORIGIN);
  console.log(`[mail:preview] ${files.length} mails written to ${join(outDir, 'index.html')}`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
