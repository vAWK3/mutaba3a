/**
 * MUT-1885 (epic MUT-1884): the Tax Authority filing pack keeps its applicant block once, in
 * `docs/operations/tax-authority/filing-pack/applicant.md`. This check fails when a form's applicant row differs from it,
 * and lists the ⚠[key] values still waiting for Basel. `--complete` also fails while any ⚠ is left (the day Basel's values
 * are in). Run: `npx tsx scripts/tax-filing-pack-check.ts [--complete]`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILING_PACK_DIR = 'docs/operations/tax-authority/filing-pack';
const MARKER = /⚠\[([a-z_0-9]+)\]/g;

/** A form row's label (its first cell, as the form prints it) → the applicant key it carries. */
const LABEL_KEYS: Array<[prefix: string, key: string]> = [
  ['שם מגיש הבקשה', 'applicant_name_he'], ['שם בית התוכנה', 'applicant_name_he'], ['שם המבקשים', 'applicant_name_he'], ['שם', 'applicant_name_he'],
  ['מספר התיק במס הכנסה', 'income_tax_file_number'], ['מספר תיק ניכויים', 'deductions_file_number'], ['מספר העוסק לצורך מע"מ', 'vat_number'],
  ['כתובת דואר אלקטרוני מגיש הבקשה', 'applicant_email'], ['דוא"ל להתקשרות', 'applicant_email'], ['כתובת אתר בית התוכנה', 'website'],
  ['שם התוכנה בעברית', 'software_name_he'], ['שם התוכנה בלועזית', 'software_name_en'], ['מהדורה', 'software_version'],
  ['מספר המשתמשים במערכת', 'users_count'], ['מספר לקוחות', 'customers_count'],
  ['רחוב', 'address_street_he'], ['מספר בית', 'address_number'], ['עיר', 'address_city_he'], ['מיקוד', 'address_postcode'],
];
/** Contact rows: label → key suffix; columns by header word. */
const CONTACT_ROWS: Array<[prefix: string, field: string]> = [
  ['מספר טלפון נוסף', 'phone2'], ['מספר טלפון', 'phone'], ['שם', 'name'], ['תפקיד', 'role'], ['דוא', 'email'], ['כתובת דוא', 'email'],
];
const COLUMN_WORDS: Array<[word: string, who: string]> = [['אחראי', 'contact1'], ['נוסף', 'contact2'], ['חותם', 'signatory']];
/** The longest label prefix wins; a bare "שם" or "מהדורה" must be the whole label, so "שם התוכנה" is never read as a name. */
function matchLabel<T>(label: string, list: Array<[string, T]>): T | undefined {
  const hits = list.filter(([prefix]) => (prefix === 'שם' ? label === prefix : label.startsWith(prefix)));
  return hits.sort((a, b) => b[0].length - a[0].length)[0]?.[1];
}
const CASE_INSENSITIVE = new Set(['applicant_email', 'website']);

export interface Cell { key: string; value: string; file: string; line: number }
export interface PackReport { mismatches: string[]; pending: Map<string, string[]>; unknownKeys: string[] }

const cells = (line: string): string[] => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const isRule = (line: string): boolean => /^\|[\s:|-]+\|$/.test(line.trim());
/** The value without a trailing "(optional …)" note. */
const clean = (value: string): string => value.replace(/\s*\((?:optional|[^)]*optional)[^)]*\)\s*$/i, '').trim();

function rowKey(label: string, header: string[] | undefined, column: number): string | undefined {
  const who = header ? COLUMN_WORDS.find(([word]) => header[column]?.includes(word))?.[1] : undefined;
  if (who) {
    const field = matchLabel(label, CONTACT_ROWS);
    return field ? `${who}_${field}` : undefined;
  }
  return matchLabel(label, LABEL_KEYS);
}

/** Every keyed value of a markdown file's tables. A table whose header names the contact columns is read by column. */
export function readCells(file: string, text: string): Cell[] {
  const out: Cell[] = [];
  let header: string[] | undefined;
  let previous: string | undefined;
  text.split('\n').forEach((line, index) => {
    if (!line.trim().startsWith('|')) { header = undefined; previous = undefined; return; }
    if (isRule(line)) { header = previous ? cells(previous) : undefined; return; }
    previous = line;
    const row = cells(line);
    const label = row[0] ?? '';
    const byColumn = header?.some((h) => COLUMN_WORDS.some(([word]) => h.includes(word)));
    for (let column = 1; column < row.length; column += 1) {
      const value = clean(row[column] ?? '');
      if (!value) continue;
      const key = rowKey(label, byColumn ? header : undefined, column);
      if (key) out.push({ key, value, file, line: index + 1 });
    }
  });
  return out;
}

/** applicant.md: the table rows keyed by their backticked key, and the contact table by column. */
export function readApplicant(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of text.split('\n')) {
    const row = cells(line);
    const key = /^`([a-z_0-9]+)`$/.exec(row[0] ?? '')?.[1];
    if (key && row[3] !== undefined) values.set(key, clean(row[2] ?? ''));
  }
  for (const cell of readCells('applicant.md', text)) if (/^(contact1|contact2|signatory)_/.test(cell.key)) values.set(cell.key, cell.value);
  return values;
}

const norm = (key: string, value: string): string => (CASE_INSENSITIVE.has(key) ? value.toUpperCase() : value).replace(/\s+/g, ' ');

export function checkFilingPack(dir: string = FILING_PACK_DIR): PackReport {
  const applicant = readApplicant(readFileSync(join(dir, 'applicant.md'), 'utf8'));
  const report: PackReport = { mismatches: [], pending: new Map(), unknownKeys: [] };
  const formsDir = join(dir, 'forms');
  for (const name of readdirSync(formsDir).filter((f) => f.endsWith('.md')).sort()) {
    const text = readFileSync(join(formsDir, name), 'utf8');
    text.split('\n').forEach((line, index) => {
      for (const [, key] of line.matchAll(MARKER)) {
        const where = `${name}:${index + 1}`;
        report.pending.set(key!, [...(report.pending.get(key!) ?? []), where]);
        if (!applicant.has(key!) && !report.unknownKeys.includes(key!)) report.unknownKeys.push(key!);
      }
    });
    for (const cell of readCells(name, text)) {
      const expected = applicant.get(cell.key);
      if (expected === undefined) continue;
      const here = `${cell.file}:${cell.line} ${cell.key}`;
      const stillMarker = MARKER.test(expected); MARKER.lastIndex = 0;
      if (stillMarker) {
        if (!new RegExp(MARKER.source).test(cell.value) || !cell.value.includes(expected.match(new RegExp(MARKER.source))![0])) report.mismatches.push(`${here}: applicant.md still waits for it (${expected}); the form says "${cell.value}"`);
      } else if (norm(cell.key, cell.value) !== norm(cell.key, expected)) {
        report.mismatches.push(`${here}: "${cell.value}" differs from applicant.md "${expected}"`);
      }
    }
  }
  return report;
}

export function formatReport(report: PackReport): string {
  const lines = report.mismatches.map((m) => `MISMATCH ${m}`);
  for (const [key, where] of [...report.pending].sort()) lines.push(`⚠ ${key}: ${where.join(', ')}`);
  lines.push(`${report.mismatches.length} mismatches, ${report.pending.size} ⚠ keys left`);
  return lines.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const report = checkFilingPack();
  console.log(formatReport(report));
  const incomplete = process.argv.includes('--complete') && report.pending.size > 0;
  process.exit(report.mismatches.length > 0 || incomplete ? 1 : 0);
}
