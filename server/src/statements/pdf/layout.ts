import type { PdfFontFamily } from '../../pdf/fonts.js';
import type { DocumentLanguage } from '../../issuing/labels.js';
import { kit, logoNode, type Kit, type Node } from '../../issuing/pdf/layout.js';
import { chainsFor, resolveLayout, scaled, type NativeLayout, type ResolvedLayout } from '../../doc-layout/index.js';
import type { BrandPageLayout } from '../../repositories/ports.js';
import type { StatementPdfLine, StatementPdfModel } from './model.js';

/**
 * MUT-665: the two statement layouts on MUT-640's kit (fonts, runs, direction rules). "For the client" (P1) is A4
 * portrait with the letterhead, a six-column table, the framed balance and the note. "For the accountant" (P3) is A4
 * landscape with nine columns, the closing totals, the QR to the live link (only when one exists) and a checked-by
 * line. Lines are split into page-sized tables up front, so "carried forward" rows are deterministic and testable;
 * each table repeats its header row (`headerRows: 1`), and pages after the first carry a running header.
 */

/** MUT-2299 (ADR-700): the kit plus the resolved page (`L`) and the heading-font kit (the body kit's own when no layout is given). */
type K = Kit<StatementPdfModel> & { L: ResolvedLayout; heading: Kit<StatementPdfModel> };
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

/** MUT-2299 (ADR-700 d2): each statement's own layout (what it printed before the page layout): margins, 10 pt base, line height 1.2, IBM Plex. */
export const STATEMENT_NATIVE = {
  CLIENT: { margins: [48, 60, 48, 56], base: 10, lineHeight: 1.2, bodyFamily: 'Plex', headingFamily: 'Plex' },
  ACCOUNTANT: { margins: [40, 56, 40, 48], base: 10, lineHeight: 1.2, bodyFamily: 'Plex', headingFamily: 'Plex' },
} as const satisfies Record<string, NativeLayout>;

/** MUT-2299: what the running header (from 24 pt down) and the footer band (14 pt + a line) need inside the margins; a layout's margins are raised to it. */
const FURNITURE_FLOOR = { top: 48, bottom: 32 } as const;
/** MUT-2299: the running header and footer text keep their sizes whatever the base size is (they live in the margins). */
const FURNITURE = { title: 9, meta: 8 } as const;
/** MUT-2299: a table row's vertical padding (top + bottom), its hairline, and the room a wrapped movement needs (as ROWS_PER_PAGE's slack). */
const ROW_PADDING = 10;
const ROW_HAIRLINE = 0.5;
const WRAP_ALLOWANCE = 1.25;
/** MUT-2299: the header row, the opening or carried row and the totals or carried row each page's table carries besides its movements. */
const TABLE_FURNITURE_ROWS = 3;
/** MUT-2299: fixed columns never take more than this share of the content width. */
const FIXED_SHARE = 0.7;

/** MUT-2299: a body size and a heading size on the resolved layout; the statement's own numbers when it is native. */
const sz = (k: K, n: number): number => scaled(n, k.L.k);
const hz = (k: K, n: number): number => scaled(n, k.L.k * k.L.heading);
/** A fixed width (a box, a signature line) grows with the base size; native untouched. */
const fw = (k: K, n: number): number => (k.L.native ? n : Math.round(n * k.L.k));

/** MUT-2299: the page a statement prints on; the accountant statement is landscape (the portrait page turned). */
export function statementPage(layout: BrandPageLayout | null, kind: StatementLayoutKind): ResolvedLayout {
  const L = resolveLayout({ layout, native: STATEMENT_NATIVE[kind], floor: FURNITURE_FLOOR });
  if (kind === 'CLIENT') return L;
  const [left, top, right, bottom] = L.margins;
  return { ...L, width: L.height, height: L.width, contentWidth: L.height - left - right, contentHeight: L.width - top - bottom };
}

type StatementLayoutKind = keyof typeof STATEMENT_NATIVE;

/** MUT-2299: the rows per table page from the content height (today's fixed numbers while native); at least 1 on every page. */
export function rowsPerPage(L: ResolvedLayout, kind: StatementLayoutKind): { first: number; rest: number } {
  if (L.native) return ROWS_PER_PAGE[kind];
  const k = L.k;
  const row = (scaled(kind === 'CLIENT' ? 9 : 8.5, k) * L.lineHeight + ROW_PADDING + ROW_HAIRLINE) * WRAP_ALLOWANCE;
  const rest = Math.max(1, Math.floor(L.contentHeight / row) - TABLE_FURNITURE_ROWS);
  const hk = k * L.heading;
  // The first page's blocks above the table: the letterhead, the rule, the title and the blocks (client); one band of the three columns (accountant).
  const above = kind === 'CLIENT' ? 56 + 20 + (scaled(20, hk) + scaled(9, k)) * L.lineHeight + 10 + 4 * scaled(9, k) * L.lineHeight + 14 : Math.max(40, 4 * scaled(9, k) * L.lineHeight + scaled(13, hk)) + 26;
  return { first: Math.max(1, rest - Math.ceil(above / row)), rest };
}

/** MUT-2299: fixed column widths grow with the base size and never take more than FIXED_SHARE of the content width; native untouched. */
function fitWidths(k: K, widths: (string | number)[]): (string | number)[] {
  if (k.L.native) return widths;
  const grown = widths.map((w) => (typeof w === 'number' ? w * k.L.k : w));
  const fixed = grown.reduce<number>((sum, w) => sum + (typeof w === 'number' ? w : 0), 0);
  const factor = Math.min(1, (k.L.contentWidth * FIXED_SHARE) / fixed);
  return grown.map((w) => (typeof w === 'number' ? Math.round(w * factor * 4) / 4 : w));
}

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
      k.heading.text(b.name, { bold: true, fontSize: nameSize }),
      ...(b.idLine ? [k.text(b.idLine, { fontSize: sz(k, 9) })] : []),
      ...(b.address ? [k.text(b.address, { fontSize: sz(k, 9) })] : []),
      ...b.contact.map((c) => k.num(c, { alignment: k.start, fontSize: sz(k, 9) })),
    ],
  };
}

function letterhead(k: K): Node {
  const logo = logoNode(k, [110, 56]);
  // AC2: without a logo the business name is set as type, larger.
  const block = { width: '*', ...businessBlock(k, hz(k, logo ? 15 : 22)) };
  return logo ? sideBySide(k, { width: 120, stack: [logo] }, block, 18) : block;
}

function runningHeader(k: K, margins: Margins, width: number, withPrinted: boolean) {
  const { vm } = k;
  const l = vm.labels;
  return (page: number): Node | null => {
    if (page === 1) return null;
    const start = k.text(`${vm.business.name} · ${l.title}`, { bold: true, fontSize: FURNITURE.title });
    const end = k.text([vm.client.name, vm.period, vm.sign, ...(withPrinted ? [vm.printed] : [])].join(' · '), { fontSize: FURNITURE.meta, alignment: k.end });
    return { stack: [sideBySide(k, { width: '*', ...start }, { width: 'auto', ...end }, 12), k.rule(1, [0, 4, 0, 0], width)], margin: [margins[0], 24, margins[2], 0] };
  };
}

function pageFooter(k: K, margins: Margins) {
  const { vm } = k;
  return (page: number, of: number): Node => {
    const made = k.text(`${vm.labels.footer} · ${vm.labels.notTaxShort}`, { fontSize: FURNITURE.meta });
    const count = k.text(vm.labels.page(page, of), { fontSize: FURNITURE.meta, bold: true, alignment: k.end });
    return { ...sideBySide(k, { width: '*', ...made }, { width: 'auto', ...count }, 12), margin: [margins[0], 14, margins[2], 0] };
  };
}

/** MUT-1972: rules, headings and the balance box take the accent on the invoice look; else the ink. */
const accentInk = (k: K): string => k.vm.look?.accent ?? k.vm.ink;
const header = (k: K) => ({ bold: true, fontSize: sz(k, 9), color: accentInk(k) });

function tableLayout(k: K, shaded: boolean) {
  return {
    hLineWidth: (i: number, node: { table: { body: unknown[]; headerRows?: number } }) => (i === 0 ? 0 : i === 1 ? 1.5 : i === node.table.body.length ? 1.5 : 0.5),
    vLineWidth: () => 0,
    hLineColor: (i: number) => (i <= 1 ? accentInk(k) : '#C9C9C9'),
    fillColor: (row: number) => (shaded && row === 0 ? '#F3F3F3' : null),
    paddingTop: () => ROW_PADDING / 2,
    paddingBottom: () => ROW_PADDING / 2,
  };
}

/** A carried or opening row: a label spanning the leading columns, the balance in the last. */
function spanRow(k: K, label: string, balance: string, columns: number, style: Node = {}): Node[] {
  return [{ ...k.text(label, { fontSize: sz(k, 9), ...style }), colSpan: columns - 1 }, ...Array.from({ length: columns - 2 }, () => ({})), k.num(balance, { fontSize: sz(k, 9), ...style })];
}

function totalsRow(k: K, label: string, columns: number): Node[] {
  const t = k.vm.totals;
  const lead = columns - 3;
  const f = sz(k, 9);
  return [{ ...k.text(label, { bold: true, fontSize: f }), colSpan: lead }, ...Array.from({ length: lead - 1 }, () => ({})), k.num(t.debit, { bold: true, fontSize: f }), k.num(t.credit, { bold: true, fontSize: f }), k.num(t.closing, { bold: true, fontSize: f })];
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
    return { table: { headerRows: 1, dontBreakRows: true, widths: fitWidths(k, opts.widths), body }, rtl: vm.rtl, layout: tableLayout(k, opts.shaded), margin: [0, 8, 0, 0], ...(first ? {} : { pageBreak: 'before' }) };
  });
}

function closingBox(k: K): Node {
  const { vm } = k;
  const box = {
    width: fw(k, 240),
    table: { widths: ['*'], body: [[{ stack: [k.text(vm.closingLabel, { fontSize: sz(k, 9) }), k.num(vm.closingAmount, { bold: true, fontSize: hz(k, 20), alignment: k.start })], margin: [10, 8, 10, 8] }]] },
    layout: { hLineColor: () => accentInk(k), vLineColor: () => accentInk(k), hLineWidth: () => 1.5, vLineWidth: () => 1.5 },
  };
  // The total sits at the end side: right in English, left in Hebrew and Arabic.
  return { columns: vm.rtl ? [box, { width: '*', text: '' }] : [{ width: '*', text: '' }, box], margin: [0, 14, 0, 0] };
}

/** MUT-2299 (ADR-700): the page from the resolved layout (size, margins, base size, line height); native it is today's `A4`, margins, 10 pt and 1.2. */
function frame(k: K, content: Node[], opts: { landscape: boolean; printedInHeader: boolean }): Node {
  const { vm, L } = k;
  const margins: Margins = L.margins;
  return {
    pageSize: L.pageSize,
    pageOrientation: opts.landscape ? 'landscape' : 'portrait',
    pageMargins: margins,
    defaultStyle: { font: k.chain[0], fontSize: sz(k, 10), baseDirection: vm.rtl ? 'rtl' : 'ltr', color: vm.ink, lineHeight: L.lineHeight },
    info: { title: `${vm.labels.title} · ${vm.client.name}`, creator: 'MTB3A', producer: 'MTB3A' },
    header: runningHeader(k, margins, ruleLength(L), opts.printedInHeader),
    footer: pageFooter(k, margins),
    content,
  };
}

/** The content width as a rule's length: whole points (today's 499 and 762). */
const ruleLength = (L: ResolvedLayout): number => Math.round(L.contentWidth);

/** MUT-1972 (layout C, side rule): one block with the accent rule on its start side. */
function sideRule(k: K, stack: Node[]): Node {
  return {
    table: { widths: ['*'], body: [[{ stack }]] },
    layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === (k.vm.rtl ? 1 : 0) ? 5 : 0), vLineColor: () => accentInk(k), paddingLeft: () => 10, paddingRight: () => 10, paddingTop: () => 2, paddingBottom: () => 2 },
  };
}

/** The client's details, each printed only when set. */
function clientDetails(k: K): Node[] {
  const { vm } = k;
  const f = sz(k, 9);
  const extra = vm.look!.client;
  const words = [extra.attn, vm.client.idLine, vm.client.address, extra.country].filter((v): v is string => Boolean(v));
  return [
    k.text(vm.labels.to, { bold: true, fontSize: sz(k, 8), color: accentInk(k) }),
    k.heading.text(vm.client.name, { bold: true, fontSize: hz(k, 12) }),
    ...words.map((v) => k.text(v, { fontSize: f })),
    ...extra.contact.map((c) => k.num(c, { alignment: k.start, fontSize: f })),
  ];
}

/** The business beside its logo (at the end side). */
function ruledBusiness(k: K, nameSize: number): Node {
  const logo = logoNode(k, [110, 56]);
  const block = { width: '*', ...businessBlock(k, nameSize) };
  return logo ? sideBySide(k, block, { width: 120, stack: [logo] }, 18) : block;
}

export function clientLayout(k: K): Node {
  const { vm } = k;
  const l = vm.labels;
  const f = sz(k, 9);
  const [cDate, cMove, cDoc, cDebit, cCredit, cBalance] = l.clientColumns;
  const head = [k.text(cDate, header(k)), k.text(cMove, header(k)), k.text(cDoc, header(k)), k.num(cDebit, header(k)), k.num(cCredit, header(k)), k.num(cBalance, header(k))];
  const cells = (line: StatementPdfLine): Node[] => [k.num(line.date, { fontSize: f, alignment: k.start }), k.text(line.movement, { fontSize: f }), k.text(line.document, { fontSize: f, color: '#4A4A4A' }), k.num(line.debit, { fontSize: f }), k.num(line.credit, { fontSize: f }), k.num(line.balance, { fontSize: f })];
  const toBlock = { stack: [k.text(l.to, { bold: true, fontSize: sz(k, 8), color: '#5F5F64' }), k.heading.text(vm.client.name, { bold: true, fontSize: hz(k, 12) }), ...(vm.client.idLine ? [k.text(vm.client.idLine, { fontSize: f })] : []), ...(vm.client.address ? [k.text(vm.client.address, { fontSize: f })] : [])] };
  const periodBlock = { stack: [k.text(l.period, { bold: true, fontSize: sz(k, 8), color: '#5F5F64' }), k.text(vm.period, { fontSize: f }), k.text(vm.currencyLine, { fontSize: f }), k.text(vm.issued, { fontSize: f })] };
  const title = [k.heading.text(l.title, { bold: true, fontSize: hz(k, 20), ...(vm.look ? { color: accentInk(k), margin: [0, 12, 0, 0] } : {}) }), k.text(l.notTax, { fontSize: f, color: '#4A4A4A', margin: [0, 0, 0, 10] })];
  const opening: Node[] = vm.look
    ? [sideRule(k, [ruledBusiness(k, hz(k, 15)), k.rule(0.5, [0, 8, 0, 8], Math.round(ruleLength(k.L) - 25)), ...clientDetails(k)]), ...title, { ...periodBlock, margin: [0, 0, 0, 6] }]
    : [letterhead(k), k.rule(2, [0, 10, 0, 10], ruleLength(k.L)), ...title, { ...sideBySide(k, { width: '*', ...toBlock }, { width: '*', ...periodBlock }, 24), margin: [0, 0, 0, 6] }];
  const perPage = rowsPerPage(k.L, 'CLIENT');
  const content: Node[] = [
    ...opening,
    // The invoice look's two-party block is taller, so its first page holds fewer rows.
    ...chunkTables(k, { cells, head, widths: [54, '*', 100, 58, 58, 64], perPage: vm.look ? { ...perPage, first: Math.max(1, perPage.first - 6) } : perPage, totalsLabel: l.totals, shaded: false }),
    closingBox(k),
    ...(vm.note ? [k.text(vm.note, { fontSize: f, margin: [0, 12, 0, 0] })] : []),
  ];
  return frame(k, content, { landscape: false, printedInHeader: false });
}

function qrBlock(k: K): Node[] {
  const { vm } = k;
  if (!vm.qrUrl) return [];
  // Basel, 2026-11-29: no live link, no QR block; nothing is printed in its place.
  return [{ width: 72, qr: vm.qrUrl, fit: 72, foreground: vm.ink }, { width: '*', stack: [k.text(vm.labels.qr, { fontSize: sz(k, 8) })] }];
}

export function accountantLayout(k: K): Node {
  const { vm } = k;
  const l = vm.labels;
  const c = l.accountantColumns;
  const head = c.map((label, i) => (i >= 6 ? k.num(label, header(k)) : k.text(label, header(k))));
  const r = sz(k, 8.5);
  const cells = (line: StatementPdfLine): Node[] => [
    k.num(line.date, { fontSize: r, alignment: k.start }),
    k.num(line.entryNo, { fontSize: r, alignment: k.start }),
    k.text(line.movement, { fontSize: r }),
    k.text(line.docType, { fontSize: r }),
    k.num(line.docNo, { fontSize: r, alignment: k.start }),
    k.num(line.due, { fontSize: r, alignment: k.start }),
    k.num(line.debit, { fontSize: r }),
    k.num(line.credit, { fontSize: r }),
    k.num(line.balance, { fontSize: r, bold: true }),
  ];
  const logo = logoNode(k, [80, 40]);
  const business = { width: '*', ...businessBlock(k, hz(k, 13)) };
  const title = { width: '*', stack: [k.heading.text(l.title, { bold: true, fontSize: hz(k, 16), alignment: 'center' }), k.text([vm.client.name, vm.client.idLine].filter(Boolean).join(' · '), { fontSize: sz(k, 9), alignment: 'center' })] };
  const facts = { width: '*', stack: [k.text(vm.period, { fontSize: r, alignment: k.end }), k.text(`${vm.currencyLine} · ${l.notTaxShort}`, { fontSize: r, alignment: k.end }), k.text(vm.printed, { fontSize: r, alignment: k.end })] };
  const top = [...(logo ? [{ width: 90, stack: [logo] }] : []), business, title, facts];
  const line = fw(k, 220);
  const signature = { width: line, stack: [{ canvas: [{ type: 'line', x1: 0, y1: 0, x2: line, y2: 0, lineWidth: 1, lineColor: vm.ink }], margin: [0, 24, 0, 4] }, k.text(l.checkedBy, { fontSize: r })] };
  const closingRow = [...qrBlock(k), ...(vm.qrUrl ? [] : [{ width: '*', text: '' }]), signature];
  const opening: Node[] = vm.look
    ? [
        sideRule(k, [sideBySide(k, { width: '*', stack: [ruledBusiness(k, hz(k, 13))] }, { width: '*', stack: clientDetails(k) }, 24)]),
        { ...sideBySide(k, { width: '*', ...k.heading.text(l.title, { bold: true, fontSize: hz(k, 16), color: accentInk(k) }) }, facts, 14), margin: [0, 10, 0, 0] },
      ]
    : [{ columns: vm.rtl ? [...top].reverse() : top, columnGap: 14 }, k.rule(2, [0, 8, 0, 4], ruleLength(k.L))];
  const perPage = rowsPerPage(k.L, 'ACCOUNTANT');
  const content: Node[] = [
    ...opening,
    ...chunkTables(k, { cells, head, widths: [50, 44, '*', 76, 50, 50, 62, 62, 66], perPage: vm.look ? { ...perPage, first: Math.max(1, perPage.first - 4) } : perPage, totalsLabel: l.totalsClosing, shaded: true }),
    { columns: vm.rtl ? [...closingRow].reverse() : closingRow, columnGap: 14, margin: [0, 18, 0, 0], unbreakable: true },
  ];
  return frame(k, content, { landscape: true, printedInHeader: true });
}

/** MUT-2299 (ADR-700): `pageLayout` null (never customised, PAGE_LAYOUT off, no profile) is today's statement, number for number; else the profile's page, base size, line height and font families. */
export function layoutStatement(vm: StatementPdfModel, pageLayout: BrandPageLayout | null = null): Node {
  const kind: StatementLayoutKind = vm.layout === 'ACCOUNTANT' ? 'ACCOUNTANT' : 'CLIENT';
  const L = statementPage(pageLayout, kind);
  const chains = L.families ? chainsFor(L.families, vm.language) : null;
  const body = kit(vm, chains ? chains.body : STATEMENT_FONTS[vm.language]);
  const k: K = { ...body, L, heading: chains ? kit(vm, chains.head) : body };
  return kind === 'ACCOUNTANT' ? accountantLayout(k) : clientLayout(k);
}
