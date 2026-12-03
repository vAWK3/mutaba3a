import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { useDailyCheckin } from '../data/dailyCheckinQueries';
import { useReminderPrefs, useUpdateReminderPrefs, type ReminderPrefs } from '../data/periodStatusQueries';
import { useIsLocalMode } from '../session/mode';
import { RowGroup, RowSwitch } from './YouRows';

const KINDS = ['period', 'receipts', 'bankTexts', 'quietDays', 'owed'] as const;
const KIND_LABEL: Record<(typeof KINDS)[number], string> = {
  period: 'periodDate',
  receipts: 'receiptsRead',
  bankTexts: 'bankTexts',
  quietDays: 'quietDays',
  owed: 'owed',
};

/**
 * MUT-604 (MUT-601, ux.md F7, option A): You › Notifications' Phone reminders group. One switch per kind, mirroring the phone's
 * (the server holds them), the Tips switch, and a read-only line with the phones they reach ("On for 1 phone", "No phone").
 * Hidden on this device's local portal and until the server answers; a failed save says so in place and keeps the server's value.
 */
export function PhoneRemindersGroup() {
  const { t } = useLanguage();
  const tp = useTp();
  const local = useIsLocalMode();
  const prefs = useReminderPrefs(!local);
  const checkin = useDailyCheckin(!local);
  const update = useUpdateReminderPrefs();
  if (local || !prefs.data) return null;
  const data: ReminderPrefs = prefs.data;
  const phones = checkin.data?.phones;
  return (
    <RowGroup label={t('hosted.reminders.settings.phoneGroup')}>
      {KINDS.map((kind) => (
        <RowSwitch key={kind} label={t(`hosted.reminders.settings.kind.${KIND_LABEL[kind]}`)} on={data.kinds[kind]} busy={update.isPending} onToggle={() => update.mutate({ kinds: { [kind]: !data.kinds[kind] } })} />
      ))}
      <RowSwitch label={t('hosted.reminders.settings.tips')} on={data.tips} busy={update.isPending} onToggle={() => update.mutate({ tips: !data.tips })} />
      {phones !== undefined && <p className="hp-you-row hp-you-row--note">{phones === 0 ? t('hosted.reminders.settings.noPhone') : tp('hosted.reminders.settings.phones', phones)}</p>}
      {update.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.reminders.settings.saveFailed')}
        </p>
      )}
    </RowGroup>
  );
}
