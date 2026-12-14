import { describe, expect, it } from 'vitest';
import { PayslipReadError, amountsIn, extractPdfLines, fold, monthsIn, readPayslipLines, rowsOfItems, type PayslipReadContext } from '../payslip-reader.js';

/** MUT-1575 (ADR-561): the payslip reader. The three layouts are rows of text, so no PDF is needed for them. */

const CTX: PayslipReadContext = { currency: 'ILS', month: '2026-11', firstName: 'Lina', lastName: 'Khoury', idNumberLast4: '6782' };

describe('amounts and months', () => {
  it('reads Western and Arabic-Indic digits, both separator styles', () => {
    expect(amountsIn(fold('7,250.00'))).toEqual(['7250.00']);
    expect(amountsIn(fold('7.250,00'))).toEqual(['7250.00']);
    expect(amountsIn(fold('٧٬٢٥٠.٥٠'.replace('٬', ',')))).toEqual(['7250.50']);
    expect(amountsIn(fold('12,345'))).toEqual(['12345']);
    expect(amountsIn(fold('1,234,567.89'))).toEqual(['1234567.89']);
    expect(amountsIn(fold('no digits'))).toEqual([]);
  });

  it('finds months as numbers and as names in the three languages', () => {
    expect([...monthsIn(fold('Pay period 11/2026'))]).toEqual(['2026-11']);
    expect([...monthsIn(fold('2026-11'))]).toEqual(['2026-11']);
    expect([...monthsIn(fold('November 2026'))]).toEqual(['2026-11']);
    expect([...monthsIn(fold('נובמבר 2026'))]).toEqual(['2026-11']);
    expect([...monthsIn(fold('تشرين الثاني 2026'))]).toEqual(['2026-11']);
    expect([...monthsIn(fold('كانون الأول ٢٠٢٦'))]).toEqual(['2026-12']);
    expect(monthsIn(fold('no month here')).size).toBe(0);
  });
});

describe('readPayslipLines', () => {
  it('English: one net pay line is READ in minor units, with the month and the employee agreeing', () => {
    const r = readPayslipLines(['Payslip 11/2026', 'Employee: Lina Khoury', 'Gross salary 9,100.00', 'Net pay 7,250.00'], CTX);
    expect(r).toEqual({ status: 'READ', netMinor: 725000n, readMonth: '2026-11', monthAgrees: true, employeeAgrees: true });
  });

  it('Hebrew: the label and the figure on one row, the gross line ignored', () => {
    const r = readPayslipLines(['תלוש שכר 11/2026', 'לינה ח׳ Lina Khoury', '9,100.00 ברוטו', '7,250.00 נטו לתשלום'], CTX);
    expect(r).toMatchObject({ status: 'READ', netMinor: 725000n, monthAgrees: true, employeeAgrees: true });
  });

  it('Arabic: Arabic-Indic digits and the net label', () => {
    const r = readPayslipLines(['كشف راتب تشرين الثاني ٢٠٢٦', 'صافي الراتب ٧٬٢٥٠.٠٠'.replace('٬', ','), 'الموظف: Lina Khoury'], CTX);
    expect(r).toMatchObject({ status: 'READ', netMinor: 725000n, readMonth: '2026-11', monthAgrees: true, employeeAgrees: true });
  });

  it('the same figure twice is still one value; two different figures are UNSURE and propose nothing', () => {
    expect(readPayslipLines(['Net pay 7,250.00', 'Net salary 7,250.00'], CTX)).toMatchObject({ status: 'READ', netMinor: 725000n });
    expect(readPayslipLines(['Net pay 7,250.00', 'Net salary 7,300.00'], CTX)).toMatchObject({ status: 'UNSURE', netMinor: null });
  });

  it('no net line, no text, or a currency we do not support is NONE', () => {
    expect(readPayslipLines(['Gross salary 9,100.00'], CTX).status).toBe('NONE');
    expect(readPayslipLines([], CTX).status).toBe('NONE');
    expect(readPayslipLines(['Net pay 7,250.00'], { ...CTX, currency: 'XXX' }).status).toBe('NONE');
  });

  it('another month and another person are reported as disagreeing, never as the proposal', () => {
    const r = readPayslipLines(['Payslip 10/2026', 'Employee: Sami Haddad', 'Net pay 7,250.00'], CTX);
    expect(r).toMatchObject({ status: 'READ', monthAgrees: false, employeeAgrees: false });
  });

  it('the employee is also found by the last 4 digits of the ID number', () => {
    expect(readPayslipLines(['ID 12346782', 'Net pay 100.00'], CTX).employeeAgrees).toBe(true);
    expect(readPayslipLines(['ID 12346783', 'Net pay 100.00'], CTX).employeeAgrees).toBe(false);
  });

  it('a year or a month on the label row is not an amount', () => {
    expect(readPayslipLines(['Net pay 11/2026 7,250.00'], CTX)).toMatchObject({ status: 'READ', netMinor: 725000n });
  });
});

describe('rows of a page', () => {
  it('items of one baseline are one row, left to right, rows top to bottom', () => {
    expect(rowsOfItems([
      { str: '7,250.00', x: 10, y: 700 },
      { str: 'Net pay', x: 200, y: 701 },
      { str: 'Employee', x: 10, y: 750 },
    ])).toEqual(['Employee', '7,250.00 Net pay']);
  });
});

/** A one-page PDF with a text layer, offsets computed, for the extraction test. */
function pdfWithLines(lines: readonly string[]): Uint8Array {
  const stream = lines.map((l, i) => `BT /F1 12 Tf 50 ${750 - i * 20} Td (${l.replace(/[()\\]/g, '')}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(body);
}

describe('extractPdfLines', () => {
  it('reads a text layer into rows the reader can use', async () => {
    const lines = await extractPdfLines(pdfWithLines(['Payslip 11/2026', 'Lina Khoury', 'Net pay 7,250.00']));
    expect(readPayslipLines(lines, CTX)).toEqual({ status: 'READ', netMinor: 725000n, readMonth: '2026-11', monthAgrees: true, employeeAgrees: true });
  });

  it('a file that is not a PDF is a fixed-message error with no cause and none of its text', async () => {
    const err = await extractPdfLines(new TextEncoder().encode('Lina Khoury 7,250.00 not a pdf')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PayslipReadError);
    expect((err as PayslipReadError).code).toBe('unreadable');
    expect((err as Error).message).toBe('The payslip could not be read');
    expect((err as Error).cause).toBeUndefined();
    expect(JSON.stringify(err)).not.toMatch(/Lina|7,250/);
  });
});
