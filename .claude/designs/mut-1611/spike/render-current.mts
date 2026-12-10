import { readFileSync, writeFileSync } from 'node:fs';
import { renderIssuedDocumentPdf } from './src/issuing/pdf/render.js';
const OUT = process.argv[2];
const logo = new Uint8Array(readFileSync(OUT + '/logo.png'));
const L = {
  he: { issuer: 'נור גרפיקה – סטודיו לעיצוב', addr: 'רח׳ פאולוס השישי 41', city: 'נצרת', cust: 'מאפיית אל־ראשד בע״מ', contact: 'סמיר חורי', caddr: 'רח׳ הבנקים 7, חיפה',
    lines: ['עיצוב זהות חזותית – לוגו, צבעים וטיפוגרפיה', 'עיצוב אריזות ל־3 מוצרים', 'צילום מוצרים (יום צילום)', 'הדפסת כרטיסי ביקור 500 יח׳'], notes: 'תודה על שיתוף הפעולה!' },
  ar: { issuer: 'نور غرافيكس – استوديو تصميم', addr: 'شارع بولس السادس 41', city: 'الناصرة', cust: 'مخابز الراشد م.ض.', contact: 'سمير خوري', caddr: 'شارع البنوك 7، حيفا',
    lines: ['تصميم هوية بصرية – شعار وألوان وخطوط', 'تصميم تغليف لـ 3 منتجات', 'تصوير منتجات (يوم تصوير)', 'طباعة بطاقات عمل 500 قطعة'], notes: 'شكرًا على ثقتكم!' },
} as const;
for (const lang of ['he', 'ar'] as const) for (const style of ['PROFESSIONAL', 'MODERN', 'MINIMAL']) for (const withLogo of [true, false]) {
  const c = L[lang];
  const lines = [[1_000n, 650_000n], [3_000n, 120_000n], [1_000n, 180_000n], [500_000n, 60n]].map(([q, p], i) => {
    const net = (q * p) / 1000n; return { index: i + 1, description: c.lines[i], kind: 'SERVICE', quantityMilli: q, unitPriceMinor: p, discountMinor: 0n, netMinor: net, pricesIncludeVat: false, vatRateBasisPoints: 1800, vatMinor: (net * 18n) / 100n };
  });
  const net = lines.reduce((s, l) => s + l.netMinor, 0n); const vat = (net * 18n) / 100n;
  const doc: any = { id: 'x', organizationId: 'x', docType: 'TAX_INVOICE', number: 1042, documentDate: '2026-12-08', dueDate: '2026-12-22', issuedAt: new Date(), currency: 'ILS',
    subtotalMinor: net, discountMinor: 0n, netMinor: net, vatRateBasisPoints: 1800, vatMinor: vat, grossMinor: net + vat, pricesIncludeVat: false,
    issuer: { legalName: c.issuer, vatId: '315284716', dealerType: 'LICENSED', address: c.addr, city: c.city, phone: '052-7364819', email: 'hello@noor-design.co.il', website: 'noor-design.co.il',
      transfer: { bankCode: '12', branchCode: '614', accountNumber: '384920', holderName: c.issuer } },
    customerId: 'x', customer: { name: c.cust, taxId: '514839201', contactName: c.contact, address: c.caddr }, language: lang, style, ink: 'BLACK', notes: c.notes,
    originalId: null, paymentDetails: null, allocationNumber: '202612081234567', allocationSource: 'API', lines };
  const pdf = await renderIssuedDocumentPdf(doc, { mark: 'ORIGINAL', originalNumber: null, logo: withLogo ? logo : null });
  writeFileSync(`${OUT}/${style.toLowerCase()}-${lang}${withLogo ? '' : '-nologo'}.pdf`, pdf);
}
console.log('ok');
