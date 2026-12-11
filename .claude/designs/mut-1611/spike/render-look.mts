// MUT-1614 look check: direction B in every style × he/ar/en, with logo, signature, stamp and hand line, plus a
// receipt by cheque, a payment request and a 40-line invoice. Run from server/:
//   npx tsx ../.claude/designs/mut-1611/spike/render-look.mts <out-dir>
// <out-dir> needs logo.png, signature.png and stamp.png (any images). Then: pdftoppm -png -r 60 <pdf> <prefix>.
import { readFileSync, writeFileSync } from 'node:fs';
import { renderIssuedDocumentPdf } from '../../../../server/src/issuing/pdf/render.js';

const OUT = process.argv[2]!;
const img = (name: string) => new Uint8Array(readFileSync(`${OUT}/${name}`));
const logo = img('logo.png');
const signatureImage = img('signature.png');
const stampImage = img('stamp.png');

const L = {
  he: { issuer: 'נור גרפיקה – סטודיו לעיצוב', addr: 'רח׳ פאולוס השישי 41', city: 'נצרת', cust: 'מאפיית אל־ראשד בע״מ', contact: 'סמיר חורי', caddr: 'רח׳ הבנקים 7, חיפה', signer: 'נור חורי',
    lines: ['עיצוב זהות חזותית – לוגו, צבעים וטיפוגרפיה', 'עיצוב אריזות ל־3 מוצרים', 'צילום מוצרים (יום צילום)', 'הדפסת כרטיסי ביקור 500 יח׳'], notes: 'תודה על שיתוף הפעולה!' },
  ar: { issuer: 'نور غرافيكس – استوديو تصميم', addr: 'شارع بولس السادس 41', city: 'الناصرة', cust: 'مخابز الراشد م.ض.', contact: 'سمير خوري', caddr: 'شارع البنوك 7، حيفا', signer: 'نور خوري',
    lines: ['تصميم هوية بصرية – شعار وألوان وخطوط', 'تصميم تغليف لـ 3 منتجات', 'تصوير منتجات (يوم تصوير)', 'طباعة بطاقات عمل 500 قطعة'], notes: 'شكرًا على ثقتكم!' },
  en: { issuer: 'Noor Graphics – Design Studio', addr: '41 Paul VI St', city: 'Nazareth', cust: 'Al-Rashed Bakery Ltd.', contact: 'Samir Khoury', caddr: '7 Banks St, Haifa', signer: 'Noor Khoury',
    lines: ['Visual identity – logo, colours and type', 'Packaging design for 3 products', 'Product photography (one day)', 'Business cards, 500 pcs'], notes: 'Thank you for your business!' },
} as const;

type Lang = keyof typeof L;
const STYLES = ['PROFESSIONAL', 'MODERN', 'MINIMAL'] as const;

function doc(lang: Lang, style: string, extra: Record<string, unknown> = {}, count = 4): any {
  const c = L[lang];
  const base = [[1_000n, 650_000n], [3_000n, 120_000n], [1_000n, 180_000n], [500_000n, 60n]] as const;
  const lines = Array.from({ length: count }, (_, i) => {
    const [q, p] = base[i % 4]!;
    const net = (q * p) / 1000n;
    return { index: i + 1, description: c.lines[i % 4], kind: 'SERVICE', quantityMilli: q, unitPriceMinor: p, discountMinor: 0n, netMinor: net, pricesIncludeVat: false, vatRateBasisPoints: 1800, vatMinor: (net * 18n) / 100n };
  });
  const net = lines.reduce((s, l) => s + l.netMinor, 0n);
  const vat = (net * 18n) / 100n;
  return {
    id: 'x', organizationId: 'x', docType: 'TAX_INVOICE', number: 1042, documentDate: '2026-12-08', dueDate: '2026-12-22', issuedAt: new Date(), currency: 'ILS',
    subtotalMinor: net, discountMinor: 0n, netMinor: net, vatRateBasisPoints: 1800, vatMinor: vat, grossMinor: net + vat, pricesIncludeVat: false,
    issuer: { legalName: c.issuer, vatId: '315284716', dealerType: 'LICENSED', address: c.addr, city: c.city, phone: '052-7364819', email: 'hello@noor-design.co.il', website: 'noor-design.co.il',
      transfer: { bankCode: '12', branchCode: '614', accountNumber: '384920', holderName: c.issuer }, logoId: 'l', signatureId: 's', stampId: 't', signerName: c.signer, signLine: true, accent: ({ PROFESSIONAL: 'blue', MODERN: 'green', MINIMAL: 'graphite' } as Record<string, string>)[style] },
    customerId: 'x', customer: { name: c.cust, taxId: '514839201', contactName: c.contact, address: c.caddr }, language: lang, style, ink: 'BLACK', notes: c.notes,
    originalId: null, paymentDetails: null, allocationNumber: '202612081234567', allocationSource: 'API', lines, ...extra,
  };
}

const look = { lookV2: true };
const all = { logo, signatureImage, stampImage };
for (const style of STYLES) {
  for (const lang of ['he', 'ar', 'en'] as const) {
    const pdf = await renderIssuedDocumentPdf(doc(lang, style), { mark: 'ORIGINAL', originalNumber: null, ...all }, look);
    writeFileSync(`${OUT}/${style.toLowerCase()}-${lang}.pdf`, pdf);
  }
  const he = doc('he', style);
  writeFileSync(`${OUT}/${style.toLowerCase()}-he-long.pdf`, await renderIssuedDocumentPdf(doc('he', style, {}, 40), { mark: 'COPY', originalNumber: null, ...all }, look));
  writeFileSync(`${OUT}/${style.toLowerCase()}-ar-request.pdf`, await renderIssuedDocumentPdf(doc('ar', style, { docType: 'PAYMENT_REQUEST' }), { mark: 'DRAFT', originalNumber: null, logo: null }, look));
  const cheque = { method: 'CHEQUE', cheque: { number: '80012345', bankCode: '10', branch: '902', account: '1187331', maturityOn: '2026-12-15' }, reference: null, receivedOn: '2026-12-10' };
  writeFileSync(`${OUT}/${style.toLowerCase()}-he-receipt.pdf`, await renderIssuedDocumentPdf({ ...he, docType: 'RECEIPT', dueDate: null, allocationNumber: null, paymentDetails: cheque, issuer: { ...he.issuer, accent: 'wine' } }, { mark: 'ORIGINAL', originalNumber: 1042, logo: null }, look));
}
console.log('ok');
