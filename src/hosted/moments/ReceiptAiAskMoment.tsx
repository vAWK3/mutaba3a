import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { trackAiConsentAnswered } from '../analytics/portalAnalytics';
import { useToast } from '../components/Toast';
import { RECEIPT_AI_AGREEMENT } from '../consent/catalog';
import { ConsentAsk } from '../consent/ConsentAsk';
import { useReceiptAiAnswers } from '../consent/useReceiptAiAsk';
import { clearReceiptAiAsk, receiptAiAskIs } from '../data/receiptAi';
import { useMe } from '../session/me';
import { useMomentGate, useMomentRendered, useMomentsOn } from './momentGate';
import { answerMoment } from './momentLedger';

/** MUT-1647: the two interrupting AI reading asks the portal draws over Home, chosen by the arbiter. */
export const RECEIPT_AI_START_MOMENT = 'ask.receipt_ai_start';
export const RECEIPT_AI_HOME_MOMENT = 'ask.receipt_ai_home';

/**
 * MUT-1647 (brief §4.2 P1, P3; option A): the AI reading ask as a moment over Home.
 *
 *   start  approach (a) for people who signed up before: the same agreement as the signup's last step, once
 *   home   approach (c): the agreement with one line above its title, the person's own count of documents the reader
 *          left fields out of in the last 30 days (`missedCount`; the line is left out at 0)
 *
 * Drawn only when the arbiter chose it (the server makes exactly the due approach eligible) and `/v1/me` still says it
 * is due. Agree and turn on: the agreement's yes (unless given), reading on with `at: prompt` and the approach (the
 * server spends the ask), then the ledger's `accept`. Not now: the ledger's `later`, which the server applies to the ask.
 * A failed save says so; the ask is not spent, so it can come back.
 */
export function ReceiptAiAskMoment({ approach }: { approach: 'start' | 'home' }) {
  const id = approach === 'start' ? RECEIPT_AI_START_MOMENT : RECEIPT_AI_HOME_MOMENT;
  const on = useMomentsOn();
  const me = useMe();
  const chosen = useMomentGate(id);
  // Kept from the first draw: the count must not change under the person when the cache moves.
  const [count] = useState(() => me.receiptAi?.missedCount ?? 0);
  const [closed, setClosed] = useState(false);
  const showing = on && chosen && !closed && receiptAiAskIs(me, approach);
  useMomentRendered(id, showing);
  if (!showing) return null;
  return <Ask id={id} approach={approach} count={approach === 'home' ? count : 0} onClosed={() => setClosed(true)} />;
}

function Ask({ id, approach, count, onClosed }: { id: string; approach: 'start' | 'home'; count: number; onClosed: () => void }) {
  const { t } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const { yes, busy } = useReceiptAiAnswers({ approach, at: 'prompt' });
  const answer = (accepted: boolean) => {
    if (!accepted) {
      onClosed();
      void answerMoment(id, 'later').then((result) => {
        if (result === 'failed') return;
        clearReceiptAiAsk(queryClient);
        trackAiConsentAnswered('later', 'prompt', approach);
      });
      return;
    }
    yes.mutate(undefined, {
      onSuccess: () => {
        onClosed();
        void answerMoment(id, 'accept');
      },
      onError: () => showToast(t('hosted.receiptAi.saveFailed')),
    });
  };
  const lead = count > 0 ? tp('hosted.receiptAi.askHome', count) : undefined;
  return <ConsentAsk entry={RECEIPT_AI_AGREEMENT} onAnswer={answer} busy={busy} lead={lead} />;
}
