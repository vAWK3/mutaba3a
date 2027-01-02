import { offeredCurrencies } from '../../data/currencyChoice';
import { useState, type FormEvent } from 'react';
import { ErrorIcon as AlertIcon } from '../../../components/icons/generated';
import { Button } from '../../../components/ui/Button';
import { Input, Select } from '../../../components/ui/Input';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage } from '../../../lib/i18n/core';
import { trackBudget } from '../../analytics/budgetAnalytics';
import type { Currency, HostedProfile } from '../../api/client';
import { CategoryPicker } from '../../components/categoryPicker/CategoryPicker';
import { ClientPicker } from '../../components/ClientPicker';
import { Drawer, ReadOnlyFields } from '../../components/Drawer';
import { InPlaceConfirm, useConfirmStep } from '../../components/InPlaceConfirm';
import { officeWriterText } from '../../components/officeWriterText';
import { OfficeWroteMark } from '../../components/OfficeWroteMark';
import { useToast } from '../../components/Toast';
import { useAttemptKey } from '../../data/attemptKey';
import { useBudgetLine, useBudgetMutations } from '../../data/budgetQueries';
import { formatInstant } from '../../format/dates';
import { useMeOrNull } from '../../session/me';
import { budgetFailure, type BudgetFailure } from './budgetErrors';
import { amountText, lineName, monthName, runName } from './budgetFormat';
import { BudgetLimitNotice } from './BudgetLimitNotice';
import { amountRuns, amountsFrom, timingOf, type Budget, type BudgetLine, type Timing, type TimingDraft } from './budgetRules';
import { useBudgetNames } from './useBudgetNames';
import { useShownName } from '../../data/businessName';

const TIMINGS: readonly Timing[] = ['every', 'chosen', 'once', 'each'];
const FORM_ID = 'hp-budget-line';

/** What a new line starts with (the button, or a "Not budgeted" row). */
export interface LineDraft {
  direction: 'IN' | 'OUT' | 'TRANSFER';
  categoryId?: string | null;
  customerId?: string | null;
  currency?: Currency;
}

interface LineDrawerProps {
  profile: HostedProfile;
  budget: Budget;
  baseCurrency: Currency;
  today: string;
  /** Null for a new line. */
  line: BudgetLine | null;
  draft?: LineDraft;
  office: boolean;
  onClose: () => void;
}

/** The person's other profiles they made themselves: the only ones a transfer may go to. */
function useOwnProfiles(here: string): HostedProfile[] {
  const me = useMeOrNull();
  return (me?.profiles ?? []).filter((p) => p.id !== here && p.owned === true && (!p.owners || p.owners.some((o) => o.creator && o.userId === me!.user.id)));
}

/**
 * MUT-1518 (ADR-743, wireframe 1b): one budget line. On an approved budget a change applies from this month; earlier months
 * show under it and change only through "Change earlier months". The line's history is at the foot.
 */
export function BudgetLineDrawer({ profile, budget, baseCurrency, today, line, draft, office, onClose }: LineDrawerProps) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const toast = useToast();
  const attempt = useAttemptKey();
  const names = useBudgetNames(profile.id);
  const others = useOwnProfiles(profile.id);
  const { addLines, updateLine, removeLines, restoreLines } = useBudgetMutations(profile.id);
  const { open: confirming, ask, cancel, close: closeConfirm, triggerRef } = useConfirmStep();
  // A transfer from another profile sits on that profile's budget, whose months may be others: its own amounts say which.
  const months = line && line.budgetId !== budget.id ? [...new Set([...budget.months, ...Object.keys(line.amounts)])].sort() : budget.months;
  const thisMonth = today.slice(0, 7);
  const approved = budget.status === 'APPROVED';
  const firstOpen = months.find((m) => m >= thisMonth) ?? months[months.length - 1]!;
  const [earlier, setEarlier] = useState(false);
  const [from, setFrom] = useState<string | null>(approved ? firstOpen : null);
  const scope = from === null ? months : months.filter((m) => m >= from);

  const [direction, setDirection] = useState(line?.direction ?? draft?.direction ?? 'OUT');
  const [name, setName] = useState(line?.name ?? '');
  const [categoryId, setCategoryId] = useState(line?.categoryId ?? draft?.categoryId ?? '');
  const [customerId, setCustomerId] = useState(line?.customerId ?? draft?.customerId ?? '');
  const [transferTo, setTransferTo] = useState(others[0]?.id ?? '');
  const [currency, setCurrency] = useState<Currency>(line?.currency ?? draft?.currency ?? baseCurrency);
  const [when, setWhen] = useState<TimingDraft>(() => (line ? timingOf(line.amounts, months, from) : { timing: 'every', amount: '', chosen: [], each: {} }));
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<BudgetFailure | null>(null);

  const editable = line ? line.canEdit : true;
  const amounts = amountsFrom(when, scope, currency);
  const kept = line && from !== null ? months.filter((m) => m < from && line.amounts[m] !== undefined) : [];
  const title = line ? lineName(line, names, t) : t('hosted.budget.newLine');
  const pending = addLines.isPending || updateLine.isPending;
  const failed = (error: unknown) => setFailure(budgetFailure(error));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    setFailure(null);
    if (!amounts || pending || (direction === 'TRANSFER' && !line && !transferTo)) return;
    if (line) {
      const before = Object.fromEntries(kept.map((m) => [m, line.amounts[m]!]));
      updateLine.mutate(
        { lineId: line.id, version: line.version, body: { name: name.trim() || null, currency, amounts: { ...before, ...amounts }, ...(from !== null ? { applyFrom: from } : {}), ...(line.direction === 'OUT' ? { categoryId: categoryId || null } : {}), ...(line.direction === 'IN' ? { customerId: customerId || null } : {}) } },
        { onSuccess: () => { trackBudget('budget_line_edited', { status: approved ? 'approved' : 'draft', earlier_months: from !== null && from < thisMonth }); onClose(); }, onError: failed },
      );
      return;
    }
    const lines = [{ direction, name: name.trim() || null, currency, amounts, ...(direction === 'OUT' ? { categoryId: categoryId || null } : direction === 'IN' ? { customerId: customerId || null } : { transferProfileId: transferTo }) }];
    addLines.mutate(
      { budgetId: budget.id, lines, key: attempt.keyFor({ budgetId: budget.id, lines }) },
      { onSuccess: () => { trackBudget('budget_line_added', { direction: direction === 'IN' ? 'income' : direction === 'OUT' ? 'expense' : 'transfer', timing: when.timing }); onClose(); }, onError: failed },
    );
  };

  const remove = () =>
    removeLines.mutate([line!.id], {
      onSuccess: () => {
        trackBudget('budget_line_removed', { status: approved ? 'approved' : 'draft' });
        onClose();
        toast(t('hosted.budget.lineRemoved', { name: title }), { tone: 'info', motion: 'undo', drain: true, action: { label: t('hosted.budget.undo'), onAction: () => restoreLines.mutate([line!.id], { onError: (e) => { const f = budgetFailure(e); toast(t(f.kind === 'message' ? f.key : 'hosted.budget.errors.failed')); } }) } });
      },
      onError: (e) => { closeConfirm(); failed(e); },
    });

  const footer = !editable ? undefined : confirming ? (
    <InPlaceConfirm message={t(approved ? 'hosted.budget.removeFromNow' : 'hosted.budget.removeDraft', { name: title, month: monthName(thisMonth, language) })} cancelLabel={t('common.cancel')} confirmLabel={t('hosted.budget.remove')} busy={removeLines.isPending} onCancel={cancel} onConfirm={remove} />
  ) : (
    <>
      <div className="drawer-footer-left">
        {line && <Button ref={triggerRef} variant="danger" onClick={ask} data-testid="budget-line-remove">{t('hosted.budget.remove')}</Button>}
      </div>
      <div className="drawer-footer-right">
        <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="submit" form={FORM_ID} isLoading={pending} keepLabelWhileLoading data-testid="budget-line-save">{t('common.save')}</Button>
      </div>
    </>
  );

  return (
    <Drawer title={title} onClose={onClose} closeLabel={t('common.close')} footer={footer}>
      <form id={FORM_ID} className="hp-budget-line" noValidate onSubmit={submit}>
        {failure?.kind === 'message' && (
          <p className="hp-banner hp-banner-error" role="alert"><AlertIcon className="hp-banner-icon" /><span>{t(failure.key)}</span></p>
        )}
        {failure?.kind === 'limit' && <BudgetLimitNotice {...failure} />}
        <ReadOnlyFields readOnly={!editable}>
          {!line && (
            <SegmentedControl<LineDraft['direction']>
              ariaLabel={t('hosted.budget.direction.label')}
              value={direction}
              onChange={setDirection}
              options={(['OUT', 'IN', ...(others.length > 0 && !office ? (['TRANSFER'] as const) : [])] as const).map((value) => ({ value, label: t(`hosted.budget.direction.${value}`) }))}
            />
          )}
          {direction === 'OUT' && (
            <div className="input-wrapper">
              <label htmlFor="hp-budget-category" className="input-label">{t('hosted.budget.category')}</label>
              <CategoryPicker profileId={profile.id} id="hp-budget-category" value={categoryId} onChange={setCategoryId} place="budget" clearable disabled={!editable} />
            </div>
          )}
          {direction === 'IN' && (
            <div className="input-wrapper">
              <label htmlFor="hp-budget-customer" className="input-label">{t('hosted.budget.customer')}</label>
              <ClientPicker profileId={profile.id} id="hp-budget-customer" value={customerId} onChange={setCustomerId} placeholder={t('hosted.budget.anyCustomer')} disabled={!editable} />
            </div>
          )}
          {direction === 'TRANSFER' && !line && (
            <Select label={t('hosted.budget.transferTo')} id="hp-budget-transfer" value={transferTo} onChange={(e) => setTransferTo(e.target.value)}>
              {others.map((p) => <option key={p.id} value={p.id}>{bizName(p)}</option>)}
            </Select>
          )}
          <Input label={t('hosted.budget.name')} id="hp-budget-name" value={name} maxLength={80} placeholder={t('hosted.budget.nameOptional')} onChange={(e) => setName(e.target.value)} />
          <Select label={t('hosted.budget.timing.label')} id="hp-budget-timing" value={when.timing} onChange={(e) => setWhen({ ...when, timing: e.target.value as Timing })}>
            {TIMINGS.map((value) => <option key={value} value={value}>{t(`hosted.budget.timing.${value}`)}</option>)}
          </Select>
          <div className="hp-budget-money">
            {when.timing !== 'each' && (
              <Input label={t('hosted.budget.amount')} id="hp-budget-amount" value={when.amount} dir="ltr" inputMode="decimal" onChange={(e) => setWhen({ ...when, amount: e.target.value })} error={tried && !amounts && !(when.timing !== 'every' && when.chosen.length === 0) ? t('hosted.budget.errors.amount') : undefined} />
            )}
            <Select label={t('hosted.budget.currency')} id="hp-budget-currency" value={currency} disabled={kept.length > 0} onChange={(e) => setCurrency(e.target.value as Currency)}>
              {offeredCurrencies(profile, currency).map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </div>
          {when.timing === 'once' && (
            <Select label={t('hosted.budget.month')} id="hp-budget-once" value={when.chosen[0] ?? ''} onChange={(e) => setWhen({ ...when, chosen: [e.target.value] })}>
              <option value="" disabled>—</option>
              {scope.map((m) => <option key={m} value={m}>{monthName(m, language)}</option>)}
            </Select>
          )}
          {when.timing === 'chosen' && (
            <fieldset className="hp-budget-months">
              <legend className="input-label">{t('hosted.budget.months')}</legend>
              {scope.map((m) => {
                const on = when.chosen.includes(m);
                return (
                  <button key={m} type="button" className="hp-doc-chip" aria-pressed={on} onClick={() => setWhen({ ...when, chosen: on ? when.chosen.filter((x) => x !== m) : [...when.chosen, m].sort() })}>
                    {monthName(m, language, 'short', false)}
                  </button>
                );
              })}
            </fieldset>
          )}
          {when.timing === 'each' && (
            <div className="hp-budget-each">
              {scope.map((m) => <Input key={m} label={monthName(m, language)} id={`hp-budget-each-${m}`} value={when.each[m] ?? ''} dir="ltr" inputMode="decimal" onChange={(e) => setWhen({ ...when, each: { ...when.each, [m]: e.target.value } })} />)}
            </div>
          )}
          {tried && !amounts && (when.timing === 'each' || (when.timing !== 'every' && when.chosen.length === 0)) && <p className="hp-field-error" role="alert">{t(when.timing === 'each' ? 'hosted.budget.errors.amount' : 'hosted.budget.errors.months')}</p>}
          {line && approved && (
            <Select
              label={t('hosted.budget.appliesFrom')}
              id="hp-budget-from"
              value={from ?? ''}
              onChange={(e) => {
                setFrom(e.target.value);
                setWhen((now) => ({ ...now, chosen: now.chosen.filter((m) => m >= e.target.value) }));
              }}
            >
              {months.filter((m) => earlier || m >= firstOpen).map((m) => <option key={m} value={m}>{monthName(m, language)}</option>)}
            </Select>
          )}
        </ReadOnlyFields>
        {line && kept.length > 0 && (
          <section className="hp-budget-earlier" data-testid="budget-earlier">
            <h3>{t('hosted.budget.earlierMonths')}</h3>
            <ul>
              {amountRuns(line.amounts, kept).map((run) => (
                <li key={run.from}>
                  <span>{runName(run.from, run.to, language)}</span>
                  <bdi className="hp-budget-amount">{amountText(run.amount, line.currency, language)}</bdi>
                </li>
              ))}
            </ul>
            {editable && !earlier && (
              <button
                type="button"
                className="hp-link-button press"
                onClick={() => {
                  setEarlier(true);
                  setFrom(months[0]!);
                  setWhen(timingOf(line.amounts, months, months[0]!));
                }}
                data-testid="budget-change-earlier"
              >
                {t('hosted.budget.changeEarlier')}
              </button>
            )}
          </section>
        )}
        {line && <History profileId={profile.id} budget={budget} line={line} months={months} />}
      </form>
    </Drawer>
  );
}

function History({ profileId, budget, line, months }: { profileId: string; budget: Budget; line: BudgetLine; months: readonly string[] }) {
  const { t, language } = useLanguage();
  const history = useBudgetLine(profileId, line.id).data?.history ?? [];
  const who = (name: string | null, accountant: boolean) => (accountant ? officeWriterText(t, { kind: 'edited', office: name }) : t('hosted.budget.changedBy', { name: name ?? '—' }));
  if (history.length === 0 && !budget.approved && !line.office) return null;
  const change = (h: (typeof history)[number]) =>
    amountRuns(h.after, months).map((run) => ({ run, was: h.before[run.from] ?? '0' }));
  return (
    <section className="hp-budget-history" data-testid="budget-history">
      <h3>{t('hosted.budget.history')}</h3>
      <ul>
        {history.map((h) => (
          <li key={h.at}>
            <span>
              {who(h.name, h.accountant)}
              {change(h).map(({ run, was }) => (
                <small key={run.from}>
                  {runName(run.from, run.to, language)} · <bdi>{amountText(was, line.currency, language)}</bdi> → <bdi>{amountText(run.amount, line.currency, language)}</bdi>
                </small>
              ))}
            </span>
            <time dateTime={h.at}>{formatInstant(h.at, language)}</time>
          </li>
        ))}
        {budget.approved && (
          <li>
            <span>{t('hosted.budget.approvedBy', { name: budget.approved.name ?? '—' })}</span>
            <time dateTime={budget.approved.at}>{formatInstant(budget.approved.at, language)}</time>
          </li>
        )}
        {line.office?.action === 'added' && (
          <li>
            <span><OfficeWroteMark writer={{ kind: 'added', office: line.office.name }} /> {officeWriterText(t, { kind: 'added', office: line.office.name })}</span>
            <time dateTime={line.office.at}>{formatInstant(line.office.at, language)}</time>
          </li>
        )}
      </ul>
    </section>
  );
}

