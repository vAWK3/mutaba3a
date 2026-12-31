import { execFileSync } from 'node:child_process';
import { expect } from '@playwright/test';
import { CURRENT_TERMS } from '../../server/src/legal';
import { liveState, mailTo, qaBillingDetails, QA_JOB_TOKEN, SIGNUP_PASSWORD } from './selfService';

/**
 * MUT-1815: an accountant, a client and the conversation between them on the live dev API (support/selfservice-live.mjs:
 * ACCOUNTANT_MESSAGES and ACCOUNTANT_THREADS on), driven as the portal and the phone drive it. Only the mail they cause is
 * opened in a page; the push has no page, and its words are the same copy (server/src/push/messages.ts, unit-tested).
 */

const randomIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 254) + 1).join('.')}`;
const admin = () => ({ 'x-admin-token': liveState().adminToken, 'content-type': 'application/json' });

/** The person's own zone for their account. Quiet hours for these messages are Jerusalem's (rules.ts MESSAGE_TIMEZONE), so `releaseHeldDeliveries` stands for the morning. */
const ZONES = ['Asia/Jerusalem', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Asia/Dubai', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland', 'Pacific/Honolulu'];
export function daytimeZone(now: Date = new Date()): string {
  const minutesIn = (zone: string) => {
    const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now).split(':').map(Number);
    return h! * 60 + m!;
  };
  const zone = ZONES.find((z) => minutesIn(z) >= 10 * 60 && minutesIn(z) <= 19 * 60);
  if (!zone) throw new Error('no zone is mid-day right now');
  return zone;
}

export interface LivePerson {
  id: string;
  email: string;
  name: string;
  cookie: string;
}

/** An account with a password, signed in on the portal's cookie, in `timezone`. */
export async function makePerson(label: string, name: string, locale: 'en' | 'ar', timezone: string): Promise<LivePerson> {
  const { origin } = liveState();
  const email = `qa-${label}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}@business.example`;
  const made = await fetch(`${origin}/admin/v1/users`, { method: 'POST', headers: admin(), body: JSON.stringify({ email, displayName: name, defaultCurrency: 'ILS', timezone, locale }) });
  expect(made.status, `create ${label} ${await made.clone().text()}`).toBe(201);
  const created = (await made.json()) as { user: { id: string }; setupLink: { url: string } };
  const set = await fetch(`${origin}/v1/account-setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp() },
    body: JSON.stringify({ token: new URL(created.setupLink.url).hash.slice(1), password: SIGNUP_PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version }),
  });
  expect(set.ok, `set password ${set.status}`).toBe(true);
  const session = await fetch(`${origin}/v1/sessions`, { method: 'POST', headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp() }, body: JSON.stringify({ email, password: SIGNUP_PASSWORD }) });
  expect(session.status, `sign in ${label}`).toBe(201);
  const cookie = /mut_session=[^;]+/.exec(session.headers.get('set-cookie') ?? '')?.[0];
  expect(cookie, 'a session cookie').toBeTruthy();
  for (const feature of ['accountant_access']) {
    const res = await fetch(`${origin}/admin/v1/users/${created.user.id}/features/${feature}`, { method: 'PUT', headers: admin() });
    expect(res.status, `grant ${feature}`).toBe(200);
  }
  return { id: created.user.id, email, name, cookie: cookie! };
}

/** One call as `who`, the way the portal makes it. */
export async function api<T = Record<string, any>>(who: LivePerson, method: string, path: string, body?: unknown, expected: number[] = [200, 201]): Promise<T> {
  const { origin } = liveState();
  const res = await fetch(`${origin}${path}`, {
    method,
    headers: { cookie: who.cookie, origin, 'x-forwarded-for': randomIp(), 'idempotency-key': crypto.randomUUID(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  expect(expected, `${method} ${path} -> ${res.status} ${text}`).toContain(res.status);
  return (text ? JSON.parse(text) : {}) as T;
}

/** The owner's Business profile, shared with the accountant (invite mailed, accepted by the accountant's own account). */
export async function businessSharedWith(owner: LivePerson, accountant: LivePerson, name: string, timezone: string): Promise<string> {
  const book = await api<{ id: string }>(owner, 'POST', '/v1/profiles', { name, type: 'BUSINESS', defaultCurrency: 'ILS', timezone, billingDetails: qaBillingDetails(name) });
  await api(owner, 'POST', `/v1/profiles/${book.id}/accountants`, { email: accountant.email }, [201]);
  const invite = await mailTo(accountant.email, 'accountant-invite');
  const token = /\/accountant-invite#([A-Za-z0-9_-]{43})/.exec(invite.text)?.[1];
  expect(token, 'the invite link in the mail').toBeTruthy();
  await api(accountant, 'POST', '/v1/accountant-invites/accept', { token }, [200]);
  return book.id;
}

/** MUT-980: the office name the accountant sets for the messages they send. */
export async function setOfficeName(accountant: LivePerson, officeName: string): Promise<void> {
  await api(accountant, 'PUT', '/v1/clients/message-settings', { officeName }, [200]);
}

/** MUT-981: send now to every client book, then run the dispatch job as the minute timer would. */
export async function sendToAllClients(accountant: LivePerson, bodies: { en: string; ar?: string }): Promise<void> {
  const message = { bodies };
  const check = await api<{ recipients: Array<{ profileId: string; excluded: string | null }> }>(accountant, 'POST', '/v1/clients/messages/recipients', { filter: { kind: 'all' }, message });
  const confirmedIds = check.recipients.filter((r) => r.excluded === null).map((r) => r.profileId);
  await api(accountant, 'POST', '/v1/clients/messages', { message, filter: { kind: 'all' }, confirmedIds }, [201]);
  await runDispatch();
}

/** Quiet hours hold push and mail until 08:30 Jerusalem; the morning comes here: the held rows fall due, as the clock would make them. */
export function releaseHeldDeliveries(): void {
  const { container, database } = liveState();
  const sql = `UPDATE accountant_message_deliveries SET "notBefore" = now() - interval '1 minute' WHERE status = 'PENDING' AND "notBefore" IS NOT NULL`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: 'ignore' });
}

export async function runDispatch(): Promise<void> {
  releaseHeldDeliveries();
  const res = await fetch(`${liveState().origin}/jobs/v1/accountant-messages/dispatch`, { method: 'POST', headers: { 'x-job-token': QA_JOB_TOKEN } });
  expect(res.status, 'the dispatch job').toBe(200);
}

/** MUT-1732: the client opens the conversation with the accountant and writes in it. */
export async function clientWrites(client: LivePerson, profileId: string, body: string): Promise<void> {
  const { startable, threads } = await api<{ startable: Array<{ grantId: string }>; threads: Array<{ id: string }> }>(client, 'GET', `/v1/threads?profileId=${profileId}`);
  const threadId = threads[0]?.id ?? (await api<{ id: string }>(client, 'POST', '/v1/threads', { profileId, grantId: startable[0]!.grantId })).id;
  await api(client, 'POST', `/v1/threads/${threadId}/messages`, { body });
  // The mail to the accountant goes out with the dispatch job, as the minute timer runs it.
  await runDispatch();
}
