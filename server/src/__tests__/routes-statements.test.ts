import { describe, expect, it } from 'vitest';
import { sessionDigest } from '../auth/sessions.js';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { STATEMENT_LINK_RESTORE_MS, statementLinkToken } from '../statements/links.js';
import { accountantHarness, businessOf, idem, json, person, read, SAME_ORIGIN, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-665: the statement PDF (both layouts) and live statement links, through the real app over the memory store.
 * The PDF's figures are the ledger card's; links are owner-only, one live per client and currency, turned off (410)
 * and restored within 10 minutes; the public page answers the same calm page for every refusal a visitor can meet.
 */
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const norm = (s: string) => s.replace(/\s+/g, '').normalize('NFC');

interface Fixture {
  owner: Person;
  profileId: string;
  customer: Loose;
  auth: Record<string, string>;
}

async function fixture(h: AccountantHarness): Promise<Fixture> {
  const owner = await person(h, { displayName: 'Nour Haddad' });
  const profileId = await businessOf(h, owner, 'Nour Design Studio');
  const auth = owner.on(profileId);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Horizon Ltd' }, { ...auth, ...idem() })));
  return { owner, profileId, customer, auth };
}

async function pay(h: AccountantHarness, f: Fixture, amount: string, receivedOn = '2026-10-20') {
  // A session records money handed over through /v1/income (the payments domain is read-only to a session).
  const res = await h.app.request('/v1/income', json({ kind: 'received', amount, currency: 'ILS', occurredOn: receivedOn, customerId: f.customer.id }, { ...f.auth, ...idem() }));
  if (res.status !== 201) throw new Error(`income failed: ${res.status} ${await res.text()}`);
}

const pdfOf = (h: AccountantHarness, f: Fixture, body: Record<string, unknown>, auth = f.auth) =>
  h.app.request(`/v1/customers/${f.customer.id}/statement/pdf`, json({ layout: 'CLIENT', currency: 'ILS', language: 'en', ...body }, auth));
const createLink = (h: AccountantHarness, f: Fixture, body: Record<string, unknown> = {}, auth = f.auth) =>
  h.app.request(`/v1/customers/${f.customer.id}/statement-links`, json({ currency: 'ILS', language: 'en', ...body }, auth));
const tokenOf = (link: Loose) => {
  const match = /\/s#([A-Za-z0-9_-]{22})$/.exec(link.url as string);
  if (!match) throw new Error(`no token in ${link.url}`);
  return match[1]!;
};
const publicPost = (h: AccountantHarness, path: 'view' | 'pdf', token: string, headers: Record<string, string> = SAME_ORIGIN) => h.app.request(`/v1/statement-links/${path}`, json({ token }, headers));

describe('the statement PDF (AC1–AC4)', () => {
  it('prints the ledger card\'s figures, as GET …/statement answers them', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    await pay(h, f, '1400.00');
    await pay(h, f, '600.00', '2026-11-02');
    const statement = await read(await h.app.request(`/v1/customers/${f.customer.id}/statement?currency=ILS`, { headers: f.auth }));
    const res = await pdfOf(h, f, {});
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-disposition')).toMatch(/^inline; filename="statement-horizon-ltd-\d{4}-\d{2}\.pdf"$/);
    const text = norm((await inspectPdf(new Uint8Array(await res.arrayBuffer()))).pages.map(pageText).join(''));
    expect(statement.totals.credit).toBe('2000.00');
    expect(text).toContain(norm('2,000.00'));
    expect(text).toContain(norm('Client in credit'));
  });

  it('prints the accountant layout, and the note only on the client one', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    await pay(h, f, '100.00');
    const note = 'Please let us know within 14 days.';
    const client = norm((await inspectPdf(new Uint8Array(await (await pdfOf(h, f, { note })).arrayBuffer()))).pages.map(pageText).join(''));
    const accountant = norm((await inspectPdf(new Uint8Array(await (await pdfOf(h, f, { note, layout: 'ACCOUNTANT' })).arrayBuffer()))).pages.map(pageText).join(''));
    expect(client).toContain(norm(note));
    expect(accountant).not.toContain(norm(note));
    expect(accountant).toContain(norm('Checked by / stamp'));
  });

  it('the accountant layout carries the QR caption only when a live link exists; printing never makes one', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    const text = async () => norm((await inspectPdf(new Uint8Array(await (await pdfOf(h, f, { layout: 'ACCOUNTANT' })).arrayBuffer()))).pages.map(pageText).join(''));
    expect(await text()).not.toContain(norm('Scan to open the live statement'));
    expect((await read(await h.app.request(`/v1/customers/${f.customer.id}/statement-links`, { headers: f.auth }))).links).toEqual([]);
    expect((await createLink(h, f)).status).toBe(201);
    expect(await text()).toContain(norm('Scan to open the live statement'));
  });

  it('refuses a period that ends before it starts, and an unknown customer', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    expect((await pdfOf(h, f, { from: '2026-11-30', to: '2026-10-01' })).status).toBe(422);
    const res = await h.app.request('/v1/customers/00000000-0000-4000-8000-000000000000/statement/pdf', json({ layout: 'CLIENT', currency: 'ILS', language: 'en' }, f.auth));
    expect(res.status).toBe(404);
  });

  it('a period with no movements but an opening balance prints that balance alone, in both layouts (Basel, 2026-11-29)', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    await pay(h, f, '1400.00', '2026-10-20');
    const period = { from: '2026-11-01', to: '2026-11-30' };
    const statement = await read(await h.app.request(`/v1/customers/${f.customer.id}/statement?currency=ILS&from=${period.from}&to=${period.to}`, { headers: f.auth }));
    expect(statement.lines).toEqual([]);
    expect(statement.openingBalance).toBe('-1400.00');
    for (const layout of ['CLIENT', 'ACCOUNTANT']) {
      const res = await pdfOf(h, f, { layout, ...period });
      expect(res.status, await res.clone().text()).toBe(200);
      const text = norm((await inspectPdf(new Uint8Array(await res.arrayBuffer()))).pages.map(pageText).join(''));
      expect(text).toContain(norm('Opening balance'));
      expect(text).toContain(norm('1,400.00'));
    }
  });

  it('a period with no movements and no opening balance still prints (the apps disable it; the server does not refuse)', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    expect((await pdfOf(h, f, { from: '2026-11-01', to: '2026-11-30' })).status).toBe(200);
  });

  it('an accountant may print both layouts', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    const accountant = await shared(h, f.owner, f.profileId);
    for (const layout of ['CLIENT', 'ACCOUNTANT']) {
      const res = await pdfOf(h, f, { layout }, accountant.on(f.profileId));
      expect(res.status, await res.clone().text()).toBe(200);
    }
  });
});

describe('live statement links: the owner (D23)', () => {
  it('makes one live link per client and currency; asking again answers the same link', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    const first = await createLink(h, f);
    expect(first.status).toBe(201);
    const made = await read(first);
    expect(made).toMatchObject({ currency: 'ILS', language: 'en', openCount: 0, lastOpenedAt: null });
    expect(made.url).toMatch(/^http:\/\/localhost\/s#[A-Za-z0-9_-]{22}$/);
    const again = await createLink(h, f, { language: 'ar' });
    expect(again.status).toBe(200);
    expect(await read(again)).toMatchObject({ id: made.id, url: made.url, language: 'en' });
    expect((await read(await h.app.request(`/v1/customers/${f.customer.id}/statement-links`, { headers: f.auth }))).links.map((l: Loose) => l.id)).toEqual([made.id]);
  });

  it('two creates at once leave exactly one live link', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    const [a, b] = await Promise.all([createLink(h, f), createLink(h, f)]);
    const ids = new Set([(await read(a)).id, (await read(b)).id]);
    expect(ids.size).toBe(1);
  });

  it('never stores the token: the row keeps its digest, derived from the id', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    const made = await read(await createLink(h, f));
    const token = tokenOf(made);
    expect(token).toBe(statementLinkToken(PEPPER, made.id));
    const row = await h.store.statementLinks.findByTokenDigest(sessionDigest(PEPPER, token));
    expect(row?.id).toBe(made.id);
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it('an accountant can print but is refused every link route (403 NOT_OWNER)', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    const made = await read(await createLink(h, f));
    const accountant = (await shared(h, f.owner, f.profileId)).on(f.profileId);
    expect((await createLink(h, f, {}, accountant)).status).toBe(403);
    expect((await h.app.request(`/v1/customers/${f.customer.id}/statement-links`, { headers: accountant })).status).toBe(403);
    expect((await h.app.request(`/v1/statement-links/${made.id}`, { method: 'DELETE', headers: accountant })).status).toBe(403);
  });

  it('turns a link off, then restores it within 10 minutes with the same URL', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    const made = await read(await createLink(h, f));
    expect((await h.app.request(`/v1/statement-links/${made.id}`, { method: 'DELETE', headers: f.auth })).status).toBe(200);
    expect((await h.app.request(`/v1/statement-links/${made.id}`, { method: 'DELETE', headers: f.auth })).status).toBe(404);
    const restored = await h.app.request(`/v1/statement-links/${made.id}/restore`, json({}, f.auth));
    expect(restored.status).toBe(200);
    expect((await read(restored)).url).toBe(made.url);
  });

  it('refuses a restore after 10 minutes, or when a newer link is on', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    const a = await read(await createLink(h, f));
    await h.app.request(`/v1/statement-links/${a.id}`, { method: 'DELETE', headers: f.auth });
    const b = await read(await createLink(h, f));
    expect(b.id).not.toBe(a.id);
    const replaced = await h.app.request(`/v1/statement-links/${a.id}/restore`, json({}, f.auth));
    expect(replaced.status).toBe(409);
    expect((await read(replaced)).error.details.reason).toBe('STATEMENT_LINK_REPLACED');
    await h.app.request(`/v1/statement-links/${b.id}`, { method: 'DELETE', headers: f.auth });
    h.setNow(new Date(h.now().getTime() + STATEMENT_LINK_RESTORE_MS + 1000));
    const late = await h.app.request(`/v1/statement-links/${b.id}/restore`, json({}, f.auth));
    expect(late.status).toBe(409);
    expect((await read(late)).error.details.reason).toBe('RESTORE_WINDOW_PASSED');
  });

  it('rate-limits creates per owner', async () => {
    const h = accountantHarness({ statementLinkCreateLimiter: new SlidingWindowRateLimiter(1, 3_600_000) });
    const f = await fixture(h);
    expect((await createLink(h, f)).status).toBe(201);
    const res = await createLink(h, f, { currency: 'USD' });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).not.toBeNull();
  });
});

describe('live statement links: the visitor (D23)', () => {
  it('opens the statement with no sign-in, counts the open, and sends noindex', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    await pay(h, f, '250.00');
    const made = await read(await createLink(h, f));
    const res = await publicPost(h, 'view', tokenOf(made));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const page = await read(res);
    expect(page).toMatchObject({ language: 'en', client: { name: 'Horizon Ltd' }, currency: 'ILS', inCredit: true, closing: '₪250.00', truncatedBefore: false });
    expect(page.business.name).toBe('Nour Design Studio');
    expect(page.lines).toHaveLength(1);
    expect((await read(await h.app.request(`/v1/customers/${f.customer.id}/statement-links`, { headers: f.auth }))).links[0].openCount).toBe(1);
  });

  it('downloads the client-layout PDF in the link\'s language, without a note', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    const made = await read(await createLink(h, f, { language: 'he' }));
    const res = await publicPost(h, 'pdf', tokenOf(made));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    const text = norm((await inspectPdf(new Uint8Array(await res.arrayBuffer()))).pages.map(pageText).join(''));
    // pdfjs returns right-to-left words in drawn order, so the title is checked word by word.
    for (const word of ['כרטסת', 'לקוח']) expect(text).toContain(norm(word));
  });

  it('a link turned off answers 410; an unknown or malformed token 404 (the page reads the same)', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    const made = await read(await createLink(h, f));
    await h.app.request(`/v1/statement-links/${made.id}`, { method: 'DELETE', headers: f.auth });
    const gone = await publicPost(h, 'view', tokenOf(made));
    expect(gone.status).toBe(410);
    expect((await read(gone)).error.code).toBe('STATEMENT_LINK_OFF');
    for (const token of ['AAAAAAAAAAAAAAAAAAAAAA', 'short', '../../etc']) {
      const res = await publicPost(h, 'view', token);
      expect(res.status).toBe(404);
      expect((await read(res)).error.details.reason).toBe('STATEMENT_LINK_UNAVAILABLE');
    }
  });

  it('an archived client answers 404', async () => {
    const h = accountantHarness();
    const f = await fixture(h);
    const made = await read(await createLink(h, f));
    await h.store.customers.archive(f.customer.organizationId ?? (await h.store.customers.getById(f.profileId, f.customer.id))!.organizationId, f.customer.id, h.now());
    expect((await publicPost(h, 'view', tokenOf(made))).status).toBe(404);
  });

  it('refuses a cross-site caller, and rate-limits by client address', async () => {
    const h = accountantHarness({ statementLinkViewIpLimiter: new SlidingWindowRateLimiter(2) });
    const f = await fixture(h);
    const token = tokenOf(await read(await createLink(h, f)));
    expect((await publicPost(h, 'view', token, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await publicPost(h, 'view', token)).status).toBe(200);
    expect((await publicPost(h, 'view', token)).status).toBe(200);
    expect((await publicPost(h, 'view', token)).status).toBe(429);
  });
});
