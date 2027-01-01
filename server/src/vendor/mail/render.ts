import { BRANDS } from '../brand/index.js';
import { PICTURES } from './assets.gen.js';
import { cleaned, dirOf, isolated, sideOf } from './bidi.js';
import { textOn } from './colour.js';
import { slip, type Accents, type FootLine, type Head, type Picture } from './slip.js';
import { ESSENTIAL_TYPES, type Block, type MailInput, type MailOutput, type MailType } from './types.js';
import { plain } from './values.js';
import { ASSETS, COMPANY, CONTACT, WORDS } from './words.js';

/** Advertising in Israel says so in the subject with this Hebrew word; a subject that already opens with it isn't prefixed. */
const ADVERTISING_HE = 'פרסומת';
const DRAWN: Partial<Record<MailType, string>> = { invite: 'invite', welcome: 'welcome', milestone: 'milestone' };

function asText(b: Block): string {
  switch (b.type) {
    case 'heading': case 'text': case 'note': return plain(b.text);
    case 'lead': return `${plain(b.label)}: ${plain(b.value)}`;
    case 'rows': return b.rows.map((r) => `${plain(r.label)}: ${plain(r.value)}`).join('\n');
    case 'list': return [...b.items.map((t) => [`- ${plain(t.title)}`, ...(t.detail ? [`  ${plain(t.detail)}`] : []), ...(t.link ? [`  ${t.link}`] : [])].join('\n')), ...(b.more ? [`+${b.more}`] : [])].join('\n');
    case 'code': return b.value;
    // The address on its own line: a mark next to it would end up in the link.
    case 'button': case 'link': return `${plain(b.label)}\n${b.link}`;
  }
}

/** One mail in the shared design. Pure: the same input gives the same mail. Sending it stays with the caller. */
export function renderMail(i: MailInput): MailOutput {
  const words = WORDS[i.locale], key = typeof i.app === 'string' ? i.app : null, brand = typeof i.app === 'string' ? BRANDS[i.app] : null;
  const guest = typeof i.app === 'string' ? null : i.app;
  const name = (brand ?? guest!).name[i.locale], own = key === 'barmajiyat' || name === words.maker;
  // A name from outside is one line, with no mark that turns the text around and no line of its own in the footer.
  const oneLine = (s: string | undefined) => cleaned(s ?? '').replace(/\s+/g, ' ').trim();
  const business = oneLine(i.business?.name), addedBy = oneLine(i.addedBy);
  if (i.type === 'customer' && !business) throw new Error('mail: a customer mail needs the business');
  const stop = ESSENTIAL_TYPES.includes(i.type) ? undefined : i.stop;
  const accent: Accents = brand ? brand.accent : { light: guest!.accent.light, onLight: textOn(guest!.accent.light), dark: guest!.accent.dark ?? guest!.accent.light, onDark: textOn(guest!.accent.dark ?? guest!.accent.light) };

  const subject = i.type === 'offer' && !i.subject.replace(/^\[test\] /, '').startsWith(ADVERTISING_HE) ? `${words.ad} · ${i.subject}` : i.subject;

  const drawn = (asset: string, alt = ''): Picture[] => (PICTURES[asset] ? [{ asset, alt }] : []);
  const appHead = (): Head => {
    const maker = own ? undefined : words.by;
    if (i.logo) return { pictures: [i.logo], name, maker };
    if (key === 'malafat') return { pictures: drawn(`malafat-logo-${i.locale === 'ar' ? 'ar' : 'latin'}`, name), maker };
    if (key === 'mtb3a' && i.locale !== 'ar') return { pictures: drawn('mtb3a-wordmark', name), maker };
    // Barmajiyat's own mail wears its mark at the top too.
    if (key === 'barmajiyat') return { pictures: drawn('barmajiyat-mark'), name };
    return { pictures: key ? drawn(`${key}-mark`) : guest!.logo ? [{ ...guest!.logo, alt: '' }] : [], name, maker };
  };
  // The business is the top of a letter to its customer; the app is in the footer only.
  const head: Head = i.type === 'customer'
    ? { pictures: i.business!.logo ? [{ url: i.business!.logo, height: 32, alt: '' }] : [], name: business, initial: i.business!.logo ? undefined : [...business][0] }
    : appHead();

  const lines: FootLine[] = [];
  if (i.type === 'invite' && addedBy) lines.push({ parts: [{ text: words.addedBy(isolated(addedBy, sideOf(addedBy) === 'ltr')) }] });
  lines.push({ parts: [
    { text: own ? name : words.signature(name), strong: true },
    ...(i.type === 'customer' && i.report ? [{ text: words.report, url: i.report }] : []),
    ...(i.type === 'invite' && i.privacy ? [{ text: words.privacy, url: i.privacy }] : []),
    ...(stop ? [{ text: words.stop, url: stop }] : []),
  ] });
  if (i.type === 'offer') lines.push({ parts: [{ text: `${COMPANY} · ${i.contact ?? CONTACT}` }], ltr: true });
  else if (i.type !== 'customer') lines.push({ parts: [{ text: COMPANY }], small: true, ltr: true });

  const drawing = DRAWN[i.type] && key ? `${DRAWN[i.type]}-${key}` : undefined;
  const html = slip({
    locale: i.locale, dir: dirOf(i.locale), subject, preheader: i.preheader ?? '', accent, assets: i.assets ?? ASSETS, head,
    ...(drawing ? { drawing } : {}), blocks: i.blocks, foot: { mark: { asset: 'barmajiyat-mark', alt: '' }, lines },
  });
  const end = lines.flatMap((l) => l.parts.map((p) => (p.url ? `${p.text}\n${p.url}` : p.text))).join('\n');
  const top = i.type === 'customer' ? [business] : [];
  return {
    subject, html, text: `${[...top, ...i.blocks.map(asText), end].join('\n\n')}\n`,
    headers: stop ? { 'List-Unsubscribe': `<${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : {},
  };
}
