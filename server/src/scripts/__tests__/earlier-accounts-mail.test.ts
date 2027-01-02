import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EARLIER_FEATURE } from '../../email/templates/copy.js';
import type { SendResult } from '../../email/ports.js';
import { renderMail } from '../../email/templates/index.js';
import { runEarlierAccountsMail, keyOf, signedIn, SETUP_LINK_DAYS, type EarlierDeps, type EarlierPerson } from '../earlier-accounts-mail.js';
import { SENDER_LINE, WORDS, buttonsOf, hrefsOf, linksOf, seen } from '../../test/mail-html.js';

/** MUT-1852: the audience split, the exclusions, idempotency, the cap stop and the dry run, over fakes. */
const BEFORE = new Date('2026-12-20T00:00:00Z');
const person = (id: string, over: Partial<EarlierPerson> = {}): EarlierPerson => ({
  id, email: `${id}@x.test`, locale: 'ar', status: 'ACTIVE', closeRequestedAt: null, passwordHash: null, provisionedAt: null,
  createdAt: new Date('2026-10-01T00:00:00Z'), lastSignInAt: null, sessionCount: 0, mailPrefs: null, offerMail: null, ...over,
});
const LINKS = { portalOrigin: 'https://app.example.test', websiteOrigin: 'https://example.test', stores: { ios: null, android: null }, pepper: 'p'.repeat(32) };

function harness(people: EarlierPerson[], over: Partial<EarlierDeps> = {}, results: SendResult[] = []) {
  const sent: { to: string; template: string; key: string; vars: unknown; headers?: Record<string, string> | undefined; locale: string }[] = [];
  const claimed = new Set<string>();
  const issued: string[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const events: unknown[] = [];
  const deps: EarlierDeps = {
    people: async () => people,
    sentKeys: async (keys) => new Set(keys.filter((k) => claimed.has(k))),
    canEmailReceipts: async (p) => !p.id.startsWith('nr'),
    issueSetupLink: async (p) => { issued.push(p.id); return `https://app.example.test/setup#tok-${p.id}`; },
    mailer: async () => ({
      send: async (input) => {
        if (claimed.has(input.idempotencyKey)) return { status: 'duplicate' };
        const forced = results.shift();
        if (forced) return forced;
        claimed.add(input.idempotencyKey);
        sent.push({ to: input.to, template: input.template, key: input.idempotencyKey, vars: input.vars, headers: input.headers, locale: input.locale });
        return { status: 'sent', id: 'm' };
      },
    }),
    approved: true, out: (l) => out.push(l), err: (l) => err.push(l), event: (e) => events.push(e), links: LINKS, ...over,
  };
  const run = (apply: boolean, limit: number | null = null, only: string | null = null, again = false) => runEarlierAccountsMail(deps, { apply, createdBefore: BEFORE, limit, only, again });
  return { run, sent, issued, out, err, events, claimed, people };
}

describe('earlier accounts mail (MUT-1852)', () => {
  it('signed in means a lastSignInAt or any session', () => {
    expect(signedIn({ lastSignInAt: null, sessionCount: 0 })).toBe(false);
    expect(signedIn({ lastSignInAt: new Date(), sessionCount: 0 })).toBe(true);
    expect(signedIn({ lastSignInAt: null, sessionCount: 2 })).toBe(true);
  });

  it('AC1: a dry run counts per audience and language and sends and issues nothing', async () => {
    const h = harness([person('a'), person('b', { locale: 'en', lastSignInAt: new Date() }), person('c', { locale: 'he', sessionCount: 1 })]);
    expect(await h.run(false)).toBe(0);
    expect(h.sent).toEqual([]);
    expect(h.issued).toEqual([]);
    const text = h.out.join('\n');
    expect(text).toContain('never signed in, earlier-setup: 1 (ar 1, en 0, he 0)');
    expect(text).toContain('signed in, earlier-welcome: 2 (ar 0, en 1, he 1)');
    expect(text).toContain('dry run');
  });

  it('AC2: apply sends one mail per account to the right audience, and a second apply sends and issues nothing', async () => {
    const h = harness([person('a'), person('b', { lastSignInAt: new Date() })]);
    expect(await h.run(true)).toBe(0);
    expect(h.sent.map((s) => [s.to, s.template, s.key])).toEqual([['a@x.test', 'earlier-setup', keyOf('setup', 'a')], ['b@x.test', 'earlier-welcome', keyOf('welcome', 'b')]]);
    expect(h.sent[0]!.vars).toEqual({ link: 'https://app.example.test/setup#tok-a', validDays: SETUP_LINK_DAYS });
    expect(h.sent[1]!.headers?.['List-Unsubscribe']).toBeTruthy();
    expect(h.issued).toEqual(['a']);
    expect(h.events).toEqual([{ audience: 'setup', locale: 'ar' }, { audience: 'welcome', locale: 'ar' }]);
    expect(await h.run(true)).toBe(0);
    expect(h.sent).toHaveLength(2);
    expect(h.issued).toEqual(['a']);
  });

  it('the receipts block goes only to the signed in who can email receipts, and the dry run counts them', async () => {
    const h = harness([person('yes', { lastSignInAt: new Date() }), person('nr1', { lastSignInAt: new Date() })]);
    await h.run(false);
    expect(h.out.join('\n')).toContain('with the receipts-by-email block: 1, without (no plan, switch or verified address): 1');
    await h.run(true);
    const vars = (id: string) => h.sent.find((s) => s.to === `${id}@x.test`)!.vars as { receipts: unknown };
    expect(vars('yes').receipts).toEqual({ address: 'receipts@mtb3a.cloud', guideLink: 'https://example.test/help/receipts-by-email' });
    expect(vars('nr1').receipts).toBeNull();
  });

  it('AC3: opted-out, closing, inactive, unclaimed, later-created and already-welcomed accounts get nothing', async () => {
    const h = harness([
      person('opt', { mailPrefs: { productNews: 'OFF' } }),
      person('offers', { offerMail: 'OFF' }),
      person('closing', { closeRequestedAt: new Date() }),
      person('disabled', { status: 'DISABLED' }),
      person('review', { status: 'PENDING_REVIEW' }),
      person('claim', { provisionedAt: new Date() }),
      person('later', { createdAt: new Date('2026-12-25T00:00:00Z') }),
      person('had', { lastSignInAt: new Date() }),
      person('ok', { lastSignInAt: new Date() }),
    ]);
    h.claimed.add('welcome:had');
    await h.run(true);
    expect(h.sent.map((s) => s.to)).toEqual(['ok@x.test']);
    expect(h.issued).toEqual([]);
  });

  it('stops when the global cap is reached, says how many are left, and a later run finishes', async () => {
    const h = harness([person('a'), person('b'), person('c')], {}, [{ status: 'sent', id: 'x' }, { status: 'capped', scope: 'global' }]);
    expect(await h.run(true)).toBe(3);
    expect(h.err.join('\n')).toContain('2 not sent yet');
    expect(await h.run(true)).toBe(0);
  });

  it('refuses to apply while the wording is a draft, and with --limit sends only that many', async () => {
    const draft = harness([person('a')], { approved: false });
    expect(await draft.run(true)).toBe(2);
    expect(draft.sent).toEqual([]);
    const some = harness([person('a'), person('b'), person('c')]);
    await some.run(true, 2);
    expect(some.sent).toHaveLength(2);
  });

  it('--only sends to that one address (any letter case) and nothing to the others; an unknown address sends nothing', async () => {
    const h = harness([person('a'), person('b'), person('c')]);
    const target = h.people[1]!.email;
    expect(await h.run(true, null, target.toUpperCase())).toBe(0);
    expect(h.sent.map((m) => m.to)).toEqual([target]);
    const none = harness([person('a')]);
    expect(await none.run(true, null, 'nobody@example.test')).toBe(2);
    expect(none.sent).toEqual([]);
  });

  it('--again sends a second copy to one account under a one-off key, and the account stays claimed for the full run (MUT-1852)', async () => {
    const h = harness([person('a'), person('b')]);
    const target = h.people[0]!.email;
    expect(await h.run(true, null, target)).toBe(0);
    expect(h.sent).toHaveLength(1);
    expect(await h.run(true, null, target)).toBe(0);
    expect(h.sent).toHaveLength(1);
    expect(await h.run(true, null, target, true)).toBe(0);
    expect(h.sent).toHaveLength(2);
    expect(h.sent[1]!.key).toMatch(/:again:\d+$/);
    expect(h.sent[1]!.key.startsWith(h.sent[0]!.key)).toBe(true);
    h.sent.length = 0;
    await h.run(true);
    expect(h.sent.map((m) => m.to)).toEqual([h.people[1]!.email]);
  });
});

describe('earlier mail templates (MUT-1852)', () => {
  const FRAME = { to: 'rana@studio.example', artOrigin: 'https://art.example.test', websiteOrigin: 'https://site.example.test' };
  const stores = { ios: 'https://apps.apple.com/app/id1', android: 'https://play.google.com/store/apps/details?id=x' };
  it.each(['ar', 'en', 'he'] as const)('%s: the setup mail has one button with the link and its life; the welcome carries one feature, the sender and the opt-out', (locale) => {
    const setup = renderMail('earlier-setup', locale, { link: 'https://app.example.test/setup#t', validDays: 7 }, FRAME);
    expect(setup.html).toContain('https://app.example.test/setup#t');
    expect(setup.text).toContain('7');
    const welcome = renderMail('earlier-welcome', locale, { featureLink: 'https://site.example.test/help/scan-a-receipt', receipts: null, stores, offLink: 'https://app.example.test/mail-off?mail=product-news#t' }, FRAME);
    expect(seen(welcome.html)).toContain(EARLIER_FEATURE.title[locale]);
    expect(welcome.html).toContain('https://site.example.test/help/scan-a-receipt');
    expect(linksOf(welcome.html)).toContainEqual({ label: WORDS[locale].stop, href: 'https://app.example.test/mail-off?mail=product-news#t' });
    expect(seen(welcome.html)).toContain(SENDER_LINE);
    expect(buttonsOf(welcome.html).map((b) => b.href)).toEqual(['https://site.example.test/help/scan-a-receipt']);
    expect(buttonsOf(setup.html).map((b) => b.href)).toEqual(['https://app.example.test/setup#t']);
    expect(welcome.html).not.toMatch(/₪|\$\d/);
    // Without the receipts block the guide is the one button.
    expect(welcome.html).not.toContain('mailto:');
  });

  it.each([['ar', 'إرسال إيصال الآن', 'أو أرسل إيصالًا بالبريد إلى', 'دليل: الإيصالات بالبريد'], ['en', 'Send a receipt now', 'Or email a receipt to', 'Guide: Receipts by email'], ['he', 'שלחו קבלה עכשיו', 'או שלחו קבלה בדוא״ל אל', 'מדריך: קבלות בדוא״ל']] as const)('%s: the receipts block is a mailto button, the address as text and both guides', (locale, button, line, guide) => {
    const mail = renderMail('earlier-welcome', locale, { featureLink: 'https://site.example.test/help/scan-a-receipt', receipts: { address: 'receipts@mtb3a.cloud', guideLink: 'https://site.example.test/help/receipts-by-email' }, stores, offLink: 'https://app.example.test/mail-off?mail=product-news#t' }, FRAME);
    expect(buttonsOf(mail.html)).toEqual([{ label: button, href: 'mailto:receipts@mtb3a.cloud' }]);
    expect(seen(mail.html)).toContain(line);
    expect(mail.html).toContain('<span dir="ltr">receipts@mtb3a.cloud</span>');
    expect(hrefsOf(mail.html)).toContain('https://site.example.test/help/receipts-by-email');
    expect(hrefsOf(mail.html)).toContain('https://site.example.test/help/scan-a-receipt');
    expect(seen(mail.html)).toContain(guide);
    expect(mail.text).toContain('receipts@mtb3a.cloud');
  });

  it('the feature is the guide the repo ships, in its own words', () => {
    const guide = JSON.parse(readFileSync(new URL(`../../../../src/content/guides/${EARLIER_FEATURE.guideId}.json`, import.meta.url), 'utf8')) as { title: Record<string, string>; lead: Record<string, string> };
    for (const l of ['ar', 'en', 'he'] as const) {
      expect(EARLIER_FEATURE.title[l]).toBe(guide.title[l] ?? EARLIER_FEATURE.title[l]);
      expect(EARLIER_FEATURE.lead[l]).toBe(guide.lead[l] ?? EARLIER_FEATURE.lead[l]);
    }
  });
});
