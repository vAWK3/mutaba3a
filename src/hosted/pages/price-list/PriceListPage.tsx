import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { ApiError, apiErrorReason, type Currency, type HostedProfile } from '../../api/client';
import { trackPriceList } from '../../analytics/priceListAnalytics';
import { Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { useCanIssue } from '../../data/issuingAccess';
import { useIssuedDocuments } from '../../data/issuedQueries';
import { useIssuer } from '../../data/issuingQueries';
import { allNames, recentLinesOf, type DocLanguage, type SavedItem } from '../../data/priceList';
import { useSavedItemMutations, useSavedItems } from '../../data/savedItemQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { useBusinessBack } from '../../shell/nav/useBusinessBack';
import { PageHeader, useBackTo } from '../views/shared';
import { offers } from '../../data/jurisdiction';
import { PriceItemDrawer } from './PriceItemDrawer';
import './priceList.css';

/**
 * MUT-2217 (epic MUT-2005, W2 B + C): the Price list, a page under Income. The suggestions sit on top (lines typed three
 * times or more in your documents, each with Save), then Active / Archived with a search; a row opens its drawer.
 * Archive keeps old documents' lines and gives an Undo. Personal profiles and a server without SAVED_ITEMS never reach it.
 */
export function PriceListPage({ profile }: { profile: HostedProfile }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const toast = useToast();
  const back = useBusinessBack(useBackTo('income'));
  const writable = useCanIssue(profile);
  const issuer = useIssuer(profile.id);
  const docLanguage = (issuer.data?.defaultLanguage ?? 'he') as DocLanguage;
  const [archived, setArchived] = useState(false);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<SavedItem | 'new' | null>(null);
  const list = useSavedItems(profile.id, { q, includeArchived: archived });
  const active = useSavedItems(profile.id, {});
  const docs = useIssuedDocuments(profile.id, {});
  const mutations = useSavedItemMutations(profile.id);
  const items = (list.data?.items ?? []).filter((i) => (archived ? Boolean(i.archivedAt) : !i.archivedAt));
  const suggestions = recentLinesOf(docs.data?.items ?? [], active.data?.items ?? []).slice(0, 3);
  const save = (index: number) => {
    const s = suggestions[index];
    if (!s) return;
    mutations.create.mutate(
      { fromLine: { description: s.description, language: docLanguage, kind: s.kind, unitPrice: s.unitPrice, currency: s.currency as Currency, pricesIncludeVat: s.pricesIncludeVat, vatExempt: s.vatExempt } },
      {
        onSuccess: () => {
          trackPriceList('saved_item_created', { source: 'suggestion' });
          toast(t('hosted.priceList.savedToast'));
        },
        onError: (e) => toast(e instanceof ApiError && apiErrorReason(e) === 'SAVED_ITEM_EXISTS' ? t('hosted.priceList.exists') : t('hosted.priceList.failed')),
      },
    );
  };
  const archive = (item: SavedItem) =>
    mutations.archive.mutate(item.id, {
      onSuccess: () => {
        trackPriceList('saved_item_archived');
        toast(t('hosted.priceList.archivedToast', { name: allNames(item, docLanguage)[0] ?? '' }), { action: { label: t('hosted.priceList.undo'), onAction: () => mutations.restore.mutate(item.id) }, motion: 'undo' });
      },
      onError: () => toast(t('hosted.priceList.failed')),
    });
  return (
    <>
      <PageHeader title={t('hosted.priceList.title')} back={back}>
        {writable && (
          <Button variant="primary" size="sm" onClick={() => setEditing('new')} data-testid="price-list-new">
            {t('hosted.priceList.newItem')}
          </Button>
        )}
      </PageHeader>
      <div className="hp-price-list" data-testid="price-list">
        {writable && suggestions.length > 0 && !archived && (
          <section className="hp-price-list-suggest" aria-label={t('hosted.priceList.suggestedTitle')} data-testid="price-list-suggestions">
            {suggestions.map((s, i) => (
              <div key={`${s.description}|${s.unitPrice}`} className="hp-price-list-row">
                <span className="hp-price-list-main">
                  <span dir="auto">{s.description}</span>
                  <span className="hp-muted">{tp('hosted.priceList.suggested', s.count)}</span>
                </span>
                <bdi className="hp-price-list-price">{formatDecimal(s.unitPrice, s.currency as Currency, language)}</bdi>
                <Button variant="secondary" size="sm" isLoading={mutations.create.isPending} onClick={() => save(i)} data-testid="price-list-suggestion-save">
                  {t('hosted.priceList.save')}
                </Button>
              </div>
            ))}
          </section>
        )}
        <div className="hp-price-list-bar">
          <div className="hp-doc-chips" role="group" aria-label={t('hosted.priceList.title')}>
            <button type="button" className="hp-doc-chip" aria-pressed={!archived} onClick={() => setArchived(false)} data-testid="price-list-active">
              {t('hosted.priceList.active')}
            </button>
            <button type="button" className="hp-doc-chip" aria-pressed={archived} onClick={() => setArchived(true)} data-testid="price-list-archived">
              {t('hosted.priceList.archived')}
            </button>
          </div>
          <Input label={t('hosted.priceList.search')} id="hp-price-list-q" value={q} dir="auto" onChange={(e) => setQ(e.target.value)} />
        </div>
        {list.isPending ? (
          <Skeleton />
        ) : list.isError ? (
          <div role="alert">
            <p className="hp-banner hp-banner-error">{t('hosted.priceList.unreachable')}</p>
            <Button variant="secondary" onClick={() => void list.refetch()}>
              {t('hosted.priceList.retry')}
            </Button>
          </div>
        ) : items.length === 0 ? (
          <p className="hp-muted" data-testid="price-list-empty">
            {archived || q ? t('hosted.priceList.noMatch') : t('hosted.priceList.empty')}
          </p>
        ) : (
          <ul className="hp-price-list-rows">
            {items.map((item) => (
              <li key={item.id}>
                <button type="button" className="hp-price-list-row" onClick={() => setEditing(item)} data-testid="price-list-item">
                  <span className="hp-price-list-main">
                    <span dir="auto">{allNames(item, docLanguage)[0]}</span>
                    <span className="hp-muted">
                      {[t(`hosted.priceList.kind.${item.kind}`), item.vatExempt ? t('hosted.priceList.vatExempt') : t('hosted.priceList.vatStandard'), item.unit, tp('hosted.priceList.used', item.useCount)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <bdi className="hp-price-list-price">{formatDecimal(item.unitPrice, item.currency as Currency, language)}</bdi>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {editing && <PriceItemDrawer profileId={profile.id} {...(offers(profile, 'STATUTORY_VAT') ? {} : { defaultCurrency: profile.defaultCurrency })} item={editing === 'new' ? null : editing} writable={writable} docLanguage={docLanguage} onClose={() => setEditing(null)} onArchive={archive} />}
    </>
  );
}
