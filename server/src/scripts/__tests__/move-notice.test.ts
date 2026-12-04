import { describe, expect, it } from 'vitest';
import type { SendResult } from '../../email/ports.js';
import { MOVE_NOTICE_APPROVED } from '../../email/templates/copy.js';
import { renderMail } from '../../email/templates/index.js';
import { localeOf, parseDay, runMoveNotice, type MoveNoticeRecipient } from '../move-notice.js';

/**
 * MUT-1212 (AC7): the move notice. A dry run by default; a send needs Basel's approval of the words and --yes; every
 * person gets it once (their own idempotency key), in their language; the day's cap stops it with a count left.
 */
const DAY = { year: 2026, month: 12, day: 12 };
const PEOPLE: MoveNoticeRecipient[] = [
  { id: 'u1', email: 'a@studio.example', locale: 'ar' },
  { id: 'u2', email: 'b@studio.example', locale: 'he' },
  { id: 'u3', email: 'c@studio.example', locale: 'en' },
];

function harness(results: SendResult[] = [], approved = true) {
  const lines: string[] = [];
  const errors: string[] = [];
  const sent: { to: string; locale: string; idempotencyKey: string }[] = [];
  let built = 0;
  const deps = {
    approved,
    out: (l: string) => lines.push(l),
    err: (l: string) => errors.push(l),
    recipients: async () => PEOPLE,
    mailer: async () => {
      built++;
      return {
        send: async (input: { to: string; locale: string; idempotencyKey: string }) => {
          sent.push({ to: input.to, locale: input.locale, idempotencyKey: input.idempotencyKey });
          return results.shift() ?? ({ status: 'sent', id: 'm' } as SendResult);
        },
      };
    },
  };
  return { deps, lines, errors, sent, built: () => built };
}
const OPTS = { day: DAY, from: '23:00', to: '00:15', send: false, yes: false };

describe('move:notice (MUT-1212 AC7)', () => {
  it('is a draft until Basel approves the words', () => {
    expect(MOVE_NOTICE_APPROVED).toBe(false);
  });

  it('a dry run counts the accounts by language and shows each subject, and builds no mailer', async () => {
    const h = harness();
    expect(await runMoveNotice(h.deps, OPTS)).toBe(0);
    expect(h.lines[0]).toBe('[move:notice] 3 active accounts: ar 1, en 1, he 1');
    expect(h.lines).toContain('[move:notice] en: MTB3A will be unavailable on December 12, 2026, 23:00–00:15');
    expect(h.built()).toBe(0);
  });

  it('refuses to send unapproved words, and without --yes', async () => {
    const draft = harness([], false);
    expect(await runMoveNotice(draft.deps, { ...OPTS, send: true, yes: true })).toBe(2);
    expect(draft.errors[0]).toMatch(/wording is a draft/);
    expect(draft.built()).toBe(0);
    const unconfirmed = harness();
    expect(await runMoveNotice(unconfirmed.deps, { ...OPTS, send: true })).toBe(1);
    expect(unconfirmed.built()).toBe(0);
  });

  it('sends each person one mail in their language, keyed by the day and the person', async () => {
    const h = harness();
    expect(await runMoveNotice(h.deps, { ...OPTS, send: true, yes: true })).toBe(0);
    expect(h.sent).toEqual([
      { to: 'a@studio.example', locale: 'ar', idempotencyKey: 'move-notice:2026-12-12:u1' },
      { to: 'b@studio.example', locale: 'he', idempotencyKey: 'move-notice:2026-12-12:u2' },
      { to: 'c@studio.example', locale: 'en', idempotencyKey: 'move-notice:2026-12-12:u3' },
    ]);
    expect(h.lines.at(-1)).toBe('[move:notice] sent 3');
  });

  it('stops at the day\'s cap and says how many are left', async () => {
    const h = harness([{ status: 'sent', id: 'm' }, { status: 'capped', scope: 'global' }]);
    expect(await runMoveNotice(h.deps, { ...OPTS, send: true, yes: true })).toBe(3);
    expect(h.errors[0]).toMatch(/2 not sent yet/);
    expect(h.sent).toHaveLength(2);
  });

  it('reads the day and the language strictly', () => {
    expect(parseDay('2026-12-12')).toEqual(DAY);
    expect(parseDay('2026-02-30')).toBeNull();
    expect(parseDay('12/12/2026')).toBeNull();
    expect(localeOf('he')).toBe('he');
    expect(localeOf('fr')).toBe('ar');
  });

  it('the draft names the day, the window and where the data is kept, in every language', () => {
    const vars = { day: DAY, from: '23:00', to: '00:15' };
    expect(renderMail('move-notice', 'ar', vars).text).toMatch(/12 كانون الأول 2026 من الساعة 23:00 حتى الساعة 00:15/);
    expect(renderMail('move-notice', 'he', vars).text).toMatch(/בין 23:00 ל־00:15/);
    for (const l of ['ar', 'en', 'he'] as const) expect(renderMail('move-notice', l, vars).text).toMatch(/Tel Aviv|تل أبيب|תל אביב/);
  });
});
