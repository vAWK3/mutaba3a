import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GuideIcon, HelpArIcon, HelpIcon } from '../../components/icons/generated';
import { loadAllGuides } from '../../content/guides';
import type { HelpFeature } from '../../content/guides/features';
import { lineOf, resultsBucket, searchGuides, topicsFor, type HelpGates } from '../../content/guides/topics';
import type { Guide } from '../../content/guides/types';
import { useLanguage } from '../../lib/i18n/core';
import { Drawer } from '../components/Drawer';
import { useMeOrNull } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { useAccountDrawers } from '../shell/AccountDrawers';
import { SUPPORT_EMAIL } from '../terms';
import { useSignedOutSupport } from '../support/useSignedOutSupport';
import { useSupportEnabled } from '../support/useSupport';
import { useSupportDrawers } from '../support/useSupportDrawers';
import { trackHelpOpened, trackHelpSearchUsed, trackHelpTopicGap, trackHelpTopicOpened } from './helpTelemetry';
import './help.css';

/** The search reports once the person has stopped typing for this long. */
export const SEARCH_SETTLE_MS = 800;

/**
 * MUT-1243 (help pattern, MUT-1445 §1 and §4): Help for the page or drawer the "?" sits in. A search over every portal
 * guide (title and lead, in the current language), the feature's guides as rows, then one row, Ask for help, that opens
 * Ask with the feature in its context. A feature with no guide shows only Ask for help. A guide row opens the guide
 * over this drawer (its back returns here); closing Help returns to the page unchanged.
 */
export function HelpDrawer({ feature, onClose }: { feature: HelpFeature; onClose: () => void }) {
  const { t, language } = useLanguage();
  const me = useMeOrNull();
  const gates: HelpGates = { invoicing: !!me?.user.features.includes('invoicing') };
  const guides = useQuery({ queryKey: ['guides', 'all'], queryFn: loadAllGuides, staleTime: Infinity, retry: false });
  const [query, setQuery] = useState('');
  const searchId = useId();

  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    trackHelpOpened(feature);
  }, [feature]);

  const all = guides.data;
  const searching = query.trim() !== '';
  const topics = all ? topicsFor(all, feature, 'portal', gates) : [];
  const results = all && searching ? searchGuides(all, query, language, 'portal', gates) : [];
  const rows = searching ? results : topics;

  // The gap is known only once the guides loaded and the person is not searching.
  useEffect(() => {
    if (all && topics.length === 0) trackHelpTopicGap(feature);
    // topics is derived from `all`, `feature` and the account's gates: the gap is a fact about the feature, once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, feature]);

  // One `help_search_used` per opening: when the person stops typing the first time their query has a result count.
  const searched = useRef(false);
  useEffect(() => {
    if (!searching || searched.current) return;
    const timer = window.setTimeout(() => {
      searched.current = true;
      trackHelpSearchUsed(feature, resultsBucket(results.length));
    }, SEARCH_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [searching, feature, results.length]);

  return (
    <Drawer title={`${t('hosted.help.title')} · ${t(`hosted.help.feature.${feature}`)}`} onClose={onClose} closeLabel={t('common.close')}>
      <div className="hp-help" data-testid="help-drawer">
        <div className="hp-help-search">
          <label htmlFor={searchId} className="sr-only">
            {t('hosted.help.search')}
          </label>
          <input id={searchId} type="search" className="hp-help-search-input" value={query} placeholder={t('hosted.help.search')} onChange={(event) => setQuery(event.target.value)} autoComplete="off" />
        </div>
        <ul className="hp-help-rows">
          {rows.map((guide) => (
            <TopicRow key={guide.id} guide={guide} feature={feature} />
          ))}
          <li>
            <AskRow feature={feature} />
          </li>
        </ul>
      </div>
    </Drawer>
  );
}

function TopicRow({ guide, feature }: { guide: Guide; feature: HelpFeature }) {
  const { language } = useLanguage();
  const { openGuideFromHelp } = useAccountDrawers();
  return (
    <li>
      <button
        type="button"
        className="hp-help-row press"
        onClick={() => {
          trackHelpTopicOpened(feature, guide.id);
          openGuideFromHelp(guide.id, feature);
        }}
      >
        <GuideIcon size={20} />
        <span>{lineOf(guide.title, language)}</span>
      </button>
    </li>
  );
}

/**
 * Ask for help: signed in where the desk is on, and on this device where the server takes signed-out questions; where
 * the desk is off it stays the support mail (as a guide's Need help? does).
 */
function AskRow({ feature }: { feature: HelpFeature }) {
  const { t, language } = useLanguage();
  const local = useIsLocalMode();
  const support = useSupportEnabled();
  const signedOutSupport = useSignedOutSupport(local);
  const drawers = useSupportDrawers();
  const Icon = language === 'ar' ? HelpArIcon : HelpIcon;
  if (!support && !signedOutSupport) {
    return (
      <a className="hp-help-row press" href={`mailto:${SUPPORT_EMAIL}`}>
        <Icon size={20} />
        <span>{t('hosted.help.ask')}</span>
      </a>
    );
  }
  return (
    <button type="button" className="hp-help-row press" onClick={() => drawers.openAsk({ door: 'page', feature })}>
      <Icon size={20} />
      <span>{t('hosted.help.ask')}</span>
    </button>
  );
}
