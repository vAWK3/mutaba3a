import { chainsFor } from '../../doc-layout/fonts.js';
import { NATIVE_LAYOUTS, type NativeLayout } from '../../doc-layout/native.js';
import { resolveLayout } from '../../doc-layout/resolve.js';
import type { DocumentLanguage } from '../labels.js';
import { DOCUMENT_STYLES, type DocumentStyle } from '../types.js';
import type { Node } from './layout.js';
import {
  BAND_TEXT,
  background,
  businessBlock,
  customerBlock,
  figuresStrip,
  footerOverBand,
  fromBlock,
  heading,
  imageNode,
  linesTable,
  lookFrame,
  lookKit,
  metaTable,
  noticeBox,
  notesBlock,
  panel,
  paymentPanel,
  registrationLine,
  runningHeader,
  signatureArea,
  tag,
  totalsPanel,
  transferPanel,
  type LookFonts,
  type LookKit,
} from './look.js';
import type { PdfViewModel } from './model.js';
import { layoutDocumentV1 } from './styles-v1.js';

export { DOCUMENT_STYLES, type DocumentStyle };

/**
 * MUT-1614: the three document styles in direction B, "colour band" (Basel's pick, 2026-12-10; ux.md §8,
 * wireframes.html alternative B). Each owns a solid band somewhere, so the three differ in structure, not only in type:
 * Professional is a letterhead with a top band and a solid footer band; Modern a full-width header band; Minimal an
 * airy page with every business detail in its footer band. They share the information order of ux.md §5.
 * DOCUMENT_LOOK_V2 off prints the first look (styles-v1.ts) instead.
 */
interface StyleDefinition {
  fonts: Record<DocumentLanguage, LookFonts>;
  /** MUT-2106: today's margins, base size and line height (`doc-layout/native.ts`), what a document without a layout prints. */
  native: NativeLayout;
  /** How far above the top margin the running header sits on page 2 onwards (it moves with the margin). */
  headerRise: number;
  layout: (k: LookKit) => Node;
}

/** ux.md §8: numbers are IBM Plex Sans in every style (lookKit puts it first); Arabic is always Thmanyah (D-PDF6). */
const SANS: Record<DocumentLanguage, LookFonts['body']> = { he: ['PlexHebrew', 'ThmanyahSans'], ar: ['ThmanyahSans', 'PlexHebrew'], en: ['PlexLatin', 'PlexHebrew', 'ThmanyahSans'] };
const same = (chains: Record<DocumentLanguage, LookFonts['body']>): Record<DocumentLanguage, LookFonts> => ({ he: { head: chains.he, body: chains.he }, ar: { head: chains.ar, body: chains.ar }, en: { head: chains.en, body: chains.en } });

/** Spacing between the page's blocks; an absent block takes none. */
function spaced(nodes: Array<Node | null>, gap: number): Node[] {
  // Between blocks only: a gap after the last one can spill onto an empty page.
  return nodes.filter((n): n is Node => n !== null).map((n, i) => (i === 0 ? n : { stack: [n], margin: [0, gap, 0, 0] }));
}

/** Notes longer than this print before the closing group, so the group still fits on one page. */
const NOTES_IN_CLOSING_MAX = 600;
const CLOSING_GAP = 11;

/**
 * What every style prints after the parties: the table, then the closing (totals, payment, transfer, notes, signature)
 * as one block that never splits, so the signature area is always on the last page with the totals (AC5).
 */
function body(k: LookKit, look: { table: Parameters<typeof linesTable>[1]; totals: Parameters<typeof totalsPanel>[1]; panels: Parameters<typeof transferPanel>[1] }): Array<Node | null> {
  const notes = notesBlock(k);
  const longNotes = (k.vm.notes?.length ?? 0) > NOTES_IN_CLOSING_MAX;
  const closing = spaced([totalsPanel(k, look.totals), paymentPanel(k, look.panels), transferPanel(k, look.panels), longNotes ? null : notes, signatureArea(k, k.vm.signature)], CLOSING_GAP);
  return [linesTable(k, look.table), longNotes ? notes : null, { unbreakable: k.layout.native || closingFits(k, closing.length, longNotes), stack: closing }];
}

/** Room a line of text takes beyond its size (pdfmake's leading and the panels' padding, rounded up). */
const LINE_ALLOWANCE = 1.2;
/** The tallest signature part (the stamp) with its row's margin. */
const SIGNATURE_ROOM = 92;
const PANEL_ROOM = 16;

/**
 * MUT-2106 (AC6): whether the closing group fits on one page, so it may be kept whole. pdfmake can't measure a node
 * before laying it out, so this over-estimates from line counts; a group that doesn't fit may split instead of running
 * off the page. The native layout keeps today's rule (always whole).
 */
function closingFits(k: LookKit, blocks: number, longNotes: boolean): boolean {
  const { vm, layout } = k;
  const line = layout.base * layout.lineHeight * LINE_ALLOWANCE;
  const charsPerLine = Math.max(20, Math.floor(layout.contentWidth / (layout.base * 0.5)));
  const grid = (rows: number) => Math.ceil(rows / 3) * 2;
  const lines =
    (vm.grand ? vm.totals.length + 2 + (vm.shekel ? vm.shekel.rows.length + 2 : 0) + (vm.legend ? 1 : 0) + (vm.pricesIncludeVat ? 1 : 0) : 0) +
    (vm.payment.length ? grid(vm.payment.length) : 0) +
    (vm.transfer ? grid(vm.transfer.rows.length) + 1 : 0) +
    (vm.notes && !longNotes ? Math.ceil(vm.notes.length / charsPerLine) + 1 : 0);
  const height = lines * line + blocks * (CLOSING_GAP + PANEL_ROOM) + SIGNATURE_ROOM;
  return height <= layout.contentHeight;
}

/** The footer band's height at the foot of every page; a bottom margin is never less than the band plus its gap. */
const BAND = 40;
const BAND_GAP = 10;
/** The hairline under Professional's letterhead runs the content's width (whole points, as it always has). */
const hairlineWidth = (k: LookKit) => Math.floor(k.layout.contentWidth);
/** A fixed column scaled with the text, never wider than `share` of the content. */
const column = (k: LookKit, width: number, share: number) => (k.layout.native ? width : Math.min(k.wz(width), k.layout.contentWidth * share));

const PROFESSIONAL: StyleDefinition = {
  fonts: {
    he: { head: ['FrankRuhl', 'ThmanyahSerif'], body: SANS.he },
    ar: { head: ['ThmanyahSerif', 'FrankRuhl'], body: SANS.ar },
    en: { head: ['FrankRuhl', 'ThmanyahSerif'], body: SANS.en },
  },
  native: NATIVE_LAYOUTS.PROFESSIONAL,
  headerRise: 20,
  layout: (k) => {
    const { p } = k;
    const { margins } = k.layout;
    const logo = imageNode(k.vm.logo, [110, 56], { alignment: k.end });
    const letterhead = k.row([{ width: '*', ...businessBlock(k, { nameSize: k.hz(15), nameColor: p.accent }) }, ...(logo ? [{ width: 110, stack: [logo] }] : [])], 20);
    const hairline = { canvas: [{ type: 'line', x1: 0, y1: 0, x2: hairlineWidth(k), y2: 0, lineWidth: 0.75, lineColor: p.hair }] };
    const parties = k.row([{ width: '*', ...customerBlock(k) }, { width: column(k, 220, 0.45), ...metaTable(k) }], 24);
    return lookFrame(k, {
      font: k.bodyFont,
      margins,
      content: spaced([letterhead, hairline, heading(k, { size: k.hz(20), tag: tag(k, { fill: p.tint, color: p.accent }) }), noticeBox(k), parties, ...body(k, { table: { header: 'tint', rows: 'lines' }, totals: 'tint', panels: 'tint' })], 11),
      background: background({ topBand: { height: 8, color: p.accent }, footerBand: { height: BAND, color: p.accent } }),
      header: runningHeader(k, { left: margins[0], right: margins[2], top: margins[1] - PROFESSIONAL.headerRise, color: p.ink }),
      footer: footerOverBand(k, { bottom: margins[3], band: BAND, left: margins[0], right: margins[2], accentColor: p.white, lines: [k.text(registrationLine(k), { fontSize: BAND_TEXT, color: p.white })] }),
    });
  },
};

const MODERN: StyleDefinition = {
  fonts: same(SANS),
  native: NATIVE_LAYOUTS.MODERN,
  headerRise: 25,
  layout: (k) => {
    const { p, vm } = k;
    const { margins } = k.layout;
    const logo = imageNode(vm.logo, [92, 46], { alignment: 'center' });
    const titleBlock = { width: '*', stack: [heading(k, { size: k.hz(24), color: p.white, legalColor: p.white, tag: tag(k, { fill: p.white, color: p.accent }) }), k.text(vm.issuer.name, { bold: true, color: p.white, margin: [0, 4, 0, 0] })] };
    const plate = logo ? [{ width: 104, ...panel(k, [logo], { fill: p.white, padding: 6 }) }] : [];
    // The band is content (page 1 only), bled past the margins: it grows with the title instead of a fixed height.
    const band = {
      table: { widths: ['*'], body: [[k.row([titleBlock, ...plate], 16)]] },
      rtl: k.rtl,
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => p.accent, paddingLeft: () => margins[0], paddingRight: () => margins[2], paddingTop: () => 22, paddingBottom: () => 18 },
      margin: [-margins[0], -margins[1], -margins[2], 0],
    };
    const parties = k.row([{ width: '*', ...customerBlock(k) }, { width: '*', ...fromBlock(k) }], 24);
    return lookFrame(k, {
      font: k.bodyFont,
      margins,
      content: spaced([band, noticeBox(k), parties, figuresStrip(k), ...body(k, { table: { header: 'solid', rows: 'zebra' }, totals: 'solid', panels: 'tint' })], 12),
      background: background({ topBand: { height: 28, color: p.accent, laterPagesOnly: true }, footerBand: { height: BAND, color: p.tint } }),
      header: runningHeader(k, { left: margins[0], right: margins[2], top: margins[1] - MODERN.headerRise, color: p.white }),
      footer: footerOverBand(k, { bottom: margins[3], band: BAND, left: margins[0], right: margins[2], accentColor: p.accent, lines: [k.text(registrationLine(k), { fontSize: BAND_TEXT })] }),
    });
  },
};

const MINIMAL: StyleDefinition = {
  fonts: same({ he: ['Assistant', 'ThmanyahSans'], ar: ['ThmanyahSans', 'Assistant'], en: ['Assistant', 'ThmanyahSans'] }),
  native: NATIVE_LAYOUTS.MINIMAL,
  headerRise: 26,
  layout: (k) => {
    const { p, vm } = k;
    const { margins } = k.layout;
    const logo = imageNode(vm.logo, [72, 36], { alignment: k.end });
    // Spike gap 6: the logo has its own fixed column, so the title can never run into it.
    const top = k.row([{ width: '*', stack: [heading(k, { size: k.hz(17), tag: tag(k, { fill: p.tint, color: p.accent }) }), k.text(vm.issuer.name, { color: p.muted, margin: [0, 4, 0, 0] })] }, ...(logo ? [{ width: 72, stack: [logo] }] : [])], 20);
    const parties = k.row([{ width: '*', ...customerBlock(k) }, { width: column(k, 200, 0.45), ...metaTable(k) }], 24);
    // Spike gap 9: every business detail, complete, in the footer band.
    const details = [k.text([vm.issuer.name, vm.issuer.idLine, vm.issuer.address].filter(Boolean).join(' · '), { fontSize: BAND_TEXT, color: p.white, bold: true }), ...(vm.issuer.contact.length ? [k.text(vm.issuer.contact.join(' · '), { fontSize: BAND_TEXT, color: p.white })] : [])];
    return lookFrame(k, {
      font: k.bodyFont,
      margins,
      content: spaced([top, noticeBox(k), parties, ...body(k, { table: { header: 'tint', rows: 'airy' }, totals: 'tint', panels: 'plain' })], 14),
      background: background({ topBand: { height: 5, color: p.accent }, footerBand: { height: BAND, color: p.accent } }),
      header: runningHeader(k, { left: margins[0], right: margins[2], top: margins[1] - MINIMAL.headerRise, color: p.ink }),
      footer: footerOverBand(k, { bottom: margins[3], band: BAND, left: margins[0], right: margins[2], accentColor: p.white, lines: details }),
    });
  },
};

const STYLES: Record<DocumentStyle, StyleDefinition> = { PROFESSIONAL, MODERN, MINIMAL };

/** The style a document was issued in; an unknown key (a style added later, then rolled back) prints as Professional. */
export function styleOf(key: string): DocumentStyle {
  return (DOCUMENT_STYLES as readonly string[]).includes(key) ? (key as DocumentStyle) : 'PROFESSIONAL';
}

/** MUT-1614: which look a render uses. DOCUMENT_LOOK_V2, read at render time, so a document re-prints in the look that is on. */
export interface LookOptions {
  lookV2?: boolean;
  /** MUT-2106 (PAGE_LAYOUT): print the page layout the document was issued with (`vm.pageLayout`); off, every style's own. */
  pageLayout?: boolean;
}

export function layoutDocument(vm: PdfViewModel, style: DocumentStyle, look: LookOptions = {}): Node {
  if (!look.lookV2) return layoutDocumentV1(vm, style);
  const definition = STYLES[style];
  const layout = resolveLayout({ layout: look.pageLayout ? vm.pageLayout : null, native: definition.native, floor: { top: definition.headerRise, bottom: BAND + BAND_GAP } });
  const fonts = layout.families ? chainsFor(layout.families, vm.language) : definition.fonts[vm.language];
  return definition.layout(lookKit(vm, vm.accent, fonts, layout));
}
