import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { decodeCsvBytes, parseCsvText, sniffDelimiter } from '../csv.js';
import { headerKey, suggestColumns, suggestField } from '../headers.js';
import { parseCustomerRow, parseSupplierRow } from '../rows.js';
import { readTable } from '../table.js';

/** MUT-2009: the file readers and the row rules, with no store. */
const utf8 = (s: string) => new TextEncoder().encode(s);
const cp1255 = (s: string) => Uint8Array.from([...s].map((ch) => (ch >= 'א' && ch <= 'ת' ? 0xe0 + (ch.charCodeAt(0) - 0x05d0) : ch.charCodeAt(0))));
const utf16le = (s: string, bom = true) => {
  const out = new Uint8Array((s.length + (bom ? 1 : 0)) * 2);
  const view = new DataView(out.buffer);
  if (bom) view.setUint16(0, 0xfeff, true);
  [...s].forEach((ch, i) => view.setUint16((i + (bom ? 1 : 0)) * 2, ch.charCodeAt(0), true));
  return out;
};
const normalize = (raw: string) => (/^\d{9}$/.test(raw.replace(/[\s-]/g, '')) && raw.replace(/[\s-]/g, '') !== '000000000' && ['514123456', '039337423'].includes(raw.replace(/[\s-]/g, '')) ? raw.replace(/[\s-]/g, '') : null);

describe('MUT-2009: reading a CSV', () => {
  it('UTF-8 with and without a BOM, and UTF-16 with and without one', () => {
    const text = 'שם,טלפון\nדנה,0501234567';
    expect(decodeCsvBytes(utf8(text))).toBe(text);
    expect(decodeCsvBytes(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8(text)]))).toBe(text);
    expect(decodeCsvBytes(utf16le(text))).toBe(text);
    expect(decodeCsvBytes(utf16le('name,phone\nDana,0501234567', false))).toBe('name,phone\nDana,0501234567');
  });

  it('Windows-1255 Hebrew and Windows-1256 Arabic, told apart by their letters', () => {
    expect(decodeCsvBytes(cp1255('שם,טלפון\nדנה,050'))).toBe('שם,טלפון\nדנה,050');
    // الاسم in Windows-1256.
    const arabic = Uint8Array.from([0xc7, 0xe1, 0xc7, 0xd3, 0xe3, 0x2c, 0x31, 0x0a, 0xc7, 0xe1, 0xc7, 0xd3, 0xe3, 0x2c, 0x32]);
    expect(decodeCsvBytes(arabic)).toBe('الاسم,1\nالاسم,2');
  });

  it('comma, semicolon and tab; quotes, doubled quotes, embedded newlines and CRLF', () => {
    expect(sniffDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(sniffDelimiter('a\tb\n1\t2')).toBe('\t');
    expect(sniffDelimiter('"a;b",c\n1,2')).toBe(',');
    expect(parseCsvText('name,note\r\n"Haddad, Ltd","say ""hi""\nline"\r\n\r\nSaleh,\r\n')).toEqual([
      ['name', 'note'],
      ['Haddad, Ltd', 'say "hi"\nline'],
      ['Saleh', ''],
    ]);
  });

  it('a formula-looking cell stays text', () => {
    expect(parseCsvText('name\n=HYPERLINK("x")')[1]).toEqual(['=HYPERLINK("x")']);
  });

  it('readTable: the first row is the header; more than 2,000 rows, an empty file and junk are refused by a fixed reason', async () => {
    const t = await readTable(utf8('name,email\nA,a@x.com'));
    expect(t).toMatchObject({ format: 'CSV', header: ['name', 'email'], rows: [['A', 'a@x.com']] });
    await expect(readTable(utf8(`name\n${Array.from({ length: 2001 }, (_, i) => `n${i}`).join('\n')}`))).rejects.toMatchObject({ reason: 'TOO_MANY_ROWS' });
    await expect(readTable(utf8('   \n\n'))).rejects.toMatchObject({ reason: 'FILE_EMPTY' });
    await expect(readTable(Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).rejects.toMatchObject({ reason: 'FILE_UNREADABLE' });
  });
});

describe('MUT-2009: reading an XLSX', () => {
  async function workbook(build: (wb: ExcelJS.Workbook) => void): Promise<Uint8Array> {
    const wb = new ExcelJS.Workbook();
    build(wb);
    return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  }

  it('the first sheet by default, a named or numbered one on request; dates, numbers and formula results as text', async () => {
    const bytes = await workbook((wb) => {
      const a = wb.addWorksheet('Notes');
      a.addRow(['ignore']);
      const b = wb.addWorksheet('Customers');
      b.addRow(['שם', 'ע.מ', 'תאריך']);
      b.addRow(['דנה', 514123456, new Date(Date.UTC(2026, 11, 1))]);
      b.addRow(['Formula', { formula: 'A1&"x"', result: 'okx' }, '']);
    });
    expect((await readTable(bytes)).rows).toEqual([]);
    const named = await readTable(bytes, 'Customers');
    expect(named.format).toBe('XLSX');
    expect(named.header).toEqual(['שם', 'ע.מ', 'תאריך']);
    expect(named.rows).toEqual([
      ['דנה', '514123456', '2026-12-01'],
      ['Formula', 'okx', ''],
    ]);
    expect((await readTable(bytes, '2')).header[0]).toBe('שם');
  });

  it('a merged header cell reads the same over every column it covers', async () => {
    const bytes = await workbook((wb) => {
      const s = wb.addWorksheet('S');
      s.addRow(['Contact', '', 'Name']);
      s.mergeCells('A1:B1');
      s.addRow(['x', 'y', 'z']);
    });
    expect((await readTable(bytes)).header).toEqual(['Contact', 'Contact', 'Name']);
  });
});

describe('MUT-2009: matching columns to fields (ar, he, en)', () => {
  it('compares a header by its letters alone', () => {
    expect(headerKey(' ע.מ / ח.פ ')).toBe(headerKey('עמ חפ'));
    expect(headerKey('الاسـم')).toBe(headerKey('الاسم'));
    expect(headerKey('E-mail')).toBe('email');
  });

  it('suggests customers fields from Hebrew, Arabic and English headers', () => {
    const kind = 'customers' as const;
    expect(['שם', 'ע.מ', 'טלפון', 'כתובת', 'איש קשר', 'אימייל'].map((h) => suggestField(h, kind))).toEqual(['name', 'taxId', 'phone', 'address', 'contactName', 'email']);
    expect(['الاسم', 'الرقم الضريبي', 'الهاتف', 'العنوان', 'البريد الإلكتروني'].map((h) => suggestField(h, kind))).toEqual(['name', 'taxId', 'phone', 'address', 'email']);
    expect(['Full name', 'VAT ID', 'Mobile', 'Country'].map((h) => suggestField(h, kind))).toEqual(['name', 'taxId', 'phone', 'country']);
    expect(suggestField('Notes', kind)).toBeNull();
  });

  it('suppliers take the registration number where customers take the tax ID; a field goes to one column, the leftmost', () => {
    expect(suggestField('ע.מ', 'suppliers')).toBe('registrationNo');
    const cols = suggestColumns(['Name', 'Phone', 'Mobile'], [['A', '1', '2']], 'suppliers');
    expect(cols.map((c) => c.suggested)).toEqual(['name', 'phone', null]);
    expect(cols[0]!.sample).toEqual(['A']);
  });
});

describe('MUT-2009: a row becomes fields or a fixed reason', () => {
  const map = { name: 0, taxId: 1, email: 2, phone: 3, address: 4, contactName: 5, kind: 6, country: 7 } as const;
  const row = (cells: string[]) => parseCustomerRow(cells, map, normalize, 'IL');

  it('a valid customer; a contact name makes it a business', () => {
    expect(row(['Dana Ltd', '514123456', 'D@X.com', '050', 'Haifa', 'Dana', '', ''])).toMatchObject({ ok: true, fields: { name: 'Dana Ltd', taxId: '514123456', email: 'd@x.com', kind: 'BUSINESS', contactName: 'Dana' } });
    expect(row(['Sami', '', '', '', '', '', 'שם פרטי', ''])).toMatchObject({ ok: false, field: 'kind', reason: 'KIND_INVALID' });
    expect(row(['Sami', '', '', '', '', '', 'person', ''])).toMatchObject({ ok: true, fields: { kind: 'PERSON' } });
  });

  it('refuses an empty name, a bad tax ID, a bad e-mail, a bad country, a contact name on a person', () => {
    expect(row(['', '', '', '', '', '', '', ''])).toEqual({ ok: false, field: 'name', reason: 'NAME_EMPTY' });
    expect(row(['A', '123456789', '', '', '', '', '', ''])).toMatchObject({ field: 'taxId', reason: 'TAX_ID_INVALID' });
    expect(row(['A', '', 'nope', '', '', '', '', ''])).toMatchObject({ field: 'email', reason: 'EMAIL_INVALID' });
    expect(row(['A', '', '', '', '', '', '', 'XX'])).toMatchObject({ field: 'country', reason: 'COUNTRY_INVALID' });
    expect(row(['A', '', '', '', '', 'Dana', 'person', ''])).toMatchObject({ field: 'contactName', reason: 'FIELD_NOT_FOR_KIND' });
  });

  it('a client abroad keeps its number as typed', () => {
    expect(row(['Acme', 'GB 123 4567 89', '', '', '', '', '', 'GB'])).toMatchObject({ ok: true, fields: { taxId: 'GB 123 4567 89', country: 'GB' } });
  });

  it('suppliers: name required, registration needs five digits, e-mail checked', () => {
    const m = { name: 0, registrationNo: 1, email: 2, phone: 3 } as const;
    expect(parseSupplierRow(['Nablus Paper', '51-412-3456', 'a@b.co', '09'], m)).toMatchObject({ ok: true, fields: { registrationNo: '514123456' } });
    expect(parseSupplierRow(['X', '12', '', ''], m)).toMatchObject({ ok: false, field: 'registrationNo' });
    expect(parseSupplierRow(['', '', '', ''], m)).toMatchObject({ ok: false, reason: 'NAME_EMPTY' });
  });
});
