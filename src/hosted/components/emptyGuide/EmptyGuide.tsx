import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CloseIcon, GuideIcon } from '../../../components/icons/generated';
import { isGuideId, loadGuide } from '../../../content/guides';
import { useLanguage } from '../../../lib/i18n/core';
import { markGuideFromEmptyPage, trackEmptyGuide } from '../../analytics/portalAnalytics';
import { useAccountDrawers } from '../../shell/AccountDrawers';
import { useToast } from '../Toast';
import type { EmptyGuidePage } from './pageGuides';
import { useEmptyGuide, type EmptyGuideState } from './useEmptyGuide';

/** The first way to act on the empty page: where focus goes when the row is hidden. */
const FIRST_WAY = '.hp-empty :is(button, a[href]):not(:disabled)';

/**
 * MUT-1432 (help pattern, pick A): one quiet row under an empty page's ways to act: the guide icon, the guide's title and
 * Hide. It is passive: it spends nothing from the moments budget and has no entrance of its own. Pressing the row opens the
 * guide's drawer (the row stays). Hide collapses it in place, moves focus to the first way to act and offers Undo; reduced
 * motion removes it at once. The Hebrew portal shows the guide's English title until `he` text exists (the guide files').
 * Render it after the page's list view, with the state the page knows about its list.
 */
export function EmptyGuide({ page, state, invoicing }: { page: EmptyGuidePage; state: EmptyGuideState; invoicing?: boolean }) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const { openGuide } = useAccountDrawers();
  const { guideId, show, hide, undo } = useEmptyGuide(page, state, { invoicing });
  const [dismissed, setDismissed] = useState(false);
  const guide = useQuery({
    queryKey: ['guide', guideId],
    queryFn: () => loadGuide(guideId as string),
    enabled: guideId !== null && isGuideId(guideId) && (show || dismissed),
    staleTime: Infinity,
    retry: false,
  });
  // Only a guide this portal has, and that is for the portal, is offered.
  const ready = show && guide.data !== undefined && guide.data.surfaces.includes('portal');

  const shown = useRef(false);
  useEffect(() => {
    if (!ready || shown.current || guideId === null) return;
    shown.current = true;
    trackEmptyGuide('empty_guide_shown', page, guideId);
  }, [ready, page, guideId]);

  if (guideId === null || !guide.data || (!ready && !dismissed)) return null;
  const title = guide.data.title[language] ?? guide.data.title.en;
  const collapsed = dismissed;

  const open = () => {
    trackEmptyGuide('empty_guide_opened', page, guideId);
    markGuideFromEmptyPage(guideId);
    openGuide(guideId);
  };
  const onHide = () => {
    trackEmptyGuide('empty_guide_hidden', page);
    hide();
    setDismissed(true);
    document.querySelector<HTMLElement>(FIRST_WAY)?.focus();
    toast(t('hosted.emptyGuide.hidden'), {
      tone: 'info',
      action: {
        label: t('hosted.emptyGuide.undo'),
        onAction: () => {
          undo();
          setDismissed(false);
        },
      },
    });
  };

  return (
    <div className={collapsed ? 'hp-empty-guide is-hidden' : 'hp-empty-guide'} data-testid="empty-guide" inert={collapsed}>
      <div className="hp-empty-guide-inner">
        <button type="button" className="hp-empty-guide-open press" onClick={open} data-testid="empty-guide-open">
          <GuideIcon size={20} />
          <span>{title}</span>
        </button>
        <button type="button" className="hp-empty-guide-hide press" onClick={onHide} aria-label={t('hosted.emptyGuide.hide')} data-testid="empty-guide-hide">
          <CloseIcon size={20} />
        </button>
      </div>
    </div>
  );
}
