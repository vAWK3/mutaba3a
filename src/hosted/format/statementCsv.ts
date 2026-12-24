import { csvDocument, type CsvCell } from '../../../server/src/period-pack/csv';
import type { CustomerStatement, StatementLine } from '../api/client';
import { isZeroDecimal } from './DecimalAmount';

/**
 * MUT-9: the client statement as a CSV, built from the statement endpoint's own pages. Pure: no fetch, no clock (the
 * date is passed in), no i18n runtime (the caller resolves every label with `t()`), and no `Number()` anywhere. Amounts
 * are the canonical decimal strings the API sent, written as they are: billed, received and balance are the server's
 * `totals` and `closingBalance`, never recomputed here, so they are the figures the ledger card shows (ADR-355).
 *
 * Column order is the same in Arabic and English (the sheet mirrors itself for an RTL locale); digits and dates are
 * ASCII so a spreadsheet reads them as numbers and dates; no bidi marks go into a cell.
 */

/** A whole statement: the endpoint's head plus every line. */
export type FullStatement = Omit<CustomerStatement, 'nextCursor' | 'lines'> & { lines: StatementLine[] };

export interface StatementCsvLabels {
  title: string;
  period: string;
  periodAll: string;
  generated: string;
  currency: string;
  cols: { date: string; type: string; number: string; matter: string; details: string; billed: string; received: string; balance: string };
  opening: string;
  total: string;
  inCredit: string;
  /** With `{position}` and `{of}`. */
  installment: string;
  kinds: Record<StatementLine['kind'], string>;
  methods: Record<string, string>;
}

export interface StatementCsvInput {
  client: string;
  /** Today, YYYY-MM-DD, from the caller. */
  generatedOn: string;
  sections: ReadonlyArray<{ currency: string; statement: FullStatement }>;
  labels: StatementCsvLabels;
  /** A matter's name from its id; undefined where unknown. */
  matterName: (projectId: string) => string | undefined;
}

const text = (value: string): CsvCell => ({ text: value });
const raw = (value: string): CsvCell => ({ raw: value });
/** A zero on a line is left empty (as the ledger card does); a total is always written. */
const money = (value: string): CsvCell => (isZeroDecimal(value) ? '' : raw(value));

function details(line: StatementLine, labels: StatementCsvLabels): string {
  const method = (m: string) => labels.methods[m] ?? m;
  switch (line.kind) {
    case 'CHARGE': {
      const o = line.origin;
      if (o.type === 'INSTALLMENT') return labels.installment.replace('{position}', String(o.position)).replace('{of}', String(o.of));
      if (o.type === 'RETAINER_CHARGE') return o.serviceMonth;
      if (o.type === 'ADJUSTMENT') return o.title ?? '';
      return '';
    }
    case 'CREDIT':
      return line.reason;
    case 'PAYMENT':
      return [method(line.method), line.reference].filter(Boolean).join(' ');
    case 'PAYMENT_REVERSAL':
      return [line.reason, line.cheque?.number].filter(Boolean).join(' ');
    case 'REFUND':
      return [method(line.method), line.reference].filter(Boolean).join(' ');
  }
}

function block({ currency, statement }: StatementCsvInput['sections'][number], input: StatementCsvInput): CsvCell[][] {
  const { labels, matterName } = input;
  const c = labels.cols;
  const inCredit = statement.closingBalance.startsWith('-') && !isZeroDecimal(statement.closingBalance);
  return [
    [text(labels.currency), text(currency)],
    [c.date, c.type, c.number, c.matter, c.details, c.billed, c.received, c.balance].map(text),
    [text(labels.opening), '', '', '', '', '', '', raw(statement.openingBalance)],
    ...statement.lines.map((line): CsvCell[] => [
      raw(line.date),
      text(labels.kinds[line.kind]),
      text(line.number ?? ''),
      text((line.projectId && matterName(line.projectId)) || ''),
      text(details(line, labels)),
      money(line.debit),
      money(line.credit),
      raw(line.runningBalance),
    ]),
    [text(labels.total), '', '', '', '', raw(statement.totals.debit), raw(statement.totals.credit), raw(statement.closingBalance), ...(inCredit ? [text(labels.inCredit)] : [])],
  ];
}

/** The file's text, starting with the UTF-8 BOM, one block per currency. */
export function buildStatementCsv(input: StatementCsvInput): string {
  const { labels, sections } = input;
  const first = sections[0]?.statement;
  const period: CsvCell[] = first?.from && first.to ? [text(labels.period), raw(first.from), raw(first.to)] : [text(labels.period), text(labels.periodAll)];
  const rows: CsvCell[][] = [[text(labels.title), text(input.client)], period, [text(labels.generated), raw(input.generatedOn)], []];
  sections.forEach((section, i) => {
    if (i > 0) rows.push([]);
    rows.push(...block(section, input));
  });
  return csvDocument(rows);
}

const NAME_MAX = 60;
// eslint-disable-next-line no-control-regex -- control characters are exactly what a file name must not carry
const UNSAFE_NAME_CHARS = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

/** `statement-<client>-<from>_<to>.csv`; unbounded is `statement-<client>-all_<today>.csv`. Arabic letters stay. */
export function statementFileName(client: string, from: string | null, to: string | null, today: string): string {
  const name = client.replace(UNSAFE_NAME_CHARS, '').trim().replace(/\s+/g, '-').slice(0, NAME_MAX).replace(/^-+|-+$/g, '') || 'client';
  return `statement-${name}-${from && to ? `${from}_${to}` : `all_${today}`}.csv`;
}
