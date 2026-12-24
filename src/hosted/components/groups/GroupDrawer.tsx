import { useId, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, apiErrorBound, apiErrorReason, type CreateExpenseGroupRequest, type Expense, type ExpenseGroup, type UpdateExpenseGroupRequest } from '../../api/client';
import { useAttemptKey } from '../../data/attemptKey';
import { maxEndOn, offeredByDay, offeredTotals, runSequential } from '../../data/expenseGroups';
import { groupsKey, loadAllExpenses, sendMark, useCreateGroup, useUpdateGroup } from '../../data/expenseGroupQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { Drawer } from '../Drawer';
import { DateInput } from '../../../components/ui/DateInput';

/**
 * New event / Edit event (MUT-268 9A, 10A; MUT-2472, ux.md §5 and §10): Name, From (today by default), To (optional: empty
 * means still going, capped at From + 365). A new event's Next looks at the range: expenses dated in it open the Offered
 * step (all ticked, by day, the button counts them); none, and it is created at once. Unticked ones are written as
 * left-out marks right after the create, one call each (ADR-095: no batch). Delete lives on the page's ⋯ menu, with Undo.
 */

type Field = 'name' | 'startOn' | 'endOn' | 'form';
type Errors = Partial<Record<Field, string>>;

interface Values {
  name: string;
  startOn: string;
  endOn: string;
}

function valuesOf(group: ExpenseGroup | undefined, today: string): Values {
  if (!group) return { name: '', startOn: today, endOn: '' };
  return { name: group.name, startOn: group.startOn, endOn: group.endOn ?? '' };
}

export interface GroupDrawerProps {
  profileId: string;
  /** The profile's today, `YYYY-MM-DD`: the default From. */
  today: string;
  /** Present when editing. */
  group?: ExpenseGroup;
  onClose: () => void;
  onCreated?: (group: ExpenseGroup) => void;
  onSaved?: (group: ExpenseGroup) => void;
}

export function GroupDrawer({ profileId, today, group, onClose, onCreated, onSaved }: GroupDrawerProps) {
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const ids = useId();
  const attempt = useAttemptKey();
  const create = useCreateGroup(profileId);
  const update = useUpdateGroup(profileId);
  const [values, setValues] = useState<Values>(() => valuesOf(group, today));
  const [errors, setErrors] = useState<Errors>({});
  const [step, setStep] = useState<'dates' | 'offered'>('dates');
  const [offered, setOffered] = useState<Expense[]>([]);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [looking, setLooking] = useState(false);

  // A newer version arrived (after a 409, eng E11): refill from it, keeping the conflict note.
  const [seenVersion, setSeenVersion] = useState(group?.version);
  if (group && group.version !== seenVersion) {
    setSeenVersion(group.version);
    setValues(valuesOf(group, today));
  }

  const editing = Boolean(group);
  const lastEnd = values.startOn ? maxEndOn(values.startOn) : undefined;
  const set = (change: Partial<Values>) => setValues((current) => ({ ...current, ...change }));
  const e = (key: string, vars?: Record<string, string | number>) => t(`hosted.groups.drawer.errors.${key}`, vars);

  function check(): Errors {
    const found: Errors = {};
    if (!values.name.trim()) found.name = e('nameRequired');
    if (!values.startOn) found.startOn = e('startRequired');
    if (values.endOn && values.endOn < values.startOn) found.endOn = e('endBeforeStart');
    else if (values.endOn && lastEnd && values.endOn > lastEnd) found.endOn = e('tooLong', { date: formatDay(lastEnd, language) });
    return found;
  }

  function apiErrors(error: unknown): Errors {
    if (!(error instanceof ApiError)) return { form: e('network') };
    if (error.code === 'CONFLICT') return { form: e('conflict') };
    if (error.code === 'NOT_FOUND') return { form: e('notFound') };
    if (error.code === 'NETWORK' || error.status >= 500) return { form: e('network') };
    const field = (error.details as { field?: unknown } | null)?.field;
    const at: Field = field === 'startOn' || field === 'endOn' ? field : 'endOn';
    switch (apiErrorReason(error)) {
      case 'NAME_REQUIRED':
        return { name: e('nameRequired') };
      case 'END_BEFORE_START':
        return { endOn: e('endBeforeStart') };
      case 'GROUP_RANGE_TOO_LONG':
        return { endOn: e('tooLong', { date: lastEnd ? formatDay(lastEnd, language) : '' }) };
      case 'DATE_INVALID':
        return { [at]: e(apiErrorBound(error) === 'future' ? 'dateTooFar' : 'dateTooOld') };
      case 'GROUP_LIMIT':
        return { form: e('limit') };
      default:
        return { form: e('invalid') };
    }
  }

  async function save(skip: Set<string>) {
    const name = values.name.trim();
    const endOn = values.endOn || null;
    try {
      if (group) {
        // Notes stay as they are: the drawer no longer asks for them (MUT-2472)
        const body: UpdateExpenseGroupRequest = { name, startOn: values.startOn, endOn, notes: group.notes ?? null };
        onSaved?.(await update.mutateAsync({ groupId: group.id, body, version: group.version }));
      } else {
        const body: CreateExpenseGroupRequest = { name, startOn: values.startOn, ...(endOn ? { endOn } : {}) };
        const created = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
        attempt.succeeded();
        // Unticked expenses become left-out marks, in the order shown (ADR-095 d3)
        if (skip.size > 0) {
          await runSequential(offered.filter((row) => skip.has(row.id)), (row) => sendMark(profileId, created.id, row.id, 'leaveOut'));
          await queryClient.invalidateQueries({ queryKey: groupsKey(profileId) });
        }
        onCreated?.(created);
      }
    } catch (error) {
      // A refusal ends the attempt (TD-163): the same body sent again must not replay the cached 422.
      if (error instanceof ApiError && error.status === 422) attempt.succeeded();
      if (group && error instanceof ApiError && error.code === 'CONFLICT') void queryClient.invalidateQueries({ queryKey: groupsKey(profileId, 'group', group.id) });
      setErrors(apiErrors(error));
      setStep('dates');
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (step === 'offered') {
      await save(unticked);
      return;
    }
    const found = check();
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (group) {
      await save(new Set());
      return;
    }
    // Next: only a range that already has expenses opens the Offered step
    setLooking(true);
    try {
      const rows = await loadAllExpenses(profileId, { from: values.startOn, to: values.endOn || (lastEnd ?? values.startOn) });
      if (rows.length === 0) {
        await save(new Set());
      } else {
        setOffered(rows);
        setUnticked(new Set());
        setStep('offered');
      }
    } catch (error) {
      setErrors(apiErrors(error));
    } finally {
      setLooking(false);
    }
  }

  const busy = create.isPending || update.isPending || looking;
  const ticked = offered.filter((row) => !unticked.has(row.id));
  const toggle = (id: string) =>
    setUnticked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const fieldError = (field: Field) =>
    errors[field] && (
      <p className="form-error" id={`${ids}-${field}-error`}>
        {errors[field]}
      </p>
    );
  const describedBy = (field: Field, hint?: string) => [errors[field] && `${ids}-${field}-error`, hint].filter(Boolean).join(' ') || undefined;

  const offering = step === 'offered';
  const primary = editing ? t(busy ? 'common.saving' : 'common.save') : offering ? t(ticked.length === 0 ? 'hosted.groups.drawer.createOnly' : 'hosted.groups.drawer.addN', { n: ticked.length }) : t(busy ? 'hosted.groups.drawer.creating' : 'hosted.groups.drawer.create');

  return (
    <Drawer
      title={t(editing ? 'hosted.groups.drawer.editTitle' : 'hosted.groups.drawer.newTitle')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={offering ? () => setStep('dates') : onClose}>
            {offering ? t('hosted.groups.drawer.back') : t('common.cancel')}
          </Button>
          <Button type="submit" form={`${ids}-form`} disabled={busy}>
            {primary}
          </Button>
        </div>
      }
    >
      <form id={`${ids}-form`} className="hp-group-form" onSubmit={(event) => void submit(event)} noValidate>
        {errors.form && (
          <div className="hp-banner hp-banner-error" role="alert">
            {errors.form}
          </div>
        )}
        {offering ? (
          <Offered rows={offered} unticked={unticked} onToggle={toggle} />
        ) : (
          <>
            <div className="form-group">
              <label className="form-label" htmlFor={`${ids}-name`}>
                {t('hosted.groups.drawer.name')}
              </label>
              <input
                id={`${ids}-name`}
                className="input"
                value={values.name}
                maxLength={120}
                placeholder={t('hosted.groups.drawer.namePlaceholder')}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={describedBy('name')}
                onChange={(event) => set({ name: event.target.value })}
              />
              {fieldError('name')}
            </div>
            <div className="hp-group-dates">
              <div className="form-group">
                <label className="form-label" htmlFor={`${ids}-from`}>
                  {t('hosted.groups.drawer.from')}
                </label>
                <DateInput
                  id={`${ids}-from`}
                  className="input"
                  value={values.startOn}
                  aria-invalid={Boolean(errors.startOn)}
                  aria-describedby={describedBy('startOn')}
                  onChange={(event) => set({ startOn: event.target.value })}
                />
                {fieldError('startOn')}
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor={`${ids}-to`}>
                  {t('hosted.groups.drawer.to')}
                </label>
                <DateInput
                  id={`${ids}-to`}
                  className="input"
                  value={values.endOn}
                  min={values.startOn}
                  max={lastEnd}
                  aria-invalid={Boolean(errors.endOn)}
                  aria-describedby={describedBy('endOn')}
                  onChange={(event) => set({ endOn: event.target.value })}
                />
                {fieldError('endOn')}
              </div>
            </div>
          </>
        )}
      </form>
    </Drawer>
  );
}

/** The Offered step: what the range already holds, by day, all ticked; a tick off becomes a left-out mark (ux.md §5). */
function Offered({ rows, unticked, onToggle }: { rows: Expense[]; unticked: Set<string>; onToggle: (id: string) => void }) {
  const { t, language } = useLanguage();
  const ticked = rows.filter((row) => !unticked.has(row.id));
  return (
    <div className="hp-offered">
      <p className="hp-offered-count" aria-live="polite">
        {t('hosted.groups.drawer.offered', { count: ticked.length })}
        {offeredTotals(ticked).map((c) => (
          <span key={c.currency}>
            {' · '}
            <DecimalAmount value={c.total} currency={c.currency} />
          </span>
        ))}
      </p>
      {offeredByDay(rows).map(({ day, rows: list }) => (
        <section key={day} aria-label={formatDay(day, language)}>
          <h3 className="hp-section-title">{formatDay(day, language)}</h3>
          <ul className="hp-offered-list">
            {list.map((row) => (
              <li key={row.id}>
                <label className="hp-check-row">
                  <input type="checkbox" checked={!unticked.has(row.id)} onChange={() => onToggle(row.id)} />
                  <span className="hp-offered-title">{row.title || t('hosted.groups.detail.untitled')}</span>
                  <DecimalAmount value={row.amount} currency={row.currency} />
                </label>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
