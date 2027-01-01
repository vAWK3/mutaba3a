import { QuestionMark } from '../../inquiries/QuestionMark';
import { Badge } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { problemLine } from '../../lib/allocationProblem';
import { documentTitle, type DocumentRow } from '../expenses/expenseDocumentRows';
import './expenseDocuments.css';

/**
 * MUT-2070 (layout C): one supplier document. Desktop is a grid: Document · Supplier (What for under it) · Date · Due (MUT-1793) ·
 * State · Deductible VAT · Amount; a narrow list folds it: document and amount, supplier and state, then the one date that matters. The state
 * is a quiet word, or how many days late the bill is (MUT-2595), never both. Deductible VAT is the figure or a dash, and the column is
 * absent for an exempt dealer. Amounts sit in `<bdi>` (DecimalAmount) so they read the same in right-to-left.
 */
/** The sentence's two amounts are placed by the dictionary's own word order, then drawn as amounts. */
const AMOUNT_MARK = '‹amount›';
const GROSS_MARK = '‹gross›';
const SPLIT = /(‹amount›|‹gross›)/;
const STATE_KEY = { TO_PAY: 'UNPAID', PARTLY_PAID: 'PARTIAL', PAID: 'SETTLED' } as const;

const MARK_KEY = { NEEDS_RECEIPT: 'hosted.documentFirst.needsReceipt', WITHOUT_RECEIPT: 'hosted.documentFirst.withoutReceipt', REJECTED: 'hosted.approval.rejected', WAITING_APPROVAL: 'hosted.approval.waiting' } as const;

export interface ExpenseDocumentRowProps {
  row: DocumentRow;
  showVat: boolean;
  /** The business's country gives allocation numbers: without them neither warning shows. */
  showAllocation: boolean;
  onOpen: (row: DocumentRow) => void;
}

export function ExpenseDocumentRow({ row, showVat, showAllocation, onOpen }: ExpenseDocumentRowProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const word = t(`hosted.bills.state.${STATE_KEY[row.state]}`);
  const mark = row.mark ? (
    <Badge variant={row.mark === 'NEEDS_RECEIPT' ? 'warning' : row.mark === 'REJECTED' ? 'overdue' : row.mark === 'WAITING_APPROVAL' ? 'unpaid' : 'neutral'} size="sm" data-testid="expense-document-mark" data-mark={row.mark}>
      {t(MARK_KEY[row.mark])}
    </Badge>
  ) : null;
  const problem = showAllocation ? problemLine(t, row.allocationCheck, language) : null;
  const state = row.overdue ? (
    <Badge variant="overdue" size="sm" data-testid="expense-document-overdue">
      {tp('hosted.bills.due.late', row.daysOverdue)}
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
        <span className="hp-xdoc-due">{row.due && formatDay(row.due, language)}</span>
        <span className="hp-xdoc-statecell">
          {state}
          {showAllocation && row.allocationNumberMissing && (
            <Badge variant="warning" size="sm" className="hp-xdoc-flag" title={t('hosted.expenses.allocation.missing')} data-testid="expense-allocation-missing">
              {t('hosted.expenses.allocation.badge')}
            </Badge>
          )}
          {problem && (
            <Badge variant="warning" size="sm" className="hp-xdoc-flag" data-testid="expense-allocation-check">
              {problem}
            </Badge>
          )}
        </span>
        {showVat && (
          <span className="hp-xdoc-vat" data-testid="expense-document-vat">
            {row.deductibleVat !== null ? <DecimalAmount value={row.deductibleVat} currency={row.currency} /> : '—'}
          </span>
        )}
        <span className="hp-xdoc-amount">{amount}</span>
        <span className="hp-doc-narrow-date">{row.due && row.state !== 'PAID' ? t('hosted.dates.due', { date: formatDay(row.due, language) }) : formatDay(row.date, language)}</span>
      </button>
    </li>
  );
}

export function ExpenseDocumentsHead({ showVat }: { showVat: boolean }) {
  const { t } = useLanguage();
  return (
    <div className="hp-xdoc-head" aria-hidden="true">
      <span>{t('hosted.expenseDocuments.columns.document')}</span>
      <span>{t('hosted.expenseDocuments.columns.supplier')}</span>
      <span>{t('hosted.expenseDocuments.columns.date')}</span>
      <span>{t('hosted.expenseDocuments.columns.due')}</span>
      <span>{t('hosted.expenseDocuments.columns.state')}</span>
      {showVat && <span>{t('hosted.expenseDocuments.columns.deductibleVat')}</span>}
      <span>{t('hosted.expenseDocuments.columns.amount')}</span>
    </div>
  );
}
