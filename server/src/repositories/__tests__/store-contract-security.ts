import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LedgerStore, UserRecord } from '../ports.js';

/**
 * MUT-1151 (ADR-420) storage contract: sign-in devices, failure windows, security alerts and the incident register,
 * against the memory store and Postgres (`test:db`), so both agree on "first / new / known", atomic counting under
 * parallel calls, one mail per kind per hour, seen-through, dedupe and pruning.
 */
export function describeLedgerStoreSecurityContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 4, 9, minute, 0));

  async function person(store: LedgerStore): Promise<UserRecord> {
    const org = await store.organizations.create({ name: 'Studio', slug: `studio-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await store.users.create({
      email: `s-${unique()}@studio.ps`,
      displayName: 'Rana',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
      locale: 'en',
      organizationId: org.id,
      personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      at: at(0),
    });
    return user;
  }

  describe(`${name} LedgerStore security contract (MUT-1151)`, () => {
    it('says first for the first device ever, new for another, known for a repeat', async () => {
      const store = await makeStore();
      const user = await person(store);
      expect(await store.security.recordDevice(user.id, 'a'.repeat(64), at(1))).toBe('first');
      expect(await store.security.recordDevice(user.id, 'a'.repeat(64), at(2))).toBe('known');
      expect(await store.security.recordDevice(user.id, 'b'.repeat(64), at(3))).toBe('new');
      expect(await store.security.recordDevice(user.id, 'b'.repeat(64), at(4))).toBe('known');
      // Another person's devices don't count.
      const other = await person(store);
      expect(await store.security.recordDevice(other.id, 'b'.repeat(64), at(5))).toBe('first');
    });

    it('counts failures per scope, key and window, atomically under parallel calls', async () => {
      const store = await makeStore();
      const key = `k-${unique()}`;
      const window = at(10);
      const counts = await Promise.all(Array.from({ length: 12 }, () => store.security.countFailure('ip', key, window)));
      expect([...counts].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
      expect(await store.security.countFailure('ip', key, at(20))).toBe(1);
      expect(await store.security.countFailure('site', key, window)).toBe(1);
      // MUT-710: forged Tax Authority callbacks are counted apart from failed sign-ins.
      expect(await store.security.countFailure('callback', key, window)).toBe(1);
    });

    it('lists unseen alerts newest first, marks seen through a time, and tracks the last mail per kind', async () => {
      const store = await makeStore();
      const user = await person(store);
      const first = await store.security.addAlert({ userId: user.id, kind: 'new_device', profileId: null, details: { device: 'Safari · macOS' }, at: at(1) });
      await store.security.addAlert({ userId: user.id, kind: 'locked_out', profileId: null, details: {}, at: at(2) });
      const profileId = randomUUID();
      await store.security.addAlert({ userId: user.id, kind: 'tax_authority_connected', profileId, details: { profileName: 'Studio' }, at: at(3) });
      const unseen = await store.security.unseenAlerts(user.id, 2);
      expect(unseen.map((a) => a.kind)).toEqual(['tax_authority_connected', 'locked_out']);
      expect(unseen[0]).toMatchObject({ profileId, details: { profileName: 'Studio' }, seenAt: null, mailedAt: null });

      expect(await store.security.mailedSince(user.id, 'new_device', null, at(0))).toBe(false);
      await store.security.markMailed(first.id, at(1));
      expect(await store.security.mailedSince(user.id, 'new_device', null, at(0))).toBe(true);
      expect(await store.security.mailedSince(user.id, 'new_device', null, at(2))).toBe(false);
      expect(await store.security.mailedSince(user.id, 'locked_out', null, at(0))).toBe(false);
      // A mail about one business says nothing about another's.
      await store.security.markMailed(unseen[0]!.id, at(3));
      expect(await store.security.mailedSince(user.id, 'tax_authority_connected', profileId, at(0))).toBe(true);
      expect(await store.security.mailedSince(user.id, 'tax_authority_connected', randomUUID(), at(0))).toBe(false);
      expect(await store.security.mailedSince(user.id, 'tax_authority_connected', null, at(0))).toBe(false);

      expect(await store.security.markSeen(user.id, at(2), at(5))).toBe(2);
      expect((await store.security.unseenAlerts(user.id, 10)).map((a) => a.kind)).toEqual(['tax_authority_connected']);
    });

    it('opens an incident once per dedupe key, lists open ones and closes it once', async () => {
      const store = await makeStore();
      const user = await person(store);
      const dedupeKey = `credential_stuffing:ip:${unique()}`;
      const opened = await store.security.openIncident({ kind: 'credential_stuffing_ip', severity: 'high', dedupeKey, subjectUserId: user.id, details: { count: 30 }, at: at(1) });
      expect(opened.created).toBe(true);
      const again = await store.security.openIncident({ kind: 'credential_stuffing_ip', severity: 'high', dedupeKey, details: { count: 31 }, at: at(2) });
      expect(again).toMatchObject({ created: false, incident: { id: opened.incident.id, details: { count: 30 } } });
      expect((await store.security.listIncidents({ open: true, limit: 500 })).some((i) => i.id === opened.incident.id)).toBe(true);
      const closed = await store.security.closeIncident(opened.incident.id, 'Blocked the range; no account reached.', at(3));
      expect(closed).toMatchObject({ closedAt: at(3), closedNote: 'Blocked the range; no account reached.' });
      expect((await store.security.closeIncident(opened.incident.id, 'again', at(4)))?.closedNote).toBe('Blocked the range; no account reached.');
      expect((await store.security.listIncidents({ open: true, limit: 500 })).some((i) => i.id === opened.incident.id)).toBe(false);
      expect(await store.security.closeIncident(randomUUID(), 'x', at(5))).toBeNull();
    });

    it('lists owners of issuing profiles with two-step sign-in off (the coverage before the issuing gate)', async () => {
      const store = await makeStore();
      const off = await person(store);
      const on = await person(store);
      const plain = await person(store);
      for (const user of [off, on]) {
        // Both of the person's profiles issue: their two memberships share one timestamp, so which one lists first is not fixed.
        for (const m of await store.memberships.listByUser(user.id)) {
          await store.issuing.putTaxConnection({ organizationId: m.organizationId, environment: 'sandbox', accessTokenSealed: 'x', accessExpiresAt: at(1), refreshTokenSealed: null, refreshExpiresAt: at(1), connectedByUserId: user.id, connectedAt: at(1) });
        }
      }
      await store.twoFactor.enable({ userId: on.id, method: 'email', totpSecretSealed: null, lastUsedStep: null, recoveryDigests: [], at: at(2), keepSessionId: null, audit: [] });
      const people = await store.twoFactor.issuingOwnersWithoutTwoFactor();
      expect(people).toContainEqual({ userId: off.id, email: off.email });
      expect(people.map((p) => p.userId)).not.toContain(on.id);
      expect(people.map((p) => p.userId)).not.toContain(plain.id);
    });

        it('prunes old windows, alerts seen long ago and devices unused for long', async () => {
      const store = await makeStore();
      const user = await person(store);
      const key = `k-${unique()}`;
      await store.security.countFailure('ip', key, at(0));
      const alert = await store.security.addAlert({ userId: user.id, kind: 'locked_out', profileId: null, details: {}, at: at(0) });
      await store.security.markSeen(user.id, at(0), at(1));
      await store.security.recordDevice(user.id, 'c'.repeat(64), at(0));
      await store.security.prune({ windowsBefore: at(5), seenBefore: at(5), devicesBefore: at(5) });
      expect(await store.security.countFailure('ip', key, at(0))).toBe(1);
      expect(await store.security.markSeen(user.id, at(59), at(59))).toBe(0);
      void alert;
      expect(await store.security.recordDevice(user.id, 'c'.repeat(64), at(6))).toBe('first');
    });
  });
}
