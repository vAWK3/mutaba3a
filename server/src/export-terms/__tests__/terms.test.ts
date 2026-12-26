import { describe, expect, it } from 'vitest';
import { EXPORT_LANGS, EXPORT_TERMS, STATEMENT_MOVEMENT_TERM } from '../terms.js';

/** MUT-1206 (ADR-426 amendment): the accounting words every official export prints, pinned in all three languages. */
const PINNED = {
  en: {
    revenue: 'Revenue',
    accountsReceivable: 'Accounts receivable',
    cashReceipts: 'Cash receipts',
    receiptReversed: 'Receipt reversed',
    expenses: 'Expenses',
    settled: 'Settled',
    billedAmount: 'Billed amount',
    currencyExchange: 'Currency exchange',
    fxGainLoss: 'FX gain/loss',
    refund: 'Refund',
    creditNote: 'Credit note',
  },
  ar: {
    revenue: 'الإيرادات',
    accountsReceivable: 'الذمم المدينة',
    cashReceipts: 'المقبوضات',
    receiptReversed: 'مقبوض معكوس',
    expenses: 'المصروفات',
    settled: 'مسدّد',
    billedAmount: 'المبلغ المفوتَر',
    currencyExchange: 'صرف العملات',
    fxGainLoss: 'أرباح وخسائر فروق العملة',
    refund: 'استرداد',
    creditNote: 'إشعار دائن',
  },
  he: {
    revenue: 'הכנסות',
    accountsReceivable: 'חייבים',
    cashReceipts: 'תקבולים',
    receiptReversed: 'תקבול מבוטל',
    expenses: 'הוצאות',
    settled: 'מסולק',
    billedAmount: 'סכום החיוב',
    currencyExchange: 'החלפת מטבע',
    fxGainLoss: 'הפרשי שער',
    refund: 'החזר',
    creditNote: 'זיכוי',
  },
} as const;

describe('EXPORT_TERMS', () => {
  it.each(['en', 'ar', 'he'] as const)('pins every term in %s', (lang) => {
    expect(EXPORT_TERMS[lang]).toEqual(PINNED[lang]);
  });

  it('has the same keys in every language and no empty word', () => {
    expect(EXPORT_LANGS).toEqual(['en', 'ar', 'he']);
    const keys = Object.keys(EXPORT_TERMS.en).sort();
    for (const lang of EXPORT_LANGS) {
      expect(Object.keys(EXPORT_TERMS[lang]).sort()).toEqual(keys);
      for (const word of Object.values(EXPORT_TERMS[lang])) expect(word.trim()).not.toBe('');
    }
  });

  it('maps each statement movement kind to one term', () => {
    expect(STATEMENT_MOVEMENT_TERM).toEqual({
      CHARGE: 'accountsReceivable',
      PAYMENT: 'cashReceipts',
      PAYMENT_REVERSAL: 'receiptReversed',
      REFUND: 'refund',
      CREDIT: 'creditNote',
    });
  });
});
