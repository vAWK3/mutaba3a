import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { api } from '../api/client';
import { setReceiptAiInMe } from '../data/receiptAi';
import { formatDay } from '../format/dates';
import { useMe } from '../session/me';
import { RowSwitch } from './YouRows';

/**
 * You › App: "Read receipts with AI" (MUT-1011, epic MUT-1006), under the anonymous-usage switch. Off by default; the
 * server says whether to show it (`receiptAi.available`: the flag is on here and a paid plan covers one of the person's
 * profiles), so Starter sees nothing. The consent line names the processor; on, the row also says the month's count or,
 * at the cap, when it resets. The setting is the person's, on the server, so every device agrees. A failed save is said in place and
 * the switch keeps what the server has.
 */
export function ReceiptAiSwitchRow() {
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const state = useMe().receiptAi;
  const change = useMutation({
    mutationFn: (on: boolean) => api.setReceiptAi({ on }),
    onSuccess: (answer) => setReceiptAiInMe(queryClient, answer),
  });
  if (!state?.available) return null;
  const on = change.isPending && change.variables !== undefined ? change.variables : state.on;
  const cap = state.cap;
  const capLine = !on || !cap ? null : cap.level === 'at_cap' ? t('hosted.receiptAi.atCap', { date: formatDay(cap.resetsOn, language) }) : t('hosted.receiptAi.used', { used: cap.used, cap: cap.limit });
  return (
    <>
      <RowSwitch
        label={t('hosted.receiptAi.toggle')}
        sub={
          <>
            {t('hosted.receiptAi.consent')}
            {capLine && (
              <>
                <br />
                {capLine}
              </>
            )}
          </>
        }
        on={on}
        busy={change.isPending}
        onToggle={() => change.mutate(!state.on)}
      />
      {change.isError && (
        <p role="status" className="hp-you-row-note">
          {t('hosted.receiptAi.saveFailed')}
        </p>
      )}
    </>
  );
}
