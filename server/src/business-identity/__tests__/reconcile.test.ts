import { describe, expect, it } from 'vitest';
import type { IssuerIdentityRow } from '../../repositories/ports.js';
import type { TaxIdentityRecord } from '../../tax-identity/records.js';
import { planReconcile } from '../reconcile.js';

/** MUT-1963 (ADR-554 d7, Basel D4): how one profile set up before one business identity is settled. */
const ID = '123456782';
const T = (iso: string) => new Date(iso);

const identity = (over: Partial<TaxIdentityRecord> = {}): TaxIdentityRecord => ({
  organizationId: 'p1', legalName: 'Samer Haddad', tradeName: null, businessType: 'LICENSED', incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null,
  idNumberSealed: 'sealed', idNumberDigest: 'd', idNumberLast4: '6782', fieldChanges: {}, answeredAt: null, answeredByUserId: null, laterAt: null, ownerSeenAt: null, ownerRemindedAt: null, version: 3, createdAt: T('2026-12-01'), updatedAt: T('2026-12-01'), ...over,
});
const row = (over: Partial<IssuerIdentityRow> = {}): IssuerIdentityRow => ({
  organizationId: 'p1', business: true,
  issuer: { legalName: 'Samer Haddad', dealerType: 'LICENSED', vatId: ID, address: 'Main St 1', city: 'Nazareth', country: 'IL', updatedAt: T('2026-12-05') },
  identity: identity(), address: { addressLine1: 'Main St 1', city: 'Nazareth', postalCode: null, addressCountry: 'IL' }, latest: null, ...over,
});
const none = { addressLine1: null, city: null, postalCode: null, addressCountry: null };

describe('planReconcile', () => {
  it('equal: nothing', () => {
    expect(planReconcile(row(), ID)).toEqual({ patch: {}, address: null, filled: [], toIssuer: [], toOwner: [], review: [] });
  });

  it('owner empty: filled from the issuer (the common case: set up before MUT-1406 and MUT-788)', () => {
    const plan = planReconcile(row({ identity: null, address: none }), null);
    expect(plan.filled).toEqual(['legalName', 'businessType', 'number', 'address']);
    expect(plan.patch).toEqual({ legalName: 'Samer Haddad', businessType: 'LICENSED', idNumber: ID });
    expect(plan.address).toEqual({ addressLine1: 'Main St 1', city: 'Nazareth', postalCode: null, addressCountry: 'IL' });
  });

  it('documents issued: what the latest printed wins, whichever side it is', () => {
    const latest = { issuedAt: T('2026-12-06'), printed: { legalName: 'Samer Haddad', vatId: ID, dealerType: 'LICENSED', address: 'Main St 1', city: 'Nazareth' } };
    const ownerMoved = planReconcile(row({ latest, identity: identity({ vatFileNumber: '300000007' }) }), ID);
    expect(ownerMoved.toIssuer).toEqual(['number']);
    expect(ownerMoved.patch).toEqual({ vatFileNumber: null });
    const issuerMoved = planReconcile(row({ latest, issuer: { ...row().issuer, legalName: 'Samer H.' } }), ID);
    expect(issuerMoved).toMatchObject({ toOwner: ['legalName'], patch: {} });
  });

  it('documents issued: an accountant’s change after the latest document is left for review', () => {
    const latest = { issuedAt: T('2026-12-06'), printed: { legalName: 'Samer Haddad', vatId: ID, dealerType: 'LICENSED' } };
    const plan = planReconcile(row({ latest, identity: identity({ vatFileNumber: '300000007', fieldChanges: { vatFileNumber: { at: '2026-12-07T10:00:00Z', by: 'ACCOUNTANT' } } }) }), ID);
    expect(plan).toMatchObject({ review: ['number'], toIssuer: [], patch: {} });
  });

  it('no documents: the later write wins; the address goes to the issuer', () => {
    const newer = identity({ legalName: 'Haddad Ltd', fieldChanges: { legalName: { at: '2026-12-09T00:00:00Z', by: 'OWNER' } } });
    expect(planReconcile(row({ identity: newer }), ID)).toMatchObject({ toOwner: ['legalName'], patch: {} });
    const older = identity({ legalName: 'Haddad Ltd', fieldChanges: { legalName: { at: '2026-12-02T00:00:00Z', by: 'OWNER' } } });
    expect(planReconcile(row({ identity: older }), ID)).toMatchObject({ toIssuer: ['legalName'], patch: { legalName: 'Samer Haddad' } });
    expect(planReconcile(row({ address: { ...row().address, city: 'Haifa' } }), ID)).toMatchObject({ toIssuer: ['address'], address: { city: 'Nazareth' } });
  });

  it('a partnership saved as a licensed dealer is the same type', () => {
    expect(planReconcile(row({ identity: identity({ businessType: 'PARTNERSHIP', companyNumber: '550000004', idNumberSealed: null }), issuer: { ...row().issuer, vatId: '550000004' } }), null).toIssuer).toEqual([]);
  });

  it('an issuer with no address: the owner’s address is the copy', () => {
    expect(planReconcile(row({ issuer: { ...row().issuer, address: null, city: null } }), ID)).toMatchObject({ toOwner: ['address'], address: null });
  });
});
