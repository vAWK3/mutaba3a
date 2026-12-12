import { describe, expect, it } from 'vitest';
import { renderMail } from '../../email/templates/index.js';
import type { SendResult } from '../../email/ports.js';
import { keyOf, runOfficeWriteNotice, sharingLink, type NoticeDeps, type NoticePerson } from '../office-write-notice.js';

/** MUT-1873: the audience, exclusions, idempotency, cap stop, dry run and draft gate, over fakes. */
const person = (id: string, over: Partial<NoticePerson> = {}): NoticePerson => ({ ownerId: id, email: `${id}@x.test`, locale: 'ar', status: 'ACTIVE', closeRequestedAt: null, mailPrefs: null, profileId: `p-${id}`, ...over });
const LINKS = { portalOrigin: 'https://app.example.test/', pepper: 'p'.repeat(32) };

function harness(people: NoticePerson[], over: Partial<NoticeDeps> = {}, results: SendResult[] = []) {
  const sent: { to: string; key: string; vars: unknown; headers?: Record<string, string> | undefined; locale: string }[] = [];
  const claimed = new Set<string>();
  const out: string[] = [];
  const err: string[] = [];
  const events: unknown[] = [];
  const deps: NoticeDeps = {
    people: async () => people,
    sentKeys: async (keys) => new Set(keys.filter((k) => claimed.has(k))),
    mailer: async () => ({
      send: async (input) => {
        if (claimed.has(input.idempotencyKey)) return { status: 'duplicate' };
        const forced = results.shift();
        if (forced) return forced;
        claimed.add(input.idempotencyKey);
        sent.push({ to: input.to, key: input.idempotencyKey, vars: input.vars, headers: input.headers, locale: input.locale });
        return { status: 'sent', id: 'm' };
      },
    }),
    approved: true, out: (l) => out.push(l), err: (l) => err.push(l), event: (e) => events.push(e), links: LINKS, ...over,
  };
  const run = (apply: boolean, limit: number | null = null) => runOfficeWriteNotice(deps, { apply, limit });
  return { run, sent, out, err, events, deps };
}

describe('office write notice (MUT-1873)', () => {
  it('a dry run counts per language and sends nothing, and prints no address', async () => {
    const h = harness([person('a'), person('b', { locale: 'en' }), person('c', { locale: 'he-IL' })]);
    expect(await h.run(false)).toBe(0);
    expect(h.sent).toEqual([]);
    const text = h.out.join('\n');
    expect(text).toContain('3 to mail (ar 1, en 1, he 1)');
    expect(text).toContain('dry run');
    expect(text).not.toContain('@x.test');
  });

  it('apply sends one mail per owner with their Sharing link, the unsubscribe headers and the key; a second apply sends nothing', async () => {
    const h = harness([person('a'), person('b', { locale: 'en' })]);
    expect(await h.run(true)).toBe(0);
    expect(h.sent.map((s) => [s.to, s.key])).toEqual([['a@x.test', keyOf('a')], ['b@x.test', keyOf('b')]]);
    expect((h.sent[0]!.vars as { link: string; offLink: string }).link).toBe('https://app.example.test/p/p-a/profiles/p-a/accountant');
    expect((h.sent[0]!.vars as { offLink: string }).offLink).toContain('/mail-off?mail=accountant-notices#');
    expect(h.sent[0]!.headers?.['List-Unsubscribe']).toBeTruthy();
    expect(h.events).toEqual([{ locale: 'ar' }, { locale: 'en' }]);
    expect(await h.run(true)).toBe(0);
    expect(h.sent).toHaveLength(2);
    expect(h.out.join('\n')).toContain('already-mailed 2');
  });

  it('leaves out inactive, closing and opted-out owners', async () => {
    const h = harness([person('a'), person('i', { status: 'SUSPENDED' }), person('c', { closeRequestedAt: new Date() }), person('o', { mailPrefs: { accountantNotices: 'OFF' } })]);
    await h.run(true);
    expect(h.sent.map((s) => s.to)).toEqual(['a@x.test']);
    expect(h.out.join('\n')).toContain('left out: inactive 1, closing 1, opted-out 1');
  });

  it('--limit caps the batch and reports the rest as not done (exit 3 is not used: the cap is the operator\'s choice)', async () => {
    const h = harness([person('a'), person('b'), person('c')]);
    await h.run(true, 2);
    expect(h.sent).toHaveLength(2);
  });

  it('stops when the day\'s cap is reached', async () => {
    const h = harness([person('a'), person('b')], {}, [{ status: 'capped', scope: 'global' } as SendResult]);
    expect(await h.run(true)).toBe(3);
    expect(h.sent).toEqual([]);
    expect(h.err.join('\n')).toContain('2 not sent yet');
  });

  it('refuses --apply while the wording is a draft or the origins are missing, and still dry-runs', async () => {
    const draft = harness([person('a')], { approved: false });
    expect(await draft.run(true)).toBe(2);
    expect(draft.sent).toEqual([]);
    const noLinks = harness([person('a')]);
    delete (noLinks.deps as { links?: unknown }).links;
    expect(await noLinks.run(true)).toBe(2);
    expect(await draft.run(false)).toBe(0);
  });

  it('links to the profile\'s Sharing page without a doubled slash', () => {
    expect(sharingLink('https://app.example.test//', 'x')).toBe('https://app.example.test/p/x/profiles/x/accountant');
  });
});

describe('office-write-notice template', () => {
  const vars = { link: 'https://app.example.test/p/x/profiles/x/accountant', offLink: 'https://app.example.test/mail-off?mail=accountant-notices#t' };
  it.each([
    ['ar', 'أصبح بإمكان محاسبك الإضافة والتعديل في دفاترك', 'افتح المشاركة', 'يمكنك جعلها للقراءة فقط من المشاركة.'],
    ['en', 'Your accountant can now add and edit in your books', 'Open Sharing', 'You can make it read-only in Sharing.'],
    ['he', 'רואה החשבון שלך יכול עכשיו להוסיף ולערוך בספרים שלך', 'פתיחת שיתוף', 'אפשר להגדיר קריאה בלבד בשיתוף.'],
  ] as const)('%s: approved subject, button and preheader, with the link and the opt-out', (locale, subject, button, preheader) => {
    const mail = renderMail('office-write-notice', locale, vars);
    expect(mail.subject).toBe(subject);
    expect(mail.html).toContain(button);
    expect(mail.html).toContain(preheader);
    expect(mail.html).toContain(vars.link);
    expect(mail.html).toContain(vars.offLink);
    expect(mail.text).toContain(vars.link);
  });
});
