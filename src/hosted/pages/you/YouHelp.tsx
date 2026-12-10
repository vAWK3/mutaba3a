import { useQueries } from '@tanstack/react-query';
import { GUIDE_IDS, loadGuide, type Guide } from '../../../content/guides';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { Skeleton } from '../../components/QueryView';
import { RowButton, RowGroup } from '../../components/YouRows';
import { useAccountDrawers } from '../../shell/AccountDrawers';
import { useSupportEnabled } from '../../support/useSupport';
import { useSignedOutSupport } from '../../support/useSignedOutSupport';
import { useIsLocalMode } from '../../session/mode';
import { AskForHelpRow, YourQuestions } from '../../support/YourQuestions';

/**
 * You › Help (MUT-1389, Model 2): the person's help, which follows them across profiles. Guides now: every guide that
 * shows in the portal, each opening in its drawer (`?guide=<id>`, signed in or out). MUT-1384 adds Ask for help and Your
 * questions above the guides where the server has support on (`/v1/me` features `support`); without it this is Guides only.
 */
export function YouHelp() {
  const drawers = useAccountDrawers();
  const support = useSupportEnabled();
  // AC16: on this device, signed out, Ask goes to the server's public desk; there is no Your questions
  const signedOutAsk = useSignedOutSupport(useIsLocalMode());
  // The drawer's own query key, so a guide read here is already there when its row is pressed
  const guides = useQueries({ queries: GUIDE_IDS.map((id) => ({ queryKey: ['guide', id], queryFn: () => loadGuide(id), staleTime: Infinity, retry: false })) });
  const shown = guides.flatMap((query) => (query.data && query.data.surfaces.includes('portal') ? [query.data] : [])) as Guide[];
  return (
    <>
      {(support || signedOutAsk) && <AskForHelpRow />}
      {support && <YourQuestions />}
      {guides.some((query) => query.isPending) ? <Skeleton rows={3} /> : shown.length > 0 && <GuideRows guides={shown} onOpen={drawers.openGuide} />}
    </>
  );
}

function GuideRows({ guides: shown, onOpen }: { guides: Guide[]; onOpen: (id: string) => void }) {
  const t = useT();
  const { language } = useLanguage();
  return (
    <RowGroup label={t('hosted.you.help.guides')}>
      {shown.map((guide) => (
        <RowButton
          key={guide.id}
          label={<span dir="auto">{guide.title[language] ?? guide.title.en}</span>}
          tail={
            <span className="hp-you-row-tail" aria-hidden="true">
              ›
            </span>
          }
          onClick={() => onOpen(guide.id)}
        />
      ))}
    </RowGroup>
  );
}
