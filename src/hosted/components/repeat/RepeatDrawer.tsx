import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason, type IssuedDocument } from '../../api/client';
import { trackRepeat } from '../../analytics/repeatAnalytics';
import { Drawer } from '../Drawer';
import { useToast } from '../Toast';
import { blankForm, endOf, formError, formOf, type RepeatForm, type RepeatSchedule } from '../../data/repeatRules';
import { useRepeatMutations } from '../../data/repeatQueries';
import { formatDay } from '../../format/dates';
import { RepeatFields } from './RepeatFields';
import { RepeatSummary } from './RepeatSummary';

/**
 * MUT-2219 (W2 A + C): set a document to repeat, or change a schedule. Every 1, 2 or 12 months, on day 1 to 28 or the
 * last, from a first date, ending never, after N times or on a date. One summary line before saving. A schedule only
 * proposes (each date shows in To issue); nothing is issued by it.
 */
export function RepeatDrawer({ profileId, today, source, schedule, onClose }: { profileId: string; today: string; source: IssuedDocument | null; schedule: RepeatSchedule | null; onClose: () => void }) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const mutations = useRepeatMutations(profileId);
  const [form, setForm] = useState<RepeatForm>(() => (schedule ? formOf(schedule) : blankForm(today)));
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
        <RepeatFields form={form} today={today} fixedFirst={schedule !== null} tried={tried} error={error} onChange={set} />
        <RepeatSummary form={form} />
      </form>
    </Drawer>
  );
}
