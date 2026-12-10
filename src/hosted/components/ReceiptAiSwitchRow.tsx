import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import { api } from '../api/client';
import { isAgreementRefusal, useReceiptAiAgreement } from '../consent/useReceiptAiAgreement';
import { setReceiptAiInMe } from '../data/receiptAi';
import { formatDay } from '../format/dates';
import { useMe } from '../session/me';
import { InfoToggleHint } from './InfoToggleHint';
import { trackSettingInfoOpened } from '../analytics/settingsAnalytics';
import { RowSwitch } from './YouRows';

/**
 * You › App: "Read receipts with AI" (MUT-1011, epic MUT-1006), under the anonymous-usage switch. Off by default; the
 * server says whether to show it (`receiptAi.available`: the flag is on here and a paid plan covers one of the person's
 * profiles), so Starter sees nothing. On, the row says the month's count or, at the cap, when it resets. The setting is
 * the person's, on the server, so every device agrees. A failed save is said in place and the switch keeps what the
 * server has. MUT-1253: turning on asks the AI reading agreement first (unless already agreed; it names the
 * processor, so the row's old consent line went); turning off never asks.
 */
export function ReceiptAiSwitchRow() {
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const state = useMe().receiptAi;
  const [agreementFailed, setAgreementFailed] = useState(false);
  const agreement = useReceiptAiAgreement({ source: 'settings', onError: () => setAgreementFailed(true) });
  const change = useMutation({
    mutationFn: (on: boolean) => api.setReceiptAi({ on }),
    onSuccess: (answer) => setReceiptAiInMe(queryClient, answer),
    onError: (error, on) => {
      if (on && isAgreementRefusal(error)) agreement.refused(() => change.mutate(true));
    },
  });
  if (!state?.available) return null;
  const on = change.isPending && change.variables !== undefined ? change.variables : state.on;
  const cap = state.cap;
  const toggle = () => {
    setAgreementFailed(false);
    if (state.on) change.mutate(false);
    else agreement.request(() => change.mutate(true));
  };
  const failed = agreementFailed || (change.isError && !isAgreementRefusal(change.error));
  const capLine = !on || !cap ? null : cap.level === 'at_cap' ? t('hosted.receiptAi.atCap', { date: formatDay(cap.resetsOn, language) }) : t('hosted.receiptAi.used', { used: cap.used, cap: cap.limit });
  return (
    <>
      <InfoToggleHint line={t('hosted.settings.info.receiptAi')} label={t('hosted.settings.info.a11y')} onOpen={() => trackSettingInfoOpened('receipt_ai')}>
        <RowSwitch
          label={t('hosted.receiptAi.toggle')}
          sub={capLine ?? undefined}
          on={on}
          busy={change.isPending}
          onToggle={toggle}
        />
      </InfoToggleHint>
      {agreement.sheet}
      {failed && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.receiptAi.saveFailed')}
        </p>
      )}
    </>
  );
}
