import type { ReactNode } from 'react';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { usePrefersReducedMotion } from '../../../lib/motion/mediaQuery';
import type { Currency, WithoutBucketCurrency } from '../../api/client';
import type { CategoryRow } from '../../data/expenseGroups';
import { DecimalAmount } from '../../format/DecimalAmount';
import { ShowMore } from '../../pages/views/shared';
import { Drawer } from '../Drawer';
import { CategoryBars } from '../groups/CategoryBars';
import './documentFirst.css';

/**
 * MUT-1652 (MUT-1650 D8, option A): the bucket's drawer. A currency switch only with more than one currency, the big
 * total and count of the chosen one, its categories as ranked bars with % (`CategoryBars`, expenses only), then the rows
 * of that currency, each with its own actions (`BucketItem`). The same drawer serves Without receipt and Without document.
 */
export interface BucketDrawerProps {
  title: string;
  currencies: readonly WithoutBucketCurrency[];
  shown: WithoutBucketCurrency;
  onCurrency: (currency: Currency) => void;
  countText: string;
  /** Null for income, which has no categories. */
  categories: CategoryRow[] | null;
  listLabel: string;
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
  onClose: () => void;
  /** MUT-1662: every currency's total big and stacked, no switch (Written off lists all its items). */
  stacked?: boolean;
  children: ReactNode;
}

export function BucketDrawer({ title, currencies, shown, onCurrency, countText, categories, listLabel, hasMore, loadingMore, onMore, onClose, stacked = false, children }: BucketDrawerProps) {
  const { t } = useLanguage();
  const reducedMotion = usePrefersReducedMotion();
  const currency = shown.currency as Currency;
  return (
    <Drawer title={title} onClose={onClose} closeLabel={t('common.close')}>
      <div className="hp-bucket-drawer" data-testid="bucket-drawer">
        {!stacked && currencies.length > 1 && (
          <SegmentedTabs<Currency>
            label={t('hosted.documentFirst.currency')}
            options={currencies.map((c) => ({ value: c.currency as Currency, label: c.currency }))}
            value={currency}
            onChange={onCurrency}
          />
        )}
        <div className="hp-bucket-head">
          {stacked ? (
            <div className="hp-bucket-stack">
              {currencies.map((c) => (
                <DecimalAmount key={c.currency} className="hp-bucket-big" value={c.total} currency={c.currency as Currency} />
              ))}
            </div>
          ) : (
            <>
              <DecimalAmount className="hp-bucket-big" value={shown.total} currency={currency} />
              <span className="hp-bucket-meta">{countText}</span>
            </>
          )}
        </div>
        {categories && categories.length > 0 && (
          <section aria-label={t('hosted.documentFirst.byCategory')}>
            <h3 className="hp-bucket-label">{t('hosted.documentFirst.byCategory')}</h3>
            <CategoryBars rows={categories} currency={currency} reducedMotion={reducedMotion} />
          </section>
        )}
        <section aria-label={listLabel}>
          <h3 className="hp-bucket-label">{listLabel}</h3>
          <ul className="hp-bucket-items">{children}</ul>
          <ShowMore hasMore={hasMore} loading={loadingMore} onMore={onMore} />
        </section>
      </div>
    </Drawer>
  );
}

/** One row in the drawer: name and meta first, the amount, then its text buttons, always visible (DESIGN.md list rows). */
export function BucketItem({ name, meta, amount, currency, actions, testId, initial }: { name: string; meta: string; amount: string; currency: Currency; actions: ReactNode; testId: string; initial?: string }) {
  return (
    <li className="hp-bucket-item" data-testid={testId}>
      <span className="hp-bucket-item-main">
        {initial && (
          <span className="hp-bucket-initial" aria-hidden="true">
            {initial}
          </span>
        )}
        <span className="hp-bucket-main">
          <bdi dir="auto" className="hp-bucket-name">
            {name}
          </bdi>
          <span className="hp-bucket-meta">{meta}</span>
        </span>
      </span>
      <DecimalAmount value={amount} currency={currency} />
      {actions && <span className="hp-bucket-actions">{actions}</span>}
    </li>
  );
}
