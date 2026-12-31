import { fontRuns, type PdfFontFamily } from '../../pdf/fonts.js';
import { withIqr } from './iqr-block.js';
import type { PdfViewModel } from './model.js';

/**
 * MUT-640: the pieces every style builds from. Malafat's rules (ADR-168 there): every node declares its direction,
 * every table its `rtl`; numbers, ids, dates and amounts are their own left-to-right node (a run inside an RTL sentence
 * can reorder digits); no letter-spacing on RTL; text is split into runs by glyph coverage.
 */
export type Node = Record<string, unknown>;

/** MUT-665: what the kit reads from a view model; the statement PDF builds on the same kit with its own model. */
export interface KitView {
  rtl: boolean;
  ink: string;
}

export interface Kit<V extends KitView = PdfViewModel> {
  vm: V;
  chain: readonly PdfFontFamily[];
  start: 'left' | 'right';
  end: 'left' | 'right';
  /** Text in the document's language (or anything a person typed): its own font runs, the document's direction. */
  text(value: string, style?: Node): Node;
  /** A number, id, date or amount: always a left-to-right node, aligned to `align`. */
  num(value: string, style?: Node): Node;
  /** The ink's horizontal rule. */
  rule(width?: number, margin?: [number, number, number, number], length?: number): Node;
  /** "label value" on one line, the value as its own LTR node. */
  pair(label: string, value: string, style?: Node): Node;
}

export function kit<V extends KitView>(vm: V, chain: readonly PdfFontFamily[]): Kit<V> {
  const start = vm.rtl ? 'right' : 'left';
  const end = vm.rtl ? 'left' : 'right';
  const runs = (value: string) => fontRuns(value, chain).map((r) => ({ text: r.text, font: r.font }));
  const k: Kit<V> = {
    vm,
    chain,
    start,
    end,
    text: (value, style = {}) => ({ text: runs(value), alignment: start, baseDirection: vm.rtl ? 'rtl' : 'ltr', color: vm.ink, ...style }),
    num: (value, style = {}) => ({ text: runs(value), alignment: end, baseDirection: 'ltr', color: vm.ink, ...style }),
    rule: (width = 1, margin = [0, 6, 0, 6], length = 515) => ({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: length, y2: 0, lineWidth: width, lineColor: vm.ink }], margin }),
    pair: (label, value, style = {}) => ({
      columns: vm.rtl
        ? [{ ...k.num(value, { alignment: 'left' }), width: '*' }, { ...k.text(label), width: 'auto' }]
        : [{ ...k.text(label), width: 'auto' }, { ...k.num(value, { alignment: 'right' }), width: '*' }],
      columnGap: 12,
      ...style,
    }),
  };
  return k;
}

/** An amount with grouped thousands, with or without its currency's sign or code. */
const LONG_AMOUNT = /^\D{0,5}\d{1,3}(,\d{3})+\.\d{2,3}\D{0,5}$/;

/** MUT-2421: a fixed money column widens for an amount past 12 characters (pounds in the billions) rather than breaking the number; shorter amounts leave the widths as they are. */
export function fitAmounts(widths: (string | number)[], body: Node[][]): (string | number)[] {
  return widths.map((width, column) => {
    if (typeof width !== 'number') return width;
    let need = width;
    for (const row of body) {
      const cell = row[column] as { text?: Array<{ text: string }>; fontSize?: number; colSpan?: number } | undefined;
      if (!cell?.text || cell.colSpan) continue;
      const value = cell.text.map((run) => run.text).join('');
      if (value.length > 12 && LONG_AMOUNT.test(value)) need = Math.max(need, Math.ceil(value.length * (cell.fontSize ?? 10) * 0.56));
    }
    return need;
  });
}

/** The lines table's body: header row, then one row per line; columns in logical order (`rtl` mirrors them). */
export function lineRows(k: Kit, opts: { withUnitPrice: boolean; header: Node; cell: Node }): Node[][] {
  const { vm } = k;
  const l = vm.labels;
  // MUT-2143 (ADR-639): a delivery note adds its unit column and drops the money columns when it has no prices.
  const unit = vm.delivery !== null;
  const prices = !vm.delivery || vm.delivery.pricesShown;
  const head = [
    k.text(l.colIndex, opts.header),
    k.text(l.colDescription, opts.header),
    k.num(l.colQty, { ...opts.header, baseDirection: vm.rtl ? 'rtl' : 'ltr' }),
    ...(unit ? [k.text(l.colUnit, opts.header)] : []),
    ...(prices && opts.withUnitPrice ? [k.num(l.colUnitPrice, { ...opts.header, baseDirection: vm.rtl ? 'rtl' : 'ltr' })] : []),
    ...(prices ? [k.num(l.colAmount, { ...opts.header, baseDirection: vm.rtl ? 'rtl' : 'ltr' })] : []),
  ];
  const rows = vm.lines.map((line) => [
    k.num(line.index, { ...opts.cell, alignment: k.start }),
    { stack: [k.text(line.description, opts.cell), ...(line.tax || line.exempt ? [k.text(line.tax ?? l.vatExemptLine, { ...opts.cell, fontSize: 8 })] : [])] },
    k.num(line.quantity, opts.cell),
    ...(unit ? [k.text(line.unit, opts.cell)] : []),
    ...(prices && opts.withUnitPrice ? [k.num(line.unitPrice, opts.cell)] : []),
    ...(prices ? [k.num(line.amount, opts.cell)] : []),
  ]);
  return [head, ...rows];
}

/** pdfmake's page footer: the MTB3A line and "page x of y", each in the document's direction. */
export function footer(k: Kit, size = 8) {
  return (page: number, of: number): Node => ({
    columns: k.vm.rtl
      ? [k.text(k.vm.labels.page(page, of), { fontSize: size, alignment: 'left' }), k.text(k.vm.footer, { fontSize: size })]
      : [k.text(k.vm.footer, { fontSize: size }), k.text(k.vm.labels.page(page, of), { fontSize: size, alignment: 'right' })],
    margin: [40, 10, 40, 0],
  });
}

export function logoNode(k: Kit<KitView & { logo: Buffer | null }>, fit: [number, number]): Node | null {
  if (!k.vm.logo) return null;
  const png = k.vm.logo.subarray(0, 4).toString('hex') === '89504e47';
  return { image: `data:image/${png ? 'png' : 'jpeg'};base64,${k.vm.logo.toString('base64')}`, fit };
}

/** MUT-662: the framed "not a tax invoice" line (in the ink colour, never wrapped away). */
function noticeBox(k: Kit): Node {
  return { margin: [0, 6, 0, 8], table: { widths: ['*'], body: [[k.text(k.vm.notice ?? '', { bold: true, fontSize: 10, alignment: 'center', margin: [6, 4, 6, 4] })]] }, layout: { hLineColor: () => k.vm.ink, vLineColor: () => k.vm.ink } };
}

/** The document-level parts every style shares: page, fonts, direction, the draft watermark. */
export function documentFrame(k: Kit, parts: Array<Node | null>, margins: [number, number, number, number], footerSize?: number): Node {
  // MUT-2143: a part a document doesn't have (a delivery note's totals without prices) is null and leaves no gap.
  const content = parts.filter((n): n is Node => n !== null);
  return {
    pageSize: 'A4',
    pageMargins: margins,
    defaultStyle: { font: k.chain[0], fontSize: 10, baseDirection: k.vm.rtl ? 'rtl' : 'ltr', color: k.vm.ink, lineHeight: 1.25 },
    ...(k.vm.isDraft ? { watermark: { text: k.vm.mark, color: k.vm.ink, opacity: 0.08, bold: true, font: k.chain[0] } } : {}),
    info: { title: `${k.vm.title} ${k.vm.number}`, creator: 'MTB3A', producer: 'MTB3A' },
    footer: footer(k, footerSize),
    // MUT-662 (D16): a payment request's framed notice sits right under the header, in every style.
    content: withIqr(k.vm.notice ? [...content.slice(0, 1), noticeBox(k), ...content.slice(1)] : content, k.vm),
  };
}
