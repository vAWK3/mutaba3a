import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import type { IssuerDetailsInput } from '../../repositories/ports.js';
import { PrismaLedgerStore } from '../../repositories/prisma.js';
import { setDocumentTypeSwitch, SwitchScriptError } from '../document-type-switch.js';

/**
 * MUT-2143 (ADR-639), Basel 2026-12-18: the operator's Document types switch by profile name. Read only by default,
 * writes one profile with --yes, audited, refuses an unknown or ambiguous name.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const unique = () => Math.random().toString(36).slice(2, 10);

const ISSUER: IssuerDetailsInput = {
  legalName: 'Farm Ltd', vatId: '123456782', vatIdScheme: 'IL_TAX_ID', country: 'IL', dealerType: 'LICENSED', address: null, city: null, phone: null, email: null, website: null,
  pricesIncludeVat: false, ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'ar', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true,
  defaultDocumentsPreference: 'ON_PAYMENT', offerSendAfterIssue: false, accent: null, signLine: false, signerName: null,
};

if (!url) {
  describe.skip('document-type-switch (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const db = new PrismaClient({ datasources: { db: { url } } });
  const store = PrismaLedgerStore.connect(url);
  afterAll(async () => {
    await db.$disconnect();
    await store.disconnect();
  });
  const at = new Date('2026-12-18T08:00:00Z');

  async function profile(name: string, withDetails = true) {
    const org = await store.organizations.create({ name, slug: `sw-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    if (withDetails) await store.issuing.putIssuer(org.id, ISSUER, null, at);
    return org;
  }

  it('reads without --yes, writes true with --yes and an audit row, and --clear returns it to the reading', async () => {
    const name = `Switch Farm ${unique()}`;
    const org = await profile(name);
    const read = await setDocumentTypeSwitch(db, { name, type: 'DELIVERY_NOTE', value: true }, at);
    expect(read.written).toBeNull();
    expect(read.matches).toEqual([{ id: org.id, name, hasIssuerDetails: true, switches: {} }]);

    const done = await setDocumentTypeSwitch(db, { name: name.toUpperCase(), type: 'DELIVERY_NOTE', value: true, yes: true }, at);
    expect(done.written).toEqual({ organizationId: org.id, switches: { DELIVERY_NOTE: true } });
    expect(await store.issuing.documentTypeSwitches(org.id)).toEqual({ DELIVERY_NOTE: true });
    const audit = await db.auditEvent.findFirst({ where: { organizationId: org.id, action: 'issuing.document_types_changed' } });
    expect(audit).toMatchObject({ actorType: 'ADMIN', entityType: 'issuer_details' });

    await setDocumentTypeSwitch(db, { organizationId: org.id, type: 'DELIVERY_NOTE', value: null, yes: true }, at);
    expect(await store.issuing.documentTypeSwitches(org.id)).toEqual({});
  });

  it('writes nothing for no match, two matches, an unknown type or a profile without issuer details', async () => {
    const name = `Twin ${unique()}`;
    await profile(name);
    await profile(name);
    await expect(setDocumentTypeSwitch(db, { name, type: 'DELIVERY_NOTE', value: true, yes: true }, at)).rejects.toThrow(/more than one/);
    await expect(setDocumentTypeSwitch(db, { name: `Nobody ${unique()}`, type: 'DELIVERY_NOTE', value: true, yes: true }, at)).rejects.toThrow(/no profile/);
    const bare = await profile(`Bare ${unique()}`, false);
    await expect(setDocumentTypeSwitch(db, { organizationId: bare.id, type: 'DELIVERY_NOTE', value: true, yes: true }, at)).rejects.toBeInstanceOf(SwitchScriptError);
    await expect(setDocumentTypeSwitch(db, { organizationId: bare.id, type: 'QUOTE', value: true, yes: true }, at)).rejects.toThrow(/--type is one of/);
    await expect(setDocumentTypeSwitch(db, {}, at)).rejects.toThrow(/--name/);
  });
}
