import type { PaymentMethod } from '../../repositories/ports.js';
import type { CARD_DEAL_TYPES } from '../../repositories/ports.js';
import type { DocumentLanguage } from '../labels.js';
import { DOC_TYPE_TITLES } from '../labels.js';

/**
 * MUT-640: the words printed on a document, per language. Formal register (Basel, 2026-11-22): Modern Standard Arabic,
 * formal Hebrew, plain professional English. The type titles are the ledger's (issuing/labels.ts), one source.
 */
export interface PdfLabels {
  no: string;
  original: string;
  copy: string;
  draft: string;
  billTo: string;
  /** MUT-1177: the buyer of a sale to nobody by name (Basel, 2026-12-05). */
  walkIn: string;
  attn: string;
  from: string;
  issuerId: Record<'LICENSED' | 'EXEMPT' | 'COMPANY' | 'NONPROFIT', string>;
  customerId: string;
  date: string;
  due: string;
  /** MUT-1975: a quote's valid-until line. */
  validUntil: string;
  /** MUT-2143 (ADR-639): a delivery note's exit time, its unit column, its two signature lines. */
  exitTime: string;
  customerOrderRef: string;
  colUnit: string;
  issuerSignature: string;
  receivedBy: string;
  /** MUT-1975: the quote a document was issued from. */
  perQuote: string;
  allocation: string;
  /** MUT-725: the matter (project) the document is for. */
  matter: string;
  creditFor: string;
  receiptFor: string;
  /** MUT-2167/2168 (ADR-642): a tax invoice for a receipt, or for a transaction invoice's open amount. */
  forReceipt: string;
  forTransactionInvoice: string;
  /** MUT-2539 (ADR-763): the delivery note an invoice bills. */
  forDeliveryNote: string;
  colIndex: string;
  colDescription: string;
  colQty: string;
  colUnitPrice: string;
  colAmount: string;
  vatExemptLine: string;
  subtotal: string;
  discount: string;
  taxable: string;
  exempt: string;
  net: string;
  vat: (percent: string) => string;
  vatIncluded: string;
  /**
   * MUT-1867 (MUT-667, ADR-544; drafts until the Arabic copy pass and the accountant, Q-A1/Q-A3/Q-A5): a foreign-currency
   * document's shekel block, the rate line by its source, and the export legend (MUT-1866).
   */
  fx: {
    shekelEquivalent: string;
    net: string;
    vatDue: (percent: string) => string;
    total: string;
    rateOfficial: (rate: string, date: string) => string;
    rateIssuer: (rate: string, date: string) => string;
    exportLegend: string;
  };
  total: string;
  totalCredit: string;
  received: string;
  /** MUT-662: a payment request's grand total. */
  totalRequested: string;
  /**
   * MUT-1322 (ADR-705; drafts until Basel approves the copy): a 320/400 with withholding tax: the gross as the grand
   * total, then what the client withheld (with its percent) and the money that came in.
   */
  withholding: { gross: string; withheld: (percent: string | null) => string; net: string };
  paymentHeading: string;
  /** MUT-1607 (drafts until the Arabic copy pass): the transfer block's heading and its parts. */
  transfer: { heading: string; bank: string; branch: string; account: string; holder: string; iban: string };
  /** MUT-1443 (§5(ב); drafts until the Arabic copy pass): a cheque's number and the date on it (bank, branch and account as `transfer`). */
  cheque: { number: string; maturityOn: string };
  method: Record<PaymentMethod, string>;
  /** MUT-1273 (drafts until the Arabic copy pass; Hebrew from the uniform-file spec): a card deal and its instalments. */
  cardDeal: { heading: string; types: Record<(typeof CARD_DEAL_TYPES)[number], string>; installments: (n: number) => string };
  /** MUT-1481 (drafts until the Arabic copy pass): what was handed over in cash, and the change given back. */
  tendered: string;
  change: string;
  reference: string;
  receivedOn: string;
  notes: string;
  footer: string;
  page: (n: number, of: number) => string;
  /** MUT-641: the signature panel's reason: the software signs on behalf of the business named on the document. */
  signedOnBehalf: (business: string, id: string | null) => string;
  /** MUT-1618: the visible digital-signature mark's two states, and the sign-by-hand line's caption (Arabic is a draft until the pass). */
  digitallySigned: string;
  draftUnsigned: string;
  signHere: string;
  /** MUT-1614: page 2 onwards, after the title in the running header (Arabic is a draft until the pass). */
  continued: string;
}

export const PDF_LABELS: Readonly<Record<DocumentLanguage, PdfLabels>> = {
  he: {
    no: 'מס׳',
    original: 'מקור',
    copy: 'העתק',
    draft: 'טיוטה',
    billTo: 'לכבוד',
    walkIn: 'לקוח מזדמן',
    attn: 'לידי',
    from: 'מאת',
    issuerId: { LICENSED: 'עוסק מורשה', EXEMPT: 'עוסק פטור', COMPANY: 'ח.פ.', NONPROFIT: 'ע״ר' },
    customerId: 'ח.פ./ע.מ.',
    date: 'תאריך',
    due: 'לתשלום עד',
    validUntil: 'בתוקף עד',
    exitTime: 'שעת יציאה',
    customerOrderRef: 'מס׳ הזמנת לקוח',
    colUnit: 'יחידה',
    issuerSignature: 'חתימת המנפיק',
    receivedBy: 'חתימת המקבל',
    perQuote: 'עפ״י הצעת מחיר',
    allocation: 'מספר הקצאה',
    matter: 'תיק',
    creditFor: 'זיכוי לחשבונית מס',
    receiptFor: 'בגין חשבונית מס',
    forReceipt: 'בגין קבלה',
    forTransactionInvoice: 'בגין חשבונית עסקה',
    forDeliveryNote: 'תעודת משלוח',
    colIndex: '#',
    colDescription: 'תיאור',
    colQty: 'כמות',
    colUnitPrice: 'מחיר ליחידה',
    colAmount: 'סה״כ',
    vatExemptLine: 'פטור ממע״מ',
    subtotal: 'סה״כ לפני הנחה',
    discount: 'הנחה',
    taxable: 'חייב במע״מ',
    exempt: 'פטור ממע״מ',
    net: 'סה״כ לפני מע״מ',
    vat: (p) => `מע״מ ${p}%`,
    vatIncluded: 'המחירים כוללים מע״מ',
    fx: {
      shekelEquivalent: 'שווי בשקלים',
      net: 'סה״כ לפני מע״מ (₪)',
      vatDue: (p) => `מע״מ ${p}% (₪)`,
      total: 'סה״כ (₪)',
      rateOfficial: (rate, date) => `שער יציג של בנק ישראל: ${rate} (${date})`,
      rateIssuer: (rate, date) => `שער שקבע מנפיק המסמך: ${rate} (${date})`,
      exportLegend: 'מע״מ בשיעור אפס לפי סעיף 30(א)(5) לחוק מע״מ · יצוא שירותים',
    },
    total: 'סה״כ לתשלום',
    totalCredit: 'סה״כ זיכוי',
    received: 'סה״כ שהתקבל',
    totalRequested: 'סה״כ לתשלום',
    withholding: { gross: 'סה״כ לפני ניכוי במקור', withheld: (p) => (p ? `ניכוי במקור (${p}%)` : 'ניכוי במקור'), net: 'התקבל' },
    paymentHeading: 'פרטי התשלום',
    transfer: { heading: 'פרטי העברה בנקאית', bank: 'בנק', branch: 'סניף', account: 'חשבון', holder: 'שם בעל החשבון', iban: 'IBAN' },
    cheque: { number: 'מספר שיק', maturityOn: 'תאריך פירעון' },
    method: { CASH: 'מזומן', BANK: 'העברה בנקאית', CARD: 'כרטיס אשראי', CHEQUE: 'שיק', OTHER: 'אחר' },
    cardDeal: { heading: 'סוג עסקה', types: { REGULAR: 'רגיל', INSTALLMENTS: 'תשלומים', CREDIT: 'קרדיט', DEFERRED: 'חיוב נדחה', OTHER: 'אחר' }, installments: (n) => `${n} תשלומים` },
    tendered: 'התקבל במזומן',
    change: 'עודף',
    reference: 'אסמכתא',
    receivedOn: 'תאריך התשלום',
    notes: 'הערות',
    footer: 'הופק באמצעות MTB3A',
    page: (n, of) => `עמוד ${n} מתוך ${of}`,
    signedOnBehalf: (business, id) => `נחתם דיגיטלית על ידי MTB3A בשם ${business}${id ? ` (${id})` : ''}`,
    digitallySigned: 'נחתם דיגיטלית',
    draftUnsigned: 'טיוטה · לא נחתם',
    signHere: 'חתימה',
    continued: 'המשך',
  },
  ar: {
    no: 'رقم',
    original: 'أصل',
    copy: 'نسخة',
    draft: 'مسودة',
    billTo: 'إلى',
    walkIn: 'زبون عابر',
    attn: 'لعناية',
    from: 'من',
    issuerId: { LICENSED: 'مشتغل مرخّص', EXEMPT: 'مشتغل معفى', COMPANY: 'رقم الشركة', NONPROFIT: 'رقم الجمعية' },
    customerId: 'رقم المشتغل',
    date: 'التاريخ',
    due: 'موعد الدفع',
    validUntil: 'ساري حتى',
    exitTime: 'ساعة الخروج',
    customerOrderRef: 'رقم طلب الزبون',
    colUnit: 'الوحدة',
    issuerSignature: 'توقيع المُصدِر',
    receivedBy: 'توقيع المستلم',
    perQuote: 'حسب عرض السعر',
    allocation: 'رقم التخصيص',
    matter: 'الملف',
    creditFor: 'إشعار دائن للفاتورة الضريبية',
    receiptFor: 'عن الفاتورة الضريبية',
    forReceipt: 'عن إيصال',
    forTransactionInvoice: 'عن فاتورة صفقة',
    forDeliveryNote: 'سند تسليم',
    colIndex: '#',
    colDescription: 'الوصف',
    colQty: 'الكمية',
    colUnitPrice: 'سعر الوحدة',
    colAmount: 'المجموع',
    vatExemptLine: 'معفى من ضريبة القيمة المضافة',
    subtotal: 'المجموع قبل الخصم',
    discount: 'الخصم',
    taxable: 'الخاضع للضريبة',
    exempt: 'المعفى من الضريبة',
    net: 'المجموع قبل الضريبة',
    vat: (p) => `ضريبة القيمة المضافة ${p}%`,
    vatIncluded: 'الأسعار تشمل ضريبة القيمة المضافة',
    fx: {
      shekelEquivalent: 'المقابل بالشيكل',
      net: 'المجموع قبل الضريبة (₪)',
      vatDue: (p) => `ضريبة القيمة المضافة ${p}٪ (₪)`,
      total: 'المجموع (₪)',
      rateOfficial: (rate, date) => `سعر الصرف الرسمي (بنك إسرائيل): ${rate} (${date})`,
      rateIssuer: (rate, date) => `سعر حدّده مُصدِر المستند: ${rate} (${date})`,
      exportLegend: 'ضريبة القيمة المضافة 0٪ وفق البند 30(أ)(5) من قانون ضريبة القيمة المضافة · تصدير خدمات',
    },
    total: 'المبلغ المستحق',
    totalCredit: 'مجموع الإشعار الدائن',
    received: 'المبلغ المستلم',
    totalRequested: 'المبلغ المطلوب',
    withholding: { gross: 'المجموع قبل الاقتطاع من المصدر', withheld: (p) => (p ? `اقتطاع الضريبة من المصدر (${p}%)` : 'اقتطاع الضريبة من المصدر'), net: 'المبلغ المستلم' },
    paymentHeading: 'تفاصيل الدفع',
    transfer: { heading: 'بيانات التحويل البنكي', bank: 'البنك', branch: 'الفرع', account: 'رقم الحساب', holder: 'اسم صاحب الحساب', iban: 'IBAN' },
    cheque: { number: 'رقم الشيك', maturityOn: 'تاريخ الشيك' },
    method: { CASH: 'نقدًا', BANK: 'تحويل بنكي', CARD: 'بطاقة ائتمان', CHEQUE: 'شيك', OTHER: 'أخرى' },
    cardDeal: { heading: 'نوع العملية', types: { REGULAR: 'عادية', INSTALLMENTS: 'دفعات', CREDIT: 'كريديت', DEFERRED: 'خصم مؤجل', OTHER: 'أخرى' }, installments: (n) => `${n} ${n <= 10 ? 'دفعات' : 'دفعة'}` },
    tendered: 'المبلغ المدفوع نقدًا',
    change: 'الباقي',
    reference: 'المرجع',
    receivedOn: 'تاريخ الدفع',
    notes: 'ملاحظات',
    footer: 'صدر عبر MTB3A',
    page: (n, of) => `صفحة ${n} من ${of}`,
    signedOnBehalf: (business, id) => `وُقّع رقميًا من MTB3A نيابةً عن ${business}${id ? ` (${id})` : ''}`,
    digitallySigned: 'موقّع رقميًا',
    draftUnsigned: 'مسودة · غير موقّعة',
    signHere: 'التوقيع',
    continued: 'تابع',
  },
  en: {
    no: 'No.',
    original: 'Original',
    copy: 'Copy',
    draft: 'Draft',
    billTo: 'Bill to',
    walkIn: 'Walk-in customer',
    attn: 'Attn',
    from: 'From',
    issuerId: { LICENSED: 'Licensed dealer no.', EXEMPT: 'Exempt dealer no.', COMPANY: 'Company no.', NONPROFIT: 'Nonprofit no.' },
    customerId: 'VAT no.',
    date: 'Date',
    due: 'Due date',
    validUntil: 'Valid until',
    exitTime: 'Exit time',
    customerOrderRef: 'Customer order no.',
    colUnit: 'Unit',
    issuerSignature: "Issuer's signature",
    receivedBy: 'Received by',
    perQuote: 'Per quote',
    allocation: 'Allocation no.',
    matter: 'Matter',
    creditFor: 'Credit for tax invoice',
    receiptFor: 'For tax invoice',
    forReceipt: 'For receipt',
    forTransactionInvoice: 'For transaction invoice',
    forDeliveryNote: 'Delivery note',
    colIndex: '#',
    colDescription: 'Description',
    colQty: 'Qty',
    colUnitPrice: 'Unit price',
    colAmount: 'Amount',
    vatExemptLine: 'VAT exempt',
    subtotal: 'Subtotal',
    discount: 'Discount',
    taxable: 'Taxable',
    exempt: 'VAT exempt',
    net: 'Total before VAT',
    vat: (p) => `VAT ${p}%`,
    vatIncluded: 'Prices include VAT',
    fx: {
      shekelEquivalent: 'Shekel equivalent',
      net: 'Net (₪)',
      vatDue: (p) => `VAT ${p}% (₪)`,
      total: 'Total (₪)',
      rateOfficial: (rate, date) => `Bank of Israel representative rate: ${rate} (${date})`,
      rateIssuer: (rate, date) => `Rate set by the issuer: ${rate} (${date})`,
      exportLegend: 'VAT at 0% under section 30(a)(5) of the VAT Law · export of services',
    },
    total: 'Total due',
    totalCredit: 'Total credited',
    received: 'Total received',
    totalRequested: 'Total requested',
    withholding: { gross: 'Total before withholding tax', withheld: (p) => (p ? `Withholding tax (${p}%)` : 'Withholding tax'), net: 'Received' },
    paymentHeading: 'Payment',
    transfer: { heading: 'Transfer details', bank: 'Bank', branch: 'Branch', account: 'Account', holder: 'Account holder', iban: 'IBAN' },
    cheque: { number: 'Cheque no.', maturityOn: 'Cheque date' },
    method: { CASH: 'Cash', BANK: 'Bank transfer', CARD: 'Credit card', CHEQUE: 'Cheque', OTHER: 'Other' },
    cardDeal: { heading: 'Transaction type', types: { REGULAR: 'Regular', INSTALLMENTS: 'Installments', CREDIT: 'Credit', DEFERRED: 'Deferred charge', OTHER: 'Other' }, installments: (n) => `${n} installments` },
    tendered: 'Cash tendered',
    change: 'Change',
    reference: 'Reference',
    receivedOn: 'Received on',
    notes: 'Notes',
    footer: 'Issued with MTB3A',
    page: (n, of) => `Page ${n} of ${of}`,
    signedOnBehalf: (business, id) => `Digitally signed by MTB3A on behalf of ${business}${id ? ` (${id})` : ''}`,
    digitallySigned: 'Digitally signed',
    draftUnsigned: 'Draft · not signed',
    signHere: 'Signature',
    continued: 'continued',
  },
};

/**
 * MUT-2419 (ADR-785): the words that change on a document issued under the core rules: the tax by the name the business
 * gave it, a tax number without a country's name for it, and plain document names. Arabic and Hebrew are drafts.
 */
export function coreLabels(language: DocumentLanguage, taxName: string): PdfLabels {
  const words: Record<DocumentLanguage, { taxNo: string; creditFor: string; receiptFor: string; net: string; included: string }> = {
    he: { taxNo: 'מס׳ מס', creditFor: 'זיכוי לחשבונית', receiptFor: 'בגין חשבונית', net: `סה״כ לפני ${taxName}`, included: `המחירים כוללים ${taxName}` },
    ar: { taxNo: 'الرقم الضريبي', creditFor: 'إشعار دائن للفاتورة', receiptFor: 'عن الفاتورة', net: `المجموع قبل ${taxName}`, included: `الأسعار تشمل ${taxName}` },
    en: { taxNo: 'Tax no.', creditFor: 'Credit for invoice', receiptFor: 'For invoice', net: `Total before ${taxName}`, included: `Prices include ${taxName}` },
  };
  const w = words[language];
  return {
    ...PDF_LABELS[language],
    issuerId: { LICENSED: w.taxNo, EXEMPT: w.taxNo, COMPANY: w.taxNo, NONPROFIT: w.taxNo },
    customerId: w.taxNo,
    creditFor: w.creditFor,
    receiptFor: w.receiptFor,
    net: w.net,
    vat: (p) => `${taxName} ${p}%`,
    vatIncluded: w.included,
    vatExemptLine: `${taxName} 0%`,
  };
}

export { DOC_TYPE_TITLES };

/** MUT-2800: the word a produced file's name carries for an original or a copy; the same words the page prints. */
export const copyWord = (language: DocumentLanguage, kind: 'ORIGINAL' | 'COPY'): string => (kind === 'ORIGINAL' ? PDF_LABELS[language].original : PDF_LABELS[language].copy);
