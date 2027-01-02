import { useEffect, useState, type ComponentType } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { AccountantIcon, BankIcon, CardIcon, ChoiceBusinessIcon, DownloadIcon, EmailInIcon, EmployeesIcon, FileIcon, PeopleIcon, PhotoIcon, TagIcon, TaxInvoiceIcon, UploadIcon } from '../../../components/icons/generated';
import type { IconProps } from '../../../components/icons/generated/types';
import { useT } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import type { HostedProfile } from '../../api/client';
import { PriceListGlyph } from '../../components/DirectionalIcons';
import { InvoiceCopiesDrawer } from '../../components/invoices/InvoiceCopiesDrawer';
import { MalafatMark } from '../../components/MalafatMark';
import { MissingMark } from '../../components/MissingMark';
import { ProfileLogo } from '../../components/ProfileLogo';
import { Scene, type SceneName } from '../../components/Scene';
import { hasSeenBusinessPage, markBusinessPageSeen } from '../../data/businessPageSeen';
import { useBusinessSummary } from '../../data/businessSummaryQueries';
import { useCopiesMayShow, useInvoiceCopies } from '../../data/invoiceCopiesQueries';
import { priceListOn } from '../../data/priceList';
import { isSubmitter } from '../../data/roleAccess';
import { useMe } from '../../session/me';
import { initialsOf } from '../../shell/initials';
import { profilePagePath } from '../../shell/youRoutes';
import { sectionLabelKey } from '../profile/profileSections';
import { useProfileRows } from '../profile/useProfileRows';
import { billPageUrl, sharedPageUrl, trackBillOpened, trackSharedPageOpened } from '../profile/billPage';
import { BUSINESS_GROUPS, businessCards, type BusinessCardId, type BusinessGroup } from './businessCards';
import { cardStates, FROM_SUMMARY, type CardState } from './cardStates';
import './business.css';
import { useShownName } from '../../data/businessName';

/** Below this the panels are one column, in their reading order. */
const ONE_COLUMN_QUERY = '(max-width: 759px)';
/** Which column each group sits in when there are two: Business over People, Money over Data. */
const COLUMNS: ReadonlyArray<readonly BusinessGroup[]> = [
  ['business', 'people'],
  ['money', 'data'],
];
/** The panels' pictures (Claude Design; `business-people` and `business-place` are MUT-2617's). Data has none, by design. */
const PICTURES: Partial<Record<BusinessGroup, SceneName>> = { people: 'business-people', business: 'business-place', money: 'guide-invoice-hero' };
const PICTURE_SIZE = { wide: 128, narrow: 96 } as const;

const ICONS: Record<BusinessCardId, ComponentType<IconProps>> = {
  team: PeopleIcon,
  accountant: AccountantIcon,
  employees: EmployeesIcon,
  details: ChoiceBusinessIcon,
  brand: PhotoIcon,
  papers: FileIcon,
  accounts: BankIcon,
  categories: TagIcon,
  invoicing: TaxInvoiceIcon,
  priceList: PriceListGlyph,
  copies: EmailInIcon,
  import: UploadIcon,
  export: DownloadIcon,
  bill: CardIcon,
};

/**
 * Business (MUT-2540, epic MUT-2445; MUT-2617 alternative A, "illustrated rooms"): everything about the organization,
 * four panels of rows, each row saying its state and opening the page it always had. A card the person's role or the
 * server doesn't allow is not there.
 */
export function BusinessPage({ profile, copiesOpen = false, setCopiesOpen }: { profile: HostedProfile; copiesOpen?: boolean; setCopiesOpen?: (open: boolean) => void }) {
  const bizName = useShownName();
  const t = useT();
  const tp = useTp();
  const me = useMe();
  const oneColumn = useMediaQuery(ONE_COLUMN_QUERY);
  const { rows, taxMissing, invoicing } = useProfileRows(profile);
  const summary = useBusinessSummary(profile.id);
  const copiesOn = useCopiesMayShow(profile);
  const copies = useInvoiceCopies(profile.id, copiesOn);
  // As its row on the old Invoices page: only once the server has an address, and gone where it answers that copies are off
  const hasCopies = copiesOn && Boolean(copies.data?.address);
  const navigate = useNavigate();
  const groups = businessCards(rows, priceListOn(me.user.features) && !isSubmitter(profile), hasCopies);
  const states = cardStates(
    {
      summary: summary.data,
      currency: profile.defaultCurrency,
      hasLogo: profile.hasLogo === true,
      managedInMalafat: profile.managedInMalafat === true,
      taxMissing,
      invoicingKey: invoicing.value,
      copies: hasCopies && copies.data ? { enabled: copies.data.enabled, address: copies.data.address ?? null } : null,
    },
    t,
    tp,
  );

  // The first time only (moments pass): the panels rise in order, with the app's own motion tokens.
  const [rise] = useState(() => !hasSeenBusinessPage(me.user.id));
  useEffect(() => markBusinessPageSeen(me.user.id), [me.user.id]);

  const linkOf = (id: Exclude<BusinessCardId, 'bill'>): { to: string; label: string; search?: Record<string, unknown> } => {
    if (id === 'team') return { to: `/p/${profile.id}/firm`, label: t('hosted.profilePage.sections.firm') };
    if (id === 'copies') return { to: `/p/${profile.id}/business`, label: t('hosted.moneyPages.copies'), search: { copies: 1 } };
    if (id === 'priceList') return { to: `/p/${profile.id}/price-list`, label: t('hosted.priceList.title') };
    // Where Details carries the tax details it is "Business details"
    const label = t(sectionLabelKey(me, profile, id));
    return { to: profilePagePath(profile.id, profile.id, id), label, search: { entry: 'business' } };
  };

  const room = (group: BusinessGroup, index: number) => {
    const cards = groups.find((g) => g.group === group)?.cards;
    if (!cards) return null;
    const picture = PICTURES[group];
    return (
      <section key={group} className="hp-room" data-group={group} style={rise ? { ['--room' as string]: index } : undefined} aria-labelledby={`hp-business-${group}`}>
        <div className="hp-room-band">
          <h2 id={`hp-business-${group}`}>{t(`hosted.nav.business.${group}`)}</h2>
          {picture && <Scene name={picture} size={oneColumn ? PICTURE_SIZE.narrow : PICTURE_SIZE.wide} />}
        </div>
        <ul>
          {cards.map((id) => {
            if (id === 'bill') {
              return (
                <li key={id}>
                  <a href={billPageUrl(profile.id)} onClick={trackBillOpened} className="hp-room-row press" data-card={id}>
                    <span className="hp-room-icon" aria-hidden="true">
                      <CardIcon size={20} />
                    </span>
                    <span className="hp-room-text">
                      <strong>{t('hosted.profilePage.sections.bill')}</strong>
                    </span>
                    <span className="hp-you-row-tail" aria-hidden="true">
                      ›
                    </span>
                  </a>
                </li>
              );
            }
            const { to, label, search } = linkOf(id);
            const Icon = ICONS[id];
            const waiting = FROM_SUMMARY.has(id) && summary.isPending;
            const faces = id === 'team' ? (summary.data?.team?.names ?? []) : [];
            return (
              <li key={id}>
                <Link to={to} {...((search ? { search } : {}) as object)} className="hp-room-row press" data-card={id}>
                  <span className="hp-room-icon" aria-hidden="true">
                    <Icon size={20} />
                  </span>
                  <span className="hp-room-text">
                    <strong>{label}</strong>
                    {(waiting || states[id] || FROM_SUMMARY.has(id)) && <StateLine state={states[id]} waiting={waiting} />}
                  </span>
                  {id === 'details' && taxMissing && <MissingMark size={20} label={t('hosted.taxIdentity.neededToIssue')} />}
                  {faces.length > 1 && (
                    <span className="hp-room-faces" aria-hidden="true">
                      {faces.map((name, i) => (
                        <span key={i} className="hp-avatar">
                          {initialsOf(name)}
                        </span>
                      ))}
                    </span>
                  )}
                  <span className="hp-you-row-tail" aria-hidden="true">
                    ›
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    );
  };

  return (
    <div data-testid="business-page">
      <header className="hp-business-head">
        <ProfileLogo profile={profile} />
        <div>
          <h1 dir="auto">{bizName(profile)}</h1>
          {profile.managedInMalafat && (
            <p className="hp-title-with-mark">
              <MalafatMark size={16} />
              <span>{t('hosted.profilePage.managedByFirm')}</span>
            </p>
          )}
        </div>
      </header>
      {/* MUT-2507: the business's own page, for a person who can sign in to it */}
      {me.user.identity && (
        <a href={sharedPageUrl(profile.id)} onClick={() => trackSharedPageOpened('business')} className="hp-room hp-room-row hp-business-shared press">
          <span className="hp-room-text">
            <strong>{t('hosted.nav.business.sharedPage')}</strong>
          </span>
          <span className="hp-you-row-tail" aria-hidden="true">
            ›
          </span>
        </a>
      )}
      <div className={rise ? 'hp-rooms hp-rooms--rise' : 'hp-rooms'}>
        {oneColumn
          ? BUSINESS_GROUPS.map((group, i) => room(group, i))
          : COLUMNS.map((column, c) => (
              <div key={c} className="hp-room-column">
                {column.map((group, i) => room(group, c + i * 2))}
              </div>
            ))}
      </div>
      {copiesOpen && copiesOn && (
        <InvoiceCopiesDrawer
          profileId={profile.id}
          onClose={() => setCopiesOpen?.(false)}
          onOpenItem={(invoice) => void navigate({ to: `/p/${profile.id}/owed/invoices`, search: { invoice } } as never)}
        />
      )}
    </div>
  );
}

/** The state line holds its height while it waits and when there is nothing to say, so no row moves under a finger. */
function StateLine({ state, waiting }: { state: CardState | undefined; waiting: boolean }) {
  return (
    <span className="hp-room-state">
      {waiting ? <span className="hp-room-wait" aria-hidden="true" /> : state && <small data-tone={state.tone}>{state.ltr ? <bdi dir="ltr">{state.text}</bdi> : state.text}</small>}
    </span>
  );
}
