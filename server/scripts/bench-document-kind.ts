/**
 * MUT-1421: per-kind precision and recall of the document-kind classifier over labelled samples.
 *
 *   npx tsx scripts/bench-document-kind.ts <samples.json>
 *
 * `samples.json` is `[{ "kind": "BILL" | "RECEIPT" | "TAX_INVOICE" | "TAX_INVOICE_RECEIPT" | "CARD_SLIP" | "OTHER", "lines": ["row one", ...] }]`,
 * the document's OCR rows in reading order (what the OCR service answers, text only). The MUT-1007 prod sample set and the
 * accountant's samples stay outside the repo; so does their text. Prints a table and nothing else: never a line of a sample.
 */
import { readFileSync } from 'node:fs';
import { classifyDocumentKind } from '../src/receipts/extract/document-kind.js';
import { orderedRows } from '../src/receipts/extract/rows.js';
import { MIN_FIELD_CONFIDENCE } from '../src/receipts/extract/confidence.js';
import { RECEIPT_DOCUMENT_KINDS, type ReceiptDocumentKind } from '../src/repositories/ports.js';

interface Sample {
  kind: ReceiptDocumentKind;
  lines: string[];
}

const path = process.argv[2];
if (!path) {
  console.error('usage: bench-document-kind <samples.json>');
  process.exit(2);
}
const samples = JSON.parse(readFileSync(path, 'utf8')) as Sample[];

/** A sample's answer as the product sees it: only a confident reading is kept, anything else is "OTHER" (no chip). */
function answerOf(sample: Sample): ReceiptDocumentKind {
  const rows = orderedRows(sample.lines.map((text, i) => ({ text, conf: 0.95, box: [0, i * 20, 400, i * 20 + 18] as const })));
  const read = classifyDocumentKind(rows);
  return read && read.rule * read.conf >= MIN_FIELD_CONFIDENCE ? read.value : 'OTHER';
}

const pairs = samples.map((s) => ({ truth: s.kind, answer: answerOf(s) }));
const pct = (n: number, d: number) => (d === 0 ? '   -  ' : `${((100 * n) / d).toFixed(1).padStart(5)}%`);
console.log(`samples: ${pairs.length}`);
console.log('kind                  n   precision  recall');
for (const kind of RECEIPT_DOCUMENT_KINDS) {
  const truth = pairs.filter((p) => p.truth === kind);
  const said = pairs.filter((p) => p.answer === kind);
  const right = pairs.filter((p) => p.truth === kind && p.answer === kind).length;
  console.log(`${kind.padEnd(20)} ${String(truth.length).padStart(3)}   ${pct(right, said.length)}   ${pct(right, truth.length)}`);
}
