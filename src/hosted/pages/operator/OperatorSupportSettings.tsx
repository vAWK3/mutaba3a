import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input, Select, Textarea } from '../../../components/ui/Input';
import { getLocale, useLanguage, useT } from '../../../lib/i18n/core';
import { Drawer } from '../../components/Drawer';
import { QueryView, Skeleton } from '../../components/QueryView';
import {
  useSaveSupportSettings,
  useSavedReplies,
  useSavedReplyWrites,
  useSupportSettings,
  type SupportSavedReply,
  type SupportSettings,
  type SupportSettingsInput,
  SUPPORT_CALL_PLANS,
} from '../../data/operatorSupportQueries';
import { callCountOf, clockToMinute, holidaysOf, minuteToClock } from '../../operator/supportSettings';
import { minorToDecimal } from '../../format/currencies';
import { parseAmountInput } from '../../../lib/utils';

const WEEK = [0, 1, 2, 3, 4, 5, 6] as const;
const REPLY_NAMES = ['team', 'first_name', 'full_name'] as const satisfies readonly SupportSettings['replyName'][];
const LOCALES = ['ar', 'en', 'he'] as const;
/** A Sunday (2026-12-06), to name each day of the week in the viewer's language. */
const A_SUNDAY = Date.UTC(2026, 11, 6);
const DAY_MS = 86_400_000;

/**
 * MUT-1385 (S1d, AC5): the desk's settings and saved replies, a drawer over the queue. Working days and hours, holidays,
 * whose name a person sees on a reply (the team by default, ADR-470 d10), and the hourly cost for the support numbers.
 * The retention and time zone are kept as they are. Saved replies: a title and the text in each language staff write.
 */
export function OperatorSupportSettings({ onClose }: { onClose: () => void }) {
  const t = useT();
  const settings = useSupportSettings();
  return (
    <Drawer title={t('hosted.operator.support.settings.title')} onClose={onClose} closeLabel={t('common.close')}>
      <QueryView queries={[settings]} data={settings.data} loading={<Skeleton rows={4} />}>
        {(loaded) => <SettingsForm settings={loaded} />}
      </QueryView>
      <SavedReplies />
    </Drawer>
  );
}

function SettingsForm({ settings }: { settings: SupportSettings }) {
  const t = useT();
  const { language } = useLanguage();
  const save = useSaveSupportSettings();
  const [days, setDays] = useState<number[]>(settings.workingDays);
  const [start, setStart] = useState(minuteToClock(settings.startMinute));
  const [end, setEnd] = useState(minuteToClock(settings.endMinute));
  const [holidays, setHolidays] = useState(settings.holidays.join('\n'));
  const [replyName, setReplyName] = useState(settings.replyName);
  const [cost, setCost] = useState(minorToDecimal(settings.hourlyCostMinor, 'ILS'));
  const [allowance, setAllowance] = useState<Record<(typeof SUPPORT_CALL_PLANS)[number], string>>(() => Object.fromEntries(SUPPORT_CALL_PLANS.map((p) => [p, settings.callAllowance[p] === null ? '' : String(settings.callAllowance[p])])) as Record<(typeof SUPPORT_CALL_PLANS)[number], string>);
  const [saved, setSaved] = useState(false);
  const dayName = (day: number) => new Intl.DateTimeFormat(getLocale(language), { weekday: 'long', timeZone: 'UTC' }).format(A_SUNDAY + day * DAY_MS);

  const startMinute = clockToMinute(start);
  const endMinute = clockToMinute(end);
  const costMinor = parseAmountInput(cost, { currency: 'ILS' });
  const allowanceValid = SUPPORT_CALL_PLANS.every((p) => callCountOf(allowance[p]) !== undefined);
  const valid = allowanceValid && days.length > 0 && startMinute !== null && endMinute !== null && endMinute > startMinute && costMinor !== null && costMinor >= 0;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    const input: SupportSettingsInput = {
      timezone: settings.timezone,
      workingDays: [...days].sort((a, b) => a - b),
      startMinute: startMinute!,
      endMinute: endMinute!,
      holidays: holidaysOf(holidays),
      replyName,
      retentionMonths: settings.retentionMonths,
      screenshotRetentionMonths: settings.screenshotRetentionMonths,
      hourlyCostMinor: costMinor!,
      callAllowance: Object.fromEntries(SUPPORT_CALL_PLANS.map((p) => [p, callCountOf(allowance[p])])) as SupportSettingsInput['callAllowance'],
    };
    setSaved(false);
    save.mutate(input, { onSuccess: () => setSaved(true) });
  }

  return (
    <form className="hp-operator-support-settings" onSubmit={submit}>
      <fieldset className="hp-field">
        <legend>{t('hosted.operator.support.settings.days')}</legend>
        {WEEK.map((day) => (
          <label key={day} className="hp-check-row">
            <input type="checkbox" checked={days.includes(day)} onChange={(e) => setDays((now) => (e.target.checked ? [...now, day] : now.filter((d) => d !== day)))} />
            {dayName(day)}
          </label>
        ))}
      </fieldset>
      <div className="hp-operator-support-hours">
        <Input id={useId()} label={t('hosted.operator.support.settings.start')} type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        <Input id={useId()} label={t('hosted.operator.support.settings.end')} type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
      </div>
      <Textarea id={useId()} label={t('hosted.operator.support.settings.holidays')} dir="ltr" rows={3} value={holidays} onChange={(e) => setHolidays(e.target.value)} />
      <Select id={useId()} label={t('hosted.operator.support.settings.replyName')} value={replyName} onChange={(e) => setReplyName(e.target.value as SupportSettings['replyName'])}>
        {REPLY_NAMES.map((name) => (
          <option key={name} value={name}>
            {t(`hosted.operator.support.settings.name.${name}`)}
          </option>
        ))}
      </Select>
      <Input id={useId()} label={t('hosted.operator.support.settings.cost')} type="number" min={0} step="0.01" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
      <fieldset className="hp-field">
        <legend>{t('hosted.operator.support.settings.calls')}</legend>
        {SUPPORT_CALL_PLANS.map((plan) => (
          <Input key={plan} id={`call-allowance-${plan}`} label={t(`hosted.operator.usage.plan.${plan}`)} type="number" min={0} step={1} inputMode="numeric" placeholder={t('hosted.operator.support.settings.callsException')} value={allowance[plan]} onChange={(e) => setAllowance((now) => ({ ...now, [plan]: e.target.value }))} />
        ))}
      </fieldset>
      <div className="hp-operator-support-send">
        <Button type="submit" variant="primary" size="sm" disabled={!valid || save.isPending}>
          {t('hosted.operator.support.settings.save')}
        </Button>
        {save.isError && (
          <span className="hp-field-error" role="alert">
            {t('hosted.operator.support.notSaved')}
          </span>
        )}
        {saved && !save.isError && <span role="status">{t('hosted.operator.support.settings.saved')}</span>}
      </div>
    </form>
  );
}

function SavedReplies() {
  const t = useT();
  const replies = useSavedReplies();
  const { add, remove } = useSavedReplyWrites();
  const [title, setTitle] = useState('');
  const [bodies, setBodies] = useState<Record<(typeof LOCALES)[number], string>>({ ar: '', en: '', he: '' });
  const filled = Object.fromEntries(LOCALES.filter((l) => bodies[l].trim()).map((l) => [l, bodies[l].trim()])) as SupportSavedReply['body'];
  const canAdd = title.trim().length > 0 && Object.keys(filled).length > 0 && !add.isPending;
  const ids = { title: useId(), ar: useId(), en: useId(), he: useId() };

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canAdd) return;
    add.mutate(
      { title: title.trim(), body: filled },
      {
        onSuccess: () => {
          setTitle('');
          setBodies({ ar: '', en: '', he: '' });
        },
      },
    );
  }

  return (
    <section className="hp-operator-support-panel" aria-label={t('hosted.operator.support.savedReplies')}>
      <h3>{t('hosted.operator.support.savedReplies')}</h3>
      <QueryView queries={[replies]} data={replies.data?.replies} loading={<Skeleton rows={2} />}>
        {(list) => (
          <ul className="hp-passkey-list">
            {list.map((reply) => (
              <li key={reply.id} className="hp-passkey-row">
                <span className="hp-passkey-text">
                  <bdi className="hp-passkey-name">{reply.title}</bdi>
                  <span className="hp-option-sub">{LOCALES.filter((l) => reply.body[l]).map((l) => t(`hosted.operator.support.lang.${l}`)).join(' · ')}</span>
                </span>
                <Button type="button" variant="ghost" size="sm" aria-label={t('hosted.operator.support.removeReply', { title: reply.title })} disabled={remove.isPending} onClick={() => remove.mutate(reply.id)}>
                  {t('hosted.operator.support.remove')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
      <form className="hp-operator-support-settings" onSubmit={submit}>
        <Input id={ids.title} label={t('hosted.operator.support.replyTitle')} value={title} maxLength={120} dir="auto" onChange={(e) => setTitle(e.target.value)} />
        {/* Each language's text in its own direction (static dir: the direction test classifies every site). */}
        <Textarea id={ids.ar} label={t('hosted.operator.support.lang.ar')} dir="rtl" rows={3} maxLength={5000} value={bodies.ar} onChange={(e) => setBodies((now) => ({ ...now, ar: e.target.value }))} />
        <Textarea id={ids.en} label={t('hosted.operator.support.lang.en')} dir="ltr" rows={3} maxLength={5000} value={bodies.en} onChange={(e) => setBodies((now) => ({ ...now, en: e.target.value }))} />
        <Textarea id={ids.he} label={t('hosted.operator.support.lang.he')} dir="rtl" rows={3} maxLength={5000} value={bodies.he} onChange={(e) => setBodies((now) => ({ ...now, he: e.target.value }))} />
        <div className="hp-operator-support-send">
          <Button type="submit" variant="secondary" size="sm" disabled={!canAdd}>
            {t('hosted.operator.support.add')}
          </Button>
          {(add.isError || remove.isError) && (
            <span className="hp-field-error" role="alert">
              {t('hosted.operator.support.notSaved')}
            </span>
          )}
        </div>
      </form>
    </section>
  );
}
