import { useT } from '../../lib/i18n/core';
import { usePersonalVisibility } from '../session/personalVisibility';
import { trackSettingInfoOpened } from '../analytics/settingsAnalytics';
import { InfoToggleHint } from './InfoToggleHint';
import { RowGroup, RowSwitch } from './YouRows';

/**
 * MUT-2125 (epic MUT-2120, ADR-638, wireframe A): the Hide Personal switch on Personal's settings page. Absent when
 * Personal is the only profile the person owns, and signed out. On while hidden, so Personal's page (reached by link or
 * the sheet's gear) can turn it back off. A failed save is said in place; the switch keeps what the server has.
 */
export function HidePersonalRow() {
  const t = useT();
  const { canHide, hidden, hide, show } = usePersonalVisibility();
  if (!canHide && !hidden) return null;
  const busy = hide.isPending || show.isPending;
  return (
    <>
      <RowGroup>
        <InfoToggleHint line={t('hosted.settings.info.hidePersonal')} label={t('hosted.settings.info.a11y')} onOpen={() => trackSettingInfoOpened('hide_personal')}>
          <RowSwitch label={t('hosted.personalVisibility.hide')} on={hidden || hide.isPending} busy={busy} onToggle={() => (hidden ? show.mutate() : hide.mutate())} />
        </InfoToggleHint>
      </RowGroup>
      {(hide.isError || show.isError) && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.receiptAi.saveFailed')}
        </p>
      )}
    </>
  );
}
