import { scaled, type ResolvedLayout } from '../../doc-layout/resolve.js';
import { fontRuns, type PdfFontFamily } from '../../pdf/fonts.js';
import { withIqr } from './iqr-block.js';
import { ACCENTS, type AccentKey } from '../types.js';
import type { Node } from './layout.js';
import type { PdfSignature, PdfViewModel } from './model.js';

/**
 * MUT-1614 (direction B, colour band; ADR draft `.claude/designs/mut-1611/adr-draft.md`): the pieces the three
 * document styles build from when DOCUMENT_LOOK_V2 is on. Malafat's rules still hold (ADR-168 there): every node
 * declares its direction, every table its `rtl`, numbers are their own left-to-right node, text is split into runs by
 * glyph coverage. Two pdfmake-rtl facts shape everything here:
 *
 * - D-PDF5: right-to-left text holds to its start edge (pdfmake-rtl turns `left` into `right`), so number columns
 *   align their header and values on the right in every language: digits line up by their decimals, and an RTL header
 *   can sit on the same edge.
 * - Colour: the page uses the near-black ink, white, the document's accent and tints computed from it, nothing else.
 */

/** The near-black every text prints in (the old BLACK ink). */
export const TEXT_INK = '#111111';
const WHITE = '#FFFFFF';

export interface Palette {
  ink: string;
  white: string;
  accent: string;
  /** The preset's own light tint (panels, zebra rows, the table header in Professional and Minimal). */
  tint: string;
  /** Labels and secondary text: the accent mixed with white, still at least 4.5:1 on white (a unit test pins it). */
  muted: string;
  /** Hairlines: the accent mixed with white. */
  hair: string;
}

const MUTED_SHARE = 0.85;
const HAIR_SHARE = 0.28;

/** `hex` mixed with white, `share` of it kept: a solid colour (pdfmake fills are solid, no opacity). */
export function mixWithWhite(hex: string, share: number): string {
  const channels = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return `#${channels.map((c) => Math.round(c * share + 255 * (1 - share)).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export function palette(key: AccentKey): Palette {
  const { main, tint } = ACCENTS[key];
  return { ink: TEXT_INK, white: WHITE, accent: main, tint, muted: mixWithWhite(main, MUTED_SHARE), hair: mixWithWhite(main, HAIR_SHARE) };
}

/** Every colour a document in this accent may paint with: what the three-script gate allows. */
export const paletteColours = (key: AccentKey): string[] => [...new Set(Object.values(palette(key)).map((c) => c.toLowerCase()))];

export interface LookFonts {
  /** Headings (title, the business's name in Professional). */
  head: readonly PdfFontFamily[];
  body: readonly PdfFontFamily[];
}

export interface LookKit {
  vm: PdfViewModel;
  p: Palette;
  rtl: boolean;
  start: 'left' | 'right';
  end: 'left' | 'right';
  text(value: string, style?: Node): Node;
  head(value: string, style?: Node): Node;
  /** A number, id, date, amount, email or IBAN: its own left-to-right node, in IBM Plex Sans (lining, tabular). */
  num(value: string, style?: Node): Node;
  label(value: string, style?: Node): Node;
  /** Cells in logical order, laid out start to end. */
  row(cells: Node[], gap?: number, style?: Node): Node;
  /** MUT-2106 (ADR-700): the page the document prints on. */
  layout: ResolvedLayout;
  /** The first font of the body chain (the document's default font). */
  bodyFont: PdfFontFamily;
  /** A text size of the style scaled to the layout's base (to a quarter point); untouched on the native layout. */
  sz(n: number): number;
  /** A heading, title or name size: `sz` times the heading factor. */
  hz(n: number): number;
  /** A fixed column width scaled with the text, never past `max`. */
  wz(n: number, max?: number): number;
}

/**
 * Spike gap 10 (bidi slips): pdfmake-rtl's line breaker keeps punctuation it doesn't know as a boundary (an en or em
 * dash, the Arabic comma and semicolon, an ellipsis) inside the word next to it, and fontkit then lays that word out
 * right to left with the punctuation on the wrong side: «חזותית – לוגו,» printed «חזותית לוגו –,», «7، حيفا» printed
 * «،7 حيفا». Given its own text run, the mark is a word of its own, and the reordering puts it where it was typed.
 * (Direction marks can't do it: `sanitize` drops every control character, and the patched engine ignores them.)
 */
const NEUTRAL_MARKS = /([\u2013\u2014\u2026\u060C\u061B]\s*)/u;
export const isolateNeutrals = (text: string): string[] => text.split(NEUTRAL_MARKS).filter((part) => part !== '');

/** Hebrew or Arabic letters: a value printed as words in the document's direction, not as a left-to-right run. */
export const hasRtlLetters = (value: string): boolean => /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/u.test(value);

export function lookKit(vm: PdfViewModel, accent: AccentKey, fonts: LookFonts, layout: ResolvedLayout): LookKit {
  const p = palette(accent);
  const rtl = vm.rtl;
  const start = rtl ? 'right' : 'left';
  const end = rtl ? 'left' : 'right';
  const numChain: PdfFontFamily[] = ['PlexLatin', ...fonts.body.filter((f) => f !== 'PlexLatin')];
  const runs = (value: string, chain: readonly PdfFontFamily[]) => fontRuns(value, chain).flatMap((r) => isolateNeutrals(r.text).map((text) => ({ text, font: r.font })));
  const dir = rtl ? 'rtl' : 'ltr';
  const k: LookKit = {
    vm,
    p,
    rtl,
    start,
    end,
    text: (value, style = {}) => ({ text: runs(value, fonts.body), alignment: start, baseDirection: dir, color: p.ink, ...style }),
    head: (value, style = {}) => ({ text: runs(value, fonts.head), alignment: start, baseDirection: dir, color: p.ink, bold: true, ...style }),
    num: (value, style = {}) => ({ text: runs(value, numChain), alignment: start, baseDirection: 'ltr', color: p.ink, ...style }),
    label: (value, style = {}) => k.text(value, { fontSize: k.sz(7.5), color: p.muted, ...style }),
    row: (cells, gap = 12, style = {}) => ({ columns: rtl ? [...cells].reverse() : cells, columnGap: gap, ...style }),
    layout,
    bodyFont: fonts.body[0]!,
    sz: (n) => scaled(n, layout.k),
    hz: (n) => scaled(n, layout.k * layout.heading),
    wz: (n, max = Number.POSITIVE_INFINITY) => Math.min(scaled(n, layout.k), max),
  };
  return k;
}

const dataUrl = (bytes: Buffer) => `data:image/${bytes.subarray(0, 4).toString('hex') === '89504e47' ? 'png' : 'jpeg'};base64,${bytes.toString('base64')}`;

export function imageNode(bytes: Buffer | null, fit: [number, number], style: Node = {}): Node | null {
  return bytes ? { image: dataUrl(bytes), fit, ...style } : null;
}

const SPACER: Node = { width: '*', text: '' };
const NO_LINES = { hLineWidth: () => 0, vLineWidth: () => 0 };

/** A one-cell table: a filled or outlined block whose text sits inside the table, so it grows with its content. */
export function panel(k: LookKit, stack: Node[], opts: { fill?: string; outline?: string; padding?: number; width?: number | string; margin?: number[] } = {}): Node {
  const pad = opts.padding ?? 8;
  const line = opts.outline ? 0.75 : 0;
  return {
    ...(opts.width !== undefined ? { width: opts.width } : {}),
    table: { widths: ['*'], body: [[{ stack, ...(opts.fill ? { fillColor: opts.fill } : {}) }]] },
    rtl: k.rtl,
    layout: { hLineWidth: () => line, vLineWidth: () => line, hLineColor: () => opts.outline, vLineColor: () => opts.outline, paddingLeft: () => pad, paddingRight: () => pad, paddingTop: () => pad - 1, paddingBottom: () => pad - 1 },
    margin: opts.margin ?? [0, 0, 0, 0],
  };
}

/** The original/copy/draft tag: a small filled cell that never wraps. */
export function tag(k: LookKit, opts: { fill: string; color: string; size?: number }): Node {
  return {
    width: 'auto',
    table: { body: [[k.text(k.vm.mark, { bold: true, fontSize: k.sz(opts.size ?? 8), color: opts.color, noWrap: true, alignment: 'center' })]] },
    rtl: k.rtl,
    layout: { ...NO_LINES, fillColor: () => opts.fill, paddingLeft: () => 6, paddingRight: () => 6, paddingTop: () => 1, paddingBottom: () => 1 },
  };
}

/** "Title number [tag]" as one heading; the Hebrew legal title under it on Arabic and English documents (D-PDF1). */
export function heading(k: LookKit, opts: { size: number; color?: string; tag: Node; legalColor?: string }): Node {
  const { vm } = k;
  const color = opts.color ?? k.p.ink;
  const title = k.row(
    [
      { ...k.head(vm.title, { fontSize: opts.size, color }), width: 'auto' },
      { ...k.num(vm.number, { fontSize: opts.size, color, bold: true }), width: 'auto' },
      { ...opts.tag, margin: [0, opts.size * 0.42, 0, 0] },
      SPACER,
    ],
    opts.size * 0.3,
  );
  return { stack: [title, ...(vm.legalTitle ? [k.text(vm.legalTitle, { fontSize: k.sz(9), color: opts.legalColor ?? k.p.muted })] : [])] };
}

/** The business's name, id, address and contact lines. */
export function businessBlock(k: LookKit, opts: { nameSize: number; nameColor?: string; color?: string; contact?: boolean }): Node {
  const { issuer } = k.vm;
  const color = opts.color ?? k.p.ink;
  return {
    stack: [
      k.head(issuer.name, { fontSize: opts.nameSize, color: opts.nameColor ?? color }),
      ...(issuer.idLine ? [k.text(issuer.idLine, { color })] : []),
      ...(issuer.address ? [k.text(issuer.address, { color })] : []),
      ...(opts.contact === false ? [] : issuer.contact.map((c) => k.num(c, { color: k.p.muted }))),
    ],
  };
}

/** The customer: "To", the name, the Attn line (MUT-1621), the id, the address. Nothing when the document has none. */
export function customerBlock(k: LookKit): Node {
  const c = k.vm.customer;
  if (!c) return { text: '' };
  return {
    stack: [
      k.text(k.vm.labels.billTo, { bold: true, fontSize: k.hz(8), color: k.p.accent, margin: [0, 0, 0, 3] }),
      k.text(c.name, { bold: true, fontSize: k.hz(11) }),
      ...(c.attn ? [k.text(c.attn)] : []),
      ...(c.idLine ? [k.text(c.idLine)] : []),
      ...(c.address ? [k.text(c.address)] : []),
    ],
  };
}

/** Modern's "From": the business with every contact line (spike gap 9). */
export function fromBlock(k: LookKit): Node {
  return { stack: [k.text(k.vm.labels.from, { bold: true, fontSize: k.hz(8), color: k.p.accent, margin: [0, 0, 0, 3] }), businessBlock(k, { nameSize: k.hz(10.5) })] };
}

/** Date, due date, allocation number, the original it refers to: label at the start, value at the end of the column. */
export function metaTable(k: LookKit): Node {
  return {
    table: { widths: ['auto', '*'], body: k.vm.meta.map((m) => [k.label(m.label, { fontSize: k.sz(8.5) }), k.num(m.value, { bold: true, alignment: k.end })]) },
    rtl: k.rtl,
    layout: { ...NO_LINES, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 1, paddingBottom: () => 1 },
  };
}

/** Modern's figures strip: the meta and the grand total in equal tinted cells. */
export function figuresStrip(k: LookKit): Node {
  const cells = [...k.vm.meta, ...(k.vm.grand ? [k.vm.grand] : [])].slice(-4);
  return {
    table: { widths: cells.map(() => '*'), body: [cells.map((m) => ({ stack: [k.label(m.label), k.num(m.value, { bold: true, fontSize: k.sz(11) })] }))] },
    rtl: k.rtl,
    layout: { hLineWidth: () => 0, vLineWidth: (i: number, node: { table: { widths: unknown[] } }) => (i === 0 || i === node.table.widths.length ? 0 : 0.5), vLineColor: () => k.p.hair, fillColor: () => k.p.tint, paddingLeft: () => 8, paddingRight: () => 8, paddingTop: () => 6, paddingBottom: () => 6 },
  };
}

export interface TableLook {
  header: 'tint' | 'solid';
  rows: 'lines' | 'zebra' | 'airy';
}

/** The lines table: # · description · qty · unit price · amount (₪), the header repeating on every page (D-PDF3). */
export function linesTable(k: LookKit, look: TableLook): Node | null {
  const { vm, p } = k;
  if (!vm.lines.length) return null;
  const l = vm.labels;
  const headColor = look.header === 'solid' ? p.white : p.ink;
  const th = (value: string, numeric: boolean) => k.text(value, { bold: true, fontSize: k.sz(8), color: headColor, ...(numeric ? { alignment: 'right' } : {}) });
  // MUT-2143 (ADR-639): a delivery note: # · description · qty · unit, and the price columns only when it has prices.
  const unit = vm.delivery !== null;
  const prices = !vm.delivery || vm.delivery.pricesShown;
  const head = [th(l.colIndex, false), th(l.colDescription, false), th(l.colQty, true), ...(unit ? [th(l.colUnit, false)] : []), ...(prices ? [th(l.colUnitPrice, true), th(`${l.colAmount} (₪)`, true)] : [])];
  const body = vm.lines.map((line) => [
    k.num(line.index, { color: p.muted }),
    { stack: [k.text(line.description), ...(line.tax || line.exempt ? [k.label(line.tax ?? l.vatExemptLine)] : [])] },
    k.num(line.quantity, { alignment: 'right' }),
    ...(unit ? [k.text(line.unit)] : []),
    ...(prices ? [k.num(line.unitPrice, { alignment: 'right' }), k.num(line.amount, { alignment: 'right' })] : []),
  ]);
  const padding = look.rows === 'airy' ? 6 : 5;
  const widths = fixedWidths(k, [18, '*', 40, ...(unit ? [56] : []), ...(prices ? [70, 78] : [])]);
  return {
    table: { headerRows: 1, dontBreakRows: true, widths, body: [head, ...body] },
    rtl: k.rtl,
    layout: {
      hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (look.rows === 'lines' && i > 1 && i < node.table.body.length ? 0.5 : look.rows === 'lines' && i === node.table.body.length ? 0.5 : 0),
      vLineWidth: () => 0,
      hLineColor: () => p.hair,
      fillColor: (row: number) => (row === 0 ? (look.header === 'solid' ? p.accent : p.tint) : look.rows === 'zebra' && row % 2 === 0 ? p.tint : null),
      paddingLeft: () => 6,
      paddingRight: () => 6,
      paddingTop: () => padding,
      paddingBottom: () => padding,
    },
    margin: [0, 2, 0, 0],
  };
}

/** Share of the content width the lines table's fixed columns may take, so the description keeps room at any size. */
const FIXED_COLUMNS_MAX_SHARE = 0.62;

/** The fixed columns scaled with the text, shrunk together when they would leave the description too little room. */
function fixedWidths(k: LookKit, widths: Array<number | '*'>): Array<number | '*'> {
  if (k.layout.native) return widths;
  const grown = widths.map((w) => (w === '*' ? w : k.wz(w)));
  const fixed = grown.reduce<number>((sum, w) => sum + (w === '*' ? 0 : w), 0);
  const room = k.layout.contentWidth * FIXED_COLUMNS_MAX_SHARE;
  return fixed <= room ? grown : grown.map((w) => (w === '*' ? w : Math.floor((w * room) / fixed)));
}

export type TotalsLook = 'tint' | 'solid';

/** Share of the content width the totals panel may take at a large text size. */
const TOTALS_MAX_SHARE = 0.8;

/** The totals panel at the end side: net, VAT, the grand total emphasised with its currency. */
export function totalsPanel(k: LookKit, look: TotalsLook, width = 220): Node | null {
  const { vm, p } = k;
  // MUT-2143: a delivery note without prices has no totals at all.
  if (!vm.grand) return null;
  const rows = vm.totals.map((t) => [k.text(t.label), k.num(t.value, { alignment: k.end })]);
  const grandColor = look === 'solid' ? p.white : p.ink;
  const grand = [k.text(vm.grand.label, { bold: true, fontSize: k.sz(12), color: grandColor }), k.num(vm.grand.value, { bold: true, fontSize: k.sz(12.5), color: grandColor, alignment: k.end })];
  const g = rows.length;
  const table = {
    width: k.layout.native ? width : Math.min(k.wz(width), k.layout.contentWidth * TOTALS_MAX_SHARE),
    stack: [
      {
        table: { widths: ['*', 'auto'], body: [...rows, grand] },
        rtl: k.rtl,
        layout: {
          hLineWidth: (i: number) => (look === 'tint' && i === g ? 1.5 : 0),
          hLineColor: () => p.accent,
          vLineWidth: () => 0,
          fillColor: (row: number) => (row === g ? (look === 'solid' ? p.accent : p.tint) : null),
          paddingLeft: () => 8,
          paddingRight: () => 8,
          paddingTop: (row: number) => (row === g ? 6 : 1.5),
          paddingBottom: (row: number) => (row === g ? 6 : 1.5),
        },
      },
      ...(vm.pricesIncludeVat ? [k.label(vm.labels.vatIncluded, { margin: [8, 3, 8, 0] })] : []),
      // MUT-1867: the shekel equivalent under the grand total, then the rate line; the export legend last.
      ...(vm.shekel
        ? [
            k.label(vm.shekel.heading, { margin: [8, 6, 8, 1] }),
            { table: { widths: ['*', 'auto'], body: vm.shekel.rows.map((r) => [k.text(r.label), k.num(r.value, { alignment: k.end })]) }, rtl: k.rtl, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 8, paddingRight: () => 8, paddingTop: () => 1.5, paddingBottom: () => 1.5 } },
            k.label(vm.shekel.rate, { margin: [8, 2, 8, 0] }),
          ]
        : []),
      ...(vm.legend ? [k.label(vm.legend, { margin: [8, 4, 8, 0] })] : []),
    ],
  };
  return k.row([SPACER, table], 0);
}

/** Label over value, three to a row: each value stays under its own label (spike gap 4). */
function labelledGrid(k: LookKit, cells: Array<{ label: string; value: string; words: boolean }>): Node {
  const COLS = 3;
  const cell = (c: (typeof cells)[number] | undefined): Node => (c ? { stack: [k.label(c.label), c.words ? k.text(c.value, { bold: true }) : k.num(c.value, { bold: true })], margin: [0, 0, 0, 3] } : { text: '' });
  const rows: Node[][] = [];
  for (let i = 0; i < cells.length; i += COLS) rows.push(Array.from({ length: COLS }, (_, j) => cell(cells[i + j])));
  return { table: { widths: Array(COLS).fill('*'), body: rows }, rtl: k.rtl, layout: { ...NO_LINES, paddingLeft: () => 0, paddingRight: () => 10, paddingTop: () => 1, paddingBottom: () => 1 } };
}

export type PanelLook = 'tint' | 'plain';

/** MUT-1607: the account to pay into, one block that never splits across pages. */
export function transferPanel(k: LookKit, look: PanelLook): Node | null {
  const t = k.vm.transfer;
  if (!t) return null;
  const stack = [k.text(t.heading, { bold: true, fontSize: k.hz(8), color: k.p.accent, margin: [0, 0, 0, 4] }), labelledGrid(k, t.rows)];
  return { unbreakable: true, ...panel(k, stack, look === 'tint' ? { fill: k.p.tint } : { padding: 1 }) };
}

/** A receipt's payment: method, the MUT-1443 cheque row (number, bank, branch, account, date on it), reference, date. */
export function paymentPanel(k: LookKit, look: PanelLook): Node | null {
  const rows = k.vm.payment;
  if (!rows.length) return null;
  const cells = rows.map((r) => ({ ...r, words: hasRtlLetters(r.value) }));
  return { unbreakable: true, ...panel(k, [labelledGrid(k, cells)], look === 'tint' ? { fill: k.p.tint } : { padding: 1 }) };
}

export function notesBlock(k: LookKit): Node | null {
  if (!k.vm.notes) return null;
  return { stack: [k.text(k.vm.labels.notes, { bold: true, fontSize: k.hz(8), color: k.p.muted, margin: [0, 0, 0, 2] }), k.text(k.vm.notes)] };
}

/** MUT-662: a payment request's framed "not a tax invoice" line, right under the heading. */
export function noticeBox(k: LookKit): Node | null {
  if (!k.vm.notice) return null;
  return panel(k, [k.text(k.vm.notice, { bold: true, fontSize: k.sz(10), alignment: 'center', color: k.p.accent })], { outline: k.p.accent, padding: 5 });
}

const SIGNATURE_FIT: [number, number] = [120, 40];
const STAMP_FIT: [number, number] = [80, 80];
const HAND_WIDTH = 120;
const SIGNATURE_WIDTH = 120;

/**
 * MUT-1618 + Basel 2026-12-10 (ux.md §6, §11): the signature row. The digital mark at the start; then, at the end
 * side, the signature image with the signer's name, the stamp (80×80, untinted), the line to sign by hand. An absent
 * part leaves no gap. Each part is a fixed-width column (D-PDF5), dropped to share one bottom line.
 */
export function signatureArea(k: LookKit, sig: PdfSignature): Node {
  const { p } = k;
  const markTable = {
    table: {
      widths: ['*'],
      body: [
        [
          {
            stack: [
              k.text(sig.digital.state === 'signed' ? `${sig.digital.label} · ${sig.digital.date}` : sig.digital.label, { bold: true, fontSize: k.sz(8.5), color: p.accent }),
              ...(sig.digital.state === 'signed' && sig.digital.name ? [k.text(sig.digital.name, { fontSize: k.sz(8), color: p.muted })] : []),
            ],
          },
        ],
      ],
    },
    rtl: k.rtl,
    layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === (k.rtl ? 1 : 0) ? 2 : 0), vLineColor: () => p.accent, paddingLeft: () => 8, paddingRight: () => 8, paddingTop: () => 2, paddingBottom: () => 2 },
  };
  const parts: Array<{ node: Node; width: number; height: number }> = [];
  const image = imageNode(sig.image, SIGNATURE_FIT, { alignment: 'center' });
  if (image) parts.push({ width: SIGNATURE_WIDTH, height: SIGNATURE_FIT[1] + (sig.signerName ? 13 : 0), node: { stack: [image, ...(sig.signerName ? [k.text(sig.signerName, { bold: true, fontSize: k.sz(8.5), alignment: 'center', margin: [0, 2, 0, 0] })] : [])] } });
  const stamp = imageNode(sig.stamp, STAMP_FIT, { alignment: 'center' });
  if (stamp) parts.push({ width: STAMP_FIT[0], height: STAMP_FIT[1], node: stamp });
  const hand = (label: string) => ({ width: HAND_WIDTH, height: 46, node: { stack: [{ canvas: [{ type: 'line', x1: 0, y1: 34, x2: HAND_WIDTH, y2: 34, lineWidth: 0.75, lineColor: p.ink }] }, k.label(label, { alignment: 'center', margin: [0, 3, 0, 0] })] } });
  if (sig.handLine) parts.push(hand(sig.handLine.label));
  // MUT-2143: a delivery note's line for whoever receives the goods.
  if (sig.receiverLine) parts.push(hand(sig.receiverLine.label));
  const MARK_HEIGHT = sig.digital.state === 'signed' && sig.digital.name ? 26 : 15;
  const tallest = Math.max(MARK_HEIGHT, ...parts.map((x) => x.height));
  const cells: Node[] = [
    // The mark takes what the images leave (it wraps if it must); the images keep their fixed columns at the end side.
    { width: '*', stack: [markTable], margin: [0, tallest - MARK_HEIGHT, 0, 0] },
    ...parts.map((x) => ({ width: x.width, stack: [x.node], margin: [0, tallest - x.height, 0, 0] })),
  ];
  return { unbreakable: true, ...k.row(cells, 14), margin: [0, 6, 0, 0], ...(k.layout.native ? {} : { id: KEEP_WHOLE_END_ID }) };
}

/** The registration line every footer and Minimal's footer band carries: name · id · address · contact, as filled. */
export function registrationLine(k: LookKit): string {
  const { issuer } = k.vm;
  return [issuer.name, issuer.idLine, issuer.address, ...issuer.contact].filter(Boolean).join(' · ');
}

export interface FurnitureSpec {
  /** Full-bleed band across the top of every page, or only of later pages (Modern: page 1's band is in the content). */
  topBand?: { height: number; color: string; laterPagesOnly?: boolean };
  footerBand: { height: number; color: string };
}

/** The page background layer (ux.md §8): full-bleed bands drawn under the content. */
export function background(spec: FurnitureSpec) {
  return (page: number, size: { width: number; height: number }): Node => {
    const canvas: Node[] = [];
    if (spec.topBand && (!spec.topBand.laterPagesOnly || page > 1)) canvas.push({ type: 'rect', x: 0, y: 0, w: size.width, h: spec.topBand.height, color: spec.topBand.color });
    canvas.push({ type: 'rect', x: 0, y: size.height - spec.footerBand.height, w: size.width, h: spec.footerBand.height, color: spec.footerBand.color });
    return { canvas };
  };
}

/**
 * MUT-2106: the furniture's text keeps its size at any layout, so it always fits its band (the footer) or the top
 * margin (the running header).
 */
export const BAND_TEXT = 7;
const RUNNING_HEADER_TEXT = 8.5;

/** Room for "Issued with MTB3A" and "page x of y", one under the other. */
const FOOTER_END_WIDTH = 90;

/**
 * The footer over its band: the registration line (or Minimal's full details) at the start, "Issued with MTB3A · page
 * x of y" at the end. `bottom` is the page's bottom margin; the band is the last `band` points of it.
 */
export function footerOverBand(k: LookKit, opts: { bottom: number; band: number; left: number; right: number; accentColor: string; lines: Node[] }) {
  return (page: number, of: number): Node => ({
    ...k.row(
      [
        { width: '*', stack: opts.lines },
        { width: FOOTER_END_WIDTH, stack: [k.text(k.vm.footer, { fontSize: BAND_TEXT, color: opts.accentColor, alignment: k.end }), k.text(k.vm.labels.page(page, of), { fontSize: BAND_TEXT, color: opts.accentColor, alignment: k.end })] },
      ],
      16,
    ),
    margin: [opts.left, opts.bottom - opts.band + 9, opts.right, 0],
  });
}

/** Page 2 onwards: a compact running header (business name, title + number, "continued") in the top margin. */
export function runningHeader(k: LookKit, opts: { left: number; right: number; top: number; color: string }) {
  return (page: number): Node | null => {
    if (page === 1) return null;
    const { vm } = k;
    return {
      ...k.row(
        [
          { ...k.text(vm.issuer.name, { bold: true, fontSize: RUNNING_HEADER_TEXT, color: opts.color }), width: '*' },
          { ...k.text(vm.title, { bold: true, fontSize: RUNNING_HEADER_TEXT, color: opts.color }), width: 'auto' },
          { ...k.num(vm.number, { bold: true, fontSize: RUNNING_HEADER_TEXT, color: opts.color }), width: 'auto' },
          { ...k.text(vm.labels.continued, { fontSize: RUNNING_HEADER_TEXT, color: opts.color }), width: 'auto' },
        ],
        6,
      ),
      margin: [opts.left, opts.top, opts.right, 0],
    };
  };
}

/** The node id of the closing group (styles.ts) that a custom layout keeps whole when it fits, and of its last row. */
const KEEP_WHOLE_ID = 'closing';
const KEEP_WHOLE_END_ID = 'closing-end';
/** Past this share of the page a split group moves to the next page (at the very top it would only split again). */
const KEEP_WHOLE_FROM = 0.05;

interface BreakNode {
  id?: string;
  pageNumbers?: number[];
  startPosition?: { verticalRatio?: number; pageInnerHeight?: number };
}

/** The signature row's height at most (the 80 pt stamp, its margin and the label under a hand line). */
const SIGNATURE_ROW_MAX = 100;

/**
 * MUT-2106 (AC6): pdfmake's hook: the closing group starts a new page when it would split there. pdfmake-rtl passes
 * the node and a query object, and records the unbreakable signature row where it began before moving it on, so a
 * row that starts too low to fit (or already on the next page) means the group splits.
 */
function keepWhole(node: BreakNode, nodes: { getFollowingNodesOnPage: () => BreakNode[]; getNodesOnNextPage: () => BreakNode[] }): boolean {
  if (node.id !== KEEP_WHOLE_ID || (node.startPosition?.verticalRatio ?? 0) <= KEEP_WHOLE_FROM) return false;
  if ((node.pageNumbers?.length ?? 0) > 1 || nodes.getNodesOnNextPage().some((n) => n.id === KEEP_WHOLE_END_ID)) return true;
  const end = nodes.getFollowingNodesOnPage().find((n) => n.id === KEEP_WHOLE_END_ID);
  const inner = end?.startPosition?.pageInnerHeight ?? 0;
  return end !== undefined && inner > 0 && (end.startPosition?.verticalRatio ?? 0) * inner + SIGNATURE_ROW_MAX > inner;
}

/** The document-level frame: page, fonts, direction, the draft watermark in the accent, the background and footer. */
export function lookFrame(k: LookKit, opts: { font: PdfFontFamily; content: Array<Node | null>; margins: [number, number, number, number]; background: ReturnType<typeof background>; footer: ReturnType<typeof footerOverBand>; header: ReturnType<typeof runningHeader> }): Node {
  const { vm, p } = k;
  return {
    pageSize: k.layout.pageSize,
    pageMargins: opts.margins,
    defaultStyle: { font: opts.font, fontSize: k.layout.base, baseDirection: vm.rtl ? 'rtl' : 'ltr', color: p.ink, lineHeight: k.layout.lineHeight },
    ...(vm.isDraft ? { watermark: { text: vm.mark, color: p.accent, opacity: 0.06, bold: true, font: opts.font } } : {}),
    info: { title: `${vm.title} ${vm.number}`, creator: 'MTB3A', producer: 'MTB3A' },
    background: opts.background,
    header: opts.header,
    footer: opts.footer,
    content: withIqr(opts.content.filter((n): n is Node => n !== null), vm),
    ...(k.layout.native ? {} : { pageBreakBefore: keepWhole }),
  };
}
