import { randomUUID } from 'node:crypto';
import type { IdentityVerifier } from '../../identity/token.js';
import type { LedgerStore } from '../../repositories/ports.js';

/**
 * MUT-2554: a partner app's call for a person. `partnerPersonVerifier` reads `<uid>@<ISO sign-in time>` as that
 * person's checked Barmajiyat token; `partnerPerson` makes an MTB3A account connected to a new uid and its header.
 */
export const partnerPersonVerifier: IdentityVerifier = {
  verify: async (token) => {
    const [uid, at] = token.split('@');
    return uid && at ? { uid, email: null, emailVerified: false, authTime: new Date(at) } : null;
  },
};

export async function partnerPerson(store: LedgerStore, now: Date): Promise<{ userId: string; uid: string; headers: { authorization: string } }> {
  const uid = `uid-${randomUUID()}`;
  const { user } = await store.users.create({
    email: `${uid}@studio.example`, displayName: 'Samer Haddad', passwordHash: 'not-used', locale: 'en',
    personal: { name: 'Personal', slug: `personal-${uid}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: now,
  });
  await store.barmajiyatIdentities.link({ uid, userId: user.id, proof: 'PASSWORD', at: now, audit: [] });
  return { userId: user.id, uid, headers: { authorization: `Bearer ${uid}@${now.toISOString()}` } };
}
