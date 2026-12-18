import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason, type Currency } from '../../api/client';
import { trackPriceList } from '../../analytics/priceListAnalytics';
import type { DocLanguage, SaveCandidate } from '../../data/priceList';
import { useSavedItemMutations } from '../../data/savedItemQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { useToast } from '../Toast';
import '../../pages/price-list/priceList.css';

/**
 * MUT-2217 (epic MUT-2005, W2 C): after Issue, one sheet offers the typed lines for the price list, all ticked.
 * Save adds the ticked ones (one already there counts as saved); Not now closes. Never blocks the issued document.
 */
export function SaveForNextSheet({ profileId, language, currency, candidates, onDone }: { profileId: string; language: DocLanguage; currency: Currency; candidates: readonly SaveCandidate[]; onDone: () => void }) {
  const { t, language: portalLanguage } = useLanguage();
  const toast = useToast();
  const mutations = useSavedItemMutations(profileId);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set(candidates.map((_, i) => i)));
  const [saving, setSaving] = useState(false);
  const toggle = (i: number) =>
    setTicked((s) => {
      const next = new Set(s);
      if (!next.delete(i)) next.add(i);
      return next;
    });
  const save = async () => {
    setSaving(true);
    const results = await Promise.allSettled(
      [...ticked].sort((a, b) => a - b).map((i) => {
        const c = candidates[i]!;
        return mutations.create
          .mutateAsync({ fromLine: { description: c.description, language, kind: c.kind, unitPrice: c.unitPrice, currency, pricesIncludeVat: c.pricesIncludeVat, vatExempt: c.vatExempt } })
          .then(() => trackPriceList('saved_item_created', { source: 'after_issue' }));
      }),
    );
    const failed = results.filter((r) => r.status === 'rejected' && !(r.reason instanceof ApiError && apiErrorReason(r.reason) === 'SAVED_ITEM_EXISTS')).length;
    setSaving(false);
    if (failed > 0) {
      toast(t('hosted.priceList.failed'));
      return;
    }
    toast(t('hosted.priceList.savedToast'));
    onDone();
  };
  return (
    <div className="hp-save-next" data-testid="save-for-next">
      <h3 className="hp-save-next-title">{t('hosted.priceList.saveForNext')}</h3>
      <ul className="hp-save-next-list">
        {candidates.map((c, i) => (
          <li key={`${c.description}|${c.unitPrice}`}>
            <label className="hp-save-next-row">
              <input type="checkbox" checked={ticked.has(i)} onChange={() => toggle(i)} data-testid="save-for-next-line" />
              <span dir="auto" className="hp-save-next-name">{c.description}</span>
              <bdi className="hp-line-desc-chip">{formatDecimal(c.unitPrice, currency, portalLanguage)}</bdi>
            </label>
          </li>
        ))}
      </ul>
      <div className="drawer-footer-right">
        <Button type="button" variant="secondary" onClick={onDone} data-testid="save-for-next-skip">
          {t('hosted.priceList.notNow')}
        </Button>
        <Button type="button" onClick={() => void save()} isLoading={saving} disabled={ticked.size === 0} keepLabelWhileLoading data-testid="save-for-next-save">
          {t('hosted.priceList.save')}
        </Button>
      </div>
    </div>
  );
}
