#!/usr/bin/env node
// MUT-683: fails on a gendered pronoun in the Hebrew dictionaries. MUT-2026: and reports a replaced or avoided word (ar, en, he) from docs/i18n/glossary.json.
// MUT-1433: and on عميل / زبون used for the wrong person in the portal's Arabic dictionary.
// Usage: node scripts/i18n/glossary-lint.mjs [--arb <file>]... [--file <json|ts|arb>]... [--json] [--fail]
// No dependencies, so it runs without node_modules.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HEB = '\\u0590-\\u05FF';
const PREFIX = '[והבכלמ]{0,2}';

/** A Hebrew word (optionally with attached prefix letters) not inside a longer Hebrew word. */
function wordRegex(phrase) {
  const body = phrase.trim().split(/\s+/).map(escapeRe).join('\\s+');
  return new RegExp(`(?<![${HEB}])${PREFIX}${body}(?![${HEB}])`, 'u');
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Pronoun rule (D15): "אתה"/"אתם"/"אתן" anywhere, and "את" as the first word of a string unless it is the object marker before a definite noun. */
export function pronounHits(text) {
  const hits = [];
  if (new RegExp(`(?<![${HEB}])${PREFIX}(אתה|אתם|אתן)(?![${HEB}])`, 'u').test(text)) hits.push('אתה/אתם/אתן');
  const m = new RegExp(`^\\s*את(?![${HEB}])(?:\\s+(\\S+))?`,'u').exec(text);
  if (m && !(m[1] && /^ה/u.test(m[1]))) hits.push('את');
  return hits;
}

const AR = '\\u0600-\\u06FF';
const TASHKEEL = /[\u064B-\u065F\u0670\u0640]/gu;
export const LANGS = ['en', 'ar', 'he'];
const scriptOf = (t) => (new RegExp(`[${HEB}]`, 'u').test(t) ? 'he' : new RegExp(`[${AR}]`, 'u').test(t) ? 'ar' : null);
const noMarks = (t) => t.replace(TASHKEEL, '');

/** MUT-2026: a word of any of the three languages, whole-word, with the language's clitics. */
function langRegex(lang, phrase) {
  const body = noMarks(phrase).trim().split(/\s+/).map(escapeRe).join('\\s+');
  if (lang === 'he') return wordRegex(phrase);
  if (lang === 'ar') return new RegExp(`(?<![${AR}])(?:[وفبلك]?(?:ال)?)${body.replace(/^ال/u, '(?:ال)?')}(?![${AR}])`, 'u');
  return new RegExp(`(?<![A-Za-z0-9])${body}(?![A-Za-z0-9])`, /^(No|Needs) /u.test(phrase) ? 'u' : 'iu');
}

/** Arabic noun+adjective term in its definite form (إشعار دائن -> الإشعار الدائن), a correct use of the chosen wording. */
function definiteForm(phrase) {
  const words = noMarks(phrase).trim().split(/\s+/);
  return words.length === 2 ? words.map((w) => (w.startsWith('ال') ? w : `ال${w}`)).join(' ') : null;
}

/** What a replaced or avoided entry names, minus a context note "(as a role)". A noted entry depends on context, so the lint skips it. */
const plainWord = (w) => (/\(/.test(w) ? null : w.trim());

/**
 * docs/i18n/glossary.json as lint rules: per language, the replaced and avoided words with the row they belong to.
 * A word that is the chosen wording of another row in that language is not a rule (it would contradict the glossary).
 */
export function loadGlossary(file = path.join(ROOT, 'docs/i18n/glossary.json')) {
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  const chosen = Object.fromEntries(LANGS.map((l) => [l, new Set(rows.filter((r) => r.register !== 'accountant').map((r) => noMarks(r[l]).toLowerCase()))]));
  const accountantWords = Object.fromEntries(LANGS.map((l) => [l, new Set(rows.filter((r) => r.register === 'accountant').map((r) => noMarks(r[l]).toLowerCase()))]));
  const rules = [];
  for (const r of rows) {
    for (const lang of LANGS) {
      for (const [kind, list] of [['replaces', r.replaces?.[lang] ?? []], ['avoid', r.avoid?.[lang] ?? []]]) {
        for (const raw of list) {
          const w = plainWord(raw);
          if (!w || chosen[lang].has(noMarks(w).toLowerCase())) continue;
          rules.push({ lang, w, kind, id: r.id, definite: lang === 'ar' ? definiteForm(r[lang]) : null, term: r.en, use: r[lang], re: langRegex(lang, w), accountantOk: accountantWords[lang].has(noMarks(w).toLowerCase()) });
        }
      }
    }
  }
  return { rows, rules };
}

/** Every string of a file as [location, text]. Hebrew-only for .ts files (line scan), every string for json/arb. */
export function stringsOf(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const out = [];
  if (file.endsWith('.json') || file.endsWith('.arb')) {
    const walk = (v, key) => {
      if (typeof v === 'string') { if (!String(key).split('.').some((k) => k.startsWith('@'))) out.push([String(key), v]); }
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, key ? `${key}.${k}` : k);
    };
    walk(JSON.parse(raw), '');
    return out;
  }
  raw.split('\n').forEach((line, i) => { if (scriptOf(line)) out.push([`line ${i + 1}`, line]); });
  return out;
}
export const hebrewStrings = (file) => stringsOf(file).filter(([, t]) => scriptOf(t) === 'he');

/** The language a file holds, from its name (he.json, app_ar.arb, en.json); null = decide per string by script. */
export function langOfFile(file) {
  const m = /(?:^|[._-])(ar|en|he)\.(?:json|arb)$/u.exec(path.basename(file));
  return m ? m[1] : null;
}

/** A key path that names its language (help pages: title.ar, lead.en). */
const keyLang = (key) => String(key).split(/[.[\]]+/).find((k) => LANGS.includes(k)) ?? null;

/** MUT-2026: keys and files that are accountant surfaces (the desk, the ledger, accountant PDFs). */
export const ACCOUNTANT_SURFACE_KEY = /(^|\.)(clientBooks|client_books|desk|accountantInvite|accountantPlan|operator|partner)(\.|$)/u;
export const ACCOUNTANT_SURFACE_FILE = /(client-?books|accountant|ledger)/iu;
export const isAccountantSurface = (file, key) => ACCOUNTANT_SURFACE_FILE.test(file.replace(ROOT, '')) || ACCOUNTANT_SURFACE_KEY.test(key) || ACCOUNTANT_KEY_PREFIXES.some((x) => key.startsWith(x));

/** Variant problems: { file, key, lang, word, use, term, message } */
export function lintFile(file, glossary, { pronouns = true } = {}) {
  const problems = [];
  const fileLang = langOfFile(file);
  for (const [key, original] of stringsOf(file)) {
    const lang = fileLang ?? keyLang(key) ?? scriptOf(original) ?? null;
    if (lang === null) continue;
    // Two homographs that are not the avoided word: בעלות, and "לא מוכר לי" (I don't know this one, MUT-2547)
    const bare = original.replace(/\{[^}]*\}/gu, ' ');
    const text = noMarks(lang === 'he' ? bare.replace(new RegExp(`(?<![${HEB}])[והכלמ]{0,2}בעלות(?![${HEB}])|(?<![${HEB}])לא מוכר לי(?![${HEB}])`, 'gu'), ' ') : bare);
    const accountant = isAccountantSurface(file, key);
    for (const r of glossary.rules) {
      if (r.lang !== lang || !r.re.test(text)) continue;
      if (accountant && r.accountantOk) continue;
      if (r.definite && !langRegex(lang, r.w).test(text.split(r.definite).join(' '))) continue;
      if (problems.some((x) => x.key === key && x.word === r.w)) continue;
      problems.push({ file, key, lang, id: r.id, word: r.w, use: r.use, term: r.term, kind: r.kind, message: `${file}: ${key}: "${r.w}" is ${r.kind === 'avoid' ? 'avoided' : 'ruled out'}; use "${r.use}" (${r.term})` });
    }
    if (pronouns && lang === 'he') for (const p of pronounHits(original)) problems.push({ file, key, lang, word: p, kind: 'pronoun', message: `${file}: ${key}: gendered pronoun "${p}" (use action nouns or the plural imperative)` });
  }
  return problems;
}

/**
 * MUT-2153: a quote key never says Convert (تحويل and המרה already mean currency and bank transfer). The quote's action and
 * states are Issue from quote, Partly issued and Issued. Wire values (CONVERTED, convert-start) are never strings of a dictionary.
 */
export const QUOTE_KEY = /(^|\.)(quote|quoteChip|QUOTE_[A-Z_]+)(\.|$)/u;
const QUOTE_BANNED = {
  en: /\bconver(?:t|ts|ted|ting|sion|sions)\b/iu,
  ar: /تحويل|التحويل|حُوِّل|حُوِّلت|يُحوَّل|تُحوَّل/u,
  he: new RegExp(`(?<![${HEB}])[והבכלמש]{0,2}(?:המרה|המרות|הומר\\S*|תומר\\S*|ממיר\\S*)(?![${HEB}])`, 'u'),
};
export function quoteKeyProblems(file) {
  const lang = langOfFile(file);
  if (!lang) return [];
  return stringsOf(file)
    .filter(([key, text]) => QUOTE_KEY.test(key) && QUOTE_BANNED[lang].test(text))
    .map(([key, text]) => `${file}: ${key}: a quote never says Convert; use Issue from quote / Partly issued / Issued ("${text}")`);
}

/**
 * MUT-1433: Arabic says عميل for an accountant's client and زبون for a business's customer. In the portal dictionary the
 * accountant side is these key prefixes (plus Malafat's own words); everywhere else is the business's customer.
 */
export const ACCOUNTANT_KEY_PREFIXES = ['hosted.operator.provisioning', 'hosted.clientBooks', 'hosted.accountantInvite', 'hosted.accountantPlan', 'hosted.desk', 'hosted.partner', 'hosted.msg', 'hosted.malafat', 'hosted.income.clientInMalafat', 'hosted.operator.usage'];
/** Accountant-side keys that name a business's customer (an invoice's customer in a client's book). */
export const CUSTOMER_KEYS_IN_ACCOUNTANT_PREFIXES = ['hosted.clientBooks.invoices.client'];
const AR_CLIENT = /عميل|عملاء/u;
const AR_CUSTOMER = /زبون|زبائن/u;

export function arabicVocabularyProblems(file) {
  const problems = [];
  const walk = (v, key) => {
    if (typeof v === 'string') {
      const accountantSide = ACCOUNTANT_KEY_PREFIXES.some((x) => key.startsWith(x)) && !CUSTOMER_KEYS_IN_ACCOUNTANT_PREFIXES.includes(key);
      if (accountantSide && AR_CUSTOMER.test(v)) problems.push(`${file}: ${key}: "زبون" is for a business's customer; an accountant's client is "عميل"`);
      if (!accountantSide && AR_CLIENT.test(v)) problems.push(`${file}: ${key}: "عميل" is for an accountant's client; a business's customer is "زبون"`);
    } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, key ? `${key}.${k}` : k);
  };
  walk(JSON.parse(fs.readFileSync(file, 'utf8')), '');
  return problems;
}

/**
 * Surfaces whose variant hits fail the run (MUT-2035..2038 add theirs when the sweep is done). Everywhere else a hit is
 * reported and the run exits 0 (MUT-2026). Pronouns (D15) and the زبون/عميل split follow the same mode.
 */
const SWEPT_IDS = ['transaction-account-legacy', 'tax-invoice-receipt', 'credit-note', 'cheque', 'supplier', 'without-receipt', 'without-document', 'needs-receipt'];
/** MUT-2035: the state words of a business profile (S6, S8), the only wording the business overlay may hold. Personal profiles keep the old words in the base dictionaries. */
const STATE_IDS = ['to-collect', 'collected', 'partly-collected', 'collected-on', 'to-pay', 'paid', 'partly-paid', 'to-issue'];
export const FAIL_SURFACES = [
  // MUT-2035, MUT-2038: the portal dictionaries and the help pages, guides and landing strings, for the terms the sweep has finished (the state words are in the business overlay below). Dated legal terms are history.
  { path: 'src/hosted/i18n/', ids: SWEPT_IDS },
  { path: 'src/content/help/', ids: SWEPT_IDS },
  { path: 'src/content/guides/', ids: SWEPT_IDS },
  { path: 'src/lib/i18n/translations/', ids: SWEPT_IDS },
  // MUT-2035: the business overlay (src/hosted/i18n/business/) fails on any replaced state word; the shared "remaining" word fails in the base dictionaries too.
  { path: 'src/hosted/i18n/', ids: ['remaining'] },
  { path: 'src/hosted/i18n/business/', ids: [...SWEPT_IDS, ...STATE_IDS, 'remaining'] },
];
const failsHere = (file, id) => FAIL_SURFACES.some((s) => file.replace(ROOT, '').includes(s.path) && (!s.ids || (id && s.ids.includes(id))));

function main(argv) {
  const files = [];
  let json = false;
  let fail = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--arb' || argv[i] === '--file') files.push(path.resolve(argv[++i]));
    else if (argv[i] === '--json') json = true;
    else if (argv[i] === '--fail') fail = true;
  }
  if (!files.length) for (const rel of ['src/hosted/i18n/he.json', 'src/hosted/i18n/ar.json', 'src/hosted/i18n/en.json', 'src/hosted/i18n/business/he.json', 'src/hosted/i18n/business/ar.json', 'src/hosted/i18n/business/en.json', 'server/src/email/templates/copy.ts']) {
    const f = path.join(ROOT, rel);
    if (fs.existsSync(f)) files.push(f);
  }
  const glossary = loadGlossary();
  const hits = files.flatMap((f) => lintFile(f, glossary));
  const hard = hits.filter((h) => fail || failsHere(h.file, h.id));
  const vocabularyFails = fail || false;
  const quoteFails = files.flatMap((f) => quoteKeyProblems(f));
  const soft = hits.filter((h) => !hard.includes(h));
  const arabic = path.join(ROOT, 'src/hosted/i18n/ar.json');
  const allVocabulary = fs.existsSync(arabic) ? arabicVocabularyProblems(arabic) : [];
  const vocabulary = [...(vocabularyFails ? allVocabulary : []), ...quoteFails];
  if (json) {
    console.log(JSON.stringify({ scanned: files.length, fail: [...hard, ...vocabulary.map((message) => ({ message }))], report: [...soft, ...(vocabularyFails ? [] : allVocabulary.map((message) => ({ message })))] }, null, 2));
  } else {
    console.log(`i18n:glossary scanned ${files.length} file(s): ${hard.length + vocabulary.length} failing, ${soft.length + (vocabularyFails ? 0 : allVocabulary.length)} reported`);
    if (soft.length) console.log(soft.map((h) => h.message).join('\n'));
    if (hard.length + vocabulary.length) console.error([...hard.map((h) => h.message), ...vocabulary].join('\n'));
  }
  if (hard.length + vocabulary.length) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
