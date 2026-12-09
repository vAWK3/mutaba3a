import { useT } from '../../lib/i18n/core';
import { trackPortal } from '../analytics/portalAnalytics';
import { InfoToggleHint } from './InfoToggleHint';
import { RowSwitch } from './YouRows';

/**
 * MUT-1578: «I issue my invoices in another program» with its (i): sign-up's business step, New profile and Invoices
 * settings share this one row. The (i) opens the one line; `issues_elsewhere_info_opened` goes out once per opening
 * with where it was (never anything else). Ships unflagged.
 */
export type ElsewhereSource = 'signup' | 'profile_create' | 'settings';

export function ElsewhereSwitchRow({ source, on, onToggle, busy, inert }: { source: ElsewhereSource; on: boolean; onToggle: () => void; busy?: boolean; inert?: boolean }) {
  const t = useT();
  return (
    <InfoToggleHint line={t('hosted.invoicing.elsewhere.info')} label={t('hosted.invoicing.elsewhere.infoLabel')} onOpen={() => void trackPortal('issues_elsewhere_info_opened', { source })}>
      <RowSwitch label={t('hosted.invoicing.elsewhere.toggle')} on={on} {...(busy !== undefined ? { busy } : {})} {...(inert !== undefined ? { inert } : {})} onToggle={onToggle} />
    </InfoToggleHint>
  );
}
