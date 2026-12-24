import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../prisma.js';

/** MUT-1843 (ADR-755): the DOCS value stands alone in its migration, and Postgres keeps no events for it. */
const SQL = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../prisma/migrations/20261224160000_mut1843_docs_provider/migration.sql'), 'utf8');
const url = process.env.MUTABA3A_TEST_DATABASE_URL;

describe('MUT-1843 migration', () => {
  it('only adds the enum value, and can run again', () => {
    expect(SQL.split('\n').filter((l) => l.trim() && !l.startsWith('--'))).toEqual([`ALTER TYPE "IntegrationProvider" ADD VALUE IF NOT EXISTS 'DOCS';`]);
  });
});

describe.skipIf(!url)('DOCS on Postgres (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
  const store = url ? PrismaLedgerStore.connect(url) : null;
  afterAll(() => store?.disconnect());

  it('connects, disconnects without ending another app’s grants, and records no event', async () => {
    const at = new Date('2026-12-24T10:00:00Z');
    const org = await store!.organizations.create({ name: 'Firm', slug: `docs-${randomUUID().slice(0, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const connect = (provider: 'DOCS' | 'MTHOOL', externalTenantId: string) => store!.integrations.connect({ organizationId: org.id, provider, externalTenantId, displayName: provider, connectedByApiKeyId: null, at });
    const docs = await connect('DOCS', org.id);
    const mthool = await connect('MTHOOL', randomUUID());
    await store!.entitlements.observe({ organizationId: org.id, digest: randomUUID(), at });
    const events = async (provider: 'DOCS' | 'MTHOOL', id: string) => (await store!.partnerEvents.feed(provider, { afterSeq: 0, limit: 100_000, at })).filter((e) => e.integrationId === id);
    expect(await events('MTHOOL', mthool.id)).toHaveLength(1);
    expect(await events('DOCS', docs.id)).toEqual([]);
    expect((await store!.integrations.disconnect(docs.id, at))?.status).toBe('DISCONNECTED');
    expect((await store!.integrations.findByOrganizationAndProvider(org.id, 'MTHOOL'))?.status).toBe('CONNECTED');
  });
});
