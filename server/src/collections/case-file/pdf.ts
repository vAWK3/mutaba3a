import type { DocumentLanguage } from '../../issuing/labels.js';
import { kit, type Kit, type Node } from '../../issuing/pdf/layout.js';
import { INKS } from '../../issuing/pdf/model.js';
import { printPdf, type DocDefinition } from '../../pdf/print.js';
import { STATEMENT_FONTS } from '../../statements/pdf/layout.js';
import type { CaseSummaryModel } from './summary-model.js';

/**
 * MUT-2333 (epic MUT-2321): case-summary.pdf and the printed letter, on MUT-640's kit (font runs per script, every line
 * with its own direction, numbers and dates left to right). A4 portrait, the business's letterhead as type, page x of y.
 */
const PAGE = { size: 'A4', margins: [48, 56, 48, 56] as [number, number, number, number], width: 499 };

type V = { rtl: boolean; ink: string };

function base(k: Kit<V>, language: DocumentLanguage, content: Node[], footer?: (page: number, pages: number) => Node): DocDefinition {
  return {
    pageSize: PAGE.size,
    pageMargins: PAGE.margins,
    defaultStyle: { font: k.chain[0], fontSize: 10, lineHeight: 1.2, baseDirection: k.vm.rtl ? 'rtl' : 'ltr', color: k.vm.ink },
    info: { producer: 'MTB3A', creator: 'MTB3A' },
    content,
    ...(footer ? { footer: (page: number, pages: number) => footer(page, pages) } : {}),
    language,
  };
}

/** A table in logical column order (the table's `rtl` mirrors it for Hebrew and Arabic), the header row repeated on every page. */
function table(k: Kit<V>, widths: Array<number | string>, header: string[], rows: Node[][], numeric: boolean[]): Node {
  const cell = (value: string, i: number, bold = false) => (numeric[i] ? k.num(value, { bold, fontSize: 9 }) : k.text(value, { bold, fontSize: 9 }));
  return {
    table: { headerRows: 1, widths, body: [header.map((h, i) => cell(h, i, true)), ...rows] },
    layout: { hLineWidth: (i: number) => (i <= 1 ? 0.8 : 0.3), vLineWidth: () => 0, hLineColor: () => k.vm.ink, paddingTop: () => 4, paddingBottom: () => 4 },
    rtl: k.vm.rtl,
    margin: [0, 4, 0, 12],
  };
}

function letterhead(k: Kit<V>, business: CaseSummaryModel['business']): Node[] {
  return [
    k.text(business.name, { fontSize: 16, bold: true }),
    ...(business.idLine ? [k.text(business.idLine, { fontSize: 9 })] : []),
    ...(business.address ? [k.text(business.address, { fontSize: 9 })] : []),
    ...(business.contact.length > 0 ? [k.text(business.contact.join(' · '), { fontSize: 9 })] : []),
    k.rule(1, [0, 8, 0, 10], PAGE.width),
  ];
}

export function caseSummaryDefinition(m: CaseSummaryModel): DocDefinition {
  const k = kit<V>({ rtl: m.rtl, ink: INKS.BLACK }, STATEMENT_FONTS[m.language]);
  const l = m.labels;
  const heading = (value: string) => k.text(value, { fontSize: 12, bold: true, margin: [0, 10, 0, 2] });
  const content: Node[] = [
    ...letterhead(k, m.business),
    k.text(l.title, { fontSize: 18, bold: true, margin: [0, 0, 0, 6] }),
    k.pair(l.customer, m.customer.name),
    ...(m.customer.idLine ? [k.pair('', m.customer.idLine)] : []),
    ...(m.customer.address ? [k.text(m.customer.address, { fontSize: 9 })] : []),
    k.pair(l.currency, m.currency),
    k.pair(l.printed, m.printed),
    ...m.facts.map((f) => k.pair(f.label, f.value)),
    heading(l.debt),
    table(k, ['*', 70, 50, 90], [l.document, l.due, l.daysLate, l.outstanding], [...m.debt.map((d) => [k.text(d.document, { fontSize: 9 }), k.num(d.due, { fontSize: 9 }), k.num(d.daysLate, { fontSize: 9 }), k.num(d.outstanding, { fontSize: 9 })]), [k.text(l.total, { bold: true, fontSize: 9 }), k.text(''), k.text(''), k.num(m.total, { bold: true, fontSize: 9 })]], [false, true, true, true]),
    heading(l.timeline),
    m.timeline.length === 0 ? k.text(l.noContacts) : table(k, [70, '*', '*'], [l.date, l.how, l.step], m.timeline.map((t) => [k.num(t.date, { fontSize: 9 }), k.text(t.how, { fontSize: 9 }), k.text(t.step, { fontSize: 9 })]), [true, false, false]),
    heading(l.checklist),
    table(k, ['*', 80], [l.checklist, ''], m.checklist.map((c) => [k.text(c.item, { fontSize: 9 }), k.text(c.state, { fontSize: 9, bold: !c.met })]), [false, false]),
    k.rule(0.5, [0, 12, 0, 6], PAGE.width),
    k.text(l.disclaimer, { fontSize: 8, italics: false }),
  ];
  return base(k, m.language, content, (page, pages) => ({ ...k.num(`${page} / ${pages}`, { fontSize: 8, alignment: 'center' }), margin: [0, 20, 0, 0] }));
}

export interface LetterModel {
  language: DocumentLanguage;
  rtl: boolean;
  business: CaseSummaryModel['business'];
  date: string;
  recipient: { name: string; address: string | null };
  subject: { label: string; text: string } | null;
  body: string;
  signature: string;
}

/** The final or pre-legal step as a letter on the business's letterhead: date, recipient, subject, body, signature space. */
export function letterDefinition(m: LetterModel): DocDefinition {
  const k = kit<V>({ rtl: m.rtl, ink: INKS.BLACK }, STATEMENT_FONTS[m.language]);
  const content: Node[] = [
    ...letterhead(k, m.business),
    k.num(m.date, { alignment: k.end, margin: [0, 0, 0, 12] }),
    k.text(m.recipient.name, { bold: true }),
    ...(m.recipient.address ? [k.text(m.recipient.address)] : []),
    ...(m.subject ? [k.text(`${m.subject.label}: ${m.subject.text}`, { bold: true, margin: [0, 14, 0, 0] })] : []),
    k.text(m.body, { fontSize: 11, lineHeight: 1.4, margin: [0, 14, 0, 30] }),
    k.text(m.business.name, { bold: true }),
    k.text(`${m.signature}: ____________________`, { margin: [0, 24, 0, 0] }),
  ];
  return base(k, m.language, content);
}

export const renderCaseSummaryPdf = (m: CaseSummaryModel): Promise<Buffer> => printPdf(caseSummaryDefinition(m));
export const renderLetterPdf = (m: LetterModel): Promise<Buffer> => printPdf(letterDefinition(m));
