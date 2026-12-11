import type { DocumentLanguage } from '../labels.js';
import { DOCUMENT_STYLES, type DocumentStyle } from '../types.js';
import type { Node } from './layout.js';
import {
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
  return [linesTable(k, look.table), longNotes ? notes : null, { unbreakable: true, stack: closing }];
}

const SIDE = 40;
const BAND = 40;

const PROFESSIONAL: StyleDefinition = {
  fonts: {
    he: { head: ['FrankRuhl', 'ThmanyahSerif'], body: SANS.he },
    ar: { head: ['ThmanyahSerif', 'FrankRuhl'], body: SANS.ar },
    en: { head: ['FrankRuhl', 'ThmanyahSerif'], body: SANS.en },
  },
  layout: (k) => {
    const { p } = k;
    const margins: [number, number, number, number] = [SIDE, 34, SIDE, 50];
    const logo = imageNode(k.vm.logo, [110, 56], { alignment: k.end });
    const letterhead = k.row([{ width: '*', ...businessBlock(k, { nameSize: 15, nameColor: p.accent }) }, ...(logo ? [{ width: 110, stack: [logo] }] : [])], 20);
    const hairline = { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 595 - 2 * SIDE, y2: 0, lineWidth: 0.75, lineColor: p.hair }] };
    const parties = k.row([{ width: '*', ...customerBlock(k) }, { width: 220, ...metaTable(k) }], 24);
    return lookFrame(k, {
      font: PROFESSIONAL.fonts[k.vm.language].body[0]!,
      margins,
      content: spaced([letterhead, hairline, heading(k, { size: 20, tag: tag(k, { fill: p.tint, color: p.accent }) }), noticeBox(k), parties, ...body(k, { table: { header: 'tint', rows: 'lines' }, totals: 'tint', panels: 'tint' })], 11),
      background: background({ topBand: { height: 8, color: p.accent }, footerBand: { height: BAND, color: p.accent } }),
      header: runningHeader(k, { side: SIDE, top: 14, color: p.ink }),
      footer: footerOverBand(k, { bottom: margins[3], band: BAND, side: SIDE, accentColor: p.white, lines: [k.text(registrationLine(k), { fontSize: 7, color: p.white })] }),
    });
  },
};

const MODERN: StyleDefinition = {
  fonts: same(SANS),
  layout: (k) => {
    const { p, vm } = k;
    const margins: [number, number, number, number] = [SIDE, 34, SIDE, 50];
    const logo = imageNode(vm.logo, [92, 46], { alignment: 'center' });
    const titleBlock = { width: '*', stack: [heading(k, { size: 24, color: p.white, legalColor: p.white, tag: tag(k, { fill: p.white, color: p.accent }) }), k.text(vm.issuer.name, { bold: true, color: p.white, margin: [0, 4, 0, 0] })] };
    const plate = logo ? [{ width: 104, ...panel(k, [logo], { fill: p.white, padding: 6 }) }] : [];
    // The band is content (page 1 only), bled past the margins: it grows with the title instead of a fixed height.
    const band = {
      table: { widths: ['*'], body: [[k.row([titleBlock, ...plate], 16)]] },
      rtl: k.rtl,
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => p.accent, paddingLeft: () => SIDE, paddingRight: () => SIDE, paddingTop: () => 22, paddingBottom: () => 18 },
      margin: [-SIDE, -margins[1], -SIDE, 0],
    };
    const parties = k.row([{ width: '*', ...customerBlock(k) }, { width: '*', ...fromBlock(k) }], 24);
    return lookFrame(k, {
      font: SANS[vm.language][0]!,
      margins,
      content: spaced([band, noticeBox(k), parties, figuresStrip(k), ...body(k, { table: { header: 'solid', rows: 'zebra' }, totals: 'solid', panels: 'tint' })], 12),
      background: background({ topBand: { height: 28, color: p.accent, laterPagesOnly: true }, footerBand: { height: BAND, color: p.tint } }),
      header: runningHeader(k, { side: SIDE, top: 9, color: p.white }),
      footer: footerOverBand(k, { bottom: margins[3], band: BAND, side: SIDE, accentColor: p.accent, lines: [k.text(registrationLine(k), { fontSize: 7 })] }),
    });
  },
};

const MINIMAL_SIDE = 56;

const MINIMAL: StyleDefinition = {
  fonts: same({ he: ['Assistant', 'ThmanyahSans'], ar: ['ThmanyahSans', 'Assistant'], en: ['Assistant', 'ThmanyahSans'] }),
  layout: (k) => {
    const { p, vm } = k;
    const margins: [number, number, number, number] = [MINIMAL_SIDE, 44, MINIMAL_SIDE, 56];
    const logo = imageNode(vm.logo, [72, 36], { alignment: k.end });
    // Spike gap 6: the logo has its own fixed column, so the title can never run into it.
    const top = k.row([{ width: '*', stack: [heading(k, { size: 17, tag: tag(k, { fill: p.tint, color: p.accent }) }), k.text(vm.issuer.name, { color: p.muted, margin: [0, 4, 0, 0] })] }, ...(logo ? [{ width: 72, stack: [logo] }] : [])], 20);
    const parties = k.row([{ width: '*', ...customerBlock(k) }, { width: 200, ...metaTable(k) }], 24);
    // Spike gap 9: every business detail, complete, in the footer band.
    const details = [k.text([vm.issuer.name, vm.issuer.idLine, vm.issuer.address].filter(Boolean).join(' · '), { fontSize: 7, color: p.white, bold: true }), ...(vm.issuer.contact.length ? [k.text(vm.issuer.contact.join(' · '), { fontSize: 7, color: p.white })] : [])];
    return lookFrame(k, {
      font: MINIMAL.fonts[vm.language].body[0]!,
      margins,
      content: spaced([top, noticeBox(k), parties, ...body(k, { table: { header: 'tint', rows: 'airy' }, totals: 'tint', panels: 'plain' })], 14),
      background: background({ topBand: { height: 5, color: p.accent }, footerBand: { height: BAND, color: p.accent } }),
      header: runningHeader(k, { side: MINIMAL_SIDE, top: 18, color: p.ink }),
      footer: footerOverBand(k, { bottom: margins[3], band: BAND, side: MINIMAL_SIDE, accentColor: p.white, lines: details }),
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
}

export function layoutDocument(vm: PdfViewModel, style: DocumentStyle, look: LookOptions = {}): Node {
  if (!look.lookV2) return layoutDocumentV1(vm, style);
  const definition = STYLES[style];
  return definition.layout(lookKit(vm, vm.accent, definition.fonts[vm.language]));
}
