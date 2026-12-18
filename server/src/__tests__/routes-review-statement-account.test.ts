import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { cardStatement } from '../bank-statements/__tests__/fixtures.js';
import type { StatementWindow } from '../bank-statements/types.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/** MUT-2090 (epic MUT-2085): a statement in To review names its linked card or bank account (kind, name, last four digits), or nothing. */

const PDF = (tag: string) => new TextEncoder().encode(`%PDF-1.4\n% statement ${tag}\n%%EOF`);

class FixedOcr implements OcrClient {
  constructor(public lines: StatementWindow['lines']) {}
  async read(): Promise<OcrResult> {
    return { engine: 'pdf-text', lines: [...this.lines], pages: 2, pageTotal: 2 };
  }
}

const cardWithoutDigits = () => cardStatement().lines.map((l) => (l.text.includes('המסתיים בספרות') ? { ...l, text: 'כרטיס אשראי' } : l));

async function setup() {
  const dispatcher = new InlineDispatcher();
  const h: AccountantHarness = issuingHarness({
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr: new FixedOcr(cardWithoutDigits()), dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
    reviewInbox: true,
  });
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  const add = async (body: Record<string, unknown>) => {
    const res = await h.app.request('/v1/payment-accounts', json(body, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string };
  };
  const upload = (tag: string, accountId?: string) =>
    h.app.request(`/v1/bank-statements/reads${accountId ? `?paymentAccountId=${accountId}` : ''}`, { method: 'POST', headers: { ...on, 'content-type': 'application/pdf' }, body: PDF(tag) });
  const statements = async () => {
    const items = ((await read(await h.app.request('/v1/review', { headers: on }))).items ?? []) as Array<{ kind: string; account?: unknown }>;
    return items.filter((i) => i.kind === 'STATEMENT');
  };
  return { h, add, upload, dispatcher, statements };
}

describe('To review: a statement names its account (MUT-2090)', () => {
  it('carries the linked card: kind, its name and the last four digits', async () => {
    const w = await setup();
    const card = await w.add({ kind: 'CARD', tail: '4821', label: 'Isracard' });
    expect((await w.upload('a', card.id)).status).toBe(202);
    await w.dispatcher.idle();
    expect((await w.statements())[0]?.account).toEqual({ kind: 'CARD', label: 'Isracard', tail: '4821' });
  });

  it('carries a nameless account with a null label', async () => {
    const w = await setup();
    const card = await w.add({ kind: 'CARD', tail: '1111' });
    await w.upload('a', card.id);
    await w.dispatcher.idle();
    expect((await w.statements())[0]?.account).toEqual({ kind: 'CARD', label: null, tail: '1111' });
  });

  it('is null when no account is linked', async () => {
    const w = await setup();
    await w.add({ kind: 'CARD', tail: '1111' });
    await w.upload('a');
    await w.dispatcher.idle();
    const [item] = await w.statements();
    expect(item?.account).toBeNull();
  });
});
