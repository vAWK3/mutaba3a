import { QuestionMark } from '../../inquiries/QuestionMark';
import { Badge } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { documentTitle, type DocumentRow } from '../expenses/expenseDocumentRows';
import './expenseDocuments.css';

/**
 * MUT-2070 (layout C): one supplier document. Desktop is a grid: Document · Supplier (What for under it) · Date · State ·
 * Deductible VAT · Amount; a narrow window folds it into two lines (document and amount, then supplier and state). The state
 * is a quiet word, or the Overdue chip when overdue, never both. Deductible VAT is the figure or a dash, and the column is
 * absent for an exempt dealer. Amounts sit in `<bdi>` (DecimalAmount) so they read the same in right-to-left.
 */
/** The sentence's two amounts are placed by the dictionary's own word order, then drawn as amounts. */
const AMOUNT_MARK = '‹amount›';
const GROSS_MARK = '‹gross›';
const SPLIT = /(‹amount›|‹gross›)/;
const STATE_KEY = { TO_PAY: 'UNPAID', PARTLY_PAID: 'PARTIAL', PAID: 'SETTLED' } as const;

const MARK_KEY = { NEEDS_RECEIPT: 'hosted.documentFirst.needsReceipt', WITHOUT_RECEIPT: 'hosted.documentFirst.withoutReceipt', REJECTED: 'hosted.approval.rejected' } as const;

export interface ExpenseDocumentRowProps {
  row: DocumentRow;
  showVat: boolean;
  onOpen: (row: DocumentRow) => void;
}

export function ExpenseDocumentRow({ row, showVat, onOpen }: ExpenseDocumentRowProps) {
  const { t, language } = useLanguage();
  const word = t(`hosted.bills.state.${STATE_KEY[row.state]}`);
  const mark = row.mark ? (
    <Badge variant={row.mark === 'NEEDS_RECEIPT' ? 'warning' : row.mark === 'REJECTED' ? 'overdue' : 'neutral'} size="sm" data-testid="expense-document-mark" data-mark={row.mark}>
      {t(MARK_KEY[row.mark])}
    </Badge>
  ) : null;
  const state = row.overdue ? (
    <Badge variant="overdue" size="sm" data-testid="expense-document-overdue">
      {t('hosted.expenseDocuments.overdue')}
    </Badge>
  ) : (
    mark ?? <span className="hp-xdoc-state" data-testid="expense-document-state" data-state={row.state}>
      {word}
    </span>
  );
  const amount =
    row.left !== null ? (
      <span className="hp-xdoc-left">
        {t('hosted.expenseDocuments.left', { amount: AMOUNT_MARK, gross: GROSS_MARK })
          .split(SPLIT)
          .map((part, i) => (part === AMOUNT_MARK ? <DecimalAmount key={i} value={row.left!} currency={row.currency} /> : part === GROSS_MARK ? <DecimalAmount key={i} value={row.amount} currency={row.currency} /> : part))}
      </span>
    ) : (
      <DecimalAmount value={row.amount} currency={row.currency} />
    );
  return (
    <li className="hp-xdoc-item">
      <button type="button" className="hp-xdoc-row press" onClick={() => onOpen(row)} data-testid="expense-document-row" data-source={row.source}>
        <span className="hp-xdoc-doc">
          {documentTitle(row, t)}
          <QuestionMark inquiry={row.question} side="client" />
        </span>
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
