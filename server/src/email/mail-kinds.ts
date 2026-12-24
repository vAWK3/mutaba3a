import type { MailTemplateId } from './ports.js';
import type { OptOutMail } from './unsubscribe.js';

/**
 * MUT-2051 (ADR-602 d4, ADR-729): every mail template says what kind of mail it is, and a new template that doesn't fails to
 * compile (`satisfies Record<MailTemplateId, MailKind>`).
 *
 *   essential  account access, security, billing, a legal or functional notice, or the direct answer to the person's own action.
 *              Carries no unsubscribe: the person can't switch it off.
 *   optional   anything we send on our own schedule. Carries RFC 8058 one-click headers (`unsubscribeHeaders`) and the footer link
 *              (`categoryOptOut`) to the mail-off page of `optOut`, and its sender checks the person's switch first.
 *   internal   the operators' own mail. No person to unsubscribe.
 */
export type EssentialWhy = 'account' | 'security' | 'billing' | 'legal' | 'own-action';
export type MailKind = { kind: 'essential'; why: EssentialWhy } | { kind: 'optional'; optOut: OptOutMail } | { kind: 'internal' };

const essential = (why: EssentialWhy): MailKind => ({ kind: 'essential', why });
const optional = (optOut: OptOutMail): MailKind => ({ kind: 'optional', optOut });
const internal: MailKind = { kind: 'internal' };

export const MAIL_KINDS = {
  'finish-signup': essential('account'),
  'account-exists': essential('security'),
  'reset-password': essential('security'),
  'finish-setup': essential('account'),
  'password-changed': essential('security'),
  'account-under-review': essential('account'),
  'account-ready': essential('account'),
  welcome: essential('own-action'),
  'account-declined': essential('account'),
  'review-digest': internal,
  'trial-ending-soon': essential('billing'),
  'trial-ended': essential('billing'),
  'trial-locking-soon': essential('billing'),
  'account-closing': essential('account'),
  'passkey-added': essential('security'),
  'offer-renewing-soon': essential('billing'),
  'coowner-coverage-ending': essential('billing'),
  'card-failed': essential('billing'),
  'card-failed-reminder': essential('billing'),
  'comeback-offer': optional('offers'),
  'accountant-invite': essential('account'),
  'accountant-request': essential('account'),
  'firm-invite': essential('account'),
  'owner-invite': essential('account'),
  'owner-invite-accepted': essential('own-action'),
  'owner-handover': essential('account'),
  'owner-handed-over': essential('account'),
  'sign-in-code': essential('security'),
  'monthly-summary': optional('monthly-summary'),
  'two-factor-code': essential('security'),
  'two-factor-changed': essential('security'),
  'security-alert': essential('security'),
  // A connection to the Tax Authority that stops working is a functional notice, and the privacy policy lists it with the account mail.
  'tax-authority-reconnect': essential('legal'),
  'form101-decision': essential('legal'),
  'plan-change-scheduled': essential('billing'),
  'customer-setup': essential('account'),
  'customer-setup-cancelled': essential('account'),
  'accountant-unclaimed-digest': optional('accountant-notices'),
  'vat-period-client': optional('period-notices'),
  'vat-period-accountant-digest': optional('accountant-notices'),
  'receipt-sender-verify': essential('own-action'),
  'period-ready': optional('accountant-notices'),
  'receipts-requested': optional('accountant-notices'),
  'accountant-accepted': optional('accountant-notices'),
  'quote-accepted': optional('document-notices'),
  'quote-changes-asked': optional('document-notices'),
  'daily-checkin': optional('daily-checkin'),
  'receipt-email-cap-reached': essential('own-action'),
  'receipt-email-no-plan': essential('own-action'),
  'receipt-email-gmail-confirm': essential('own-action'),
  'invoice-copies-held': essential('account'),
  'upgrade-confirmed': essential('own-action'),
  'accountant-message': optional('accountant-notices'),
  'client-message': optional('accountant-notices'),
  'document-inquiry': optional('accountant-notices'),
  'pilot-end-d30': optional('pilot-end'),
  'pilot-end-d14': optional('pilot-end'),
  'pilot-end-d7': optional('pilot-end'),
  'pilot-end-d1': optional('pilot-end'),
  'pilot-end-end': optional('pilot-end'),
  'pilot-end-grace-over': optional('pilot-end'),
  'accountant-trial-ending': essential('billing'),
  'accountant-trial-ended': essential('billing'),
  'move-notice': essential('legal'),
  'earlier-setup': essential('account'),
  'earlier-welcome': optional('product-news'),
  'product-news': optional('product-news'),
  'weekly-guide': optional('weekly-guide'),
  'tax-identity-changed': optional('accountant-notices'),
  'tax-details-reminder': optional('accountant-notices'),
  'office-write-notice': optional('accountant-notices'),
  'support-received': essential('own-action'),
  'support-reply': essential('own-action'),
  'support-alert-p1': internal,
  'support-nudge': internal,
  'support-weekly': internal,
  'support-digest': internal,
  'support-call-booked': internal,
  'support-call-reminder': internal,
  'review-open': optional('accountant-notices'),
  'issued-document': essential('own-action'),
  'card-trial-7-days': essential('billing'),
  'card-trial-3-days': essential('billing'),
  'card-trial-last-day': essential('billing'),
  'card-trial-charged': essential('billing'),
} as const satisfies Record<MailTemplateId, MailKind>;

export const mailKindOf = (id: MailTemplateId): MailKind => MAIL_KINDS[id];
