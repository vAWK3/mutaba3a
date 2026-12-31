import type { PdfFontFamily } from '../../pdf/fonts.js';
import type { DocumentLanguage } from '../labels.js';
import { documentFrame, kit, fitAmounts, lineRows, logoNode, type Kit, type Node } from './layout.js';
import type { PdfViewModel } from './model.js';
import type { DocumentStyle } from '../types.js';

/**
 * MUT-1614: the first look (MUT-640), unchanged, printed while DOCUMENT_LOOK_V2 is off. Deleted with the switch.
 *
 * MUT-640: the document styles a business chooses (Basel, 2026-11-22; canvas https://claude.ai/artifact/EevXQWU3AyFvJxugLTGrNC).
 * Each is a layout over the same view model: they differ in layout, typeface, size and information architecture,
 * never in colour (black or blue ink on white). A new style is one entry in issuing/types plus its layout here and its
 * fixtures in the gate test.
 */
interface StyleDefinition {
  fonts: Record<DocumentLanguage, readonly PdfFontFamily[]>;
  layout: (k: Kit) => Node;
}

const cell = (padding = 4) => ({ margin: [padding, padding, padding, padding] as [number, number, number, number] });

function parties(k: Kit, opts: { boxed: boolean; nameSize: number }): Node {
  const { vm } = k;
  const customer = vm.customer
    ? { stack: [k.text(vm.labels.billTo, { bold: true, fontSize: 9 }), k.text(vm.customer.name, { bold: true, fontSize: opts.nameSize }), ...(vm.customer.attn ? [k.text(vm.customer.attn)] : []), ...(vm.customer.idLine ? [k.text(vm.customer.idLine)] : []), ...(vm.customer.address ? [k.text(vm.customer.address)] : [])] }
    : { text: '' };
  const meta = { stack: vm.meta.map((m) => k.pair(m.label, m.value, { margin: [0, 1, 0, 1] })) };
  const box = (n: Node) => (opts.boxed ? { table: { widths: ['*'], body: [[{ ...n, ...cell(8) }]] }, layout: { hLineColor: () => vm.ink, vLineColor: () => vm.ink, hLineWidth: () => 1, vLineWidth: () => 1 } } : n);
  const cols = [box(customer), box(meta)];
  return { columns: vm.rtl ? [...cols].reverse() : cols, columnGap: 16, margin: [0, 8, 0, 8] };
}

/**
 * The business's details, at the start side: right-to-left text in pdfmake-rtl keeps to its start edge, so an
 * end-aligned RTL block drifts (D-PDF5: the logo takes the end side instead).
 */
function issuerBlock(k: Kit, nameSize: number): Node {
  const { vm } = k;
  return {
    stack: [
      k.text(vm.issuer.name, { bold: true, fontSize: nameSize }),
      ...(vm.issuer.idLine ? [k.text(vm.issuer.idLine)] : []),
      ...(vm.issuer.address ? [k.text(vm.issuer.address)] : []),
      ...vm.issuer.contact.map((c) => k.num(c, { alignment: k.start })),
    ],
  };
}

/** The original/copy/draft mark in a box that never wraps. */
function markBox(k: Kit, size: number): Node {
  return { width: 80, table: { widths: ['*'], body: [[k.text(k.vm.mark, { bold: true, fontSize: size, alignment: 'center', noWrap: true, margin: [4, 2, 4, 2] })]] }, layout: { hLineColor: () => k.vm.ink, vLineColor: () => k.vm.ink } };
}

function totalsBlock(k: Kit, opts: { boxed: boolean; grandSize: number; width: number }): Node | null {
  const { vm } = k;
  // MUT-2143: a delivery note without prices has no totals.
  if (!vm.grand) return null;
  const rows = [
    ...vm.totals.map((t) => k.pair(t.label, t.value, { margin: [0, 2, 0, 2] })),
    { ...k.rule(opts.boxed ? 2 : 1.5, [0, 4, 0, 4], opts.width) },
    k.pair(vm.grand.label, vm.grand.value, { bold: true, fontSize: opts.grandSize }),
    ...(vm.pricesIncludeVat ? [k.text(vm.labels.vatIncluded, { fontSize: 8, margin: [0, 2, 0, 0] })] : []),
    // MUT-1867: the shekel equivalent and the rate line under the grand total; the export legend last.
    ...(vm.shekel ? [k.text(vm.shekel.heading, { bold: true, fontSize: 8, margin: [0, 6, 0, 1] }), ...vm.shekel.rows.map((r) => k.pair(r.label, r.value, { margin: [0, 1, 0, 1] })), k.text(vm.shekel.rate, { fontSize: 8, margin: [0, 2, 0, 0] })] : []),
    ...(vm.legend ? [k.text(vm.legend, { fontSize: 8, margin: [0, 4, 0, 0] })] : []),
  ];
  const block = { width: opts.width, stack: rows };
  const spacer = { width: '*', text: '' };
  // The totals sit at the end side: right in English, left in Hebrew and Arabic.
  return { columns: vm.rtl ? [block, spacer] : [spacer, block], margin: [0, 10, 0, 10] };
}

/** A "label value" line whose value is words (a bank or a holder's name), in the document's direction, not a left-to-right run. */
function wordsPair(k: Kit, label: string, value: string, size: number): Node {
  const name = { ...k.text(label, { fontSize: size }), width: 'auto' };
  const words = { ...k.text(value, { fontSize: size, alignment: k.vm.rtl ? 'left' : 'right' }), width: '*' };
  return { columns: k.vm.rtl ? [words, name] : [name, words], columnGap: 12 };
}

function closing(k: Kit, size = 9): Node[] {
  const { vm } = k;
  return [
    ...(vm.payment.length ? [{ stack: vm.payment.map((p) => k.pair(p.label, p.value, { fontSize: size })), margin: [0, 6, 0, 6] }] : []),
    // MUT-1607: the account to pay into; one unbreakable block so it is never split across pages.
    ...(vm.transfer ? [{ unbreakable: true, margin: [0, 6, 0, 6], stack: [k.text(vm.transfer.heading, { bold: true, fontSize: size }), ...vm.transfer.rows.map((r) => (r.words ? wordsPair(k, r.label, r.value, size) : k.pair(r.label, r.value, { fontSize: size })))] }] : []),
    ...(vm.notes ? [k.text(vm.labels.notes, { bold: true, fontSize: size }), k.text(vm.notes, { fontSize: size })] : []),
  ];
}

function linesTable(k: Kit, opts: { widths: (string | number)[]; withUnitPrice: boolean; grid: boolean; headerRule: number; padding: number }): Node {
  const { vm } = k;
  const body = lineRows(k, { withUnitPrice: opts.withUnitPrice, header: { bold: true, fontSize: 9 }, cell: {} });
  // MUT-2143: a delivery note's unit column after the quantity, its money columns only with prices.
  const [index, description, quantity, ...money] = opts.widths;
  const widths = vm.delivery ? [index, description, quantity, 56, ...(vm.delivery.pricesShown ? money : [])] : opts.widths;
  return {
    table: { headerRows: 1, widths: fitAmounts(widths as (string | number)[], body), body },
    rtl: vm.rtl,
    layout: {
      hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === 1 ? opts.headerRule : opts.grid || i === 0 || i === node.table.body.length ? 1 : 0.5),
      vLineWidth: () => (opts.grid ? 1 : 0),
      hLineColor: () => vm.ink,
      vLineColor: () => vm.ink,
      paddingTop: () => opts.padding,
      paddingBottom: () => opts.padding,
    },
    margin: [0, 6, 0, 0],
  };
}

const PROFESSIONAL: StyleDefinition = {
  fonts: { he: ['FrankRuhl', 'ThmanyahSerif'], en: ['FrankRuhl', 'ThmanyahSerif'], ar: ['ThmanyahSerif', 'FrankRuhl'] },
  layout: (k) => {
    const { vm } = k;
    const logo = logoNode(k, [120, 60]);
    const logoCol = { width: 130, stack: [logo ?? { text: '' }] };
    const head = { columns: vm.rtl ? [logoCol, { width: '*', ...issuerBlock(k, 15) }] : [{ width: '*', ...issuerBlock(k, 15) }, logoCol], columnGap: 20 };
    const titleRow = {
      columns: [
        { stack: [k.text(`${vm.title} ${vm.labels.no} `, { bold: true, fontSize: 20 }), ...(vm.legalTitle ? [k.text(vm.legalTitle, { fontSize: 11 })] : [])], width: '*' },
        markBox(k, 11),
      ].map((c) => c),
      columnGap: 12,
    };
    const number = k.num(vm.number, { bold: true, fontSize: 20, alignment: k.start });
    return documentFrame(k, [head, k.rule(3, [0, 10, 0, 10]), { ...titleRow, columns: vm.rtl ? [...titleRow.columns].reverse() : titleRow.columns }, number, parties(k, { boxed: true, nameSize: 12 }), linesTable(k, { widths: [18, '*', 40, 70, 75], withUnitPrice: true, grid: true, headerRule: 2, padding: 4 }), totalsBlock(k, { boxed: true, grandSize: 13, width: 230 }), ...closing(k)], [40, 44, 40, 50]);
  },
};

const MODERN: StyleDefinition = {
  fonts: { he: ['PlexHebrew', 'ThmanyahSans'], en: ['PlexLatin', 'PlexHebrew', 'ThmanyahSans'], ar: ['ThmanyahSans', 'PlexHebrew'] },
  layout: (k) => {
    const { vm } = k;
    const logo = logoNode(k, [96, 48]);
    const logoCol = { width: '*', stack: [logo ?? { text: '' }] };
    const top = { columns: vm.rtl ? [markBox(k, 9), logoCol] : [logoCol, markBox(k, 9)] };
    const strip = {
      columns: [...vm.meta, ...(vm.grand ? [vm.grand] : [])].map((m) => ({ stack: [k.text(m.label, { fontSize: 8 }), k.num(m.value, { bold: true, fontSize: 12, alignment: k.start })] })),
      columnGap: 12,
      margin: [0, 6, 0, 10],
    };
    return documentFrame(
      k,
      [
        top,
        k.text(vm.title, { bold: true, fontSize: 28, margin: [0, 14, 0, 0] }),
        { columns: vm.rtl ? [{ width: '*', text: '' }, { ...k.num(vm.number, { fontSize: 18 }), width: 'auto' }, { ...k.text(vm.labels.no, { fontSize: 18 }), width: 'auto' }] : [{ ...k.text(vm.labels.no, { fontSize: 18 }), width: 'auto' }, { ...k.num(vm.number, { fontSize: 18, alignment: 'left' }), width: 'auto' }, { width: '*', text: '' }], columnGap: 6 },
        ...(vm.legalTitle ? [k.text(vm.legalTitle, { fontSize: 10 })] : []),
        k.rule(2, [0, 10, 0, 6]),
        { ...strip, columns: vm.rtl ? [...strip.columns].reverse() : strip.columns },
        { columns: vm.rtl ? [vm.customer ? partiesStack(k, vm.labels.billTo, vm.customer) : { text: '' }, partiesStack(k, vm.labels.from, { name: vm.issuer.name, idLine: vm.issuer.idLine, address: vm.issuer.address })] : [partiesStack(k, vm.labels.from, { name: vm.issuer.name, idLine: vm.issuer.idLine, address: vm.issuer.address }), vm.customer ? partiesStack(k, vm.labels.billTo, vm.customer) : { text: '' }], columnGap: 24 },
        linesTable(k, { widths: [16, '*', 40, 70, 75], withUnitPrice: true, grid: false, headerRule: 2, padding: 7 }),
        totalsBlock(k, { boxed: false, grandSize: 18, width: 250 }),
        ...closing(k),
      ],
      [40, 40, 40, 50],
    );
  },
};

function partiesStack(k: Kit, heading: string, party: { name: string; attn?: string | null; idLine: string | null; address: string | null }): Node {
  return { stack: [k.text(heading, { fontSize: 8, bold: true }), k.text(party.name, { bold: true, fontSize: 12 }), ...(party.attn ? [k.text(party.attn)] : []), ...(party.idLine ? [k.text(party.idLine)] : []), ...(party.address ? [k.text(party.address)] : [])], margin: [0, 4, 0, 8] };
}

const MINIMAL: StyleDefinition = {
  fonts: { he: ['Assistant', 'ThmanyahSans'], en: ['Assistant', 'ThmanyahSans'], ar: ['ThmanyahSans', 'Assistant'] },
  layout: (k) => {
    const { vm } = k;
    const logo = logoNode(k, [72, 36]);
    const title = { stack: [k.text(`${vm.title}`, { bold: true, fontSize: 15 }), k.num(vm.number, { fontSize: 15, alignment: k.start }), k.text(vm.legalTitle ? `${vm.mark} · ${vm.legalTitle}` : vm.mark, { fontSize: 8 })] };
    const issuerLine = [vm.issuer.name, vm.issuer.idLine, vm.issuer.address, ...vm.issuer.contact].filter(Boolean).join(' · ');
    return documentFrame(
      k,
      [
        { columns: vm.rtl ? [logo ?? { text: '' }, title].reverse() : [title, logo ?? { text: '' }] },
        parties(k, { boxed: false, nameSize: 11 }),
        linesTable(k, { widths: [14, '*', 36, 64, 70], withUnitPrice: true, grid: false, headerRule: 0.75, padding: 6 }),
        totalsBlock(k, { boxed: false, grandSize: 14, width: 220 }),
        ...closing(k, 8),
        k.text(issuerLine, { fontSize: 8, margin: [0, 24, 0, 0] }),
      ],
      [56, 56, 56, 50],
      7,
    );
  },
};

const STYLES: Record<DocumentStyle, StyleDefinition> = { PROFESSIONAL, MODERN, MINIMAL };

export function layoutDocumentV1(vm: PdfViewModel, style: DocumentStyle): Node {
  const definition = STYLES[style];
  return definition.layout(kit(vm, definition.fonts[vm.language]));
}
