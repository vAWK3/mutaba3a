import { fontRuns, type PdfFontFamily } from '../../pdf/fonts.js';
import { printPdf, type DocDefinition } from '../../pdf/print.js';

/**
 * MUT-1073 AC12, interim until MUT-1074's renderer (WeasyPrint in the OCR sidecar) lands: a body-only email becomes one
 * receipt whose file is its body as plain text in a PDF, with empty fields. Text only (the HTML is flattened by
 * mime.htmlToText; no image, link or remote resource is fetched or drawn). Each line takes its own direction from its
 * first strong character, so Arabic and Hebrew lines read right to left.
 */

const CHAIN: readonly PdfFontFamily[] = ['ThmanyahSans', 'PlexHebrew', 'PlexLatin'];
/** A body longer than this is cut (an order email's receipt part is near the top). */
export const BODY_PDF_MAX_CHARS = 60_000;

const RTL_FIRST = /^[^\p{L}]*[֐-ࣿיִ-﷿ﹰ-ﻼ]/u;

export function bodyPdfDefinition(subject: string | null, text: string): DocDefinition {
  const lines = text.slice(0, BODY_PDF_MAX_CHARS).replace(/\r\n/g, '\n').split('\n');
  const para = (line: string, style: Record<string, unknown> = {}) => {
    const rtl = RTL_FIRST.test(line);
    return { text: line.trim() === '' ? ' ' : fontRuns(line, CHAIN).map((r) => ({ text: r.text, font: r.font })), alignment: rtl ? 'right' : 'left', baseDirection: rtl ? 'rtl' : 'ltr', ...style };
  };
  return {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 40],
    info: { title: subject ?? 'Email', producer: 'MTB3A' },
    defaultStyle: { font: CHAIN[0], fontSize: 10, lineHeight: 1.25 },
    content: [...(subject ? [para(subject, { fontSize: 13, bold: true, margin: [0, 0, 0, 12] })] : []), ...lines.map((l) => para(l))],
  };
}

export async function renderBodyPdf(subject: string | null, text: string): Promise<Buffer> {
  return printPdf(bodyPdfDefinition(subject, text));
}
