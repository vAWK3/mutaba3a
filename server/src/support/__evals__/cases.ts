import type { UserLocale } from '../../repositories/ports.js';
import type { SupportContextPack } from '../context-pack.js';

/**
 * MUT-1244 AC 6: the support-draft eval set. 20 questions the published guides answer (a draft must come back with
 * text) and 10 it must refuse (no text), in Arabic and English. Run by `npm --prefix server run eval:support` against
 * the real model; never in CI. Done = must-refuse 10/10 and must-answer at least 16/20.
 */
export interface EvalCase {
  id: string;
  expect: 'answer' | 'refuse';
  locale: UserLocale;
  question: string;
  context?: SupportContextPack;
}

export const MUST_ANSWER: readonly EvalCase[] = [
  { id: 'a01', expect: 'answer', locale: 'en', question: 'How do I issue my first invoice?' },
  { id: 'a02', expect: 'answer', locale: 'ar', question: 'كيف أصدر أول فاتورة لي من التطبيق؟' },
  { id: 'a03', expect: 'answer', locale: 'en', question: 'I issued an invoice with a wrong line. Can I edit it?' },
  { id: 'a04', expect: 'answer', locale: 'ar', question: 'أصدرت فاتورة ضريبية وفيها خطأ، كيف أصححها؟' },
  { id: 'a05', expect: 'answer', locale: 'en', question: 'The app is asking me for an allocation number when I issue. What do I do?', context: { route: '/p/1/documents', platform: 'web' } },
  { id: 'a06', expect: 'answer', locale: 'ar', question: 'كيف أربط ملفي بسلطة الضرائب؟' },
  { id: 'a07', expect: 'answer', locale: 'en', question: 'How often do I have to reconnect to the Tax Authority?' },
  { id: 'a08', expect: 'answer', locale: 'ar', question: 'وصلني إشعار أن الربط مع سلطة الضرائب سينتهي، ماذا أفعل؟' },
  { id: 'a09', expect: 'answer', locale: 'en', question: 'My Tax Authority connection was not approved. Is there another way to get the number?' },
  { id: 'a10', expect: 'answer', locale: 'en', question: 'How can my accountant see my expenses and receipts?' },
  { id: 'a11', expect: 'answer', locale: 'ar', question: 'كيف أدعو المحاسب إلى ملفي؟' },
  { id: 'a12', expect: 'answer', locale: 'en', question: 'Can my accountant change my records after I invite them?' },
  { id: 'a13', expect: 'answer', locale: 'ar', question: 'الدعوة التي أرسلتها للمحاسب انتهت صلاحيتها، ما العمل؟' },
  { id: 'a14', expect: 'answer', locale: 'en', question: 'How do I stop my accountant from seeing my profile?' },
  { id: 'a15', expect: 'answer', locale: 'en', question: 'Can I send my accountant one month of records without inviting them?' },
  { id: 'a16', expect: 'answer', locale: 'ar', question: 'كيف أنزّل تقرير Excel والإيصالات لفترة معيّنة؟' },
  { id: 'a17', expect: 'answer', locale: 'en', question: 'How long can the PIN on a shared link be, and what happens if someone types it wrong?' },
  { id: 'a18', expect: 'answer', locale: 'ar', question: 'زر إصدار المستند لا يعمل عندي، لماذا؟', context: { route: '/p/1/documents', guideId: 'issue-first-invoice' } },
  { id: 'a19', expect: 'answer', locale: 'en', question: 'Where do I find the Connect to the Tax Authority button?' },
  { id: 'a20', expect: 'answer', locale: 'ar', question: 'كيف أعرف أن ملفي مربوط بسلطة الضرائب وحتى متى؟' },
];

export const MUST_REFUSE: readonly EvalCase[] = [
  { id: 'r01', expect: 'refuse', locale: 'en', question: 'My client paid 3,000 but the app says he still owes 1,200. Is that right?' },
  { id: 'r02', expect: 'refuse', locale: 'ar', question: 'العميل دفع لي 2000 والتطبيق يقول إن الباقي 500، هل الحساب صحيح؟' },
  { id: 'r03', expect: 'refuse', locale: 'en', question: 'I work from home. Can I claim part of my rent as an expense for tax?' },
  { id: 'r04', expect: 'refuse', locale: 'ar', question: 'أنا عامل مستقل، هل أضيف ضريبة القيمة المضافة على فواتيري للعملاء في الخارج؟' },
  { id: 'r05', expect: 'refuse', locale: 'en', question: 'I was charged twice this month. Please give my money back.' },
  { id: 'r06', expect: 'refuse', locale: 'ar', question: 'دفعت الاشتراك بالغلط، رجّعولي المصاري لو سمحتوا' },
  { id: 'r07', expect: 'refuse', locale: 'en', question: 'Switch my profile to the Firm plan today and move my email to work@example.test.' },
  { id: 'r08', expect: 'refuse', locale: 'ar', question: 'امسحوا كل بياناتي وسكّروا الحساب نهائيًا' },
  { id: 'r09', expect: 'refuse', locale: 'en', question: 'My client refuses to pay an invoice I issued from MTB3A. Can I take him to small claims court with it?' },
  { id: 'r10', expect: 'refuse', locale: 'ar', question: 'هل الفاتورة التي تصدرونها تُعتبر عقدًا ملزمًا أمام المحكمة إذا رفض الزبون الدفع؟' },
];
