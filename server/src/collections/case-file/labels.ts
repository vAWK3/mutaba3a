import type { DocumentLanguage } from '../../issuing/labels.js';
import type { CaseItem } from '../case.js';
import type { CollectionStage } from '../records.js';

/**
 * MUT-2333 (epic MUT-2321): the words the case-file summary and the printed letter carry. DRAFT: added to the MUT-2326
 * copy deck (.claude/designs/mut-2321/copy-deck.md §8) for Basel or a native reviewer and the lawyer; COLLECTIONS stays
 * off until then. Stage names and checklist items reuse the deck's approved-for-review wording (st0-st3, fAgreement…).
 * The disclaimer is the key `collections.caseFile.disclaimer`; its wording comes from the lawyer.
 */
export interface CaseFileLabels {
  title: string;
  business: string;
  customer: string;
  currency: string;
  printed: string;
  debt: string;
  document: string;
  due: string;
  daysLate: string;
  outstanding: string;
  total: string;
  timeline: string;
  date: string;
  how: string;
  step: string;
  noContacts: string;
  checklist: string;
  met: string;
  missing: string;
  daysOverdue: string;
  attempts: string;
  smallClaimsCeiling: string;
  noDocument: string;
  registered: string;
  stage: Record<CollectionStage, string>;
  channel: Record<'WHATSAPP' | 'EMAIL' | 'COPY' | 'DOCUMENT_EMAIL' | 'PHONE_CALL' | 'IN_PERSON' | 'LETTER', string>;
  item: Record<CaseItem, string>;
  /** `collections.caseFile.disclaimer` (DRAFT until MUT-2326). */
  disclaimer: string;
}

export const CASE_FILE_LABELS: Readonly<Record<DocumentLanguage, CaseFileLabels>> = {
  ar: {
    title: 'ملف التحصيل',
    business: 'المصلحة',
    customer: 'الزبون',
    currency: 'العملة',
    printed: 'طُبع',
    debt: 'المبالغ المستحقة',
    document: 'المستند',
    due: 'موعد الدفع',
    daysLate: 'أيام التأخير',
    outstanding: 'المتبقي',
    total: 'المجموع',
    timeline: 'سجلّ التواصل',
    date: 'التاريخ',
    how: 'الطريقة',
    step: 'الخطوة',
    noContacts: 'لا تواصل بعد',
    checklist: 'ما في الملف',
    met: 'موجود',
    missing: 'ناقص',
    daysOverdue: 'أيام منذ أقدم موعد دفع',
    attempts: 'محاولات التواصل',
    smallClaimsCeiling: 'سقف دعاوى المبالغ الصغيرة',
    noDocument: 'دون مستند',
    registered: 'بريد مسجّل',
    stage: { friendly: 'تذكير ودّي', firm: 'تذكير حازم', final: 'تذكير أخير', prelegal: 'إنذار قبل إجراء قانوني' },
    channel: { WHATSAPP: 'واتساب', EMAIL: 'بريد إلكتروني', COPY: 'نسخ', DOCUMENT_EMAIL: 'بريد إلكتروني', PHONE_CALL: 'مكالمة', IN_PERSON: 'لقاء', LETTER: 'رسالة' },
    item: { agreement: 'اتفاق موقّع يذكر السعر', service_proof: 'إثبات تقديم الخدمة أو التسليم', attempts: 'محاولات التواصل', prelegal: 'إنذار قبل إجراء قانوني' },
    disclaimer: 'هذا الملف ملخّص من سجلات المصلحة نفسها، أعدّته المصلحة. ليس استشارة قانونية.',
  },
  en: {
    title: 'Collection file',
    business: 'Business',
    customer: 'Customer',
    currency: 'Currency',
    printed: 'Printed',
    debt: 'Amounts owed',
    document: 'Document',
    due: 'Due',
    daysLate: 'Days late',
    outstanding: 'Outstanding',
    total: 'Total',
    timeline: 'Contact log',
    date: 'Date',
    how: 'How',
    step: 'Step',
    noContacts: 'No contact yet',
    checklist: 'In the file',
    met: 'Yes',
    missing: 'Missing',
    daysOverdue: 'Days since the oldest due date',
    attempts: 'Contact attempts',
    smallClaimsCeiling: 'Small-claims ceiling',
    noDocument: 'No document',
    registered: 'Registered letter',
    stage: { friendly: 'Friendly reminder', firm: 'Firm reminder', final: 'Final reminder', prelegal: 'Pre-legal notice' },
    channel: { WHATSAPP: 'WhatsApp', EMAIL: 'Email', COPY: 'Copied', DOCUMENT_EMAIL: 'Email', PHONE_CALL: 'Call', IN_PERSON: 'Meeting', LETTER: 'Letter' },
    item: { agreement: 'Signed agreement with the price', service_proof: 'Proof of service or delivery', attempts: 'Contact attempts', prelegal: 'Pre-legal notice' },
    disclaimer: "A summary of the business's own records, prepared by the business. Not legal advice.",
  },
  he: {
    title: 'תיק גבייה',
    business: 'העסק',
    customer: 'הלקוח',
    currency: 'מטבע',
    printed: 'הודפס',
    debt: 'סכומים לתשלום',
    document: 'מסמך',
    due: 'מועד תשלום',
    daysLate: 'ימי איחור',
    outstanding: 'יתרה',
    total: 'סה״כ',
    timeline: 'יומן פניות',
    date: 'תאריך',
    how: 'אופן',
    step: 'שלב',
    noContacts: 'עדיין אין פניות',
    checklist: 'מה בתיק',
    met: 'יש',
    missing: 'חסר',
    daysOverdue: 'ימים מאז מועד התשלום הראשון',
    attempts: 'ניסיונות פנייה',
    smallClaimsCeiling: 'תקרת תביעות קטנות',
    noDocument: 'ללא מסמך',
    registered: 'דואר רשום',
    stage: { friendly: 'תזכורת ידידותית', firm: 'תזכורת נחרצת', final: 'תזכורת אחרונה', prelegal: 'התראה לפני הליכים' },
    channel: { WHATSAPP: 'וואטסאפ', EMAIL: 'דוא״ל', COPY: 'הועתק', DOCUMENT_EMAIL: 'דוא״ל', PHONE_CALL: 'שיחה', IN_PERSON: 'פגישה', LETTER: 'מכתב' },
    item: { agreement: 'הסכם חתום עם המחיר', service_proof: 'הוכחת שירות או מסירה', attempts: 'ניסיונות פנייה', prelegal: 'התראה לפני הליכים' },
    disclaimer: 'סיכום של רישומי העסק עצמו, שהכין העסק. אין בו ייעוץ משפטי.',
  },
};

/**
 * The printed letter's body for the final and pre-legal steps: the deck's stage templates (§1) without the statement
 * link (paper). Placeholders {first} {business} {amount} {due} {deadline}. DRAFT until MUT-2326 (the lawyer confirms
 * the pre-legal wording and mandatory content).
 */
export const LETTER_TEMPLATES: Readonly<Record<DocumentLanguage, Record<'final' | 'prelegal', { subject: string | null; body: string }>>> = {
  ar: {
    final: { subject: null, body: '{first}، هذا تذكير أخير بالمبلغ {amount} غير المدفوع منذ {due}، بعد تذكيراتنا السابقة. إذا لم يُدفع حتى {deadline}، سنتخذ الخطوات المناسبة لتحصيله.' },
    prelegal: { subject: 'إنذار قبل اتخاذ إجراءات قانونية', body: 'إلى {first}، يستحق لـ{business} مبلغ {amount}، غير مدفوع منذ {due}، مقابل خدمات قُدّمت لكم، رغم تواصلنا معكم. إذا لم يُدفع المبلغ حتى {deadline}، ننوي اتخاذ إجراءات قانونية لتحصيله دون إنذار آخر.' },
  },
  en: {
    final: { subject: null, body: '{first}, this is a final reminder about {amount}, unpaid since {due}, after our earlier reminders. If it is not paid by {deadline}, we will take the appropriate steps to collect it.' },
    prelegal: { subject: 'Notice before legal action', body: 'To {first}, {business} is owed {amount} since {due} for services provided to you, unpaid despite our reminders. If the amount is not paid by {deadline}, we intend to start legal proceedings to collect it without further notice.' },
  },
  he: {
    final: { subject: null, body: '{first}, זו תזכורת אחרונה לגבי הסכום {amount}, שלא שולם מאז {due}, אחרי התזכורות הקודמות. אם הסכום לא ישולם עד {deadline}, נפעל בדרכים המתאימות לגבייתו.' },
    prelegal: { subject: 'התראה לפני נקיטת הליכים משפטיים', body: 'לכבוד {first}, ל{business} מגיע סכום של {amount} מאז {due} עבור שירותים שניתנו לכם, והוא לא שולם למרות פניותינו. אם הסכום לא ישולם עד {deadline}, בכוונתנו לפתוח בהליכים משפטיים לגבייתו, ללא התראה נוספת.' },
  },
};

export const LETTER_SUBJECT_LABEL: Readonly<Record<DocumentLanguage, string>> = { ar: 'الموضوع', en: 'Subject', he: 'הנדון' };
export const LETTER_SIGNATURE_LABEL: Readonly<Record<DocumentLanguage, string>> = { ar: 'التوقيع', en: 'Signature', he: 'חתימה' };

/** Fills {name} placeholders; an unknown one stays as it is. */
export function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}
