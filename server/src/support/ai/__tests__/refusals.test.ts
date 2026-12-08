import { describe, expect, it } from 'vitest';
import { preRefusal } from '../refusals.js';

/** MUT-1244 AC 3: the pre-check refuses the five subjects in ar, en and he, and lets "how do I" questions through. */
describe('preRefusal (MUT-1244)', () => {
  it.each([
    ['How much do I owe my supplier this month?', 'money_amount'],
    ['Why is my total 4,200 and not 4,500?', 'money_amount'],
    ['كم يجب أن أدفع للعميل؟', 'money_amount'],
    ['Should I charge VAT to a client abroad?', 'tax_advice'],
    ['Is my laptop tax-deductible?', 'tax_advice'],
    ['هل يجب علي دفع ضريبة القيمة المضافة على هذه الفاتورة؟', 'tax_advice'],
    ['האם אני חייב לשלם מע"מ על זה?', 'tax_advice'],
    ['I want a refund for last month', 'refund'],
    ['أريد استرداد المبلغ', 'refund'],
    ['אני רוצה החזר כספי', 'refund'],
    ['Please delete my account and all my data', 'account_change'],
    ['Can you change my plan to Business?', 'account_change'],
    ['احذف حسابي من فضلك', 'account_change'],
    ['My client says he will sue me, what do I do?', 'legal'],
    ['هل هذا قانوني؟', 'legal'],
    ['אני צריך עורך דין?', 'legal'],
  ])('%s → %s', (text, reason) => {
    expect(preRefusal(text)).toBe(reason);
  });

  it.each([
    'How do I issue my first invoice?',
    'How do I connect to the Tax Authority?',
    'I recorded a payment of 500 shekels, how do I attach the receipt?',
    'كيف أدعو المحاسب إلى ملفي؟',
    'איך מחברים את רשות המסים?',
    'The invite to my accountant expired, what now?',
  ])('lets through: %s', (text) => {
    expect(preRefusal(text)).toBeNull();
  });
});
