import type { Feature } from '../features.js';
import type { InquiryLabel, InquiryReason } from '../support/records.js';
import type { GuideId } from '../weekly-guide/catalog.js';
import type { IssuedDocType } from '../issuing/types.js';
import type { UserLocale } from '../repositories/ports.js';
import type { RegistrationField } from '../tax-identity/business-type.js';
import type { SupportPriorityLevel } from '../support/clock.js';
import type { SupportCategory } from '../support/priority.js';

/**
 * MUT-359 (ADR-159 §5): the transactional-mail port. Callers name a template, a language and its variables; the
 * mailer renders, checks suppression and the caps, and hands the result to one transport (`resend` in production,
 * `log` in development, `memory` in tests and QA, `noop` when unconfigured). Swapping the provider is one transport.
 *
 * No template variable is an amount, a currency or a date: an email carries a link, never a money record
 * (ADR-159 §5, pinned by templates.test.ts). One exception (MUT-333, ADR-188 override log): `account-closing` names
 * the day the account is deleted, a calendar day and never a money date. MUT-525 (ADR-237 override log): the trial
 * mails may name the launch offer's percent and last day, and `offer-renewing-soon` names the subscription's own
 * yearly price and renewal day, because a renewal notice must state them. MUT-534 (ADR-243 override log):
 * `comeback-offer` names the come-back prices. MUT-559 (ADR-245 override log): `accountant-invite` names the last day
 * its link works, a calendar day and never a money date; so does MUT-1098's `owner-invite` (ADR-387 override log). MUT-535 (ADR-259 override log): `monthly-summary` names the
 * person's own amounts, per profile and per currency (what came in last month, what is still owed and overdue) and the
 * yearly saving; never a client's name or a single entry. MUT-1356 (ADR-528 override log): the `card-trial-*` mails name the
 * plan, its price before VAT, the trial's last day and the charge day, the card's last 4 digits, and after the charge the
 * amount charged and the next payment's day. Money records still never appear in any other mail.
 */
export const TEMPLATE_IDS = [
  'finish-signup',
  'account-exists',
  'reset-password',
  'finish-setup',
  'password-changed',
  'account-under-review',
  'account-ready',
  // MUT-469: one welcome per account (keyed `welcome:<userId>`), behind WELCOME_MAIL.
  'welcome',
  'account-declined',
  'review-digest',
  'trial-ending-soon',
  'trial-ended',
  'trial-locking-soon',
  'account-closing',
  'passkey-added',
  'offer-renewing-soon',
  // MUT-846 (ADR-512): a co-owner is told the creator's plan that covers a shared profile is ending.
  'coowner-coverage-ending',
  'card-failed',
  'card-failed-reminder',
  'comeback-offer',
  'accountant-invite',
  'accountant-request',
  'firm-invite',
  'owner-invite',
  'owner-invite-accepted',
  'owner-handover',
  'owner-handed-over',
  'sign-in-code',
  'monthly-summary',
  'two-factor-code',
  'two-factor-changed',
  'security-alert',
  'tax-authority-reconnect',
  // MUT-1903: an employee is told their Form 101 was accepted or rejected (the employer's name only).
  'form101-decision',
  'plan-change-scheduled',
  'customer-setup',
  'customer-setup-cancelled',
  'accountant-unclaimed-digest',
  'vat-period-client',
  'vat-period-accountant-digest',
  'receipt-sender-verify',
  'period-ready',
  'receipts-requested',
  'accountant-accepted',
  // MUT-2010: to an owner when a customer accepts a quote on its link.
  'quote-accepted',
  'quote-changes-asked',
  'daily-checkin',
  'receipt-email-cap-reached',
  'receipt-email-no-plan',
  'receipt-email-gmail-confirm',
  // MUT-1297 (ADR-458 decision 10): invoice copies held over the scan cap.
  'invoice-copies-held',
  // MUT-1144 (copy deck §9.6): the receipts address in the upgrade-confirmed mail (MUT-2075: the paid trial's own welcome is the one welcome).
  'upgrade-confirmed',
  'accountant-message',
  // MUT-1732: a client wrote in a conversation, to the accountant (at most once per 15 minutes per conversation).
  'client-message',
  // MUT-1563: the accountant asks about one record, to each owner.
  'document-inquiry',
  // MUT-1104 (ADR-388): the pilot-end series.
  'pilot-end-d30',
  'pilot-end-d14',
  'pilot-end-d7',
  'pilot-end-d1',
  'pilot-end-end',
  'pilot-end-grace-over',
  // MUT-1355 (ADR-469): the end of an after-pilot trial an accountant gave (three days before, and the day after).
  'accountant-trial-ending',
  'accountant-trial-ended',
  // MUT-1212 (ADR-433): the one notice before the me-west1 move (date and window). Sent by an operator command only.
  'move-notice',
  // MUT-1852: the one-time mail to every earlier account, sent by an operator command only (never signed in / signed in).
  'earlier-setup',
  'earlier-welcome',
  // MUT-1233 (epic MUT-1222): the monthly product-news email, approved per month by an operator; an advertisement (s.30A).
  'product-news',
  // MUT-2053 (epic MUT-2048): the Sunday mail about one feature the person does not use yet.
  'weekly-guide',
  // MUT-1410 (epic MUT-1400, ADR-474 d5): the accountant changed the owner's business details (field names only).
  'tax-identity-changed',
  // MUT-1853 (epic MUT-1401, ADR-541, Q4): a bookkeeper reminded the owners to complete the business details (field names only).
  'tax-details-reminder',
  // MUT-1873 (MUT-1725): the one-time notice to client owners that their accountant can now add and edit; an operator command only.
  'office-write-notice',
  // MUT-1374 (epic MUT-1238, ADR-476): the support desk's mail: the acknowledgement, a staff reply, a P1 alert and a nudge.
  'support-received',
  'support-reply',
  'support-alert-p1',
  'support-nudge',
  // MUT-1246 (ADR-478): Monday's support numbers to the operators.
  'support-weekly',
  // The morning digest to the operators: how many threads wait for a reply.
  'support-digest',
  // MUT-1245 (ADR-500): to the operators: a person booked a callback; a booked call starts in 30 minutes.
  'support-call-booked',
  'support-call-reminder',
  // MUT-2259 (epic MUT-2250): the reviewer's daily mail about open review items.
  'review-open',
  // MUT-1435 (epic MUT-1400): an issued document sent to a customer, as a link to its PDF.
  'issued-document',
  // MUT-1356 (epic MUT-466, ADR-528): a card trial's reminders (7 and 3 days before, its last day) and the first charge.
  'card-trial-7-days',
  'card-trial-3-days',
  'card-trial-last-day',
  'card-trial-charged',
] as const;
export type MailTemplateId = (typeof TEMPLATE_IDS)[number];

/**
 * Mail that gets someone back into their account: only these may use the global cap's reserve (D18), so a flood of
 * anything else can't stop recovery. Not the password notice: any signed-in person can trigger it at will.
 */
export const RECOVERY_TEMPLATES: ReadonlySet<MailTemplateId> = new Set<MailTemplateId>(['reset-password', 'finish-setup']);

/**
 * Mail outside the per-recipient cap (D17): the password notice is gated by the password itself, and requests other
 * people can trigger for an address (signup, recovery) must never use up the one mail that reports a takeover.
 * MUT-367 (D26): the review outcomes only the operator triggers, so strangers can't cap them away; and the digest,
 * whose recipient is us.
 */
export const RECIPIENT_CAP_EXEMPT: ReadonlySet<MailTemplateId> = new Set<MailTemplateId>([
  'password-changed',
  // MUT-710 (D8): the takeover notice is gated by the password and the second step (or the operator); never capped
  // away. The two-step code itself is not exempt (D5).
  'two-factor-changed',
  // MUT-1151 (ADR-420): an attack alert must reach the mailbox owner even when strangers have spent the address's cap
  // (a flood of failed sign-ins is the attack itself). At most one per kind per hour per person (security_alerts).
  'security-alert',
  'account-ready',
  // MUT-469: sent once per account, after the person set a password or was approved.
  'welcome',
  'account-declined',
  'review-digest',
  // MUT-419 (D11): only the daily run sends these, at most one a day per person, and a stranger asking for signup links
  // to the address must not cap away the lock warning.
  'trial-ending-soon',
  'trial-ended',
  'trial-locking-soon',
  // MUT-333: sent once per close, which the password gates, like the password notice.
  'account-closing',
  // MUT-414: adding a passkey needs a recent sign-in or the password, like the password notice; a stranger asking for
  // signup links to the address must not cap away the one mail that reports a planted passkey.
  'passkey-added',
  // MUT-525 (DD8): sent once per subscription by the daily run, ~30 days before a price change the person must hear of.
  'offer-renewing-soon',
  // MUT-533: only the hourly run sends these, at most two per failed invoice, and a stranger asking for signup links to
  // the address must not cap away the mail that keeps their plan running.
  'card-failed',
  'card-failed-reminder',
  // MUT-534: the daily run sends each stage once per person, ever.
  'comeback-offer',
  // MUT-535: only the monthly run sends it, once a month per person.
  'monthly-summary',
  // MUT-571 AC3: only the daily run sends it, twice per consent at most (ten days before its end, then on it).
  'tax-authority-reconnect',
  // MUT-734: one per scheduled change, which only the signed-in person asks for.
  'plan-change-scheduled',
  // MUT-1002: only the 15-minute sweep sends it, at most one a day per person (its own send log), and only to a person
  // who turned it on; a stranger asking for signup links to the address must not cap it away.
  'daily-checkin',
  // MUT-1104 (T9): only the daily pilot-end job sends these, at most one a day per person (its own notices), inside its own
  // budget and headroom; a stranger asking for signup links to the address must not cap away the end-of-pilot notice.
  'pilot-end-d30',
  'pilot-end-d14',
  'pilot-end-d7',
  'pilot-end-d1',
  'pilot-end-end',
  'pilot-end-grace-over',
  // MUT-1212: the operator's move notice, once per person (its idempotency key), never capped away by signup requests.
  'move-notice',
  // MUT-1852: the operator's one-time mail to earlier accounts, once per person (its idempotency key).
  'earlier-setup',
  'earlier-welcome',
  // MUT-1873: the operator's one-time notice to client owners, once per owner (its idempotency key).
  'office-write-notice',
  // MUT-1356: only the daily trial-mail run and the first paid invoice's webhook send these, once per subscription and
  // stage (`card-trial:<subscription>:<stage>`); the terms promise them, so a stranger's signup requests can't cap them away.
  'card-trial-7-days',
  'card-trial-3-days',
  'card-trial-last-day',
  'card-trial-charged',
]);

/**
 * MUT-1104 (ADR-388 override log, plan T10): the pilot-end mails name dates (the pilot's last day, the day the tier stays to,
 * the day Starter starts: calendar days, never money dates), the recap's counts and the offer's percent and last day.
 * No amount, no client's name. `offLink` is the series' own mail-off page (`pilot-end`).
 */
/**
 * MUT-1356 (ADR-528, overriding ADR-159 §5 for these mails only): a card trial's reminder. The plan and its interval, the
 * plan's price before VAT (minor units, with its currency), the trial's last day and the day the card is charged
 * (Asia/Jerusalem; written with the weekday), and the last 4 digits of the card on file. `manageLink` opens Billing.
 */
/**
 * MUT-2075 (overrides ADR-159 §5 for the welcome, ADR-527): the welcome of an account that started on a card trial names
 * the plan and the trial's last day (a calendar day, Asia/Jerusalem; never an amount, a price or a card).
 */
export interface WelcomeTrial {
  plan: OfferMailPlan;
  endDate: CalendarDay;
}

export interface CardTrialReminderVars {
  plan: OfferMailPlan;
  interval: 'month' | 'year';
  price: number;
  currency: string;
  endDate: CalendarDay;
  chargeDate: CalendarDay;
  card4: string;
  manageLink: string;
}

/**
 * MUT-1356 (ADR-528): the first charge after a card trial: what was charged (VAT included, minor units), the day, the card's
 * last 4 digits, the next payment's day, Billing, and Stripe's hosted invoice (null when Stripe gave none).
 */
export interface CardTrialChargedVars {
  plan: OfferMailPlan;
  amount: number;
  currency: string;
  chargeDate: CalendarDay;
  card4: string;
  nextDate: CalendarDay;
  manageLink: string;
  invoiceLink: string | null;
}

/** MUT-1355 (ADR-469): the trial's plan, its last day (Asia/Jerusalem), who gave it (null once unknown) and Subscribe's link. No amount. */
export interface AccountantTrialMailVars {
  plan: 'solo' | 'business' | 'firm';
  lastDay: CalendarDay;
  accountantName: string | null;
  link: string;
}

export interface PilotEndMailVars {
  /** `creator`: the pilot is theirs. `co-owner`: an owner of one of the creator's businesses; named `managerName`, no price. */
  role: 'creator' | 'co-owner';
  managerName: string | null;
  plan: 'solo' | 'business' | 'firm';
  /** The pilot's last day, the last day the tier stays (the 7-day grace's), and the day Starter starts. Asia/Jerusalem. */
  endsOn: CalendarDay;
  graceEndsOn: CalendarDay;
  starterOn: CalendarDay;
  /** The recap's three numbers, null when the pilot did nothing countable. */
  recap: { transactions: number; allocationNumbers: number; minutesSaved: number } | null;
  /** The per-tester offer (creator, days 7 to the end) as the button names it; null otherwise. */
  offer: MailOffer | null;
  /** ADR-811: false while payments are closed: the button says "View the plan". Absent = true. */
  canChoose?: boolean;
  link: string;
  offLink: string;
}

/** MUT-1233: a piece of a product-news paragraph: plain text, or a link's address (read left to right). MUT-2052: `href` is the tagged link the address opens, while MAIL_LINK_TRACKING is on. */
export type NewsInline = string | { ltr: string; href?: string };

/**
 * MUT-1374 (ADR-476, ADR-159 §5 override log): the support mails name a reply-by day and time (Asia/Jerusalem, 24-hour; a
 * calendar day and a clock time, never a money date) and, to operators, a priority and the working time left. Never a
 * message's text except in `support-reply`, where it is the staff's own reply to that person (plain lines, escaped by
 * the frame), and never an address or a name of the person.
 */
export interface SupportReplyBy {
  day: CalendarDay;
  /** "HH:MM", 24-hour, in the desk's time zone. */
  time: string;
}

/** MUT-1245: a call's alert to an operator. */
export interface SupportCallMailVars {
  kind: 'online' | 'callback';
  at: SupportReplyBy;
  link: string;
}

/** To an operator: category, priority, when the reply is due, the working minutes left (null once late) and the console link. No text. */
export interface SupportAlertMailVars {
  category: SupportCategory;
  priority: SupportPriorityLevel;
  replyBy: SupportReplyBy;
  minutesLeft: number | null;
  link: string;
  /** A security thread: the incident procedure's path in the repo, shown as text. */
  incidentProcedure: string | null;
}

/**
 * MUT-1246 (ADR-478): one week's support numbers in the Monday mail. Counts, percentages and minutes; never a text, a name or an
 * address. `null` = nothing to measure that week.
 */
export interface KeptOffMailRow {
  feature: Feature;
  by: string;
  why: string | null;
  since: CalendarDay;
  days: number;
}

export interface SupportWeeklyNumbers {
  opened: number;
  withinPromisePercent: number | null;
  p1MedianMinutes: number | null;
  threadsPerCustomer: number | null;
  costPerCustomerMinor: number | null;
  outcomes: { product_fix: number; guide: number; answer: number };
}

export interface TemplateVars {
  /** MUT-1374 (D11): the acknowledgement. The reply-by time only; never the person's text or subject (the public Ask must not relay ours with theirs). */
  'support-received': { replyBy: SupportReplyBy };
  /** MUT-1374: a staff reply as plain lines. `staffName` null = the team (replyName `team`). `link` null for a signed-out person. */
  'support-reply': { staffName: string | null; lines: string[]; link: string | null };
  'support-alert-p1': SupportAlertMailVars;
  /** MUT-1374: `due_soon` (under a quarter of the promise left) or `late`. */
  'support-nudge': SupportAlertMailVars & { stage: 'due_soon' | 'late' };
  /** MUT-1246: last week (Monday to Sunday, Jerusalem days) against the week before. */
  /** To an operator at the start of the working day: threads waiting for a reply, how many are late and P1, and the console link. Counts only. */
  'support-digest': { waiting: number; late: number; p1: number; link: string };
  /** `keptOff` (MUT-2621): features kept off for everyone for seven days or more; absent when there is none. */
  'support-weekly': { from: CalendarDay; to: CalendarDay; last: SupportWeeklyNumbers; before: SupportWeeklyNumbers; keptOff?: KeptOffMailRow[] };
  /** MUT-1245 (ADR-500): to an operator: the call's kind, its time (the desk's clock) and the console link. Never the phone, never a text. */
  'support-call-booked': SupportCallMailVars;
  'support-call-reminder': SupportCallMailVars;
  /** MUT-2259: the open count, the first titles (his language), the rest as a number, the first item's link and the accountant-notices way out. */
  /** MUT-2259: `allQuestions` when every open item is a question (the subject then says questions). */
  'review-open': { count: number; titles: string[]; more: number; link: string; offLink: string; allQuestions?: boolean };
  /**
   * MUT-1233 (ADR-159 §5 exception, like `accountant-message`): the issue's words, written by an operator and approved for the
   * month: `subject` is the operator's line (the template adds the month), `headline` the Markdown's first heading
   * (null = the default), `paragraphs` its safe subset (paragraphs, bullets, bold, links as their address). `month` is the
   * issue's month (named in the subject, Levantine in Arabic). `offLink` is the mail-off page, `{portal}/mail-off?mail=product-news#token`.
   */
  'product-news': { month: { year: number; month: number }; subject: string; headline: string | null; paragraphs: NewsInline[][]; offLink: string };
  /** MUT-2053: the guide (its own title and lead, in the mail's language, are the words), the link that opens it, and the mail-off page `{portal}/mail-off?mail=weekly-guide#token`. MUT-2055 draws the picked layout. */
  'weekly-guide': { guideId: GuideId; link: string; offLink: string };
  'pilot-end-d30': PilotEndMailVars;
  'pilot-end-d14': PilotEndMailVars;
  'pilot-end-d7': PilotEndMailVars;
  'pilot-end-d1': PilotEndMailVars;
  'pilot-end-end': PilotEndMailVars;
  'pilot-end-grace-over': PilotEndMailVars;
  'accountant-trial-ending': AccountantTrialMailVars;
  'accountant-trial-ended': AccountantTrialMailVars;
  'card-trial-7-days': CardTrialReminderVars;
  'card-trial-3-days': CardTrialReminderVars;
  'card-trial-last-day': CardTrialReminderVars;
  'card-trial-charged': CardTrialChargedVars;
  /** MUT-1212 (ADR-433): the move's day (Asia/Jerusalem) and its window, "HH:MM" Israel time. */
  'move-notice': { day: CalendarDay; from: string; to: string };
  /** MUT-1852: a fresh setup link for an account that never signed in; `validDays` is the link's life. */
  'earlier-setup': { link: string; validDays: number };
  /** MUT-1852: the welcome and one feature for an account that signed in; `featureLink` opens its guide, `receipts` (null: not for this person's plan or switch) is the receipts address with the button that opens a new mail to it and the guide's link, `offLink` is the Product news mail-off page. */
  'earlier-welcome': { featureLink: string; receipts: { address: string; guideLink: string } | null; stores: { ios: string | null; android: string | null }; offLink: string };
  /** MUT-366: a SIGNUP link to /setup. */
  'finish-signup': { link: string; validHours: number };
  /** MUT-366: a signup request for an address that already has an account. */
  'account-exists': { signInLink: string; recoverLink: string };
  /** MUT-366: a RESET link. */
  'reset-password': { link: string; validHours: number };
  /** MUT-366: a SETUP link for an operator-created account that never set a password. */
  /** `barmajiyat` (MUT-2598): SIGNUP_BARMAJIYAT_ONLY is on, so the link asks for a Barmajiyat account, not a password. */
  'finish-setup': { link: string; validHours: number; barmajiyat?: boolean };
  /** This ticket: after every password set (`first`) or change. */
  'password-changed': { first: boolean; signInLink: string };
  /** MUT-367. */
  'account-under-review': Record<string, never>;
  'account-ready': { signInLink: string };
  /**
   * MUT-469: the welcome. `signup`: step 1 is the button. `approved`: Sign in (`signInLink`) is the button and the three
   * steps are links. `steps` are the portal's /start/<step>?from=welcome links; a store whose link is null is left out.
   */
  welcome: { variant: 'signup' | 'approved'; signInLink?: string; steps: { client: string; income: string; owed: string }; stores: { ios: string | null; android: string | null }; trial?: WelcomeTrial };
  'account-declined': { supportAddress: string };
  /** MUT-367: to the operator. */
  'review-digest': { pending: number; command: string; reviewLink: string | null };
  /**
   * MUT-419: the trial reminders. `daysLeft` is whole days left, rounded up (1-3), always worded "within N days" (D2).
   * `subscribeLink` opens Billing's Subscribe step; `exportLink` opens Your data (the records export).
   */
  /** MUT-731 (ADR-284): `starterAfter` (STARTER_PLAN on): the trial ends on the free Starter plan, not read-only. */
  'trial-ending-soon': { daysLeft: number; subscribeLink: string; offer?: MailOffer | null; starterAfter?: boolean };
  'trial-ended': { subscribeLink: string; exportLink: string; offer?: MailOffer | null; starterAfter?: boolean };
  'trial-locking-soon': { daysLeft: number; subscribeLink: string; exportLink: string; offer?: MailOffer | null };
  /**
   * MUT-333 (D10): the account was closed; it is deleted on `deleteOn` (a calendar day in the person's zone,
   * accounts/closure.ts deletionDayOf) unless they sign in and keep it.
   */
  'account-closing': { deleteOn: CalendarDay; signInLink: string };
  /** MUT-846 (ADR-512 override log: a calendar day, never a money date): the shared profile's coverage by its creator ends on `endsOn`. */
  'coowner-coverage-ending': { profileName: string; endsOn: CalendarDay; signInLink: string };
  /**
   * MUT-414: a passkey was added to the account, named as the Passkeys list names it. No time: the mail goes out as
   * the passkey is added and says so (ADR-159 §5, no dates in mail).
   */
  'passkey-added': { passkeyName: string; signInLink: string };
  /** MUT-618: an emailed sign-in code (six digits) and how long it works. A code, never a link (no magic links). */
  'sign-in-code': { code: string; validMinutes: number };
  /** MUT-710 (ADR-274 D5): the second step's emailed code (six digits) and how long it works. */
  'two-factor-code': { code: string; validMinutes: number };
  /**
   * MUT-710 (D8, D9): two-step sign-in changed on the account, so a takeover by enrolment is seen by the mailbox owner.
   * `method` is the method now on (enabled, switched) or the one that was on (disabled, reset).
   */
  'two-factor-changed': { change: 'enabled' | 'switched' | 'disabled' | 'recovery_codes' | 'reset'; method: 'totp' | 'email'; signInLink: string };
  /**
   * MUT-1151 (ADR-420, SHAAM appendix §20): an attack or impersonation attempt on the account or a profile's Tax
   * Authority connection, told as it happens (no time in the mail, ADR-159 §5). `device`: the new device's label;
   * `profileName`: the profile a Tax Authority alert is about; `link`: set a new password, or the profile's invoicing.
   */
  'security-alert': {
    kind: 'locked_out' | 'two_factor_failed' | 'new_device' | 'two_factor_off' | 'two_factor_reset' | 'tax_authority_connected' | 'tax_authority_disconnected' | 'tax_authority_refresh_refused' | 'identity_linked';
    device: string | null;
    profileName: string | null;
    link: string;
  };
  /**
   * MUT-525 (DD8): ~30 days before a launch-offer subscription's first renewal. `listAmount` is the subscription's own
   * price in minor units of `currency` (not the current catalog's); `manageLink` opens Billing.
   */
  'offer-renewing-soon': { renewsOn: CalendarDay; listAmount: number; currency: string; manageLink: string; /** MUT-703: the subscription's plan; absent is the legacy Freelancer plan. */ plan?: OfferMailPlan };
  /**
   * MUT-533: a renewal payment failed and Stripe is retrying. No amount and no card details (Basel, 2026-11-02).
   * `updateLink` opens Billing, whose past-due panel goes straight to Stripe's card form.
   */
  'card-failed': { updateLink: string; /** MUT-565: the Accountant plan's card failed: its free client books (the client-books copy). */ accountantFreeClients?: number };
  /**
   * MUT-533: the one reminder, from the retry window's midpoint. `daysLeft` is an upper bound (Stripe may give up
   * sooner), worded "within N days at most"; `readOnlyAfter` says the lapse gate is on, so an ended plan is read-only.
   */
  'card-failed-reminder': { daysLeft: number; readOnlyAfter: boolean; /** MUT-731: an ended plan drops to the free Starter plan. */ starterAfter?: boolean; updateLink: string; /** MUT-565: the Accountant plan's card: only client books past this many lock, never the account. */ accountantFreeClients?: number };
  /**
   * MUT-534 (ADR-243 overrides ADR-159 §5 for this mail): 30 or 90 days after a paid plan ended. The prices are minor
   * units of `currency` (the person's last subscription's), the catalog's less the come-back coupon's amount;
   * `subscribeLink` opens Billing's Subscribe step.
   */
  'comeback-offer': {
    stage: 'day-30' | 'day-90';
    firstMonth: number;
    listMonth: number;
    /** MUT-703: null when the offer is monthly only (the plans' come-back, §13 Q4). */
    firstYear: number | null;
    listYear: number | null;
    currency: string;
    subscribeLink: string;
    /** ADR-279: the mail-off page for promotional mail, `{portal}/mail-off?mail=offers#{token}`. */
    offLink: string;
    /** MUT-703: the plan offered (the lapsed plan; Solo for a legacy Freelancer lapse); absent is the legacy offer. */
    plan?: OfferMailPlan;
    /** MUT-703: the plans' coupon's percent off; null for the legacy amount off. */
    percentOff?: number | null;
  };
  /**
   * MUT-559 (ADR-245): an owner invites an accountant to read one profile. `link` is `{portal}/accountant-invite#{token}`
   * (the token in the fragment, D3); `expiresOn` is the last day it works (14 days, in the profile's zone). Not exempt
   * from the per-recipient cap: anyone with a profile can send it to any address.
   */
  'accountant-invite': { ownerName: string; profileName: string; link: string; expiresOn: CalendarDay };
  /**
   * MUT-2001: an approved accountant sends a connection request to an address. `officeName` is the office or the accountant's
   * display name (the subject names it, never the request's note); `link` opens the request, or, when `newAccount`, the sign-up
   * that answers it; `expiresOn` is the last day it can be answered, a calendar day. Not exempt from the per-recipient cap.
   */
  'accountant-request': { officeName: string; link: string; expiresOn: CalendarDay; newAccount: boolean };
  /**
   * MUT-306 (firm-books D10): an owner invites a person into their firm. Mailed only to the invited address; `link` is
   * `{portal}/firm-invite#{token}` (the token in the fragment). One line and one button. Not exempt from the
   * per-recipient cap.
   */
  'firm-invite': { inviterName: string; firmName: string; link: string };
  /**
   * MUT-1098 (ADR-387): a profile's main owner invites a partner to own it with them. `link` is
   * `{portal}/owner-invite#{token}` (the token in the fragment); `expiresOn` is the last day it works (14 days, in the
   * profile's zone; ADR-387 override log: a calendar day, never a money date). Only ever sent to the invitee; not exempt
   * from the per-recipient cap.
   */
  'owner-invite': { inviterName: string; profileName: string; link: string; expiresOn: CalendarDay };
  /** MUT-1098: to the main owner, once, when the partner accepts. `link` opens the profile in the portal. */
  'owner-invite-accepted': { name: string; profileName: string; link: string };
  /**
   * MUT-834 (Q2 = B): the main owner (`name`) asks a co-owner to take the profile over. `link` is
   * `{portal}/owner-invite#{token}`; `expiresOn` is the last day the request works (14 days, in the profile's zone; a
   * calendar day, never a money date, as `owner-invite`). Only ever sent to the co-owner asked.
   */
  'owner-handover': { name: string; profileName: string; link: string; expiresOn: CalendarDay };
  /** MUT-834: to the old main owner, once, when the handover takes effect. `name` is the new main owner. */
  'owner-handed-over': { name: string; profileName: string; link: string };
  /**
   * MUT-765 (accountant channel, ADR-294): the setup link of an account an accountant created, naming him and the
   * business. `validDays` is how long the link works (14); `reminder` (MUT-767) words it as a reminder with a fresh link.
   * The claim code is never in the mail: the accountant says it to the customer.
   */
  'customer-setup': { accountantName: string; businessName: string; link: string; validDays: number; reminder?: boolean; barmajiyat?: boolean };
  /** MUT-765: to the old address after the accountant changed it: the link sent here no longer works. */
  'customer-setup-cancelled': { accountantName: string; businessName: string };
  /**
   * MUT-767 (ADR-300): one mail a day at most to an accountant whose customers wait to claim: how many wait, and how
   * many of the unpaid ones are removed within a week. Counts only, never a customer's name or address.
   */
  'accountant-unclaimed-digest': { waiting: number; removingSoon: number; deskLink: string; offLink: string };
  /**
   * MUT-782 (ADR-343): to a client profile's owner when a VAT period ends (and again as a follow-up): are all receipts
   * sent? `period` names the months; `dueOn` is the filing day, the filing day. No amount.
   */
  /**
   * MUT-613 (MUT-601, ADR-384): to every accountant with an ACTIVE grant when the owner sends a period ("Send to my
   * accountant" is the Done). The profile's name, the period, two counts and one link to the client's books, where the
   * Excel report and receipts download. No amounts. `offLink` is the accountant-notices category's mail-off page.
   */
  'period-ready': { profileName: string; period: { kind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY'; year: number; firstMonth: number; lastMonth: number }; expenses: number; withReceipt: number; link: string; offLink: string };
  /**
   * MUT-614 (MUT-601, ADR-384): to an owner when their accountant asks for missing receipts on a period. From the accountant's
   * name, not MTB3A's: the count, the period, the accountant's note (if any) and one link to the profile's receipts. No amounts.
   * `offLink` is the accountant-notices category's mail-off page.
   */
  'receipts-requested': { accountantName: string; profileName: string; period: { kind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY'; year: number; firstMonth: number; lastMonth: number }; count: number; note: string | null; link: string; offLink: string };
  /**
   * MUT-612 (MUT-601, ADR-384): to an owner when their accountant accepts the invite. `link` is the profile's Sharing page,
   * `offLink` the mail-off page of the accountant-notices category. An account mail with its own switch: no amounts, and
   * the accountant's name is in the mail only (never on a lock screen).
   */
  'accountant-accepted': { accountantName: string; profileName: string; link: string; offLink: string };
  /**
   * MUT-2010: to each owner when a customer accepts a quote on its link. `quoteNumber` as printed (QT-0012), the name the
   * customer typed (in the mail only, never on a lock screen), `link` the quote in the portal, `offLink` the mail-off page
   * of the document-notices category. No amount.
   */
  'quote-accepted': { quoteNumber: string; acceptedName: string; profileName: string; link: string; offLink: string };
  /** MUT-2572: never the customer's note: anyone holding the link can write it. */
  'quote-changes-asked': { quoteNumber: string; profileName: string; link: string; offLink: string };
  'vat-period-client': { businessName: string; period: { kind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY'; year: number; firstMonth: number; lastMonth: number }; dueOn: CalendarDay | null; link: string; reminder: boolean; offLink: string };
  /** MUT-782: one mail a day at most to an accountant whose clients' VAT periods ended: how many. Counts only, never a client's name. */
  'vat-period-accountant-digest': { ended: number; deskLink: string; offLink: string };
  /** MUT-1002: the opt-in daily check-in; `variant` picks the deck's wording (MUT-602), `offLink` turns it off (MUT-615). */
  'daily-checkin': { variant: 1 | 2 | 3; link: string; offLink: string };
  /**
   * MUT-1072 (epic MUT-1067): to an address someone added as a receipts sender: who added it, the profile its forwards
   * file into, and the link (`{portal}/verify-sender#t={token}`, the token in the fragment) that works for `hours`.
   * Sent only to the address being added (copy deck §9.1). Not exempt from the per-recipient cap: anyone with a paid
   * plan can send it to any address, so the route caps it per address per day too.
   */
  'receipt-sender-verify': { ownerName: string; email: string; profileName: string; link: string; hours: number };
  /**
   * MUT-1073 (copy deck §9.4): to the account email of the profile's payer, at most once a month, when a forwarded
   * email is held over the month's cap: how many of how many, and the day held mail files itself (the 1st of next month).
   */
  'receipt-email-cap-reached': { used: number; cap: number; month: { year: number; month: number }; until: CalendarDay; plansLink: string | null };
  /** MUT-1073 (copy deck §9.5): to the account email of a sender whose payer has no paid plan, at most once a month. */
  /** `plansLink` null (ADR-811, payments closed): no button. */
  'receipt-email-no-plan': { plansLink: string | null };
  /** MUT-1144 (copy deck §9.6): to the payer when a plan upgrade lands: the account's receipts address as text. */
  'upgrade-confirmed': { address: string };
  /**
   * MUT-1088 (copy deck §8 `emailInGmailAsk`): to the account email of a verified sender's owner when Gmail asks to
   * confirm forwarding from it. No Google link and no code (they wait in the app): `link` opens the portal's receipts.
   */
  'receipt-email-gmail-confirm': { email: string; link: string };
  /**
   * MUT-1297 (ADR-458 decision 10): to the account email of the profile's payer, at most once a month, when emailed
   * invoice copies wait over the month's scans: how many wait, and the day they file themselves (the 1st of next month).
   */
  'invoice-copies-held': { held: number; until: CalendarDay; plansLink: string | null };
  /**
   * MUT-981 (epic MUT-977, ADR draft A): a message the person's accountant wrote, already filled for them, as plain-text
   * lines (escaped by the frame; no HTML from the accountant). Never an amount (the send refuses one, ADR-159 §5); a VAT
   * period or due date the accountant chose to name may appear. `link` opens the message; `offLink` mutes this accountant
   * by email (the mute token, accountant-messages/mute-token.ts). Reply-To is the accountant's own address.
   */
  'accountant-message': { accountantName: string; lines: string[]; link: string; offLink: string };
  /**
   * MUT-1732: to the accountant when a client writes in their conversation. The profile's name and one link to the
   * conversation; never the text or an amount. `offLink` is the accountant-notices category's mail-off page. No Reply-To:
   * replies happen in the app.
   */
  'client-message': { profileName: string; link: string; offLink: string };
  /** MUT-1563 (ADR-747 d6): which record and why (the reason chips), one button to it; never the text or an amount. `offLink` mutes this accountant by email. */
  'document-inquiry': { senderName: string; record: InquiryLabel; reasons: readonly InquiryReason[]; link: string; offLink: string };
  /**
   * MUT-1435 (epic MUT-1400, ADR-159 §5 override log): to a customer, an issued document as a link to its PDF (no attachment). It
   * names the business, the document's type and its display number (an identifier, never an amount or a date) and how long
   * the link works. The mail is in the document's language; Reply-To is the issuer's own address. No amount in the subject or the body.
   */
  'issued-document': { businessName: string; docType: IssuedDocType; documentNumber: string; link: string; validDays: number; /** MUT-2419: the core rules' version on a document issued under them, so it is named without a country's title. */ rulesVersion?: string };
  /**
   * MUT-1410 (epic MUT-1400, ADR-474 d5): to every owner of a business profile when their accountant saves a change to its
   * business details: who, which profile, and the names of the fields changed (never a value: no ID, company or file
   * number). One mail per save that changed something. `link` opens Business details; `offLink` is the accountant-notices
   * category's mail-off page.
   */
  'office-write-notice': { link: string; offLink: string };
  'tax-identity-changed': { accountantName: string; profileName: string; fields: TaxIdentityMailField[]; link: string; offLink: string };
  /**
   * MUT-1853 (ADR-541, Q4): a bookkeeper of the profile asked its owners to complete the business details issuing needs.
   * Names the bookkeeper, the profile and the missing fields, never a value. `link` opens Business details; `offLink` is
   * the accountant-notices category's mail-off page.
   */
  'tax-details-reminder': { bookkeeperName: string; profileName: string; fields: TaxIdentityMailField[]; link: string; offLink: string };
  /**
   * MUT-535 (ADR-259): the monthly summary. `month` is the month reported; `asOf` the day owed and overdue are read on;
   * one panel per profile (never empty); `yearly` (MUT-531's line) the saving in minor units of the subscription's
   * currency and the Switch link, or null; `offLink` the opt-out page, `{portal}/mail-off#{token}`.
   */
  'monthly-summary': { month: { year: number; month: number }; asOf: CalendarDay; profiles: MailSummaryProfile[]; yearly: { savings: number; currency: string; link: string } | null; offLink: string };
  /**
   * MUT-571 AC3: a profile's Tax Authority consent (90 days) ends `soon` (within `daysLeft`, 1-10, rounded up) or has
   * `ended`. `link` opens the profile's invoicing setup, whose Tax Authority step connects again. No date (ADR-159 §5).
   */
  'tax-authority-reconnect': { stage: 'soon' | 'ended'; daysLeft: number; profileName: string; link: string };
  /** MUT-1903 (ux.md Messages): nothing but the employer's name, the year and the decision; no reason, ID or content. */
  'form101-decision': { employerName: string; taxYear: number; decision: 'accepted' | 'rejected' };
  /** MUT-734 (ADR-291): a downgrade (or the move to Starter) was scheduled; the plan changes on `changesOn` (the period end). */
  'plan-change-scheduled': { plan: 'starter' | 'solo' | 'business' | 'firm'; changesOn: CalendarDay; manageLink: string };
}

/** MUT-1410: a field the tax-identity-changed mail names: a registration field or the trade name. */
export type TaxIdentityMailField = RegistrationField | 'tradeName';

/** MUT-535: an amount in one currency, as the API writes it (a canonical decimal); the template formats it. */
export interface MailMoney {
  currency: string;
  amount: string;
}

/** MUT-535: one profile's panel in the monthly summary. */
export interface MailSummaryProfile {
  name: string;
  /** The profile's overview, `{portal}/p/{id}`. */
  link: string;
  cameIn: MailMoney[];
  /** MUT-660: invoicing profiles only: what came in, split into Invoice income and Not for invoice. */
  invoiceSplit?: { invoiceIncome: MailMoney[]; notForInvoice: MailMoney[] };
  owed: MailMoney[];
  overdue: MailMoney[];
  overdueCount: number;
}

/** MUT-703: the plan an offer mail names: one on sale, or the legacy Freelancer plan. */
export type OfferMailPlan = 'freelancer' | 'solo' | 'business' | 'firm';

/** MUT-525 (D8, DD12d): the launch offer a trial mail names while it runs: its percent and last day, never an amount. */
export interface MailOffer {
  percentOff: number;
  /** The last calendar day a Checkout gets it, in Asia/Jerusalem. */
  endsOn: CalendarDay;
}

/** MUT-333: a calendar day, formatted by the template in the mail's own language. */
export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

export type MailerKind = 'resend' | 'log' | 'memory' | 'noop';

/** What a transport delivers: rendered, addressed, and keyed by a digest (never the caller's raw key). */
export interface OutgoingMail extends RenderedMail {
  to: string;
  from: string;
  replyTo: string | null;
  template: MailTemplateId;
  locale: UserLocale;
  /** sha256 of the caller's idempotency key, hex. Resend's Idempotency-Key. */
  idempotencyKey: string;
  /** ADR-279: the one-click unsubscribe headers of a mail a person can opt out of (unsubscribe.ts); absent otherwise. */
  headers?: Record<string, string>;
}

export interface MailTransport {
  readonly kind: MailerKind;
  deliver(mail: OutgoingMail): Promise<{ id: string }>;
}

export type MailTransportFailure = 'rate_limited' | 'timeout' | 'rejected' | 'unavailable' | 'network';

/** A transport that could not deliver. `status` is the provider's HTTP status when there was one. */
export class MailTransportError extends Error {
  constructor(
    readonly reason: MailTransportFailure,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'MailTransportError';
  }
}

export interface SendInput<T extends MailTemplateId> {
  to: string;
  template: T;
  locale: UserLocale;
  vars: TemplateVars[T];
  /** Stable per logical mail (e.g. `password-notice:<user>:<instant>`); the same key never sends twice. */
  idempotencyKey: string;
  /** ADR-279: List-Unsubscribe headers for a mail a person can opt out of (unsubscribeHeaders). */
  headers?: Record<string, string>;
  /** MUT-981: a reply goes to this address instead of the server's (an accountant's message: ADR-174 d6). */
  replyTo?: string;
}

export type SendResult =
  | { status: 'sent'; id: string }
  | { status: 'duplicate' }
  | { status: 'suppressed' }
  | { status: 'refused'; reason: 'UNOWNED_DOMAIN' | 'INVALID_ADDRESS' }
  | { status: 'capped'; scope: 'global' | 'recipient' }
  | { status: 'disabled' }
  | { status: 'failed'; reason: MailTransportFailure };

export interface Mailer {
  readonly kind: MailerKind;
  /** Never throws for an expected outcome; a throw is a bug (a bad link in the vars, say). */
  send<T extends MailTemplateId>(input: SendInput<T>): Promise<SendResult>;
}

/**
 * Domains we don't own and must never mail (Basel, MUT-359 comment 12412): `mutaba3a.app` is unregistered, so
 * anything sent there reaches whoever registers it. Config also refuses one as the sender or reply-to.
 */
export const UNOWNED_DOMAINS: readonly string[] = ['mutaba3a.app'];

export function isUnownedDomain(address: string): boolean {
  const domain = address.slice(address.lastIndexOf('@') + 1).toLowerCase();
  return UNOWNED_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/** One plain address: no display name, no list, no whitespace or header characters. */
const PLAIN_ADDRESS = /^[^\s@,;:<>"'()[\]\\]+@[^\s@,;:<>"'()[\]\\]+\.[^\s@,;:<>"'()[\]\\.]+$/;
export function isPlainAddress(address: string): boolean {
  return address.length <= 254 && PLAIN_ADDRESS.test(address);
}
