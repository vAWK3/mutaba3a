import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { keyDigestOf } from '../key-digest.js';
import { createMailHealth, MAIL_HEALTH_CACHE_MS, MAIL_HEALTH_WINDOW_MS, MAIL_UNHEALTHY } from '../mail-health.js';

/** MUT-889: recovery is offered only while the mailer can send it. */
const T0 = new Date('2026-12-12T10:00:00Z');
const MIN = 60_000;

function harness(dailyCap = 100) {
  const store = new MemoryLedgerStore();
  let clock = T0;
  const lines: Array<{ level: number; msg: string }> = [];
  const logger = pino({ level: 'info' }, { write: (line: string) => { lines.push(JSON.parse(line) as { level: number; msg: string }); } });
  const health = createMailHealth({ store, logger, now: () => clock, dailyCap });
  /** One send-log row at the current clock: sent, or failed with the stored error. */
  async function send(error: string | null) {
    const at = clock;
    const claim = await store.email.claimDelivery({ keyDigest: keyDigestOf(randomUUID()), recipientDigest: randomUUID(), template: 'password-reset', locale: 'en', at, since: new Date(at.getTime() - 86_400_000), staleBefore: new Date(at.getTime() - 600_000), limit: { total: 10_000, perRecipient: null } });
    if (claim.status !== 'claimed') throw new Error('expected a claim');
    await store.email.finishDelivery(claim.id, error === null ? { providerId: 'p', at } : { error, uncertain: false, at });
  }
  return { health, lines, send, advance: (ms: number) => { clock = new Date(clock.getTime() + ms); } };
}

describe('mail health (MUT-889)', () => {
  it('is healthy with no deliveries', async () => {
    expect(await harness().health.healthy()).toBe(true);
  });

  it('is unhealthy when 3 of the last 5 sends were refused for our account (401/403)', async () => {
    const h = harness();
    await h.send(null);
    for (let i = 0; i < 3; i++) {
      h.advance(MIN);
      await h.send('refused: Resend answered 403: domain is not verified');
    }
    expect(await h.health.healthy()).toBe(false);
    expect(h.lines.filter((l) => l.msg === MAIL_UNHEALTHY)).toHaveLength(1);
  });

  it('two refusals are not enough, and a refused address (a 4xx about one mail) is not the mailer’s fault', async () => {
    const h = harness();
    await h.send('refused: x');
    await h.send('refused: x');
    for (let i = 0; i < 4; i++) await h.send('rejected: Resend answered 422');
    expect(await h.health.healthy()).toBe(true);
  });

  it('a send that succeeds after the refusals makes it healthy again, once the cache has expired', async () => {
    const h = harness();
    for (let i = 0; i < 3; i++) await h.send('refused: x');
    expect(await h.health.healthy()).toBe(false);
    h.advance(10_000);
    await h.send(null);
    expect(await h.health.healthy()).toBe(false); // still cached
    h.advance(MAIL_HEALTH_CACHE_MS);
    expect(await h.health.healthy()).toBe(true);
  });

  it('is healthy again when the 30-minute window passes', async () => {
    const h = harness();
    for (let i = 0; i < 3; i++) await h.send('refused: x');
    expect(await h.health.healthy()).toBe(false);
    h.advance(MAIL_HEALTH_WINDOW_MS + MIN);
    expect(await h.health.healthy()).toBe(true);
  });

  it('is unhealthy while the rolling day holds as many sends as the daily cap', async () => {
    const h = harness(3);
    for (let i = 0; i < 3; i++) await h.send(null);
    expect(await h.health.healthy()).toBe(false);
  });

  it('logs the withheld state once per window, not per read', async () => {
    const h = harness();
    for (let i = 0; i < 3; i++) await h.send('refused: x');
    await h.health.healthy();
    h.advance(2 * MIN);
    await h.health.healthy();
    expect(h.lines.filter((l) => l.msg === MAIL_UNHEALTHY)).toHaveLength(1);
    h.advance(MAIL_HEALTH_WINDOW_MS);
    await h.send('refused: x');
    await h.health.healthy();
    expect(h.lines.filter((l) => l.msg === MAIL_UNHEALTHY).length).toBeGreaterThanOrEqual(1);
  });

  it('keeps recovery offered when the send log cannot be read', async () => {
    const store = new MemoryLedgerStore();
    store.email.recentOutcomes = async () => { throw new Error('down'); };
    const broken = createMailHealth({ store, logger: pino({ level: 'silent' }), now: () => T0, dailyCap: 10 });
    expect(await broken.healthy()).toBe(true);
  });
});
