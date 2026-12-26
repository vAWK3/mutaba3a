import type { UserLocale } from '../../repositories/ports.js';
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

type Words = Record<UserLocale, string>;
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
  | 'accountant-unclaimed-digest'
  // MUT-1144: Claude Design's D3 wide band for the receipts-by-email mails (the Scene component's d3-band layout).
  | 'receipts-band'
  // MUT-469: the welcome's header (an open doorway and a dotted path), from the kit; the file has a mirrored version.
  | 'onboarding';
type Chip = 'email' | 'edit' | 'pending' | 'success' | 'password' | 'lock' | 'badge' | 'person' | 'calendar' | 'schedule' | 'info' | 'delete' | StepChip;
/** MUT-469: the welcome's three step icons (hello mood). `insights` has a mirrored file: its line rises toward the reading end. */
export type StepChip = 'client' | 'receipt' | 'insights';

/** `rtl`: the art has a direction, so Arabic and Hebrew mails use its mirrored `-rtl` file. */
const HEADERS: Record<Header, { rtl: boolean; alt: Words }> = {
  'spot-email': { rtl: false, alt: { en: 'An envelope in a circle', ar: 'ظرف داخل دائرة', he: 'מעטפה בתוך עיגול' } },
  'empty-state': { rtl: false, alt: { en: 'An envelope with an orange dot above it', ar: 'ظرف ونقطة برتقالية فوقه', he: 'מעטפה ונקודה כתומה מעליה' } },
  'spot-pending': { rtl: false, alt: { en: 'An hourglass in a circle', ar: 'ساعة رملية داخل دائرة', he: 'שעון חול בתוך עיגול' } },
  'milestone-firm': { rtl: true, alt: { en: 'Three steps with a flag on top', ar: 'ثلاث درجات وعلم فوقها', he: 'שלוש מדרגות ודגל מעליהן' } },
  'spot-lock': { rtl: false, alt: { en: 'A padlock in a circle', ar: 'قفل داخل دائرة', he: 'מנעול בתוך עיגול' } },
  'spot-badge': { rtl: false, alt: { en: 'An ID card in a circle', ar: 'بطاقة هوية داخل دائرة', he: 'תעודה מזהה בתוך עיגול' } },
  'spot-person': { rtl: false, alt: { en: 'A person in a circle', ar: 'شخص داخل دائرة', he: 'אדם בתוך עיגול' } },
  'spot-calendar': { rtl: false, alt: { en: 'A calendar in a circle', ar: 'تقويم داخل دائرة', he: 'לוח שנה בתוך עיגול' } },
  'spot-schedule': { rtl: false, alt: { en: 'A clock in a circle', ar: 'ساعة داخل دائرة', he: 'שעון בתוך עיגול' } },
  'destructive-confirmation': { rtl: true, alt: { en: 'A bin with its lid open', ar: 'سلة بغطاء مفتوح', he: 'פח עם מכסה פתוח' } },
  'plan-change-scheduled': { rtl: true, alt: { en: 'A calendar with one day circled', ar: 'تقويم وعليه يوم محدد بدائرة', he: 'לוח שנה ועליו יום מסומן בעיגול' } },
  'customer-setup': { rtl: true, alt: { en: 'A key on its way to a folder', ar: 'مفتاح في طريقه إلى مجلد', he: 'מפתח בדרכו אל תיקייה' } },
  'customer-setup-cancelled': { rtl: false, alt: { en: 'A folder with a padlock', ar: 'مجلد عليه قفل', he: 'תיקייה עם מנעול' } },
  'accountant-unclaimed-digest': { rtl: false, alt: { en: 'Three folders in a stack', ar: 'ثلاثة مجلدات بعضها فوق بعض', he: 'שלוש תיקיות בערימה' } },
  'onboarding': { rtl: true, alt: { en: 'An open doorway with a dotted path leading to it', ar: 'باب مفتوح ومسار منقّط يؤدي إليه', he: 'פתח פתוח ושביל מנוקד שמוביל אליו' } },
  'receipts-band': { rtl: true, alt: { en: 'An envelope on its way to a tray of receipts', ar: 'ظرف في طريقه إلى صينية إيصالات', he: 'מעטפה בדרכה אל מגש קבלות' } },
};
/** The headers drawn as a wide band (1200×300 @2x, shown 560 px wide) instead of the 150 px square art; each also has a dark file. */
const WIDE_HEADERS: ReadonlySet<Header> = new Set<Header>(['receipts-band']);

const CHIPS: Record<Chip, Words> = {
  email: { en: 'Envelope icon', ar: 'أيقونة ظرف', he: 'סמל מעטפה' },
  edit: { en: 'Pencil icon', ar: 'أيقونة قلم', he: 'סמל עיפרון' },
  pending: { en: 'Hourglass icon', ar: 'أيقونة ساعة رملية', he: 'סמל שעון חול' },
  success: { en: 'Check mark icon', ar: 'أيقونة علامة صح', he: 'סמל סימן וי' },
  password: { en: 'Password icon', ar: 'أيقونة كلمة مرور', he: 'סמל סיסמה' },
  lock: { en: 'Padlock icon', ar: 'أيقونة قفل', he: 'סמל מנעול' },
  badge: { en: 'ID card icon', ar: 'أيقونة بطاقة هوية', he: 'סמל תעודה מזהה' },
  person: { en: 'Person icon', ar: 'أيقونة شخص', he: 'סמל אדם' },
  calendar: { en: 'Calendar icon', ar: 'أيقونة تقويم', he: 'סמל לוח שנה' },
  schedule: { en: 'Clock icon', ar: 'أيقونة ساعة', he: 'סמל שעון' },
  info: { en: 'Information icon', ar: 'أيقونة معلومات', he: 'סמל מידע' },
  delete: { en: 'Bin icon', ar: 'أيقونة سلة', he: 'סמל פח' },
  client: { en: 'Client icon', ar: 'أيقونة زبون', he: 'סמל לקוח' },
  receipt: { en: 'Receipt icon', ar: 'أيقونة إيصال', he: 'סמל קבלה' },
  insights: { en: 'Rising line icon', ar: 'أيقونة خط صاعد', he: 'סמל קו עולה' },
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
  // MUT-469: the kit's welcome: the onboarding header, with the step chips under it (stepChipFor).
  welcome: { mood: 'hello', header: 'onboarding', chip: 'success' },
  'reset-password': { mood: 'safety', header: 'spot-lock', chip: 'password' },
  'password-changed': { mood: 'safety', header: 'spot-lock', chip: 'lock' },
  'passkey-added': { mood: 'safety', header: 'spot-badge', chip: 'badge' },
  'sign-in-code': { mood: 'safety', header: 'spot-lock', chip: 'password' },
  // MUT-710: the existing art only.
  'two-factor-code': { mood: 'safety', header: 'spot-lock', chip: 'password' },
  'two-factor-changed': { mood: 'safety', header: 'spot-lock', chip: 'lock' },
  'security-alert': { mood: 'safety', header: 'spot-lock', chip: 'lock' },
  'account-exists': { mood: 'safety', header: 'spot-person', chip: 'person' },
  'trial-ending-soon': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'trial-ended': { mood: 'trial', header: 'spot-schedule', chip: 'schedule' },
  'trial-locking-soon': { mood: 'trial', header: 'spot-lock', chip: 'lock' },
  'account-declined': { mood: 'goodbye', header: 'empty-state', chip: 'info' },
  'account-closing': { mood: 'goodbye', header: 'destructive-confirmation', chip: 'delete' },
  'offer-renewing-soon': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'coowner-coverage-ending': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-533: the existing art only (no new pictures): Stripe trying again, then the plan's end.
  'card-failed': { mood: 'trial', header: 'spot-schedule', chip: 'schedule' },
  'card-failed-reminder': { mood: 'trial', header: 'spot-lock', chip: 'lock' },
  // MUT-534: the existing art only: the way back up.
  'comeback-offer': { mood: 'hello', header: 'milestone-firm', chip: 'success' },
  // MUT-559: an owner shares a profile with their accountant.
  'accountant-invite': { mood: 'hello', header: 'spot-email', chip: 'email' },
  // MUT-2001: an accountant's connection request, the invite's art.
  'accountant-request': { mood: 'hello', header: 'spot-email', chip: 'email' },
  // MUT-306: an owner invites a person into their firm (existing art).
  'firm-invite': { mood: 'hello', header: 'spot-email', chip: 'email' },
  // MUT-1098: the existing art only (no new pictures): an invite to own a profile, and its acceptance.
  'owner-invite': { mood: 'hello', header: 'spot-email', chip: 'email' },
  'owner-invite-accepted': { mood: 'hello', header: 'milestone-firm', chip: 'success' },
  // MUT-834: a handover request, and its taking effect (the same existing art).
  'owner-handover': { mood: 'hello', header: 'spot-email', chip: 'email' },
  'owner-handed-over': { mood: 'hello', header: 'milestone-firm', chip: 'success' },
  // MUT-765: an account an accountant set up, and its cancelled link; MUT-767's day 3/10/30/53 reminders are this same
  // customer-setup mail. Headers: Claude Design, 2026-11-27.
  'customer-setup': { mood: 'hello', header: 'customer-setup', chip: 'edit' },
  'customer-setup-cancelled': { mood: 'safety', header: 'customer-setup-cancelled', chip: 'person' },
  // MUT-767. Header: Claude Design, 2026-11-27.
  'accountant-unclaimed-digest': { mood: 'hello', header: 'accountant-unclaimed-digest', chip: 'pending' },
  // MUT-782: a VAT period that ended on a day; the existing calendar art only (no new header drawn).
  // MUT-613: the existing art only: a period that is ready for the accountant.
  'period-ready': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-614: the existing art only: a request waiting for the owner.
  'receipts-requested': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-612: the invite's own art, the loop closing.
  'accountant-accepted': { mood: 'hello', header: 'spot-email', chip: 'success' },
  'quote-accepted': { mood: 'hello', header: 'spot-email', chip: 'success' },
  'quote-changes-asked': { mood: 'hello', header: 'spot-email', chip: 'success' },
  'vat-period-client': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'vat-period-accountant-digest': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-1072: confirm an address for receipts by email; the existing email art only (D3's header is MUT-1071's brief).
  'receipt-sender-verify': { mood: 'hello', header: 'receipts-band', chip: 'email' },
  // MUT-1002: the existing calendar art only (no new header drawn).
  'daily-checkin': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-1073: the cap notice and the paid-plans notice; existing art only (the epic's header is MUT-1071's brief).
  'receipt-email-cap-reached': { mood: 'trial', header: 'receipts-band', chip: 'calendar' },
  'invoice-copies-held': { mood: 'trial', header: 'receipts-band', chip: 'calendar' },
  'receipt-email-no-plan': { mood: 'hello', header: 'receipts-band', chip: 'email' },
  // MUT-1088: Gmail's forwarding request; the existing email art only.
  // MUT-1144: the upgrade's confirmation carries the D3 band too.
  'upgrade-confirmed': { mood: 'hello', header: 'receipts-band', chip: 'success' },
  'receipt-email-gmail-confirm': { mood: 'hello', header: 'receipts-band', chip: 'email' },
  // MUT-981: a message from the person's accountant; the existing email art only.
  'accountant-message': { mood: 'hello', header: 'spot-email', chip: 'email' },
  'client-message': { mood: 'hello', header: 'spot-email', chip: 'email' },
  'document-inquiry': { mood: 'hello', header: 'spot-email', chip: 'email' },
  // MUT-1435: a document sent to a customer; the existing email art only.
  'issued-document': { mood: 'hello', header: 'spot-email', chip: 'email' },
  // MUT-1104: the pilot's end, on a day; the existing calendar art only (Starter's start the schedule).
  'pilot-end-d30': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'pilot-end-d14': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'pilot-end-d7': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'pilot-end-d1': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'pilot-end-end': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'pilot-end-grace-over': { mood: 'trial', header: 'spot-schedule', chip: 'schedule' },
  // MUT-1355: the accountant's trial ends; the same looks as the pilot's end.
  'accountant-trial-ending': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'accountant-trial-ended': { mood: 'trial', header: 'spot-schedule', chip: 'schedule' },
  // MUT-1233: the monthly product news; the existing email art only (no new picture).
  'product-news': { mood: 'hello', header: 'spot-email', chip: 'email' },
  // MUT-2053: the same existing art until MUT-2055's guide card.
  'weekly-guide': { mood: 'hello', header: 'spot-email', chip: 'email' },
  // MUT-1374: the support desk's mail; the existing art only (acknowledgement and reply: email; the operators' alerts: the clock).
  'support-received': { mood: 'hello', header: 'spot-email', chip: 'email' },
  'support-reply': { mood: 'hello', header: 'spot-email', chip: 'email' },
  'support-alert-p1': { mood: 'trial', header: 'spot-schedule', chip: 'schedule' },
  'support-nudge': { mood: 'trial', header: 'spot-schedule', chip: 'schedule' },
  // MUT-1246: Monday's numbers, a week on the calendar.
  'support-digest': { mood: 'trial', header: 'spot-schedule', chip: 'schedule' },
  'support-weekly': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-1245: a call's alerts to operators; the clock and the calendar.
  'support-call-booked': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'support-call-reminder': { mood: 'trial', header: 'spot-schedule', chip: 'schedule' },
  // MUT-2259: the existing art only (items waiting for him).
  'review-open': { mood: 'hello', header: 'spot-pending', chip: 'pending' },
  // MUT-1212: a window on a day; the existing calendar art only.
  // MUT-1852: the welcome's look (the doorway and the success chip) for the one-time mail to earlier accounts.
  'earlier-setup': { mood: 'hello', header: 'onboarding', chip: 'success' },
  'earlier-welcome': { mood: 'hello', header: 'onboarding', chip: 'success' },
  'move-notice': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-535: a month's summary, so the calendar.
  'monthly-summary': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  // MUT-571 AC3: the existing art only: a consent that ends on a day.
  'tax-authority-reconnect': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'form101-decision': { mood: 'hello', header: 'spot-pending', chip: 'pending' },
  // MUT-734: a plan change on a day. Header: Claude Design, 2026-11-27.
  'plan-change-scheduled': { mood: 'trial', header: 'plan-change-scheduled', chip: 'calendar' },
  // MUT-1410: the accountant changed the business details; the existing art only (no new picture).
  'tax-identity-changed': { mood: 'hello', header: 'spot-email', chip: 'edit' },
  // MUT-1853: the bookkeeper's reminder to complete the business details; the existing art only (no new picture).
  'tax-details-reminder': { mood: 'hello', header: 'spot-email', chip: 'edit' },
  // MUT-1873: the accountant can now add and edit; the existing art only.
  'office-write-notice': { mood: 'hello', header: 'spot-email', chip: 'edit' },
  // MUT-1356: a card trial's reminders (the calendar, then the clock on its last day) and its first charge; existing art only.
  'card-trial-7-days': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'card-trial-3-days': { mood: 'trial', header: 'spot-calendar', chip: 'calendar' },
  'card-trial-last-day': { mood: 'trial', header: 'spot-schedule', chip: 'schedule' },
  'card-trial-charged': { mood: 'hello', header: 'milestone-firm', chip: 'success' },
};

export function isCustomerTemplate(template: MailTemplateId): template is CustomerTemplateId {
  return template in LOOK;
}

/** Where the pictures are served, under the art origin. */
/** MUT-484: v2 is the kit re-exported with transparent backgrounds and its halo (ADR-214 amendment); v1 stays for sent mails. */
export const MAIL_ART_PATH = '/mail/v2/';

const headerFile = (mood: Mood, header: Header, rtl: boolean) => `mail-header-${mood}-${header}${rtl ? '-rtl' : ''}-2x.png`;
/** MUT-1144: the band is transparent, so it has no mood in its name; light and dark, each with a mirrored file. */
const bandFile = (header: Header, rtl: boolean, dark: boolean) => `mail-band-${header.replace(/-band$/, '')}${dark ? '-dark' : ''}${rtl ? '-rtl' : ''}-2x.png`;
const chipFile = (mood: Mood, chip: Chip, rtl = false) => `chip-${chip}-${mood}${rtl ? '-rtl' : ''}-2x.png`;

export interface Picture {
  file: string;
  alt: string;
  /** MUT-1144: a wide band: drawn at the card's width, and the file a dark-mode client shows instead. */
  wide?: { darkFile: string };
}

/** MUT-469: a welcome step's icon in a language; Arabic and Hebrew take the mirrored `insights` file. */
export function stepChipFor(chip: StepChip, userLocale: UserLocale): Picture {
  const mirrored = chip === 'insights' && (userLocale === 'ar' || userLocale === 'he');
  return { file: chipFile('hello', chip, mirrored), alt: CHIPS[chip][userLocale] };
}

/** The two pictures of a look, in a language: Arabic and Hebrew take the mirrored file of art with a direction. */
export function artFor(look: Look, userLocale: UserLocale): { header: Picture; chip: Picture } {
  const locale = userLocale;
  const header = HEADERS[look.header];
  const mirrored = (locale === 'ar' || locale === 'he') && header.rtl;
  if (WIDE_HEADERS.has(look.header)) {
    return { header: { file: bandFile(look.header, mirrored, false), alt: header.alt[locale], wide: { darkFile: bandFile(look.header, mirrored, true) } }, chip: { file: chipFile(look.mood, look.chip), alt: CHIPS[look.chip][locale] } };
  }
  return {
    header: { file: headerFile(look.mood, look.header, mirrored), alt: header.alt[locale] },
    chip: { file: chipFile(look.mood, look.chip), alt: CHIPS[look.chip][locale] },
  };
}

export type StoreId = 'app-store' | 'google-play';

/**
 * MUT-1805: the official store badges for the welcome mail (MUT-469), from the stores' own marketing pages, never redrawn,
 * recoloured or cropped. @2x PNGs; `width` and `height` are what the mail draws them at (css px), the file's size / 2.
 *
 *   App Store   tools.applemediaservices.com/api/badges/download-on-the-app-store/black/<en-us>?size=250x83, the SVG
 *               rendered 2x as a PNG (rsvg-convert, no other change). Downloaded 2026-12-12.
 *   Google Play play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png, scaled to 119 px high
 *               (the badge 80 px inside Google's own clear space, which the file keeps). Downloaded 2026-12-12.
 *
 * Every locale's mail uses the English badges (Basel, 2026-12-12: "for store badges it's ok just use the english ones"), so
 * the Arabic and Hebrew badge files are gone. `alt` is the text printed on the badge.
 */
export const STORE_BADGES: Record<StoreId, { file: string; alt: string; width: number; height: number }> = {
  'app-store': { file: 'badge-app-store-en-2x.png', alt: 'Download on the App Store', width: 120, height: 40 },
  'google-play': { file: 'badge-google-play-en-2x.png', alt: 'Get it on Google Play', width: 154, height: 60 },
};

/**
 * Every file a mail can point at, both directions (look.test.ts checks each ships). The folder also holds art reserved
 * for later mails (the attach chips), served but not yet named.
 */
export const ART_FILES: readonly string[] = [
  ...new Set([
    ...Object.values(STORE_BADGES).map((badge) => badge.file),
    // MUT-1852: the earlier-welcome how-to's four drawings, each with its mirrored file (scripts/mail-step-art.mjs).
    ...[1, 2, 3, 4].flatMap((n) => [`step-record-${n}-2x.png`, `step-record-${n}-rtl-2x.png`]),
    ...(['client', 'receipt', 'insights'] as const).flatMap((chip) => (['en', 'ar'] as const).map((locale) => stepChipFor(chip, locale).file)),
    ...Object.values(LOOK).flatMap((look) => [
      ...(WIDE_HEADERS.has(look.header)
        ? [false, true].flatMap((dark) => [bandFile(look.header, false, dark), bandFile(look.header, true, dark)])
        : [headerFile(look.mood, look.header, false), ...(HEADERS[look.header].rtl ? [headerFile(look.mood, look.header, true)] : [])]),
      chipFile(look.mood, look.chip),
    ]),
  ]),
];
