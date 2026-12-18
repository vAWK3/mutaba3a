import { describe, expect, it } from 'vitest';
import { linkToken } from '../../links/token.js';
import { statementLinkToken } from '../../statements/links.js';
import { acceptName, daysToAcceptBucket, quoteContentHash, quoteLinkState, uaFamilyOf } from '../quote-accept.js';

/** MUT-2010 (ADR-655): the pure rules of a quote's link and its acceptance. */
const facts = (status: 'OPEN' | 'PARTLY_CONVERTED' | 'CONVERTED' | 'EXPIRED' | 'CANCELLED', validUntil = '2026-12-06') => ({ status, validUntil });

describe('quoteLinkState', () => {
  it.each([
    ['open', facts('OPEN'), false, '2026-11-06'],
    ['accepted', facts('OPEN'), true, '2026-11-06'],
    ['expired', facts('EXPIRED'), false, '2026-12-07'],
    ['accepted', facts('EXPIRED'), true, '2026-12-07'],
    ['closed', facts('PARTLY_CONVERTED'), false, '2026-11-06'],
    ['accepted', facts('PARTLY_CONVERTED'), true, '2026-11-06'],
    ['gone', facts('CANCELLED'), true, '2026-11-06'],
    ['gone', facts('CONVERTED'), true, '2026-11-06'],
    ['expired', facts('EXPIRED'), false, '2027-01-05'],
    ['gone', facts('EXPIRED'), true, '2027-01-06'],
  ] as const)('%s for %o accepted=%s on %s', (expected, f, accepted, today) => {
    expect(quoteLinkState(f, accepted, today)).toBe(expected);
  });
});

describe('the rest', () => {
  it('trims and bounds the typed name', () => {
    expect(acceptName('  Rana   Khoury ')).toBe('Rana Khoury');
    expect(acceptName('R')).toBeNull();
    expect(acceptName('x'.repeat(81))).toBeNull();
    expect(acceptName('x'.repeat(80))).toHaveLength(80);
  });

  it('hashes the same issued content the same, and any change differently', () => {
    const quote = { number: 1, currency: 'ILS', validUntil: '2026-12-06', documentDate: '2026-11-06', netMinor: 400000n, vatMinor: 72000n, grossMinor: 472000n, discountMinor: 0n, lines: [{ index: 0, description: 'Website', kind: 'SERVICE', quantityMilli: 1000n, unitPriceMinor: 400000n, discountMinor: 0n, netMinor: 400000n, pricesIncludeVat: false, vatRateBasisPoints: 1800, vatMinor: 72000n }] };
    expect(quoteContentHash(quote)).toBe(quoteContentHash({ ...quote }));
    expect(quoteContentHash(quote)).toMatch(/^[0-9a-f]{64}$/);
    expect(quoteContentHash({ ...quote, validUntil: '2026-12-07' })).not.toBe(quoteContentHash(quote));
  });

  it('keeps only a coarse browser family', () => {
    expect(uaFamilyOf('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36')).toBe('chrome-android');
    expect(uaFamilyOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('edge-windows');
    expect(uaFamilyOf(undefined)).toBe('other');
  });

  it('buckets the days to accept', () => {
    expect(daysToAcceptBucket('2026-11-06', '2026-11-06')).toBe('same_day');
    expect(daysToAcceptBucket('2026-11-06', '2026-11-09')).toBe('two_to_three');
    expect(daysToAcceptBucket('2026-11-06', '2026-12-20')).toBe('over_thirty');
  });

  it('statement links keep their token after the shared helper (no link turns off)', () => {
    expect(statementLinkToken('pepper', 'id-1')).toBe(linkToken('pepper', 'statement-link', 'id-1'));
    expect(linkToken('pepper', 'quote-link', 'id-1')).not.toBe(statementLinkToken('pepper', 'id-1'));
  });
});
