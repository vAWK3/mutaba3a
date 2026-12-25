import { describe, expect, it } from 'vitest';
import type { EventPushInput } from '../../push/event-push.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { sendReceiptsReady } from '../receipts-ready.js';

/** MUT-2606: what the phone receives when a read ends: the business, and the receipt when it stands alone. */
const USER = '00000000-0000-4000-8000-0000000000b1';
const AT = new Date('2026-11-10T09:00:00Z');

async function harness() {
  const store = new MemoryLedgerStore();
  const org = (await store.organizations.create({ name: 'Firm', slug: 'ready', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
  const sent: EventPushInput[] = [];
  const eventPush = { send: async (_user: string, _kind: string, input: EventPushInput) => (sent.push(input), { status: 'sent' as const }) };
  const receipt = async (uploadBatchId: string | null = null) =>
    (await store.expenseReceipts.create({ organizationId: org, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-10', uploadedByUserId: USER, requestId: null, uploadBatchId }, AT)).id;
  const ready = (receiptId: string) => sendReceiptsReady({ store, eventPush }, { receiptId, organizationId: org, uploaderUserId: USER }, AT);
  return { org, sent, receipt, ready };
}

describe('the "Receipts read" push (MUT-2606)', () => {
  it('names the profile and the receipt', async () => {
    const h = await harness();
    const id = await h.receipt();
    await h.ready(id);
    expect(h.sent).toEqual([{ eventKey: id, data: { screen: 'receipts', profileId: h.org, receiptId: id } }]);
  });

  it('names no receipt when several of its batch wait, so the tap opens the list', async () => {
    const h = await harness();
    const batch = '00000000-0000-4000-8000-0000000026a6';
    const id = await h.receipt(batch);
    await h.receipt(batch);
    await h.ready(id);
    expect(h.sent[0]!.data).toEqual({ screen: 'receipts', profileId: h.org });
  });
});
