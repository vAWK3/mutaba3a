import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { mailSendId, taggedLink } from '../email/mail-links.js';
import { MAIL_MEASUREMENT_RETENTION_MS, recordMailSend, runMailConversions } from '../email/mail-measurement.js';
import type { UsedFeature } from '../moments/ladder.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import type { LedgerStore } from '../repositories/ports.js';
import { NEWS_JOB_TOKEN, get, harness, json, minutes, operator, optIn, passwordSignIn, person, read, withSession, type Harness } from './helpers/operator-harness.js';
import { linksOf, seen } from '../test/mail-html.js';

/** MUT-2052 (epic MUT-2048, ADR-745): campaign mail, measured: the link door, the daily conversions, Operator › Mail and product news. */
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const PORTAL = 'http://localhost';
const MONTH = '2026-12';
const WEEK = '2026-W44';
const DAY_MINUTES = 24 * 60;
const logger = pino({ level: 'silent' });

const measured = (over: Parameters<typeof harness>[0] = {}) => {
  const events = memoryServerEvents();
  return { h: harness({ mailLinkTracking: true, serverEvents: events, ...over }), events };
};
const named = (events: ReturnType<typeof memoryServerEvents>, name: string) => events.events.filter((e) => e.name === name).map((e) => e.properties);
const tokenOf = (url: string) => url.split('/go/')[1]!;
const open = (h: Harness, token: string, headers: Record<string, string> = {}) => h.app.request(`/v1/mail-links/${token}`, { method: 'POST', headers });
const runJob = (h: Harness) => h.app.request('/jobs/v1/mail/conversions', { method: 'POST', headers: { 'x-job-token': NEWS_JOB_TOKEN } });

async function guideTo(h: Harness, events: ReturnType<typeof memoryServerEvents>, userId: string, feature: UsedFeature = 'portal') {
  const id = mailSendId('weekly-guide', WEEK, userId);
  await recordMailSend({ store: h.store, events, logger }, { id, userId, mail: 'weekly-guide', campaign: WEEK, feature, locale: 'ar', at: h.clock.now });
  return { id, token: tokenOf(taggedLink(PORTAL, PEPPER, id, 1, '/reports?from=mail')) };
}
const campaigns = async (h: Harness, token: string) => (await read(await get(h, '/v1/operator/mail', token))).campaigns;

describe('POST /v1/mail-links/{token}', () => {
  it('answers the link’s path, records the first open once and tells it without the person', async () => {
    const { h, events } = measured();
    const p = await person(h);
    const { token } = await guideTo(h, events, p.id);
    minutes(h, 5);
    for (let i = 0; i < 3; i += 1) {
      const res = await open(h, token);
      expect(res.status).toBe(200);
      expect(await read(res)).toEqual({ path: '/reports?from=mail' });
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    }
    expect(named(events, 'mail_sent')).toEqual([{ mail: 'weekly_guide', campaign: 202644, feature: 'portal' }]);
    expect(named(events, 'mail_link_clicked')).toEqual([{ mail: 'weekly_guide', campaign: 202644, link: 1, feature: 'portal' }]);
    expect(await h.store.mailMeasurement.measurement(7)).toMatchObject([{ sent: 1, clicked: 1 }]);
  });

  it('a tampered link still leads to its page and records nothing; one off the portal leads to /', async () => {
    const { h, events } = measured();
    const p = await person(h);
    const { token } = await guideTo(h, events, p.id);
    minutes(h, 5);
    const [send, , , signature] = token.split('.') as [string, string, string, string];
    expect(await read(await open(h, `${token.slice(0, -4)}AAAA`))).toEqual({ path: '/reports?from=mail' });
    for (const evil of ['//evil.com', '/\\evil.com', 'https://evil.com', '/%2F%2Fevil.com']) {
      const res = await open(h, `${send}.1.${Buffer.from(evil).toString('base64url')}.${signature}`);
      expect(res.status, evil).toBe(200);
      expect(await read(res), evil).toEqual({ path: '/' });
    }
    expect(await read(await open(h, 'nonsense'))).toEqual({ path: '/' });
    expect(await h.store.mailMeasurement.measurement(7)).toMatchObject([{ clicked: 0 }]);
    expect(named(events, 'mail_link_clicked')).toEqual([]);
  });

  it('an open within a minute of the send is a scanner’s and not counted; the person’s own later one is', async () => {
    const { h, events } = measured();
    const p = await person(h);
    const { token } = await guideTo(h, events, p.id);
    h.clock.now = new Date(h.clock.now.getTime() + 59_000);
    expect(await read(await open(h, token))).toEqual({ path: '/reports?from=mail' });
    expect(named(events, 'mail_link_clicked')).toEqual([]);
    expect(await h.store.mailMeasurement.measurement(7)).toMatchObject([{ clicked: 0 }]);
    h.clock.now = new Date(h.clock.now.getTime() + 1_000);
    await open(h, token);
    expect(named(events, 'mail_link_clicked')).toHaveLength(1);
    expect(await h.store.mailMeasurement.measurement(7)).toMatchObject([{ clicked: 1 }]);
  });

  it('over the address’s limit, for an erased person and when the count fails, the link still works', async () => {
    const { h, events } = measured({ mailLinkLimiter: new SlidingWindowRateLimiter(1) });
    const [a, b] = [await person(h), await person(h)];
    const [first, second] = [await guideTo(h, events, a.id), await guideTo(h, events, b.id)];
    minutes(h, 5);
    await open(h, first.token);
    expect(await read(await open(h, second.token))).toEqual({ path: '/reports?from=mail' });
    expect(named(events, 'mail_link_clicked')).toHaveLength(1);
    minutes(h, 5);
    const gone = tokenOf(taggedLink(PORTAL, PEPPER, mailSendId('weekly-guide', WEEK, '99999999-9999-4999-8999-999999999999'), 1, '/capture'));
    expect(await read(await open(h, gone))).toEqual({ path: '/capture' });
    minutes(h, 5);
    h.store.mailMeasurement.sendOf = async () => Promise.reject(new Error('database is away'));
    expect(await read(await open(h, second.token))).toEqual({ path: '/reports?from=mail' });
  });

  it('with MAIL_LINK_TRACKING off it leads to the page and records nothing; the job checks nothing', async () => {
    const { h, events } = measured({ mailLinkTracking: false });
    const p = await person(h);
    const { token } = await guideTo(h, events, p.id);
    minutes(h, 5);
    expect(await read(await open(h, token))).toEqual({ path: '/reports?from=mail' });
    expect(named(events, 'mail_link_clicked')).toEqual([]);
    expect(await h.store.mailMeasurement.measurement(7)).toMatchObject([{ clicked: 0 }]);
    expect(await read(await runJob(h))).toEqual({ enabled: false, checked: 0, converted: 0, closed: 0, failed: 0 });
  });
});

describe('POST /jobs/v1/mail/conversions', () => {
  it('needs the job token', async () => {
    expect((await measured().h.app.request('/jobs/v1/mail/conversions', { method: 'POST' })).status).toBe(401);
  });

  it('counts a first use on day 3 on that day’s run, once; one on day 9 never, its send closed on day 8', async () => {
    const { h, events } = measured();
    const [third, ninth, never] = [await person(h), await person(h), await person(h)];
    const sends = new Map<string, string>();
    for (const p of [third, ninth, never]) sends.set(p.id, (await guideTo(h, events, p.id)).id);
    const runs: Array<{ converted: number; closed: number }> = [];
    for (let day = 1; day <= 10; day += 1) {
      minutes(h, DAY_MINUTES);
      // Opening a browser session is how a person uses the portal, the feature these guides teach.
      if (day === 3) await passwordSignIn(h, third.email, third.password);
      if (day === 9) await passwordSignIn(h, ninth.email, ninth.password);
      runs.push(await read(await runJob(h)));
    }
    expect(runs.map((r) => r.converted)).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
    expect(runs.map((r) => r.closed)).toEqual([0, 0, 0, 0, 0, 0, 0, 2, 0, 0]);
    expect(named(events, 'mail_converted')).toEqual([{ mail: 'weekly_guide', campaign: 202644, feature: 'portal', days: 3 }]);
    expect(await h.store.mailMeasurement.sendOf(sends.get(ninth.id)!)).toMatchObject({ convertedAt: null, conversionClosedAt: expect.any(Date) });
    expect(await h.store.mailMeasurement.measurement(7)).toMatchObject([{ sent: 3, converted: 1 }]);
  });

  it('one person who can’t be read does not stop the others', async () => {
    const { h, events } = measured();
    const [a, b] = [await person(h), await person(h)];
    for (const p of [a, b]) {
      await guideTo(h, events, p.id);
      await passwordSignIn(h, p.email, p.password);
    }
    const usage = h.store.reminders.ladderUsage;
    const store = Object.assign(Object.create(h.store) as LedgerStore, { reminders: { ...h.store.reminders, ladderUsage: async (userId: string, ids: readonly string[]) => (userId === a.id ? Promise.reject(new Error('away')) : usage(userId, ids)) } });
    expect(await runMailConversions({ store, events, logger }, new Date(h.clock.now.getTime() + 60_000))).toEqual({ checked: 2, converted: 1, closed: 0, failed: 1 });
  });
});

describe('Operator › Mail', () => {
  it('is the operator’s alone, and says whether measuring is on', async () => {
    const { h } = measured({ mailLinkTracking: false });
    const p = await person(h);
    expect((await get(h, '/v1/operator/mail')).status).toBe(401);
    expect((await get(h, '/v1/operator/mail', await passwordSignIn(h, p.email, p.password))).status).toBe(404);
    const op = await operator(h);
    expect(await read(await get(h, '/v1/operator/mail', op.token))).toEqual({ enabled: false, campaigns: [] });
  });
});

describe('product news with MAIL_LINK_TRACKING', () => {
  const DRAFT = {
    subject: { ar: 'قراءة الإيصالات تلقائيًا', en: 'Receipts now read themselves', he: '' },
    body: { ar: `صوّر الإيصال [افتح](${PORTAL}/capture) أو [الموقع](https://example.test/help) أو [التقارير](${PORTAL}/reports)`, en: `Open [Capture](${PORTAL}/capture)`, he: '' },
    features: [],
  };
  async function sendNews(h: Harness) {
    const op = await operator(h);
    expect((await h.app.request(`/v1/operator/product-news/${MONTH}`, json(DRAFT, withSession(op.token), 'PUT'))).status).toBe(200);
    expect((await h.app.request(`/v1/operator/product-news/${MONTH}/approve`, json({}, withSession(op.token)))).status).toBe(200);
    const run = await read(await h.app.request(`/v1/operator/product-news/${MONTH}/send`, json({}, withSession(op.token))));
    expect(run).toMatchObject({ status: 'sent' });
    return op;
  }

  it('tags only the portal’s links, shows their plain address, records the send, and both campaigns reach Operator › Mail', async () => {
    const { h, events } = measured({ productNews: { enabled: true, hebrew: false } });
    const p = await person(h);
    await optIn(h, p.id);
    await guideTo(h, events, p.id, 'scan');
    minutes(h, 1);
    const op = await sendNews(h);
    const mail = h.outbox.list().find((m) => m.template === 'product-news' && m.to === p.email)!;
    const hrefs = [...mail.html.matchAll(/href="(http:\/\/localhost\/go\/[^"]+)"/g)].map((m) => m[1]!);
    expect(hrefs).toHaveLength(2);
    expect(linksOf(mail.html).find((a) => a.href === hrefs[0])?.label).toBe(`${PORTAL}/capture`);
    expect(seen(mail.html)).toContain('https://example.test/help');
    expect(mail.text).toContain(`${PORTAL}/capture`);
    minutes(h, 5);
    expect(await read(await open(h, tokenOf(hrefs[1]!)))).toEqual({ path: '/reports' });
    // Links are numbered by their place in the mail, the website's included.
    expect(named(events, 'mail_link_clicked')).toEqual([{ mail: 'product_news', campaign: 202612, link: 3 }]);
    expect(named(events, 'mail_sent')).toContainEqual({ mail: 'product_news', campaign: 202612 });
    expect(await campaigns(h, op.token)).toEqual([
      { mail: 'product-news', campaign: MONTH, sent: 1, bounced: 0, clicked: 1, converted: 0, optedOut: 0, lastSentAt: expect.any(String) },
      { mail: 'weekly-guide', campaign: WEEK, sent: 1, bounced: 0, clicked: 0, converted: 0, optedOut: 0, lastSentAt: expect.any(String) },
    ]);
    // The mail's own one-click opt-out, after it was sent.
    const oneClick = /<([^>]+)>/.exec(mail.headers!['List-Unsubscribe']!)![1]!.replace(PORTAL, '');
    expect((await h.app.request(oneClick, { method: 'POST' })).status).toBe(200);
    expect((await campaigns(h, op.token))[0]).toMatchObject({ mail: 'product-news', optedOut: 1 });
  });

  // Since the shared design (d87c0cb9c) the text part also prints the measuring link under the sentence. Turns red,
  // to be made an ordinary `it`, when that is fixed.
  it.fails('MUT-2884: the text part shows the plain address only', async () => {
    const { h, events } = measured({ productNews: { enabled: true, hebrew: false } });
    const p = await person(h);
    await optIn(h, p.id);
    await guideTo(h, events, p.id, 'scan');
    minutes(h, 1);
    await sendNews(h);
    const mail = h.outbox.list().find((m) => m.template === 'product-news' && m.to === p.email)!;
    expect(mail.text).not.toContain('/go/');
  });

  it('off: plain addresses, no link of ours, nothing recorded', async () => {
    const { h, events } = measured({ mailLinkTracking: false, productNews: { enabled: true, hebrew: false } });
    const p = await person(h);
    await optIn(h, p.id);
    const op = await sendNews(h);
    const mail = h.outbox.list().find((m) => m.template === 'product-news' && m.to === p.email)!;
    expect(mail.html).not.toContain('/go/');
    expect(seen(mail.html)).toContain(`${PORTAL}/capture`);
    expect(mail.text).toContain(`${PORTAL}/capture`);
    expect(named(events, 'mail_sent')).toEqual([]);
    expect(await campaigns(h, op.token)).toEqual([]);
  });
});

describe('retention', () => {
  it('keeps 13 months', () => {
    expect(MAIL_MEASUREMENT_RETENTION_MS / 86_400_000).toBe(395);
  });
});
