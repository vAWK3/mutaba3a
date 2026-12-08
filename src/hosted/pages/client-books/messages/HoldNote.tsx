import { useLanguage } from '../../../../lib/i18n/core';
import { jerusalemClock } from './messageRules';

/** MUT-1405: push and email of a night send wait for the morning; the app has it at once. Nothing when they go at once. */
export function HoldNote({ holdUntil }: { holdUntil: string | null | undefined }) {
  const { t } = useLanguage();
  if (!holdUntil) return null;
  return (
    <p className="hp-muted" data-testid="hold-note">
      {t('hosted.msg.send.hold', { time: jerusalemClock(holdUntil) })}
    </p>
  );
}
