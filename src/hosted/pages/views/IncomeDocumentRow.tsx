import { QuestionMark } from '../../inquiries/QuestionMark';
import { Badge } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import { stateLabel } from '../../components/stateLabel';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { incomeNarrowDue, type IncomeDocumentRow as Row } from './incomeDocumentRows';
import './incomeDocuments.css';

/**
 * MUT-2030 (layout C): one document of Income's list. Desktop is a grid: Document (the receipts that paid it beside its
 * title) · Client · Date · Due (MUT-1793) · State · Amount; a narrow list folds it and shows the one date that matters. The state is a quiet word, or the Overdue
 * or Due chip, never both. Amounts sit in `<bdi>` (DecimalAmount) so they read the same in right-to-left.
 */
const AMOUNT_MARK = '‹amount›';
const GROSS_MARK = '‹gross›';
const SPLIT = /(‹amount›|‹gross›)/;

const MARK_KEY = { TO_ISSUE: 'hosted.invoices.tabs.toIssue', TO_ATTACH: 'hosted.invoices.tabs.toAttach', WITHOUT_DOCUMENT: 'hosted.documentFirst.withoutDocument', ISSUED_ELSEWHERE: 'hosted.moneyPages.external' } as const;

export interface IncomeDocumentRowProps {
  row: Row;
  showClient: boolean;
  /** Absent on an entry whose drawer this person cannot open: the row is not a button. */
  onOpen?: ((row: Row) => void) | undefined;
  /** Under the row, outside its button: the customer's collection steps (MUT-2324). */
  children?: React.ReactNode;
}

export function IncomeDocumentRow({ row, showClient, onOpen, children }: IncomeDocumentRowProps) {
  const { t, language } = useLanguage();
  const name = (docType: string, number: string) => `${t(`hosted.issue.types.${docType}`)} ${number}`;
  const mark = row.entry ? (
    <Badge variant={row.entry.mark === 'WITHOUT_DOCUMENT' ? 'neutral' : 'warning'} size="sm" data-testid="income-document-mark" data-mark={row.entry.mark}>
      {t(MARK_KEY[row.entry.mark])}
    </Badge>
  ) : null;
  // One state cell: a chip wins it, and the mark moves under the title; else the mark takes the word's place.
  const state =
    row.chip?.kind === 'overdue' ? (
      <Badge variant="overdue" size="sm" data-testid="income-document-overdue">
        {stateLabel(t, language, { key: 'OVERDUE', tone: 'overdue', days: row.chip.days })}
      </Badge>
    ) : row.chip?.kind === 'due' ? (
      <Badge variant="overdue" size="sm" data-testid="income-document-due">
        {t('hosted.status.item.DUE')}
      </Badge>
    ) : (
      mark ?? <span className="hp-idoc-state" data-testid="income-document-state" data-state={row.word}>
        {t(row.word === 'WRITTEN_OFF' ? 'hosted.moneyPages.writtenOff' : `hosted.issue.state.${row.word}`)}
      </span>
    );
  const amount =
    row.left !== null ? (
      <span className="hp-idoc-left">
        {t('hosted.incomeDocuments.left', { amount: AMOUNT_MARK, gross: GROSS_MARK })
          .split(SPLIT)
          .map((part, i) => (part === AMOUNT_MARK ? <DecimalAmount key={i} value={row.left!} currency={row.currency} /> : part === GROSS_MARK ? <DecimalAmount key={i} value={row.amount} currency={row.currency} /> : part))}
      </span>
    ) : (
      <DecimalAmount value={row.amount} currency={row.currency} />
    );
  const due = incomeNarrowDue(row);
  const cells = (
    <>
      <span className="hp-idoc-doc">
        <span>{row.entry ? <bdi dir="auto">{row.entry.title || row.number}</bdi> : name(row.docType!, row.number)}<QuestionMark inquiry={row.question} side="client" /></span>
        {row.paidBy.length > 0 && (
          <span className="hp-idoc-paidby" data-testid="income-document-paidby">
            {row.paidBy.map((p) => name(p.docType, p.number)).join(' · ')}
          </span>
        )}
        {row.chip && mark}
      </span>
      {showClient && (
        <span className="hp-idoc-client">
          <bdi dir="auto">{row.client}</bdi>
        </span>
      )}
      <span className="hp-idoc-date">{formatDay(row.date, language)}</span>
      <span className="hp-idoc-due">{row.due && formatDay(row.due, language)}</span>
      <span className="hp-idoc-statecell">{state}</span>
      <span className="hp-idoc-amount">{amount}</span>
      <span className="hp-doc-narrow-date">{due ? t('hosted.dates.due', { date: formatDay(due, language) }) : formatDay(row.date, language)}</span>
    </>
  );
  return (
    <li className="hp-idoc-item">
      {onOpen ? (
        <button type="button" className="hp-idoc-row press" onClick={() => onOpen(row)} data-testid="income-document-row" data-doc-id={row.id}>
          {cells}
        </button>
      ) : (
        <div className="hp-idoc-row hp-idoc-row--static" data-testid="income-document-row" data-doc-id={row.id}>
          {cells}
        </div>
      )}
      {children}
    </li>
  );
}

export function IncomeDocumentsHead({ showClient }: { showClient: boolean }) {
  const { t } = useLanguage();
  return (
    <div className="hp-idoc-head" aria-hidden="true">
      <span>{t('hosted.issue.colDocument')}</span>
      {showClient && <span>{t('hosted.issue.colClient')}</span>}
      <span>{t('hosted.issue.colDate')}</span>
      <span>{t('hosted.expenseDocuments.columns.due')}</span>
      <span>{t('hosted.incomeDocuments.columns.state')}</span>
      <span>{t('hosted.issue.colAmount')}</span>
    </div>
  );
}
