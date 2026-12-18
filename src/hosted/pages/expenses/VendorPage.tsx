import { useEffect, useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { api, type Currency, type ExpenseListItem } from '../../api/client';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useEntityExpenses, useExpenseCategories } from '../../data/expenseQueries';
import { VENDOR_TABS, yearTotals, type VendorTab } from '../../data/entityHomes';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay, todayInZone } from '../../format/dates';
import { profileKey, useProfile } from '../../session/me';
import { PageHeader } from '../views/shared';

/**
 * MUT-2251 (pick A, entity-home rule): a vendor's own page, shaped like a client's. Ledger: what was spent with it, this
 * year's total per currency; Documents: its expenses that carry a receipt or bill; Details: name, tax ID ("No tax ID" is
 * shown here only, never in a flow), contact and the category its next expense starts with. A row opens the expense.
 */
export function VendorPage({ vendorId, tab, setTab }: { vendorId: string; tab: VendorTab; setTab: (next: { tab?: VendorTab }) => void }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const vendor = useQuery({ queryKey: profileKey(profile.id, 'vendor', vendorId), queryFn: () => api.vendor(profile.id, vendorId) });
  const expenses = useEntityExpenses(profile.id, { vendorId });
  useEffect(() => {
    void trackPortal('entity_home_opened', { entity: 'vendor' });
  }, []);
  return (
    <QueryView queries={[vendor]} data={vendor.data} loading={<Skeleton strip />}>
      {(v) => (
        <div className="hp-vendor-page" data-testid="vendor-page">
          <Link className="hp-link-button" to="/p/$profileId/expenses" params={{ profileId: profile.id }}>
            ‹ {t('hosted.vendorPage.back')}
          </Link>
          <PageHeader title={v.name} />
          <SegmentedTabs<VendorTab> className="hp-tabs" options={VENDOR_TABS.map((value) => ({ value, label: t(`hosted.vendorPage.tabs.${value}`) }))} value={tab} onChange={(next) => setTab({ tab: next === 'ledger' ? undefined : next })} />
          {tab === 'details' ? (
            <VendorDetails registrationNo={v.registrationNo} phone={v.phone} email={v.email} categoryId={v.lastCategoryId} />
          ) : (
            <QueryView queries={[expenses]} data={expenses.data} loading={<Skeleton />}>
              {(items) => <VendorExpenses items={tab === 'documents' ? items.filter((e) => e.firstReceipt) : items} all={items} more={expenses.hasNextPage ? () => void expenses.fetchNextPage() : null} documents={tab === 'documents'} />}
            </QueryView>
          )}
        </div>
      )}
    </QueryView>
  );
}

function VendorExpenses({ items, all, more, documents }: { items: ExpenseListItem[]; all: ExpenseListItem[]; more: (() => void) | null; documents: boolean }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const today = todayInZone(profile.timezone);
  // The year's total only once every expense is loaded: a partial sum would read as the whole.
  const totals = useMemo(() => (more ? [] : yearTotals(all, today)), [all, more, today]);
  return (
    <>
      {!documents && totals.length > 0 && (
        <div className="hp-strip" role="group" aria-label={t('hosted.vendorPage.thisYear')}>
          {totals.map((m) => (
            <div className="hp-stat" key={m.currency}>
              <span className="hp-stat-label">{t('hosted.vendorPage.thisYear')}</span>
              <span className="hp-stat-value">
                <DecimalAmount value={m.total} currency={m.currency} />
              </span>
            </div>
          ))}
        </div>
      )}
      {items.length === 0 ? (
        <p className="hp-muted">{t(documents ? 'hosted.vendorPage.noDocuments' : 'hosted.vendorPage.noExpenses')}</p>
      ) : (
        <ul className="hp-matter-entries" data-testid="vendor-expenses">
          {items.map((e) => (
            <li key={e.id}>
              <Link to="/p/$profileId/expenses" params={{ profileId: profile.id }} search={{ expense: e.id } as never}>
                <span dir="auto">{e.title ?? e.vendor ?? '—'}</span>
                <span className="hp-muted"> · {formatDay(e.occurredOn, language)}</span>
              </Link>
              <DecimalAmount value={e.amount} currency={e.currency as Currency} />
            </li>
          ))}
        </ul>
      )}
      {more && (
        <Button type="button" size="sm" variant="secondary" onClick={more}>
          {t('hosted.vendorPage.more')}
        </Button>
      )}
    </>
  );
}

function VendorDetails({ registrationNo, phone, email, categoryId }: { registrationNo: string | null; phone: string | null; email: string | null; categoryId: string | null }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const categories = useExpenseCategories(profile.id);
  const category = categoryId ? categories.data?.find((c) => c.id === categoryId)?.name : undefined;
  return (
    <dl className="hp-facts" data-testid="vendor-details">
      <dt>{t('hosted.vendorPage.taxId')}</dt>
      <dd dir="ltr">{registrationNo ?? <span data-testid="vendor-no-tax-id">{t('hosted.vendorPage.noTaxId')}</span>}</dd>
      {phone && (
        <>
          <dt>{t('hosted.vendorPage.phone')}</dt>
          <dd dir="ltr">{phone}</dd>
        </>
      )}
      {email && (
        <>
          <dt>{t('hosted.vendorPage.email')}</dt>
          <dd dir="ltr">{email}</dd>
        </>
      )}
      {category && (
        <>
          <dt>{t('hosted.vendorPage.category')}</dt>
          <dd dir="auto">{category}</dd>
        </>
      )}
    </dl>
  );
}
