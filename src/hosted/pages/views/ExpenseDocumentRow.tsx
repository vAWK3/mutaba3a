import { MadeInCaption } from '../../components/MadeInCaption';
import { ExpenseThumb } from '../../components/documentFirst/ExpenseDocumentMark';
import { OfficeWroteMark } from '../../components/OfficeWroteMark';
import type { ExpenseFirstReceipt, MadeIn } from '../../api/client';
import type { OfficeWriterOf } from '../client-books/clientBookWriteRules';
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

/** MUT-2595: what the Expenses list of the new navigation shows beside the document itself. */
export interface ExpenseRowDetails {
  profileId: string;
  category: string;
  client: string;
  firstReceipt?: ExpenseFirstReceipt | null;
  /** MUT-1728: the accountant's office wrote or amended it. */
  writer?: OfficeWriterOf | null;
  madeIn?: MadeIn;
  /** MUT-309: a bill payment posted it. */
  fromBill?: boolean;
  /** MUT-312: dated in a closed month. */
  closed?: boolean;
  /** MUT-91: just saved. */
  flashed?: boolean;
}

export interface ExpenseDocumentRowProps {
  row: DocumentRow;
  showVat: boolean;
  /** The business's country gives allocation numbers: without them neither warning shows. */
  showAllocation: boolean;
  onOpen: (row: DocumentRow) => void;
  /** Adds the Category and Client columns and the row's marks; the head takes `columns` with it. */
  details?: ExpenseRowDetails;
}

export function ExpenseDocumentRow({ row, showVat, showAllocation, onOpen, details }: ExpenseDocumentRowProps) {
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
    <li className={`hp-xdoc-item${details?.flashed ? ' row-flash' : ''}`}>
      <button type="button" className="hp-xdoc-row press" onClick={() => onOpen(row)} data-testid="expense-document-row" data-source={row.source}>
        <span className="hp-xdoc-doc">
          {details?.firstReceipt && <ExpenseThumb profileId={details.profileId} receipt={details.firstReceipt} />}
          {documentTitle(row, t)}
          {details?.writer && (
            <>
              {' '}
              <OfficeWroteMark writer={details.writer} />
            </>
          )}
          <QuestionMark inquiry={row.question} side="client" />
        </span>
        <span className="hp-xdoc-supplier">
          <bdi dir="auto">{row.supplier}</bdi>
          {row.whatFor && (
            <bdi dir="auto" className="hp-xdoc-what">
              {row.whatFor}
            </bdi>
          )}
          <MadeInCaption madeIn={details?.madeIn} />
        </span>
        {details && (
          <>
            <span className="hp-xdoc-category" data-testid="expense-document-category">
              <bdi dir="auto">{details.category}</bdi>
            </span>
            <span className="hp-xdoc-client" data-testid="expense-document-client">
              <bdi dir="auto">{details.client}</bdi>
            </span>
          </>
        )}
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
          {details?.fromBill && (
            <Badge variant="neutral" size="sm" className="hp-xdoc-flag" data-testid="expense-from-bill">
              {t('hosted.bills.posted.badge')}
            </Badge>
          )}
          {details?.closed && (
            <Badge variant="neutral" size="sm" className="hp-xdoc-flag hp-pill-closed" data-testid="expense-month-closed">
              {t('hosted.close.closed')}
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

export function ExpenseDocumentsHead({ showVat, columns = false }: { showVat: boolean; columns?: boolean }) {
  const { t } = useLanguage();
  return (
    <div className="hp-xdoc-head" aria-hidden="true">
      <span>{t('hosted.expenseDocuments.columns.document')}</span>
      <span>{t('hosted.expenseDocuments.columns.supplier')}</span>
      {columns && <span className="hp-xdoc-category">{t('hosted.expenses.columns.category')}</span>}
      {columns && <span className="hp-xdoc-client">{t('hosted.expenses.columns.client')}</span>}
      <span>{t('hosted.expenseDocuments.columns.date')}</span>
      <span>{t('hosted.expenseDocuments.columns.due')}</span>
      <span>{t('hosted.expenseDocuments.columns.state')}</span>
      {showVat && <span>{t('hosted.expenseDocuments.columns.deductibleVat')}</span>}
      <span>{t('hosted.expenseDocuments.columns.amount')}</span>
    </div>
  );
}
