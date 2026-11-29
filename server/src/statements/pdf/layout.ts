import type { PdfFontFamily } from '../../pdf/fonts.js';
import type { DocumentLanguage } from '../../issuing/labels.js';
import { kit, logoNode, type Kit, type Node } from '../../issuing/pdf/layout.js';
import type { StatementPdfLine, StatementPdfModel } from './model.js';

/**
 * MUT-665: the two statement layouts on MUT-640's kit (fonts, runs, direction rules). "For the client" (P1) is A4
 * portrait with the letterhead, a six-column table, the framed balance and the note. "For the accountant" (P3) is A4
 * landscape with nine columns, the closing totals, the QR to the live link (only when one exists) and a checked-by
 * line. Lines are split into page-sized tables up front, so "carried forward" rows are deterministic and testable;
 * each table repeats its header row (`headerRows: 1`), and pages after the first carry a running header.
 */

type K = Kit<StatementPdfModel>;
type Margins = [number, number, number, number];

/** The issued documents' Modern faces (MUT-640): a sans that covers Arabic, Hebrew and Latin. */
export const STATEMENT_FONTS: Readonly<Record<DocumentLanguage, readonly PdfFontFamily[]>> = {
  he: ['PlexHebrew', 'ThmanyahSans'],
  en: ['PlexLatin', 'PlexHebrew', 'ThmanyahSans'],
  ar: ['ThmanyahSans', 'PlexHebrew'],
};

/** Rows per page, set low enough that a wrapped movement still fits; a longer page breaks inside pdfmake, header repeated. */
export const ROWS_PER_PAGE = {
  CLIENT: { first: 14, rest: 26 },
  ACCOUNTANT: { first: 12, rest: 18 },
} as const;

const CLIENT_MARGINS: Margins = [48, 60, 48, 56];
const ACCOUNTANT_MARGINS: Margins = [40, 56, 40, 48];
const CLIENT_WIDTH = 595 - CLIENT_MARGINS[0] - CLIENT_MARGINS[2];
const ACCOUNTANT_WIDTH = 842 - ACCOUNTANT_MARGINS[0] - ACCOUNTANT_MARGINS[2];

/** Splits the lines into page-sized chunks: the first page holds fewer (the letterhead takes its top). */
export function pageChunks<T>(lines: readonly T[], perPage: { first: number; rest: number }): T[][] {
  if (lines.length <= perPage.first) return [lines.slice()];
  const chunks: T[][] = [lines.slice(0, perPage.first)];
  for (let i = perPage.first; i < lines.length; i += perPage.rest) chunks.push(lines.slice(i, i + perPage.rest));
  return chunks;
}

/** Columns given in logical order; the table's `rtl` mirrors them for Hebrew and Arabic. */
function sideBySide(k: K, start: Node, end: Node, gap = 16): Node {
  return { columns: k.vm.rtl ? [end, start] : [start, end], columnGap: gap };
}

function businessBlock(k: K, nameSize: number): Node {
  const b = k.vm.business;
  return {
    stack: [
      k.text(b.name, { bold: true, fontSize: nameSize }),
      ...(b.idLine ? [k.text(b.idLine, { fontSize: 9 })] : []),
      ...(b.address ? [k.text(b.address, { fontSize: 9 })] : []),
      ...b.contact.map((c) => k.num(c, { alignment: k.start, fontSize: 9 })),
    ],
  };
}

function letterhead(k: K): Node {
  const logo = logoNode(k, [110, 56]);
  // AC2: without a logo the business name is set as type, larger.
  const block = { width: '*', ...businessBlock(k, logo ? 15 : 22) };
  return logo ? sideBySide(k, { width: 120, stack: [logo] }, block, 18) : block;
}

function runningHeader(k: K, margins: Margins, width: number, withPrinted: boolean) {
  const { vm } = k;
  const l = vm.labels;
  return (page: number): Node | null => {
    if (page === 1) return null;
    const start = k.text(`${vm.business.name} · ${l.title}`, { bold: true, fontSize: 9 });
    const end = k.text([vm.client.name, vm.period, vm.sign, ...(withPrinted ? [vm.printed] : [])].join(' · '), { fontSize: 8, alignment: k.end });
    return { stack: [sideBySide(k, { width: '*', ...start }, { width: 'auto', ...end }, 12), k.rule(1, [0, 4, 0, 0], width)], margin: [margins[0], 24, margins[2], 0] };
  };
}

function pageFooter(k: K, margins: Margins) {
  const { vm } = k;
  return (page: number, of: number): Node => {
    const made = k.text(`${vm.labels.footer} · ${vm.labels.notTaxShort}`, { fontSize: 8 });
    const count = k.text(vm.labels.page(page, of), { fontSize: 8, bold: true, alignment: k.end });
    return { ...sideBySide(k, { width: '*', ...made }, { width: 'auto', ...count }, 12), margin: [margins[0], 14, margins[2], 0] };
  };
}

const header = (k: K) => ({ bold: true, fontSize: 9, color: k.vm.ink });

function tableLayout(k: K, shaded: boolean) {
  return {
    hLineWidth: (i: number, node: { table: { body: unknown[]; headerRows?: number } }) => (i === 0 ? 0 : i === 1 ? 1.5 : i === node.table.body.length ? 1.5 : 0.5),
    vLineWidth: () => 0,
    hLineColor: (i: number) => (i <= 1 ? k.vm.ink : '#C9C9C9'),
    fillColor: (row: number) => (shaded && row === 0 ? '#F3F3F3' : null),
    paddingTop: () => 5,
    paddingBottom: () => 5,
  };
}

/** A carried or opening row: a label spanning the leading columns, the balance in the last. */
function spanRow(k: K, label: string, balance: string, columns: number, style: Node = {}): Node[] {
  return [{ ...k.text(label, { fontSize: 9, ...style }), colSpan: columns - 1 }, ...Array.from({ length: columns - 2 }, () => ({})), k.num(balance, { fontSize: 9, ...style })];
}

function totalsRow(k: K, label: string, columns: number): Node[] {
  const t = k.vm.totals;
  const lead = columns - 3;
  return [{ ...k.text(label, { bold: true, fontSize: 9 }), colSpan: lead }, ...Array.from({ length: lead - 1 }, () => ({})), k.num(t.debit, { bold: true, fontSize: 9 }), k.num(t.credit, { bold: true, fontSize: 9 }), k.num(t.closing, { bold: true, fontSize: 9 })];
}

function chunkTables(k: K, opts: { cells: (line: StatementPdfLine) => Node[]; head: Node[]; widths: (string | number)[]; perPage: { first: number; rest: number }; totalsLabel: string; shaded: boolean }): Node[] {
  const { vm } = k;
  const l = vm.labels;
  const columns = opts.head.length;
  const chunks = pageChunks(vm.lines, opts.perPage);
  return chunks.map((chunk, index) => {
    const first = index === 0;
    const last = index === chunks.length - 1;
    const before = first ? null : chunks[index - 1]!.at(-1)!.balance;
    // A copy per table: pdfmake lays a node out once, so a header shared between tables prints on the first only.
    const body: Node[][] = [structuredClone(opts.head)];
    body.push(first ? spanRow(k, `${vm.openingDate}  ${l.opening}`, vm.opening, columns) : spanRow(k, l.carriedForward, before!, columns, { italics: true }));
    for (const line of chunk) body.push(opts.cells(line));
    body.push(last ? totalsRow(k, opts.totalsLabel, columns) : spanRow(k, l.carriedNext, chunk.at(-1)!.balance, columns, { italics: true }));
    return { table: { headerRows: 1, dontBreakRows: true, widths: opts.widths, body }, rtl: vm.rtl, layout: tableLayout(k, opts.shaded), margin: [0, 8, 0, 0], ...(first ? {} : { pageBreak: 'before' }) };
  });
}

function closingBox(k: K): Node {
  const { vm } = k;
  const box = {
    width: 240,
    table: { widths: ['*'], body: [[{ stack: [k.text(vm.closingLabel, { fontSize: 9 }), k.num(vm.closingAmount, { bold: true, fontSize: 20, alignment: k.start })], margin: [10, 8, 10, 8] }]] },
    layout: { hLineColor: () => vm.ink, vLineColor: () => vm.ink, hLineWidth: () => 1.5, vLineWidth: () => 1.5 },
  };
  // The total sits at the end side: right in English, left in Hebrew and Arabic.
  return { columns: vm.rtl ? [box, { width: '*', text: '' }] : [{ width: '*', text: '' }, box], margin: [0, 14, 0, 0] };
}

function frame(k: K, content: Node[], opts: { landscape: boolean; margins: Margins; width: number; printedInHeader: boolean }): Node {
  const { vm } = k;
  return {
    pageSize: 'A4',
    pageOrientation: opts.landscape ? 'landscape' : 'portrait',
    pageMargins: opts.margins,
    defaultStyle: { font: k.chain[0], fontSize: 10, baseDirection: vm.rtl ? 'rtl' : 'ltr', color: vm.ink, lineHeight: 1.2 },
    info: { title: `${vm.labels.title} · ${vm.client.name}`, creator: 'MTB3A', producer: 'MTB3A' },
    header: runningHeader(k, opts.margins, opts.width, opts.printedInHeader),
    footer: pageFooter(k, opts.margins),
    content,
  };
}

export function clientLayout(k: K): Node {
  const { vm } = k;
  const l = vm.labels;
  const [cDate, cMove, cDoc, cDebit, cCredit, cBalance] = l.clientColumns;
  const head = [k.text(cDate, header(k)), k.text(cMove, header(k)), k.text(cDoc, header(k)), k.num(cDebit, header(k)), k.num(cCredit, header(k)), k.num(cBalance, header(k))];
  const cells = (line: StatementPdfLine): Node[] => [k.num(line.date, { fontSize: 9, alignment: k.start }), k.text(line.movement, { fontSize: 9 }), k.text(line.document, { fontSize: 9, color: '#4A4A4A' }), k.num(line.debit, { fontSize: 9 }), k.num(line.credit, { fontSize: 9 }), k.num(line.balance, { fontSize: 9 })];
  const toBlock = { stack: [k.text(l.to, { bold: true, fontSize: 8, color: '#5F5F64' }), k.text(vm.client.name, { bold: true, fontSize: 12 }), ...(vm.client.idLine ? [k.text(vm.client.idLine, { fontSize: 9 })] : []), ...(vm.client.address ? [k.text(vm.client.address, { fontSize: 9 })] : [])] };
  const periodBlock = { stack: [k.text(l.period, { bold: true, fontSize: 8, color: '#5F5F64' }), k.text(vm.period, { fontSize: 9 }), k.text(vm.currencyLine, { fontSize: 9 }), k.text(vm.issued, { fontSize: 9 })] };
  const content: Node[] = [
    letterhead(k),
    k.rule(2, [0, 10, 0, 10], CLIENT_WIDTH),
    k.text(l.title, { bold: true, fontSize: 20 }),
    k.text(l.notTax, { fontSize: 9, color: '#4A4A4A', margin: [0, 0, 0, 10] }),
    { ...sideBySide(k, { width: '*', ...toBlock }, { width: '*', ...periodBlock }, 24), margin: [0, 0, 0, 6] },
    ...chunkTables(k, { cells, head, widths: [54, '*', 100, 58, 58, 64], perPage: ROWS_PER_PAGE.CLIENT, totalsLabel: l.totals, shaded: false }),
    closingBox(k),
    ...(vm.note ? [k.text(vm.note, { fontSize: 9, margin: [0, 12, 0, 0] })] : []),
  ];
  return frame(k, content, { landscape: false, margins: CLIENT_MARGINS, width: CLIENT_WIDTH, printedInHeader: false });
}

function qrBlock(k: K): Node[] {
  const { vm } = k;
  if (!vm.qrUrl) return [];
  // Basel, 2026-11-29: no live link, no QR block; nothing is printed in its place.
  return [{ width: 72, qr: vm.qrUrl, fit: 72, foreground: vm.ink }, { width: '*', stack: [k.text(vm.labels.qr, { fontSize: 8 })] }];
}

export function accountantLayout(k: K): Node {
  const { vm } = k;
  const l = vm.labels;
  const c = l.accountantColumns;
  const head = c.map((label, i) => (i >= 6 ? k.num(label, header(k)) : k.text(label, header(k))));
  const cells = (line: StatementPdfLine): Node[] => [
    k.num(line.date, { fontSize: 8.5, alignment: k.start }),
    k.num(line.entryNo, { fontSize: 8.5, alignment: k.start }),
    k.text(line.movement, { fontSize: 8.5 }),
    k.text(line.docType, { fontSize: 8.5 }),
    k.num(line.docNo, { fontSize: 8.5, alignment: k.start }),
    k.num(line.due, { fontSize: 8.5, alignment: k.start }),
    k.num(line.debit, { fontSize: 8.5 }),
    k.num(line.credit, { fontSize: 8.5 }),
    k.num(line.balance, { fontSize: 8.5, bold: true }),
  ];
  const logo = logoNode(k, [80, 40]);
  const business = { width: '*', ...businessBlock(k, 13) };
  const title = { width: '*', stack: [k.text(l.title, { bold: true, fontSize: 16, alignment: 'center' }), k.text([vm.client.name, vm.client.idLine].filter(Boolean).join(' · '), { fontSize: 9, alignment: 'center' })] };
  const facts = { width: '*', stack: [k.text(vm.period, { fontSize: 8.5, alignment: k.end }), k.text(`${vm.currencyLine} · ${l.notTaxShort}`, { fontSize: 8.5, alignment: k.end }), k.text(vm.printed, { fontSize: 8.5, alignment: k.end })] };
  const top = [...(logo ? [{ width: 90, stack: [logo] }] : []), business, title, facts];
  const signature = { width: 220, stack: [{ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 220, y2: 0, lineWidth: 1, lineColor: vm.ink }], margin: [0, 24, 0, 4] }, k.text(l.checkedBy, { fontSize: 8.5 })] };
  const closingRow = [...qrBlock(k), ...(vm.qrUrl ? [] : [{ width: '*', text: '' }]), signature];
  const content: Node[] = [
    { columns: vm.rtl ? [...top].reverse() : top, columnGap: 14 },
    k.rule(2, [0, 8, 0, 4], ACCOUNTANT_WIDTH),
    ...chunkTables(k, { cells, head, widths: [50, 44, '*', 76, 50, 50, 62, 62, 66], perPage: ROWS_PER_PAGE.ACCOUNTANT, totalsLabel: l.totalsClosing, shaded: true }),
    { columns: vm.rtl ? [...closingRow].reverse() : closingRow, columnGap: 14, margin: [0, 18, 0, 0], unbreakable: true },
  ];
  return frame(k, content, { landscape: true, margins: ACCOUNTANT_MARGINS, width: ACCOUNTANT_WIDTH, printedInHeader: true });
}

export function layoutStatement(vm: StatementPdfModel): Node {
  const k = kit(vm, STATEMENT_FONTS[vm.language]);
  return vm.layout === 'ACCOUNTANT' ? accountantLayout(k) : clientLayout(k);
}
