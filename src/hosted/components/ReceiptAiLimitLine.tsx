import { useLanguage } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { receiptAiLimitLineOf } from '../data/receiptAi';
import { usePaymentsClosed } from '../data/usePaymentsClosed';
import { formatDay, formatWeekdayDay } from '../format/dates';
import { useMe } from '../session/me';
import { useAccountDrawers } from '../shell/AccountDrawers';

/**
 * MUT-1647 (option A's quiet line, brief §4.2 P4): the AI was not asked because the reads were used up (`aiSkipped:
 * 'limit'`). One muted line under the fields with the day they come back (the week's as «الأحد 21 كانون الأول», the
 * month's as a day), and See plans for a Starter owner, who can upgrade. No banner: the limit is not an error and the
 * empty fields are the person's to type.
 */
export function ReceiptAiLimitLine({ profile }: { profile: Pick<HostedProfile, 'role' | 'owned'> | null }) {
  const { t, language } = useLanguage();
  const me = useMe();
  const line = receiptAiLimitLineOf(me, profile);
  const date = line.resetsOn === null ? '' : line.window === 'week' ? formatWeekdayDay(line.resetsOn, language) : formatDay(line.resetsOn, language);
  return (
    <p className="hp-receipt-ai-limit" role="status" data-testid="receipt-ai-limit">
      <span>{t(line.key, { date })}</span>
      {line.seePlans && <SeePlans />}
    </p>
  );
}

/** Billing › Subscribe, for the one who can upgrade. Its own component: only it needs the router. */
function SeePlans() {
  const { t } = useLanguage();
  const drawers = useAccountDrawers();
  if (usePaymentsClosed()) return null;
  return (
    <button type="button" className="hp-link-button" onClick={() => drawers.openBilling('subscribe')}>
      {t('hosted.billing.starter.seePlans')}
    </button>
  );
}
