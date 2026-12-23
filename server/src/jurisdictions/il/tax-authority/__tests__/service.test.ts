import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../repositories/memory.js';
import { accessTokenFor, allocationAmountsQualify, allocationInvoiceId, connectionFrom, needsAllocation, newState, readState, statusOf } from '../service.js';
import { TokenBox } from '../token-box.js';
import { FakeTaxAuthority } from './fake-client.js';
import type { ComposedDocument } from '../../../../issuing/compose.js';

/** MUT-571/572 (ADR-264): the token box, the connect state, the locked refresh and the allocation rule. */
const box = new TokenBox('a-test-secret-with-at-least-32-characters');
const at = (iso: string) => new Date(iso);

describe('TokenBox', () => {
  it('seals so the stored text never holds the token, and opens it back; a changed byte opens to null', () => {
    const sealed = box.seal('access-1-secret-value');
    expect(sealed).not.toContain('access-1');
    expect(box.open(sealed)).toBe('access-1-secret-value');
    expect(box.seal('access-1-secret-value')).not.toBe(sealed);
    // flip one byte of the body (a character swap could leave the text unchanged, or touch only padding bits)
    const [version, nonce, body] = sealed.split('.');
    const bytes = Buffer.from(body!, 'base64url');
    bytes[0] = bytes[0]! ^ 0xff;
    const tampered = `${version}.${nonce}.${bytes.toString('base64url')}`;
    expect(tampered).not.toBe(sealed);
    expect(box.open(tampered)).toBeNull();
    expect(new TokenBox('another-secret-with-at-least-32-characters').open(sealed)).toBeNull();
  });
});

describe('connect state', () => {
  it('names the profile and the person for ten minutes; a changed or late one is refused', () => {
    const now = at('2026-11-22T10:00:00Z');
    const state = newState('state-secret', now, { profileId: 'p1', userId: 'u1' });
    expect(readState('state-secret', state, now)).toEqual({ profileId: 'p1', userId: 'u1', returnOrigin: null, returnTo: null, app: false });
    expect(readState('state-secret', state, at('2026-11-22T10:11:00Z'))).toBeNull();
    expect(readState('other-secret', state, now)).toBeNull();
    const [body, mac] = state.split('.');
    const forged = Buffer.from(JSON.stringify({ profileId: 'p2', userId: 'u1', expiresAt: now.getTime() + 60_000 })).toString('base64url');
    expect(readState('state-secret', `${forged}.${mac}`, now)).toBeNull();
    expect(readState('state-secret', `${body}`, now)).toBeNull();
  });

  it('carries the portal the person started from, signed with the rest', () => {
    const now = at('2026-11-22T10:00:00Z');
    const state = newState('state-secret', now, { profileId: 'p1', userId: 'u1', returnOrigin: 'http://127.0.0.1:5175' });
    expect(readState('state-secret', state, now)).toEqual({ profileId: 'p1', userId: 'u1', returnOrigin: 'http://127.0.0.1:5175', returnTo: null, app: false });
    const [, mac] = state.split('.');
    const swapped = Buffer.from(JSON.stringify({ profileId: 'p1', userId: 'u1', expiresAt: now.getTime() + 60_000, returnOrigin: 'https://evil.example' })).toString('base64url');
    expect(readState('state-secret', `${swapped}.${mac}`, now)).toBeNull();
  });

  it('MUT-2413: says the phone app started it; switching the flag on or off breaks the signature', () => {
    const now = at('2026-11-22T10:00:00Z');
    const who = { profileId: 'p1', userId: 'u1' };
    const fromApp = newState('state-secret', now, { ...who, app: true });
    expect(readState('state-secret', fromApp, now)).toEqual({ ...who, returnOrigin: null, returnTo: null, app: true });
    const portal = newState('state-secret', now, who);
    const [appBody, appMac] = fromApp.split('.');
    const [portalBody, portalMac] = portal.split('.');
    expect(readState('state-secret', `${appBody}.${portalMac}`, now)).toBeNull();
    expect(readState('state-secret', `${portalBody}.${appMac}`, now)).toBeNull();
  });
});

describe('the connection', () => {
  async function connected(client: FakeTaxAuthority, now: Date) {
    const store = new MemoryLedgerStore();
    const tokens = await client.exchangeCode('good-code');
    await store.issuing.putTaxConnection(connectionFrom({ box, client }, tokens, { organizationId: 'p1', connectedByUserId: 'u1', connectedAt: now, refreshExpiresAt: null }, now));
    return { store, deps: { store, client, box, stateSecret: 's', accountingSoftwareNumber: 987654321 } };
  }

  it('is connected until 90 days after the consent, then expired', async () => {
    const client = new FakeTaxAuthority();
    const now = at('2026-11-22T10:00:00Z');
    const { store } = await connected(client, now);
    const record = await store.issuing.getTaxConnection('p1');
    expect(statusOf(record, 'sandbox', now)).toMatchObject({ state: 'connected', until: at('2027-01-30T08:00:00Z') });
    expect(statusOf(record, 'sandbox', at('2027-01-31T00:00:00Z')).state).toBe('expired');
    expect(statusOf(record, 'production', now).state).toBe('none');
    expect(statusOf(null, 'sandbox', now).state).toBe('none');
  });

  it('AC2: two callers needing a token at once refresh once; the single-use refresh token is sent once', async () => {
    const client = new FakeTaxAuthority();
    const start = at('2026-11-22T10:00:00Z');
    const { deps } = await connected(client, start);
    const later = at('2026-11-22T10:30:00Z');
    const [a, b] = await Promise.all([accessTokenFor(deps, 'p1', later), accessTokenFor(deps, 'p1', later)]);
    expect(client.refreshesSent).toEqual(['refresh-1-secret-value']);
    expect(a).toBe('access-2-secret-value');
    expect(b).toBe('access-2-secret-value');
  });

  it('answers the stored token while it is good, and none when not connected', async () => {
    const client = new FakeTaxAuthority();
    const now = at('2026-11-22T10:00:00Z');
    const { deps } = await connected(client, now);
    expect(await accessTokenFor(deps, 'p1', now)).toBe('access-1-secret-value');
    expect(client.refreshesSent).toEqual([]);
    expect(await accessTokenFor(deps, 'p2', now)).toBeNull();
  });
});

describe('needsAllocation (MUT-572)', () => {
  const doc = (netMinor: bigint, over: Partial<Parameters<typeof needsAllocation>[0]> = {}) => ({
    docType: 'TAX_INVOICE' as const,
    currency: 'ILS',
    documentDate: '2026-11-05',
    customerTaxId: '516123452',
    composed: { netMinor, vatMinor: netMinor / 5n } as ComposedDocument,
    ...over,
  });
  it('a tax invoice at or over ₪5,000 before VAT, to a customer with a VAT number', () => {
    expect(needsAllocation(doc(500_000n))).toBe(true);
    expect(needsAllocation(doc(499_999n))).toBe(false);
    expect(needsAllocation(doc(500_000n, { customerTaxId: null }))).toBe(false);
    expect(needsAllocation(doc(500_000n, { docType: 'RECEIPT' }))).toBe(false);
    expect(needsAllocation(doc(500_000n, { docType: 'TAX_INVOICE_RECEIPT' }))).toBe(true);
    expect(needsAllocation(doc(900_000n, { documentDate: '2026-05-31' }))).toBe(false);
  });
  it('MUT-1966: allocationAmountsQualify is the type and amount half, whoever the customer is', () => {
    expect(allocationAmountsQualify(doc(500_000n, { customerTaxId: null }))).toBe(true);
    expect(allocationAmountsQualify(doc(499_999n))).toBe(false);
    expect(allocationAmountsQualify(doc(500_000n, { docType: 'RECEIPT' }))).toBe(false);
    expect(allocationAmountsQualify(doc(500_000n, { docType: 'CREDIT_NOTE' }))).toBe(false);
    expect(allocationAmountsQualify(doc(500_000n, { docType: 'TAX_INVOICE_RECEIPT' }))).toBe(true);
    expect(allocationAmountsQualify(doc(900_000n, { documentDate: '2026-05-31' }))).toBe(false);
    // Every line zero-rated (no VAT): never a number (MUT-1866).
    expect(allocationAmountsQualify(doc(900_000n, { composed: { netMinor: 900_000n, vatMinor: 0n } as ComposedDocument }))).toBe(false);
    // needsAllocation is that half plus an Israeli 9-digit number.
    expect(needsAllocation(doc(500_000n, { customerTaxId: 'DE811569869' }))).toBe(false);
    expect(needsAllocation(doc(500_000n))).toBe(allocationAmountsQualify(doc(500_000n)));
  });
  it('one request id per issue request, the same on every retry', () => {
    expect(allocationInvoiceId('p1', 'key-1')).toBe(allocationInvoiceId('p1', 'key-1'));
    expect(allocationInvoiceId('p1', 'key-1')).not.toBe(allocationInvoiceId('p1', 'key-2'));
    expect(allocationInvoiceId('p1', 'key-1').length).toBeLessThanOrEqual(50);
  });
});
