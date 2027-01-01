import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { DateInput } from '../../../components/ui/DateInput';
import { Select } from '../../../components/ui/Input';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { getLocale, useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { ApiError, apiErrorReason, type StatementConfirmResult, type StatementRead } from '../../api/client';
import { trackPortal, trackStatementEvent } from '../../analytics/portalAnalytics';
import { StatementAccountLine } from './StatementAccountLine';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { ClosedMonthNotice } from '../../components/ClosedMonthNotice';
import { closedMonthOf } from '../../data/closeRules';
import { HostedTable, type Column } from '../../components/HostedTable';
import {
  UNDO_WINDOW_MS,
  useConfirmStatement,
  useNeedsReceipt,
  useOpenStatementFile,
  useSaveChoices,
  useStatement,
  useUndoStatement,
} from '../../data/bankStatementQueries';
import { useNeedsCountLabels } from '../../data/needsReceiptCounts';
import { useCustomerDirectory } from '../../data/queries';
import { useExpenseCategories } from '../../data/expenseQueries';
import { CategoryPicker } from '../../components/categoryPicker/CategoryPicker';
import { useCategorySetup } from '../../components/categoryPicker/useCategorySetup';
import { isMalafatMoney } from '../../data/profileRules';
import {
  SECTION_ORDER,
  choosesPayment,
  countsByProfile,
  countsOf,
  effectiveCategory,
  effectiveChoice,
  effectiveClient,
  effectiveLink,
  linkTargetOf,
  failureKeyOf,
  groupRows,
  isAiValue,
  itemFor,
  lacksProfile,
  linkable,
  moveItem,
  optionsOf,
  patchItem,
  rowsOf,
  targetOf,
  totalMismatch,
  waitsForDecision,
  type ReviewRow,
  type StatementChoiceKind,
  type StatementSection,
} from '../../data/statementReview';
import { minorStringToDecimal } from '../../format/minor';
import { useOnline } from '../../data/useOnline';
import { useStatementUpload } from '../../data/useStatementUpload';
import { DecimalAmount, formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { useMe, useProfile, useWriteGate } from '../../session/me';
import { ExpensesNav } from '../expenses/ExpensesNav';
import { PageHeader } from '../views/shared';
import { canWriteStatements } from './rules';
import { ShortInvoice, type HeldPayment } from './ShortInvoice';
import { StatementRows } from './StatementRows';
import { statementsPath, useStatementsPlace } from './statementsPlace';
import './statements.css';

/**
 * One statement (MUT-793 F2-F5): reading while it is read, then the review table (layout A, Basel 2026-12-03: in Spent,
 * one Confirm), then the summary with Undo. Choices save per row as they are made; nothing reaches the books until Confirm.
 */

/** MUT-1391 (epic MUT-432): the rows Claude sent, reviewed here as a statement's are: a profile per row, one Confirm. No file, account or Statements list. */
const isFromClaude = (read: StatementRead | undefined): boolean => read?.source === 'agent';

export function StatementPage({ readId }: { readId: string }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const read = useStatement(profile.id, readId);
  const place = useStatementsPlace(profile);
  const fromClaude = isFromClaude(read.data);
  // MUT-1391: counted once per visit, while it still waits.
  const waits = fromClaude && read.data?.status !== 'CONFIRMED';
  const counted = useRef(false);
  useEffect(() => {
    if (!waits || counted.current) return;
    counted.current = true;
    void trackPortal('claude_review_opened', {});
  }, [waits]);
  return (
    <>
      {fromClaude ? (
        <PageHeader title={t(place ? 'hosted.nav.places.waiting' : 'hosted.review.title')} back={{ to: `/p/${profile.id}/${place ? 'waiting' : 'review'}`, label: t(place ? 'hosted.nav.places.waiting' : 'hosted.review.title') }} />
      ) : place ? (
        <PageHeader help="statements" title={t('hosted.statements.title')} back={{ to: statementsPath(profile.id, true), label: t('hosted.statements.back') }}>
          {read.data?.hasFile && <OpenOriginal readId={readId} />}
        </PageHeader>
      ) : (
        <>
          <PageHeader help="statements" title={t('hosted.destinations.expenses')} back={{ to: statementsPath(profile.id, false), label: t('hosted.statements.back') }} />
          <ExpensesNav active={null} />
        </>
      )}
      <QueryView
        queries={[read]}
        data={read.data}
        loading={<Skeleton rows={3} />}
        isEmpty={() => false}
        empty={<></>}
        notFound={<Empty title={t('hosted.statements.gone')} />}
      >
        {(data) => <StatementBody key={data.id} read={data} />}
      </QueryView>
    </>
  );
}

function StatementBody({ read }: { read: StatementRead }) {
  const [summary, setSummary] = useState<{ result: StatementConfirmResult; at: number } | null>(null);
  if (summary) return <Summary read={read} result={summary.result} at={summary.at} onUndone={() => setSummary(null)} />;
  if (read.status === 'PENDING') return <Reading read={read} />;
  if (read.status === 'FAILED') return <Failure read={read} />;
  if (read.status === 'CONFIRMED') return <ConfirmedView read={read} />;
  return <Review read={read} onConfirmed={(result) => setSummary({ result, at: Date.now() })} />;
}

function titleOf(read: StatementRead, t: ReturnType<typeof useLanguage>['t']): string {
  if (isFromClaude(read)) return t('hosted.review.source.CLAUDE');
  const kind = read.reading?.kind;
  const tail = read.reading?.accountTail;
  if (kind === 'card' && tail) return t('hosted.statements.kindCard', { last4: tail });
  if (kind === 'bank' && tail) return t('hosted.statements.kindBank', { last4: tail });
  return t('hosted.statements.untitled');
}

function Reading({ read }: { read: StatementRead }) {
  const { t } = useLanguage();
  return (
    <div className="hp-stmt-state" role="status" aria-live="polite">
      <BrandLoader size={24} delay={0} />
      <strong>{t('hosted.statements.reading')}</strong>
      {read.pagesTotal ? <span>{t('hosted.statements.pages', { done: read.pagesDone, total: read.pagesTotal })}</span> : null}
    </div>
  );
}

function Failure({ read }: { read: StatementRead }) {
  const { t } = useLanguage();
  const profile = useProfile();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const { onFiles, uploading } = useStatementUpload(profile.id);
  return (
    <Empty
      title={t('hosted.statements.failure.title')}
      body={t(`hosted.statements.failure.${failureKeyOf(read.failReason)}`)}
      action={
        <div className="hp-stmt-actions">
          <Button variant="primary" size="sm" disabled={uploading} onClick={() => input.current?.click()}>
            {t('hosted.statements.failure.anotherFile')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void navigate({ to: `/p/${profile.id}/expenses`, search: { newExpense: '1' } } as never)}>
            {t('hosted.statements.addByHand')}
          </Button>
          <input
            ref={input}
            type="file"
            accept="application/pdf,.pdf"
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length > 0) void onFiles(files);
            }}
          />
        </div>
      }
    />
  );
}

/** MUT-2550: the statement's own file, from its page. */
function OpenOriginal({ readId }: { readId: string }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const open = useOpenStatementFile(profile.id);
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        isLoading={open.isPending}
        onClick={() => {
          void trackPortal('statement_file_opened', { place: 'row' });
          open.mutate(readId);
        }}
      >
        {t('hosted.statementsPlace.openOriginal')}
      </Button>
      {open.isError && <span role="alert" className="hp-stmt-sub">{t('hosted.statements.openFailed')}</span>}
    </>
  );
}

function ConfirmedView({ read }: { read: StatementRead }) {
  const profile = useProfile();
  const { t } = useLanguage();
  if (useStatementsPlace(profile) && !isFromClaude(read)) {
    return (
      <>
        <div className="hp-stmt-head">
          <h2>
            <bdi>{titleOf(read, t)}</bdi>
          </h2>
          <Badge variant="success" size="sm">
            {t('hosted.statementsPlace.matched')}
          </Badge>
          <NeedsReceiptLink profileId={profile.id} />
        </div>
        <StatementRows readId={read.id} />
      </>
    );
  }
  return (
    <>
      <div className="hp-stmt-state">
        <strong>{titleOf(read, t)}</strong>
        <Badge variant="success" size="sm">
          {t('hosted.statements.confirmed')}
        </Badge>
        <NeedsReceiptLink profileId={profile.id} />
      </div>
      <PaymentRows read={read} />
    </>
  );
}

/** MUT-2558: which payment each money-in row of a confirmed statement is: one already recorded, or the income it added. */
function PaymentRows({ read }: { read: StatementRead }) {
  const { t, language } = useLanguage();
  const rows = useMemo(() => rowsOf(read).filter((r) => r.payment), [read]);
  if (rows.length === 0) return null;
  const columns: Column<ReviewRow>[] = [
    { key: 'date', phone: 'detail', header: t('hosted.statements.dateLabel'), cell: (row) => formatDay(row.date, language) },
    { key: 'description', phone: 'title', header: t('hosted.statements.descriptionLabel'), cell: (row) => <bdi dir="auto">{row.choice?.description ?? row.description}</bdi> },
    { key: 'amount', phone: 'amount', header: '', numeric: true, cell: (row) => <DecimalAmount value={minorStringToDecimal(row.amountMinor, row.currency)} currency={row.currency} /> },
    {
      key: 'payment', phone: 'detail',
      header: t('hosted.linkedDocs.payment'),
      cell: ({ payment }) => (
        <div className="hp-stmt-desc" data-testid="statement-row-payment">
          <span>
            <bdi dir="auto">{payment!.customerName ?? t('hosted.statements.noClient')}</bdi> · {formatDay(payment!.receivedOn, language)}
          </span>
          <Badge variant="neutral" size="sm">
            {payment!.reversed ? t('hosted.status.payment.REVERSED') : payment!.linked ? t('hosted.statements.sections.inBooks') : t('hosted.statements.choice.income')}
          </Badge>
        </div>
      ),
    },
  ];
  return (
    <section className="hp-stmt-section hp-stmt-payments" aria-label={t('hosted.statements.reviewLabel')}>
      <HostedTable columns={columns} rows={rows} rowKey={(r) => r.rowKey} label={t('hosted.statements.reviewLabel')} />
    </section>
  );
}

function NeedsReceiptLink({ profileId }: { profileId: string }) {
  const needs = useNeedsReceipt(profileId);
  const { label, total } = useNeedsCountLabels(needs.data);
  if (total === 0) return null;
  return (
    <Link to={`/p/${profileId}/expenses/needs-receipt`} className="hp-stmt-needs-link" data-testid="statement-needs-receipt">
      {label}
    </Link>
  );
}

function Summary({ read, result, at, onUndone }: { read: StatementRead; result: StatementConfirmResult; at: number; onUndone: () => void }) {
  const { t } = useLanguage();
  const profile = useProfile();
  const place = useStatementsPlace(profile);
  const showToast = useToast();
  const undo = useUndoStatement(profile.id, read.id, isFromClaude(read));
  const [open, setOpen] = useState(() => Date.now() - at < UNDO_WINDOW_MS);
  useEffect(() => {
    const left = UNDO_WINDOW_MS - (Date.now() - at);
    if (left <= 0) return undefined;
    const timer = window.setTimeout(() => setOpen(false), left);
    return () => window.clearTimeout(timer);
  }, [at]);
  const counts = result.counts;
  const perProfile = counts.profiles ?? [];
  const nameOf = (id: string) => read.targets?.find((x) => x.id === id)?.name ?? '';
  const doUndo = () =>
    undo.mutate(undefined, {
      onSuccess: () => {
        // What Claude sent is counted by the API (claude_review_undone).
        if (!isFromClaude(read)) trackStatementEvent('statement_confirm_undone');
        onUndone();
      },
      onError: (error) => {
        setOpen(false);
        if (error instanceof ApiError && apiErrorReason(error) === 'UNDO_TOO_LATE') showToast(t('hosted.statements.undoTooLate'));
        else showToast(t('hosted.statements.confirmFailed'));
      },
    });
  return (
    <>
      <div className="hp-stmt-state" data-testid="statement-summary">
        <strong>{t('hosted.statements.doneTitle')}</strong>
        {perProfile.length > 0 ? (
          perProfile.map((p) => (
            <span key={p.profileId} data-testid="statement-summary-profile">
              <bdi>{nameOf(p.profileId)}</bdi> · {t('hosted.statements.counts', { e: p.addedExpense, i: p.addedIncome, l: p.linked, s: p.skipped })}
            </span>
          ))
        ) : (
          <span>{t('hosted.statements.counts', { e: counts.addedExpense, i: counts.addedIncome, l: counts.linked, s: counts.skipped })}</span>
        )}
        {!isFromClaude(read) && <span className="hp-stmt-sub">{t('hosted.statements.fileDeleted')}</span>}
        {/* MUT-1358: Needs receipt per profile that received expenses; one profile looks as before. */}
        {perProfile.length > 0 ? (
          perProfile.filter((p) => p.addedExpense > 0).map((p) => <NeedsReceiptLink key={p.profileId} profileId={p.profileId} />)
        ) : (
          <NeedsReceiptLink profileId={profile.id} />
        )}
        <div className="hp-stmt-actions">
          {open && (
            <Button variant="secondary" size="sm" onClick={doUndo} disabled={undo.isPending} data-testid="statement-undo">
              {t('hosted.statements.undo')}
            </Button>
          )}
          {isFromClaude(read) ? (
            <Link to={`/p/${profile.id}/${place ? 'waiting' : 'review'}`} className="hp-stmt-needs-link">
              {t(place ? 'hosted.nav.places.waiting' : 'hosted.review.title')}
            </Link>
          ) : (
            <Link to={statementsPath(profile.id, place)} className="hp-stmt-needs-link">
              {t('hosted.statements.back')}
            </Link>
          )}
        </div>
      </div>
      <PaymentRows read={read} />
    </>
  );
}

function monthName(yyyyMm: string, language: Parameters<typeof getLocale>[0]): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  return new Intl.DateTimeFormat(getLocale(language), { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
}

function Review({ read, onConfirmed }: { read: StatementRead; onConfirmed: (result: StatementConfirmResult) => void }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const showToast = useToast();
  const online = useOnline();
  const { writable: gateOpen } = useWriteGate();
  const canWrite = canWriteStatements(profile, gateOpen);
  const editable = canWrite && online;
  const fromClaude = isFromClaude(read);
  const save = useSaveChoices(profile.id, read.id);
  const confirm = useConfirmStatement(profile.id, read.id, fromClaude);
  const categories = useExpenseCategories(profile.id);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // MUT-1358: the profiles a row may go to; the picker shows only with two or more (with one the review is as before).
  const targets = useMemo(() => read.targets ?? [], [read.targets]);
  const showPicker = fromClaude || targets.length >= 2;
  const nameOf = (id: string) => targets.find((x) => x.id === id)?.name ?? '';
  const rows = useMemo(() => rowsOf(read), [read]);
  const groups = useMemo(() => groupRows(rows), [rows]);
  const counts = useMemo(() => countsOf(rows), [rows]);
  const perProfile = useMemo(
    () => (showPicker && (fromClaude || rows.some((r) => targetOf(r, profile.id) !== profile.id)) ? countsByProfile(rows, profile.id, targets.map((x) => x.id)) : []),
    [rows, showPicker, fromClaude, profile.id, targets],
  );
  const mismatch = totalMismatch(read);
  const unreadable = read.reading?.unreadable ?? [];
  const hasIncome = !isMalafatMoney(profile);

  const send = (asked: ReturnType<typeof itemFor>[]) => {
    // A payment that may be saved already: saying Income again, or moving the row, would read as decided after it and be written twice.
    const items = asked.filter((i) => !((i.choice === 'INCOME' || i.choice === undefined) && isHeld(i.rowKey)));
    if (items.length === 0 || !editable) return;
    save.mutate(items, { onError: () => showToast(t('hosted.statements.confirmFailed')) });
  };
  // MUT-2763: a row's answer that recorded its payment but not the link, or that got no reply. Confirm waits for it: the row would be written as a second income.
  const [held, setHeld] = useState<Readonly<Record<string, HeldPayment>>>({});
  const hold = (row: ReviewRow, value: HeldPayment | null) => setHeld((old) => ({ ...Object.fromEntries(Object.entries(old).filter(([key]) => key !== row.rowKey)), ...(value ? { [row.rowKey]: value } : {}) }));
  const isHeld = (rowKey: string) => rows.some((r) => r.rowKey === rowKey && stillHeld(r, held[rowKey]));
  const settling = useIsMutating({ predicate: (m) => m.options.mutationKey?.includes('settle') === true }) > 0;
  const paid = (row: ReviewRow, paymentId: string) => {
    hold(row, { kind: 'paid', paymentId });
    save.mutateAsync([{ ...itemFor(row, 'LINK'), linkTo: { kind: 'payment', id: paymentId } }]).then(
      () => hold(row, null),
      () => showToast(t('hosted.income.errors.saveFailed')),
    );
  };
  const waitsForLink = settling || rows.some((r) => stillHeld(r, held[r.rowKey]));
  const setChoice = (row: ReviewRow, choice: StatementChoiceKind) => send([itemFor(row, choice)]);

  const doConfirm = () =>
    confirm.mutate(undefined, {
      onSuccess: (result) => {
        if (!fromClaude) trackStatementEvent('statement_confirmed', {
          added_expense: result.counts.addedExpense,
          added_income: result.counts.addedIncome,
          linked: result.counts.linked,
          ...(result.counts.linkedReceipts ? { linked_receipts: result.counts.linkedReceipts } : {}),
          skipped: result.counts.skipped,
          duplicates: result.counts.duplicates,
          ...(result.counts.profiles ? { profiles: result.counts.profiles.length } : {}),
        });
        onConfirmed(result);
      },
      // MUT-1200: a closed month is named inline (ClosedMonthNotice), not toasted.
      onError: (error) => !closedMonthOf(error) && showToast(t('hosted.statements.confirmFailed')),
    });
  const closedThrough = profile.closedThroughMonth ?? null;
  const isClosedRow = (row: ReviewRow) => closedThrough !== null && (effectiveChoice(row) === 'EXPENSE' || effectiveChoice(row) === 'INCOME') && (row.choice?.occurredOn ?? row.date).slice(0, 7) <= closedThrough;
  const refusedMonth = closedMonthOf(confirm.error);

  const toggle = (key: string) =>
    setSelected((old) => {
      const next = new Set(old);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const bulkChoice = (choice: StatementChoiceKind) => {
    const items = rows.filter((r) => selected.has(r.rowKey) && optionsOf(r, hasIncome)[choice === 'EXPENSE' ? 'expense' : choice === 'INCOME' ? 'income' : choice === 'LINK' ? 'link' : 'skip']).map((r) => itemFor(r, choice));
    send(items);
    setSelected(new Set());
  };
  const moveRows = (keys: readonly string[], profileId: string, via: 'picker' | 'bulk' | 'suggestion') => {
    const items = rows.filter((r) => keys.includes(r.rowKey) && targetOf(r, profile.id) !== profileId).map((r) => moveItem(r, profileId));
    if (items.length === 0) return;
    send(items);
    trackStatementEvent('statement_rows_moved', { rows: items.length, back: profileId === profile.id ? 1 : 0, bulk: via === 'bulk' ? 1 : 0, suggested: via === 'suggestion' ? 1 : 0 });
  };
  const bulkMove = (profileId: string) => {
    moveRows([...selected], profileId, 'bulk');
    setSelected(new Set());
  };
  const bulkCategory = (categoryId: string) => {
    // A category belongs to one profile: only the rows that go where it is.
    const items = rows.filter((r) => selected.has(r.rowKey) && effectiveChoice(r) === 'EXPENSE' && targetOf(r, profile.id) === profile.id).map((r) => patchItem(r, { categoryId }));
    send(items);
    setSelected(new Set());
  };

  // Keyboard on a row's checkbox: arrows move, E I L S set the choice (ux.md F3).
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const key = target.getAttribute('data-row-key');
    if (!key || event.altKey || event.ctrlKey || event.metaKey) return;
    const boxes = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement>('input[data-row-key]'));
    const at = boxes.findIndex((b) => b === target);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      boxes[at + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
      return;
    }
    const wanted: Record<string, StatementChoiceKind> = { e: 'EXPENSE', i: 'INCOME', l: 'LINK', s: 'SKIP' };
    const choice = wanted[event.key.toLowerCase()];
    const row = rows.find((r) => r.rowKey === key);
    if (!choice || !row) return;
    const allowed = optionsOf(row, hasIncome);
    if ((choice === 'INCOME' && !allowed.income) || (choice === 'LINK' && !allowed.link)) return;
    event.preventDefault();
    setChoice(row, choice);
  };

  const sectionLabel = (section: StatementSection) => t(`hosted.statements.sections.${section}`);
  const categoryOptions = categories.data ?? [];
  const categorySetup = useCategorySetup();

  const columns = (): Column<ReviewRow>[] => [
    {
      key: 'select', phone: 'lead',
      header: '',
      cell: (row) => (
        <input
          type="checkbox"
          data-row-key={row.rowKey}
          aria-label={t('hosted.statements.select.row')}
          checked={selected.has(row.rowKey)}
          disabled={!editable}
          onChange={() => toggle(row.rowKey)}
        />
      ),
    },
    {
      key: 'date', phone: 'detail',
      header: t('hosted.statements.dateLabel'),
      cell: (row) => {
        const choice = effectiveChoice(row);
        const editableRow = editable && !isHeld(row.rowKey) && (choice === 'EXPENSE' || choice === 'INCOME');
        const dateCell = editableRow ? (
          <DateInput
            className="input hp-stmt-date"
            aria-label={t('hosted.statements.dateLabel')}
            defaultValue={row.choice?.occurredOn ?? row.date}
            onBlur={(e) => e.target.value && e.target.value !== (row.choice?.occurredOn ?? row.date) && send([patchItem(row, { occurredOn: e.target.value })])}
          />
        ) : (
          <span>{formatDay(row.choice?.occurredOn ?? row.date, language)}</span>
        );
        return isClosedRow(row) ? (
          <div className="hp-stmt-date-cell">
            {dateCell}
            <Badge variant="neutral" size="sm" className="hp-pill-closed" data-testid="statement-row-closed">
              {t('hosted.close.closed')}
            </Badge>
          </div>
        ) : (
          dateCell
        );
      },
    },
    {
      key: 'description', phone: 'title',
      header: t('hosted.statements.descriptionLabel'),
      cell: (row) => {
        const choice = effectiveChoice(row);
        const text = row.choice?.description ?? row.description;
        return (
          <div className="hp-stmt-desc">
            {editable && !isHeld(row.rowKey) && (choice === 'EXPENSE' || choice === 'INCOME') ? (
              <input
                className="input"
                dir="auto"
                aria-label={t('hosted.statements.descriptionLabel')}
                defaultValue={text}
                maxLength={200}
                onBlur={(e) => e.target.value.trim() && e.target.value !== text && send([patchItem(row, { description: e.target.value.trim() })])}
              />
            ) : (
              <bdi dir="auto">{text}</bdi>
            )}
            <Why row={row} language={language} />
            <RefundedExpense row={row} />
            <VendorLine row={row} />
          </div>
        );
      },
    },
    {
      key: 'amount', phone: 'amount',
      header: '',
      numeric: true,
      cell: (row) => {
        const value = minorStringToDecimal(row.amountMinor, row.currency, row.moneyIn === false);
        return (
          <div className="hp-stmt-amount">
            <DecimalAmount value={value} currency={row.currency} />
            {row.original && (
              <bdi className="hp-stmt-sub">
                {formatDecimal(minorStringToDecimal(row.original.amountMinor, row.original.currency), row.original.currency, language)}
              </bdi>
            )}
          </div>
        );
      },
    },
    {
      key: 'choice', phone: 'detail',
      header: t('hosted.statements.choice.label'),
      cell: (row) => {
        const allowed = optionsOf(row, hasIncome);
        return (
          <Select
            aria-label={t('hosted.statements.choice.label')}
            value={effectiveChoice(row)}
            disabled={!editable}
            onChange={(e) => setChoice(row, e.target.value as StatementChoiceKind)}
          >
            {allowed.expense && <option value="EXPENSE">{t('hosted.statements.choice.expense')}</option>}
            {allowed.income && <option value="INCOME">{t('hosted.statements.choice.income')}</option>}
            {allowed.link && <option value="LINK">{t('hosted.statements.choice.link')}</option>}
            <option value="SKIP">{t('hosted.statements.choice.skip')}</option>
          </Select>
        );
      },
    },
    ...(showPicker
      ? [
          {
            key: 'profile', phone: 'detail',
            header: t('hosted.statements.profileLabel'),
            cell: (row: ReviewRow) => {
              const here = targetOf(row, profile.id);
              const suggested = row.suggestedProfileId && row.suggestedProfileId !== here ? row.suggestedProfileId : null;
              return (
                <div className="hp-stmt-profile">
                  <Select aria-label={t('hosted.statements.profileLabel')} value={here} disabled={!editable || isHeld(row.rowKey)} onChange={(e) => e.target.value && moveRows([row.rowKey], e.target.value, 'picker')}>
                    {!here && <option value="">{t('hosted.review.chip.PROFILE')}</option>}
                    {targets.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </Select>
                  {suggested && editable && !isHeld(row.rowKey) && (
                    <Button variant="ghost" size="sm" onClick={() => moveRows([row.rowKey], suggested, 'suggestion')} data-testid="statement-suggested-profile">
                      {t('hosted.statements.moveTo', { name: nameOf(suggested) })}
                    </Button>
                  )}
                  {row.suggestedProfile && editable && <ProfileWhy why={row.suggestedProfile} name={nameOf(row.suggestedProfile.id)} />}
                </div>
              );
            },
          } satisfies Column<ReviewRow>,
        ]
      : []),
    {
      key: 'detail', phone: 'detail',
      header: '',
      cell: (row) => <RowDetail row={row} read={read} targetId={targetOf(row, profile.id)} editable={editable} send={send} held={held[row.rowKey] ?? null} hold={hold} paid={paid} />,
    },
  ];

  const confirmLabel = online ? t('hosted.statements.confirm') : t('hosted.statements.offline');

  return (
    <div className="hp-stmt-review" onKeyDown={onKeyDown}>
      <div className="hp-stmt-head">
        <h2>
          <bdi>{titleOf(read, t)}</bdi>
        </h2>
        {read.expiresAt && <span className="hp-stmt-sub">{t('hosted.statements.deletesOn', { date: formatDay(read.expiresAt.slice(0, 10), language) })}</span>}
        {!fromClaude && <StatementAccountLine read={read} editable={editable} />}
      </div>
      {mismatch && (
        <p className="hp-stmt-mismatch" role="note">
          {t('hosted.statements.totalMismatch', {
            read: formatDecimal(minorStringToDecimal(mismatch.read, mismatch.currency), mismatch.currency, language),
            printed: formatDecimal(minorStringToDecimal(mismatch.printed, mismatch.currency), mismatch.currency, language),
          })}
        </p>
      )}
      {refusedMonth && <ClosedMonthNotice month={refusedMonth} profile={profile} />}
      {editable && selected.size > 0 && (
        <div className="hp-stmt-bulk" role="group" aria-label={t('hosted.statements.select.count', { count: selected.size })}>
          <span>{t('hosted.statements.select.count', { count: selected.size })}</span>
          <Select aria-label={t('hosted.statements.bulk.choice')} value="" onChange={(e) => e.target.value && bulkChoice(e.target.value as StatementChoiceKind)}>
            <option value="">{t('hosted.statements.bulk.choice')}</option>
            <option value="EXPENSE">{t('hosted.statements.choice.expense')}</option>
            {hasIncome && <option value="INCOME">{t('hosted.statements.choice.income')}</option>}
            <option value="SKIP">{t('hosted.statements.choice.skip')}</option>
          </Select>
          {showPicker && (
            <Select aria-label={t('hosted.statements.bulk.profile')} value="" onChange={(e) => e.target.value && bulkMove(e.target.value)}>
              <option value="">{t('hosted.statements.bulk.profile')}</option>
              {targets.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          )}
          {categorySetup ? (
            <CategoryPicker profileId={profile.id} value="" onChange={(id) => id && bulkCategory(id)} place="statement" ariaLabel={t('hosted.statements.bulk.category')} placeholder={t('hosted.statements.bulk.category')} />
          ) : (
            <Select aria-label={t('hosted.statements.bulk.category')} value="" onChange={(e) => e.target.value && bulkCategory(e.target.value)}>
              <option value="">{t('hosted.statements.bulk.category')}</option>
              {categoryOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </div>
      )}
      {SECTION_ORDER.map((section) =>
        groups[section].length === 0 ? null : (
          <section key={section} className="hp-stmt-section" aria-label={sectionLabel(section)} data-section={section}>
            <h3>
              {sectionLabel(section)} <span className="hp-stmt-count">{groups[section].length}</span>
            </h3>
            <HostedTable columns={columns()} rows={groups[section]} rowKey={(r) => r.rowKey} label={sectionLabel(section)} rowClassName={(r) => (waitsForDecision(r) ? 'hp-stmt-row-decide' : undefined)} />
          </section>
        ),
      )}
      {unreadable.length > 0 && (
        <section className="hp-stmt-section" aria-label={t('hosted.statements.sections.unreadable')} data-section="unreadable">
          <h3>
            {t('hosted.statements.sections.unreadable')} <span className="hp-stmt-count">{unreadable.length}</span>
          </h3>
          <ul className="hp-stmt-unreadable">
            {unreadable.map((u, i) => (
              <li key={`${u.page}-${i}`}>
                <bdi dir="auto">{u.text}</bdi>
                {canWrite && (
                  <Link to={`/p/${profile.id}/expenses`} search={{ newExpense: '1' } as never} className="hp-stmt-needs-link">
                    {t('hosted.statements.addByHand')}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <footer className="hp-stmt-footer">
        <span data-testid="statement-counts">
          {perProfile.length > 0
            ? perProfile.map((p, i) => (
                <span key={p.profileId} className="hp-stmt-profile-count" data-testid="statement-profile-counts">
                  {i > 0 && ' · '}
                  <bdi>{nameOf(p.profileId)}</bdi> {t('hosted.statements.counts', { e: p.counts.expenses, i: p.counts.income, l: p.counts.linked, s: p.counts.skipped })}
                </span>
              ))
            : t('hosted.statements.counts', { e: counts.expenses, i: counts.income, l: counts.linked, s: counts.skipped })}
        </span>
        {canWrite && (
          <Button variant="primary" onClick={doConfirm} disabled={!online || confirm.isPending || waitsForLink || rows.some(lacksProfile)} aria-busy={confirm.isPending} data-testid="statement-confirm">
            {confirmLabel}
          </Button>
        )}
      </footer>
    </div>
  );
}

/** MUT-2768: why a row's profile was suggested. */
function ProfileWhy({ why, name }: { why: NonNullable<ReviewRow['suggestedProfile']>; name: string }) {
  const { t } = useLanguage();
  const tp = useTp();
  const text = {
    alreadyIn: t('hosted.statements.profileWhy.alreadyIn', { profile: name }),
    sameNumber: t('hosted.statements.profileWhy.sameNumber', { no: why.number ?? '' }),
    monthly: t('hosted.statements.profileWhy.monthly'),
    card: t('hosted.statements.profileWhy.card'),
    last: tp('hosted.statements.profileWhy.last', why.count ?? 1),
  }[why.reason];
  return (
    <span className="hp-stmt-sub" data-testid="statement-profile-why">
      <bdi>{text}</bdi>
    </span>
  );
}

function Why({ row, language }: { row: ReviewRow; language: Parameters<typeof getLocale>[0] }) {
  const { t } = useLanguage();
  const reason = row.suggestion.reason;
  if (!reason || reason === 'match') return null;
  const text =
    reason === 'dup'
      ? t(row.suggestion.probable ? 'hosted.statements.why.probableDup' : 'hosted.statements.why.dup', { month: row.suggestion.statementMonth ? monthName(row.suggestion.statementMonth, language) : '' })
      : t(`hosted.statements.why.${reason}`);
  return (
    <Badge variant={reason === 'sign' ? 'warning' : 'neutral'} size="sm">
      {text}
    </Badge>
  );
}

/** MUT-2558: the expense the money came back for, when one fits. */
function RefundedExpense({ row }: { row: ReviewRow }) {
  const { language } = useLanguage();
  const expense = row.matches.find((m) => m.id === row.suggestion.refundOf?.id);
  if (!expense || effectiveChoice(row) !== 'EXPENSE') return null;
  return (
    <span className="hp-stmt-sub" data-testid="statement-refunded-expense">
      <bdi dir="auto">{expense.vendor ?? '—'}</bdi> · {formatDay(expense.occurredOn, language)}
    </span>
  );
}

/** MUT-1829 (ADR-536): the small badge on a value the AI chose, the same word the phone uses for AI-read fields. */
function AiCheck() {
  const { t } = useLanguage();
  return (
    <Badge variant="neutral" size="sm" className="hp-stmt-ai">
      {t('hosted.statements.aiCheck')}
    </Badge>
  );
}

/** The AI's clean vendor name under the bank text, marked; gone once the person writes their own description (Confirm then writes theirs). */
function VendorLine({ row }: { row: ReviewRow }) {
  const vendor = row.suggestion.vendor;
  if (!vendor || !isAiValue(row, 'vendor')) return null;
  return (
    <span className="hp-stmt-sub hp-stmt-vendor" data-testid="statement-vendor">
      <bdi dir="auto">{vendor}</bdi>
      <AiCheck />
    </span>
  );
}

/** Whether an unfinished answer still decides the row: not once the person skipped it or linked it to something else. */
function stillHeld(row: ReviewRow, held: HeldPayment | null | undefined): boolean {
  const choice = effectiveChoice(row);
  return Boolean(held) && (choice === 'INCOME' || (held?.kind === 'paid' && choice === 'LINK' && effectiveLink(row) === held.paymentId));
}

/** The category, client or entry a row's choice carries. Each belongs to the profile the row goes to (MUT-1358), so its lists are that profile's. */
function RowDetail({ row, read, targetId, editable, send, held, hold, paid }: { row: ReviewRow; read: StatementRead; targetId: string; editable: boolean; send: (items: ReturnType<typeof itemFor>[]) => void; held: HeldPayment | null; hold: (row: ReviewRow, value: HeldPayment | null) => void; paid: (row: ReviewRow, paymentId: string) => void }) {
  const { t, language } = useLanguage();
  const categories = useExpenseCategories(targetId);
  const categorySetup = useCategorySetup();
  const target = useMe().profiles.find((p) => p.id === targetId);
  const customers = useCustomerDirectory(targetId);
  const choice = effectiveChoice(row);
  const customerList = useMemo(() => [...(customers.data?.values() ?? [])].sort((a, b) => a.name.localeCompare(b.name, language)), [customers.data, language]);
  if (held && target && stillHeld(row, held)) {
    return (
      <div className="hp-stmt-detail">
        <ShortInvoice row={row} profile={target} customerId={effectiveClient(row) ?? ''} read={read} held={held} onHeld={(next) => hold(row, next)} onPaid={(paymentId) => paid(row, paymentId)} />
      </div>
    );
  }
  if (choice === 'EXPENSE') {
    const value = effectiveCategory(row) ?? '';
    return (
      <div className="hp-stmt-detail">
        {categorySetup ? (
          <CategoryPicker profileId={targetId} value={value} onChange={(id) => id && send([patchItem(row, { categoryId: id })])} place="statement" canCreate={editable} disabled={!editable} ariaLabel={t('hosted.statements.categoryLabel')} placeholder={t('hosted.statements.noCategory')} />
        ) : (
          <Select aria-label={t('hosted.statements.categoryLabel')} value={value} disabled={!editable} onChange={(e) => e.target.value && send([patchItem(row, { categoryId: e.target.value })])}>
            {!value && <option value="">{t('hosted.statements.noCategory')}</option>}
            {(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
        {isAiValue(row, 'category') && <AiCheck />}
      </div>
    );
  }
  if (choice === 'INCOME') {
    const value = effectiveClient(row) ?? '';
    return (
      <div className="hp-stmt-detail">
      <Select aria-label={t('hosted.statements.clientLabel')} value={value} disabled={!editable} onChange={(e) => e.target.value && send([patchItem(row, { customerId: e.target.value })])}>
        {!value && <option value="">{t('hosted.statements.noClient')}</option>}
        {customerList.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
      {editable && value && row.moneyIn && target && <ShortInvoice row={row} profile={target} customerId={value} read={read} held={null} onHeld={(next) => hold(row, next)} onPaid={(paymentId) => paid(row, paymentId)} />}
      </div>
    );
  }
  // MUT-2558: money in that several payments fit lists them before any is chosen; choosing one is the Link.
  const choosing = choosesPayment(row);
  if (choice === 'LINK' || choosing) {
    const value = choosing ? '' : (effectiveLink(row) ?? '');
    const entries = linkable(row);
    const nameOfMatch = (m: ReviewRow['matches'][number]) => (m.kind === 'receipt' ? t('hosted.statements.receiptMatch') : (m.vendor ?? (m.kind === 'payment' ? t('hosted.statements.noClient') : '—')));
    return (
      <div className="hp-stmt-detail">
        <Select
          aria-label={t('hosted.statements.entryLabel')}
          value={value}
          disabled={!editable}
          onChange={(e) => {
            const target = e.target.value ? linkTargetOf(row, e.target.value) : null;
            if (target) send([choosing ? { ...itemFor(row, 'LINK'), linkTo: target } : patchItem(row, { linkTo: target })]);
          }}
        >
          {choosing && <option value="">{t('hosted.statements.choice.link')}</option>}
          {value && !entries.some((m) => m.id === value) && <option value={value}>—</option>}
          {entries.map((m) => (
            <option key={m.id} value={m.id}>
              {/* MUT-1831: a To-review receipt reads "Receipt · date"; an expense its vendor and date, a payment its client and date. */}
              {`${nameOfMatch(m)} · ${formatDay(m.occurredOn, language)}`}
            </option>
          ))}
        </Select>
        {isAiValue(row, 'link') && <AiCheck />}
      </div>
    );
  }
  return null;
}
