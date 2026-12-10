import { describe, expect, it } from 'vitest';
import { EXPORT_TERMS, STATEMENT_MOVEMENT_TERM } from '../../../../server/src/export-terms/terms';
import { STATEMENT_LABELS } from '../../../../server/src/statements/pdf/labels';
import ar from '../ar.json';
import en from '../en.json';
import he from '../he.json';

/**
 * MUT-1206 (ADR-426 amendment): the portal cannot import server code into its bundle, so the statement CSV keeps its own
 * copies of the accounting words (`hosted.ledger.export.kinds.*`, `hosted.ledger.statement.csv.cols.*`). The server's
 * `export-terms/terms.ts` is the source; this root-suite test (it may import server code, as `src/hosted/local` does)
 * fails when a copy drifts. The public statement page's movement words come from the server's statement model, which
 * reads the same map, so they are covered by the PDF label check below.
 */
type Tree = { [key: string]: string | Tree };
const pick = (tree: Tree, key: string): string => key.split('.').reduce<string | Tree>((node, part) => (node as Tree)[part], tree) as string;
const LANGS = { en, ar, he } as const;

describe.each(['en', 'ar', 'he'] as const)('export words in %s', (lang) => {
  const tree = LANGS[lang] as Tree;
  const terms = EXPORT_TERMS[lang];

  it.each(Object.entries(STATEMENT_MOVEMENT_TERM))('the statement CSV names a %s line as the map does', (kind, term) => {
    expect(pick(tree, `hosted.ledger.export.kinds.${kind}`)).toBe(terms[term]);
  });

  it('the statement CSV columns are the map’s billed amount and cash receipts', () => {
    expect(pick(tree, 'hosted.ledger.statement.csv.cols.billed')).toBe(terms.billedAmount);
    expect(pick(tree, 'hosted.ledger.statement.csv.cols.received')).toBe(terms.cashReceipts);
  });

  it('the ledger card PDF and the public statement page print the map’s movement words', () => {
    const labels = STATEMENT_LABELS[lang];
    expect([labels.charge, labels.payment, labels.reversal, labels.refund, labels.credit]).toEqual([
      terms.accountsReceivable,
      terms.cashReceipts,
      terms.receiptReversed,
      terms.refund,
      terms.creditNote,
    ]);
  });
});
