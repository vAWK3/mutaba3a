import { choosePortalUsage } from '../analytics/portalAnalytics';
import { USAGE_CONSENT } from '../consent/catalog';
import { ConsentAsk } from '../consent/ConsentAsk';
import { useMomentRendered } from './momentGate';
import { answerMoment } from './momentLedger';

/**
 * MUT-1115's usage ask (the consent drawer, unchanged) as the arbiter's `consent.usage_analytics` moment (MUT-1226). The
 * answer is stored by PUT /v1/me/consents, which writes the ledger's shown and answered rows itself; the arbiter only
 * counts the telemetry event and ends the tab's moment.
 */
export function UsageAskMoment() {
  useMomentRendered('consent.usage_analytics');
  // The moment ends first, in the same tick: the answer hides the ask, and a drawer that vanishes before its moment is
  // closed would read as "left before the second". Counting the answer needs no opt-in yet: an opted-out tab sends nothing.
  const onAnswer = (accepted: boolean) => {
    void answerMoment('consent.usage_analytics', accepted ? 'accept' : 'stop');
    void choosePortalUsage(accepted ? 'on' : 'off', 'first_run');
  };
  return <ConsentAsk entry={USAGE_CONSENT} onAnswer={onAnswer} />;
}
