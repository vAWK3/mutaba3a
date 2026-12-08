import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { arabicVocabularyProblems, lintFile, loadGlossary, pronounHits } from './glossary-lint.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const glossary = loadGlossary();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'glossary-'));
const write = (name, body) => { const f = path.join(tmp, name); fs.writeFileSync(f, body); return f; };

test('"בעלות" (ownership) is not the ruled-out "עלות" (cost)', () => {
  const f = write('own.json', JSON.stringify({ a: 'להעביר אליך את הבעלות על הפרופיל', b: 'עלות החודש' }));
  const p = lintFile(f, glossary);
  assert.equal(p.length, 1);
  assert.match(p[0], /\.b|: b:/);
});

test('clean Hebrew passes', () => {
  const f = write('ok.json', JSON.stringify({ a: 'הוספת הוצאה', b: 'נסו שוב', c: 'חשבונית מס קבלה', d: 'את החשבונית נשלח' }));
  assert.deepEqual(lintFile(f, glossary), []);
});

test('a ruled-out synonym fails, also with a prefix letter', () => {
  const f = write('bad.json', JSON.stringify({ a: 'עלות החודש', b: 'ללקוחות החייבים', c: 'בפיגור' }));
  const p = lintFile(f, glossary);
  assert.equal(p.length, 3);
  assert.match(p.join('\n'), /"עלות" is ruled out; use "הוצאה"/);
  assert.match(p.join('\n'), /"פיגור"/);
});

test('a ruled-out word inside a longer word does not match', () => {
  const f = write('inner.json', JSON.stringify({ a: 'מחקרים' , b: 'שמורה' }));
  assert.deepEqual(lintFile(f, glossary), []);
});

test('ARB metadata keys are skipped', () => {
  const f = write('app_he.arb', JSON.stringify({ '@@locale': 'he', '@x': { description: 'עלות' }, x: 'הוצאה' }));
  assert.deepEqual(lintFile(f, glossary), []);
});

test('ts files are scanned by line', () => {
  const f = write('copy.ts', "export const he = {\n  a: 'שמור',\n  b: 'saved',\n};\n");
  assert.match(lintFile(f, glossary).join('\n'), /line 2/);
});

test('gendered pronouns', () => {
  assert.deepEqual(pronounHits('אתה מחובר'), ['אתה/אתם/אתן']);
  assert.deepEqual(pronounHits('את מחוברת'), ['את']);
  assert.deepEqual(pronounHits('את החשבונית שלחנו'), []);
  assert.deepEqual(pronounHits('שמירה'), []);
});

test('the glossary json and md agree and have no duplicate terms', () => {
  const md = fs.readFileSync(path.join(here, '../../docs/i18n/he-glossary.md'), 'utf8');
  for (const g of glossary) {
    assert.ok(md.includes(`| ${g.he} |`), `${g.he} missing from the md`);
    assert.ok(!g.ruledOut.includes(g.he), `${g.he} rules itself out`);
  }
  assert.equal(new Set(glossary.map((g) => g.term)).size, glossary.length);
  for (const t of ['Expense', 'Income', 'Owed', 'Received', 'Profile', 'Receipt', 'Tax invoice', 'Tax invoice-receipt', 'Credit note', 'Allocation number', 'Client', 'Firm', 'Accountant', 'Group', 'Category', 'Plan', 'Save', 'Cancel', 'Delete', 'Edit', 'Add', 'Send', 'Share', 'Sign in', 'Sign out', 'Try again', 'Undo', 'Done', 'Next', 'Back']) {
    assert.ok(glossary.some((g) => g.term === t), `${t} missing`);
  }
});

test('the business-seat vocabulary of ADR-426 is in the glossary (MUT-1205)', () => {
  const he = (term) => glossary.find((g) => g.term === term)?.he;
  assert.equal(he('Money in'), 'כסף נכנס');
  assert.equal(he('Settled'), 'מסולק');
  assert.equal(he('Billed'), 'חויב');
  assert.equal(he('Currency exchange'), 'החלפת מטבע');
  assert.equal(he('Received'), 'התקבל');
  assert.equal(he('Conversion'), 'המרה');
});

test('"המרות" is retired for a currency trade; "המרה" stays for the base-currency display (MUT-1205)', () => {
  const f = write('exchange.json', JSON.stringify({ a: 'המרות', b: 'החלפת מטבע', c: 'סכום לאחר המרה' }));
  const p = lintFile(f, glossary);
  assert.equal(p.length, 1);
  assert.match(p[0], /"המרות" is ruled out; use "החלפת מטבע"/);
});

test('no glossary term is ruled out by another, and the existing document labels pass', () => {
  const all = glossary.map((g) => g.he);
  for (const g of glossary) for (const w of g.ruledOut) assert.ok(!all.includes(w), `${w} is both a term and ruled out`);
  const root = path.join(here, '../..');
  for (const rel of ['server/src/issuing/labels.ts', 'server/src/issuing/pdf/labels.ts', 'server/src/statements/pdf/labels.ts', 'src/hosted/pages/statement-link/statementLinkCopy.ts']) {
    assert.deepEqual(lintFile(path.join(root, rel), glossary), [], rel);
  }
});

test('the CLI exits 1 on a violation and 0 when clean', () => {
  const script = path.join(here, 'glossary-lint.mjs');
  const bad = write('cli-bad.arb', JSON.stringify({ x: 'שמור' }));
  const good = write('cli-good.arb', JSON.stringify({ x: 'שמירה' }));
  assert.equal(spawnSync('node', [script, '--arb', bad]).status, 1);
  assert.equal(execFileSync('node', [script, '--arb', good]).toString().includes('scanned'), true);
});

test('MUT-1433: عميل for an accountant\'s client and زبون for a business\'s customer; the wrong one fails', () => {
  const ok = write('ar-ok.json', JSON.stringify({ hosted: { clients: { add: 'إضافة زبون' }, clientBooks: { title: 'دفاتر العملاء', invoices: { client: 'الزبون' } } } }));
  assert.deepEqual(arabicVocabularyProblems(ok), []);
  const bad = write('ar-bad.json', JSON.stringify({ hosted: { clients: { add: 'إضافة عميل' }, clientBooks: { title: 'دفاتر الزبائن' } } }));
  assert.equal(arabicVocabularyProblems(bad).length, 2);
});

test('MUT-1433: the portal dictionary passes', () => {
  assert.deepEqual(arabicVocabularyProblems(path.join(here, '..', '..', 'src/hosted/i18n/ar.json')), []);
});
