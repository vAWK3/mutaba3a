import type { UserLocale } from '../../repositories/ports.js';
import type { RenderedMail } from '../ports.js';
import { cleaned, COMPANY, escaped, html as words, renderMail, value, type Block } from '../../vendor/mail/index.js';
import type { MailDesign } from './design.js';
import { STORE_BADGES, type StepChip, type StoreId } from './look.js';

/**
 * Every mail is drawn in the one Barmajiyat design (BAR-357, `vendor/mail`: a copy of barmajiyat-platform's package; fix it
 * there and vendor it again). This file only turns a template's words into its blocks. The frame escapes everything; a
 * link is checked here. The design shows no raw link under a button (the text part has every link) and its own pictures only.
 */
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
  /** MUT-2877 (Basel, 2027-01-02): the footer line that calls the mail promotional. Kept until the lawyer's answer on s.30A. */
  promotionalLine?: string;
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

/** Communications Law s.30A: the advertiser's contact, beside the company's name and address in the footer. */
const ADVERTISER_CONTACT = 'info@mtb3a.com';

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

/** A name or a message a person typed can't start a line of its own, where it would read as ours. */
const flat = (s: string): string => s.replace(/\s+/g, ' ');

const valueOf = (p: Exclude<Inline, string>) => ({ value: flat('ltr' in p ? p.ltr : p.mailto), ltr: true });

const textBlocks = (type: 'text' | 'note', paragraphs: Inline[][]): Block[] =>
  paragraphs.map((parts): Block => ({ type, text: parts.map((p) => (typeof p === 'string' ? { literal: flat(p) } : valueOf(p))) }));

/**
 * The shared design has no link inside a sentence, so an address or linked value is wrapped where it was drawn (HTML only;
 * the text part keeps the words as they are, MUT-2052). In the order the paragraphs are drawn.
 */
function linked(drawn: string, paragraphs: Inline[][]): string {
  let out = drawn, from = 0;
  for (const p of paragraphs.flat()) {
    if (typeof p === 'string') continue;
    const href = 'ltr' in p ? p.href && checkedHref(p.href) : `mailto:${p.mailto}`;
    const span = words([valueOf(p)]);
    const at = out.indexOf(span, from);
    if (at < 0) continue;
    const put = href ? `<a class="ink" href="${escaped(href)}" style="color:inherit">${span}</a>` : span;
    out = out.slice(0, at) + put + out.slice(at + span.length);
    from = at + put.length;
  }
  return out;
}

/** The shared footer has no such line: it goes just above the advertiser's own, in the mail's language and direction. */
function promoted({ html, text }: { html: string; text: string }, line: string): { html: string; text: string } {
  const advertiser = `${COMPANY} · ${ADVERTISER_CONTACT}`;
  const inHtml = html.lastIndexOf(`<div style="margin-top:4px"><span dir="ltr">${escaped(advertiser)}</span></div>`);
  const inText = text.lastIndexOf(advertiser);
  if (inHtml < 0 || inText < 0) throw new Error('the offer footer has no advertiser line to put the promotional line above');
  return {
    html: `${html.slice(0, inHtml)}<div style="margin-top:4px">${words(line)}</div>${html.slice(inHtml)}`,
    text: `${text.slice(0, inText)}${line}\n${text.slice(inText)}`,
  };
}

type Row = { label: string; value: string };
const rowsBlock = (rows: Row[]): Block => ({ type: 'rows', rows: rows.map((r) => ({ label: flat(r.label), value: [value(flat(r.value))] })) });

const sectionBlocks = (sections: NonNullable<MailBody['sections']>): Block[] =>
  sections.flatMap((s): Block[] => [
    { type: 'heading', text: [value(flat(s.title))] },
    rowsBlock(s.rows),
    ...(s.link ? [{ type: 'link' as const, label: s.link.label, link: checkedHref(s.link.href) }] : []),
  ]);

function blocksOf(body: MailBody): Block[] {
  const sections = sectionBlocks(body.sections ?? []);
  const secondary = body.secondary ? (Array.isArray(body.secondary) ? body.secondary : [body.secondary]) : [];
  return [
    ...(body.headline ? [{ type: 'heading' as const, text: flat(body.headline) }] : []),
    ...textBlocks('text', body.intro),
    ...(body.sectionsLast ? [] : sections),
    ...(body.details && body.details.length > 0 ? [rowsBlock(body.details)] : []),
    ...(body.sectionsLast ? sections : []),
    ...(body.code ? [{ type: 'code' as const, value: body.code }] : []),
    ...(body.walkthrough
      ? [
          { type: 'heading' as const, text: body.walkthrough.title },
          { type: 'list' as const, items: body.walkthrough.steps.map((step, i) => ({ title: `${i + 1}. ${step.text}` })) },
          ...(body.walkthrough.note ? [{ type: 'note' as const, text: body.walkthrough.note }] : []),
        ]
      : []),
    ...(body.action ? [{ type: 'button' as const, label: body.action.label, link: checkedActionHref(body.action.href) }] : []),
    ...secondary.map((l): Block => ({ type: 'link', label: l.label, link: checkedHref(l.href) })),
    ...(body.steps ?? []).map((step, i): Block => ({ type: step.button ? 'button' : 'link', label: `${i + 1}. ${step.label}`, link: checkedHref(step.href) })),
    ...(body.apps && body.apps.stores.length > 0
      ? [{ type: 'text' as const, text: body.apps.line }, ...body.apps.stores.map(({ store, href }): Block => ({ type: 'link', label: STORE_BADGES[store].alt, link: checkedHref(href) }))]
      : []),
    ...(body.signoff ? [{ type: 'text' as const, text: `${body.signoff.text}\n${body.signoff.signed}` }] : []),
    ...textBlocks('note', body.outro ?? []),
  ];
}

export function renderLayout(locale: UserLocale, body: MailBody, design: MailDesign = { type: 'action' }, frame: MailFrame = {}): RenderedMail {
  const { subject, html, text } = renderMail({
    type: design.type,
    app: 'mtb3a',
    locale,
    subject: body.subject,
    preheader: body.preheader,
    blocks: blocksOf(body),
    business: design.type === 'customer' ? { name: flat(cleaned(design.business ?? '')).trim() || BRAND_NAME[locale] } : undefined,
    addedBy: design.addedBy,
    privacy: frame.websiteOrigin ? `${originOf(frame.websiteOrigin)}/privacy?lang=${locale}` : undefined,
    stop: body.optOut ? checkedHref(body.optOut.href) : undefined,
    contact: ADVERTISER_CONTACT,
  });
  const page = linked(html, [...body.intro, ...(body.outro ?? [])]);
  // ADR-602 (MUT-2050, MUT-2881): no advertisement label, which the shared design adds to an offer's subject and page title.
  if (design.type !== 'offer') return { subject, html: page, text };
  const offer = { html: page.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escaped(body.subject)}</title>`), text };
  return { subject: body.subject, ...(body.promotionalLine ? promoted(offer, body.promotionalLine) : offer) };
}
