import { useId } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { trackTipsLevelChanged, type TipsLevelName } from '../analytics/portalAnalytics';
import { useDailyCheckin } from '../data/dailyCheckinQueries';
import { useReminderPrefs, useUpdateReminderPrefs, type ReminderPrefs } from '../data/periodStatusQueries';
import { useOnline } from '../data/useOnline';
import { useIsLocalMode } from '../session/mode';
import { InfoToggleHint } from './InfoToggleHint';
import { trackSettingInfoOpened } from '../analytics/settingsAnalytics';
import { RowGroup, RowSwitch } from './YouRows';

const KINDS = ['period', 'receipts', 'bankTexts', 'quietDays', 'owed'] as const;
const KIND_LABEL: Record<(typeof KINDS)[number], string> = {
  period: 'periodDate',
  receipts: 'receiptsRead',
  bankTexts: 'bankTexts',
  quietDays: 'quietDays',
  owed: 'owed',
};

const TIPS_LEVELS: readonly TipsLevelName[] = ['more', 'normal', 'fewer', 'off'];

/** The saved level; a server from before MUT-1224 only has the `tips` switch (on = Normal). */
const levelOf = (prefs: ReminderPrefs): TipsLevelName => prefs.tipsLevel ?? (prefs.tips ? 'normal' : 'off');

/**
 * MUT-1248 (epic MUT-1222, ux.md F5; Basel's pick "Inside the pause"): Tips as a four-part control, More · Normal · Fewer · Off,
 * in the row that held the switch. It applies on press and is saved as `reminderPrefs.tipsLevel` (the phone reads and writes
 * the same value, so a level set there shows here on load). A failed save puts the segment back and the group says so;
 * offline the control is inert and says so. Off hides discovery and commercial tips only.
 */
function TipsLevelRow({ prefs }: { prefs: ReminderPrefs }) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const online = useOnline();
  const update = useUpdateReminderPrefs();
  const labelId = useId();
  const saved = levelOf(prefs);
  const shown = update.isPending ? (update.variables?.tipsLevel ?? saved) : saved;
  const choose = (level: TipsLevelName) =>
    update.mutate(
      { tipsLevel: level },
      {
        onSuccess: () => {
          trackTipsLevelChanged(saved, level);
          // The arbiter's answers were asked at the old level.
          queryClient.removeQueries({ queryKey: ['moment'] });
        },
      },
    );
  return (
    <>
      <InfoToggleHint line={t('hosted.settings.info.tips')} label={t('hosted.settings.info.a11y')} onOpen={() => trackSettingInfoOpened('tips')}>
        {(info) => (
          <div className="hp-you-row hp-you-row--static hp-you-row--control hp-tips-level">
            <span className="hp-you-row-text">
              <span className="hp-you-row-label" id={labelId}>
                {t('hosted.reminders.settings.tips')}
              </span>
            </span>
            {info}
            <SegmentedControl<TipsLevelName>
              labelledBy={labelId}
              value={shown}
              onChange={choose}
              options={TIPS_LEVELS.map((level) => ({ value: level, label: t(`hosted.reminders.settings.tipsLevel.${level}`), disabled: !online || update.isPending }))}
            />
          </div>
        )}
      </InfoToggleHint>
      {!online && <p className="hp-you-row hp-you-row--note">{t('hosted.reminders.settings.offline')}</p>}
      {update.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.reminders.settings.saveFailed')}
        </p>
      )}
    </>
  );
}

/**
 * MUT-604 (MUT-601, ux.md F7, option A): You › Notifications' Phone reminders group. One switch per kind, mirroring the phone's
 * (the server holds them), the Tips level (MUT-1248), and a read-only line with the phones they reach ("On for 1 phone", "No phone").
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
      {KINDS.map((kind) => {
        const row = <RowSwitch key={kind} label={t(`hosted.reminders.settings.kind.${KIND_LABEL[kind]}`)} on={data.kinds[kind]} busy={update.isPending} onToggle={() => update.mutate({ kinds: { [kind]: !data.kinds[kind] } })} />;
        // MUT-1577: Quiet days carries the one-line (i) (MUT-1578 pattern).
        return kind === 'quietDays' ? (
          <InfoToggleHint key={kind} line={t('hosted.settings.info.quietDays')} label={t('hosted.settings.info.a11y')} onOpen={() => trackSettingInfoOpened('quiet_days')}>
            {row}
          </InfoToggleHint>
        ) : (
          row
        );
      })}
      <TipsLevelRow prefs={data} />
      {phones !== undefined && <p className="hp-you-row hp-you-row--note">{phones === 0 ? t('hosted.reminders.settings.noPhone') : tp('hosted.reminders.settings.phones', phones)}</p>}
      {update.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.reminders.settings.saveFailed')}
        </p>
      )}
    </RowGroup>
  );
}
