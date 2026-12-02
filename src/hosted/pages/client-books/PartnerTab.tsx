import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { PartnerCounts, PartnerNamedClient, PartnerView } from '../../api/client';
import { trackPartnerPageViewed } from '../../analytics/portalAnalytics';
import { Scene } from '../../components/Scene';
import { Skeleton } from '../../components/QueryView';
import { usePartner } from '../../data/partnerQueries';
import { partnerTermsHref } from '../../terms';
import { PartnerLinkBar } from './PartnerLinkBar';
import { PartnerTermsCard } from './PartnerTermsCard';
import { isPartnerEmpty, monthYear, namedFor, PARTNER_CHIPS, showOthers, type PartnerChip } from './partnerRules';

/** Loading shows skeleton rows only after this long, so a quick answer never flashes them (refined A). */
const SKELETON_DELAY_MS = 400;

/**
 * MUT-583 (design A, refined; `/client-books?view=partner`): the partner's own tab in Client books. The terms card until
 * he accepts the current version (MUT-585); then his link card (fades in once), the five count chips (single select,
 * Signed up = All), the clients he may name (only those sharing a book with him; a row opens it) and "{n} others".
 * Nothing about money. With nobody yet, the empty state: the Claude Design art and one line.
 */
export function PartnerTab() {
  const { t } = useLanguage();
  const partner = usePartner();
  const viewed = useRef(false);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    trackPartnerPageViewed();
  }, []);

  if (partner.isPending) return <DelayedSkeleton />;
  if (partner.isError || !partner.data) {
    return (
      <div className="hp-banner hp-banner-error" role="alert">
        <span>{t('hosted.partner.error.load')}</span>
        <Button type="button" variant="ghost" size="sm" onClick={() => void partner.refetch()}>
          {t('hosted.partner.retry')}
        </Button>
      </div>
    );
  }
  return <PartnerBody view={partner.data} />;
}

function PartnerBody({ view }: { view: PartnerView }) {
  const { t, language } = useLanguage();
  // The link card fades in once: right after he accepts (the view turns accepted while this tab is open).
  const [wasAccepted] = useState(view.termsAccepted);
  if (!view.termsAccepted) {
    const updated = view.acceptedTermsVersion !== null && view.acceptedTermsVersion !== view.termsVersion;
    return <PartnerTermsCard termsVersion={view.termsVersion} updated={updated} final={view.termsFinal} />;
  }
  const href = partnerTermsHref(language);
  return (
    <div className={wasAccepted ? 'hp-partner' : 'hp-partner hp-partner-appear'} data-testid="partner-tab">
      {view.link && <PartnerLinkBar link={view.link} />}
      {view.counts && <PartnerClients counts={view.counts} named={view.named ?? []} othersCount={view.othersCount ?? 0} />}
      {href && (
        <p className="hp-partner-foot">
          <a href={href} target="_blank" rel="noopener noreferrer">
            {t('hosted.partner.terms.title')}
          </a>
        </p>
      )}
    </div>
  );
}

function PartnerClients({ counts, named, othersCount }: { counts: PartnerCounts; named: PartnerNamedClient[]; othersCount: number }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const [chip, setChip] = useState<PartnerChip>('signedUp');
  if (isPartnerEmpty(counts)) {
    return (
      <div className="hp-empty hp-partner-empty" data-testid="partner-empty">
        {/* MUT-583: the Claude Design art (brief: .claude/designs/mut-579/claude-design-brief.md) is not delivered yet.
            `partner-empty` is a PlannedScene: it renders the placeholder art until partner-empty.svg lands and
            `npm run illustrations:generate` runs. The ticket stays short of Done until then. */}
        <Scene name="partner-empty" motion="drop-in" className="hp-partner-empty-art" />
        <p>{t('hosted.partner.empty')}</p>
      </div>
    );
  }
  const rows = namedFor(named, chip);
  return (
    <section className="hp-partner-clients" aria-label={t('hosted.clientBooks.tabs.partner')}>
      <div className="hp-desk-chips hp-partner-chips" role="group" aria-label={t('hosted.desk.filters.label')}>
        {PARTNER_CHIPS.map((key) => (
          <button key={key} type="button" className="hp-chip press" aria-pressed={chip === key} onClick={() => setChip(key)}>
            {t(`hosted.partner.counts.${key}`)} <span className="hp-chip-count">{counts[key]}</span>
          </button>
        ))}
      </div>
      {rows.length > 0 && (
        <ul className="hp-partner-rows" aria-label={t('hosted.partner.cols.client')}>
          {rows.map((row) => (
            <li key={row.profileId}>
              <Link to="/client-books/$profileId" params={{ profileId: row.profileId }} className="hp-partner-row press" aria-label={t('hosted.clientBooks.open', { profile: row.name })}>
                <bdi dir="auto" className="hp-partner-row-name">
                  {row.name}
                </bdi>
                <span className={`hp-badge hp-partner-status hp-partner-status-${row.status}`}>{t(`hosted.partner.status.${row.status}`)}</span>
                <span className="hp-muted hp-partner-row-joined">{monthYear(row.joinedAt, language)}</span>
                <span className="hp-partner-chevron" aria-hidden="true">
                  ›
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {showOthers(chip, othersCount) && <p className="hp-muted hp-partner-others">{tp('hosted.partner.others', othersCount)}</p>}
    </section>
  );
}

/** Skeleton rows, only once loading has lasted 400 ms. */
function DelayedSkeleton() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShow(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return show ? <Skeleton rows={3} /> : null;
}
