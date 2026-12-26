import { describe, expect, it } from 'vitest';
import { acceptInvite, accountantHarness, businessOf, inviteAccountant, inviteTokenFor, person, read, shared, signupFromInvite, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-612 (epic MUT-601, ADR-384): the owner hears once when their accountant accepts; an accountant who leaves sends nothing
 * and shows as a quiet `left` row on the owner's list for 30 days. The mail respects the accountant-notices switch.
 */
const DAY = 86_400_000;
const acceptedMails = (h: AccountantHarness, to: string) => h.transport.list({ to }).filter((m) => m.template === 'accountant-accepted');
const listOf = async (h: AccountantHarness, owner: Person, profileId: string) => read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));

async function ownerWithProfile(h: AccountantHarness, locale: 'en' | 'ar' = 'en') {
  const owner = await person(h, { displayName: 'Basel Sader', locale });
  const profileId = await businessOf(h, owner, 'Sader Studio');
  return { owner, profileId };
}

describe('the accepted mail (MUT-612)', () => {
  it('mails the owner once on accept: the accountant’s name, read-only, a link to Sharing and the category’s one-click unsubscribe, no amounts', async () => {
    const h = accountantHarness();
    const { owner, profileId } = await ownerWithProfile(h);
    await inviteAccountant(h, owner, profileId, 'sami@books.ps');
    const acc = await person(h, { email: 'sami@books.ps', displayName: 'Sami Haddad' });
    expect((await acceptInvite(h, acc, inviteTokenFor(h, 'sami@books.ps'))).status).toBe(200);
    const [mail] = acceptedMails(h, owner.email);
    expect(acceptedMails(h, owner.email)).toHaveLength(1);
    expect(mail).toMatchObject({ locale: 'en', subject: 'Sami Haddad accepted your invite' });
    expect(mail!.text).toContain('read-only');
    expect(mail!.text).toContain('remove access in Sharing');
    expect(mail!.text).toContain(`http://localhost/p/${profileId}/profiles/${profileId}/accountant`);
    expect(mail!.text).toMatch(/http:\/\/localhost\/mail-off\?mail=accountant-notices#[\w.-]+/);
    expect(mail!.text).not.toMatch(/[₪$€]\s?\d|\d[\d,.]*\s?(₪|ILS|USD)/);
    expect(mail!.headers?.['List-Unsubscribe']).toContain('mail=accountant-notices');
    expect(mail!.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    // the accountant is not mailed this
    expect(acceptedMails(h, acc.email)).toEqual([]);
  });

  it('writes in Arabic for an Arabic-speaking owner', async () => {
    const h = accountantHarness();
    const { owner, profileId } = await ownerWithProfile(h, 'ar');
    await inviteAccountant(h, owner, profileId, 'sami@books.ps');
    const acc = await person(h, { email: 'sami@books.ps', displayName: 'سامي' });
    await acceptInvite(h, acc, inviteTokenFor(h, 'sami@books.ps'));
    const [mail] = acceptedMails(h, owner.email);
    expect(mail).toMatchObject({ locale: 'ar', subject: 'قَبِل سامي الدعوة' });
    expect(mail!.text).toContain('المشاركة');
  });

  it('a second accept attempt sends no second mail', async () => {
    const h = accountantHarness();
    const { owner, profileId } = await ownerWithProfile(h);
    await inviteAccountant(h, owner, profileId, 'sami@books.ps');
    const acc = await person(h, { email: 'sami@books.ps' });
    const token = inviteTokenFor(h, 'sami@books.ps');
    await acceptInvite(h, acc, token);
    expect((await acceptInvite(h, acc, token)).status).toBe(404);
    expect(acceptedMails(h, owner.email)).toHaveLength(1);
  });

  it('is sent after signing up from the invite too', async () => {
    const h = accountantHarness();
    const { owner, profileId } = await ownerWithProfile(h);
    await inviteAccountant(h, owner, profileId, 'new@books.ps');
    expect((await signupFromInvite(h, inviteTokenFor(h, 'new@books.ps'))).status).toBe(201);
    expect(acceptedMails(h, owner.email)).toHaveLength(1);
  });

  it('is not sent when the owner turned accountant notices off', async () => {
    const h = accountantHarness();
    const { owner, profileId } = await ownerWithProfile(h);
    await h.store.users.setMailCategory(owner.userId, 'accountantNotices', true, h.now());
    await inviteAccountant(h, owner, profileId, 'sami@books.ps');
    await acceptInvite(h, await person(h, { email: 'sami@books.ps' }), inviteTokenFor(h, 'sami@books.ps'));
    expect(acceptedMails(h, owner.email)).toEqual([]);
  });

  it('is not sent for turning off a different category', async () => {
    const h = accountantHarness();
    const { owner, profileId } = await ownerWithProfile(h);
    await h.store.users.setMailCategory(owner.userId, 'periodNotices', true, h.now());
    await inviteAccountant(h, owner, profileId, 'sami@books.ps');
    await acceptInvite(h, await person(h, { email: 'sami@books.ps' }), inviteTokenFor(h, 'sami@books.ps'));
    expect(acceptedMails(h, owner.email)).toHaveLength(1);
  });
});

describe('the quiet left line (MUT-612)', () => {
  it('lists an accountant who left as `left` with the day, sends no mail, and drops the line after 30 days', async () => {
    const h = accountantHarness();
    const { owner, profileId } = await ownerWithProfile(h);
    const acc = await shared(h, owner, profileId);
    const before = h.transport.list().length;
    expect((await h.app.request(`/v1/clients/${profileId}`, { method: 'DELETE', headers: acc.auth })).status).toBe(204);
    expect(h.transport.list().length).toBe(before);
    const row = (await listOf(h, owner, profileId)).items.find((g: { status: string }) => g.status === 'left');
    expect(row).toMatchObject({ status: 'left', leftAt: h.now().toISOString() });
    expect(row.name).toBeTruthy();
    h.setNow(new Date(h.now().getTime() + 31 * DAY));
    expect((await listOf(h, owner, profileId)).items.filter((g: { status: string }) => g.status === 'left')).toEqual([]);
  });

  it('a left accountant does not count against the profile’s limit', async () => {
    const h = accountantHarness();
    const { owner, profileId } = await ownerWithProfile(h);
    const acc = await shared(h, owner, profileId);
    await h.app.request(`/v1/clients/${profileId}`, { method: 'DELETE', headers: acc.auth });
    expect((await inviteAccountant(h, owner, profileId, 'again@books.ps')).status).toBe(201);
  });
});
