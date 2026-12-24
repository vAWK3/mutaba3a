import { useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { ApiError, type BusinessPaperLink, type BusinessPaperRow, type HostedProfile } from '../../api/client';
import { formatDay, todayLocalISO } from '../../format/dates';
import { paperBadge, paperLabel, paperReady } from '../../data/paperRules';
import { openPaperFile, usePaperLinks, usePapers, useRevokePaperLink } from '../../data/paperQueries';
import { AddPaperType } from './AddPaperType';
import { useOnline } from '../../data/useOnline';
import { useToast } from '../Toast';
import { PaperEditDrawer } from './PaperEditDrawer';
import { PaperShareDrawer } from './PaperShareDrawer';
import './papers.css';

/**
 * MUT-2224 (epic MUT-2005, server MUT-2012, W3 final): the profile's Business papers section. One quiet row per standard
 * kind; the only coloured state is expiring (30 days out) or expired. Owners and co-owners add, replace, share and
 * remove; an accountant reads and opens (no share, no remove, no links list). The server's 404 (flag off) shows nothing.
 * MUT-2400: custom types follow the fixed ones. `office` is the accountant's view of a client (on the client's details
 * page): it reads, and with a writing grant adds a document type by name.
 */
export function PapersSection({ profile, office, heading }: { profile: HostedProfile; office?: { canWrite: boolean }; heading?: string }) {
  const { t } = useLanguage();
  const online = useOnline();
  const writes = !office && profile.owned === true;
  const papers = usePapers(profile.id);
  const [editing, setEditing] = useState<string | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);

  if (papers.isPending) return <p className="hp-muted" aria-live="polite">{t('common.loading')}</p>;
  if (papers.isError) {
    if (papers.error instanceof ApiError && papers.error.status === 404) return null;
    return (
      <div className="hp-banner hp-banner-error" role="alert">
        <span>{t('hosted.papers.loadErr')}</span>
        <Button type="button" variant="ghost" size="sm" onClick={() => void papers.refetch()}>
          {t('hosted.papers.retry')}
        </Button>
      </div>
    );
  }
  const rows: BusinessPaperRow[] = [...papers.data.items, ...(papers.data.custom ?? [])];
  const rowOf = (kind: string): BusinessPaperRow | undefined => rows.find((r) => r.kind === kind);
  return (
    <div className="hp-papers" data-testid="papers-section">
      {heading && <h2 className="hp-papers-heading">{heading}</h2>}
      {!online && <p className="hp-banner hp-banner-info" role="status">{t('hosted.papers.offline')}</p>}
      <ul className="hp-papers-list">
        {rows.map((row) => (
          <PaperRow key={row.kind} profileId={profile.id} row={row} writes={writes} onEdit={() => setEditing(row.kind)} onShare={() => setSharing(row.kind)} />
        ))}
      </ul>
      {office?.canWrite && <AddPaperType profileId={profile.id} />}
      {writes && <ActiveLinks profileId={profile.id} rows={rows} />}
      {editing && rowOf(editing) && <PaperEditDrawer profileId={profile.id} row={rowOf(editing)!} onClose={() => setEditing(null)} />}
      {sharing && rowOf(sharing) && <PaperShareDrawer profileId={profile.id} row={rowOf(sharing)!} onClose={() => setSharing(null)} />}
    </div>
  );
}

function PaperRow({ profileId, row, writes, onEdit, onShare }: { profileId: string; row: BusinessPaperRow; writes: boolean; onEdit: () => void; onShare: () => void }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const label = paperLabel(row, language);
  const today = todayLocalISO();
  const badge = paperBadge(row, today);
  const ready = paperReady(row);
  const expiresOn = row.paper?.expiresOn ?? null;
  const open = () => void openPaperFile(profileId, row.kind).catch(() => showToast(t('hosted.papers.openErr')));
  const sub = !row.paper ? null : !ready ? t('hosted.papers.checking') : badge === null ? (expiresOn ? t('hosted.papers.until', { date: formatDay(expiresOn, language) }) : null) : null;
  return (
    <li className="hp-paper-row" data-testid={`paper-${row.kind}`} data-state={row.state}>
      <div className="hp-paper-main">
        {ready ? (
          <button type="button" className="hp-link-button hp-paper-name" onClick={open}>
            {label}
          </button>
        ) : (
          <span className="hp-paper-name">{label}</span>
        )}
        {sub && <span className="hp-paper-sub">{sub}</span>}
      </div>
      {badge && (
        <Badge variant={badge.tone === 'error' ? 'error' : 'warning'} data-testid="paper-badge">
          {badge.kind === 'expired' ? t('hosted.papers.expired', { date: formatDay(expiresOn!, language) }) : badge.days === 0 ? t('hosted.papers.expiresToday') : tp('hosted.papers.expiresIn', badge.days)}
        </Badge>
      )}
      {writes && (
        <div className="hp-paper-actions">
          {row.paper ? (
            <>
              <Button type="button" variant="secondary" size="sm" onClick={onShare} disabled={!ready} data-testid="paper-share-open">
                {t('hosted.papers.share')}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={onEdit} data-testid="paper-edit">
                {t('hosted.papers.edit')}
              </Button>
            </>
          ) : (
            <Button type="button" variant="secondary" size="sm" onClick={onEdit} data-testid="paper-add">
              {t('hosted.papers.add')}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function ActiveLinks({ profileId, rows }: { profileId: string; rows: BusinessPaperRow[] }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const links = usePaperLinks(profileId);
  const revoke = useRevokePaperLink(profileId);
  const items: BusinessPaperLink[] = [...(links.data?.items ?? []), ...(links.data?.custom ?? [])];
  if (items.length === 0) return null;
  const nameOf = (link: BusinessPaperLink) => {
    const row = rows.find((r) => r.kind === link.kind);
    return row ? paperLabel(row, language) : link.kind;
  };
  return (
    <section className="hp-papers-links" aria-labelledby="hp-papers-links-title">
      <h3 id="hp-papers-links-title">{t('hosted.papers.active')}</h3>
      <ul className="hp-papers-list">
        {items.map((link) => (
          <li key={link.id} className="hp-paper-link-row" data-testid="paper-link">
            <div className="hp-paper-main">
              <span className="hp-paper-name">{nameOf(link)}</span>
              <span className="hp-paper-sub">
                {t('hosted.papers.opened', { count: link.openCount })} · {t('hosted.papers.ends', { date: formatDay(link.expiresAt.slice(0, 10), language) })}
              </span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              isLoading={revoke.isPending && revoke.variables === link.id}
              onClick={() => revoke.mutate(link.id, { onSuccess: () => showToast(t('hosted.papers.stopped'), { tone: 'info' }) })}
              data-testid="paper-link-stop"
            >
              {t('hosted.papers.stop')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
