import type { UserLocale } from '../../repositories/ports.js';
import type { RenderedMail } from '../ports.js';
import { artFor, MAIL_ART_PATH, MOODS, STORE_BADGES, stepChipFor, type Look, type StepChip, type StoreId } from './look.js';

/**
 * The one frame every mail is drawn in (brief §8.4; MUT-468 frame 1b "full-bleed"): one language per mail,
 * `<html lang dir>`, tables and inline styles only, system fonts, Brand v2's AAA light inks (src/styles/brand/
 * mutaba3a-theme.css, as hex because mail clients drop custom properties). A customer mail's mood tints a band that
 * runs edge to edge behind the wordmark and header art; the white card rises out of it with the chip and headline.
 * Pictures come only from `<artOrigin><MAIL_ART_PATH>` (static, the same URL for everyone, ADR override of §8.4) and every
 * one has alt text, so a mail with images off still reads fully. A link is a button plus its raw URL in
 * `<bdi dir="ltr">` for copying (ADR-101). Every interpolated value is escaped here, so a template never writes raw HTML.
 */
const INK = '#392F4B';
/** Only ever on the white surface or the canvas: it misses 7:1 on the mood tints (MUT-468 plan §5 test 6). */
export const SECONDARY_INK = '#564E68';
const LINK = '#4D387E';
const SURFACE = '#FFFCF7';
const CANVAS = '#FCF6ED';
const LINE = '#E6E2ED';
const ON_LINK = '#FFFFFF';
/** The brand's amber dot beside the wordmark and in the footer divider; decoration, never text. */
const NUQTA = '#E89960';
const FONTS: Record<UserLocale, string> = {
  he: "'IBM Plex Sans Hebrew', Arial, 'Arial Hebrew', sans-serif",
  ar: "-apple-system, 'Segoe UI', Tahoma, 'Geeza Pro', 'Noto Naskh Arabic', Arial, sans-serif",
  en: "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
};
/** The header art is drawn at a fixed 150 px (plan D6: no media queries), from its 320 px file. */
const HEADER_PX = 150;
/** The chip at half its 80 px @2x file. */
const CHIP_PX = 40;
const CARD_MAX_PX = 560;
/** Outlook desktop ignores max-width; these conditional comments hold the card at CARD_MAX_PX there. */
const MSO_OPEN = `<!--[if mso]><table role="presentation" width="${CARD_MAX_PX}" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`;
const MSO_CLOSE = '<!--[if mso]></td></tr></table><![endif]-->';

/** Every text colour the frame puts on a background, for the contrast test. */
export const TEXT_PAIRS: ReadonlyArray<{ fg: string; bg: string; where: string }> = [
  { fg: INK, bg: SURFACE, where: 'card text' },
  { fg: SECONDARY_INK, bg: SURFACE, where: 'card hint, note' },
  { fg: LINK, bg: SURFACE, where: 'card links' },
  { fg: ON_LINK, bg: LINK, where: 'button label' },
  { fg: INK, bg: CANVAS, where: 'wordmark and footer line (plain mail)' },
  { fg: SECONDARY_INK, bg: CANVAS, where: 'footer' },
  { fg: LINK, bg: CANVAS, where: 'footer Privacy link' },
  ...Object.entries(MOODS).flatMap(([mood, { band, panel }]) => [
    { fg: INK, bg: band, where: `${mood} band wordmark` },
    { fg: INK, bg: panel, where: `${mood} details panel` },
  ]),
];

/** MUT-400: the product's name in each language. */
export const BRAND_NAME: Record<UserLocale, string> = { en: 'MTB3A', ar: 'متابعة', he: 'MTB3A' };

/** A piece of a paragraph: plain text, or a value that reads left-to-right inside any language (an address, a command); with `href`, a link. */
export type Inline = string | { ltr: string; href?: string } | { mailto: string };

export interface MailBody {
  subject: string;
  /** MUT-468: the inbox preview line, hidden in the mail. Customer mails only. */
  preheader?: string;
  /** MUT-468: the headline under the chip. Customer mails only. */
  headline?: string;
  /** Paragraphs before the button. */
  intro: Inline[][];
  /**
   * MUT-468: label/value rows in a tinted panel (the passkey's name, the deletion day), also in the text part. Values
   * are plain text, isolated in a `<bdi>` so a name in either script reads right inside the other (no links on a tint).
   */
  details?: { label: string; value: string }[];
  /** MUT-618: a one-time code, shown large, left to right and spaced, on a tinted panel (and on its own line in the text part). */
  code?: string;
  action?: { label: string; href: string };
  /** A second, quieter link under the button. */
  secondary?: { label: string; href: string } | { label: string; href: string }[];
  /**
   * MUT-535: titled panels after the intro, one per profile: its name, label/value rows on the mood's tint (as
   * `details`), and a link under them. Titles and values are isolated in a `<bdi>`.
   */
  sections?: { title: string; rows: { label: string; value: string }[]; link?: { label: string; href: string } }[];
  /** MUT-2621: the panels come after `details`, not before them: they are about something else than the mail's own rows. */
  sectionsLast?: boolean;
  /** MUT-535: a mail the person can turn off says how, in the footer: `text`, the `label` link, then `after`. */
  optOut?: { text: string; label: string; href: string; after: string };
  /** Communications Law s.30A: an advertisement names its sender (name, address, contact) in the message. */
  sender?: string;
  /** MUT-2055 (layout M1, the guide card): the guide's picture, centred above the button; a file under MAIL_ART_PATH, its alt text. */
  picture?: { file: string; alt: string };
  /** MUT-2053: the footer says only who it was sent to, Privacy and the way out: neither a service mail nor marked an advertisement (ADR-602 d1). */
  plainFooter?: boolean;
  /**
   * MUT-469: numbered first steps after the button: each its icon, the number as text (so the order survives images
   * off), and a link, or the one button (`button`). Every link also shows its raw URL, as everywhere (ADR-101).
   */
  steps?: { chip: StepChip; label: string; href: string; button?: boolean }[];
  /**
   * MUT-1852: a short how-to: a title, then numbered steps, each its drawing (a file under MAIL_ART_PATH, `rtl` for the mirrored one),
   * its words and the drawing's alt text, and a closing note. The number is text, so the order survives images off.
   */
  walkthrough?: { title: string; steps: { text: string; file: string; alt: string }[]; note?: string };
  /** MUT-469: a line and the official store badges (look.ts `STORE_BADGES`), each linking its store. */
  apps?: { line: string; stores: { store: StoreId; href: string }[] };
  /** MUT-469: the human close: an invitation to reply, and who signs. */
  signoff?: { text: string; signed: string };
  /** The note under a rule after the button (what to do if this wasn't you). */
  outro?: Inline[][];
}

/** MUT-468 (F3): a customer mail always has its preview line and headline. */
export interface CustomerMailBody extends MailBody {
  preheader: string;
  headline: string;
}

/** What the mailer adds around a template's words: the recipient, and where the pictures and the website are. */
export interface MailFrame {
  to?: string | undefined;
  /** PORTAL_ORIGIN: the pictures are served from `<artOrigin><MAIL_ART_PATH>`. Unset = no pictures. */
  artOrigin?: string | undefined;
  /** WEBSITE_ORIGIN: the footer's Privacy link. Unset = no Privacy link. */
  websiteOrigin?: string | undefined;
}

const COPY_HINT: Record<UserLocale, string> = {
  en: "If the button doesn't work, copy this link into your browser:",
  ar: 'إذا لم يعمل الزر، انسخ هذا الرابط إلى متصفحك:',
  he: 'אם הכפתור לא עובד, יש להעתיק את הקישור הזה לדפדפן:',
};
const FOOTER: Record<UserLocale, string> = {
  en: 'You received this email because of an action on your MTB3A account. MTB3A never asks for your password by email.',
  ar: 'وصلتك هذه الرسالة بسبب إجراء على حسابك في متابعة. لن تطلب منك متابعة كلمة المرور عبر البريد الإلكتروني أبدًا.',
  he: 'הודעה זו נשלחה בעקבות פעולה בחשבון MTB3A שלכם. MTB3A לעולם לא מבקשת סיסמה בדוא״ל.',
};
const SAFE: Record<UserLocale, string> = {
  en: 'MTB3A never asks for your password by email.',
  ar: 'لن تطلب منك متابعة كلمة المرور عبر البريد الإلكتروني أبدًا.',
  he: 'MTB3A לעולם לא מבקשת סיסמה בדוא״ל.',
};
const SERVICE: Record<UserLocale, string> = {
  en: 'This is a service email about your MTB3A account',
  ar: 'هذه رسالة خدمة تخص حسابك في متابعة',
  he: 'זוהי הודעת שירות על חשבון MTB3A שלכם',
};
/** Communications Law s.30A: an advertisement (one that names its sender) calls itself promotional, never a service email. */
const PROMOTIONAL: Record<UserLocale, string> = {
  en: 'This is a promotional email from MTB3A',
  ar: 'هذه رسالة إعلانية من متابعة',
  he: 'זוהי הודעה שיווקית מ-MTB3A',
};
const SENT_TO: Record<UserLocale, string> = { en: ', sent to ', ar: '، أُرسلت إلى ', he: ', נשלחה אל ' };
/** `SENT_TO` on its own line. */
const SENT_TO_LINE: Record<UserLocale, string> = { en: 'Sent to ', ar: 'أُرسلت إلى ', he: 'נשלחה אל ' };
const PRIVACY: Record<UserLocale, string> = { en: 'Privacy', ar: 'الخصوصية', he: 'פרטיות' };

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Only http(s) links reach a mail; anything else is a caller bug. */
function checkedHref(href: string): string {
  if (!/^https?:\/\/[^\s]+$/.test(href)) throw new Error(`mail link must be an absolute http(s) URL, got ${JSON.stringify(href.slice(0, 40))}`);
  return href;
}

/** MUT-1852: the button may open a new mail (`mailto:<address>`); every other link is http(s). */
function checkedActionHref(href: string): string {
  return /^mailto:[^\s?]+$/.test(href) ? href : checkedHref(href);
}

/** An origin from config, without any path or trailing slash. */
const originOf = (value: string): string => new URL(checkedHref(value)).origin;

/**
 * A printed link: its token has no space to wrap at, so without this the mail grows wider than the phone.
 * `word-break`, which Outlook's Word engine also honours, on a span: some clients drop attributes from `<bdi>`.
 */
const printedUrl = (href: string) => `<span style="word-break:break-all;"><bdi dir="ltr">${escapeHtml(href)}</bdi></span>`;

function inlineHtml(part: Inline): string {
  if (typeof part === 'string') return escapeHtml(part);
  if ('ltr' in part) {
    const value = part.ltr === part.href ? printedUrl(part.ltr) : `<bdi dir="ltr">${escapeHtml(part.ltr)}</bdi>`;
    return part.href ? `<a href="${escapeHtml(checkedHref(part.href))}" style="color:${LINK};">${value}</a>` : value;
  }
  return `<a href="mailto:${escapeHtml(part.mailto)}" style="color:${LINK};"><bdi dir="ltr">${escapeHtml(part.mailto)}</bdi></a>`;
}

function inlineText(part: Inline): string {
  if (typeof part === 'string') return part;
  return 'ltr' in part ? part.ltr : part.mailto;
}

const paragraphHtml = (parts: Inline[], color = INK) => `<p style="margin:0 0 16px;color:${color};">${parts.map(inlineHtml).join('')}</p>`;

const img = (src: string, alt: string, px: number, margin: string) =>
  `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="${px}" height="${px}" style="display:block;margin:${margin};border:0;width:${px}px;height:${px}px;">`;

/**
 * MUT-1144: Claude Design's D3 wide band: the 1200×300 file shown at the card's 560 px (never wider than the screen),
 * with the dark file for a client that honours `prefers-color-scheme` through <picture>; the rest show the light one.
 */
const BAND_PX = CARD_MAX_PX;
function bandPicture(src: string, darkSrc: string, alt: string): string {
  const px = `width="${BAND_PX}" height="${BAND_PX / 4}" style="display:block;margin:0 auto;border:0;width:100%;max-width:${BAND_PX}px;height:auto;"`;
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="${escapeHtml(darkSrc)}"><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" ${px}></picture>`;
}

/** The wordmark: the product's name and the amber dot. */
function wordmark(locale: UserLocale): string {
  return [
    '<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0"><tr>',
    `<td style="font-size:20px;line-height:24px;font-weight:700;color:${INK};">${escapeHtml(BRAND_NAME[locale])}</td>`,
    '<td width="6" style="width:6px;"></td>',
    `<td valign="middle"><div style="width:8px;height:8px;border-radius:4px;background:${NUQTA};font-size:0;line-height:0;"></div></td>`,
    '</tr></table>',
  ].join('');
}

/** The band (tinted for a customer mail, canvas for the digest): wordmark, header art, then the card's top with chip and headline. */
function top(locale: UserLocale, body: MailBody, look: Look | undefined, artOrigin: string | undefined): string {
  const band = look ? MOODS[look.mood].band : CANVAS;
  const art = look && artOrigin ? artFor(look, locale) : null;
  const artUrl = (file: string) => `${artOrigin}${MAIL_ART_PATH}${file}`;
  return [
    `<tr><td align="center" bgcolor="${band}" style="background:${band};padding:32px 16px 0;">`,
    MSO_OPEN,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:${CARD_MAX_PX}px;">`,
    `<tr><td align="center" style="padding-bottom:16px;">${wordmark(locale)}</td></tr>`,
    ...(art ? [`<tr><td align="center" style="padding-bottom:8px;">${art.header.wide ? bandPicture(artUrl(art.header.file), artUrl(art.header.wide.darkFile), art.header.alt) : img(artUrl(art.header.file), art.header.alt, HEADER_PX, '0 auto')}</td></tr>`] : []),
    ...(body.headline
      ? [
          `<tr><td align="center" bgcolor="${SURFACE}" style="background:${SURFACE};border:1px solid ${LINE};border-bottom:0;border-radius:16px 16px 0 0;padding:36px 32px 4px;">`,
          ...(art ? [img(artUrl(art.chip.file), art.chip.alt, CHIP_PX, '0 auto 14px')] : []),
          `<h1 style="margin:0;font-size:24px;line-height:1.3;font-weight:700;color:${INK};text-align:center;">${escapeHtml(body.headline)}</h1>`,
          '</td></tr>',
        ]
      : []),
    '</table>',
    MSO_CLOSE,
    '</td></tr>',
  ].join('\n');
}

const buttonHtml = (label: string, href: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0;"><tr><td align="center" bgcolor="${LINK}" style="background:${LINK};border-radius:10px;"><a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 28px;font-size:16px;line-height:20px;font-weight:700;color:${ON_LINK};text-decoration:none;">${escapeHtml(label)}</a></td></tr></table>`;

/** MUT-469: the numbered steps; rows of icon, then the number and its link (or the one button) over the raw URL. */
function stepsBlock(steps: NonNullable<MailBody['steps']>, locale: UserLocale, artOrigin: string | undefined): string {
  const row = (step: (typeof steps)[number], index: number) => {
    const href = checkedHref(step.href);
    const chip = stepChipFor(step.chip, locale);
    const picture = artOrigin ? img(`${artOrigin}${MAIL_ART_PATH}${chip.file}`, chip.alt, CHIP_PX, '0') : '';
    const lead = step.button
      ? `<div style="margin:0 0 6px;"><span style="font-weight:700;color:${SECONDARY_INK};">${index + 1}</span></div>${buttonHtml(step.label, href)}`
      : `<span style="font-weight:700;color:${SECONDARY_INK};">${index + 1}</span>&nbsp; <a href="${escapeHtml(href)}" style="color:${LINK};font-weight:700;">${escapeHtml(step.label)}</a>`;
    return `<tr><td width="56" valign="top" style="width:56px;padding:0 0 18px;">${picture}</td><td valign="top" style="padding:0 0 18px;font-size:16px;line-height:1.5;">${lead}<br><span style="font-size:12px;color:${SECONDARY_INK};">${printedUrl(href)}</span></td></tr>`;
  };
  return `<table data-steps role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 8px;">${steps.map(row).join('')}</table>`;
}

const WALKTHROUGH_PX = 96;
/** The guide card's picture, drawn at 160×128 from its 320×256 file. */
const CARD_PICTURE = { w: 160, h: 128 };

/** MUT-1852: the how-to block: each step a row of its drawing and the number with its words. */
function walkthroughBlock(w: NonNullable<MailBody['walkthrough']>, artOrigin: string | undefined, align: string): string {
  const row = (step: (typeof w.steps)[number], index: number) => {
    const picture = artOrigin ? img(`${artOrigin}${MAIL_ART_PATH}${step.file}`, step.alt, WALKTHROUGH_PX, '0') : '';
    return `<tr><td width="${WALKTHROUGH_PX + 16}" valign="middle" style="width:${WALKTHROUGH_PX + 16}px;padding:0 0 12px;">${picture}</td><td valign="middle" style="padding:0 0 12px;font-size:16px;line-height:1.5;text-align:${align};"><span style="font-weight:700;color:${SECONDARY_INK};">${index + 1}</span>&nbsp; ${escapeHtml(step.text)}</td></tr>`;
  };
  return [
    `<p data-walkthrough-title style="margin:16px 0 8px;font-weight:700;color:${INK};">${escapeHtml(w.title)}</p>`,
    `<table data-walkthrough role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 8px;">${w.steps.map(row).join('')}</table>`,
    ...(w.note ? [`<p style="margin:0 0 16px;font-size:14px;color:${SECONDARY_INK};">${escapeHtml(w.note)}</p>`] : []),
  ].join('\n');
}

/** MUT-469: the apps line and the official badges (a text link with the badge's words when no art origin is set). */
function appsBlock(apps: NonNullable<MailBody['apps']>, artOrigin: string | undefined): string {
  const badges = apps.stores.map(({ store, href }) => {
    const badge = STORE_BADGES[store];
    const link = checkedHref(href);
    const inner = artOrigin
      ? `<img src="${escapeHtml(`${artOrigin}${MAIL_ART_PATH}${badge.file}`)}" alt="${escapeHtml(badge.alt)}" width="${badge.width}" height="${badge.height}" style="display:block;border:0;width:${badge.width}px;height:${badge.height}px;">`
      : escapeHtml(badge.alt);
    return `<td valign="middle" style="padding:0 12px 0 0;"><a href="${escapeHtml(link)}" style="color:${LINK};">${inner}</a></td>`;
  });
  return `<p data-apps style="margin:16px 0 4px;font-weight:700;color:${INK};">${escapeHtml(apps.line)}</p><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr>${badges.join('')}</tr></table>`;
}

function details(rows: NonNullable<MailBody['details']>, look: Look | undefined, align: string): string {
  const panel = look ? MOODS[look.mood].panel : CANVAS;
  const cell = (content: string, weight: number) =>
    `<td valign="top" style="padding:8px 16px;font-size:14px;line-height:1.5;font-weight:${weight};color:${INK};text-align:${align};">${content}</td>`;
  return [
    `<table data-details role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${panel}" style="background:${panel};border-radius:12px;margin:4px 0 24px;">`,
    ...rows.map((row) => `<tr>${cell(escapeHtml(row.label), 700)}${cell(`<bdi>${escapeHtml(row.value)}</bdi>`, 400)}</tr>`),
    '</table>',
  ].join('');
}

/** MUT-618: the code in large spaced digits, left to right in either language, on the mood's panel (INK on panel, TEXT_PAIRS). */
function codeBlock(code: string, look: Look | undefined): string {
  const panel = look ? MOODS[look.mood].panel : CANVAS;
  return [
    `<table data-code role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${panel}" style="background:${panel};border-radius:12px;margin:4px 0 24px;">`,
    `<tr><td align="center" dir="ltr" style="padding:20px 16px;font-family:Menlo,Consolas,'Courier New',monospace;font-size:34px;line-height:40px;font-weight:700;letter-spacing:8px;color:${INK};text-align:center;"><bdi dir="ltr">${escapeHtml(code)}</bdi></td></tr>`,
    '</table>',
  ].join('');
}

function section(entry: NonNullable<MailBody['sections']>[number], look: Look | undefined, align: string): string {
  const link = entry.link ? { label: entry.link.label, href: checkedHref(entry.link.href) } : null;
  return [
    `<h2 data-section style="margin:8px 0 8px;font-size:18px;line-height:1.4;font-weight:700;color:${INK};"><bdi>${escapeHtml(entry.title)}</bdi></h2>`,
    details(entry.rows, look, align).replace('margin:4px 0 24px;', 'margin:4px 0 8px;'),
    // As every link in a mail, also shown to copy (the profile's id makes it long, so small and quiet).
    ...(link ? [`<p style="margin:0 0 24px;font-size:15px;"><a href="${escapeHtml(link.href)}" style="color:${LINK};font-weight:700;">${escapeHtml(link.label)}</a><br><span style="font-size:12px;color:${SECONDARY_INK};">${printedUrl(link.href)}</span></p>`] : []),
  ].join('');
}

function footer(locale: UserLocale, frame: MailFrame, { optOut, sender, plainFooter }: Pick<MailBody, 'optOut' | 'sender' | 'plainFooter'>): string {
  const kind = escapeHtml((sender ? PROMOTIONAL : SERVICE)[locale]);
  const to = frame.to ? `<bdi dir="ltr">${escapeHtml(frame.to)}</bdi>` : null;
  const service = plainFooter ? to && `${SENT_TO_LINE[locale]}${to}` : to ? `${kind}${SENT_TO[locale]}${to}.` : `${kind}.`;
  const privacy = frame.websiteOrigin ? `${originOf(frame.websiteOrigin)}/privacy?lang=${locale}` : null;
  return [
    '<tr><td align="center" style="padding:28px 24px 0;text-align:center;">',
    `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 12px;"><tr><td><div style="width:6px;height:6px;border-radius:3px;background:${NUQTA};font-size:0;line-height:0;"></div></td></tr></table>`,
    ...(plainFooter ? [] : [`<p style="margin:0 0 8px;font-size:14px;line-height:1.55;font-weight:700;color:${INK};">${escapeHtml(SAFE[locale])}</p>`]),
    ...(service ? [`<p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:${SECONDARY_INK};">${service}</p>`] : []),
    ...(sender ? [`<p data-sender style="margin:0 0 8px;font-size:13px;line-height:1.6;color:${SECONDARY_INK};">${escapeHtml(sender)}</p>`] : []),
    ...(optOut
      ? [`<p data-opt-out style="margin:0 0 8px;font-size:13px;line-height:1.6;color:${SECONDARY_INK};">${escapeHtml(optOut.text)} <a href="${escapeHtml(checkedHref(optOut.href))}" style="color:${LINK};">${escapeHtml(optOut.label)}</a> ${escapeHtml(optOut.after)}<br>${printedUrl(checkedHref(optOut.href))}</p>`]
      : []),
    ...(privacy ? [`<p style="margin:0;font-size:13px;line-height:1.6;"><a href="${escapeHtml(privacy)}" style="color:${LINK};">${escapeHtml(PRIVACY[locale])}</a></p>`] : []),
    '</td></tr>',
  ].join('\n');
}

const sectionsText = (body: MailBody): string[] =>
  (body.sections ?? []).flatMap((entry) => [entry.title, ...entry.rows.map((row) => `${row.label}: ${row.value}`), ...(entry.link ? [`${entry.link.label}: ${entry.link.href}`] : []), '']);

export function renderLayout(userLocale: UserLocale, body: MailBody, look?: Look, frame: MailFrame = {}): RenderedMail {
  const locale = userLocale;
  const rtl = locale === 'ar' || locale === 'he';
  const dir = rtl ? 'rtl' : 'ltr';
  const align = rtl ? 'right' : 'left';
  const action = body.action ? { label: body.action.label, href: checkedActionHref(body.action.href) } : null;
  const secondary = (body.secondary ? (Array.isArray(body.secondary) ? body.secondary : [body.secondary]) : []).map((link) => ({ label: link.label, href: checkedHref(link.href) }));
  const artOrigin = frame.artOrigin ? originOf(frame.artOrigin) : undefined;
  const cardTop = body.headline ? 'border-top:0;border-radius:0 0 16px 16px;padding:20px 32px 32px' : 'border-radius:16px;padding:32px';

  const html = [
    '<!doctype html>',
    `<html lang="${locale}" dir="${dir}">`,
    // MUT-468: `light only`, not `light`: Apple Mail treats a bare `light` as a preference and still repaints the mail
    // dark around the opaque art. Gmail's and Outlook's dark modes ignore any opt-out (MUT-484 handles those).
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">',
    `<title>${escapeHtml(body.subject)}</title></head>`,
    `<body style="margin:0;padding:0;background:${CANVAS};color-scheme:light only;">`,
    ...(body.preheader
      ? [`<div data-preheader style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${CANVAS};opacity:0;">${escapeHtml(body.preheader)}${'&#847;&zwnj;&nbsp;'.repeat(40)}</div>`]
      : []),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="${dir}" style="background:${CANVAS};color-scheme:light only;font-family:${FONTS[locale]};color:${INK};">`,
    top(locale, body, look, artOrigin),
    `<tr><td align="center" style="padding:0 16px 32px;">`,
    MSO_OPEN,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:${CARD_MAX_PX}px;">`,
    `<tr><td dir="${dir}" bgcolor="${SURFACE}" style="background:${SURFACE};border:1px solid ${LINE};${cardTop};font-size:16px;line-height:1.6;color:${INK};text-align:${align};">`,
    ...body.intro.map((p) => paragraphHtml(p)),
    ...(body.sectionsLast ? [] : (body.sections ?? []).map((entry) => section(entry, look, align))),
    ...(body.details && body.details.length > 0 ? [details(body.details, look, align)] : []),
    ...(body.sectionsLast ? (body.sections ?? []).map((entry) => section(entry, look, align)) : []),
    ...(body.code ? [codeBlock(body.code, look)] : []),
    ...(body.walkthrough ? [walkthroughBlock(body.walkthrough, artOrigin, align)] : []),
    ...(body.picture && artOrigin
      ? [`<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:8px auto 16px;"><tr><td><img data-card-picture src="${escapeHtml(`${artOrigin}${MAIL_ART_PATH}${body.picture.file}`)}" alt="${escapeHtml(body.picture.alt)}" width="${CARD_PICTURE.w}" height="${CARD_PICTURE.h}" style="display:block;margin:0 auto;border:0;width:${CARD_PICTURE.w}px;height:${CARD_PICTURE.h}px;"></td></tr></table>`]
      : []),
    ...(action
      ? [
          `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 16px;"><tr><td align="center" bgcolor="${LINK}" style="background:${LINK};border-radius:10px;"><a href="${escapeHtml(action.href)}" style="display:inline-block;padding:14px 28px;font-size:16px;line-height:20px;font-weight:700;color:${ON_LINK};text-decoration:none;">${escapeHtml(action.label)}</a></td></tr></table>`,
          // A mailto button has no link to copy: its address is printed in the text above it.
          ...(action.href.startsWith('mailto:') ? [] : [`<p style="margin:0 0 16px;font-size:14px;color:${SECONDARY_INK};">${escapeHtml(COPY_HINT[locale])}<br>${printedUrl(action.href)}</p>`]),
        ]
      : []),
    ...secondary.map((link) => `<p style="margin:0 0 16px;font-size:14px;color:${SECONDARY_INK};"><a href="${escapeHtml(link.href)}" style="color:${LINK};">${escapeHtml(link.label)}</a><br>${printedUrl(link.href)}</p>`),
    ...(body.steps && body.steps.length > 0 ? [stepsBlock(body.steps, locale, artOrigin)] : []),
    ...(body.apps && body.apps.stores.length > 0 ? [appsBlock(body.apps, artOrigin)] : []),
    ...(body.signoff ? [`<p style="margin:8px 0 4px;color:${INK};">${escapeHtml(body.signoff.text)}</p><p style="margin:0 0 8px;font-weight:700;color:${INK};">${escapeHtml(body.signoff.signed)}</p>`] : []),
    ...(body.outro && body.outro.length > 0
      ? [`<div style="margin-top:24px;padding-top:20px;border-top:1px solid ${LINE};">`, ...body.outro.map((p) => paragraphHtml(p, SECONDARY_INK)), '</div>']
      : []),
    '</td></tr>',
    footer(locale, frame, body),
    '</table>',
    MSO_CLOSE,
    '</td></tr>',
    '</table>',
    '</body></html>',
  ].join('\n');

  const text = [
    BRAND_NAME[locale],
    '',
    ...(body.headline ? [body.headline, ''] : []),
    ...body.intro.map((p) => p.map(inlineText).join('')).flatMap((p) => [p, '']),
    ...(body.sectionsLast ? [] : sectionsText(body)),
    ...(body.details && body.details.length > 0 ? [...body.details.map((row) => `${row.label}: ${row.value}`), ''] : []),
    ...(body.sectionsLast ? sectionsText(body) : []),
    ...(body.code ? [body.code, ''] : []),
    ...(body.walkthrough ? [body.walkthrough.title, ...body.walkthrough.steps.map((step, i) => `${i + 1}. ${step.text}`), ...(body.walkthrough.note ? [body.walkthrough.note] : []), ''] : []),
    ...(action ? [`${action.label}:`, action.href, ''] : []),
    ...secondary.flatMap((link) => [`${link.label}:`, link.href, '']),
    ...(body.steps ?? []).flatMap((step, i) => [`${i + 1}. ${step.label}:`, step.href, '']),
    ...(body.apps && body.apps.stores.length > 0 ? [`${body.apps.line}:`, ...body.apps.stores.map(({ store, href }) => `${STORE_BADGES[store].alt}: ${href}`), ''] : []),
    ...(body.signoff ? [body.signoff.text, body.signoff.signed, ''] : []),
    ...(body.outro ?? []).map((p) => p.map(inlineText).join('')).flatMap((p) => [p, '']),
    ...(body.sender ? [body.sender, ''] : []),
    ...(body.optOut ? [`${body.optOut.text} ${body.optOut.label} ${body.optOut.after}`, body.optOut.href, ''] : []),
    ...(body.plainFooter ? (frame.to ? ['--', `${SENT_TO_LINE[locale]}${frame.to}`] : []) : ['--', body.sender ? `${PROMOTIONAL[locale]}. ${SAFE[locale]}` : FOOTER[locale]]),
  ].join('\n');

  return { subject: body.subject, text, html };
}
