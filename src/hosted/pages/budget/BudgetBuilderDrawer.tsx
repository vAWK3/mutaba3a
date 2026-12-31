import { useOptionalProfile } from '../../session/me';
import { offeredCurrencies } from '../../data/currencyChoice';
import { useId, useMemo, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { ErrorIcon as AlertIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackBudget } from '../../analytics/budgetAnalytics';
import type { Currency, HostedProfile } from '../../api/client';
import { SuggestedGlyph } from '../../components/DirectionalIcons';
import { Drawer } from '../../components/Drawer';
import { InfoToggleHint } from '../../components/InfoToggleHint';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { RowSwitch } from '../../components/YouRows';
import { useAttemptKey } from '../../data/attemptKey';
import { useBudgetMutations, useBudgetStart } from '../../data/budgetQueries';
import { nextPlanOf } from '../../data/planUsage';
import { useMeOrNull } from '../../session/me';
import { budgetFailure, type BudgetFailure } from './budgetErrors';
import { monthName, suggestionName, yearName } from './budgetFormat';
import { BudgetLimitNotice } from './BudgetLimitNotice';
import { amountOf, builderRows, finiteCap, isZero, linesOf, questionsLeft, type Answer, type BudgetQuestionSet, type BudgetSuggestion, type BudgetYear, type BuilderRow } from './budgetRules';
import { useBudgetNames } from './useBudgetNames';

const FORM_ID = 'hp-budget-builder';

export interface BuilderProps {
  profile: HostedProfile;
  year: BudgetYear;
  /** Lines the plan allows on one budget; null = no limit. */
  cap: number | null;
  onClose: () => void;
  onBuilt: (lines: number, history: 'none' | 'thin' | 'rich') => void;
}

/**
 * MUT-1518 (ADR-743, wireframe 1): the first lines of a budget. What the records suggest arrives ticked; the question sets
 * under it are closed, or open where there is little history. Nothing is saved until Add, which makes the draft.
 */
export function BudgetBuilderDrawer({ profile, year, cap, onClose, onBuilt }: BuilderProps) {
  const { t } = useLanguage();
  const tp = useTp();
  const toast = useToast();
  const attempt = useAttemptKey();
  const me = useMeOrNull();
  const query = useBudgetStart(profile.id, year.fiscalYear);
  const names = useBudgetNames(profile.id);
  const { create, remove } = useBudgetMutations(profile.id);
  const limit = finiteCap(cap);
  const start = names.ready ? query.data : undefined;
  // What was read, until the person changes it: one drawer from the first frame, filled when the reads answer.
  const sets = useMemo(() => (start ? questionsLeft(start.sets, start.suggestions) : []), [start]);
  const suggested = useMemo(() => (start ? builderRows(start.suggestions, limit) : []), [start, limit]);
  const openAtFirst = useMemo(() => new Set(!start || start.history === 'rich' ? [] : sets.filter((s) => s.open).map((s) => s.key)), [start, sets]);
  const [edited, setRows] = useState<BuilderRow[] | null>(null);
  const [toggled, setOpen] = useState<ReadonlySet<string> | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<BudgetFailure | null>(null);
  const rows = edited ?? suggested;
  const open = toggled ?? openAtFirst;

  const answered = sets.flatMap((s) => s.questions).flatMap((q) => (answers[q.key]?.typed.trim() ? [{ question: q, answer: answers[q.key]! }] : []));
  const count = rows.filter((r) => r.checked).length + answered.length;
  const full = limit !== null && count >= limit;
  const patch = (key: string, next: Partial<BuilderRow>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...next } : r)));

  const submit = () => {
    setTried(true);
    setFailure(null);
    const lines = linesOf(rows, answered, year.months);
    if (!start || !lines || lines.length === 0 || create.isPending) return;
    const body = { fiscalYear: year.fiscalYear, lines };
    create.mutate(
      { body, key: attempt.keyFor(body) },
      {
        onSuccess: ({ budget }) => {
          const kept = lines.filter((l) => l.source !== 'QUESTION').length;
          if (kept > 0) trackBudget('budget_suggestions_accepted', { kept, offered: rows.length });
          onBuilt(lines.length, start.history);
          toast(tp('hosted.budget.builder.added', lines.length), { tone: 'info', motion: 'undo', drain: true, action: { label: t('hosted.budget.undo'), onAction: () => remove.mutate(budget.id, { onError: () => toast(t('hosted.budget.errors.failed')) }) } });
        },
        onError: (error) => setFailure(budgetFailure(error)),
      },
    );
  };

  const groups = [
    { key: 'monthly', title: tp('hosted.budget.builder.fromMonths', start?.monthsUsed ?? 0), rows: rows.filter((r) => r.suggestion.direction === 'OUT' && r.suggestion.cadence === 'monthly') },
    { key: 'some', title: t('hosted.budget.groups.someMonths'), rows: rows.filter((r) => r.suggestion.direction === 'OUT' && r.suggestion.cadence !== 'monthly') },
    { key: 'income', title: t('hosted.budget.groups.income'), rows: rows.filter((r) => r.suggestion.direction === 'IN') },
  ].filter((g) => g.rows.length > 0);

  return (
    <Drawer
      title={t('hosted.budget.builder.title', { year: yearName(year.months) })}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <>
          <div className="drawer-footer-left">
            {limit !== null && <span className="hp-muted" data-testid="budget-builder-count">{t('hosted.budget.builder.count', { used: String(count), cap: String(limit) })}</span>}
          </div>
          <div className="drawer-footer-right">
            <Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" form={FORM_ID} isLoading={create.isPending} keepLabelWhileLoading disabled={count === 0} data-testid="budget-builder-add">
              {tp('hosted.budget.builder.add', count)}
            </Button>
          </div>
        </>
      }
    >
      {!start && (query.isError ? <Unreachable onRetry={() => void query.refetch()} /> : <Skeleton rows={6} />)}
      <form id={FORM_ID} hidden={!start} className="hp-budget-builder" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {failure?.kind === 'message' && (
          <p className="hp-banner hp-banner-error" role="alert">
            <AlertIcon className="hp-banner-icon" />
            <span>{t(failure.key)}</span>
          </p>
        )}
        {failure?.kind === 'limit' ? <BudgetLimitNotice {...failure} /> : full && <BudgetLimitNotice limit="budgetLines" cap={limit} nextPlan={nextPlanOf(me?.plan?.current ?? 'starter')} canUpgrade />}
        {groups.map((g) => (
          <fieldset key={g.key} className="hp-budget-suggest" data-testid={`budget-suggest-${g.key}`}>
            <legend>{g.title}</legend>
            {g.rows.map((row) => (
              <SuggestionRow key={row.key} row={row} name={suggestionName(row.suggestion, names, t)} blocked={full && !row.checked} tried={tried} onChange={(next) => patch(row.key, next)} />
            ))}
          </fieldset>
        ))}
        {sets.length > 0 && (
          <section className="hp-budget-questions" aria-label={t('hosted.budget.builder.questions')}>
            <InfoToggleHint line={t('hosted.budget.builder.questionsHelp')} label={t('hosted.budget.builder.questionsInfo')}>
              <h3>{t('hosted.budget.builder.questions')}</h3>
            </InfoToggleHint>
            {sets.map((set) => (
              <QuestionSet
                key={set.key}
                set={set}
                on={open.has(set.key)}
                full={full}
                tried={tried}
                answers={answers}
                currency={profile.defaultCurrency}
                onToggle={() => {
                  const on = !open.has(set.key);
                  trackBudget('budget_question_set_toggled', { set: set.key, on });
                  setOpen(new Set(on ? [...open, set.key] : [...open].filter((k) => k !== set.key)));
                }}
                onAnswer={(key, answer) => setAnswers((now) => ({ ...now, [key]: answer }))}
              />
            ))}
          </section>
        )}
      </form>
    </Drawer>
  );
}

const badAmount = (typed: string, currency: Currency) => {
  const amount = amountOf(typed, currency);
  return amount === null || isZero(amount);
};

function SuggestionRow({ row, name, blocked, tried, onChange }: { row: BuilderRow; name: string; blocked: boolean; tried: boolean; onChange: (next: Partial<BuilderRow>) => void }) {
  const { t } = useLanguage();
  const id = useId();
  const { suggestion: s } = row;
  const invalid = tried && row.checked && badAmount(row.typed, s.currency);
  return (
    <div className="hp-budget-suggest-row" data-off={!row.checked || undefined} data-testid="budget-suggestion">
      <label className="hp-check-row" htmlFor={id}>
        <input id={id} type="checkbox" checked={row.checked} disabled={blocked} onChange={(e) => onChange({ checked: e.target.checked })} />
        <span>
          <span dir="auto">{name}</span>
          {s.source === 'FROM_AGREEMENT' && (
            <span className="hp-budget-source" role="img" aria-label={t('hosted.budget.builder.fromAgreement')} title={t('hosted.budget.builder.fromAgreement')}>
              <SuggestedGlyph size={16} />
            </span>
          )}
          <Cadence suggestion={s} />
        </span>
      </label>
      <AmountBox label={t('hosted.budget.builder.amountOf', { name })} currency={s.currency} typed={row.typed} invalid={invalid} disabled={!row.checked} onChange={(typed) => onChange({ typed })} />
      <span className="hp-budget-per">{s.cadence === 'monthly' ? t('hosted.budget.builder.perMonth') : ''}</span>
    </div>
  );
}

/** "Every 2 months", or the one month a yearly cost falls in. */
function Cadence({ suggestion: s }: { suggestion: BudgetSuggestion }) {
  const { language } = useLanguage();
  const tp = useTp();
  if (s.cadence === 'monthly') return null;
  const months = Object.keys(s.amounts).sort();
  return <small className="hp-muted">{s.cadence === 'yearly' || months.length === 1 ? monthName(months[0]!, language, 'long', false) : tp('hosted.budget.builder.everyMonths', s.intervalMonths)}</small>;
}

function AmountBox({ label, currency, typed, invalid, disabled, placeholder, onChange }: { label: string; currency: Currency; typed: string; invalid: boolean; disabled?: boolean; placeholder?: string; onChange: (typed: string) => void }) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <span className="hp-budget-box" data-invalid={invalid || undefined}>
      <span className="hp-budget-box-currency" aria-hidden="true">{currency}</span>
      <input id={id} className="input" inputMode="decimal" dir="ltr" value={typed} placeholder={placeholder} disabled={disabled} aria-label={`${label} (${currency})`} aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-error` : undefined} onChange={(e) => onChange(e.target.value)} />
      {invalid && <span id={`${id}-error`} className="hp-field-error">{t('hosted.budget.errors.amount')}</span>}
    </span>
  );
}

/** One set: a switch that shows its questions. Off keeps what was answered (it still counts) and hides the rest. */
function QuestionSet({ set, on, full, tried, answers, currency, onToggle, onAnswer }: { set: BudgetQuestionSet; on: boolean; full: boolean; tried: boolean; answers: Record<string, Answer>; currency: Currency; onToggle: () => void; onAnswer: (key: string, answer: Answer) => void }) {
  const profile = useOptionalProfile();
  const { t } = useLanguage();
  const hasAnswer = (key: string) => (answers[key]?.typed.trim() ?? '') !== '';
  const shown = set.questions.filter((q) => on || hasAnswer(q.key));
  return (
    <div className="hp-budget-set" data-testid="budget-question-set" data-set={set.key}>
      <RowSwitch label={set.name} on={on} onToggle={onToggle} />
      {shown.map((q) => {
        const answer = answers[q.key] ?? { typed: '', currency };
        const blocked = full && !hasAnswer(q.key);
        return (
          <div key={q.key} className="hp-budget-question" data-testid="budget-question">
            <span dir="auto">{q.name}</span>
            <AmountBox label={q.name} currency={answer.currency} typed={answer.typed} disabled={blocked} placeholder={t('hosted.budget.builder.howMuch')} invalid={tried && hasAnswer(q.key) && badAmount(answer.typed, answer.currency)} onChange={(typed) => onAnswer(q.key, { ...answer, typed })} />
            <select className="input hp-budget-currency" aria-label={t('hosted.budget.builder.currencyOf', { name: q.name })} value={answer.currency} disabled={blocked} onChange={(e) => onAnswer(q.key, { ...answer, currency: e.target.value as Currency })}>
              {offeredCurrencies(profile, answer.currency).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        );
      })}
    </div>
  );
}
