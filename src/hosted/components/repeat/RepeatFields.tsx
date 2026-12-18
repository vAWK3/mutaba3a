import { Input, Select } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { firstDateFor, LAST_DAY, MAX_BILLING_DAY, SERVER_INTERVALS, type RepeatForm } from '../../data/repeatRules';

const DAYS: readonly number[] = [...Array.from({ length: MAX_BILLING_DAY }, (_, i) => i + 1), LAST_DAY];

/**
 * MUT-2219: the repeat's fields (every, on day, first date, ends), shared by the Repeat drawer and the Repeat row inside
 * the issue drawer. `fixedFirst`: a schedule being edited keeps its first date.
 */
export function RepeatFields({ form, today, fixedFirst, tried, error, onChange }: { form: RepeatForm; today: string; fixedFirst: boolean; tried: boolean; error: 'first' | 'end' | null; onChange: (patch: Partial<RepeatForm>) => void }) {
  const { t } = useLanguage();
  const set = onChange;
  return (
    <>
      <Select label={t('hosted.repeat.everyLabel')} id="hp-repeat-interval" value={String(form.interval)} onChange={(e) => set({ interval: SERVER_INTERVALS.find((n) => String(n) === e.target.value) ?? 1 })}>
        {SERVER_INTERVALS.map((n) => (
          <option key={n} value={n}>
            {t(`hosted.repeat.every.${n}`)}
          </option>
        ))}
      </Select>
      <Select label={t('hosted.repeat.onDay')} id="hp-repeat-day" value={String(form.day)} onChange={(e) => { const day = DAYS.find((n) => String(n) === e.target.value) ?? 1; set(fixedFirst ? { day } : { day, firstDate: firstDateFor(day, today) }); }}>
        {DAYS.filter((d) => d !== LAST_DAY).map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
        <option value={LAST_DAY}>{t('hosted.repeat.lastDay')}</option>
      </Select>
      {!fixedFirst && <Input label={t('hosted.repeat.first')} id="hp-repeat-first" type="date" value={form.firstDate} min={today} onChange={(e) => set({ firstDate: e.target.value })} error={tried && error === 'first' ? t('hosted.repeat.firstInvalid') : undefined} />}
      <Select label={t('hosted.repeat.ends')} id="hp-repeat-end" value={form.endKind} onChange={(e) => set({ endKind: e.target.value as RepeatForm['endKind'] })}>
        <option value="none">{t('hosted.repeat.never')}</option>
        <option value="count">{t('hosted.repeat.afterN')}</option>
        <option value="date">{t('hosted.repeat.onDate')}</option>
      </Select>
      {form.endKind === 'count' && <Input label={t('hosted.repeat.times')} id="hp-repeat-count" value={form.count} dir="ltr" inputMode="numeric" maxLength={3} onChange={(e) => set({ count: e.target.value.replace(/\D/g, '') })} error={tried && error === 'end' ? t('hosted.repeat.endInvalid') : undefined} />}
      {form.endKind === 'date' && <Input label={t('hosted.repeat.onDate')} id="hp-repeat-end-date" type="date" value={form.endDate} min={form.firstDate} onChange={(e) => set({ endDate: e.target.value })} error={tried && error === 'end' ? t('hosted.repeat.endInvalid') : undefined} />}
    </>
  );
}
