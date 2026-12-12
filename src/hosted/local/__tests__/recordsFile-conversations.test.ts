import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { HOSTED_EXPORT_ORIGIN, recordsFileChunks, type ExportedConversation } from '../../../../server/src/records-file/codec.js';
import { profileExportPages } from '../../../../server/src/records-file/export.js';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { readBytes } from '../blobStore';
import { exportHostedRecords } from '../hostedExport';
import { decodeRecordsArchive } from '../recordsArchive';
import { decodeRecordsFileWithOrigin, encodeRecordsFile } from '../recordsFile';
import { LOCAL_FORMAT_VERSION } from '../migrations/index.js';

/**
 * MUT-1732: Your data carries the account's conversations with its accountants beside `maps`. The records part is
 * unchanged, so a file with them restores as before, and an older file without them still restores.
 */
const AT = new Date('2026-12-01T08:00:00.000Z');
const TALK: ExportedConversation = { profileId: 'p-1', accountantName: 'Hadi Khatib', messages: [{ from: 'accountant', mine: false, authorName: 'Hadi Khatib', body: 'Please send March.', createdAt: AT.toISOString() }] };

async function serverFile(conversations: ExportedConversation[] | null) {
  const store = new MemoryLedgerStore();
  const { user } = await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: null, locale: 'en', personal: { name: 'Personal', slug: 'p', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
  const membership = (await store.memberships.listByUser(user.id))[0]!;
  const organization = (await store.organizations.getById(membership.organizationId))!;
  await store.customers.create({ organizationId: organization.id, name: 'Client', email: null, phone: null, notes: null }, AT);
  let text = '';
  const chunks = recordsFileChunks({ formatVersion: LOCAL_FORMAT_VERSION, savedAt: AT, origin: HOSTED_EXPORT_ORIGIN }, profileExportPages(store, { person: user, organization, membership }), conversations ? async () => conversations : undefined);
  for await (const chunk of chunks) text += chunk;
  return { text, profileId: organization.id };
}

describe('conversations in the records file (MUT-1732)', () => {
  it('the server file carries them beside maps; the local decode keeps the snapshot and reads them apart', async () => {
    const { text } = await serverFile([TALK]);
    const parsed = JSON.parse(text);
    expect(parsed.conversations).toEqual([TALK]);
    const decoded = decodeRecordsFileWithOrigin(text);
    expect(decoded.fromAccount).toBe(true);
    expect(decoded.conversations).toEqual([TALK]);
    expect(decoded.snapshot.maps.custs.size).toBe(1);
  });

  it('an older file (no conversations) decodes as before, with none', async () => {
    const { text } = await serverFile(null);
    expect(JSON.parse(text).conversations).toBeUndefined();
    const decoded = decodeRecordsFileWithOrigin(text);
    expect(decoded.conversations).toEqual([]);
    expect(decoded.snapshot.maps.custs.size).toBe(1);
    const again = encodeRecordsFile({ ...decoded.snapshot, stateVersion: 0 });
    expect(JSON.parse(again).conversations).toBeUndefined();
  });

  it('the signed-in Download keeps them in records.json, and the zip still restores', async () => {
    const { text, profileId } = await serverFile([TALK]);
    const result = await exportHostedRecords({
      profileIds: [profileId],
      transport: { records: async () => new Response(text), receipt: async () => new Response(new Uint8Array()) },
      now: () => AT,
    });
    const zip = await JSZip.loadAsync(await readBytes(result.blob));
    expect(JSON.parse(await zip.file('records.json')!.async('string')).conversations).toEqual([TALK]);
    const restored = await decodeRecordsArchive(result.blob);
    expect(restored.snapshot.maps.custs.size).toBe(1);
  });
});
