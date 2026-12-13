import { PDFArray, PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { fontRuns, type PdfFontFamily } from '../../pdf/fonts.js';
import { printPdf, type DocDefinition } from '../../pdf/print.js';
import { EMPLOYEE_COPY_LINE_HE } from './declaration.js';
import { FORM_101_ATTACHMENTS, FORM_101_FIELDS, type FieldSpec } from './fields.js';
import { getPath } from './rules.js';
import { PART_LETTER, type Form101AttachmentKind, type Form101Data, type Form101Part } from './types.js';

/**
 * MUT-1902 (rules ב.2.ה–ו, brief §9): the form as a PDF, rendered from the version's data by one pure template (Hebrew,
 * right to left, A4) on the issued documents' pipeline. MTB3A's own layout, in the shape of form 0101: each part with
 * its letter, the field table's own labels, the declaration verbatim, and the employer's box on the last page at a fixed
 * place. Two variants at lock: the employee's copy (the production date and the rule's "valid only after the employer's
 * signature" line) and the to-sign file (no such line; an empty signature field on the employer's box, so the
 * employer's own signing tool stamps its signature and date there: MUT-1903's upload is checked against these bytes).
 */
/** MUT-1903: IN_APP is A's final file: the signing date printed in the employer's box, then MTB3A's signature (rule ב.2.ח). */
export type Form101PdfVariant = 'EMPLOYEE_COPY' | 'TO_SIGN' | 'IN_APP';

export interface Form101PdfInput {
  data: Form101Data;
  taxYear: number;
  versionNo: number;
  employerName: string;
  declarationText: string;
  /** When the employee locked it (the production date). */
  producedAt: Date;
  attachments: ReadonlyArray<{ kind: Form101AttachmentKind; row: number | null }>;
  variant: Form101PdfVariant;
  /** IN_APP: the signing date shown on the form. */
  signedAt?: Date;
}

const CHAIN: readonly PdfFontFamily[] = ['PlexHebrew', 'ThmanyahSans', 'PlexLatin'];
const INK = '#1d1d1f';
const MUTED = '#6e6e73';
const MARGINS: [number, number, number, number] = [44, 48, 44, 48];
const PAGE_HEIGHT = 841.89;

/** Where the employer signs (pdfmake's top-left points; the last page). The to-sign field sits exactly here. */
export const EMPLOYER_SIGNATURE_BOX = { x: 44, y: 640, width: 260, height: 110 } as const;
export const EMPLOYER_SIGNATURE_FIELD = 'employer_signature';

const PART_TITLE: Readonly<Record<Form101Part, string>> = {
  A: 'פרטי המעסיק',
  B: 'פרטי העובד/ת',
  C: 'פרטים על ילדיי שטרם מלאו להם 19 שנה בשנת המס',
  D: 'פרטים על הכנסותיי ממעסיק זה',
  E: 'פרטים על הכנסות אחרות',
  F: 'פרטים על בן/בת הזוג',
  H: 'אני מבקש/ת פטור או זיכוי ממס',
  I: 'אני מבקש/ת תיאום מס',
  J: 'הצהרה',
};

const VALUE_HE: Readonly<Record<string, string>> = {
  SINGLE: 'רווק/ה',
  MARRIED: 'נשוי/אה',
  DIVORCED: 'גרוש/ה',
  WIDOWED: 'אלמן/ה',
  SEPARATED: 'פרוד/ה',
  M: 'זכר',
  F: 'נקבה',
  NO: 'לא',
  YES: 'כן',
  YES_INCOME_TO_KIBBUTZ: 'כן, הכנסתי מועברת לקיבוץ',
  YES_INCOME_NOT_TO_KIBBUTZ: 'כן, הכנסתי אינה מועברת לקיבוץ',
  MONTHLY: 'משכורת חודש',
  ADDITIONAL_POSITION: 'משכורת נוספת',
  PARTIAL: 'משכורת חלקית',
  DAILY: 'שכר עבודה (עובד יומי)',
  PENSION: 'קצבה',
  SCHOLARSHIP: 'מלגה',
  HERE: 'נקודות זיכוי ומדרגות מס כנגד הכנסה זו',
  OTHER_INCOME: 'נקודות זיכוי ומדרגות מס בהכנסה אחרת',
  WORK_PENSION_BUSINESS: 'עבודה / קצבה / עסק',
  OTHER: 'הכנסה אחרת',
  NO_INCOME_UNTIL_START: 'לא הייתה לי הכנסה מתחילת שנת המס',
  OTHER_SALARY: 'יש לי הכנסות נוספות ממשכורת',
  ASSESSOR_APPROVED: 'פקיד השומה אישר תיאום',
  WORK: 'עבודה',
};

const runs = (value: string) => fontRuns(value, CHAIN).map((r) => ({ text: r.text, font: r.font }));
const he = (value: string, style: Record<string, unknown> = {}) => ({ text: runs(value), alignment: 'right', baseDirection: 'rtl', color: INK, ...style });

function heDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** 24-hour, Israel time: "13/12/2026 14:32". */
export function productionStamp(at: Date): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map((p) => [p.type, p.value]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

function display(spec: FieldSpec, value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'boolean') return value ? 'כן' : 'לא';
  if (Array.isArray(value)) return value.map((v) => VALUE_HE[String(v)] ?? String(v)).join(', ');
  if (spec.type === 'date' && typeof value === 'string') return heDate(value);
  if (spec.type === 'enum' && typeof value === 'string') return VALUE_HE[value] ?? value;
  return String(value);
}

function partRows(part: Form101Part, data: Form101Data): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  for (const spec of FORM_101_FIELDS) {
    if (spec.part !== part || spec.type === 'rows' || spec.atLock) continue;
    const at = spec.key.indexOf('[].');
    if (at < 0) {
      const shown = display(spec, getPath(data, spec.key));
      if (shown !== null) rows.push([spec.he, shown]);
      continue;
    }
    const list = getPath(data, spec.key.slice(0, at));
    (Array.isArray(list) ? list : []).forEach((row, i) => {
      const shown = display(spec, getPath(row, spec.key.slice(at + 3)));
      if (shown !== null) rows.push([`${spec.he} (${i + 1})`, shown]);
    });
  }
  return rows;
}

function section(part: Form101Part, rows: Array<[string, string]>): Record<string, unknown>[] {
  if (rows.length === 0) return [];
  return [
    he(`${PART_LETTER[part]}. ${PART_TITLE[part]}`, { bold: true, fontSize: 11, margin: [0, 10, 0, 4] }),
    {
      table: { widths: ['*', 200], body: rows.map(([label, value]) => [he(value, { fontSize: 9 }), he(label, { fontSize: 9, color: MUTED })]) },
      layout: { hLineWidth: () => 0.4, vLineWidth: () => 0, hLineColor: () => '#d2d2d7', paddingTop: () => 3, paddingBottom: () => 3 },
    },
  ];
}

export function form101Definition(input: Form101PdfInput): DocDefinition {
  const { data, taxYear, versionNo, producedAt, variant } = input;
  const parts: Form101Part[] = ['A', 'B', 'C', 'D', 'E', 'F', 'H', 'I'];
  const attachmentNames = input.attachments.map((a) => {
    const spec = FORM_101_ATTACHMENTS.find((s) => s.kind === a.kind);
    return `${spec?.he ?? a.kind}${a.row === null ? '' : ` (${a.row + 1})`}`;
  });
  const box = EMPLOYER_SIGNATURE_BOX;
  return {
    pageSize: 'A4',
    pageMargins: MARGINS,
    info: { title: `טופס 101 ${taxYear}`, producer: 'MTB3A' },
    defaultStyle: { font: CHAIN[0], fontSize: 10, lineHeight: 1.2 },
    content: [
      he('טופס 101: כרטיס עובד ובקשה להקלות ותיאום מס', { fontSize: 15, bold: true }),
      he(`שנת המס ${taxYear} · גרסה ${versionNo}`, { fontSize: 10, color: MUTED, margin: [0, 2, 0, 0] }),
      he(`תאריך הפקה: ${productionStamp(producedAt)}`, { fontSize: 9, color: MUTED, margin: [0, 2, 0, 6] }),
      ...parts.flatMap((part) => section(part, partRows(part, data))),
      ...(attachmentNames.length > 0 ? [he('מסמכים מצורפים', { bold: true, fontSize: 11, margin: [0, 10, 0, 4] }), ...attachmentNames.map((name) => he(`• ${name}`, { fontSize: 9 }))] : []),
      { text: '', pageBreak: 'after' },
      he(`${PART_LETTER.J}. ${PART_TITLE.J}`, { bold: true, fontSize: 11, margin: [0, 0, 0, 6] }),
      he(input.declarationText, { fontSize: 10, lineHeight: 1.35 }),
      he('העובד/ת אישר/ה את ההצהרה והזין/ה את סיסמתו/ה לפני השליחה', { fontSize: 9, color: MUTED, margin: [0, 6, 0, 0] }),
      ...(variant === 'EMPLOYEE_COPY' ? [he(EMPLOYEE_COPY_LINE_HE, { bold: true, fontSize: 10, margin: [0, 16, 0, 0] })] : []),
      {
        absolutePosition: { x: box.x, y: box.y },
        stack: [{ canvas: [{ type: 'rect', x: 0, y: 0, w: box.width, h: box.height, lineWidth: 0.8, lineColor: INK }] }, ...(variant === 'IN_APP' && input.signedAt ? [{ ...he(`תאריך חתימה: ${productionStamp(input.signedAt)}`, { fontSize: 10, bold: true }), absolutePosition: { x: box.x + 6, y: box.y + box.height / 2 - 6 }, width: box.width - 12 }] : []), { ...he(`חתימת המעסיק: ${input.employerName}`, { fontSize: 9, color: MUTED }), absolutePosition: { x: box.x + 6, y: box.y + box.height + 4 }, width: box.width - 12 }],
      },
    ],
  };
}

/** The to-sign variant's empty signature field on the employer's box (last page), in the PDF's own coordinates. */
export async function addEmployerSignatureField(pdf: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf);
  const page = doc.getPage(doc.getPageCount() - 1);
  const box = EMPLOYER_SIGNATURE_BOX;
  const rect = [box.x, PAGE_HEIGHT - box.y - box.height, box.x + box.width, PAGE_HEIGHT - box.y];
  const widget = doc.context.register(
    doc.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: PDFString.of(EMPLOYER_SIGNATURE_FIELD), Rect: rect, F: 4, P: page.ref }),
  );
  const annots = page.node.lookup(PDFName.of('Annots'));
  if (annots instanceof PDFArray) annots.push(widget);
  else page.node.set(PDFName.of('Annots'), doc.context.obj([widget]));
  doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [widget] }));
  return doc.save({ useObjectStreams: false });
}

export async function renderForm101Pdf(input: Form101PdfInput): Promise<Buffer> {
  const bytes = await printPdf(form101Definition(input));
  return input.variant === 'TO_SIGN' ? Buffer.from(await addEmployerSignatureField(bytes)) : bytes;
}
