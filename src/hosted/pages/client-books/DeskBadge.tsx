import { Badge } from '../../../components/ui/Badge';
import { useT } from '../../../lib/i18n/core';
import type { DeskState } from './deskRules';

/** The badge's colour per state (DR-9): always with the word, never colour alone. */
const VARIANT: Record<DeskState, 'neutral' | 'warning' | 'info' | 'success'> = {
  await: 'neutral',
  expired: 'warning',
  card: 'warning',
  activating: 'info',
  active: 'success',
  ended: 'neutral',
};

export function DeskBadge({ state }: { state: DeskState }) {
  const t = useT();
  return (
    <Badge variant={VARIANT[state]} size="sm">
      {t(`hosted.desk.states.${state}`)}
    </Badge>
  );
}

/**
 * MUT-583 (refined A, from C): "Via your link" on a Clients-tab row whose owner signed up through this accountant's
 * partner link (`viaPartnerLink`, PARTNER_LINK only; never provisioned or pilot). Peach, always the words.
 */
export function ViaLinkBadge({ show }: { show: boolean | undefined }) {
  const t = useT();
  if (!show) return null;
  return (
    <Badge variant="neutral" size="sm" className="hp-via-link" data-testid="via-link">
      {t('hosted.desk.viaLink')}
    </Badge>
  );
}
