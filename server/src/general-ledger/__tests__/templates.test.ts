import { describe, expect, it } from 'vitest';
import { SYSTEM_ROLES } from '../records.js';
import { DRAWINGS_CODE, keepsDrawings, templateFor } from '../templates.js';

/** MUT-1280 AC 2: a golden test per dealer type's chart. A code never changes once shipped; a version only adds. */
const COMMON = [
  '1100', '1200', '1250', '1300', '1350', '1400', '1450', '2100', '2150', '2200', '2900', '3800', '3900', '4000', '4050', '4100', '4900',
  '5000', '5100', '5200', '5300', '5310', '5320', '5330', '5340', '5350', '5360', '5370', '5380', '5390', '5400', '5410', '5500', '5600', '5700', '5800', '5900',
];
const GOLDEN = { LICENSED: ['3100', '3200'], EXEMPT: ['3100', '3200'], COMPANY: ['2300', '2400', '3100', '3200', '5950'], NONPROFIT: ['3100', '4200', '4300'] } as const;
const ROLE_CODES: Record<(typeof SYSTEM_ROLES)[number], string> = {
  CUSTOMERS_CONTROL: '1300', SUPPLIERS_CONTROL: '2100', VAT_OUTPUT: '2200', VAT_INPUT: '1400', CASH: '1100', BANK_DEFAULT: '1200', CARD_CLEARING_DEFAULT: '1250',
  CHEQUES_IN_HAND: '1350', CHEQUES_ISSUED: '2150', WITHHOLDING_RECEIVABLE: '1450', INCOME_DEFAULT: '4000', INCOME_EXEMPT: '4100', EXPENSE_UNCATEGORISED: '5000',
  BAD_DEBTS: '5700', FX_DIFFERENCE: '5800', ROUNDING: '5900', RETAINED_EARNINGS: '3800', OPENING_BALANCES: '3900', SUSPENSE: '2900',
};

describe.each(Object.entries(GOLDEN))('the %s chart', (dealerType, extras) => {
  const chart = templateFor(dealerType as keyof typeof GOLDEN);

  it('has its codes, each once', () => {
    expect(chart.map((a) => a.code)).toEqual([...COMMON, ...extras].sort());
  });

  it('carries every system role exactly once, on the same codes as every other chart', () => {
    expect(SYSTEM_ROLES).toHaveLength(19);
    for (const role of SYSTEM_ROLES) expect(chart.filter((a) => a.systemRole === role).map((a) => a.code), role).toEqual([ROLE_CODES[role]]);
  });

  it('names every account in three languages, with a type and a form 6111 line', () => {
    for (const a of chart) {
      expect([a.nameAr, a.nameEn, a.nameHe].every((n) => n.trim().length > 0 && n.length <= 120), a.code).toBe(true);
      expect(a.form6111Code, a.code).toMatch(/^\d{4}$/);
      expect(a.type, a.code).toBe({ 1: 'ASSET', 2: 'LIABILITY', 3: 'EQUITY', 4: 'INCOME', 5: 'EXPENSE' }[a.code[0] as '1']);
    }
  });

  it('has owner’s drawings when its owner is a sole trader, and only then (MUT-2531)', () => {
    const drawings = chart.filter((a) => a.code === DRAWINGS_CODE && a.nameEn === 'Owner’s drawings');
    expect(drawings.map((a) => a.type)).toEqual(keepsDrawings(dealerType) ? ['EQUITY'] : []);
  });

  it('keeps manual entries off the control accounts', () => {
    const closed = chart.filter((a) => !a.allowManual).map((a) => a.systemRole).sort();
    expect(closed).toEqual(['CHEQUES_IN_HAND', 'CHEQUES_ISSUED', 'CUSTOMERS_CONTROL', 'OPENING_BALANCES', 'RETAINED_EARNINGS', 'SUPPLIERS_CONTROL', 'VAT_INPUT', 'VAT_OUTPUT']);
  });
});
