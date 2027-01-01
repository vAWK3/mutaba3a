/**
 * MUT-2764: precision and recall of the readers of a document's own, order and payment numbers, per language.
 *
 *   npx tsx scripts/bench-document-numbers.ts [samples.json]
 *
 * `samples.json` is `[{ "lang": "he" | "ar" | "en", "lines": ["row one", ...], "documentNumber"?, "orderNumber"?,
 * "paymentNumber"? }]`, the document's OCR rows in reading order. The committed set beside this file is invented (no real
 * person's document) and clean text: it measures the label rules, not OCR or the AI reader. Prints a table only.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normalizeDocumentNumber } from '../src/expenses/identifiers.js';
import { MIN_FIELD_CONFIDENCE } from '../src/receipts/extract/confidence.js';
import { readDocumentNumber, readOrderNumber, readPaymentNumber } from '../src/receipts/extract/docno.js';
import { orderedRows } from '../src/receipts/extract/rows.js';

const FIELDS = { documentNumber: readDocumentNumber, orderNumber: readOrderNumber, paymentNumber: readPaymentNumber };
type Field = keyof typeof FIELDS;
type Sample = { lang: 'he' | 'ar' | 'en'; lines: string[] } & Partial<Record<Field, string>>;

const samples = JSON.parse(readFileSync(process.argv[2] ?? fileURLToPath(new URL('./bench-document-numbers.samples.json', import.meta.url)), 'utf8')) as Sample[];

/** A sample's answers as the product keeps them: only a confident reading. */
const results = samples.flatMap((sample) => {
  const rows = orderedRows(sample.lines.map((text, i) => ({ text, conf: 0.95, box: [0, i * 20, 400, i * 20 + 18] as const })));
  return (Object.keys(FIELDS) as Field[]).map((field) => {
    const read = FIELDS[field](rows);
    const answer = read && read.rule * read.conf >= MIN_FIELD_CONFIDENCE ? normalizeDocumentNumber(read.value) : null;
    const truth = normalizeDocumentNumber(sample[field]);
    return { lang: sample.lang, field, truth, answer };
  });
});

const pct = (n: number, d: number) => (d === 0 ? '   -  ' : `${((100 * n) / d).toFixed(1).padStart(5)}%`);
console.log(`samples: ${samples.length}`);
console.log('lang field              n  precision  recall  wrong');
for (const lang of ['he', 'ar', 'en'] as const) {
  for (const field of Object.keys(FIELDS) as Field[]) {
    const of = results.filter((r) => r.lang === lang && r.field === field);
    const truths = of.filter((r) => r.truth).length;
    const said = of.filter((r) => r.answer);
    const right = said.filter((r) => r.answer === r.truth).length;
    console.log(`${lang.padEnd(4)} ${field.padEnd(16)} ${String(truths).padStart(3)}     ${pct(right, said.length)}  ${pct(right, truths)}  ${String(said.length - right).padStart(3)}`);
  }
}
