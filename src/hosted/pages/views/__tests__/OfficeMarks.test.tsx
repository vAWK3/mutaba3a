import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, ORG_A } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { CUSTOMERS, C1, customer, payment, receivable, P1 } from '../../__tests__/fixtures';

/** MUT-1777 (AC2): the owner's Income (Owed), Payments, Customers and the customer page carry the office's mark and line. */

const OFFICE = { kind: 'office', name: 'Haddad & Khoury' } as const;
const R1 = 'b1111111-1111-4111-8111-111111111111';
const PAY1 = 'e1111111-1111-4111-8111-111111111111';
const page = (items: unknown[]) => ({ items, nextCursor: null });
const OWNER = profile({ writerOfRecord: null, isPersonalDefault: true, owned: true, type: 'PERSONAL', access: { payments: 'read-write', capture: 'read-write', expenses: 'read-write' }, income: { received: true, owed: true, customer: 'optional' } });

function portal(path: string, routes: Parameters<typeof stubApi>[0]) {
  stubApi({ 'GET /v1/me': () => ok(me([OWNER])), ...emptyProfileRoutes(), 'GET /v1/billing': () => ok({ configured: false }), ...routes });
  return renderPortal(path);
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.restoreAllMocks());

describe('the office mark on the owner’s lists (MUT-1777 AC2)', () => {
  it('Owed: a row the office wrote carries the mark; the owner’s own row does not', async () => {
    const withOffice = { ...receivable(R1, C1, P1, '500.00', 'DUE'), origin: 'ADJUSTMENT', capturedByUserId: 'staff-1', createdBy: OFFICE };
    const own = { ...receivable('b2222222-2222-4222-8222-222222222222', C1, P1, '90.00', 'DUE'), origin: 'ADJUSTMENT' };
    portal(`/p/${ORG_A}/owed`, { 'GET /v1/receivables': () => ok(page([withOffice, own])), 'GET /v1/customers': () => ok(page(CUSTOMERS)) });
    const marks = await screen.findAllByRole('img', { name: 'Added by Haddad & Khoury' });
    expect(marks).toHaveLength(1);
  });

  it('Owed: an owner’s row the office amended reads Edited by', async () => {
    const amended = { ...receivable(R1, C1, P1, '500.00', 'DUE'), origin: 'ADJUSTMENT', createdBy: OFFICE };
    portal(`/p/${ORG_A}/owed`, { 'GET /v1/receivables': () => ok(page([amended])), 'GET /v1/customers': () => ok(page(CUSTOMERS)) });
    expect(await screen.findByRole('img', { name: 'Edited by Haddad & Khoury' })).toBeInTheDocument();
  });

  it('Payments: a payment the office recorded carries the mark', async () => {
    const withOffice = { ...payment(PAY1, 'PAY-0007'), origin: 'capture', createdBy: OFFICE };
    portal(`/p/${ORG_A}/owed?view=received`, { 'GET /v1/payments': () => ok(page([withOffice])), 'GET /v1/customers': () => ok(page(CUSTOMERS)) });
    expect(await screen.findByRole('img', { name: 'Added by Haddad & Khoury' })).toBeInTheDocument();
  });

  it('Customers: a client the office added carries the mark, and its page the line', async () => {
    const added = { ...customer(C1, 'Al-Quds Bakery'), createdBy: OFFICE, updatedAt: '2026-11-04T09:00:00.000Z' };
    const { user } = portal(`/p/${ORG_A}/clients`, { 'GET /v1/customers': () => ok(page([added])), [`GET /v1/customers/${C1}`]: () => ok(added) });
    const row = (await screen.findByRole('link', { name: 'Al-Quds Bakery' })).closest('tr') as HTMLElement;
    expect(within(row).getByRole('img', { name: 'Added by Haddad & Khoury' })).toBeInTheDocument();
    await user.click(within(row).getByRole('link', { name: 'Al-Quds Bakery' }));
    expect(await screen.findByTestId('office-wrote-line')).toHaveTextContent(/Added by Haddad & Khoury · .* \d{2}:\d{2}/);
  });
});
