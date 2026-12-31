import { useQueryClient } from '@tanstack/react-query';
import { useLanguage, useT } from '../../lib/i18n/core';
import { billingQuery } from '../data/billingQueries';
import { paymentsClosedOf } from '../data/billingView';
import { lapseNoticeOf } from '../data/trialPrompt';
import { usePaymentsClosed } from '../data/usePaymentsClosed';
import { formatInstant } from '../format/dates';
import { useMeOrNull, useOptionalProfile } from '../session/me';

/**
 * MUT-896: `t` for a key an API error mapped to. A paused plan's write refusal says until when, never "Subscribe";
 * every other key is translated as it is.
 */
export function useRefusalText(): (key: string, vars?: Record<string, string>) => string {
  const t = useT();
  const { language } = useLanguage();
  const me = useMeOrNull();
  const profile = useOptionalProfile();
  const notice = me && profile ? lapseNoticeOf(me, profile) : null;
  // MUT-2813: a bookkeeper meets it too, so it never says to subscribe.
  const onBill = notice?.kind === 'read-only' && notice.onBill === true;
  const until = notice?.kind === 'paused' ? notice.until : null;
  // ADR-811: the refusal asks for a subscription only once billing is known and payments are open. Read from what the page already has.
  const billing = useQueryClient().getQueryData(billingQuery.queryKey);
  const sells = billing !== undefined && !paymentsClosedOf(billing);
  return (key, vars) =>
    until && key === 'hosted.billing.gate.refused' ? t('hosted.billing.gate.refusedPaused', { date: formatInstant(until, language) }) : t((onBill || !sells) && key === 'hosted.billing.gate.refused' ? 'hosted.billing.gate.drawerNote' : key, vars);
}

/** A refused move (MUT-503, MUT-1303): the target turned read-only meanwhile. ADR-811: "until it's paid" only while anyone can pay. */
export function useMoveRefusalText(errors: 'hosted.receipts.move.errors' | 'hosted.expenses.move.errors'): (key: string, name: string) => string {
  const t = useT();
  const closed = usePaymentsClosed();
  return (key, name) => (closed && key === 'lapsed' ? `${name} · ${t('hosted.billing.chip.readOnly')}` : t(`${errors}.${key}`, { name }));
}
