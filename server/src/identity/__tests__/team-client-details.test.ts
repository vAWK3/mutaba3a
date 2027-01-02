import { describe, expect, it, vi } from 'vitest';
import { TeamClient, TeamClientError } from '../team-client.js';

/** MUT-2898: the business details' calls to the Team service (BAR-379, BAR-389, BAR-390). */
const DETAILS = { orgId: 'o', version: 'v1', legalName: ' Olive ', tradeName: null, businessType: 'COMPANY', address: null, phone: '', email: null, website: null, companyNumber: '512345674', vatFileNumber: null, withholdingFileNumber: null };
const client = (...answers: Response[]) => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => answers.shift()!);
  return { fetch, team: new TeamClient({ baseUrl: 'https://team.test', app: 'mtb3a', secret: 's', fetch }) };
};
const refused = (status: number, code: string) => Response.json({ error: { code } }, { status });

describe('TeamClient business details', () => {
  it('reads them, blank as none, and says which groups the service sent', async () => {
    const { fetch, team } = client(Response.json(DETAILS), Response.json({ ...DETAILS, address: { line1: 'a', city: 'b', postalCode: null, country: 'IL' }, brand: { colour: '#1f6feb', social: {}, letterhead: {} }, images: { signature: { sha256: 'ab', contentType: 'image/png' }, stamp: null } }));
    const first = await team.businessDetails('o/1');
    expect(first).toMatchObject({ version: 'v1', legalName: 'Olive', phone: null, companyNumber: '512345674' });
    expect([first?.brand, first?.images]).toEqual([undefined, undefined]);
    expect(String(fetch.mock.calls[0]![0])).toBe('https://team.test/v1/orgs/o%2F1/business-details');
    expect(await team.businessDetails('o')).toMatchObject({ address: { country: 'IL' }, brand: { social: { x: null }, letterhead: { style: null } }, images: { signature: { sha256: 'ab' }, stamp: null } });
  });

  it('none kept is null; any other refusal, or an answer it can’t read, is thrown with no value in it', async () => {
    const { team } = client(refused(409, 'HELD_BY_MTB3A'), refused(404, 'ORG_NOT_FOUND'), Response.json({ ...DETAILS, version: 7 }));
    expect(await team.businessDetails('o')).toBeNull();
    await expect(team.businessDetails('o')).rejects.toMatchObject({ status: 404, code: 'ORG_NOT_FOUND' });
    const unreadable = await team.businessDetails('o').catch((e: unknown) => e as Error);
    expect(unreadable).toBeInstanceOf(TeamClientError);
    expect((unreadable as Error).message).toBe('team service: 200 UNREADABLE');
  });

  it('reads a file as bytes; one that is gone is null', async () => {
    const { team } = client(new Response(new Uint8Array([1, 2])), refused(404, 'NOT_FOUND'), refused(503, 'IMAGE_UNAVAILABLE'));
    expect(await team.businessDetailsImage('o', 'stamp')).toEqual(new Uint8Array([1, 2]));
    expect(await team.businessDetailsImage('o', 'stamp')).toBeNull();
    await expect(team.businessDetailsImage('o', 'stamp')).rejects.toMatchObject({ code: 'IMAGE_UNAVAILABLE' });
  });

  it('says what was taken; changed since is false', async () => {
    const { fetch, team } = client(Response.json({ taken: true }), refused(409, 'VERSION_CONFLICT'), refused(409, 'NOT_ALL_TAKEN'), refused(400, 'VALIDATION_FAILED'));
    expect(await team.takeBusinessDetails('o', { version: 'v1' })).toBe(true);
    expect(fetch.mock.calls[0]![1]).toMatchObject({ method: 'POST', body: '{"version":"v1"}' });
    expect(await team.takeBusinessDetails('o', { version: 'v1' })).toBe(false);
    expect(await team.takeBusinessDetails('o', { version: 'v1' })).toBe(false);
    await expect(team.takeBusinessDetails('o', { version: 'v1' })).rejects.toMatchObject({ status: 400 });
  });
});
