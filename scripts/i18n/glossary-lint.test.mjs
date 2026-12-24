import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { arabicVocabularyProblems, lintFile, loadGlossary, pronounHits, quoteKeyProblems, stringsOf, FAIL_SURFACES } from './glossary-lint.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const glossary = loadGlossary();
const heLegacy = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/he-glossary-legacy.json'), 'utf8'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'glossary-'));
const write = (name, body) => { const f = path.join(tmp, name); fs.writeFileSync(f, body); return f; };

const msgs = (p) => p.map((x) => x.message).join('\n');

test('"לא מוכר לי" (I don’t know this one) is not the avoided "מוכר" (supplier)', () => {
  const words = (text) => lintFile(write('unknown.json', JSON.stringify({ a: text })), loadGlossary()).map((p) => p.word);
  assert.ok(!words('לא מוכר לי').includes('מוכר'));
  assert.ok(words('מוכר חדש').includes('מוכר'));
});

test('"בעלות" (ownership) is not the ruled-out "עלות" (cost)', () => {
  const f = write('own.json', JSON.stringify({ a: 'להעביר אליך את הבעלות על הפרופיל', b: 'עלות החודש' }));
  const p = lintFile(f, glossary);
  assert.ok(p.length >= 1);
  assert.ok(p.every((x) => x.key === 'b'));
});

test('clean Hebrew passes', () => {
  const f = write('ok.json', JSON.stringify({ a: 'הוספת הוצאה', b: 'נסו שוב', c: 'חשבונית מס', d: 'את החשבונית נשלח' }));
  assert.deepEqual(lintFile(f, glossary), []);
});

test('a replaced Hebrew variant is a hit, also with a prefix letter', () => {
  const f = write('bad.json', JSON.stringify({ a: 'עלות החודש', b: 'ללקוחות חייבים', c: 'בפיגור' }));
  const p = lintFile(f, glossary);
  assert.ok(p.length >= 3);
  assert.match(msgs(p), /"עלות" is (?:avoided|ruled out); use "הוצאות?"/);
  assert.match(msgs(p), /"פיגור"/);
});

test('a ruled-out word inside a longer word does not match', () => {
  const f = write('inner.json', JSON.stringify({ a: 'מחקרים' , b: 'שמורה' }));
  assert.deepEqual(lintFile(f, glossary), []);
});

test('Arabic: a replaced variant is a hit, with clitics and diacritics; the chosen word passes', () => {
  const bad = write('ar.json', JSON.stringify({ a: 'عرض بالباقة', b: 'الـمُصروفات' }));
  const hit = msgs(lintFile(bad, glossary));
  assert.match(hit, /باقة/);
  const ok = write('ar-ok.json', JSON.stringify({ a: 'برنامج الاشتراك', b: 'فاتورة ضريبية' }));
  assert.deepEqual(lintFile(ok, glossary), []);
});

test('English: a replaced variant is a hit, whole word and any case', () => {
  const bad = write('en.json', JSON.stringify({ a: 'Pay by Payment Request', b: 'Your payment request' }));
  assert.equal(lintFile(bad, glossary).filter((x) => /payment request/i.test(x.word)).length, 2);
  const ok = write('en-ok.json', JSON.stringify({ a: 'Transaction invoice', b: 'Payments' }));
  assert.deepEqual(lintFile(ok, glossary), []);
});

test('an accountant-register word is allowed on an accountant surface and a hit elsewhere', () => {
  const owner = write('owner-en.json', JSON.stringify({ hosted: { home: { a: 'Revenue' } } }));
  const desk = write('desk-en.json', JSON.stringify({ hosted: { clientBooks: { a: 'Revenue' } } }));
  assert.equal(lintFile(owner, glossary).length, 1);
  assert.deepEqual(lintFile(desk, glossary), []);
});

test('a context-noted entry such as "ملفات (for the product)" is not a rule', () => {
  assert.ok(!glossary.rules.some((r) => /\(/.test(r.w)));
});

test('ARB metadata keys are skipped', () => {
  const f = write('app_he.arb', JSON.stringify({ '@@locale': 'he', '@x': { description: 'עלות' }, x: 'הוצאה' }));
  assert.deepEqual(lintFile(f, glossary), []);
});

test('ts files are scanned by line', () => {
  const f = write('copy.ts', "export const he = {\n  a: 'שמור',\n  b: 'saved',\n};\n");
  assert.match(msgs(lintFile(f, glossary)), /line 2/);
});

test('gendered pronouns', () => {
  assert.deepEqual(pronounHits('אתה מחובר'), ['אתה/אתם/אתן']);
  assert.deepEqual(pronounHits('את מחוברת'), ['את']);
  assert.deepEqual(pronounHits('את החשבונית שלחנו'), []);
  assert.deepEqual(pronounHits('שמירה'), []);
});

test('glossary.json supersedes he-glossary.json: every old term and ruled-out word is carried, but the one MUT-2026 reversed', () => {
  const { rows } = glossary;
  const reversed = new Set(['חשבונית מס/קבלה']);
  for (const old of heLegacy) {
    const mine = rows.filter((r) => (r.heGlossaryTerms ?? []).includes(old.term));
    assert.ok(mine.length, `${old.term} not carried`);
    const words = new Set(mine.flatMap((r) => [...r.replaces.he, ...r.avoid.he]).map((w) => w.replace(/ \(.*/, '')));
    for (const w of old.ruledOut) assert.ok(words.has(w) || reversed.has(w), `${old.term}: ${w} dropped`);
  }
});

test('every row has the three languages, a register and a reason; ids are unique; no row rules out another row', () => {
  const { rows } = glossary;
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  for (const r of rows) {
    for (const l of ['en', 'ar', 'he']) assert.ok(r[l], `${r.id} has no ${l}`);
    assert.ok(['common', 'accountant'].includes(r.register), r.id);
    assert.ok(r.official, r.id);
  }
  for (const l of ['en', 'ar', 'he']) {
    const chosen = new Set(rows.filter((r) => r.register !== 'accountant').map((r) => r[l].toLowerCase()));
    for (const rule of glossary.rules.filter((x) => x.lang === l)) assert.ok(!chosen.has(rule.w.toLowerCase()), rule.w);
  }
});

test('he-glossary.md is generated from or replaced by glossary.md', () => {
  assert.ok(fs.existsSync(path.join(here, '../../docs/i18n/glossary.md')));
});

test('report mode exits 0 on a variant; --fail exits 1; --json lists both; pronouns follow the mode', () => {
  const script = path.join(here, 'glossary-lint.mjs');
  const variant = write('report-he.json', JSON.stringify({ x: 'עלות החודש' }));
  const r = spawnSync('node', [script, '--file', variant]);
  assert.equal(r.status, 0);
  assert.match(r.stdout.toString(), /\d+ reported/);
  assert.equal(spawnSync('node', [script, '--file', variant, '--fail']).status, 1);
  const j = JSON.parse(execFileSync('node', [script, '--file', variant, '--json']).toString());
  assert.ok(j.report.some((x) => x.word === 'עלות'));
  assert.equal(j.fail.length, 0);
  const pron = write('pron-he.json', JSON.stringify({ x: 'אתה מחובר' }));
  assert.equal(spawnSync('node', [script, '--file', pron]).status, 0);
  assert.equal(spawnSync('node', [script, '--file', pron, '--fail']).status, 1);
  assert.ok(FAIL_SURFACES.every((x) => x.path && x.ids.length));
});

test('the CLI exits 1 on a violation and 0 when clean', () => {
  const script = path.join(here, 'glossary-lint.mjs');
  const bad = write('cli-bad_he.arb', JSON.stringify({ x: 'אתה שמור' }));
  const good = write('cli-good_he.arb', JSON.stringify({ x: 'שמירה' }));
  assert.equal(spawnSync('node', [script, '--arb', bad, '--fail']).status, 1);
  assert.equal(execFileSync('node', [script, '--arb', good]).toString().includes('scanned'), true);
});

test('MUT-1433: عميل for an accountant\'s client and زبون for a business\'s customer; the wrong one fails', () => {
  const ok = write('ar-ok.json', JSON.stringify({ hosted: { clients: { add: 'إضافة زبون' }, clientBooks: { title: 'دفاتر العملاء', invoices: { client: 'الزبون' } } } }));
  assert.deepEqual(arabicVocabularyProblems(ok), []);
  const bad = write('ar-bad.json', JSON.stringify({ hosted: { clients: { add: 'إضافة عميل' }, clientBooks: { title: 'دفاتر الزبائن' } } }));
  assert.equal(arabicVocabularyProblems(bad).length, 2);
});

test('MUT-1433: the portal dictionary passes', { todo: 'reported until MUT-2035 turns the portal surface to fail mode; a few office/cheque keys drift on main' }, () => {
  assert.deepEqual(arabicVocabularyProblems(path.join(here, '..', '..', 'src/hosted/i18n/ar.json')), []);
});

test('MUT-2035: the portal dictionaries hold no swept variant (fail mode), and the definite Arabic form of a term is not a hit', () => {
  const root = path.join(here, '../..');
  for (const l of ['ar', 'en', 'he']) {
    const hits = lintFile(path.join(root, `src/hosted/i18n/${l}.json`), glossary).filter((h) => FAIL_SURFACES[0].ids.includes(h.id));
    assert.deepEqual(hits.map((h) => h.message), [], l);
  }
  const f = write('def-ar.json', JSON.stringify({ a: 'الإشعار الدائن أولًا' }));
  assert.deepEqual(lintFile(f, glossary), []);
});

test('MUT-2035: the business overlay holds no replaced state word, and only keys of the dictionary', () => {
  const root = path.join(here, '../..');
  const failing = FAIL_SURFACES.find((x) => x.path === 'src/hosted/i18n/business/');
  assert.ok(failing.ids.includes('to-collect') && failing.ids.includes('paid'));
  for (const l of ['ar', 'en', 'he']) {
    const file = path.join(root, `src/hosted/i18n/business/${l}.json`);
    const hits = lintFile(file, glossary).filter((h) => failing.ids.includes(h.id));
    assert.deepEqual(hits.map((h) => h.message), [], l);
    const base = JSON.parse(fs.readFileSync(path.join(root, `src/hosted/i18n/${l}.json`), 'utf8'));
    const missing = stringsOf(file).map(([key]) => key).filter((key) => typeof key.split('.').reduce((v, k) => (v && typeof v === 'object' ? v[k] : undefined), base) !== 'string');
    assert.deepEqual(missing, [], `${l}: overlay keys with no string in the dictionary`);
  }
});

test('MUT-2038: help pages, guides and landing strings hold no swept variant', () => {
  const root = path.join(here, '../..');
  const ids = FAIL_SURFACES[0].ids;
  const files = execFileSync('git', ['ls-files', 'src/content/help/pages', 'src/content/guides', 'src/lib/i18n/translations'], { cwd: root }).toString().split('\n').filter((f) => f.endsWith('.json'));
  const hits = files.flatMap((f) => lintFile(path.join(root, f), glossary)).filter((h) => ids.includes(h.id));
  assert.deepEqual(hits.map((h) => h.message), []);
});

test('MUT-2153: a quote key never says Convert, in ar, en or he', () => {
  const bad = {
    en: { hosted: { issue: { quote: { convert: 'Convert' }, list: { quoteChip: { converted: 'Partly converted' } } } } },
    ar: { hosted: { issue: { quote: { convert: 'تحويل' }, list: { quoteChip: { converted: 'حُوِّل' } } } } },
    he: { hosted: { issue: { quote: { convert: 'המרה' }, state: { QUOTE_CONVERTED: 'הומרה' } } } },
  };
  for (const [l, body] of Object.entries(bad)) assert.ok(quoteKeyProblems(write(`${l}.json`, JSON.stringify(body))).length >= 2, l);
  const ok = { en: { hosted: { currency: { convert: 'Convert' }, issue: { quote: { convert: 'Issue from quote' } } } }, ar: { hosted: { bank: { transfer: 'تحويل بنكي' }, issue: { quote: { convert: 'إصدار من عرض السعر' } } } }, he: { hosted: { bank: { x: 'המרה' }, issue: { quote: { convert: 'הפקה מהצעת המחיר' } } } } };
  for (const [l, body] of Object.entries(ok)) assert.deepEqual(quoteKeyProblems(write(`ok-${l}.json`, JSON.stringify(body))), [], l);
});

test('MUT-2153: the shipped dictionaries have no Convert on a quote key', () => {
  const root = path.join(here, '../..');
  for (const l of ['ar', 'en', 'he']) assert.deepEqual(quoteKeyProblems(path.join(root, `src/hosted/i18n/${l}.json`)), [], l);
});

test('MUT-2153: the quote rows are in the glossary', () => {
  const byId = Object.fromEntries(loadGlossary().rows.map((r) => [r.id, r]));
  assert.deepEqual([byId['issue-from-quote'].en, byId['issue-from-quote'].ar, byId['issue-from-quote'].he], ['Issue from quote', 'إصدار من عرض السعر', 'הפקה מהצעת המחיר']);
  assert.deepEqual([byId['partly-issued'].ar, byId['partly-issued'].he], ['صدر جزئيًا', 'הופקה חלקית']);
  assert.deepEqual([byId['quote-issued'].ar, byId['quote-issued'].he], ['صدر', 'הופקה']);
});
