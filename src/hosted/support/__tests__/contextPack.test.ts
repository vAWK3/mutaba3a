import { describe, expect, it } from 'vitest';
import { buildContextPack, routePatternOf, screenOf } from '../contextPack';
import { recentRequestIds, recordRequestId, resetRequestIdsForTests } from '../requestIds';

const P = '22222222-2222-4222-8222-222222222222';
const R = '33333333-3333-4333-8333-333333333333';

describe('the route pattern (MUT-1384 AC5): never an id or a query', () => {
  it.each([
    [`/p/${P}`, '/p/$profileId'],
    [`/p/${P}/`, '/p/$profileId'],
    [`/p/${P}/expenses`, '/p/$profileId/expenses'],
    [`/p/${P}/expenses/receipts/${R}`, '/p/$profileId/expenses/receipts/$id'],
    [`/p/${P}/expenses?q=rent#x`, '/p/$profileId/expenses'],
    ['/client-books/abc123def456', '/client-books/$id'],
    ['/you/help', '/you/help'],
    ['/messages/42', '/messages/$id'],
  ])('%s → %s', (path, pattern) => expect(routePatternOf(path)).toBe(pattern));
});

describe('the screen key', () => {
  it.each([
    [`/p/${P}`, 'home'],
    [`/p/${P}/expenses/receipts/${R}`, 'expenses'],
    [`/p/${P}/owed`, 'owed'],
    [`/p/${P}/you/help`, 'you'],
    ['/you/help', 'you'],
    ['/client-books', 'client-books'],
  ])('%s → %s', (path, screen) => expect(screenOf(path)).toBe(screen));
});

describe('the context pack', () => {
  const base = { appVersion: '0.12.1', pathname: `/p/${P}/expenses`, requestIds: [], lastErrorId: null };

  it('is web, the version, the pattern and the screen; nothing empty is sent', () => {
    expect(buildContextPack(base)).toEqual({ platform: 'web', appVersion: '0.12.1', route: '/p/$profileId/expenses', screen: 'expenses' });
  });

  it('carries at most five request ids, newest last, the error and the guide', () => {
    const pack = buildContextPack({ ...base, requestIds: ['a', 'b', 'c', 'd', 'e', 'f'], lastErrorId: 'sentry-1', guideId: 'tax-authority' });
    expect(pack.lastRequestIds).toEqual(['b', 'c', 'd', 'e', 'f']);
    expect(pack.lastErrorId).toBe('sentry-1');
    expect(pack.guideId).toBe('tax-authority');
  });

  it('puts the failed request first in line when the error door names it', () => {
    const pack = buildContextPack({ ...base, requestIds: ['a', 'b'], errorRequestId: 'req-9' });
    expect(pack.lastRequestIds).toEqual(['a', 'b', 'req-9']);
    expect(buildContextPack({ ...base, requestIds: ['req-9', 'b'], errorRequestId: 'req-9' }).lastRequestIds).toEqual(['b', 'req-9']);
  });
});

describe('the request-id ring', () => {
  it('keeps the last five, skipping repeats and blanks', () => {
    resetRequestIdsForTests();
    for (const id of ['1', '2', '2', '', '3', '4', '5', '6']) recordRequestId(id);
    recordRequestId(null);
    expect(recentRequestIds()).toEqual(['2', '3', '4', '5', '6']);
  });
});
