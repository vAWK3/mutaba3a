import { useT } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { InvoicingSetupPage } from './InvoicingSetupPage';
import type { SetupStep } from './setupSteps';

/** The invoicing setup over a form that needs it (MUT-2541): the form waits underneath with what was typed, and closing this, or finishing the setup, is back in it. */
export function InvoicingSetupDrawer({ profile, step, onClose }: { profile: HostedProfile; step?: SetupStep; onClose: () => void }) {
  const t = useT();
  return (
    <Drawer title={t('hosted.profilePage.sections.invoicing')} size="wide" onClose={onClose} closeLabel={t('common.close')}>
      <InvoicingSetupPage profile={profile} initialStep={step} embedded onFinished={onClose} />
    </Drawer>
  );
}
