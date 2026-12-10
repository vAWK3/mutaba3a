import { useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { Currency, Expense } from '../../api/client';
import { trackBucketOpened, trackNeedsUnwaived } from '../../analytics/documentFirst';
import { useAttachReceipt } from '../../data/bankStatementQueries';
import { bucketCategoryRows, bucketCount, bucketCurrency, bucketShown } from '../../data/documentFirst';
import { useUnwaiveReceipts, useWithoutReceipt, type BucketPeriod } from '../../data/documentFirstQueries';
import { useExpenseCategories } from '../../data/expenseQueries';
import { RECEIPT_MIME_TYPES, checkReceiptFile } from '../../data/receiptFileRules';
import { formatDay } from '../../format/dates';
import { useProfile, useWriteGate } from '../../session/me';
import { canWriteStatements } from '../../pages/statements/rules';
import { useToast } from '../Toast';
import { BucketDrawer, BucketItem } from './BucketDrawer';
import { BucketRow } from './BucketRow';

/**
 * MUT-1652 (MUT-1650 D7/D8): Expenses' Without receipt, the row under the list and its drawer. The row is the list's
 * last, for the same period, on a business profile only (the caller decides `enabled`); hidden when empty or when the
 * server does not offer the bucket (a submitter, signed out). The drawer opens from the URL (`open`), shows the chosen
 * currency's total, its categories with % and its rows; Attach receipt moves a row to the list, Needs a receipt takes the
 * No receipt mark off (back to Needs receipt).
 */
export interface WithoutReceiptProps {
  period: BucketPeriod;
  enabled: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}

export function WithoutReceipt({ period, enabled, open, onOpen, onClose }: WithoutReceiptProps) {
  const profile = useProfile();
  const { t } = useLanguage();
  const tp = useTp();
  const bucket = useWithoutReceipt(profile.id, period, enabled);
  const currencies = bucket.data?.currencies;
  const opened = useRef(false);
  useEffect(() => {
    // Once per opening, from the row or a link (contract 2.87.0).
    if (open && bucketShown(currencies) && !opened.current) trackBucketOpened('expense');
    opened.current = open && bucketShown(currencies);
  }, [open, currencies]);
  if (!bucketShown(currencies)) return null;
  return (
    <>
      <BucketRow kind="expense" label={t('hosted.documentFirst.withoutReceipt')} countText={tp('hosted.documentFirst.expensesCount', bucketCount(currencies))} currencies={currencies} onOpen={onOpen} />
      {open && (
        <WithoutReceiptDrawer
          currencies={currencies}
          items={bucket.data?.items ?? []}
          hasMore={bucket.hasNextPage}
          loadingMore={bucket.isFetchingNextPage}
          onMore={() => void bucket.fetchNextPage()}
          onClose={onClose}
        />
      )}
    </>
  );
}

interface DrawerBodyProps {
  currencies: NonNullable<ReturnType<typeof useWithoutReceipt>['data']>['currencies'];
  items: Expense[];
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
  onClose: () => void;
}

function WithoutReceiptDrawer({ currencies, items, hasMore, loadingMore, onMore, onClose }: DrawerBodyProps) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const tp = useTp();
  const toast = useToast();
  const { writable } = useWriteGate();
  const canAct = canWriteStatements(profile, writable) && profile.role !== 'SUBMITTER';
  const [asked, setAsked] = useState<Currency | undefined>(undefined);
  const shown = bucketCurrency(currencies, asked) ?? currencies[0]!;
  const categories = useExpenseCategories(profile.id);
  const names = useMemo(() => new Map((categories.data ?? []).map((c) => [c.id, c.name])), [categories.data]);
  const rows = bucketCategoryRows(shown, (id) => names.get(id), t('hosted.documentFirst.noCategory'));
  const attach = useAttachReceipt(profile.id);
  const unwaive = useUnwaiveReceipts(profile.id);

  const onAttach = (expense: Expense, file: File) => {
    const problem = checkReceiptFile(file);
    if (problem) return toast(t(`hosted.receipts.errors.${problem}`, { name: file.name }));
    attach.mutate(
      { expenseId: expense.id, file },
      { onSuccess: () => toast(t('hosted.statements.needs.attached'), { tone: 'info' }), onError: () => toast(t('hosted.statements.needs.attachFailed', { name: file.name })) },
    );
  };
  const onNeeds = (expense: Expense) =>
    unwaive.mutate([expense.id], {
      onSuccess: () => {
        trackNeedsUnwaived('bucket');
        toast(t('hosted.documentFirst.backInNeeds'), { tone: 'info' });
      },
      onError: () => toast(t('hosted.documentFirst.failed')),
    });

  const visible = items.filter((e) => e.currency === shown.currency);
  return (
    <BucketDrawer
      title={t('hosted.documentFirst.withoutReceipt')}
      currencies={currencies}
      shown={shown}
      onCurrency={setAsked}
      countText={tp('hosted.documentFirst.expensesCount', shown.count)}
      categories={rows}
      listLabel={t('hosted.documentFirst.expenses')}
      hasMore={hasMore}
      loadingMore={loadingMore}
      onMore={onMore}
      onClose={onClose}
    >
      {visible.map((expense) => (
        <BucketItem
          key={expense.id}
          testId={`bucket-expense-${expense.id}`}
          name={expense.title ?? expense.vendor ?? '—'}
          meta={[expense.categoryId ? names.get(expense.categoryId) : t('hosted.documentFirst.noCategory'), formatDay(expense.occurredOn, language)].filter(Boolean).join(' · ')}
          amount={expense.amount}
          currency={expense.currency}
          actions={canAct ? <ExpenseActions busy={attach.isPending || unwaive.isPending} onAttach={(file) => onAttach(expense, file)} onNeeds={() => onNeeds(expense)} /> : null}
        />
      ))}
    </BucketDrawer>
  );
}

function ExpenseActions({ busy, onAttach, onNeeds }: { busy: boolean; onAttach: (file: File) => void; onNeeds: () => void }) {
  const { t } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="hp-link-button press" disabled={busy} onClick={() => input.current?.click()} data-testid="bucket-attach">
        {t('hosted.documentFirst.attachReceipt')}
      </button>
      <button type="button" className="hp-link-button press" disabled={busy} onClick={onNeeds} data-testid="bucket-needs">
        {t('hosted.documentFirst.needsReceipt')}
      </button>
      <input
        ref={input}
        type="file"
        accept={RECEIPT_MIME_TYPES.join(',')}
        hidden
        data-testid="bucket-attach-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onAttach(file);
        }}
      />
    </>
  );
}
