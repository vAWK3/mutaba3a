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
    [`/p/${P}/payments`, 'received'],
    [`/p/${P}/conversions`, 'received'],
    [`/p/${P}/expenses`, 'spent'],
    [`/p/${P}/expenses/groups`, 'spent'],
    [`/p/${P}/expenses/groups/g1`, 'spent'],
    [`/p/${P}/clients`, 'clients'],
    [`/p/${P}/clients/c1?tab=documents`, 'clients'],
    [`/p/${P}/documents`, 'clients'],
    [`/p/${P}/firm`, 'firm'],
  ])('%s is %s', (path, destination) => {
    expect(destinationOf(path)).toBe(destination);
  });

  it.each([`/p/${P}/reports`, `/p/${P}/you`, `/p/${P}/you/account`, '/you', '/sign-in', '/', `/p/${P}/unknown`])('%s lights no destination', (path) => {
    expect(destinationOf(path)).toBeNull();
  });

  it('keeps Reports and the You page as deliberate exceptions (R2: Reports opens from its own icon)', () => {
    expect([...NO_DESTINATION].sort()).toEqual(['reports', 'you']);
  });

  it('lists home first, then the four destinations, in the pill order', () => {
    expect(DESTINATIONS.map((d) => d.key)).toEqual(['home', 'income', 'received', 'spent', 'clients', 'firm']);
    expect(DESTINATIONS.map((d) => destinationPath(P, d.key))).toEqual([`/p/${P}`, `/p/${P}/owed`, `/p/${P}/payments`, `/p/${P}/expenses`, `/p/${P}/clients`, `/p/${P}/firm`]);
  });
});

describe('MUT-1296 (Q8): Income opens on Invoices while the profile issues elsewhere and the inbox serves it (P12)', () => {
  it('incomeFirst sends Income to /owed/invoices; the other destinations and Income without it are unchanged', () => {
    expect(destinationPath(P, 'income', { incomeFirst: true })).toBe(`/p/${P}/owed/invoices`);
    expect(destinationPath(P, 'income', { incomeFirst: false })).toBe(`/p/${P}/owed`);
    expect(destinationPath(P, 'received', { incomeFirst: true })).toBe(`/p/${P}/payments`);
  });

  it('both Income paths light Income', () => {
    expect(destinationOf(`/p/${P}/owed/invoices`)).toBe('income');
    expect(destinationOf(`/p/${P}/owed`)).toBe('income');
  });
});
