import pino from 'pino';
import { describe, expect, it } from 'vitest';
import type { Mailer, SendInput } from '../../email/ports.js';
import { renderPush } from '../../push/messages.js';
import type { PushRequest } from '../../push/ports.js';
import type { PushService } from '../../push/service.js';
import type { LedgerStore, Organization, UserRecord } from '../../repositories/ports.js';
import { remindOwnersOfTaxDetails } from '../remind.js';

/** MUT-1853 (Q4): the owners' push and mail on a bookkeeper's reminder; field names only; the push names the profile (Basel, 2026-12-12). */
const AT = new Date('2026-11-06T09:00:00Z');
const ORG = { id: 'p1', name: 'Sader Studio' } as Organization;
const user = (id: string, over: Partial<UserRecord> = {}) => ({ id, email: `${id}@x.test`, displayName: id, locale: 'ar', status: 'ACTIVE', mailPrefs: {}, ...over }) as unknown as UserRecord;

function world(users: UserRecord[]) {
  const pushes: Array<{ userId: string; request: PushRequest }> = [];
  const mails: Array<SendInput<'tax-details-reminder'>> = [];
  const store = {
    businessBrand: { names: async () => new Map() },
    memberships: { listOwnersOf: async () => users.map((u) => ({ organizationId: ORG.id, userId: u.id })) },
    users: { getById: async (id: string) => users.find((u) => u.id === id) ?? null },
  } as unknown as LedgerStore;
  const push = { enabled: true, notifyUser: async (userId: string, request: PushRequest) => (pushes.push({ userId, request }), { sent: 1, failed: 0, removed: 0 }) } as unknown as PushService;
  const mailer = { send: async (input: SendInput<'tax-details-reminder'>) => (mails.push(input), { status: 'sent' }) } as unknown as Mailer;
  const deps = { store, push, mailer, logger: pino({ level: 'silent' }), pepper: 'pepper-with-at-least-32-characters!!', portalOrigin: 'https://app.example.test/' };
  return { deps, pushes, mails };
}

describe('remindOwnersOfTaxDetails', () => {
  it('pushes and mails each active owner who keeps accountant notices on, keyed on the reminder', async () => {
    const w = world([user('owner'), user('co'), user('off', { mailPrefs: { accountantNotices: 'OFF' } } as never), user('gone', { status: 'DISABLED' } as never)]);
    const result = await remindOwnersOfTaxDetails(w.deps, { organization: ORG, bookkeeper: { displayName: 'Rana Haddad', email: 'r@x.test' }, fields: ['businessType', 'companyNumber'], at: AT });
    expect(result).toEqual({ mailed: 2, pushed: 2 });
    expect(w.pushes.map((p) => p.userId)).toEqual(['owner', 'co']);
    expect(w.pushes[0]!.request).toMatchObject({ kind: 'tax_details_reminder', vars: {}, names: { profile: 'Sader Studio' }, data: { profileId: 'p1', profileName: 'Sader Studio' } });
    expect(w.mails[0]).toMatchObject({ to: 'owner@x.test', template: 'tax-details-reminder', vars: { bookkeeperName: 'Rana Haddad', profileName: 'Sader Studio', fields: ['businessType', 'companyNumber'], link: 'https://app.example.test/p/p1?editProfile=p1&from=tax-reminder' }, idempotencyKey: `tax-details-reminder:p1:${AT.toISOString()}:owner` });
  });

  it('the push names the profile, never the bookkeeper (Basel, 2026-12-12)', () => {
    expect(renderPush('tax_details_reminder', {}, 'ar', { profile: 'Sader Studio' }).body).toBe('Sader Studio: أكمِل تفاصيل المصلحة للإصدار');
    expect(renderPush('tax_details_reminder', {}, 'en', { profile: 'Sader Studio' }).body).toBe('Sader Studio: complete the business details to issue');
    expect(renderPush('tax_details_reminder', {}, 'he', { profile: 'Sader Studio' }).body).toBe('Sader Studio: השלימו את פרטי העסק כדי להפיק');
    expect(renderPush('tax_details_reminder', {}, 'en').body).toBe('Complete the business details to issue');
  });

  it('never throws', async () => {
    const w = world([user('owner')]);
    (w.deps.store.memberships as unknown as { listOwnersOf: () => Promise<never> }).listOwnersOf = async () => {
      throw new Error('down');
    };
    expect(await remindOwnersOfTaxDetails(w.deps, { organization: ORG, bookkeeper: { displayName: '', email: 'r@x.test' }, fields: ['legalName'], at: AT })).toEqual({ mailed: 0, pushed: 0 });
  });
});
