import { describe, expect, it } from 'vitest';
import { DESTINATIONS, NO_DESTINATION, destinationOf, destinationPath } from '../destinations';

const P = '11111111-1111-4111-8111-111111111111';

/**
 * MUT-424 (E2): which destination a portal path belongs to. MUT-657 (E-1/E-2): home takes the bare profile path and
 * is the pill's first item; Owed's overview moved to `/owed`. MUT-1202 (ADR-426): the destinations are Income and Received; the URLs stay.
 */
describe('destinationOf', () => {
  it.each([
    [`/p/${P}`, 'home'],
    [`/p/${P}/`, 'home'],
    [`/p/${P}?view=in-out`, 'home'],
    [`/p/${P}/owed`, 'income'],
    [`/p/${P}/owed?currency=USD`, 'income'],
    [`/p/${P}/receivables`, 'income'],
    [`/p/${P}/receivables?status=OPEN`, 'income'],
    [`/p/${P}/payments`, 'income'],
    [`/p/${P}/documents`, 'income'],
    [`/p/${P}/documents/issued`, 'income'],
    [`/p/${P}/documents/to-issue`, 'income'],
    [`/p/${P}/owed/invoices`, 'income'],
    [`/p/${P}/expenses`, 'expenses'],
    [`/p/${P}/expenses/groups`, 'expenses'],
    [`/p/${P}/expenses/groups/g1`, 'expenses'],
    [`/p/${P}/expenses/bills`, 'expenses'],
    [`/p/${P}/expenses/statements`, 'expenses'],
    [`/p/${P}/expenses/needs-receipt`, 'expenses'],
    [`/p/${P}/check`, 'expenses'],
    [`/p/${P}/clients`, 'customers'],
    [`/p/${P}/clients/c1?tab=documents`, 'customers'],
  ])('%s is %s', (path, destination) => {
    expect(destinationOf(path)).toBe(destination);
  });

  it.each([`/p/${P}/reports`, `/p/${P}/conversions`, `/p/${P}/firm`, `/p/${P}/firm/vat`, `/p/${P}/you`, `/p/${P}/you/account`, `/p/${P}/settings`, '/you', '/sign-in', '/', `/p/${P}/unknown`])('%s lights no destination', (path) => {
    expect(destinationOf(path)).toBeNull();
  });

  it('keeps Books, Reports, Budget, the You page, Currency exchange, Events and Ledger (✦ menu) and Firm (profile chip) as deliberate exceptions', () => {
    expect([...NO_DESTINATION].sort()).toEqual(['books', 'budget', 'business', 'cheques', 'conversions', 'events', 'firm', 'goals', 'ledger', 'matters', 'profiles', 'projects', 'quotes', 'reports', 'settings', 'suppliers', 'you']);
  });

  it('lists Home · Income · Expenses · Customers in the pill order (MUT-1430)', () => {
    expect(DESTINATIONS.map((d) => d.key)).toEqual(['home', 'income', 'expenses', 'customers']);
    expect(DESTINATIONS.map((d) => destinationPath(P, d.key))).toEqual([`/p/${P}`, `/p/${P}/owed`, `/p/${P}/expenses`, `/p/${P}/clients`]);
  });
});

describe('MUT-2073 (ADR-603): Income always opens on Documents, wherever the business issues (overrides MUT-1296 Q8)', () => {
  it('the pill sends Income to /owed, never to the invoice inbox', () => {
    expect(destinationPath(P, 'income')).toBe(`/p/${P}/owed`);
  });

  it('both Income paths light Income', () => {
    expect(destinationOf(`/p/${P}/owed/invoices`)).toBe('income');
    expect(destinationOf(`/p/${P}/owed`)).toBe('income');
  });
});
