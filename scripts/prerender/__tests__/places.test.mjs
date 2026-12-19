// MUT-2256 (ADR-660): the places data's build check. Dependency-free: `npm run seo:test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listedPlaces, placeProblems, verifiedCount } from '../../../src/content/places/placeSchema.ts';

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../src/content/places');
const TODAY = new Date().toISOString().slice(0, 10);
const files = readdirSync(DIR).filter((n) => n.endsWith('.json')).map((n) => ({ id: n.slice(0, -5), json: JSON.parse(readFileSync(join(DIR, n), 'utf8')) }));
const text = (s) => ({ ar: s, he: s, en: s });
const fact = (over = {}) => ({ value: text('x'), source: 'https://www.btl.gov.il/snifim', checkedOn: '2026-12-18', ...over });
const place = (facts, listed = false) => ({ names: text('n'), authority: text('a'), facts, listed });

test('the 14 towns are all present and every file passes the door', () => {
  assert.equal(files.length, 14);
  for (const { id, json } of files) assert.deepEqual(placeProblems(id, json, TODAY), [], id);
});

test('a fact without a source or a date, from a non-official host, or older than 12 months is refused', () => {
  const bad = (f) => placeProblems('p', place({ niBranch: f }), '2026-12-19');
  assert.match(bad(fact({ source: undefined }))[0], /source/);
  assert.match(bad(fact({ checkedOn: undefined }))[0], /checkedOn/);
  assert.match(bad(fact({ source: 'https://en.wikipedia.org/wiki/X' }))[0], /source/);
  assert.match(bad(fact({ source: 'http://www.btl.gov.il/x' }))[0], /source/);
  assert.match(bad(fact({ checkedOn: '2025-12-01' }))[0], /older than 12 months/);
  assert.deepEqual(bad(fact()), []);
});

test('population only from cbs.gov.il; neutral wording only', () => {
  assert.match(placeProblems('p', place({ population: fact() }), '2026-12-19')[0], /cbs\.gov\.il/);
  assert.deepEqual(placeProblems('p', place({ population: fact({ source: 'https://www.cbs.gov.il/x' }) }), '2026-12-19'), []);
  assert.match(placeProblems('p', { ...place({}), names: text('Arab-majority city') }, '2026-12-19')[0], /wording/);
});

test('a place with fewer than 3 verified facts cannot be listed', () => {
  const two = { niBranch: fact(), licensingUrl: fact() };
  assert.match(placeProblems('p', place(two, true), '2026-12-19')[0], /needs 3/);
  const three = { ...two, vatOffice: fact() };
  assert.deepEqual(placeProblems('p', place(three, true), '2026-12-19'), []);
  assert.equal(verifiedCount({ facts: three }, '2026-12-19'), 3);
  assert.deepEqual(listedPlaces([{ ...place(three, true), id: 'a' }, { ...place(two, false), id: 'b' }], '2026-12-19').map((p) => p.id), ['a']);
});

test('no place is listed until its facts are verified', () => {
  assert.deepEqual(listedPlaces(files.map((f) => ({ id: f.id, ...f.json })), TODAY), []);
});
