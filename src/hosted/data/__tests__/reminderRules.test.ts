import { describe, expect, it } from 'vitest';
import { composeReminder, firstNameOf, hideRemindCard, lateCurrencies, mailtoUrl, nextWeekStartOf, recordedIds, remindCardState, remindedMark, remindersOn, sumDecimals, unhideRemindCard, weekStartOf, whatsappUrl } from '../reminderRules';

const items = [
  { receivableId: 'a', documentType: 'TAX_INVOICE', documentNumber: '1042', dueDate: '2026-12-01', daysLate: 17, outstanding: '100.50' },
  { receivableId: 'b', documentType: null, documentNumber: null, dueDate: '2026-12-10', daysLate: 8, outstanding: '20.00' },
];

describe('reminder rules (MUT-2212)', () => {
  it('reads the flag from features', () => {
    expect(remindersOn(['customer_reminders'])).toBe(true);
    expect(remindersOn(['quotes'])).toBe(false);
    expect(remindersOn(undefined)).toBe(false);
  });

  it('sums decimal strings without floats', () => {
    expect(sumDecimals(['100.50', '20.00', '0.05'])).toBe('120.55');
    expect(sumDecimals(['0.10', '0.20'])).toBe('0.30');
    expect(sumDecimals([])).toBe('0.00');
  });

  it('marks today, days ago, and nothing when never reminded', () => {
    const now = new Date(2026, 11, 18, 12);
    expect(remindedMark(null, now)).toBeNull();
    expect(remindedMark(new Date(2026, 11, 18, 8).toISOString(), now)).toEqual({ kind: 'today' });
    expect(remindedMark(new Date(2026, 11, 15, 8).toISOString(), now)).toEqual({ kind: 'ago', days: 3 });
  });

  it('composes the message per language with every ticked item and a total', () => {
    const facts = { customerName: 'Rami Haddad', business: 'Studio', currency: 'ILS' as const, items, statementUrl: 'https://x.test/s#t' };
    const en = composeReminder({ ...facts, language: 'en' });
    expect(en).toContain('Hello Rami,');
    expect(en).toContain('Tax invoice 1042');
    expect(en).toContain('Total:');
    expect(en).toContain('Statement: https://x.test/s#t');
    expect(composeReminder({ ...facts, language: 'ar' })).toContain('مرحبًا Rami،');
    expect(composeReminder({ ...facts, language: 'he' })).toContain('שלום Rami,');
  });

  it('swaps the statement line for View and pay when the link carries ways to pay (MUT-2275)', () => {
    const facts = { customerName: 'Rami', business: 'Studio', currency: 'ILS' as const, items, statementUrl: 'https://x.test/s#t', hasPayMethods: true };
    expect(composeReminder({ ...facts, language: 'en' })).toContain('View and pay: https://x.test/s#t');
    expect(composeReminder({ ...facts, language: 'ar' })).toContain('للاطلاع والدفع: https://x.test/s#t');
    expect(composeReminder({ ...facts, language: 'he' })).toContain('לצפייה ולתשלום: https://x.test/s#t');
    expect(composeReminder({ ...facts, hasPayMethods: false, language: 'en' })).toContain('Statement: ');
  });

  it('lists only the ticked items and drops the total for one', () => {
    const text = composeReminder({ language: 'en', customerName: 'A', business: 'B', currency: 'ILS', items, ticked: new Set(['a']), statementUrl: 'u' });
    expect(text).toContain('1042');
    expect(text).not.toContain('Total');
    expect(text).not.toContain('Open amount');
  });

  it('records the ticked ids only when some were unticked', () => {
    expect(recordedIds(items, new Set(['a', 'b']))).toBeUndefined();
    expect(recordedIds(items, new Set(['b']))).toEqual(['b']);
  });

  it('builds wa.me and mailto only with a contact', () => {
    expect(whatsappUrl(null, 'x')).toBeNull();
    expect(whatsappUrl('972501234567', 'a b')).toBe('https://wa.me/972501234567?text=a%20b');
    expect(mailtoUrl(null, 's', 'b')).toBeNull();
    expect(mailtoUrl('a@b.c', 'S 1', 'B\n2')).toBe('mailto:a@b.c?subject=S%201&body=B%0A2');
  });

  it('takes the first word as the greeting name', () => {
    expect(firstNameOf('  Rami  Haddad ')).toBe('Rami');
  });

  it('finds the currencies a customer is late in', () => {
    expect(lateCurrencies([{ currency: 'ILS', overdue: '0.00' }, { currency: 'USD', overdue: '12.00' }, { currency: 'EUR', overdue: '100.00' }])).toEqual(['USD', 'EUR']);
  });
});

describe('Home weekly card (MUT-2212)', () => {
  it('starts weeks on Sunday', () => {
    expect(weekStartOf('2026-12-20')).toBe('2026-12-20'); // a Sunday
    expect(weekStartOf('2026-12-23')).toBe('2026-12-20');
    expect(nextWeekStartOf('2026-12-23')).toBe('2026-12-27');
  });

  it('shows from the first Sunday open through the week, not when first opened mid-week', () => {
    const sunday = remindCardState('2026-12-20', {});
    expect(sunday.visible).toBe(true);
    expect(sunday.record.shownWeek).toBe('2026-12-20');
    expect(remindCardState('2026-12-23', sunday.record).visible).toBe(true);
    expect(remindCardState('2026-12-23', {}).visible).toBe(false);
    expect(remindCardState('2026-12-27', sunday.record).visible).toBe(true);
  });

  it('hides until next Sunday, and Undo brings it back', () => {
    const shown = remindCardState('2026-12-20', {}).record;
    const hidden = hideRemindCard('2026-12-22', shown);
    expect(hidden.hiddenUntil).toBe('2026-12-27');
    expect(remindCardState('2026-12-24', hidden).visible).toBe(false);
    expect(remindCardState('2026-12-27', hidden).visible).toBe(true);
    expect(remindCardState('2026-12-24', unhideRemindCard(hidden)).visible).toBe(true);
  });
});
