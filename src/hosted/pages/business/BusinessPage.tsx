import type { ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useT } from '../../../lib/i18n/core';
import type { HostedProfile } from '../../api/client';
import { InvoiceCopiesDrawer } from '../../components/invoices/InvoiceCopiesDrawer';
import { MissingMark } from '../../components/MissingMark';
import { ProfileConversationRow } from '../../conversations/ProfileConversationRow';
import { useCopiesMayShow, useInvoiceCopies } from '../../data/invoiceCopiesQueries';
import { priceListOn } from '../../data/priceList';
import { isSubmitter } from '../../data/roleAccess';
import { useMe } from '../../session/me';
import { profilePagePath } from '../../shell/youRoutes';
import { useProfileRows } from '../profile/useProfileRows';
import { PageHeader } from '../views/shared';
import { businessCards, type BusinessCard } from './businessCards';
import './business.css';

/**
 * Business (MUT-2540, epic MUT-2445): everything about the organization, one card per thing, each opening the page it
 * always had. It replaces the way in behind the business's name, which now only switches. A card the person's role or the
 * server doesn't allow is not there.
 */
export function BusinessPage({ profile, copiesOpen = false, setCopiesOpen }: { profile: HostedProfile; copiesOpen?: boolean; setCopiesOpen?: (open: boolean) => void }) {
  const t = useT();
  const me = useMe();
  const { rows, taxMissing, valueOf } = useProfileRows(profile);
  const copiesOn = useCopiesMayShow(profile);
  const copies = useInvoiceCopies(profile.id, copiesOn);
  // As its row on the old Invoices page: only once the server has an address, and gone where it answers that copies are off
  const hasCopies = copiesOn && Boolean(copies.data?.address);
  const navigate = useNavigate();
  const groups = businessCards(rows, priceListOn(me.user.features) && !isSubmitter(profile), hasCopies);
  const card = (id: BusinessCard['id']): { to: string; label: string; sub?: ReactNode; search?: { entry: 'business' } | { copies: 1 } } => {
    if (id === 'team') return { to: `/p/${profile.id}/firm`, label: t('hosted.profilePage.sections.firm') };
    if (id === 'copies') return { to: `/p/${profile.id}/business`, label: t('hosted.moneyPages.copies'), sub: copies.data?.enabled ? <bdi dir="ltr">{copies.data.address}</bdi> : undefined, search: { copies: 1 } };
    if (id === 'priceList') return { to: `/p/${profile.id}/price-list`, label: t('hosted.priceList.title') };
    return { to: profilePagePath(profile.id, profile.id, id), label: t(`hosted.profilePage.sections.${id}`), sub: valueOf(id), search: { entry: 'business' } };
  };
  return (
    <div data-testid="business-page">
      <PageHeader title={profile.name} />
      {/* The conversation with the accountant was behind the business's name too */}
      <ProfileConversationRow profile={profile} />
      {groups.map(({ group, cards }) => (
        <section key={group} className="hp-business-group" aria-labelledby={`hp-business-${group}`}>
          <h2 id={`hp-business-${group}`}>{t(`hosted.nav.business.${group}`)}</h2>
          <ul className="hp-business-cards">
            {cards.map((id) => {
              const { to, label, sub, search } = card(id);
              return (
                <li key={id}>
                  <Link to={to} {...((search ? { search } : {}) as object)} className="hp-business-card press" data-card={id}>
                    <strong>{label}</strong>
                    {id === 'business' && taxMissing ? <MissingMark size={20} label={t('hosted.taxIdentity.neededToIssue')} /> : sub && <small>{sub}</small>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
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
