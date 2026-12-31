import { describe, expect, it } from 'vitest';
import { matrixWorld, type MatrixWorld } from './helpers/malafat-matrix.js';

// MUT-2788: a client added in MTB3A gets its General matter from Malafat; income saved in between goes on it.

const world = () => matrixWorld({ door: 'portal', role: 'Partner', on: true });
const ref = (id: string) => ({ provider: 'MALAFAT', externalId: id });

async function clientHere(w: MatrixWorld) {
  const client = await w.must(await w.send('/v1/customers', { name: 'New client' }, w.partnerHeaders), 201);
  const income = (body: object = {}) => w.send('/v1/income', { kind: 'received', amount: '100.00', currency: 'ILS', occurredOn: w.today, customerId: client.id, ...body }, w.partnerHeaders);
  return { client, income };
}
const later = (w: MatrixWorld) => w.h.setNow(new Date(w.h.now().getTime() + 60_000));
const link = (w: MatrixWorld, clientId: string) => w.send('/v1/customers', { name: 'New client', externalReference: ref('m-client'), linkTo: clientId }, w.key);
const general = (w: MatrixWorld, customerId: string, id = 'm-general', body: object = { general: true }) => w.send('/v1/projects', { customerId, name: 'General', currency: 'ILS', externalReference: ref(id), ...body }, w.key);
const matterOf = async (w: MatrixWorld, id: string) => (await w.must(await w.get(`/v1/payments/${id}`), 200)).projectId;

describe('the General matter reaches income saved before it (MUT-2788)', () => {
  it('income with a client and no matter is saved, then goes on the General matter, with its history', async () => {
    const w = await world();
    const { client, income } = await clientHere(w);
    const saved = await w.must(await income(), 201);
    later(w);
    await w.must(await link(w, client.id), 200);
    later(w);
    const matter = await w.must(await general(w, client.id), 201);
    expect(await matterOf(w, saved.id)).toBe(matter.id);
    const history = await w.h.store.audit.list(w.firm.organizationId, { entityType: 'payment', entityId: saved.id, action: 'payment.matter_set' }, { limit: 10, cursor: null });
    expect(history.items).toHaveLength(1);
    // Sent again: nothing more happens.
    await w.must(await general(w, client.id), 200);
    expect((await w.h.store.audit.list(w.firm.organizationId, { entityType: 'payment', entityId: saved.id, action: 'payment.matter_set' }, { limit: 10, cursor: null })).items).toHaveLength(1);
  });

  it('leaves it alone when the matter isn’t the General one, or isn’t the first', async () => {
    const w = await world();
    const { client, income } = await clientHere(w);
    const saved = await w.must(await income(), 201);
    later(w);
    await w.must(await link(w, client.id), 200);
    later(w);
    await w.must(await general(w, client.id, 'm-appeal', {}), 201);
    expect(await matterOf(w, saved.id)).toBeNull();
    later(w);
    await w.must(await general(w, client.id), 201);
    expect(await matterOf(w, saved.id)).toBeNull();
  });

  it('a project of their own is not a matter, so the General one is still the first', async () => {
    const w = await world();
    const { client, income } = await clientHere(w);
    await w.h.store.projects.create({ organizationId: w.firm.organizationId, customerId: client.id, name: 'Office move', currency: null, isMatter: false } as Parameters<typeof w.h.store.projects.create>[0], w.h.now());
    const saved = await w.must(await income(), 201);
    later(w);
    await w.must(await link(w, client.id), 200);
    later(w);
    const matter = await w.must(await general(w, client.id), 201);
    expect(await matterOf(w, saved.id)).toBe(matter.id);
  });

  it('leaves a client Malafat sent as it is', async () => {
    const w = await world();
    const theirs = await w.must(await w.send('/v1/customers', { name: 'Theirs', externalReference: ref('m-theirs') }, w.key), 201);
    later(w);
    const saved = await w.must(await w.send('/v1/income', { kind: 'received', amount: '100.00', currency: 'ILS', occurredOn: w.today, customerId: theirs.id }, w.partnerHeaders), 201);
    later(w);
    await w.must(await general(w, theirs.id), 201);
    expect(await matterOf(w, saved.id)).toBeNull();
  });
});
