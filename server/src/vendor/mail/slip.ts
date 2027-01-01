import { bare } from './values.js';
import { escaped, html, words } from './html.js';
import { PICTURES } from './assets.gen.js';
import type { Block, Words } from './types.js';
import type { Dir } from './bidi.js';
import type { Locale } from '../brand/index.js';

/**
 * "The slip" (docs/bar-357/wireframes.html, layout A): the one fact the mail was opened for is the largest thing in it.
 * Tables, inline styles, physical sides written from the direction, system fonts. Everything the mail says is text: the
 * pictures are decoration or stand beside their name. The style element only recolours, and swaps in the dark drawings,
 * for mail apps that follow the phone's dark mode; the rest invert by themselves or stay light.
 */
/** The wireframe's stack: 'Arial Hebrew' by name would bring old-style digits. */
const FONT = "-apple-system,'Segoe UI',Tahoma,Arial,sans-serif";
const LIGHT = { page: '#ffffff', ink: '#1b1b1f', mute: '#5f5f69', line: '#dedee3' }, DARK = { page: '#1d1d20', ink: '#f0f0f3', mute: '#a3a3ad', line: '#3a3a41' };
const WIDTH = 480;
/** Longer than this and the fact would break over lines on a phone at full size. */
const SHORT = 14, LABEL = 16;

export interface Accents { light: string; onLight: string; dark: string; onDark: string }
/** One drawing in `assets`, or one picture at its own address. */
export type Picture = { asset: string; alt: string } | { url: string; width?: number | undefined; height?: number | undefined; alt: string };
export interface Head {
  /** The app's pictures, before its name. */
  pictures: Picture[];
  /** The name as text. Absent when a wordmark says it. */
  name?: string | undefined;
  /** "by Barmajiyat", beside an app's logo. */
  maker?: string | undefined;
  /** A business with no logo of its own: its first letter in a circle. */
  initial?: string | undefined;
}
/** One line of the footer: its parts, separated. `small`: the company's line. */
export interface FootLine { parts: Array<{ text: string; url?: string; strong?: boolean }>; small?: boolean; ltr?: boolean }

export interface SlipInput {
  locale: Locale; dir: Dir; subject: string; preheader: string; accent: Accents; assets: string;
  head: Head; drawing?: string | undefined; blocks: Block[]; foot: { mark: Picture; lines: FootLine[] };
}

export function slip(i: SlipInput): string {
  const { dir, accent } = i, side = dir === 'rtl' ? 'right' : 'left', far = dir === 'rtl' ? 'left' : 'right';
  const font = `font-family:${FONT}`;
  const td = (content: string, style: string, o: { cls?: string; align?: string; dir?: string } = {}) =>
    `<td class="${o.cls ?? 'ink'}" dir="${o.dir ?? dir}" align="${o.align ?? side}" valign="top" style="${font};direction:${o.dir ?? dir};text-align:${o.align ?? side};color:${o.cls?.startsWith('mute') ? LIGHT.mute : LIGHT.ink};${style}">${content}</td>`;
  const cell = (content: string, style: string, o?: Parameters<typeof td>[2]) => `<tr>${td(content, style, o)}</tr>`;
  const table = (rows: string, more = 'width="100%"') => `<table role="presentation" dir="${dir}" ${more} cellpadding="0" cellspacing="0" border="0">${rows}</table>`;
  const link = (url: string, content: string, cls: string) => `<a class="${cls}" href="${escaped(url)}" style="color:${cls === 'mute' ? LIGHT.mute : LIGHT.ink}">${content}</a>`;
  /** Under a heavy rule; a light one between the rows. */
  const ruled = (n: number) => (n ? { cls: ' line', css: `;border-top:1px solid ${LIGHT.line}` } : { cls: ' rule', css: `;border-top:2px solid ${LIGHT.ink}` });

  const image = (src: string, size: string, css: string, alt: string, more = '') => `<img${more} src="${escaped(src)}"${size} alt="${escaped(alt)}" style="border:0;${css}">`;
  /** A picture with a dark drawing of its own is two images; Outlook for Windows is given the light one alone. */
  const picture = (p: Picture, css = 'display:block'): string => {
    if (!('asset' in p)) {
      const size = p.width ? ` width="${p.width}"` : ` height="${p.height ?? 28}"`;
      return image(p.url, size, `${css};${p.width ? 'height:auto' : `height:${p.height ?? 28}px;width:auto`}`, p.alt);
    }
    const a = PICTURES[p.asset]!, size = ` width="${a.width}" height="${a.height}"`, fit = 'max-width:100%;height:auto';
    const at = (theme: string) => `${i.assets}${p.asset}-${theme}.png`;
    const light = image(at('light'), size, `${css};${fit}`, p.alt, a.dark ? ' class="in-light"' : '');
    return a.dark ? `${light}<!--[if !mso]><!-->${image(at('dark'), size, `display:none;${fit}`, p.alt, ' class="in-dark"')}<!--<![endif]-->` : light;
  };

  const fact = (inner: string, long: boolean, more = '') => `<p style="margin:0;font-size:${long ? 28 : 40}px;line-height:1.3;font-weight:700${more}">${inner}</p>`;
  const title = (inner: string) => `<h1 style="margin:0;font-size:17px;line-height:26px;font-weight:600">${inner}</h1>`;
  const long = (f: Words) => [...bare(f)].length > SHORT;
  // Without a fact of its own, the first heading takes the place.
  const leads = i.blocks.some((b) => b.type === 'lead' || b.type === 'code'), first = i.blocks.find((b) => b.type === 'heading');

  const block = (b: Block): string => {
    switch (b.type) {
      case 'heading': return !leads && b === first ? cell(`<h1 style="margin:0;font-size:26px;line-height:1.35;font-weight:700">${html(b.text)}</h1>`, 'padding:0 0 8px') : cell(title(html(b.text)), 'padding:0 0 2px');
      case 'text': return cell(html(b.text), 'font-size:16px;line-height:26px;padding:6px 0 8px');
      case 'note': return cell(html(b.text), 'font-size:15px;line-height:24px;padding:8px 0 0', { cls: 'mute' });
      case 'lead': return cell(title(html(b.label)) + fact(html(b.value), long(b.value)), 'padding:0');
      case 'code': return cell(fact(escaped(b.value), false, ';letter-spacing:5px'), 'padding:0', { dir: 'ltr', align: side });
      case 'rows': return cell(table(b.rows.map((r, n) => {
        const { cls, css } = ruled(n), size = 'font-size:15px;line-height:24px';
        return `<tr>${td(html(r.label), `${size};padding:11px 0;padding-${far}:16px${[...bare(r.label)].length > LABEL ? '' : ';white-space:nowrap'}${css}`, { cls: `mute${cls}` })}${td(html(r.value), `${size};padding:11px 0${css}`, { cls: `ink${cls}`, align: far })}</tr>`;
      }).join('')), 'padding:14px 0 0');
      case 'list': return cell(table([
        ...b.items.map((t, n) => {
          const { cls, css } = ruled(n), name = `<b>${html(t.title)}</b>`;
          return cell(`${t.link ? link(t.link, name, 'ink') : name}${t.detail ? `<br><span class="mute" style="font-size:14px;color:${LIGHT.mute}">${html(t.detail)}</span>` : ''}`, `font-size:16px;line-height:24px;padding:11px 0${css}`, { cls: `ink${cls}` });
        }),
        ...(b.more ? [cell(`<span dir="ltr">+${b.more}</span>`, `font-size:14px;line-height:24px;padding:11px 0${ruled(1).css}`, { cls: 'mute line' })] : []),
      ].join('')), 'padding:14px 0 0');
      case 'button': return `<tr><td style="padding:18px 0 0">${table(`<tr><td class="btn" align="center" bgcolor="${accent.light}" style="background:${accent.light};border-radius:8px"><a class="btn-text" href="${escaped(b.link)}" style="display:block;${font};font-size:16px;line-height:20px;font-weight:700;color:${accent.onLight};text-decoration:none;padding:13px 16px">${html(b.label)}</a></td></tr>`)}</td></tr>`;
      case 'link': return cell(link(b.link, html(b.label), 'ink'), 'font-size:15px;line-height:24px;padding:14px 0 0');
    }
  };

  const inline = (content: string, style: string) => `<td class="${style.includes(LIGHT.mute) ? 'mute' : 'ink'}" dir="${dir}" align="${side}" valign="middle" style="${font};direction:${dir};text-align:${side};${style}">${content}</td>`;
  const gap = `padding-${far}:10px`;
  const { head } = i;
  const heading = [
    ...(head.initial ? [`<td valign="middle" style="${gap}"><div class="ink line" style="width:32px;height:32px;border:1px solid ${LIGHT.line};border-radius:16px;${font};font-size:16px;line-height:32px;font-weight:700;text-align:center;color:${LIGHT.ink}">${escaped(head.initial)}</div></td>`] : []),
    ...head.pictures.map((p) => `<td width="1" valign="middle" style="${gap}">${picture(p)}</td>`),
    ...(head.name ? [inline(words(head.name), `${gap};color:${LIGHT.ink};font-size:${head.initial ? 18 : 16}px;line-height:28px;font-weight:700`)] : []),
    ...(head.maker ? [inline(words(head.maker), `color:${LIGHT.mute};font-size:13px;line-height:28px`)] : []),
  ].join('');

  const part = (p: FootLine['parts'][number]) => (p.url ? link(p.url, words(p.text), 'mute') : p.strong ? `<b style="font-weight:600">${words(p.text)}</b>` : words(p.text));
  const footer = i.foot.lines.map((l) => {
    const inner = l.parts.map(part).join(' &nbsp;·&nbsp; ');
    return `<div style="margin-top:4px${l.small ? ';font-size:11px' : ''}">${l.ltr ? `<span dir="ltr">${l.parts.map((p) => escaped(p.text)).join('')}</span>` : inner}</div>`;
  }).join('');

  const drawing = i.drawing ? cell(picture({ asset: i.drawing, alt: '' }), 'padding:0 0 8px') : '';
  const night = `.page{background:${DARK.page}!important}.ink{color:${DARK.ink}!important}.mute{color:${DARK.mute}!important}.line{border-color:${DARK.line}!important}.rule{border-color:${DARK.ink}!important}.btn{background:${accent.dark}!important}.btn-text,.btn-text span{color:${accent.onDark}!important}.in-light{display:none!important}.in-dark{display:block!important}`;
  return [
    `<!doctype html><html lang="${i.locale}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escaped(i.subject)}</title><style>:root{color-scheme:light dark;supported-color-schemes:light dark}@media (prefers-color-scheme:dark){${night}}</style></head>`,
    `<body class="page" dir="${dir}" style="margin:0;padding:0;background:${LIGHT.page};overflow-wrap:anywhere;word-wrap:break-word"><div style="display:none;max-height:0;overflow:hidden">${escaped(i.preheader)}</div>`,
    `<table class="page" role="presentation" dir="${dir}" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${LIGHT.page}" style="background:${LIGHT.page}"><tr><td align="center" style="padding:24px 20px 28px"><!--[if mso]><table role="presentation" width="${WIDTH}" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`,
    table([
      `<tr><td align="${side}" style="padding:0 0 22px">${table(`<tr>${heading}</tr>`, '')}</td></tr>`,
      drawing,
      ...i.blocks.map(block),
      `<tr><td align="${side}" style="padding:28px 0 6px">${table(`<tr><td>${picture(i.foot.mark)}</td></tr>`, '')}</td></tr>`,
      cell(footer, 'font-size:12px;line-height:18px', { cls: 'mute' }),
    ].join(''), `width="100%" style="max-width:${WIDTH}px"`),
    '<!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>',
  ].join('');
}
