import type { ReactNode } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { useLanguage } from '../../../lib/i18n/core';
import { stateLabel } from '../../components/stateLabel';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { QuestionMark } from '../../inquiries/QuestionMark';
import { incomeNarrowDue } from '../views/incomeDocumentRows';
import { incomeWordKey, type IncomeListRow } from './incomePlace';

const AMOUNT_MARK = '‹amount›';
const GROSS_MARK = '‹gross›';
const SPLIT = /(‹amount›|‹gross›)/;

export interface IncomeListRowProps {
  row: IncomeListRow;
  /** Absent: the person cannot open its drawer, so the row is not a button. */
  onOpen?: (() => void) | undefined;
  onOpenCreditNote: (id: string) => void;
  /** The pick box of a document; an entry has none. */
  pick?: { checked: boolean; disabled: boolean; onPick: (shift: boolean) => void } | undefined;
  /** The row's own step (Make the invoice, Undo). */
  action?: ReactNode;
  children?: ReactNode;
  /** MUT-2799: this document still has no allocation number: that is what its state says. */
  noNumber?: boolean;
}

/** The row's name: the document, another program's invoice, or what the money was for. */
function useRowName() {
  const { t } = useLanguage();
  const named = (docType: string | null, number: string) => (docType ? `${t(`hosted.issue.types.${docType}`)} ${number}` : t('hosted.invoiceCopies.item', { number }));
  // MUT-2793: an entry with several papers behind it says how many, never the first one's number as if it were alone.
  const daily = (count: number) => t('hosted.invoices.external.daily', { count });
  return (row: IncomeListRow): string =>
    row.external ? (row.external.papers ? daily(row.external.papers) : named(row.external.docType, row.external.number)) : row.entry ? row.entry.title || row.number : named(row.docType, row.number);
}

/**
 * MUT-2539: a row of Income: the document (what it is, and one quiet line of what sets it apart), the customer, the date, its
 * state and the amount. The credit notes on an invoice are lines under it with their minus, never rows of money to collect.
 */
export function IncomeListRowItem({ row, onOpen, onOpenCreditNote, pick, action, children, noNumber }: IncomeListRowProps) {
  const { t, language } = useLanguage();
  const name = useRowName()(row);
  const under = row.external
    ? t('hosted.moneyPages.external')
    : row.toInvoice
      ? t('hosted.moneyPages.notInvoiced')
      : row.entry?.mark === 'TO_ISSUE'
        ? t('hosted.moneyPages.notInvoiced')
        : row.entry?.mark === 'TO_ATTACH'
          ? t('hosted.invoices.tabs.toAttach')
          : row.entry
            ? t('hosted.documentFirst.withoutDocument')
            : row.paidBy.map((p) => `${t(`hosted.issue.types.${p.docType}`)} ${p.number}`).join(' · ');
  const chip = row.toInvoice ? null : row.chip;
  const state = noNumber ? (
    <Badge variant="warning" size="sm" data-testid="income-row-no-number">
      {t('hosted.expenses.allocation.badge')}
    </Badge>
  ) : chip ? (
    <Badge variant="overdue" size="sm" data-testid={chip.kind === 'overdue' ? 'income-row-late' : 'income-row-due'}>
      {chip.kind === 'overdue' ? stateLabel(t, language, { key: 'OVERDUE', tone: 'overdue', days: chip.days }) : t('hosted.status.item.DUE')}
    </Badge>
  ) : (
    <span className="hp-idoc-state" data-testid="income-row-state">
      {(row.word as string) === 'NOTE' && !row.toInvoice && !row.notForInvoice ? '' : t(incomeWordKey(row))}
    </span>
  );
  // A delivery note without prices has no amount to say.
  const unpriced = row.docType === 'DELIVERY_NOTE' && !/[1-9]/.test(row.amount);
  const amount = unpriced ? (
    '—'
  ) : row.left !== null ? (
    <span className="hp-idoc-left">
      {t('hosted.incomeDocuments.left', { amount: AMOUNT_MARK, gross: GROSS_MARK })
        .split(SPLIT)
        .map((part, i) => (part === AMOUNT_MARK || part === GROSS_MARK ? <DecimalAmount key={i} value={part === AMOUNT_MARK ? row.left! : row.amount} currency={row.currency} /> : part))}
    </span>
  ) : (
    <DecimalAmount value={row.amount} currency={row.currency} />
  );
  const due = incomeNarrowDue(row);
  const cells = (
    <>
      <span className="hp-idoc-doc">
        <span>
          <bdi dir="auto">{name}</bdi>
          <QuestionMark inquiry={row.question} side="client" />
        </span>
        {under && <span className="hp-idoc-paidby">{under}</span>}
      </span>
      <span className="hp-idoc-client">
        <bdi dir="auto">{row.client}</bdi>
      </span>
      <span className="hp-idoc-date">{formatDay(row.date, language)}</span>
      <span className="hp-idoc-due">{row.due && formatDay(row.due, language)}</span>
      <span className="hp-idoc-statecell">{state}</span>
      <span className="hp-idoc-amount">{amount}</span>
      <span className="hp-doc-narrow-date">{due ? t('hosted.dates.due', { date: formatDay(due, language) }) : formatDay(row.date, language)}</span>
    </>
  );
  return (
    <li className="hp-idoc-item hp-income-item" data-testid="income-row" data-key={row.key}>
      <span className="hp-income-pick">
        {pick && (
          <input
            type="checkbox"
            aria-label={t('hosted.issue.list.sel.row', { name })}
            checked={pick.checked}
            disabled={pick.disabled}
            onChange={() => undefined}
            onClick={(e) => pick.onPick(e.shiftKey)}
            data-testid="income-pick"
          />
        )}
      </span>
      {onOpen ? (
        <button type="button" className="hp-idoc-row press" onClick={onOpen} data-doc-id={row.id}>
          {cells}
        </button>
      ) : (
        <div className="hp-idoc-row hp-idoc-row--static">{cells}</div>
      )}
      {(action || children || row.creditNotes.length > 0) && (
        <div className="hp-income-under">
          {row.creditNotes.map((note) => (
            <button key={note.id} type="button" className="hp-income-credit press" onClick={() => onOpenCreditNote(note.id)} data-testid="income-credit-note">
              <span>
                {t('hosted.issue.types.CREDIT_NOTE')} {note.number}
              </span>
              <span className="hp-idoc-amount">
                <DecimalAmount value={`-${note.amount}`} currency={row.currency} />
              </span>
            </button>
          ))}
          {children}
          {action && <div className="hp-income-action">{action}</div>}
        </div>
      )}
    </li>
  );
}
