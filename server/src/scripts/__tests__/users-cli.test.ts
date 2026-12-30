import { randomUUID } from 'node:crypto';
import { parseBillingCountries } from '../../billing/checkout.js';
import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp, type AppDependencies } from '../../app.js';
import { FakeCheckoutGateway, FakeStripeGateway, stripeObjects } from '../../billing/stripe/__tests__/fake.js';
import { sessionDigest } from '../../auth/sessions.js';
import { ARGON2_MINIMUMS, createArgon2Hasher } from '../../auth/users.js';
import { SlidingWindowRateLimiter } from '../../rate-limit.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { createMailer } from '../../email/mailer.js';
import { MemoryMailTransport } from '../../email/transports/memory.js';
import { CURRENT_TERMS } from '../../legal.js';
import { runUsersCommand } from '../users.js';
import { FakePushSender } from '../../push/fake-sender.js';
import { createPushService } from '../../push/service.js';

const TOKEN = 'cli-admin-token-with-at-least-32-characters';
const URL_BASE = 'http://mutaba3a.test';
const PEPPER = 'cli-session-pepper-with-at-least-32-chars';

/** MUT-235: the printed setup links — https even though the CLI called the API over http (only loopback keeps http). */
const links = (out: string[]) => out.filter((l) => /^https:\/\/mutaba3a\.test\/setup#[A-Za-z0-9_-]{43}$/.test(l));

function harness(extra: Partial<AppDependencies> & { store?: MemoryLedgerStore } = {}) {
  const store = extra.store ?? new MemoryLedgerStore();
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1000),
    adminToken: TOKEN,
    keyEnvironment: 'test',
    version: 'test',
    passwordHasher: createArgon2Hasher(ARGON2_MINIMUMS),
    sessions: { pepper: PEPPER, idleMinutes: 120, absoluteHours: 12, secureCookie: false, trustedProxyHops: 1 },
    ...extra,
  });
  const fetchFn = ((input: string | URL | Request, init?: RequestInit) => app.request(input as string, init)) as typeof fetch;
  const out: string[] = [];
  const err: string[] = [];
  // null = no token at all (undefined would fall back to the default).
  const run = (argv: string[], token: string | null = TOKEN) =>
    runUsersCommand(argv, { fetch: fetchFn, url: URL_BASE, token: token ?? undefined, out: (l: string) => out.push(l), err: (l: string) => err.push(l) });
  return { store, run, out, err };
}

async function org(store: MemoryLedgerStore, name: string) {
  return store.organizations.create({ name, slug: name.toLowerCase().replace(/\s+/g, '-'), defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
}

describe('users CLI (npm run provision:user and friends)', () => {
  it.each(['create', 'accountant-create'])('MUT-2375: %s --marketing-email on records the yes by_operator; off and left out record nothing; anything else is refused', async (command) => {
    const h = harness();
    const run = (email: string, ...extra: string[]) => h.run([command, '--email', email, '--name', 'Dana', '--currency', 'ILS', '--timezone', 'Asia/Jerusalem', ...extra]);
    const answers = async (email: string) => h.store.consents.answersOf((await h.store.users.findByEmail(email))!.id);
    expect(await run('on@books.ps', '--marketing-email', 'on')).toBe(0);
    expect(await answers('on@books.ps')).toMatchObject([{ consentId: 'marketing_email', choice: 'yes', source: 'by_operator' }]);
    expect(await run('off@books.ps', '--marketing-email', 'off')).toBe(0);
    expect(await run('none@books.ps')).toBe(0);
    expect([...(await answers('off@books.ps')), ...(await answers('none@books.ps'))]).toEqual([]);
    expect(await run('bad@books.ps', '--marketing-email', 'yes')).toBe(1);
    expect(h.err.join('\n')).toContain('--marketing-email must be on or off');
    expect(await h.store.users.findByEmail('bad@books.ps')).toBeNull();
  });

  it('create prints the user id and the one-time setup link exactly once, and no password (MUT-235)', async () => {
    const h = harness();
    const o = await org(h.store, 'Sader Law');
    const code = await h.run(['create', '--email', 'Nour@Firm.ps', '--name', 'Nour Haddad', '--organization-id', o.id, '--locale', 'ar']);
    expect(code).toBe(0);
    const user = await h.store.users.findByEmail('nour@firm.ps');
    expect(user?.locale).toBe('ar');
    expect(user?.passwordHash).toBeNull();
    const text = h.out.join('\n');
    expect(text).toContain(user!.id);
    expect(text).toMatch(/setup link.*shown once/i);
    expect(text).toMatch(/valid until/i);
    expect(links(h.out)).toHaveLength(1);
    expect(h.out.filter((l) => /^[A-Za-z0-9_-]{24}$/.test(l))).toHaveLength(0);
  });

  it('create forwards --valid-hours (MUT-235)', async () => {
    const h = harness();
    const o = await org(h.store, 'Firm');
    expect(await h.run(['create', '--email', 'nour@firm.ps', '--name', 'Nour', '--organization-id', o.id, '--valid-hours', '24'])).toBe(0);
    const [link] = links(h.out);
    const token = new URL(link!).hash.slice(1);
    const stored = await h.store.accountSetup.findByDigest(sessionDigest(PEPPER, token));
    expect(stored!.expiresAt.getTime() - stored!.createdAt.getTime()).toBe(24 * 3_600_000);
    expect(await h.run(['create', '--email', 'two@firm.ps', '--name', 'Two', '--organization-id', o.id, '--valid-hours', 'soon'])).not.toBe(0);
  });

  it('create works with no firm, from --currency and --timezone, and prints the personal profile (MUT-120)', async () => {
    const h = harness();
    const code = await h.run(['create', '--email', 'solo@firm.ps', '--name', 'Solo', '--currency', 'USD', '--timezone', 'Asia/Hebron']);
    expect(code).toBe(0);
    const user = (await h.store.users.findByEmail('solo@firm.ps'))!;
    const memberships = await h.store.memberships.listByUser(user.id);
    expect(memberships).toHaveLength(1);
    const [membership] = memberships;
    const personal = (await h.store.organizations.getById(membership!.organizationId))!;
    expect(personal).toMatchObject({ personalOwnerUserId: user.id, defaultCurrency: 'USD', timezone: 'Asia/Hebron' });
    expect(h.out).toContain(`personal ${personal.id} شخصي`);
  });

  it('grant and revoke resolve the user by email', async () => {
    const h = harness();
    const a = await org(h.store, 'Firm A');
    const b = await org(h.store, 'Firm B');
    await h.run(['create', '--email', 'nour@firm.ps', '--name', 'Nour', '--organization-id', a.id]);
    const user = (await h.store.users.findByEmail('nour@firm.ps'))!;
    // MUT-2651: a firm keeps a person, so Firm B has a second one before Nour is taken out.
    await h.run(['create', '--email', 'omar@firm.ps', '--name', 'Omar', '--organization-id', b.id]);

    expect(await h.run(['grant', '--email', 'NOUR@firm.ps', '--organization-id', b.id])).toBe(0);
    expect(await h.store.memberships.find(user.id, b.id)).not.toBeNull();

    expect(await h.run(['revoke', '--email', 'nour@firm.ps', '--organization-id', b.id])).toBe(0);
    expect(await h.store.memberships.find(user.id, b.id)).toBeNull();
  });

  it('grant --role owner makes a co-owner and prints the note for both partners (MUT-373, DR8)', async () => {
    const h = harness();
    const { user: creator } = await h.store.users.create({ email: 'basel@studio.ps', displayName: 'Basel', passwordHash: null, locale: 'en', personal: { name: 'Personal', slug: 'personal-basel', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: new Date('2026-10-21T09:00:00Z') });
    const created = await h.store.organizations.createOwned(creator.id, { name: 'Sader & Haddad', slug: 'p-sh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: new Date('2026-10-21T09:00:00Z') }, 6, { actorId: creator.id, requestId: null });
    if (created.kind !== 'created') throw new Error('cap');
    await h.run(['create', '--email', 'lina@studio.ps', '--name', 'Lina', '--currency', 'ILS', '--timezone', 'Asia/Jerusalem']);
    const lina = (await h.store.users.findByEmail('lina@studio.ps'))!;
    h.out.length = 0;

    expect(await h.run(['grant', '--email', 'lina@studio.ps', '--organization-id', created.organization.id, '--role', 'owner'])).toBe(0);
    expect(await h.store.memberships.find(lina.id, created.organization.id)).toMatchObject({ role: 'OWNER' });
    expect(h.out[0]).toBe(`lina@studio.ps → ${created.organization.id}: co-owner added`);
    expect(h.out.join('\n')).toContain('Sader & Haddad is now shared');
    expect(h.out.join('\n')).toContain('Sader & Haddad أصبح مشتركًا');

    h.out.length = 0;
    expect(await h.run(['grant', '--email', 'lina@studio.ps', '--organization-id', created.organization.id, '--role', 'owner'])).toBe(0);
    expect(h.out).toEqual([`lina@studio.ps → ${created.organization.id}: already a co-owner`]);
  });

  it('transfer-owner hands a co-owned profile over at once; refuses someone not a co-owner (MUT-834)', async () => {
    const h = harness();
    const { user: creator } = await h.store.users.create({ email: 'basel@studio.ps', displayName: 'Basel', passwordHash: null, locale: 'en', personal: { name: 'Personal', slug: 'personal-basel', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: new Date('2026-10-21T09:00:00Z') });
    const created = await h.store.organizations.createOwned(creator.id, { name: 'Sader & Haddad', slug: 'p-sh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: new Date('2026-10-21T09:00:00Z') }, 6, { actorId: creator.id, requestId: null });
    if (created.kind !== 'created') throw new Error('cap');
    await h.run(['create', '--email', 'lina@studio.ps', '--name', 'Lina', '--currency', 'ILS', '--timezone', 'Asia/Jerusalem']);
    await h.run(['create', '--email', 'omar@studio.ps', '--name', 'Omar', '--currency', 'ILS', '--timezone', 'Asia/Jerusalem']);
    expect(await h.run(['transfer-owner', '--organization-id', created.organization.id, '--to', 'lina@studio.ps'])).not.toBe(0);
    await h.run(['grant', '--email', 'lina@studio.ps', '--organization-id', created.organization.id, '--role', 'owner']);
    h.out.length = 0;

    expect(await h.run(['transfer-owner', '--organization-id', created.organization.id, '--to', 'LINA@studio.ps'])).toBe(0);
    const lina = (await h.store.users.findByEmail('lina@studio.ps'))!;
    expect((await h.store.organizations.getById(created.organization.id))?.ownerUserId).toBe(lina.id);
    expect(await h.store.memberships.find(creator.id, created.organization.id)).toMatchObject({ role: 'OWNER' });
    expect(h.out).toEqual([`${created.organization.id}: lina@studio.ps is now the main owner (was ${creator.id}; they stay a co-owner and may leave)`]);
    expect(await h.run(['transfer-owner', '--organization-id', created.organization.id, '--to', 'omar@studio.ps'])).not.toBe(0);
  });

  it('push-test sends to the person\'s phones and prints one line per phone, never a token (MUT-1251)', async () => {
    const store = new MemoryLedgerStore();
    const sender = new FakePushSender((d) => (d.token === 'gone-token' ? { outcome: 'invalid_token', errorCode: 'UNREGISTERED' } : d.token === 'denied-token' ? { outcome: 'failed', errorCode: 'PERMISSION_DENIED' } : 'sent'));
    const h = harness({ store, push: createPushService({ store, sender, logger: pino({ level: 'silent' }) }) });
    expect(await h.run(['create', '--email', 'dana@books.ps', '--name', 'Dana', '--currency', 'ILS', '--timezone', 'Asia/Jerusalem'])).toBe(0);
    const dana = (await store.users.findByEmail('dana@books.ps'))!;
    const at = new Date();
    for (const [i, platform, token] of [[1, 'ios', 'ok-token'], [2, 'android', 'denied-token'], [3, 'ios', 'gone-token']] as const) {
      const session = await store.sessions.create({ userId: dana.id, tokenDigest: String(i).padEnd(64, '0'), kind: 'device', at, idleExpiresAt: new Date(at.getTime() + 864e5), absoluteExpiresAt: new Date(at.getTime() + 864e5), userAgent: null });
      await store.pushDevices.register({ userId: dana.id, sessionId: session.id, platform, token, environment: 'production', at });
    }
    h.out.length = 0;

    expect(await h.run(['push-test', 'Dana@books.ps'])).toBe(0);
    expect(h.out[0]).toBe('dana@books.ps: 3 phones');
    expect(h.out.slice(1, 4).sort()).toEqual([
      '  android production: failed PERMISSION_DENIED (the API\'s service account lacks the FCM role on the Firebase project)',
      '  ios production: sent',
      '  ios production: token gone UNREGISTERED (the app was removed or its token rotated; the row is deleted)',
    ]);
    expect(h.out.slice(4)).toEqual(['1 sent, 1 failed, 1 removed']);
    expect(h.out.join('\n')).not.toMatch(/ok-token|denied-token|gone-token/);
    expect(await h.run(['push-test'])).toBe(1);
    expect(h.err.at(-1)).toMatch(/email/);
  });

  it('push-test says so when the person has no phone or push is off (MUT-1251)', async () => {
    const store = new MemoryLedgerStore();
    const h = harness({ store, push: createPushService({ store, sender: new FakePushSender(), logger: pino({ level: 'silent' }) }) });
    await h.run(['create', '--email', 'omar@studio.ps', '--name', 'Omar', '--currency', 'ILS', '--timezone', 'Asia/Jerusalem']);
    expect(await h.run(['push-test', 'omar@studio.ps'])).toBe(1);
    expect(h.err.at(-1)).toMatch(/404 NOT_FOUND: No phone registered/);
    const off = harness();
    await off.run(['create', '--email', 'omar@studio.ps', '--name', 'Omar', '--currency', 'ILS', '--timezone', 'Asia/Jerusalem']);
    expect(await off.run(['push-test', 'omar@studio.ps'])).toBe(1);
    expect(off.err.at(-1)).toMatch(/409 CONFLICT: Push is off/);
  });

  it('a stray argument is refused for every other command', async () => {
    const h = harness();
    expect(await h.run(['revoke-sessions', 'someone@x.ps'])).toBe(2);
  });

  it('grant refuses a --role other than owner', async () => {
    const h = harness();
    const o = await org(h.store, 'Firm');
    expect(await h.run(['grant', '--email', 'x@firm.ps', '--organization-id', o.id, '--role', 'bookkeeper'])).not.toBe(0);
  });

  it('rotate prints a new setup link once and says the current password keeps working (MUT-235)', async () => {
    const h = harness();
    const o = await org(h.store, 'Firm');
    await h.run(['create', '--email', 'nour@firm.ps', '--name', 'Nour', '--organization-id', o.id]);
    h.out.length = 0;
    expect(await h.run(['rotate', '--email', 'nour@firm.ps'])).toBe(0);
    expect(links(h.out)).toHaveLength(1);
    expect(h.out.join('\n')).toMatch(/current password keeps working until they use this link/i);
    expect(h.out.filter((l) => /^[A-Za-z0-9_-]{24}$/.test(l))).toHaveLength(0);
  });

  it('rotate --lock clears the password and signs every session out now (MUT-235 D2)', async () => {
    const h = harness();
    const o = await org(h.store, 'Firm');
    await h.run(['create', '--email', 'nour@firm.ps', '--name', 'Nour', '--organization-id', o.id]);
    const user = (await h.store.users.findByEmail('nour@firm.ps'))!;
    await h.store.users.setPassword(user.id, '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', new Date());
    h.out.length = 0;
    expect(await h.run(['rotate', '--email', 'nour@firm.ps', '--lock'])).toBe(0);
    expect(links(h.out)).toHaveLength(1);
    expect(h.out.join('\n')).toMatch(/password no longer works and every session is signed out/i);
    expect((await h.store.users.getById(user.id))?.passwordHash).toBeNull();
  });

  it('disable and enable print the resulting status', async () => {
    const h = harness();
    const o = await org(h.store, 'Firm');
    await h.run(['create', '--email', 'nour@firm.ps', '--name', 'Nour', '--organization-id', o.id]);
    expect(await h.run(['disable', '--email', 'nour@firm.ps'])).toBe(0);
    expect(h.out.join('\n')).toContain('DISABLED');
    expect((await h.store.users.findByEmail('nour@firm.ps'))?.status).toBe('DISABLED');
    expect(await h.run(['enable', '--email', 'nour@firm.ps'])).toBe(0);
    expect((await h.store.users.findByEmail('nour@firm.ps'))?.status).toBe('ACTIVE');
  });

  it('revoke-sessions prints how many sessions were ended', async () => {
    const h = harness();
    const o = await org(h.store, 'Firm');
    await h.run(['create', '--email', 'nour@firm.ps', '--name', 'Nour', '--organization-id', o.id]);
    h.out.length = 0;
    expect(await h.run(['revoke-sessions', '--email', 'nour@firm.ps'])).toBe(0);
    expect(h.out.join('\n')).toMatch(/0 sessions? revoked/);
  });

  it('fails without a token, prints no secret', async () => {
    const h = harness();
    const o = await org(h.store, 'Firm');
    expect(await h.run(['create', '--email', 'nour@firm.ps', '--name', 'Nour', '--organization-id', o.id], null)).not.toBe(0);
    expect(h.err.join('\n')).toContain('MUTABA3A_ADMIN_TOKEN');
    expect(h.out.filter((l) => /^[A-Za-z0-9_-]{24}$/.test(l))).toHaveLength(0);
  });

  it('fails for an unknown email with a readable message', async () => {
    const h = harness();
    expect(await h.run(['rotate', '--email', 'nobody@firm.ps'])).not.toBe(0);
    expect(h.err.join('\n')).toMatch(/no user/i);
  });

  it('surfaces the server error code', async () => {
    const h = harness();
    expect(await h.run(['create', '--email', 'nour@firm.ps', '--name', 'Nour', '--organization-id', '00000000-0000-4000-8000-000000000000'])).not.toBe(0);
    expect(h.err.join('\n')).toContain('NOT_FOUND');
  });

  describe('firm switch (MUT-300)', () => {
    async function ownedBusiness(h: ReturnType<typeof harness>, email: string) {
      const { user } = await h.store.users.create({
        email,
        displayName: 'Rana',
        passwordHash: null,
        locale: 'en',
        personal: { name: 'Personal', slug: `personal-${email}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        at: new Date('2026-10-20T09:00:00Z'),
      });
      const created = await h.store.organizations.createOwned(user.id, { name: 'Studio', slug: `studio-${email}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: new Date('2026-10-20T09:00:00Z') }, 6, { actorId: user.id, requestId: null });
      if (created.kind !== 'created') throw new Error('expected a profile');
      return { user, profile: created.organization };
    }

    it('firm-enable turns an owned profile’s team on through its owner’s team_access, with no owner needed (MUT-960)', async () => {
      const h = harness();
      const { user, profile } = await ownedBusiness(h, 'rana@studio.ps');
      expect(await h.run(['firm-enable', '--organization-id', profile.id])).toBe(0);
      expect(h.out).toEqual([`${profile.id} Studio: team on`]);
      expect(await h.store.organizations.getById(profile.id)).toMatchObject({ ownerUserId: user.id });
      expect(await h.store.features.activeFor(user.id)).toContain('team_access');
      expect(await h.run(['firm-disable', '--organization-id', profile.id])).toBe(0);
      expect(await h.store.features.activeFor(user.id)).not.toContain('team_access');
    });

    it('firm-requests and firm-decline are gone (MUT-960)', async () => {
      const h = harness();
      expect(await h.run(['firm-requests'])).not.toBe(0);
      expect(await h.run(['firm-decline', '--organization-id', '00000000-0000-4000-8000-000000000000'])).not.toBe(0);
    });

    it('firm-enable names an operator firm’s owners by email; firm-disable answers (an operator firm keeps its team)', async () => {
      const h = harness();
      const o = await org(h.store, 'Sader Law');
      expect(await h.run(['create', '--email', 'nour@firm.ps', '--name', 'Nour', '--organization-id', o.id])).toBe(0);
      expect(await h.run(['create', '--email', 'omar@firm.ps', '--name', 'Omar', '--organization-id', o.id])).toBe(0);
      h.out.length = 0;
      expect(await h.run(['firm-enable', '--organization-id', o.id])).not.toBe(0);
      expect(h.err.join('\n')).toContain('VALIDATION_FAILED');
      expect(await h.run(['firm-enable', '--organization-id', o.id, '--owner', 'Nour@Firm.ps'])).toBe(0);
      const nour = (await h.store.users.findByEmail('nour@firm.ps'))!;
      const omar = (await h.store.users.findByEmail('omar@firm.ps'))!;
      expect(await h.store.memberships.find(nour.id, o.id)).toMatchObject({ role: 'OWNER' });
      expect(await h.store.memberships.find(omar.id, o.id)).toMatchObject({ role: 'BOOKKEEPER' });
      expect(await h.run(['firm-disable', '--organization-id', o.id])).toBe(0);
      expect(h.out).toEqual([`${o.id} Sader Law: team on`, `${o.id} Sader Law: team off`]);
    });
  });

  it('rejects an unknown subcommand with usage', async () => {
    const h = harness();
    expect(await h.run(['delete', '--email', 'x@y.z'])).not.toBe(0);
    expect(h.err.join('\n')).toMatch(/usage/i);
  });
});

describe('users terms (MUT-324 T1)', () => {
  it('lists every user with the terms version they last accepted, and flags who is behind', async () => {
    const h = harness();
    const o = await org(h.store, 'Terms Firm');
    const ahead = await h.store.users.create({
      email: 'accepted@firm.ps',
      displayName: 'Accepted',
      passwordHash: null,
      locale: 'en',
      organizationId: o.id,
      personal: { name: 'A', slug: 'a-personal', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      at: new Date('2026-10-20T09:00:00Z'),
    });
    await h.store.users.create({
      email: 'never@firm.ps',
      displayName: 'Never',
      passwordHash: null,
      locale: 'ar',
      organizationId: o.id,
      personal: { name: 'B', slug: 'b-personal', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      at: new Date('2026-10-20T09:00:00Z'),
    });
    await h.store.users.acceptTerms({
      userId: ahead.user.id,
      version: CURRENT_TERMS.version,
      locale: 'en',
      textSha256: CURRENT_TERMS.sha256.en,
      surface: 'portal',
      clientRelease: 'web-v0.1.16',
      at: new Date('2026-10-20T10:00:00Z'),
      audit: [],
    });

    expect(await h.run(['terms'])).toBe(0);
    const text = h.out.join('\n');
    expect(text).toContain(`current terms ${CURRENT_TERMS.version}`);
    // MUT-354: the client release that showed the latest accepted version, or - when none was recorded
    expect(h.out.find((l) => l.startsWith('accepted@firm.ps'))).toMatch(new RegExp(`${CURRENT_TERMS.version}  web-v0\\.1\\.16  ok$`));
    expect(h.out.find((l) => l.startsWith('never@firm.ps'))).toMatch(/never {2}- {2}BEHIND$/);
    expect(text).toContain('1 of 2 active users behind the current terms');
  });
});

describe('billing verbs (MUT-358)', () => {
  async function person(h: ReturnType<typeof harness>, email: string) {
    expect(await h.run(['create', '--email', email, '--name', 'Rana', '--currency', 'ILS', '--timezone', 'Asia/Jerusalem'])).toBe(0);
    h.out.length = 0;
    return (await h.store.users.findByEmail(email))!;
  }

  it('billing-grant covers a person by email; billing-grants lists it; billing-revoke revokes it once', async () => {
    const h = harness();
    const user = await person(h, 'rana@studio.ps');
    expect(await h.run(['billing-grant', '--email', 'rana@studio.ps', '--tier', 'FREELANCER', '--reason', 'pilot P01'])).toBe(0);
    const [grant] = await h.store.billing.listGrants({ userId: user.id });
    expect(h.out).toEqual([`granted: ${grant!.id} FREELANCER for person ${user.id} (no expiry): pilot P01`]);
    h.out.length = 0;
    expect(await h.run(['billing-grants', '--email', 'rana@studio.ps', '--active'])).toBe(0);
    expect(h.out).toHaveLength(1);
    h.out.length = 0;
    expect(await h.run(['billing-revoke', '--grant-id', grant!.id])).toBe(0);
    expect(h.out[0]).toMatch(/^revoked: /);
    h.out.length = 0;
    expect(await h.run(['billing-revoke', '--grant-id', grant!.id])).toBe(0);
    expect(h.out[0]).toMatch(/^already revoked: /);
  });

  it('billing-grant --cohort --accountant issues a pilot: Business, 60 days, the accountant by email (MUT-752)', async () => {
    const h = harness();
    const user = await person(h, 'tester@studio.ps');
    const accountant = await person(h, 'nasser@firm.ps');
    expect(await h.run(['billing-grant', '--email', 'tester@studio.ps', '--tier', 'BUSINESS', '--reason', 'pilot Nasser', '--cohort', 'dec-2026', '--accountant', 'nasser@firm.ps'])).toBe(0);
    const [grant] = await h.store.billing.listGrants({ userId: user.id });
    expect(grant).toMatchObject({ tier: 'BUSINESS', cohort: 'dec-2026', referredByUserId: accountant.id });
    expect(grant!.expiresAt).not.toBeNull();
    expect(h.out[0]).toMatch(new RegExp(`^granted: ${grant!.id} BUSINESS pilot dec-2026 for person ${user.id} \\(until `));
  });

  it('billing-grant --accountant without --cohort is refused before anything is sent (MUT-752)', async () => {
    const h = harness();
    const user = await person(h, 'tester@studio.ps');
    await person(h, 'nasser@firm.ps');
    expect(await h.run(['billing-grant', '--email', 'tester@studio.ps', '--tier', 'BUSINESS', '--reason', 'x', '--accountant', 'nasser@firm.ps'])).toBe(1);
    expect(await h.store.billing.listGrants({ userId: user.id })).toEqual([]);
  });

  it('feature-grant turns a flag on by email; feature-list shows it; feature-revoke turns it off once (MUT-433)', async () => {
    const h = harness();
    const user = await person(h, 'rana@studio.ps');
    expect(await h.run(['feature-grant', '--email', 'rana@studio.ps', '--feature', 'agent_access'])).toBe(0);
    expect(h.out).toEqual([`granted: agent_access for ${user.id} (rana@studio.ps)`]);
    expect(await h.store.features.activeFor(user.id)).toEqual(['agent_access']);
    h.out.length = 0;
    expect(await h.run(['feature-grant', '--email', 'rana@studio.ps', '--feature', 'agent_access'])).toBe(0);
    expect(h.out).toEqual([`already on: agent_access for ${user.id} (rana@studio.ps)`]);
    h.out.length = 0;
    expect(await h.run(['feature-list', '--feature', 'agent_access'])).toBe(0);
    expect(h.out).toHaveLength(1);
    expect(h.out[0]).toMatch(new RegExp(`^${user.id}\\s+rana@studio\\.ps\\s+\\d{4}-\\d{2}-\\d{2}T`));
    h.out.length = 0;
    expect(await h.run(['feature-revoke', '--email', 'rana@studio.ps', '--feature', 'agent_access'])).toBe(0);
    expect(h.out).toEqual([`revoked: agent_access for ${user.id} (rana@studio.ps)`]);
    h.out.length = 0;
    expect(await h.run(['feature-revoke', '--email', 'rana@studio.ps', '--feature', 'agent_access'])).toBe(0);
    expect(h.out).toEqual([`already off: agent_access for ${user.id} (rana@studio.ps)`]);
    expect(await h.store.features.activeFor(user.id)).toEqual([]);
  });

  it('operator-grant needs a passkey; grants once, revokes once (MUT-459)', async () => {
    const h = harness();
    const user = await person(h, 'basel@studio.ps');
    expect(await h.run(['operator-grant', '--email', 'basel@studio.ps'])).toBe(1);
    expect(h.err).toEqual([expect.stringMatching(/→ 409 CONFLICT: An operator needs a passkey/)]);
    h.err.length = 0;
    await h.store.passkeys.create({
      userId: user.id, credentialId: 'cred-mut459', publicKey: new Uint8Array([1]), signCount: 0, transports: ['internal'], deviceType: 'multiDevice', backedUp: true,
      aaguid: '00000000-0000-0000-0000-000000000000', name: 'iCloud Keychain', at: new Date(), limit: 10, audit: [],
    });
    expect(await h.run(['operator-grant', '--email', 'basel@studio.ps'])).toBe(0);
    expect(h.out).toEqual([`operator: ${user.id} (basel@studio.ps)`]);
    expect((await h.store.users.getById(user.id))!.operatorAt).not.toBeNull();
    h.out.length = 0;
    expect(await h.run(['operator-grant', '--email', 'basel@studio.ps'])).toBe(0);
    expect(h.out).toEqual([`already an operator: ${user.id} (basel@studio.ps)`]);
    h.out.length = 0;
    expect(await h.run(['operator-revoke', '--email', 'basel@studio.ps'])).toBe(0);
    expect(h.out).toEqual([`no longer an operator: ${user.id} (basel@studio.ps)`]);
    h.out.length = 0;
    expect(await h.run(['operator-revoke', '--email', 'basel@studio.ps'])).toBe(0);
    expect(h.out).toEqual([`not an operator: ${user.id} (basel@studio.ps)`]);
    expect((await h.store.users.getById(user.id))!.operatorAt).toBeNull();
  });

  it('feature-list says so when nobody holds the flag (review D5)', async () => {
    const h = harness();
    expect(await h.run(['feature-list', '--feature', 'agent_access'])).toBe(0);
    expect(h.out).toEqual(['no one holds agent_access']);
  });

  it('feature commands need --feature, and the server refuses an unknown one', async () => {
    const h = harness();
    await person(h, 'rana@studio.ps');
    expect(await h.run(['feature-grant', '--email', 'rana@studio.ps'])).toBe(1);
    expect(h.err[0]).toMatch(/--feature/);
    expect(await h.run(['feature-list'])).toBe(1);
    h.err.length = 0;
    expect(await h.run(['feature-grant', '--email', 'rana@studio.ps', '--feature', 'time_travel'])).toBe(1);
    expect(h.err).toEqual([expect.stringMatching(/→ 422 VALIDATION_FAILED: Unknown feature: time_travel$/)]);
  });

  it('billing-grant needs exactly one target', async () => {
    const h = harness();
    expect(await h.run(['billing-grant', '--tier', 'FIRM', '--reason', 'x'])).toBe(1);
    expect(h.err).toEqual(['give exactly one of --email and --organization-id']);
  });

  it('billing-link ties a customer to a person; billing-unlinked lists those still unmatched', async () => {
    const h = harness();
    await person(h, 'rana@studio.ps');
    await h.store.billing.saveAccount({ stripeCustomerId: 'cus_LEFT', userId: null, country: null, currency: 'USD', at: new Date(), linkAudit: [] });
    expect(await h.run(['billing-link', '--customer', 'cus_P01', '--email', 'rana@studio.ps', '--currency', 'ILS'])).toBe(0);
    expect(h.out).toEqual(['cus_P01 linked to rana@studio.ps (ILS)']);
    h.out.length = 0;
    expect(await h.run(['billing-unlinked'])).toBe(0);
    expect(h.out).toEqual([expect.stringMatching(/^cus_LEFT USD: seen /)]);
  });

  it('billing-reconcile runs the Stripe reconcile now and prints what needs the operator (MUT-360)', async () => {
    const off = harness();
    expect(await off.run(['billing-reconcile'])).toBe(1);
    expect(off.err.join('\n')).toContain('BILLING_NOT_CONFIGURED');

    const stripe = new FakeStripeGateway(() => new Date());
    stripe.products.set('prod_F', stripeObjects.product('prod_F', 'freelancer'));
    stripe.products.set('prod_X', stripeObjects.product('prod_X', null));
    stripe.customers.set('cus_1', stripeObjects.customer('cus_1'));
    stripe.subscriptions.set('sub_1', stripeObjects.subscription({ id: 'sub_1', customer: 'cus_1', product: 'prod_F' }));
    stripe.subscriptions.set('sub_2', stripeObjects.subscription({ id: 'sub_2', customer: 'cus_1', product: 'prod_X' }));
    const h = harness({ stripe: { webhookGateway: stripe, reconcileGateway: stripe } });
    expect(await h.run(['billing-reconcile'])).toBe(0);
    expect(h.out).toEqual(['checked 2, changed 1, unlinked 1, pruned 0', '  sub_2: UNKNOWN_TIER']);
  });

  it('billing-status prints the person’s Stripe mirror and each profile with and without grants (MUT-360 review)', async () => {
    const h = harness();
    await person(h, 'nour@studio.ps');
    expect(await h.run(['billing-status', '--email', 'nour@studio.ps'])).toBe(0);
    expect(h.out[0]).toMatch(/^nour@studio\.ps \(/);
    expect(h.out).toContain('  no Stripe customer linked');
    expect(h.out).toContain('  no subscription');
    expect(h.out.some((l) => /^ {2}profile .+: now READ_ONLY NONE · without grants READ_ONLY NONE$/.test(l))).toBe(true);
  });

  it('billing-status asks to confirm a payer billed outside the consumer countries with no tax ID (MUT-362 D9)', async () => {
    const checkout = new FakeCheckoutGateway();
    const stripe = new FakeStripeGateway(() => new Date());
    // A country list (the shipped file says "*" since MUT-418, which opens every country and flags nobody).
    const billingCountries = parseBillingCountries({ consumerCountries: ['IL'], customTaxIdCountries: ['IL', 'JO'] });
    const h = harness({ paymentsOpen: true, stripe: { webhookGateway: stripe, reconcileGateway: stripe, checkoutGateway: checkout }, billingCountries });
    const user = await person(h, 'rana@studio.ps');
    await h.store.billing.saveAccount({ stripeCustomerId: 'cus_jo', userId: user.id, country: 'JO', currency: 'USD', at: new Date(), linkAudit: [] });
    expect(await h.run(['billing-status', '--email', 'rana@studio.ps'])).toBe(0);
    expect(h.out).toContain('  CHECK cus_jo: billed in JO, not open to consumers, and no tax ID — confirm it is a business');
  });

  it('billing-uncovered lists active people the lapse gate would hold, and says so when nobody is (MUT-361)', async () => {
    const h = harness();
    const user = await person(h, 'lina@studio.ps');
    expect(await h.run(['billing-uncovered'])).toBe(0);
    expect(h.out.some((l) => /^READ_ONLY NONE {2}.+: lina@studio\.ps$/.test(l))).toBe(true);
    expect(h.out.at(-1)).toMatch(/^1 profile\(s\): 1 NONE\./);

    await h.store.billing.createGrant({ id: randomUUID(), userId: user.id, organizationId: null, tier: 'FREELANCER', reason: 'pre-billing', expiresAt: null, grantedBy: 'test', at: new Date(), audit: [] });
    h.out.length = 0;
    expect(await h.run(['billing-uncovered'])).toBe(0);
    expect(h.out).toEqual(['Nobody active is held read-only or locked.']);
  });

  it('billing-trial-mail --dry-run lists who would get what and mails nothing (MUT-419)', async () => {
    const stripe = new FakeStripeGateway(() => new Date());
    const outbox = new MemoryMailTransport();
    const store = new MemoryLedgerStore();
    const mailer = createMailer({ transport: outbox, store, logger: pino({ level: 'silent' }), now: () => new Date(), fromAddress: 'no-reply@mail.example.test', replyTo: null, limits: { daily: 500, securityReserve: 50, perRecipient: 3 } });
    const h = harness({ store, mailer, paymentsOpen: true, stripe: { webhookGateway: stripe, reconcileGateway: stripe }, billingGate: true });
    const user = await person(h, 'nour@studio.ps');
    await h.store.billing.setTrialStart(user.id, new Date(Date.now() - 36 * 24 * 3_600_000));

    expect(await h.run(['billing-trial-mail', '--dry-run'])).toBe(0);
    expect(h.out).toContain('would send  ended  nour@studio.ps');
    expect(h.out.at(-1)).toBe('Dry run: 1 would be mailed; skipped 0 paying, 0 covered, 0 with other profiles, 0 suppressed, 0 gate off.');
    expect(outbox.list()).toHaveLength(0);
  });

  it('billing-renewal-mail --dry-run lists the launch-offer renewals it would tell, and mails nothing (MUT-525)', async () => {
    const stripe = new FakeStripeGateway(() => new Date());
    const checkout = new FakeCheckoutGateway();
    const outbox = new MemoryMailTransport();
    const store = new MemoryLedgerStore();
    const mailer = createMailer({ transport: outbox, store, logger: pino({ level: 'silent' }), now: () => new Date(), fromAddress: 'no-reply@mail.example.test', replyTo: null, limits: { daily: 500, securityReserve: 50, perRecipient: 3 } });
    const h = harness({ store, mailer, paymentsOpen: true, stripe: { webhookGateway: stripe, reconcileGateway: stripe, checkoutGateway: checkout } });
    const user = await person(h, 'rana@studio.ps');
    const periodEnd = new Date(Date.now() + 20 * 24 * 3_600_000);
    await store.billing.saveAccount({ stripeCustomerId: 'cus_cli', userId: user.id, country: 'IL', currency: 'ILS', at: new Date(), linkAudit: [] });
    await store.billing.saveSubscription({ stripeCustomerId: 'cus_cli', stripeSubscriptionId: 'sub_cli', tier: 'FREELANCER', organizationId: null, status: 'active', currentPeriodEnd: periodEnd, cancelAtPeriodEnd: false, priceLookupKey: 'freelancer_list_yearly_ils', founderUntil: null, offerId: 'launch-2026', stripeUpdatedAt: new Date(), at: new Date(), audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null } });
    checkout.renewals.set('sub_cli', { status: 'active', cancelAtPeriodEnd: false, currentPeriodEnd: periodEnd, firstPaidPeriod: true, unitAmount: 29000, currency: 'ILS', lookupKey: 'freelancer_list_yearly_ils' });

    expect(await h.run(['billing-renewal-mail', '--dry-run'])).toBe(0);
    expect(h.out).toContain(`would send  ${periodEnd.toISOString().slice(0, 10)}  sub_cli  rana@studio.ps`);
    expect(h.out.at(-1)).toBe('Dry run: 1 would be mailed; skipped 0 gone, 0 notActive, 0 cancelling, 0 notFirstYear, 0 notListPrice, 0 suppressed.');
    expect(outbox.list()).toHaveLength(0);
  });

  it('billing-trial-mail sends, then reports the same day as already sent (MUT-419)', async () => {
    const stripe = new FakeStripeGateway(() => new Date());
    const outbox = new MemoryMailTransport();
    const store = new MemoryLedgerStore();
    const mailer = createMailer({ transport: outbox, store, logger: pino({ level: 'silent' }), now: () => new Date(), fromAddress: 'no-reply@mail.example.test', replyTo: null, limits: { daily: 500, securityReserve: 50, perRecipient: 3 } });
    const h = harness({ store, mailer, paymentsOpen: true, stripe: { webhookGateway: stripe, reconcileGateway: stripe }, billingGate: true });
    const user = await person(h, 'omar@studio.ps');
    await h.store.billing.setTrialStart(user.id, new Date(Date.now() - 28 * 24 * 3_600_000));

    expect(await h.run(['billing-trial-mail'])).toBe(0);
    expect(h.out).toContain('sent  ending-soon  omar@studio.ps');
    expect(h.out.at(-1)).toBe('Sent 1, already sent 0, not sent 0; skipped 0 paying, 0 covered, 0 with other profiles, 0 suppressed, 0 gate off.');
    h.out.length = 0;
    expect(await h.run(['billing-trial-mail'])).toBe(0);
    expect(h.out).toContain('duplicate  ending-soon  omar@studio.ps');
    expect(outbox.list({ to: 'omar@studio.ps' })).toHaveLength(1);
  });

  it('accounts-purge --dry-run lists who would be deleted and changes nothing; without it, deletes them (MUT-333)', async () => {
    const store = new MemoryLedgerStore();
    const h = harness({ store });
    const user = await person(h, 'leaving@studio.ps');
    const longAgo = new Date(Date.now() - 31 * 24 * 3_600_000);
    const session = await store.sessions.create({ userId: user.id, tokenDigest: 'd'.repeat(64), kind: 'cookie', at: longAgo, idleExpiresAt: new Date(), absoluteExpiresAt: new Date(), userAgent: null });
    await store.users.requestClosure({ userId: user.id, at: longAgo, deleteAfter: new Date(longAgo.getTime() + 30 * 24 * 3_600_000), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });

    expect(await h.run(['accounts-purge', '--dry-run'])).toBe(0);
    expect(h.out).toContain(`would-purge  ${user.id}  delete 1 profile(s), pass 0 to a co-owner, leave 0, 0 Stripe customer(s)`);
    expect(h.out.at(-1)).toBe('1 closing, 1 due. Dry run: 1 would be deleted.');
    expect(await store.users.getById(user.id)).not.toBeNull();

    h.out.length = 0;
    expect(await h.run(['accounts-purge'])).toBe(0);
    expect(h.out.at(-1)).toBe("1 closing, 1 due. Deleted 1, skipped 0, failed 0; bucket prefixes emptied 0, still queued 1; closed profiles' issued documents deleted after 7 years: 0.");
    expect(await store.users.getById(user.id)).toBeNull();
  });

  it('billing-status flags nobody while every country is open to consumers (MUT-418)', async () => {
    const checkout = new FakeCheckoutGateway();
    const stripe = new FakeStripeGateway(() => new Date());
    const h = harness({ paymentsOpen: true, stripe: { webhookGateway: stripe, reconcileGateway: stripe, checkoutGateway: checkout } });
    const user = await person(h, 'rana@studio.ps');
    await h.store.billing.saveAccount({ stripeCustomerId: 'cus_jo', userId: user.id, country: 'JO', currency: 'USD', at: new Date(), linkAudit: [] });
    expect(await h.run(['billing-status', '--email', 'rana@studio.ps'])).toBe(0);
    expect(h.out.some((line) => line.includes('CHECK'))).toBe(false);
  });
});


describe('signups:review (MUT-367)', () => {
  /** A self-service signup from gmail.com, redeemed: PENDING_REVIEW with its review row, as the routes write it. */
  async function pendingSignup(store: MemoryLedgerStore, email: string) {
    const at = new Date();
    const link = await store.accountSetup.issueSignup({ email, locale: 'en', tokenDigest: 'e'.repeat(60) + email.length.toString().padStart(4, '0'), at, expiresAt: new Date(at.getTime() + 86_400_000), domainClass: 'WEBMAIL', domainReasons: ['webmail'] });
    const created = await store.accountSetup.redeemSignup({
      tokenDigest: link.tokenDigest,
      passwordHash: 'x',
      at,
      displayName: 'Rana',
      personal: { name: 'Personal', slug: `personal-${email.length}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      status: 'PENDING_REVIEW',
      review: { domain: 'gmail.com', classification: 'WEBMAIL', reasons: ['webmail'] },
      trialStartsAt: null,
      terms: { version: CURRENT_TERMS.version, locale: 'en', textSha256: 'f'.repeat(64), surface: 'portal', clientRelease: null },
      auditFor: () => [],
    });
    return created!.user;
  }

  it('lists the queue, approves by address, and says when nothing waits', async () => {
    const h = harness();
    expect(await h.run(['signup-reviews'])).toBe(0);
    expect(h.out.at(-1)).toBe('no signups waiting for review');
    const user = await pendingSignup(h.store, 'rana@gmail.com');
    expect(await h.run(['signup-reviews'])).toBe(0);
    expect(h.out.join('\n')).toMatch(/rana@gmail\.com — WEBMAIL webmail — waiting since /);
    expect(await h.run(['signup-reviews', '--approve', 'rana@gmail.com'])).toBe(0);
    expect(h.out.at(-1)).toMatch(/^rana@gmail\.com approved: .* \(mail: disabled\)$/);
    expect((await h.store.users.getById(user.id))?.status).toBe('ACTIVE');
    // Decided: a second decision is refused, and named.
    expect(await h.run(['signup-reviews', '--decline', 'rana@gmail.com'])).toBe(1);
    expect(h.err.at(-1)).toMatch(/409 CONFLICT/);
  });

  it('MUT-737: release-pending-signups lists by default, releases on Starter with --apply, mails once, and re-runs clean', async () => {
    const h = harness({ store: new MemoryLedgerStore({ starterPlan: true }) });
    const rana = await pendingSignup(h.store, 'rana@gmail.com');
    const omar = await pendingSignup(h.store, 'omar.k@gmail.com');
    expect(await h.run(['release-pending-signups'])).toBe(0);
    expect(h.out.join('\n')).toMatch(/rana@gmail\.com — WEBMAIL webmail — waiting since /);
    expect(h.out.at(-1)).toBe('2 waiting; dry run, nothing changed. Release them: --apply');
    expect((await h.store.users.getById(rana.id))?.status).toBe('PENDING_REVIEW');

    expect(await h.run(['release-pending-signups', '--apply'])).toBe(0);
    expect(h.out.join('\n')).toMatch(/rana@gmail\.com released on Starter \(mail: disabled\)/);
    expect(h.out.at(-1)).toBe('2 released, 0 failed');
    for (const id of [rana.id, omar.id]) {
      expect((await h.store.users.getById(id))?.status).toBe('ACTIVE');
      expect((await h.store.billing.summaryOf(id)).trialStartedAt).toBeNull();
    }
    expect(await h.run(['release-pending-signups', '--apply'])).toBe(0);
    expect(h.out.at(-1)).toBe('0 released, 0 failed');
  });

  it('MUT-737: release-pending-signups --apply exits 1 when the server refuses (STARTER_PLAN off)', async () => {
    const h = harness();
    await pendingSignup(h.store, 'rana@gmail.com');
    expect(await h.run(['release-pending-signups', '--apply'])).toBe(1);
    expect(h.out.join('\n')).toMatch(/rana@gmail\.com failed: .*409 CONFLICT/);
    expect(h.out.at(-1)).toBe('0 released, 1 failed');
  });

  it('declines by address, deleting the empty account; both flags at once is refused', async () => {
    const h = harness();
    const user = await pendingSignup(h.store, 'omar.k@gmail.com');
    expect(await h.run(['signup-reviews', '--approve', 'omar.k@gmail.com', '--decline', 'omar.k@gmail.com'])).toBe(1);
    expect(await h.run(['signup-reviews', '--decline', 'omar.k@gmail.com'])).toBe(0);
    expect(h.out.at(-1)).toMatch(/^omar\.k@gmail\.com declined: /);
    expect(await h.store.users.getById(user.id)).toBeNull();
  });
});

describe('accountant-create (accountant channel, MUT-762)', () => {
  const create = ['accountant-create', '--email', 'Dana@Books.ps', '--name', 'Dana Books', '--currency', 'ILS', '--timezone', 'Asia/Jerusalem'];

  it('creates the person, approves them to create customers with the default limits, and prints the one-time link', async () => {
    const h = harness();
    expect(await h.run(create)).toBe(0);
    const user = (await h.store.users.findByEmail('dana@books.ps'))!;
    expect(user.passwordHash).toBeNull();
    expect(user.accountantAt).not.toBeNull();
    expect(await h.store.provision.approvalOf(user.id)).toEqual({ enabled: true, createLimitPerDay: null, lookupLimitPerDay: null });
    const text = h.out.join('\n');
    expect(text).toContain(user.id);
    expect(text).toContain('approved to create customers: 50 a day, 100 address checks a day');
    expect(links(h.out)).toHaveLength(1);
  });

  it('forwards --create-limit and --lookup-limit, and audits the approval on the personal profile with no actor id', async () => {
    const h = harness();
    expect(await h.run([...create, '--create-limit', '20', '--lookup-limit', '300'])).toBe(0);
    const user = (await h.store.users.findByEmail('dana@books.ps'))!;
    expect(await h.store.provision.approvalOf(user.id)).toEqual({ enabled: true, createLimitPerDay: 20, lookupLimitPerDay: 300 });
    expect(h.out.join('\n')).toContain('approved to create customers: 20 a day, 300 address checks a day');
    const [membership] = await h.store.memberships.listByUser(user.id);
    const events = (await h.store.audit.list(membership!.organizationId, { action: 'accountant.provisioning_approved' }, { limit: 10, cursor: null })).items;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorType: 'ADMIN', actorId: null, entityId: user.id, metadata: { createLimitPerDay: 20, lookupLimitPerDay: 300 } });
  });

  it('refuses a limit that is not a whole number from 1 to 1000 before creating anyone', async () => {
    const h = harness();
    for (const bad of ['0', '1001', 'many', '2.5']) {
      expect(await h.run([...create, '--create-limit', bad])).toBe(1);
      expect(h.err.at(-1)).toMatch(/--create-limit must be a whole number from 1 to 1000/);
    }
    expect(await h.run([...create, '--lookup-limit', '0'])).toBe(1);
    expect(await h.store.users.findByEmail('dana@books.ps')).toBeNull();
  });

  it('says the account exists but is not approved when the approval fails, and still prints the link', async () => {
    const h = harness();
    const failing = h.store.provision.setApproval;
    h.store.provision.setApproval = async () => null;
    expect(await h.run(create)).toBe(1);
    h.store.provision.setApproval = failing;
    expect(links(h.out)).toHaveLength(1);
    expect(h.err.join('\n')).toMatch(/account dana@books\.ps was created but not approved/);
  });
});

describe('MUT-2268 site-leads (npm run leads:week)', () => {
  it('prints the weekly Pulse line, then counts only', async () => {
    const h = harness();
    const code = await h.run(['site-leads', '--since', '2026-01-01']);
    expect(code).toBe(0);
    expect(h.out).toEqual(['Site sign-ups this week: 0']);
  });

  it('a bad --since is the API’s 422, exit 1', async () => {
    const h = harness();
    expect(await h.run(['site-leads', '--since', 'last-week'])).toBe(1);
    expect(h.err.join('\n')).toContain('VALIDATION_FAILED');
  });
});
