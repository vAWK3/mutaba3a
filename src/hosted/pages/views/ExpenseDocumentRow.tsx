import { Badge } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import type { DocumentRow } from '../expenses/expenseDocumentRows';
import './expenseDocuments.css';

/**
 * MUT-2070 (layout C): one supplier document. Desktop is a grid: Document · Supplier (What for under it) · Date · State ·
 * Deductible VAT · Amount; a narrow window folds it into two lines (document and amount, then supplier and state). The state
 * is a quiet word, or the Overdue chip when overdue, never both. Deductible VAT is the figure or a dash, and the column is
 * absent for an exempt dealer. Amounts sit in `<bdi>` (DecimalAmount) so they read the same in right-to-left.
 */
const STATE_KEY = { TO_PAY: 'UNPAID', PARTLY_PAID: 'PARTIAL', PAID: 'SETTLED' } as const;

export interface ExpenseDocumentRowProps {
  row: DocumentRow;
  showVat: boolean;
  onOpen: (row: DocumentRow) => void;
}

export function documentTitle(row: Pick<DocumentRow, 'kind' | 'number'>, t: (key: string) => string): string {
  const name = row.kind ? t(`hosted.receipts.kind.${row.kind}`) : t('hosted.expenseDocuments.kindUnknown');
  return row.number ? `${name} ${row.number}` : name;
}

export function ExpenseDocumentRow({ row, showVat, onOpen }: ExpenseDocumentRowProps) {
  const { t, language } = useLanguage();
  const word = t(`hosted.bills.state.${STATE_KEY[row.state]}`);
  const state = row.overdue ? (
    <Badge variant="overdue" size="sm" data-testid="expense-document-overdue">
      {t('hosted.expenseDocuments.overdue')}
    </Badge>
  ) : (
    <span className="hp-xdoc-state" data-testid="expense-document-state" data-state={row.state}>
      {word}
    </span>
  );
  const amount =
    row.left !== null ? (
      <span className="hp-xdoc-left">
        {t('hosted.expenseDocuments.left', { amount: '\u0000', gross: '\u0001' })
          .split(/(\u0000|\u0001)/)
          .map((part, i) => (part === '\u0000' ? <DecimalAmount key={i} value={row.left!} currency={row.currency} /> : part === '\u0001' ? <DecimalAmount key={i} value={row.amount} currency={row.currency} /> : part))}
      </span>
    ) : (
      <DecimalAmount value={row.amount} currency={row.currency} />
    );
  return (
    <li className="hp-xdoc-item">
      <button type="button" className="hp-xdoc-row press" onClick={() => onOpen(row)} data-testid="expense-document-row" data-source={row.source}>
        <span className="hp-xdoc-doc">{documentTitle(row, t)}</span>
        <span className="hp-xdoc-supplier">
          <bdi dir="auto">{row.supplier}</bdi>
          {row.whatFor && (
            <bdi dir="auto" className="hp-xdoc-what">
              {row.whatFor}
            </bdi>
          )}
        </span>
        <span className="hp-xdoc-date">{formatDay(row.date, language)}</span>
        <span className="hp-xdoc-statecell">{state}</span>
        {showVat && (
          <span className="hp-xdoc-vat" data-testid="expense-document-vat">
            {row.deductibleVat !== null ? <DecimalAmount value={row.deductibleVat} currency={row.currency} /> : '—'}
          </span>
        )}
        <span className="hp-xdoc-amount">{amount}</span>
      </button>
    </li>
  );
}

export function ExpenseDocumentsHead({ showVat, dueLabel }: { showVat: boolean; dueLabel: boolean }) {
  const { t } = useLanguage();
  return (
    <div className="hp-xdoc-head" aria-hidden="true">
      <span>{t('hosted.expenseDocuments.columns.document')}</span>
      <span>{t('hosted.expenseDocuments.columns.supplier')}</span>
      <span>{t(dueLabel ? 'hosted.expenseDocuments.columns.due' : 'hosted.expenseDocuments.columns.date')}</span>
      <span>{t('hosted.expenseDocuments.columns.state')}</span>
      {showVat && <span>{t('hosted.expenseDocuments.columns.deductibleVat')}</span>}
      <span>{t('hosted.expenseDocuments.columns.amount')}</span>
    </div>
  );
}
