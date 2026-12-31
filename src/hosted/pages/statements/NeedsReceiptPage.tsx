import { useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { getLocale, useLanguage } from '../../../lib/i18n/core';
import { trackStatementEvent } from '../../analytics/portalAnalytics';
import { trackNeedsMonthWaived, trackNeedsUnwaived } from '../../analytics/documentFirst';
import { useUnwaiveReceipts, useWaiveNeedsMonth } from '../../data/documentFirstQueries';
import { useTp } from '../../../lib/i18n/plural';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { SupplierDateBar } from '../../components/SupplierDateFilters';
import type { NeedsPageSearch } from '../../data/filters';
import { clearedSupplierDate, hasSupplierDate, matchesSupplierDate, suppliersOf } from '../../data/supplierDateFilter';
import { useToast } from '../../components/Toast';
import { useAttachReceipt, useNeedsReceipt, useWaiveReceipt } from '../../data/bankStatementQueries';
import { needsCountOf } from '../../data/needsReceiptCounts';
import { useExpenseCategories, useExpenseVatPeriod } from '../../data/expenseQueries';
import { RECEIPT_MIME_TYPES, checkReceiptFile } from '../../data/receiptFileRules';
import { useCustomerDirectory } from '../../data/queries';
import { useOnline } from '../../data/useOnline';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay, todayInZone } from '../../format/dates';
import type { Expense, ExpenseListItem, NeedsInvoiceItem } from '../../api/client';
import { BillChip } from '../../components/documentFirst/ExpenseDocumentMark';
import { useProfile, useWriteGate } from '../../session/me';
import { ExpensesNav } from '../expenses/ExpensesNav';
import { useExpenseViewFacts } from '../expenses/useExpenseViewFacts';
import { offersToPay } from '../expenses/expenseDocumentRows';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { billsWritable } from '../../data/billRules';
import { canAddClient } from '../../data/incomeAffordances';
import { trackBillSuggestionActed } from '../../analytics/moneyLists';
import { PageHeader } from '../views/shared';
import { canWriteStatements } from './rules';
import { VatAtRiskLine } from './VatAtRiskLine';
import './statements.css';

/**
 * Spent › Needs receipt (MUT-794 F6): the expenses a statement made that still have no receipt, newest statement month
 * first. Attach puts the file on the existing expense (never a new one); No receipt takes it off, with Undo. Where
 * invoicing is off, the income from a statement with no invoice is listed below. No push per item, no amounts on Home.
 */

function monthName(yyyyMm: string, language: Parameters<typeof getLocale>[0]): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  return new Intl.DateTimeFormat(getLocale(language), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export interface NeedsReceiptPageProps {
  search?: NeedsPageSearch;
  setSearch?: (next: NeedsPageSearch) => void;
}

/** MUT-1423: no longer gated on statements; the list is every paid expense still without a receipt (MUT-1448). */
export function NeedsReceiptPage({ search = {}, setSearch = () => undefined }: NeedsReceiptPageProps) {
  const { t } = useLanguage();
  return (
    <>
      <PageHeader help="needs-receipt" title={t('hosted.destinations.expenses')} />
      <ExpensesNav active={'needs'} />
      <NeedsBody search={search} setSearch={setSearch} />
    </>
  );
}

/** MUT-2817, step 3: the same list with its actions, for one month of the books; the list's own filters stay on its page. */
export function NeedsMonth({ month }: { month: string }) {
  return <NeedsBody month={month} search={{}} setSearch={() => undefined} />;
}

function NeedsBody({ search, setSearch, month }: Required<NeedsReceiptPageProps> & { month?: string }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const showToast = useToast();
  // MUT-1486: the supplier and the dates narrow on the server, so a long list is searched whole; the suppliers offered come from the unfiltered read.
  const everything = useNeedsReceipt(profile.id);
  const vendorId = search.supplier ? (everything.data?.groups ?? []).flatMap((g) => g.items).find((e) => e.vendor === search.supplier)?.vendorId ?? undefined : undefined;
  const narrowedNeeds = useNeedsReceipt(profile.id, true, { ...(vendorId ? { vendorId } : {}), ...(search.from ? { from: search.from } : {}), ...(search.to ? { to: search.to } : {}) });
  const needs = hasSupplierDate(search) ? narrowedNeeds : everything;
  const vatPeriod = useExpenseVatPeriod(profile.id);
  const presets = { today: todayInZone(profile.timezone), vatPeriod: vatPeriod.data ? { startDate: vatPeriod.data.startDate, endDate: vatPeriod.data.endDate } : null };
  const categories = useExpenseCategories(profile.id);
  const customers = useCustomerDirectory(profile.id);
  const { writable: gateOpen } = useWriteGate();
  const online = useOnline();
  const canWrite = canWriteStatements(profile, gateOpen);
  const attach = useAttachReceipt(profile.id);
  const waive = useWaiveReceipt(profile.id);
  const waiveMonth = useWaiveNeedsMonth(profile.id);
  const unwaive = useUnwaiveReceipts(profile.id);
  const tp = useTp();
  // MUT-2070 (MUT-2029): a row with a supplier tax invoice or bill filed and no proof of payment offers To pay: the expense's
  // own Not paid yet (make-bill), one tap, and the person chooses its due date.
  const layoutC = useExpenseViewFacts().documents === true;
  const canToPay = layoutC && billsWritable(profile, gateOpen) && online;
  const [toPayId, setToPayId] = useState<string | null>(null);
  const categoryName = new Map((categories.data ?? []).map((c) => [c.id, c.name]));

  const onAttach = (expense: Expense, file: File) => {
    const problem = checkReceiptFile(file);
    if (problem) return showToast(t(`hosted.receipts.errors.${problem}`, { name: file.name }));
    attach.mutate(
      { expenseId: expense.id, file },
      { onSuccess: () => showToast(t('hosted.statements.needs.attached'), { tone: 'info' }), onError: () => showToast(t('hosted.statements.needs.attachFailed', { name: file.name })) },
    );
  };
  const onWaive = (expense: Expense) =>
    waive.mutate(
      { expenseId: expense.id, waived: true },
      {
        onSuccess: () => {
          trackStatementEvent('needs_receipt_waived');
          showToast(t('hosted.statements.needs.waived'), {
            tone: 'info',
            action: { label: t('hosted.statements.undo'), onAction: () => waive.mutate({ expenseId: expense.id, waived: false }) },
          });
        },
        onError: () => showToast(t('hosted.statements.confirmFailed')),
      },
    );

  // MUT-1652 (MUT-1650 D6): the whole month marked No receipt in one call, with one Undo for all of it.
  const onWaiveMonth = (month: string) =>
    waiveMonth.mutate(month, {
      onSuccess: ({ ids }) => {
        if (ids.length === 0) return;
        trackNeedsMonthWaived(ids.length);
        showToast(tp('hosted.documentFirst.monthMarked', ids.length), {
          tone: 'info',
          action: {
            label: t('hosted.documentFirst.undo'),
            onAction: () => unwaive.mutate(ids, { onSuccess: () => trackNeedsUnwaived('undo'), onError: () => showToast(t('hosted.documentFirst.failed')) }),
          },
        });
      },
      onError: () => showToast(t('hosted.documentFirst.failed')),
    });

  const suppliers = suppliersOf((everything.data?.groups ?? []).flatMap((g) => g.items).map((e) => ({ supplier: e.vendor })));
  const narrowed = hasSupplierDate(search);
  const visible = (expense: Expense) => matchesSupplierDate({ supplier: expense.vendor, date: expense.occurredOn }, search);
  const invoicesOf = (rows: NeedsInvoiceItem[] | null | undefined) => (rows ?? []).filter((row) => !month || row.occurredOn.slice(0, 7) === month);

  return (
    <>
      {!month && <SupplierDateBar view="needs" filters={search} suppliers={suppliers} presets={presets} onChange={(next) => setSearch({ ...clearedSupplierDate(search), ...next })} />}
      {!month && (
        // MUT-1796: the VAT that might be lost on this period's rows; never an expense total, never on Home.
        <VatAtRiskLine
          profileId={profile.id}
          canWrite={canWrite}
          online={online}
          rows={(everything.data?.groups ?? []).flatMap((g) => g.items)}
          onFilter={(period) => setSearch({ ...search, from: period.start, to: period.end })}
        />
      )}
      <QueryView
        queries={[needs]}
        data={needs.data}
        loading={<Skeleton rows={3} />}
        isEmpty={(page) => needsCountOf(page) === 0 || (narrowed && !page.groups.some((g) => g.items.some(visible)))}
        empty={<Empty title={narrowed ? t('hosted.listFilters.none') : t('hosted.statements.needs.empty')} />}
      >
        {(page) => (
          <>
            {page.groups.filter((group) => (!month || group.statementMonth === month) && group.items.some(visible)).map((group) => (
              <section key={group.statementMonth} className="hp-stmt-section" aria-label={monthName(group.statementMonth, language)}>
                <div className="hp-needs-month-head">
                  <h3>{monthName(group.statementMonth, language)}</h3>
                  {canWrite && online && !narrowed && (
                    <button
                      type="button"
                      className="hp-link-button press"
                      disabled={waiveMonth.isPending}
                      onClick={() => onWaiveMonth(group.statementMonth)}
                      data-testid={`needs-month-waive-${group.statementMonth}`}
                    >
                      {t('hosted.documentFirst.monthNoReceipt')}
                    </button>
                  )}
                </div>
                <ul className="hp-stmt-needs-list" aria-label={t('hosted.statements.needs.listLabel')}>
                  {group.items.filter(visible).map((expense) => (
                    <NeedsRow
                      key={expense.id}
                      expense={expense}
                      category={expense.categoryId ? categoryName.get(expense.categoryId) : undefined}
                      canAct={canWrite && online}
                      busy={attach.isPending || waive.isPending}
                      onAttach={(file) => onAttach(expense, file)}
                      onWaive={() => onWaive(expense)}
                      {...(canToPay && offersToPay(expense.backing) ? { onToPay: () => setToPayId(expense.id) } : {})}
                    />
                  ))}
                </ul>
              </section>
            ))}
            {!narrowed && invoicesOf(page.needsInvoice).length > 0 && (
              <section className="hp-stmt-section" aria-label={t('hosted.statements.needs.invoiceTitle')} data-section="needs-invoice">
                <h3>{t('hosted.statements.needs.invoiceTitle')}</h3>
                <ul className="hp-stmt-needs-list">
                  {invoicesOf(page.needsInvoice).map((income) => (
                    <InvoiceRow key={income.id} income={income} client={income.customerId ? customers.data?.get(income.customerId)?.name : undefined} profileId={profile.id} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </QueryView>
      {toPayId && (
        <ExpenseDrawer
          key={toPayId}
          profileId={profile.id}
          timezone={profile.timezone}
          mode="edit"
          expenseId={toPayId}
          startUnpaid
          onBilled={() => trackBillSuggestionActed('to_pay', 'needs_receipt')}
          onClose={() => setToPayId(null)}
          onDeleted={() => setToPayId(null)}
          canAddClient={canAddClient(profile, gateOpen)}
          readOnly={!gateOpen}
          firm={profile.business}
          defaultCurrency={profile.defaultCurrency}
        />
      )}
    </>
  );
}

function NeedsRow({ expense, category, canAct, busy, onAttach, onWaive, onToPay }: { expense: ExpenseListItem; category: string | undefined; canAct: boolean; busy: boolean; onAttach: (file: File) => void; onWaive: () => void; onToPay?: () => void }) {
  const { t, language } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  return (
    <li className="hp-stmt-needs-item" data-testid="needs-receipt-row">
      <div className="hp-stmt-desc">
        <bdi dir="auto" className="hp-stmt-title">
          {expense.title ?? expense.vendor ?? '—'}
        </bdi>
        <BillChip receipt={expense.firstReceipt} />
        <span className="hp-stmt-sub">{formatDay(expense.occurredOn, language)}</span>
        {category && <span className="hp-stmt-sub">{category}</span>}
        <DecimalAmount value={`-${expense.amount.replace(/^-/, '')}`} currency={expense.currency} />
      </div>
      {canAct && (
        <div className="hp-stmt-actions">
          <Button variant="primary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            {t('hosted.statements.needs.attach')}
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={onWaive}>
            {t('hosted.statements.needs.noReceipt')}
          </Button>
          {onToPay && (
            <Button variant="secondary" size="sm" disabled={busy} onClick={onToPay} data-testid="needs-receipt-to-pay">
              {t('hosted.expenseDocuments.toPay')}
            </Button>
          )}
          <input
            ref={input}
            type="file"
            accept={RECEIPT_MIME_TYPES.join(',')}
            hidden
            data-testid="needs-receipt-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onAttach(file);
            }}
          />
        </div>
      )}
    </li>
  );
}

function InvoiceRow({ income, client, profileId }: { income: NeedsInvoiceItem; client: string | undefined; profileId: string }) {
  const { t, language } = useLanguage();
  return (
    <li className="hp-stmt-needs-item">
      <div className="hp-stmt-desc">
        <bdi dir="auto" className="hp-stmt-title">
          {client ?? t('hosted.statements.noClient')}
        </bdi>
        <span className="hp-stmt-sub">{formatDay(income.occurredOn, language)}</span>
        <DecimalAmount value={income.amount} currency={income.currency} />
      </div>
      <Link to={`/p/${profileId}/owed`} search={{ view: 'received' }} className="hp-stmt-needs-link">
        {t('hosted.statements.needs.toReceived')}
      </Link>
    </li>
  );
}
