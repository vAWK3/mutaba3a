import type { UserLocale } from '../../repositories/ports.js';
import { mailLocale, type MailLocale } from './mail-locale.js';
import type { MailTemplateId } from '../ports.js';

/**
 * MUT-468: each customer mail's look, from the approved Claude Design mail kit (frame 1b, MUT-467): a mood (the tint
 * of the band and panels), a header picture and an icon chip. The pictures are PNG @2x in
 * src/hosted/public/mail/v<N>, served by the API at <PORTAL_ORIGIN>/mail/v<N> (eng review D2). A served folder is never rewritten:
 * changed art goes in a new folder, because sent mails keep pointing at the old one. The operator digest has no look.
 */
export type CustomerTemplateId = Exclude<MailTemplateId, 'review-digest'>;
export type Mood = 'hello' | 'safety' | 'trial' | 'goodbye';

/** Band: the full-bleed tint behind the wordmark and header art. Panel: the lighter tint of the details panel. */
export const MOODS: Record<Mood, { band: string; panel: string }> = {
  hello: { band: '#FBE5D1', panel: '#FDF1E6' },
  safety: { band: '#EAE4F6', panel: '#F4F1FA' },
  trial: { band: '#DFEBF1', panel: '#EEF4F7' },
  goodbye: { band: '#ECE7E1', panel: '#F5F1EC' },
};

type Words = Record<MailLocale, string>;
type Header =
  | 'spot-email'
  | 'empty-state'
  | 'spot-pending'
  | 'milestone-firm'
  | 'spot-lock'
  | 'spot-badge'
  | 'spot-person'
  | 'spot-calendar'
  | 'spot-schedule'
  | 'destructive-confirmation'
  // 2026-11-27: Claude Design's headers for the plans and hand-over mails (sources in assets/mail/source/).
  | 'plan-change-scheduled'
  | 'customer-setup'
  | 'customer-setup-cancelled'
  | 'accountant-unclaimed-digest';
type Chip = 'email' | 'edit' | 'pending' | 'success' | 'password' | 'lock' | 'badge' | 'person' | 'calendar' | 'schedule' | 'info' | 'delete';

/** `rtl`: the art has a direction, so Arabic mails use its mirrored `-rtl` file. */
const HEADERS: Record<Header, { rtl: boolean; alt: Words }> = {
  'spot-email': { rtl: false, alt: { en: 'An envelope in a circle', ar: 'ظرف داخل دائرة' } },
  'empty-state': { rtl: false, alt: { en: 'An envelope with an orange dot above it', ar: 'ظرف ونقطة برتقالية فوقه' } },
  'spot-pending': { rtl: false, alt: { en: 'An hourglass in a circle', ar: 'ساعة رملية داخل دائرة' } },
  'milestone-firm': { rtl: true, alt: { en: 'Three steps with a flag on top', ar: 'ثلاث درجات وعلم فوقها' } },
  'spot-lock': { rtl: false, alt: { en: 'A padlock in a circle', ar: 'قفل داخل دائرة' } },
  'spot-badge': { rtl: false, alt: { en: 'An ID card in a circle', ar: 'بطاقة هوية داخل دائرة' } },
  'spot-person': { rtl: false, alt: { en: 'A person in a circle', ar: 'شخص داخل دائرة' } },
  'spot-calendar': { rtl: false, alt: { en: 'A calendar in a circle', ar: 'تقويم داخل دائرة' } },
  'spot-schedule': { rtl: false, alt: { en: 'A clock in a circle', ar: 'ساعة داخل دائرة' } },
  'destructive-confirmation': { rtl: true, alt: { en: 'A bin with its lid open', ar: 'سلة بغطاء مفتوح' } },
  'plan-change-scheduled': { rtl: true, alt: { en: 'A calendar with one day circled', ar: 'تقويم وعليه يوم محدد بدائرة' } },
  'customer-setup': { rtl: true, alt: { en: 'A key on its way to a folder', ar: 'مفتاح في طريقه إلى ملف' } },
  'customer-setup-cancelled': { rtl: false, alt: { en: 'A folder with a padlock', ar: 'ملف عليه قفل' } },
  'accountant-unclaimed-digest': { rtl: false, alt: { en: 'Three folders in a stack', ar: 'ثلاثة ملفات فوق بعضها' } },
};

const CHIPS: Record<Chip, Words> = {
  email: { en: 'Envelope icon', ar: 'أيقونة ظرف' },
  edit: { en: 'Pencil icon', ar: 'أيقونة قلم' },
  pending: { en: 'Hourglass icon', ar: 'أيقونة ساعة رملية' },
  success: { en: 'Check mark icon', ar: 'أيقونة علامة صح' },
  password: { en: 'Password icon', ar: 'أيقونة كلمة مرور' },
  lock: { en: 'Padlock icon', ar: 'أيقونة قفل' },
  badge: { en: 'ID card icon', ar: 'أيقونة بطاقة هوية' },
  person: { en: 'Person icon', ar: 'أيقونة شخص' },
  calendar: { en: 'Calendar icon', ar: 'أيقونة تقويم' },
  schedule: { en: 'Clock icon', ar: 'أيقونة ساعة' },
  info: { en: 'Information icon', ar: 'أيقونة معلومات' },
  delete: { en: 'Bin icon', ar: 'أيقونة سلة' },
};

export interface Look {
  mood: Mood;
  header: Header;
  chip: Chip;
}

/** The approved mockup's mapping (plan §3). */
export const LOOK: Record<CustomerTemplateId, Look> = {
  'finish-signup': { mood: 'hello', header: 'spot-email', chip: 'email' },
  'finish-setup': { mood: 'hello', header: 'empty-state', chip: 'edit' },
  'account-under-review': { mood: 'hello', header: 'spot-pending', chip: 'pending' },
  'account-ready': { mood: 'hello', header: 'milestone-firm', chip: 'success' },
  'reset-password': { mood: 'safety', header: 'spot-lock', chip: 'password' },
  'password-changed': { mood: 'safety', header: 'spot-lock', chip: 'lock' },
  'passkey-added': { mood: 'safety', header: 'spot-badge', chip: 'badge' },
  'sign-in-code': { mood: 'safety', header: 'spot-lock', chip: 'password' },
  // MUT-710: the existing art only.
  'two-factor-code': { mood: 'safety', header: 'spot-lock', chip: 'password' },
  'two-factor-changed': { mood: 'safety', header: 'spot-lock', chip: 'lock' },
  'account-exists': { mood: 'safety', header: 'spot-person', chip: 'person' },
  'trial-ending-soon': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'trial-ended': { mood: 'trial', header: 'spot-schedule', chip: 'schedule' },
  'trial-locking-soon': { mood: 'trial', header: 'spot-lock', chip: 'lock' },
  'account-declined': { mood: 'goodbye', header: 'empty-state', chip: 'info' },
  'account-closing': { mood: 'goodbye', header: 'destructive-confirmation', chip: 'delete' },
  'offer-renewing-soon': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-533: the existing art only (no new pictures): Stripe trying again, then the plan's end.
  'card-failed': { mood: 'trial', header: 'spot-schedule', chip: 'schedule' },
  'card-failed-reminder': { mood: 'trial', header: 'spot-lock', chip: 'lock' },
  // MUT-534: the existing art only: the way back up.
  'comeback-offer': { mood: 'hello', header: 'milestone-firm', chip: 'success' },
  // MUT-559: an owner shares a profile with their accountant.
  'accountant-invite': { mood: 'hello', header: 'spot-email', chip: 'email' },
  // MUT-765: an account an accountant set up, and its cancelled link; MUT-767's day 3/10/30/53 reminders are this same
  // customer-setup mail. Headers: Claude Design, 2026-11-27.
  'customer-setup': { mood: 'hello', header: 'customer-setup', chip: 'edit' },
  'customer-setup-cancelled': { mood: 'safety', header: 'customer-setup-cancelled', chip: 'person' },
  // MUT-767. Header: Claude Design, 2026-11-27.
  'accountant-unclaimed-digest': { mood: 'hello', header: 'accountant-unclaimed-digest', chip: 'pending' },
  // MUT-782: a VAT period that ended on a day; the existing calendar art only (no new header drawn).
  'vat-period-client': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'vat-period-accountant-digest': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-535: a month's summary, so the calendar.
  'monthly-summary': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-571 AC3: the existing art only: a consent that ends on a day.
  'tax-authority-reconnect': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-734: a plan change on a day. Header: Claude Design, 2026-11-27.
  'plan-change-scheduled': { mood: 'trial', header: 'plan-change-scheduled', chip: 'calendar' },
};

export function isCustomerTemplate(template: MailTemplateId): template is CustomerTemplateId {
  return template in LOOK;
}

/** Where the pictures are served, under the art origin. */
/** MUT-484: v2 is the kit re-exported with transparent backgrounds and its halo (ADR-214 amendment); v1 stays for sent mails. */
export const MAIL_ART_PATH = '/mail/v2/';

const headerFile = (mood: Mood, header: Header, rtl: boolean) => `mail-header-${mood}-${header}${rtl ? '-rtl' : ''}-2x.png`;
const chipFile = (mood: Mood, chip: Chip) => `chip-${chip}-${mood}-2x.png`;

export interface Picture {
  file: string;
  alt: string;
}

/** The two pictures of a look, in a language: Arabic takes the mirrored file of art with a direction. */
export function artFor(look: Look, userLocale: UserLocale): { header: Picture; chip: Picture } {
  const locale = mailLocale(userLocale);
  const header = HEADERS[look.header];
  return {
    header: { file: headerFile(look.mood, look.header, locale === 'ar' && header.rtl), alt: header.alt[locale] },
    chip: { file: chipFile(look.mood, look.chip), alt: CHIPS[look.chip][locale] },
  };
}

/**
 * Every file a mail can point at, both directions (look.test.ts checks each ships). The folder also holds art reserved
 * for MUT-469's welcome mail (onboarding header; attach, insights, receipt and client chips), served but not yet named.
 */
export const ART_FILES: readonly string[] = [
  ...new Set(
    Object.values(LOOK).flatMap((look) => [
      headerFile(look.mood, look.header, false),
      ...(HEADERS[look.header].rtl ? [headerFile(look.mood, look.header, true)] : []),
      chipFile(look.mood, look.chip),
    ]),
  ),
];
