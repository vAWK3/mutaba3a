import { useT } from '../../lib/i18n/core';
import { useSupportEnabled } from '../support/useSupport';
import { useSupportDrawers } from '../support/useSupportDrawers';
import { SUPPORT_EMAIL } from '../terms';

/**
 * MUT-2607: who to ask for one more business, on an included account at its business count. Ask where support is on,
 * else mail. It grants nothing: the limit stays until we change it.
 */
export function AskUsForBusiness({ className }: { className: string }) {
  const t = useT();
  const supportOn = useSupportEnabled();
  const support = useSupportDrawers();
  const label = t('hosted.planLimit.businesses.ask');
  if (!supportOn) {
    return (
      <a className={className} href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t('hosted.billing.mailSubject'))}`} data-testid="ask-for-business">
        {label}
      </a>
    );
  }
  return (
    <button type="button" className={className} onClick={() => support.openAsk({ door: 'help' })} data-testid="ask-for-business">
      {label}
    </button>
  );
}
