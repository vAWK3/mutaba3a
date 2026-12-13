import { describe, expect, it } from 'vitest';
import { MemoryDocumentNotes } from '../memory-document-notes.js';
import { MemoryLedgerStore } from '../memory.js';
import { describeLedgerStoreDocumentNotesContract } from './store-contract-document-notes.js';

describeLedgerStoreDocumentNotesContract('Memory', async () => new MemoryLedgerStore());

describe('MemoryDocumentNotes upkeep (MUT-1599)', () => {
  it('the account purge keeps the note without its author; the retention sweep drops it with its document', async () => {
    const rows = new MemoryDocumentNotes(async () => undefined);
    const doc = '22222222-2222-4222-8222-222222222222';
    await rows.add('o', doc, { body: 'kept', requestKey: 'key-c-0001' }, { userId: 'u', requestId: null }, new Date());
    rows.forgetPerson('u');
    expect((await rows.list('o', doc))[0]).toMatchObject({ body: 'kept', createdByUserId: null });
    expect(rows.dropDocument(doc)).toBe(1);
    expect(await rows.list('o', doc)).toEqual([]);
  });
});
