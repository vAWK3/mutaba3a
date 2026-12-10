import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import type { ClientNumbering } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useClientNumbering, useSetClientNumbering } from '../../data/clientIdentityQueries';
import { useOnline } from '../../data/useOnline';
import { RANGE_ORDER, RANGES_KEPT_KEY, rangesAreDefault } from './clientIdentityRules';

/**
 * MUT-1412 (epic MUT-1400, MUT-1407's routes): the accountant's default client-number ranges. The first time the desk opens
 * with the defaults in force it shows one row above the table with the ranges and two choices: Edit (the ranges drawer) and
 * Keep (saves the defaults). The server does not say whether the ranges were saved, so "Keep" is also remembered in this
 * browser. No numbers are assigned until then, and never by this row.
 */
const readKept = (): boolean => {
  try {
    return localStorage.getItem(RANGES_KEPT_KEY) === '1';
  } catch {
    return false;
  }
};

export function ClientNumbersRow({ onEdit }: { onEdit: () => void }) {
  const { t } = useLanguage();
  const numbering = useClientNumbering();
  const save = useSetClientNumbering();
  const [kept, setKept] = useState(readKept);
  const data = numbering.data;
  if (!data || kept || !rangesAreDefault(data)) return null;
  const keep = () =>
    save.mutate(
      { ranges: data.ranges },
      {
        onSuccess: () => {
          try {
            localStorage.setItem(RANGES_KEPT_KEY, '1');
          } catch {
            /* a convenience only */
          }
          setKept(true);
        },
      },
    );
  return (
    <div className="hp-card hp-client-numbers-row" role="region" aria-label={t('hosted.desk.identity.ranges.title')} data-testid="client-numbers-row">
      <span>{t('hosted.desk.identity.ranges.line', Object.fromEntries(RANGE_ORDER.map((key) => [key, String(data.ranges[key].start)])))}</span>
      <span className="hp-business-actions">
        <Button type="button" variant="secondary" size="sm" onClick={onEdit}>
          {t('hosted.client.business.edit')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={keep} disabled={save.isPending} data-testid="client-numbers-keep">
          {t('hosted.desk.identity.ranges.keep')}
        </Button>
      </span>
    </div>
  );
}

export function NumberRangesDrawer({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  const numbering = useClientNumbering();
  return (
    <Drawer title={t('hosted.desk.identity.ranges.title')} onClose={onClose} closeLabel={t('common.close')}>
      <QueryView queries={[numbering]} data={numbering.data} loading={<Skeleton rows={4} />}>
        {(data) => <RangesForm numbering={data} onClose={onClose} />}
      </QueryView>
    </Drawer>
  );
}

/** A range bound is a count, not an amount; anything but digits is NaN and refused below. */
// eslint-disable-next-line no-restricted-syntax
const parseBound = (value: string): number => (/^\d{1,6}$/.test(value.trim()) ? Number.parseInt(value, 10) : Number.NaN);

type Draft = Record<(typeof RANGE_ORDER)[number], { start: string; end: string }>;

function RangesForm({ numbering, onClose }: { numbering: ClientNumbering; onClose: () => void }) {
  const { t } = useLanguage();
  const online = useOnline();
  const save = useSetClientNumbering();
  const [draft, setDraft] = useState<Draft>(() => Object.fromEntries(RANGE_ORDER.map((key) => [key, { start: String(numbering.ranges[key].start), end: String(numbering.ranges[key].end) }])) as Draft);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (key: keyof Draft, part: 'start' | 'end', value: string) => setDraft({ ...draft, [key]: { ...draft[key], [part]: value } });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const ranges = {} as Record<string, { start: number; end: number }>;
    for (const key of RANGE_ORDER) {
      const start = parseBound(draft[key].start);
      const end = parseBound(draft[key].end);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > 999_999) return setProblem(t('hosted.desk.identity.ranges.invalid'));
      ranges[key] = { start, end };
    }
    setProblem(null);
    save.mutate(
      { ranges: ranges as ClientNumbering['ranges'] },
      {
        onSuccess: () => {
          try {
            localStorage.setItem(RANGES_KEPT_KEY, '1');
          } catch {
            /* a convenience only */
          }
          onClose();
        },
        onError: () => setProblem(t('hosted.desk.identity.ranges.invalid')),
      },
    );
  };

  return (
    <form className="hp-client-ranges" onSubmit={submit} noValidate>
      {RANGE_ORDER.map((key) => (
        <div className="hp-client-range" key={key}>
          <span>{t(`hosted.taxIdentity.types.${key}`)}</span>
          <Input aria-label={`${t(`hosted.taxIdentity.types.${key}`)} ${t('hosted.desk.identity.ranges.from')}`} value={draft[key].start} dir="ltr" inputMode="numeric" maxLength={6} onChange={(e) => set(key, 'start', e.target.value)} />
          <Input aria-label={`${t(`hosted.taxIdentity.types.${key}`)} ${t('hosted.desk.identity.ranges.to')}`} value={draft[key].end} dir="ltr" inputMode="numeric" maxLength={6} onChange={(e) => set(key, 'end', e.target.value)} />
        </div>
      ))}
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
      <div className="hp-business-actions">
        <Button type="submit" disabled={!online || save.isPending}>
          {save.isPending ? t('common.saving') : t('common.save')}
        </Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
