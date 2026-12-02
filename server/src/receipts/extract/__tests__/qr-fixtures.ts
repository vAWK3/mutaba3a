/**
 * MUT-490: synthetic e-invoice QR payloads in the shape of the ZATCA (Saudi) and JoFotara (Jordan) base64 TLV. No real
 * receipt is stored here; each fixture names what the parser must read from it.
 */
export interface QrFixture {
  name: string;
  payload: string;
  expected: Record<string, string>;
}

function tlv(tag: number, value: string | Buffer): Buffer {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
  const length = bytes.length < 128 ? Buffer.from([bytes.length]) : Buffer.from([0x81, bytes.length]);
  return Buffer.concat([Buffer.from([tag]), length, bytes]);
}

function encode(...parts: Buffer[]): string {
  return Buffer.concat(parts).toString('base64');
}

const phase2 = [tlv(6, Buffer.alloc(32, 7)), tlv(7, Buffer.alloc(70, 9)), tlv(8, Buffer.alloc(88, 3)), tlv(9, Buffer.alloc(64, 5))];

export const QR_FIXTURES: readonly QrFixture[] = [
  {
    name: 'ZATCA simplified invoice, Arabic seller, SAR (two decimals: no money until the API takes SAR)',
    payload: encode(tlv(1, 'مؤسسة الأفق للتجارة'), tlv(2, '310122393500003'), tlv(3, '2026-10-14T09:12:44Z'), tlv(4, '1150.00'), tlv(5, '150.00')),
    expected: { vendorName: 'مؤسسة الأفق للتجارة', registrationNo: '310122393500003', date: '2026-10-14' },
  },
  {
    name: 'ZATCA Phase 2 invoice with hash, signature and key tags after the five',
    payload: encode(tlv(1, 'Al Ufuq Trading'), tlv(2, '310122393500003'), tlv(3, '2026-11-02T18:40:00+03:00'), tlv(4, '57.50'), tlv(5, '7.50'), ...phase2),
    expected: { vendorName: 'Al Ufuq Trading', registrationNo: '310122393500003', date: '2026-11-02' },
  },
  {
    name: 'JoFotara invoice, JOD (three decimals: total and VAT in fils)',
    payload: encode(tlv(1, 'Amman Fresh Market'), tlv(2, '123456789012'), tlv(3, '2026-11-20T10:30:00Z'), tlv(4, '15.000'), tlv(5, '2.069')),
    expected: { vendorName: 'Amman Fresh Market', registrationNo: '123456789012', date: '2026-11-20', currency: 'JOD', totalMinor: '15000', vatMinor: '2069' },
  },
  {
    name: 'JoFotara invoice, large JOD total',
    payload: encode(tlv(1, 'Petra Electronics'), tlv(2, '987654321'), tlv(3, '2026-09-30T23:59:59Z'), tlv(4, '1234.500'), tlv(5, '170.276')),
    expected: { vendorName: 'Petra Electronics', registrationNo: '987654321', date: '2026-09-30', currency: 'JOD', totalMinor: '1234500', vatMinor: '170276' },
  },
  {
    name: 'ZATCA invoice with a zero-VAT line',
    payload: encode(tlv(1, 'Najd Pharmacy'), tlv(2, '300055566600003'), tlv(3, '2026-08-05T07:01:10Z'), tlv(4, '88.00'), tlv(5, '0.00')),
    expected: { vendorName: 'Najd Pharmacy', registrationNo: '300055566600003', date: '2026-08-05' },
  },
  {
    name: 'JoFotara invoice whose seller name is long enough for a long-form length',
    payload: encode(tlv(1, 'Jordan Valley Agricultural Supplies'), tlv(2, '555123456'), tlv(3, '2026-07-12T12:00:00Z'), tlv(4, '9.750'), tlv(5, '1.345'), tlv(10, Buffer.alloc(200, 1))),
    expected: { vendorName: 'Jordan Valley Agricultural Supplies', registrationNo: '555123456', date: '2026-07-12', currency: 'JOD', totalMinor: '9750', vatMinor: '1345' },
  },
];

/** Payloads that must be ignored (OCR fields still fill). */
export const NOT_E_INVOICE: readonly string[] = [
  'https://invoice.example.test/r/12345',
  'IL:304512876',
  Buffer.from('plain text, not TLV').toString('base64'),
  encode(tlv(1, 'Seller'), tlv(2, '300055566600003')),
  '!!!not base64!!!',
];
