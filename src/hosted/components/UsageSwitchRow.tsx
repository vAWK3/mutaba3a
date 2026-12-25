import { InsightsIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { choosePortalUsage, usePortalUsage } from '../analytics/portalAnalytics';
import { InfoToggleHint } from './InfoToggleHint';
import { trackSettingInfoOpened } from '../analytics/settingsAnalytics';
import { RowIcon } from './RowIcon';
import { RowSwitch } from './YouRows';

/**
 * "Share anonymous usage" on You › App (MUT-155, B3; MUT-425): the portal has no Settings page, so the switch lives
 * there, with the same label as the prompt's button. Absent when the build has no key: nothing could be sent.
 */
export function UsageSwitchRow() {
  const t = useT();
  const choice = usePortalUsage((state) => state.choice);
  if (choice === 'unavailable') return null;
  const on = choice === 'on';
  return (
    <InfoToggleHint line={t('hosted.settings.info.usage')} label={t('hosted.settings.info.a11y')} onOpen={() => trackSettingInfoOpened('usage')}>
      <RowSwitch lead={<RowIcon icon={InsightsIcon} />} label={t('hosted.usage.toggle')} on={on} onToggle={() => void choosePortalUsage(on ? 'off' : 'on', 'settings')} />
    </InfoToggleHint>
  );
}
