import { describe, expect, it } from 'vitest';
import { valuesFor, vatPeriodFor, type MessageContext } from '../variables.js';

const ctx = (over: Partial<MessageContext> = {}): MessageContext => ({
  locale: 'en',
  clientName: 'Sami Haddad',
  businessName: 'Haddad Studio',
  accountantName: 'Dana',
  officeName: null,
  vat: { kind: 'BIMONTHLY', country: 'IL', latest: null },
  timezone: 'Asia/Jerusalem',
  now: new Date('2026-11-06T09:00:00Z'),
  ...over,
});

describe('valuesFor (MUT-980)', () => {
  it('names the latest ended period and its filing day', () => {
    expect(valuesFor(ctx())).toEqual({ clientName: 'Sami Haddad', businessName: 'Haddad Studio', accountantName: 'Dana', officeName: null, vatPeriod: 'September - October', vatDueDate: '15 November' });
  });

  it('Levantine months in Arabic, Latin digits', () => {
    const v = valuesFor(ctx({ locale: 'ar' }));
    expect(v.vatPeriod).toBe('أيلول - تشرين الأول');
    expect(v.vatDueDate).toBe('15 تشرين الثاني');
    expect(valuesFor(ctx({ locale: 'ar', now: new Date('2027-01-05T09:00:00Z'), vat: { kind: 'MONTHLY', country: 'IL', latest: null } })).vatPeriod).toBe('كانون الأول 2026');
  });

  it('Hebrew months', () => {
    expect(valuesFor(ctx({ locale: 'he' })).vatPeriod).toContain('ספטמבר');
  });

  it('moves to the current period once the latest ended one is confirmed', () => {
    const confirmed = ctx({ vat: { kind: 'BIMONTHLY', country: 'IL', latest: { periodKey: '2026-B5', state: 'CONFIRMED' } } });
    expect(vatPeriodFor(confirmed.vat, '2026-11-06')?.key).toBe('2026-B6');
    expect(valuesFor(confirmed).vatPeriod).toBe('November - December');
    expect(vatPeriodFor({ ...confirmed.vat, latest: { periodKey: '2026-B5', state: 'CLIENT_DONE' } }, '2026-11-06')?.key).toBe('2026-B5');
  });

  it('a period in another year carries its year; a yearly one is the year', () => {
    expect(valuesFor(ctx({ now: new Date('2027-01-05T09:00:00Z') })).vatPeriod).toBe('November - December 2026');
    expect(valuesFor(ctx({ vat: { kind: 'YEARLY', country: 'IL', latest: null }, now: new Date('2027-02-01T09:00:00Z') })).vatPeriod).toBe('2026');
  });

  it('a client that files nothing has no period and no date (both dropped)', () => {
    const v = valuesFor(ctx({ vat: { kind: 'NONE', country: null, latest: null } }));
    expect(v.vatPeriod).toBeNull();
    expect(v.vatDueDate).toBeNull();
  });

  it('blank names are unknown', () => {
    expect(valuesFor(ctx({ clientName: '  ', officeName: '' })).clientName).toBeNull();
  });
});
