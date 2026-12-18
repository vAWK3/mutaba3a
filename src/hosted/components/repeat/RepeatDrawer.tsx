import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input, Select } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason, type IssuedDocument } from '../../api/client';
import { trackRepeat } from '../../analytics/repeatAnalytics';
import { Drawer } from '../Drawer';
import { useToast } from '../Toast';
import { endOf, firstDateFor, formError, formOf, LAST_DAY, MAX_BILLING_DAY, SERVER_INTERVALS, type RepeatForm, type RepeatSchedule } from '../../data/repeatRules';
import { useRepeatMutations } from '../../data/repeatQueries';
import { formatDay } from '../../format/dates';
import { RepeatSummary } from './RepeatSummary';

const DAYS: readonly number[] = [...Array.from({ length: MAX_BILLING_DAY }, (_, i) => i + 1), LAST_DAY];

/**
 * MUT-2219 (W2 A + C): set a document to repeat, or change a schedule. Every 1, 2 or 12 months, on day 1 to 28 or the
 * last, from a first date, ending never, after N times or on a date. One summary line before saving. A schedule only
 * proposes (each date shows in To issue); nothing is issued by it.
 */
export function RepeatDrawer({ profileId, today, source, schedule, onClose }: { profileId: string; today: string; source: IssuedDocument | null; schedule: RepeatSchedule | null; onClose: () => void }) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const mutations = useRepeatMutations(profileId);
  const [form, setForm] = useState<RepeatForm>(() => (schedule ? formOf(schedule) : { interval: 1, day: 1, firstDate: firstDateFor(1, today), endKind: 'none', count: '', endDate: '' }));
  const [tried, setTried] = useState(false);
  const error = schedule ? (endOf(form) ? null : 'end') : formError(form, today);
  const pending = mutations.create.isPending || mutations.change.isPending;
  const set = (patch: Partial<RepeatForm>) => setForm({ ...form, ...patch });
  const failed = (e: unknown) => toast(e instanceof ApiError && apiErrorReason(e) === 'VERSION_MISMATCH' ? t('hosted.repeat.changedMeanwhile') : t('hosted.repeat.notSaved'));
  const submit = () => {
    setTried(true);
    const end = endOf(form);
    if (error || !end || pending) return;
    if (schedule) {
      const change = form.interval !== schedule.interval ? 'interval' : form.day !== schedule.day ? 'day' : 'end';
      mutations.change.mutate(
        { schedule, body: { interval: form.interval, day: form.day, end } },
        {
          onSuccess: () => {
            trackRepeat('document_repeat_changed', { change });
            onClose();
          },
          onError: failed,
        },
      );
      return;
    }
    if (!source) return;
    mutations.create.mutate(
      { fromDocumentId: source.id, interval: form.interval, day: form.day, firstDate: form.firstDate, end },
      {
        onSuccess: (made) => {
          trackRepeat('document_repeat_set', { interval: form.interval, from: 'document', end: end.kind });
          toast(t('hosted.repeat.toastSet', { every: t(`hosted.repeat.every.${made.interval}`), next: made.next ? formatDay(made.next, language) : '' }));
          onClose();
        },
        onError: failed,
      },
    );
  };
  return (
    <Drawer
      title={schedule ? t('hosted.repeat.edit') : t('hosted.repeat.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <Button variant="primary" isLoading={pending} onClick={submit} data-testid="repeat-save">
          {t('hosted.repeat.save')}
        </Button>
      }
    >
      <form className="hp-repeat-form" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Select label={t('hosted.repeat.everyLabel')} id="hp-repeat-interval" value={String(form.interval)} onChange={(e) => set({ interval: SERVER_INTERVALS.find((n) => String(n) === e.target.value) ?? 1 })}>
          {SERVER_INTERVALS.map((n) => (
            <option key={n} value={n}>
              {t(`hosted.repeat.every.${n}`)}
            </option>
          ))}
        </Select>
        <Select label={t('hosted.repeat.onDay')} id="hp-repeat-day" value={String(form.day)} onChange={(e) => { const day = DAYS.find((n) => String(n) === e.target.value) ?? 1; set(schedule ? { day } : { day, firstDate: firstDateFor(day, today) }); }}>
          {DAYS.filter((d) => d !== LAST_DAY).map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
          <option value={LAST_DAY}>{t('hosted.repeat.lastDay')}</option>
        </Select>
        {!schedule && <Input label={t('hosted.repeat.first')} id="hp-repeat-first" type="date" value={form.firstDate} min={today} onChange={(e) => set({ firstDate: e.target.value })} error={tried && error === 'first' ? t('hosted.repeat.firstInvalid') : undefined} />}
        <Select label={t('hosted.repeat.ends')} id="hp-repeat-end" value={form.endKind} onChange={(e) => set({ endKind: e.target.value as RepeatForm['endKind'] })}>
          <option value="none">{t('hosted.repeat.never')}</option>
          <option value="count">{t('hosted.repeat.afterN')}</option>
          <option value="date">{t('hosted.repeat.onDate')}</option>
        </Select>
        {form.endKind === 'count' && <Input label={t('hosted.repeat.times')} id="hp-repeat-count" value={form.count} dir="ltr" inputMode="numeric" maxLength={3} onChange={(e) => set({ count: e.target.value.replace(/\D/g, '') })} error={tried && error === 'end' ? t('hosted.repeat.endInvalid') : undefined} />}
        {form.endKind === 'date' && <Input label={t('hosted.repeat.onDate')} id="hp-repeat-end-date" type="date" value={form.endDate} min={form.firstDate} onChange={(e) => set({ endDate: e.target.value })} error={tried && error === 'end' ? t('hosted.repeat.endInvalid') : undefined} />}
        <RepeatSummary form={form} />
      </form>
    </Drawer>
  );
}
