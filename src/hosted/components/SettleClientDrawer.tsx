import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { useSavedFlashStore } from '../../lib/savedFlashStore';
import { isolateAmount, parseAmountInput } from '../../lib/utils';
import { ApiError, apiErrorReason, type Currency, type HostedProfile, type PaymentMethod, type ApplyPaymentRequest, type ApplyPaymentResponse, type Receivable, type SettleBatchRequest, type SettleBatchResponse } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { useAttemptKey } from '../data/attemptKey';
import { settleMutationKey, useApplyPayment, useOpenEntriesFor, useSettleBatch, useUnappliedReceived } from '../data/incomeQueries';
import { useIssueAfterSave, useIssueWithPayment } from '../data/issuedQueries';
import { nextStepCardKind } from '../data/nextStep';
import { NextStepFooter, NextStepResult, type NextStepOutcome } from './nextStep/NextStepResult';
import { allocateLumpSum, orderForSettle, rowOutcome, type LumpSumAllocation, type OrderedCandidate, type SettleCandidate } from '../data/lumpSumAllocation';
import { useCustomerDirectory, useProjectDirectory } from '../data/queries';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay, todayInZone } from '../format/dates';
import { Drawer } from './Drawer';
import { Empty, Skeleton } from './QueryView';
import { SettleFields, SettleFooter } from './SettleFields';
import { useToast } from './Toast';
import { mapSettleError } from './incomeApiErrors';
import { amountError, minorToDecimal, parseIncomeAmount } from './incomeForm';
import { useRefusalText } from './pausedRefusal';

/**
 * MUT-1025 (MUT-85 portal, Basel's pick A): one transfer that pays several of a client's Owed entries, amount first.
 * Due entries are listed oldest first, all selected; the amount fills them in order and the last may be partial
 * (`lumpSumAllocation`). Entries not owed yet come last, unselected; a tax invoice's Owed is listed apart with its own
 * receipt (ADR-280.4). Save is one POST /v1/receivables/settle with the attempt's Idempotency-Key; each entry's document
 * is issued in the same step where the profile issues (Basel's Q3 = C), and the toast reports it per entry.
 *
 * Amount model (MUT-85 DR7): untouched, the field follows the selection total; typed, it stays and only the split moves.
 *
 * MUT-412 (Basel's pick A, MUT-1015 = B): money received earlier is a source in this same drawer. With a source the
 * drawer is in `apply` mode: the amount is the money's unapplied part (shown, not typed), no date or method (the money
 * has them), `allowRemainder` so a part of it may stay unapplied, and Save is POST /v1/payments/{id}/apply. The source
 * is `applyPayment=<paymentId>` in the URL beside `settleClient=<currency>`. A tax invoice's Owed is not offered
 * (AC6). Whatever the server issues for partly applied money arrives in `issues[]` and is shown as given.
 */

export type SettleClientMode = 'record' | 'apply';

export interface SettleClientDrawerProps {
  profile: HostedProfile;
  customerId: string;
  currency: Currency;
  /** The currencies the client owes in; more than one shows the currency segment. */
  currencies: readonly Currency[];
  onCurrencyChange: (currency: Currency) => void;
  onClose: () => void;
  /** After the save, before the drawer closes. */
  onSaved: (result: SettleBatchResponse | ApplyPaymentResponse) => void;
  /** MUT-412: the received money this drawer applies (`applyPayment` in the URL); absent = a new transfer. */
  applyPaymentId?: string;
  /** MUT-412: the source switch: a received payment's id, or null for a new transfer. */
  onSourceChange?: (paymentId: string | null) => void;
  /** The excess has nowhere to go: record it as Received for this client (MUT-85 DR8). */
  onRecordExtra: () => void;
  /** A tax invoice's Owed: its own receipt, in the single Record payment drawer. */
  onIssueReceipt: (receivableId: string) => void;
}

const FORM_ID = 'hosted-settle-client-form';
const ROW_ATTR = 'data-settle-row';

type Row = SettleCandidate & { receivable: Receivable };

type Notice = { kind: 'stale'; count: number } | { kind: 'changed' } | { kind: 'failed' } | null;

interface PickState {
  currency: Currency;
  /** The source this state was made for: switching it starts the selection over. */
  sourceId: string | null;
  /** Entries the server refused for this money (HAS_DOCUMENT): off the list. */
  excluded: ReadonlySet<string>;
  /** null = untouched: the field shows the selection total (DR7). */
  typed: string | null;
  /** null = the default: everything that counts today. */
  selected: ReadonlySet<string> | null;
  /** The ids on screen when a save came back stale: rows outside it arrive marked New (DR6). */
  known: ReadonlySet<string> | null;
  notice: Notice;
}

const freshPick = (currency: Currency, sourceId: string | null = null): PickState => ({ currency, sourceId, excluded: new Set(), typed: null, selected: null, known: null, notice: null });

function toMinor(value: string, currency: Currency): number {
  return parseAmountInput(value, { currency }) ?? 0;
}

function toRow(r: Receivable): Row {
  const c = r.currency as Currency;
  return { id: r.id, outstandingMinor: toMinor(r.outstanding, c), paidMinor: toMinor(r.paid, c), creditedMinor: toMinor(r.credited, c), dueDate: r.dueDate, postingDate: r.postingDate, receivable: r };
}

/** Reasons that mean the entries changed under the drawer: re-read and let the person look again (AC7). */
const STALE_REASONS = new Set(['ALLOCATION_EXCEEDS_OUTSTANDING', 'RECEIVABLE_NOT_OPEN', 'CURRENCY_MISMATCH', 'VERSION_MISMATCH']);

function isStale(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.code === 'CONFLICT' || error.code === 'NOT_FOUND') return true;
  return error.code === 'VALIDATION_FAILED' && STALE_REASONS.has(apiErrorReason(error) ?? '');
}

/** Network or the server's own failure: keep everything and retry with the same key (MUT-709). */
function isRetryable(error: unknown): boolean {
  return !(error instanceof ApiError) || error.code === 'NETWORK' || error.status >= 500;
}

export function SettleClientDrawer({ profile, customerId, currency, currencies, onCurrencyChange, onClose, onSaved, onRecordExtra, onIssueReceipt, applyPaymentId, onSourceChange }: SettleClientDrawerProps) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const refusalText = useRefusalText();
  const attempt = useAttemptKey();
  const owed = useOpenEntriesFor(profile.id, customerId, currency, 'ADJUSTMENT');
  const taxed = useOpenEntriesFor(profile.id, customerId, currency, 'ISSUED_DOCUMENT');
  const settle = useSettleBatch(profile.id);
  const apply = useApplyPayment(profile.id);
  const received = useUnappliedReceived(profile.id, customerId);
  const saving = useIsMutating({ mutationKey: settleMutationKey(profile.id) }) > 0;
  const withPayment = useIssueWithPayment(profile);
  const issueAfterSave = useIssueAfterSave(profile);
  // MUT-1957 (option B): once saved, the drawer becomes the result card when the server's `next` has something to say.
  const [nextOutcome, setNextOutcome] = useState<NextStepOutcome | null>(null);
  const customers = useCustomerDirectory(profile.id);
  const projects = useProjectDirectory(profile.id, undefined, 'all');
  const today = todayInZone(profile.timezone);
  const formRef = useRef<HTMLFormElement>(null);

  const [pick, setPick] = useState<PickState>(() => freshPick(currency, applyPaymentId ?? null));
  // Switching currency or source re-reads that currency's entries and starts the amount and selection over (AC2).
  if (pick.currency !== currency || pick.sourceId !== (applyPaymentId ?? null)) setPick(freshPick(currency, applyPaymentId ?? null));
  // MUT-412: the client's unapplied Received in this currency, oldest first; the source is the one the URL names.
  const money = (received.data ?? []).filter((p) => p.currency === currency);
  const source = applyPaymentId ? (money.find((p) => p.id === applyPaymentId) ?? null) : null;
  const mode: SettleClientMode = source ? 'apply' : 'record';
  const sourceMinor = source ? toMinor(source.unallocated, currency) : 0;
  const [paidAt, setPaidAt] = useState(today);
  const [method, setMethod] = useState<PaymentMethod>('BANK');
  const [issueChoice, setIssueChoice] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);

  const loaded = owed.data !== undefined && taxed.data !== undefined && (!applyPaymentId || received.data !== undefined);
  const ordered: OrderedCandidate<Row>[] = orderForSettle((owed.data?.items ?? []).filter((r) => !pick.excluded.has(r.id)).map(toRow), today);
  // A tax invoice's Owed is a record-mode list only (AC6).
  const taxRows = mode === 'apply' ? [] : orderForSettle((taxed.data?.items ?? []).map(toRow), today).map((o) => o.entry);
  const selectedIds = pick.selected ?? new Set(ordered.filter((o) => !o.future).map((o) => o.entry.id));
  const selectedRows = ordered.filter((o) => selectedIds.has(o.entry.id)).map((o) => o.entry);
  const futureIds = new Set(ordered.filter((o) => o.future).map((o) => o.entry.id));
  const selectionTotal = selectedRows.reduce((sum, r) => sum + r.outstandingMinor, 0);
  const amount = mode === 'apply' ? minorToDecimal(sourceMinor, currency) : (pick.typed ?? (selectionTotal > 0 ? minorToDecimal(selectionTotal, currency) : ''));
  const parsed = parseIncomeAmount(amount, currency);
  const allocation: LumpSumAllocation = allocateLumpSum(parsed.kind === 'ok' ? parsed.minor : 0, selectedRows, { futureIds, allowRemainder: mode === 'apply' });
  // Everything that counts today, a tax invoice's Owed included, so the title matches the ledger card (ux §3 F1).
  const leftToday = ordered.filter((o) => !o.future).reduce((sum, o) => sum + o.entry.outstandingMinor, 0) + taxRows.reduce((sum, r) => sum + r.outstandingMinor, 0);
  const nothingOwed = loaded && ordered.length === 0 && taxRows.length === 0;

  const text = (minor: number) => isolateAmount(formatDecimal(minorToDecimal(minor, currency), currency, language));
  const figure = (minor: number) => <bdi dir="ltr">{formatDecimal(minorToDecimal(minor, currency), currency, language)}</bdi>;

  const preference = customers.data?.get(customerId)?.documentsPreference ?? withPayment.defaultPreference;
  // MUT-1957: the currency is the pack's call (the server answers `next`), not a shekel gate here.
  // Money a document already stands on (`hasDocument`, API 1.237.0) issues nothing new when applied: no control (MUT-412 AC6).
  const offersDocument = withPayment.canIssue && preference !== 'NO_DOCUMENT' && !(source && source.hasDocument === true);

  const invalid = amountError(parsed, currency);
  const amountMessage = submitted && invalid ? t(invalid.key, invalid.params) : null;
  const dateMessage = dateError ?? (submitted && !paidAt ? t('hosted.income.errors.dateRequired') : submitted && paidAt > today ? t('hosted.income.errors.dateFuture') : null);
  const blocked = !loaded || selectedRows.length === 0 || allocation.excessMinor > 0 || (mode === 'apply' && allocation.allocations.length === 0);

  const title = mode === 'apply' ? t('hosted.settleClient.applyTitle') : leftToday > 0 ? t('hosted.settle.titleLeft', { amount: text(leftToday) }) : t('hosted.settle.record');
  const rowTitle = (r: Receivable) => r.title ?? (r.projectId ? projects.data?.get(r.projectId)?.name : undefined) ?? t('hosted.settleClient.untitled', { date: formatDay(r.dueDate, language) });

  const toggle = (id: string, on: boolean) => {
    const next = new Set(selectedIds);
    if (on) next.add(id);
    else next.delete(id);
    setPick((p) => ({ ...p, selected: next }));
  };

  const focusFirstUnselected = () => formRef.current?.querySelector<HTMLInputElement>(`[${ROW_ATTR}]:not(:checked)`)?.focus();

  /** One line per entry from the server's `issues` (AC8): its document number, No document, or waiting in To issue. */
  const issueLines = (result: SettleBatchResponse | ApplyPaymentResponse): string[] => {
    const byId = new Map(result.receivables.map((r) => [r.id, r]));
    return result.issues.map((issue) => {
      const entry = byId.get(issue.receivableId);
      const name = entry ? rowTitle(entry) : '';
      const doc =
        issue.status === 'issued' && issue.document
          ? t('hosted.settleClient.doc.issued', { type: t(`hosted.issue.types.${issue.document.docType}`), number: String(issue.document.number) })
          : issue.status === 'not_due'
            ? t('hosted.settleClient.doc.none')
            : t('hosted.settleClient.doc.held');
      return `${name} · ${doc}`;
    });
  };

  /** AC7: re-read; still-open selections stay, new rows arrive unselected and marked New, rows paid elsewhere leave. */
  const reread = async () => {
    const before = new Set(ordered.map((o) => o.entry.id));
    attempt.succeeded();
    setPick((p) => ({ ...p, selected: new Set(selectedIds), known: before, notice: null }));
    const [fresh] = await Promise.all([owed.refetch(), taxed.refetch(), received.refetch()]);
    const still = new Set((fresh.data?.items ?? []).map((r) => r.id));
    const gone = [...before].filter((id) => !still.has(id)).length;
    setPick((p) => ({ ...p, notice: gone > 0 ? { kind: 'stale', count: gone } : { kind: 'changed' } }));
  };

  /** MUT-412: apply the money to the selected entries (AC4): one key per attempt, a 409 re-reads or drops the entry the server refused. */
  const submitApply = async (paymentId: string) => {
    if (blocked || allocation.allocations.length === 0) return;
    const total = allocation.allocations.reduce((sum, a) => sum + a.amountMinor, 0);
    const body: ApplyPaymentRequest = {
      allocations: allocation.allocations.map((a) => ({ receivableId: a.receivableId, amount: minorToDecimal(a.amountMinor, currency) })),
      // MUT-1957: untouched, the control sends nothing and the server's rule decides; only a person's No is said out loud.
      ...(offersDocument && !issueChoice ? { issue: false } : {}),
      offerAfterSaving: issueAfterSave.offer,
    };
    try {
      const result = await apply.mutateAsync({ paymentId, body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      // Opt-in usage counts (MUT-155): how many entries, never an amount or the client.
      void trackPortal('payment_applied', { entries: result.receivables.length, surface: 'portal' });
      const lines = issueLines(result);
      const savedLine = tp('hosted.settleClient.applied', result.receivables.length, { amount: text(total) });
      useSavedFlashStore.getState().markSaved({ kind: 'owed', ids: [result.payment.id], profileId: profile.id, clientId: customerId });
      if (nextStepCardKind(result.next)) {
        setNextOutcome({ saved: savedLine, next: result.next!, path: 'apply', currency, preference, onDone: () => onSaved(result), payment: { id: result.payment.id, customerId } });
        return;
      }
      showToast(savedLine, { tone: 'info', ...(lines.length > 0 ? { detail: lines.join('\n') } : {}) });
      onSaved(result);
    } catch (error) {
      if (isRetryable(error)) {
        setPick((p) => ({ ...p, notice: { kind: 'failed' } }));
        return;
      }
      if (error instanceof ApiError && error.code === 'CONFLICT' && apiErrorReason(error) === 'HAS_DOCUMENT') {
        // This money already has its document: the entry with a payment request can't take it. Off the list; the rest stays.
        const refused = (error.details as { receivableId?: unknown } | null)?.receivableId;
        if (typeof refused === 'string') {
          attempt.succeeded();
          setPick((p) => ({ ...p, excluded: new Set([...p.excluded, refused]), selected: new Set([...selectedIds].filter((id) => id !== refused)), notice: { kind: 'stale', count: 1 } }));
          return;
        }
      }
      if (isStale(error)) {
        await reread();
        return;
      }
      const mapped = mapSettleError(error);
      showToast(refusalText(mapped.toast ?? 'hosted.income.errors.saveFailed'));
    }
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (settle.isPending || apply.isPending) return;
    setSubmitted(true);
    setDateError(null);
    if (source) {
      await submitApply(source.id);
      return;
    }
    if (parsed.kind !== 'ok' || blocked || allocation.allocations.length === 0 || !paidAt || paidAt > today) return;
    const total = allocation.allocations.reduce((sum, a) => sum + a.amountMinor, 0);
    const body: SettleBatchRequest = {
      customerId,
      currency,
      allocations: allocation.allocations.map((a) => ({ receivableId: a.receivableId, amount: minorToDecimal(a.amountMinor, currency) })),
      paidAt,
      method,
      ...(offersDocument && !issueChoice ? { issue: false } : {}),
      offerAfterSaving: issueAfterSave.offer,
    };
    try {
      const result = await settle.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      // Opt-in usage counts (MUT-155): how many entries, never the amount or the client.
      void trackPortal('payment_recorded', { currency, entries: result.receivables.length, surface: 'portal' });
      const lines = issueLines(result);
      const savedLine = tp('hosted.settleClient.saved', result.receivables.length, { amount: text(total) });
      // The new ledger-card line flashes (flash kind 'owed'); Owed now updates from the invalidation.
      useSavedFlashStore.getState().markSaved({ kind: 'owed', ids: [result.payment.id], profileId: profile.id, clientId: customerId });
      if (nextStepCardKind(result.next)) {
        setNextOutcome({ saved: savedLine, next: result.next!, path: result.receivables.length > 1 ? 'settle_many' : 'settle', currency, preference, onDone: () => onSaved(result), payment: { id: result.payment.id, customerId } });
        return;
      }
      showToast(savedLine, { tone: 'info', ...(lines.length > 0 ? { detail: lines.join('\n') } : {}) });
      onSaved(result);
    } catch (error) {
      if (isRetryable(error)) {
        // Everything stays; Save again sends the same body with the same key, so the server replays a write that landed.
        setPick((p) => ({ ...p, notice: { kind: 'failed' } }));
        return;
      }
      if (isStale(error)) {
        await reread();
        return;
      }
      if (error instanceof ApiError && error.code === 'VALIDATION_FAILED' && apiErrorReason(error) === 'DATE_INVALID') {
        const mapped = mapSettleError(error);
        const field = mapped.fields.find((f) => f.field === 'paidAt');
        setDateError(field ? t(field.key) : t('hosted.income.errors.dateFuture'));
        return;
      }
      const mapped = mapSettleError(error);
      showToast(refusalText(mapped.toast ?? 'hosted.income.errors.saveFailed'));
    }
  };

  const liveLine = (): { tone: 'done' | 'owed' | 'over' | 'none'; content: ReactNode } => {
    if (!loaded || ordered.length === 0) return { tone: 'none', content: null };
    if (selectedRows.length === 0) return { tone: 'owed', content: t('hosted.settleClient.live.selectOne') };
    if (allocation.excessMinor > 0) {
      const unselected = ordered.some((o) => !selectedIds.has(o.entry.id));
      return {
        tone: 'over',
        content: (
          <>
            {t('hosted.settleClient.live.over', { excess: text(allocation.excessMinor) })}{' '}
            {unselected ? (
              <button type="button" className="hp-link" onClick={focusFirstUnselected}>
                {t('hosted.settleClient.live.selectMore')}
              </button>
            ) : (
              <button type="button" className="hp-link" onClick={onRecordExtra}>
                {t('hosted.settleClient.live.recordExtra', { excess: text(allocation.excessMinor) })}
              </button>
            )}
          </>
        ),
      };
    }
    if (mode === 'apply' && allocation.leftoverMinor > 0) return { tone: 'done', content: t('hosted.settleClient.live.leftLoose', { x: text(allocation.leftoverMinor) }) };
    if (allocation.allocations.length > 0) return { tone: 'done', content: tp('hosted.settleClient.live.covers', allocation.allocations.length) };
    return { tone: 'none', content: null };
  };

  const outcomeText = (row: Row): { kind: string; text: string } => {
    const outcome = rowOutcome(row, selectedIds.has(row.id), allocation);
    switch (outcome.kind) {
      case 'full':
        return { kind: 'full', text: t('hosted.settle.paidInFull') };
      case 'partial':
        return { kind: 'partial', text: t('hosted.settleClient.outcome.partial', { now: text(outcome.nowMinor), left: text(outcome.leftMinor) }) };
      case 'futurePartial':
        return { kind: 'partial', text: t('hosted.settleClient.outcome.futurePartial', { rest: text(outcome.restMinor) }) };
      case 'notReached':
        return { kind: 'muted', text: t('hosted.settleClient.outcome.notReached') };
      case 'skipped':
        return { kind: 'muted', text: t('hosted.settleClient.outcome.skipped') };
    }
  };

  const entryRow = (row: Row, future: boolean) => {
    const r = row.receivable;
    const box = `hosted-settle-row-${row.id}`;
    const isNew = pick.known !== null && !pick.known.has(row.id);
    const outcome = outcomeText(row);
    return (
      <li key={row.id} className="hp-settle-row" data-testid="settle-client-row">
        <div className="hp-settle-row-main">
          <input
            id={box}
            type="checkbox"
            checked={selectedIds.has(row.id)}
            onChange={(e) => toggle(row.id, e.target.checked)}
            aria-describedby={`${box}-meta ${box}-outcome`}
            {...{ [ROW_ATTR]: row.id }}
          />
          <label htmlFor={box} className="hp-settle-row-title">
            {rowTitle(r)}
          </label>
          <span className="hp-settle-row-amount">{figure(row.outstandingMinor)}</span>
        </div>
        <p id={`${box}-meta`} className="hp-settle-row-meta">
          {future ? t('hosted.settleClient.countsFrom', { date: formatDay(r.postingDate, language) }) : t('hosted.settle.due', { date: formatDay(r.dueDate, language) })}
          {isNew && <span className="hp-chip">{t('hosted.settleClient.newTag')}</span>}
        </p>
        <p id={`${box}-outcome`} className={`hp-settle-row-outcome hp-settle-row-outcome-${outcome.kind}`} data-testid="settle-client-outcome">
          {outcome.text}
        </p>
      </li>
    );
  };

  const applyLabel =
    mode === 'apply'
      ? blocked
        ? t('hosted.settleClient.applyButton')
        : t('hosted.settleClient.apply', { amount: text(allocation.allocations.reduce((sum, a) => sum + a.amountMinor, 0)) })
      : parsed.kind === 'ok' && !blocked
        ? t('hosted.settleClient.save', { amount: text(parsed.minor) })
        : t('hosted.settle.record');
  const live = liveLine();
  const due = ordered.filter((o) => !o.future).map((o) => o.entry);
  const future = ordered.filter((o) => o.future).map((o) => o.entry);
  const footer = nothingOwed ? (
    <div className="drawer-footer-right">
      <Button type="button" variant="secondary" onClick={onClose}>
        {t('common.close')}
      </Button>
    </div>
  ) : (
    <SettleFooter
      formId={FORM_ID}
      onCancel={onClose}
      disabled={blocked}
      saving={saving}
      label={applyLabel}
    />
  );

  return (
    <Drawer title={title} onClose={nextOutcome ? nextOutcome.onDone : onClose} closeLabel={t('common.close')} footer={nextOutcome ? <NextStepFooter onDone={nextOutcome.onDone} /> : footer}>
      {nextOutcome ? (
        <NextStepResult profileId={profile.id} outcome={nextOutcome} />
      ) : (
        <>
      {currencies.length > 1 && (
        <div className="form-group">
          <SegmentedControl
            ariaLabel={t('hosted.settleClient.currency')}
            value={currency}
            onChange={onCurrencyChange}
            options={currencies.map((c) => ({ value: c, label: c }))}
          />
        </div>
      )}
      {!loaded ? (
        <Skeleton />
      ) : nothingOwed ? (
        <Empty title={t('hosted.settleClient.nothingOwed')} />
      ) : (
        <form id={FORM_ID} ref={formRef} onSubmit={onSubmit} noValidate data-testid="settle-client-form">
          {pick.notice && (
            <p className="hp-settle-banner" role="alert" data-testid="settle-client-notice">
              {pick.notice.kind === 'stale'
                ? tp('hosted.settleClient.stale', pick.notice.count)
                : pick.notice.kind === 'changed'
                  ? t('hosted.settleClient.changed')
                  : t('hosted.settleClient.failed')}
            </p>
          )}
          {money.length > 0 && onSourceChange && (
            <div className="form-group">
              <SegmentedControl
                ariaLabel={t('hosted.settleClient.source.label')}
                value={source?.id ?? ''}
                onChange={(next) => onSourceChange(next === '' ? null : next)}
                options={[
                  { value: '', label: t('hosted.settleClient.source.new') },
                  ...money.map((p) => ({ value: p.id, label: `${text(toMinor(p.unallocated, currency))} · ${t('hosted.settleClient.source.received', { date: formatDay(p.receivedOn, language) })}` })),
                ]}
              />
            </div>
          )}
          <div className="form-group">
            <label className="form-label" htmlFor="hosted-settle-client-amount">
              {t('hosted.settleClient.amount', { currency })}
            </label>
            {mode === 'apply' && source ? (
              <p className="hp-settle-amount-fixed" id="hosted-settle-client-amount" data-testid="settle-apply-amount">
                {figure(sourceMinor)} · {t('hosted.settleClient.source.received', { date: formatDay(source.receivedOn, language) })}
              </p>
            ) : (
              <input
                id="hosted-settle-client-amount"
                type="text"
                inputMode="decimal"
                dir="ltr"
                className="input hp-settle-amount"
                autoComplete="off"
                value={amount}
                aria-invalid={Boolean(amountMessage)}
                onChange={(event) => setPick((p) => ({ ...p, typed: event.target.value }))}
              />
            )}
            <p className={`hp-settle-line hp-settle-line-${live.tone}`} role="status" data-testid="settle-client-live">
              {live.content}
            </p>
            {mode === 'record' && amountMessage && <p className="form-error">{amountMessage}</p>}
          </div>

          <SettleFields
            hideDateMethod={mode === 'apply'}
            idPrefix="hosted-settle-client"
            today={today}
            paidAt={paidAt}
            onPaidAtChange={(value) => {
              setPaidAt(value);
              setDateError(null);
            }}
            dateMessage={dateMessage}
            method={method}
            onMethodChange={setMethod}
            document={offersDocument ? { label: t('hosted.settleClient.issueDocs'), checked: issueChoice, onChange: setIssueChoice } : null}
          />

          {ordered.length > 0 && (
            <fieldset className="hp-settle-rows">
              <legend className="form-label">{t(mode === 'apply' ? 'hosted.settleClient.legendApply' : 'hosted.settleClient.legend')}</legend>
              {due.length > 0 && <ul className="hp-settle-list">{due.map((row) => entryRow(row, false))}</ul>}
              {future.length > 0 && (
                <>
                  <h3 className="hp-settle-subhead">{t('hosted.settleClient.futureHeading')}</h3>
                  <ul className="hp-settle-list">{future.map((row) => entryRow(row, true))}</ul>
                </>
              )}
            </fieldset>
          )}
          {taxRows.length > 0 && (
            <section className="hp-settle-rows" aria-labelledby="hosted-settle-client-tax">
              <h3 className="hp-settle-subhead" id="hosted-settle-client-tax">
                {t('hosted.settleClient.taxHeading')}
              </h3>
              <ul className="hp-settle-list">
                {taxRows.map((row) => (
                  <li key={row.id} className="hp-settle-row" data-testid="settle-client-tax-row">
                    <div className="hp-settle-row-main">
                      <span className="hp-settle-row-title">{rowTitle(row.receivable)}</span>
                      <span className="hp-settle-row-amount">{figure(row.outstandingMinor)}</span>
                    </div>
                    <p className="hp-settle-row-meta">
                      {t('hosted.settle.due', { date: formatDay(row.receivable.dueDate, language) })}{' '}
                      <button type="button" className="hp-link" onClick={() => onIssueReceipt(row.id)}>
                        {t('hosted.settleClient.issueReceipt')}
                      </button>
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </form>
      )}
        </>
      )}
    </Drawer>
  );
}
