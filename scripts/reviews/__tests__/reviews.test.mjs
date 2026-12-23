import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { api, formatAnswers, mergeApproved, newReviewBody, parseBatch, sameItem, slugOf } from '../lib.mjs';

/** A stand-in for the website's apex (the real one is config/hosts.json's). */
const SITE = { domain: 'site.example' };

/** MUT-2272: the review desk scripts' pure parts. */
const BATCH = `# A batch

## Deposit
kind: question
ticket: MUT-2247
link: https://site.example/he/help/credit-note

### title he
פיקדון
### title en
Deposit
### body he
האם פיקדון הוא הכנסה?
### option he yes
כן
### option en yes
Yes
### option he no
לא

## Allocation page
kind: content
content: help_page
ticket: MUT-2247
### title en
Allocation number
### body en
Version one text.
`;

test('parses items, locales and options in order', () => {
  const { items, errors } = parseBatch(BATCH, SITE);
  assert.deepEqual(errors, []);
  assert.equal(items.length, 2);
  assert.deepEqual(items[0].title, { he: 'פיקדון', en: 'Deposit' });
  assert.deepEqual(items[0].options, [{ key: 'yes', label: { he: 'כן', en: 'Yes' } }, { key: 'no', label: { he: 'לא' } }]);
  assert.deepEqual(newReviewBody(items[1]), { kind: 'content', contentKind: 'help_page', title: { en: 'Allocation number' }, body: { en: 'Version one text.' }, contextUrl: null, ticketKey: 'MUT-2247' });
});

test('refuses a malformed item', () => {
  const { errors } = parseBatch('## X\nkind: question\nticket: nope\nlink: https://example.com/a\n### title en\nX\n### body en\nY\n### option en only\nOnly', SITE);
  assert.ok(errors.some((e) => e.includes('ticket')));
  assert.ok(errors.some((e) => e.includes('site.example')));
  assert.ok(errors.some((e) => e.includes('0 or 2 to 6 options')));
});

test('the MUT-2247 batch parses clean', () => {
  const file = fileURLToPath(new URL('../batches/mut-2247.md', import.meta.url));
  const { items, errors } = parseBatch(readFileSync(file, 'utf8'));
  assert.deepEqual(errors, []);
  assert.equal(items.length, 9);
  for (const it of items) {
    assert.equal(it.ticketKey, 'MUT-2247');
    assert.ok(it.title.he && it.title.ar && it.title.en, it.heading);
    assert.ok(it.body.he && it.body.ar && it.body.en, it.heading);
  }
});

test('the same ticket and title is the same item', () => {
  const [item] = parseBatch(BATCH, SITE).items;
  assert.equal(sameItem(item, { ticketKey: 'MUT-2247', title: { he: 'פיקדון' } }), true);
  assert.equal(sameItem(item, { ticketKey: 'MUT-2248', title: { he: 'פיקדון' } }), false);
  assert.equal(sameItem(item, { ticketKey: 'MUT-2247', title: { en: 'Other' } }), false);
});

test('maps public links to help and blog slugs only', () => {
  const known = { domain: 'site.example', helpSlugs: ['credit-note'], blogSlugs: ['end-of-month-60'] };
  assert.deepEqual(slugOf('https://site.example/he/help/credit-note', known), { kind: 'help', slug: 'credit-note' });
  assert.deepEqual(slugOf('https://www.site.example/blog/end-of-month-60', known), { kind: 'blog', slug: 'end-of-month-60' });
  assert.equal(slugOf('https://site.example/help/unknown', known), null);
  assert.equal(slugOf('https://evil.test/help/credit-note', known), null);
});

const approved = (over = {}) => ({
  itemId: 'i1', kind: 'content', contentKind: 'help_page', title: { en: 'Credit note' }, contextUrl: 'https://site.example/help/credit-note', ticketKey: 'MUT-2247', versionN: 2,
  versionHash: 'b'.repeat(64), decisionId: 'd-1', approvedAt: '2027-01-05T08:44:00.000Z', reviewer: { names: { he: 'סמיר', en: 'Samer' }, titles: { en: 'CPA' } }, ...over,
});

test('appends approvals once, with the consented name, never rewriting the record', () => {
  const record = [{ page: 'credit-note', languages: ['ar'], date: '2026-12-11', reviewer: 'accountant', ticket: 'MUT-695', note: '' }];
  const r = mergeApproved(record, [approved()], { helpSlugs: ['credit-note'], languagesOf: () => ['ar', 'en', 'he'], ...SITE });
  assert.equal(r.added.length, 1);
  assert.deepEqual(r.reviews[0], record[0]);
  assert.deepEqual(r.added[0], { page: 'credit-note', languages: ['ar', 'en', 'he'], date: '2027-01-05', reviewer: 'review-desk', ticket: 'MUT-2247', note: 'Review desk approval of version 2', decisionId: 'd-1', versionHash: 'b'.repeat(64), reviewerName: { he: 'סמיר', en: 'Samer' }, reviewerTitle: { en: 'CPA' } });
  const again = mergeApproved(r.reviews, [approved()], { helpSlugs: ['credit-note'], ...SITE });
  assert.equal(again.added.length, 0);
});

test('an approval without a consented name or with an unknown link is reported, not written', () => {
  const r = mergeApproved([], [approved({ reviewer: null }), approved({ decisionId: 'd-2', contextUrl: 'https://site.example/help/gone' })], { helpSlugs: ['credit-note'], ...SITE });
  assert.equal(r.added.length, 0);
  assert.deepEqual(r.skipped.map((s) => s.reason), ['no_consented_name', 'unknown_link']);
});

test('answers leave out withdrawn decisions', () => {
  const text = formatAnswers([{ ticketKey: 'MUT-2247', title: { en: 'Deposit' }, status: 'answered', decisions: [
    { versionN: 1, outcome: 'answered', source: 'reviewer', saidOn: null, at: '2026-12-22T08:00:00.000Z', optionKey: 'yes', text: null, withdrawn: true },
    { versionN: 1, outcome: 'answered', source: 'reviewer', saidOn: null, at: '2026-12-22T08:01:00.000Z', optionKey: 'no', text: 'Not income', withdrawn: false },
  ] }]);
  assert.match(text, /\[no\]: Not income/);
  assert.doesNotMatch(text, /\[yes\]/);
});

test('the client sends the admin token header and reports error codes', async () => {
  const seen = [];
  const call = api({ baseUrl: 'https://api.test/', token: 't0k', fetchImpl: async (url, init) => {
    seen.push({ url, init });
    return { ok: false, status: 409, text: async () => JSON.stringify({ error: { code: 'CONFLICT', message: 'REVIEW_PERSONAL_DATA' } }) };
  } });
  await assert.rejects(call('POST', '/admin/v1/reviews', { a: 1 }), /409 CONFLICT REVIEW_PERSONAL_DATA/);
  assert.equal(seen[0].url, 'https://api.test/admin/v1/reviews');
  assert.equal(seen[0].init.headers['X-Admin-Token'], 't0k');
});
