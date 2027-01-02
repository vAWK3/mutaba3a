import { useEffect, useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { api, type Bill, type Currency, type ExpenseListItem } from '../../api/client';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useEntityExpenses, useExpenseCategories } from '../../data/expenseQueries';
import { yearTotals, type VendorTab } from '../../data/entityHomes';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { BillDrawer } from '../../components/bills/BillDrawer';
import { BillStatusBadge } from '../../components/BillStatusBadge';
import { billsVisible, billsWritable } from '../../data/billRules';
import { canAddClient } from '../../data/incomeAffordances';
import { useCursorList } from '../../data/queries';
import { useAllCheques } from '../../data/chequeQueries';
import type { SearchWriteOptions } from '../../data/filters';
import { ChequeDrawer } from '../cheques/ChequeDrawer';
import { useChequesPlace } from '../cheques/chequesPlace';
import { chequeStateKey, orderCheques } from '../cheques/chequesRules';
import { useSuppliersPlace } from '../suppliers/suppliersRules';
import { asksSupplierCountry, SupplierCountry } from '../suppliers/SupplierCountry';
import type { VendorSearch } from '../suppliers/vendorSearch';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay, todayInZone } from '../../format/dates';
import { profileKey, useProfile, useWriteGate } from '../../session/me';
import { PageHeader } from '../views/shared';

/**
 * MUT-2251 (pick A, entity-home rule): a vendor's own page, shaped like a client's. Ledger: what was spent with it, this
 * year's total per currency; Documents: its expenses that carry a receipt or bill; Details: name, tax ID ("No tax ID" is
 * shown here only, never in a flow), contact and the category its next expense starts with. A row opens the expense.
 */
export function VendorPage({ vendorId, search, setSearch }: { vendorId: string; search: VendorSearch; setSearch: (next: VendorSearch, options?: SearchWriteOptions) => void }) {
  const profile = useProfile();
  const { t } = useLanguage();
  // MUT-2551: with the Suppliers page, back leads there, and records open over this page so closing returns here.
  const place = useSuppliersPlace(profile);
  const chequesPlace = useChequesPlace(profile);
  const { writable } = useWriteGate();
  const vendor = useQuery({ queryKey: profileKey(profile.id, 'vendor', vendorId), queryFn: () => api.vendor(profile.id, vendorId) });
  const expenses = useEntityExpenses(profile.id, { vendorId });
  const bills = place && billsVisible(profile);
  const cheques = place && chequesPlace;
  const tabs: VendorTab[] = ['ledger', 'documents', ...(bills ? ['bills' as const] : []), ...(cheques ? ['cheques' as const] : []), 'details'];
  const tab: VendorTab = tabs.find((value) => value === search.tab) ?? 'ledger';
  const base: VendorSearch = tab === 'ledger' ? {} : { tab };
  const openRecord = (record: VendorSearch) => setSearch({ ...base, ...record }, { push: true });
  const close = () => setSearch(base);
  const billsWrite = billsWritable(profile, writable);
  useEffect(() => {
    void trackPortal('entity_home_opened', { entity: 'vendor' });
  }, []);
  return (
    <QueryView queries={[vendor]} data={vendor.data} loading={<Skeleton strip />}>
      {(v) => (
        <div className="hp-vendor-page" data-testid="vendor-page">
          <Link className="hp-link-button" to={(place ? `/p/${profile.id}/suppliers` : `/p/${profile.id}/expenses`) as never}>
            ‹ {t(place ? 'hosted.suppliers.title' : 'hosted.vendorPage.back')}
          </Link>
          <PageHeader title={v.name} />
          <SegmentedTabs<VendorTab> className="hp-tabs" options={tabs.map((value) => ({ value, label: t(TAB_LABEL[value]) }))} value={tab} onChange={(next) => setSearch(next === 'ledger' ? {} : { tab: next })} />
          {tab === 'details' ? (
            <VendorDetails vendorId={v.id} country={v.country} writable={writable && profile.role !== 'SUBMITTER'} registrationNo={v.registrationNo} phone={v.phone} email={v.email} categoryId={v.lastCategoryId} />
          ) : tab === 'bills' ? (
            <VendorBills vendorId={vendorId} onOpen={(bill) => openRecord({ bill })} />
          ) : tab === 'cheques' ? (
            <VendorCheques vendorId={vendorId} open={search.cheque} onOpen={(cheque) => openRecord({ cheque })} onClose={close} writable={writable && profile.access.capture === 'read-write'} />
          ) : (
            <QueryView queries={[expenses]} data={expenses.data} loading={<Skeleton />}>
              {(items) => (
                <VendorExpenses items={tab === 'documents' ? items.filter((e) => e.firstReceipt) : items} all={items} more={expenses.hasNextPage ? () => void expenses.fetchNextPage() : null} documents={tab === 'documents'} onOpen={place ? (expense) => openRecord({ expense }) : null} />
              )}
            </QueryView>
          )}
          {place && search.expense && (
            <ExpenseDrawer
              key={search.expense}
              profileId={profile.id}
              timezone={profile.timezone}
              mode="edit"
              expenseId={search.expense}
              onClose={close}
              onDeleted={close}
              canAddClient={canAddClient(profile, writable)}
              readOnly={!writable}
              firm={profile.business}
              submitter={profile.role === 'SUBMITTER'}
              approvalOn={profile.requireApproval}
              defaultCurrency={profile.defaultCurrency}
            />
          )}
          {bills && search.bill && (
            <BillDrawer
              key={search.bill}
              profile={profile}
              billId={search.bill}
              pane={search.billPane}
              canWrite={billsWrite}
              readOnly={!writable}
              onPane={(billPane) => setSearch({ ...base, bill: search.bill!, ...(billPane ? { billPane } : {}) })}
              onClose={close}
              onDeleted={close}
            />
          )}
        </div>
      )}
    </QueryView>
  );
}

const TAB_LABEL: Record<VendorTab, string> = {
  ledger: 'hosted.vendorPage.tabs.ledger',
  documents: 'hosted.vendorPage.tabs.documents',
  bills: 'hosted.bills.tab',
  cheques: 'hosted.chequesPage.title',
  details: 'hosted.vendorPage.tabs.details',
};

/** MUT-2551: the supplier's bills, open and paid. */
function VendorBills({ vendorId, onOpen }: { vendorId: string; onOpen: (billId: string) => void }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const today = todayInZone(profile.timezone);
  const bills = useCursorList<Bill>(profileKey(profile.id, 'bills', 'vendor', vendorId), (cursor) => api.bills(profile.id, { vendorId, limit: 50, ...(cursor ? { cursor } : {}) }));
  return (
    <QueryView queries={[bills]} data={bills.data} loading={<Skeleton />}>
      {(items) =>
        items.length === 0 ? (
          <p className="hp-muted">{t('hosted.bills.empty.title')}</p>
        ) : (
          <>
            <ul className="hp-matter-entries" data-testid="vendor-bills">
              {items.map((bill) => (
                <li key={bill.id}>
                  <button type="button" className="hp-link-button" onClick={() => onOpen(bill.id)}>
                    <span dir="auto">{bill.title ?? bill.vendor}</span>
                    <span className="hp-muted"> · {formatDay(bill.dueDate, language)}</span>
                  </button>
                  <BillStatusBadge bill={bill} today={today} />
                  <DecimalAmount value={bill.amount} currency={bill.currency} />
                </li>
              ))}
            </ul>
            {bills.hasNextPage && (
              <Button type="button" size="sm" variant="secondary" onClick={() => void bills.fetchNextPage()}>
                {t('hosted.vendorPage.more')}
              </Button>
            )}
          </>
        )
      }
    </QueryView>
  );
}

/** MUT-2551: the cheques written to this supplier; a row opens the cheque's record. */
function VendorCheques({ vendorId, open, onOpen, onClose, writable }: { vendorId: string; open: string | undefined; onOpen: (chequeId: string) => void; onClose: () => void; writable: boolean }) {
  const profile = useProfile();
  const { t, language } = useLanguage();
  const today = todayInZone(profile.timezone);
  const list = useAllCheques(profile.id, 'ISSUED');
  return (
    <QueryView queries={[list]} data={list.data} loading={<Skeleton />}>
      {(all) => {
        const items = orderCheques(all.filter((c) => c.counterparty?.id === vendorId));
        const record = items.find((c) => c.id === open);
        return (
          <>
            {items.length === 0 ? (
              <p className="hp-muted">{t('hosted.chequesPage.empty')}</p>
            ) : (
              <ul className="hp-matter-entries" data-testid="vendor-cheques">
                {items.map((c) => (
                  <li key={c.id}>
                    <button type="button" className="hp-link-button" onClick={() => onOpen(c.id)}>
                      {t('hosted.cheques.cheque')} <bdi dir="ltr">{c.number}</bdi>
                      <span className="hp-muted"> · {formatDay(c.maturityOn, language)} · {t(chequeStateKey(c))}</span>
                    </button>
                    <DecimalAmount value={c.amount} currency={c.currency} />
                  </li>
                ))}
              </ul>
            )}
            {record && <ChequeDrawer key={record.id} profile={profile} row={record} today={today} writable={writable} onClose={onClose} onFailed={() => void list.refetch()} />}
          </>
        );
      }}
    </QueryView>
  );
}

function VendorExpenses({ items, all, more, documents, onOpen }: { items: ExpenseListItem[]; all: ExpenseListItem[]; more: (() => void) | null; documents: boolean; onOpen: ((expenseId: string) => void) | null }) {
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
              {onOpen ? (
                <button type="button" className="hp-link-button" onClick={() => onOpen(e.id)}>
                  <span dir="auto">{e.title ?? e.vendor ?? '—'}</span>
                  <span className="hp-muted"> · {formatDay(e.occurredOn, language)}</span>
                </button>
              ) : (
                <Link to="/p/$profileId/expenses" params={{ profileId: profile.id }} search={{ expense: e.id } as never}>
                  <span dir="auto">{e.title ?? e.vendor ?? '—'}</span>
                  <span className="hp-muted"> · {formatDay(e.occurredOn, language)}</span>
                </Link>
              )}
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

function VendorDetails({ vendorId, country, writable, registrationNo, phone, email, categoryId }: { vendorId: string; country: string | null; writable: boolean; registrationNo: string | null; phone: string | null; email: string | null; categoryId: string | null }) {
  const profile = useProfile();
  const { t } = useLanguage();
  const categories = useExpenseCategories(profile.id);
  const category = categoryId ? categories.data?.find((c) => c.id === categoryId)?.name : undefined;
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (next: string) => api.updateVendor(profile.id, vendorId, { country: next || null }),
    onSuccess: (vendor) => client.setQueryData(profileKey(profile.id, 'vendor', vendorId), vendor),
  });
  return (
    <>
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
    {asksSupplierCountry(profile) && (
      <div className="form-group">
        <SupplierCountry id="supplier-country" value={(save.isPending ? save.variables : country) ?? ''} disabled={!writable || save.isPending} onChange={(next) => save.mutate(next)} />
        {save.isError && (
          <p className="form-error" role="alert">
            {t('hosted.cheques.errors.failed')}
          </p>
        )}
      </div>
    )}
    </>
  );
}
