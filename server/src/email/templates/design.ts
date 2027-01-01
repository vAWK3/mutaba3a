import type { MailTemplateId, TemplateVars } from '../ports.js';
import type { MailType } from '../../vendor/mail/index.js';

/**
 * BAR-357: how each template is drawn in the shared design: its type decides the footer and the drawing. A template that
 * can be turned off is never one of the design's essential types, which drop the way out (so the pilot's end is a
 * `reminder`, not `unpaid`). A new template that says nothing here doesn't compile.
 */
const TYPES = {
  'finish-signup': 'security', 'account-exists': 'security', 'reset-password': 'security', 'finish-setup': 'security',
  'password-changed': 'security', 'passkey-added': 'security', 'two-factor-changed': 'security', 'security-alert': 'security',
  'sign-in-code': 'code', 'two-factor-code': 'code', 'receipt-sender-verify': 'code',
  welcome: 'welcome',
  'accountant-invite': 'invite', 'accountant-request': 'invite', 'firm-invite': 'invite', 'owner-invite': 'invite',
  'owner-handover': 'invite', 'customer-setup': 'invite', 'customer-setup-cancelled': 'invite',
  'issued-document': 'customer',
  'account-under-review': 'action', 'account-ready': 'action', 'account-declined': 'action', 'account-closing': 'action',
  'owner-invite-accepted': 'action', 'owner-handed-over': 'action', 'form101-decision': 'action',
  'quote-accepted': 'action', 'quote-changes-asked': 'action', 'accountant-accepted': 'action', 'accountant-message': 'action',
  'client-message': 'action', 'document-inquiry': 'action', 'receipts-requested': 'action', 'review-open': 'action',
  'office-write-notice': 'action', 'receipt-email-cap-reached': 'action', 'receipt-email-no-plan': 'action',
  'receipt-email-gmail-confirm': 'action', 'invoice-copies-held': 'action', 'move-notice': 'action', 'earlier-setup': 'action',
  'support-received': 'action', 'support-reply': 'action', 'support-alert-p1': 'action', 'support-nudge': 'action',
  'support-weekly': 'action', 'support-digest': 'action', 'support-call-booked': 'action', 'support-call-reminder': 'action',
  'review-digest': 'action',
  'vat-period-client': 'reminder', 'period-ready': 'reminder', 'tax-identity-changed': 'reminder', 'tax-details-reminder': 'reminder',
  'daily-checkin': 'reminder', 'tax-authority-reconnect': 'reminder',
  'pilot-end-d30': 'reminder', 'pilot-end-d14': 'reminder', 'pilot-end-d7': 'reminder', 'pilot-end-d1': 'reminder',
  'pilot-end-end': 'reminder', 'pilot-end-grace-over': 'reminder',
  'accountant-unclaimed-digest': 'digest', 'vat-period-accountant-digest': 'digest', 'monthly-summary': 'digest',
  'trial-ending-soon': 'unpaid', 'trial-ended': 'unpaid', 'trial-locking-soon': 'unpaid', 'card-failed': 'unpaid', 'card-failed-reminder': 'unpaid',
  'card-trial-7-days': 'receipt', 'card-trial-3-days': 'receipt', 'card-trial-last-day': 'receipt', 'card-trial-charged': 'receipt',
  'accountant-trial-ending': 'receipt', 'accountant-trial-ended': 'receipt', 'offer-renewing-soon': 'receipt',
  'coowner-coverage-ending': 'receipt', 'plan-change-scheduled': 'receipt', 'upgrade-confirmed': 'receipt',
  'comeback-offer': 'offer', 'product-news': 'offer', 'weekly-guide': 'offer', 'earlier-welcome': 'offer',
} as const satisfies Record<MailTemplateId, MailType>;

export interface MailDesign {
  type: MailType;
  /** `customer`: whose mail this is. */
  business?: string | undefined;
  /** `invite`: who gave us the address. */
  addedBy?: string | undefined;
}

export function designOf<T extends MailTemplateId>(template: T, vars: TemplateVars[T]): MailDesign {
  // One cast: only these names are read, each present on the templates of its type.
  const v = vars as { businessName?: string; ownerName?: string; officeName?: string; inviterName?: string; accountantName?: string; name?: string };
  const type = TYPES[template];
  if (type === 'customer') return { type, business: v.businessName };
  if (type === 'invite') return { type, addedBy: v.ownerName ?? v.officeName ?? v.inviterName ?? v.accountantName ?? v.name };
  return { type };
}
