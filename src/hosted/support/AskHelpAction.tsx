import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';
import { useSupportEnabled } from './useSupport';
import { useSupportDrawers } from './useSupportDrawers';

/**
 * MUT-1384 (AC10c, Basel Q3): «اطلب المساعدة» on an error banner, only on a load error (`QueryView`) and a record
 * drawer's save failure. It opens Ask over the same page carrying the failed request's id. Nothing where the desk is off.
 */
export function AskHelpAction({ requestId }: { requestId?: string | null }) {
  const enabled = useSupportEnabled();
  if (!enabled) return null;
  return <AskHelpButton requestId={requestId ?? undefined} />;
}

function AskHelpButton({ requestId }: { requestId?: string }) {
  const t = useT();
  const drawers = useSupportDrawers();
  return (
    <Button variant="ghost" size="sm" className="hp-banner-ask" onClick={() => drawers.openAsk({ door: 'error', errorRequestId: requestId })}>
      {t('hosted.support.banner.ask')}
    </Button>
  );
}
