import { useQueries } from '@tanstack/react-query';
import { GUIDE_IDS, loadGuide, type Guide } from '../../../content/guides';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { Skeleton } from '../../components/QueryView';
import { RowButton, RowGroup } from '../../components/YouRows';
import { useAccountDrawers } from '../../shell/AccountDrawers';

/**
 * You › Help (MUT-1389, Model 2): the person's help, which follows them across profiles. Guides now: every guide that
 * shows in the portal, each opening in its drawer (`?guide=<id>`, signed in or out). MUT-1384 adds Ask for help and Your
 * questions above the guides where the server has support on (`capabilities.support`); without it this is Guides only.
 */
export function YouHelp() {
  const t = useT();
  const { language } = useLanguage();
  const drawers = useAccountDrawers();
  // The drawer's own query key, so a guide read here is already there when its row is pressed
  const guides = useQueries({ queries: GUIDE_IDS.map((id) => ({ queryKey: ['guide', id], queryFn: () => loadGuide(id), staleTime: Infinity, retry: false })) });
  if (guides.some((query) => query.isPending)) return <Skeleton rows={3} />;
  const shown = guides.flatMap((query) => (query.data && query.data.surfaces.includes('portal') ? [query.data] : [])) as Guide[];
  if (shown.length === 0) return null;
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
          onClick={() => drawers.openGuide(guide.id)}
        />
      ))}
    </RowGroup>
  );
}
