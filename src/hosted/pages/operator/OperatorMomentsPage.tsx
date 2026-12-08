import { useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { getLocale, useLanguage, useT } from '../../../lib/i18n/core';
import { api, type OperatorMoment, type OperatorMomentPerson, type OperatorMomentStats, type OperatorMoments } from '../../api/client';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { RowButton, RowGroup, RowSwitch } from '../../components/YouRows';
import { OPERATOR_MOMENTS_KEY, useOperatorMomentPerson, useOperatorMoments } from '../../data/operatorMomentsQueries';
import { formatInstant } from '../../format/dates';
import { StepUpFailureBanner, useOperatorRun } from '../../operator/OperatorStepUp';

/**
 * MUT-1232 (epic MUT-1222, ADR-444): Operator › Moments. One row per catalog moment: its switch (on acts at once, in the
 * row, through the operator step-up; the arbiter honours it within the 60-second switch cache), then shown, the answers by
 * answer, the goal rate and the holdout's goal rate over the last 30 or 90 days. A rate over fewer people than the server's
 * `minPeople` reads "Under 5", not a percentage. Required and consent moments show a locked switch. House recipes only
 * (list rows, `<small>` meta, numbers in <bdi>); internal ids are the names, as in the catalog.
 */
type Days = '30' | '90';
const SKELETON_ROWS = 6;
const LOCKED_CLASSES: ReadonlySet<string> = new Set(['required', 'consent']);

export function OperatorMomentsPage() {
  const t = useT();
  const query = useOperatorMoments();
  const [days, setDays] = useState<Days>('30');
  return (
    <div className="hp-operator-moments">
      <div className="hp-operator-usage-bar">
        <SegmentedControl
          value={days}
          onChange={(next) => setDays(next as Days)}
          ariaLabel={t('hosted.operator.moments.windowLabel')}
          options={[
            { value: '30', label: t('hosted.operator.moments.days30') },
            { value: '90', label: t('hosted.operator.moments.days90') },
          ]}
        />
        {query.data && <p className="hp-operator-moments-holdout">{t('hosted.operator.moments.holdout', { pct: query.data.holdoutPct })}</p>}
      </div>
      <QueryView queries={[query]} data={query.data} isEmpty={(d) => d.moments.length === 0} loading={<Skeleton rows={SKELETON_ROWS} />} empty={<Empty title={t('hosted.operator.moments.empty')} />}>
        {(data) => (
          <RowGroup label={t('hosted.operator.moments.listLabel')}>
            {data.moments.map((moment) => (
              <MomentRow key={moment.id} moment={moment} stats={days === '30' ? moment.stats.days30 : moment.stats.days90} minPeople={data.minPeople} stepUpUntil={data.stepUpUntil} />
            ))}
          </RowGroup>
        )}
      </QueryView>
      <PersonLookup />
    </div>
  );
}

/**
 * MUT-1230: one person's learned values, read-only: the exact address, then rhythm, multiplier, best push hour and when it
 * was last computed. Nothing else about the person.
 */
function PersonLookup() {
  const t = useT();
  const { language } = useLanguage();
  const [draft, setDraft] = useState('');
  const [email, setEmail] = useState<string | null>(null);
  const query = useOperatorMomentPerson(email);
  function submit(event: FormEvent) {
    event.preventDefault();
    const next = draft.trim();
    setEmail(next === '' ? null : next);
  }
  const number = new Intl.NumberFormat(getLocale(language), { maximumFractionDigits: 2 });
  const learned: OperatorMomentPerson['learned'] | undefined = query.data?.learned;
  return (
    <div className="hp-operator-person" data-person-lookup>
      <form className="hp-operator-search" role="search" onSubmit={submit}>
        <Input label={t('hosted.operator.moments.person.emailLabel')} type="search" dir="auto" autoCapitalize="none" autoComplete="off" spellCheck={false} value={draft} onChange={(event) => setDraft(event.target.value)} />
        <Button type="submit" variant="secondary">
          {t('hosted.operator.moments.person.find')}
        </Button>
      </form>
      {email !== null && (
        <QueryView queries={[query]} data={query.data} isEmpty={(d) => d.account === null} loading={<Skeleton rows={4} />} empty={<Empty title={t('hosted.operator.moments.person.none')} />}>
          {(data) => (
            <RowGroup label={data.account?.email}>
              <PersonRow label={t('hosted.operator.moments.person.rhythm')} value={learned ? t(`hosted.operator.moments.person.rhythmValue.${learned.rhythm}`) : null} />
              <PersonRow label={t('hosted.operator.moments.person.multiplier')} value={learned ? number.format(learned.multiplier) : null} />
              <PersonRow label={t('hosted.operator.moments.person.pushHour')} value={learned?.pushHour != null ? `${String(learned.pushHour).padStart(2, '0')}:00` : null} />
              <PersonRow label={t('hosted.operator.moments.person.computedAt')} value={learned ? formatInstant(learned.computedAt, language) : null} />
              {!data.learning && <PersonRow label={t('hosted.operator.moments.person.notApplied')} value={null} />}
            </RowGroup>
          )}
        </QueryView>
      )}
    </div>
  );
}

/** A read-only line: the name, and its value (a dash when there is none). */
function PersonRow({ label, value }: { label: string; value: string | null }) {
  return <RowButton label={label} tail={value === null ? undefined : <bdi className="hp-operator-person-value">{value}</bdi>} onClick={() => undefined} inert />;
}

function MomentRow({ moment, stats, minPeople, stepUpUntil }: { moment: OperatorMoment; stats: OperatorMomentStats; minPeople: number; stepUpUntil: string | null }) {
  const t = useT();
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  const run = useOperatorRun(stepUpUntil);
  const percent = new Intl.NumberFormat(getLocale(language), { style: 'percent', maximumFractionDigits: 0 });
  const rate = (value: number | null, people: number) => (value !== null ? percent.format(value) : people > 0 ? t('hosted.operator.moments.fewPeople', { count: minPeople }) : '–');
  const answers = Object.entries(stats.answered).map(([answer, count]) => ({ answer, count }));

  async function toggle() {
    const next = !moment.enabled;
    try {
      const result = await run.run(() => api.setOperatorMoment(moment.id, next));
      if (!result) return;
      queryClient.setQueryData<OperatorMoments>(OPERATOR_MOMENTS_KEY, (old) => (old ? { ...old, moments: old.moments.map((m) => (m.id === moment.id ? { ...m, enabled: result.enabled, updatedAt: result.updatedAt, updatedBy: result.updatedBy } : m)) } : old));
    } catch {
      run.setFailure('failed');
    }
  }

  const meta = [t(`hosted.operator.moments.class.${moment.class}`), moment.surfaces.map((s) => t(`hosted.operator.moments.surface.${s}`)).join(' · '), moment.group].filter(Boolean).join(' · ');
  const sub = (
    <>
      <span className="hp-operator-moment-line">{meta}</span>
      <span className="hp-operator-moment-line">
        {t('hosted.operator.moments.shown')} <bdi>{stats.shown}</bdi>
        {answers.map(({ answer, count }) => (
          <span key={answer}>
            {' · '}
            {answerText(t, answer)} <bdi>{count}</bdi>
          </span>
        ))}
      </span>
      <span className="hp-operator-moment-line">
        {t('hosted.operator.moments.goal')} <bdi>{rate(stats.goalRate, stats.people)}</bdi>
        {moment.goal?.comparable && (
          <>
            {' · '}
            {t('hosted.operator.moments.holdoutGoal')} <bdi>{rate(stats.holdoutGoalRate, stats.holdoutPeople)}</bdi>
          </>
        )}
      </span>
      {!moment.enabled && moment.updatedAt && <span className="hp-operator-moment-line">{t('hosted.operator.moments.offSince', { date: formatInstant(moment.updatedAt, language) })}</span>}
    </>
  );
  return (
    <div data-moment={moment.id} data-enabled={moment.enabled}>
      <RowSwitch label={moment.id} sub={sub} on={moment.enabled} busy={run.busy} inert={LOCKED_CLASSES.has(moment.class)} onToggle={() => void toggle()} />
      {run.failure && <StepUpFailureBanner failure={run.failure} error={run.failureError} />}
    </div>
  );
}

const KNOWN_ANSWERS: ReadonlySet<string> = new Set(['accept', 'stop', 'later', 'ignored', 'fewer_like_this', 'undo', 'none']);
function answerText(t: ReturnType<typeof useT>, answer: string): ReactNode {
  return KNOWN_ANSWERS.has(answer) ? t(`hosted.operator.moments.answer.${answer}`) : <bdi>{answer}</bdi>;
}
