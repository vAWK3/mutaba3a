import { readFileSync } from 'node:fs';
import { extractCheque, type ChequeFields } from '../cheques/read/extract.js';
import { formatMoney } from '../money.js';
import type { OcrLine } from '../receipts/extract/types.js';

/**
 * MUT-1478 AC 5 (epic MUT-1401): the cheque set's per-field accuracy, over the API's real extractor.
 *
 *   tsx src/scripts/cheque-bench.ts <reads.json>
 *
 * Input: [{ id, result: { lines }, expected: { number?, bankCode?, branch?, account?, amount?, date?, payeeName?, drawerName? } }],
 * the sidecar's reads of the accountant's cheque samples (server/ocr/bench/cheques/README.md) and what each says. A field
 * is right when it is read and equals what the cheque says; a field the cheque has and the read left empty is a miss.
 * Prints the table, and exits 1 under the release bar (Basel, 2026-12-08): at least 95% on number, bank, branch and
 * account (the CMC-7 line), at least 90% on amount and date. A miss blocks the release, not the build. Local only:
 * nothing here is logged or sent anywhere, and the samples never enter the repo.
 */
interface BenchRead {
  id: string;
  result: { lines?: OcrLine[] };
  expected: Partial<Record<(typeof FIELDS)[number], string>>;
}

const FIELDS = ['number', 'bankCode', 'branch', 'account', 'amount', 'date', 'payeeName', 'drawerName'] as const;
/** The release bar: a field not listed has none (the names are the person's to confirm). */
export const BAR: Partial<Record<(typeof FIELDS)[number], number>> = { number: 0.95, bankCode: 0.95, branch: 0.95, account: 0.95, amount: 0.9, date: 0.9 };

export function valueOf(fields: ChequeFields, name: (typeof FIELDS)[number]): string | null {
  if (name === 'amount') return fields.amountMinor ? formatMoney({ minor: BigInt(fields.amountMinor.value), currency: (fields.currency?.value ?? 'ILS') as 'ILS' }) : null;
  return fields[name]?.value ?? null;
}

export function score(reads: readonly BenchRead[]) {
  return FIELDS.map((name) => {
    const rows = reads.filter((r) => r.expected[name] !== undefined);
    const right = rows.filter((r) => valueOf(extractCheque({ lines: r.result.lines ?? [] }), name) === r.expected[name]).length;
    const rate = rows.length ? right / rows.length : null;
    const bar = BAR[name];
    return { name, total: rows.length, right, rate, bar, pass: bar === undefined || rate === null ? true : rate >= bar };
  });
}

if (process.argv[1]?.endsWith('cheque-bench.ts')) {
  const path = process.argv[2];
  if (!path) {
    process.stderr.write('usage: cheque-bench.ts <reads.json>\n');
    process.exit(2);
  }
  const table = score(JSON.parse(readFileSync(path, 'utf8')) as BenchRead[]);
  for (const r of table) process.stdout.write(`${r.name.padEnd(10)} ${String(r.right).padStart(4)}/${String(r.total).padEnd(4)} ${r.rate === null ? '   -  ' : `${(r.rate * 100).toFixed(1)}%`.padStart(6)}  ${r.bar === undefined ? '' : `bar ${(r.bar * 100).toFixed(0)}% ${r.pass ? 'ok' : 'BELOW'}`}\n`);
  process.exit(table.every((r) => r.pass) ? 0 : 1);
}
