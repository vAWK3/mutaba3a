import { useState } from 'react';
import { ChevronIcon } from '../../../components/icons/generated';
import { SegmentedTabs } from '../../../components/filters/SegmentedTabs';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, type CustomerPayMethods, type HostedProfile } from '../../api/client';
import { trackPayMethodsChanged } from '../../analytics/payMethodsAnalytics';
import { canEditPayMethods, choosableMethods, hasBank, showsPayMethods } from '../../data/payMethodRules';
import { useCustomerPayMethods, usePayMethods, useSetCustomerPayMethods } from '../../data/payMethodQueries';
import { useOnline } from '../../data/useOnline';
import { useMe } from '../../session/me';
import { Drawer } from '../Drawer';
import { useToast } from '../Toast';
import { PayMethodIcon } from './PayMethodIcon';
import './payMethods.css';

type Mode = 'dflt' | 'diff';

/**
 * MUT-2277 (pick B): a row on the customer page, "Ways to pay · Default ›", opening a drawer with the choice: Default (the
 * business's set) or Different for this customer, with a tick per way the business has on. Owners and co-owners write; the
 * rest read. Nothing shows while the ways do not exist for this profile (flag off, personal): the read answers 404.
 */
export function CustomerPayMethodsRow({ profile, customerId, customerName }: { profile: HostedProfile; customerId: string; customerName: string }) {
  const { t } = useLanguage();
  const features = useMe().user.features;
  const business = usePayMethods(profile.id, showsPayMethods(profile, features));
  const customer = useCustomerPayMethods(profile.id, customerId, business.isSuccess);
  const [open, setOpen] = useState(false);
  if (!business.isSuccess || !customer.isSuccess) return null;
  const kinds = choosableMethods(business.data, customer.data.payMethodIds).filter((m) => customer.data.payMethodIds.includes(m.id));
  const summary = customer.data.custom ? t('hosted.payMethods.diff') : t('hosted.payMethods.dflt');
  return (
    <>
      <button type="button" className="hp-ways-row" onClick={() => setOpen(true)} data-testid="customer-ways-row" data-custom={customer.data.custom}>
        <span>
          {t('hosted.payMethods.title')}
          <br />
          <small>{[summary, ...kinds.map((m) => t(`hosted.payMethods.kind.${m.kind}`))].join(' · ')}</small>
        </span>
        <ChevronIcon className="hp-ways-chevron" />
      </button>
      {open && <CustomerPayMethodsDrawer profile={profile} customerId={customerId} customerName={customerName} onClose={() => setOpen(false)} />}
    </>
  );
}

function CustomerPayMethodsDrawer({ profile, customerId, customerName, onClose }: { profile: HostedProfile; customerId: string; customerName: string; onClose: () => void }) {
  const { t } = useLanguage();
  const online = useOnline();
  const showToast = useToast();
  const business = usePayMethods(profile.id);
  const customer = useCustomerPayMethods(profile.id, customerId);
  const { put, clear } = useSetCustomerPayMethods(profile.id, customerId);
  const writes = canEditPayMethods(profile) && online;
  const failed = () => showToast(t('hosted.payMethods.saveErr'), { tone: 'error' });

  if (!business.data || !customer.data) {
    const error = business.error ?? customer.error;
    return (
      <Drawer title={t('hosted.payMethods.title')} onClose={onClose} closeLabel={t('common.close')}>
        {error && !(error instanceof ApiError && error.status === 404) ? <p className="hp-banner hp-banner-error" role="alert">{t('hosted.payMethods.loadErr')}</p> : <p className="hp-muted" aria-live="polite">{t('common.loading')}</p>}
      </Drawer>
    );
  }
  const current: CustomerPayMethods = customer.data;
  const list = business.data;
  const ways = choosableMethods(list, current.payMethodIds);
  const mode: Mode = current.custom ? 'diff' : 'dflt';

  const record = (ids: string[]) => trackPayMethodsChanged({ scope: 'customer', count: ids.length, hasBank: hasBank(list, ids) });
  const setIds = (ids: string[], undo?: () => void) =>
    put.mutate(ids, {
      onSuccess: () => {
        record(ids);
        if (undo) showToast(t('hosted.payMethods.diff'), { tone: 'info', motion: 'undo', action: { label: t('hosted.remind.undo'), onAction: undo } });
      },
      onError: failed,
    });
  const choose = (next: Mode) => {
    if (next === mode) return;
    if (next === 'diff') return setIds(current.payMethodIds);
    const before = current.payMethodIds;
    clear.mutate(undefined, {
      onSuccess: () => {
        record(ways.filter((m) => m.onByDefault).map((m) => m.id));
        showToast(t('hosted.payMethods.dflt'), { tone: 'info', motion: 'undo', action: { label: t('hosted.remind.undo'), onAction: () => put.mutate(before) } });
      },
      onError: failed,
    });
  };
  const toggle = (id: string) => {
    const ids = current.payMethodIds.includes(id) ? current.payMethodIds.filter((x) => x !== id) : [...current.payMethodIds, id];
    setIds(ways.filter((m) => ids.includes(m.id)).map((m) => m.id));
  };

  return (
    <Drawer title={`${t('hosted.payMethods.title')} · ${customerName}`} onClose={onClose} closeLabel={t('common.close')}>
      <div className="hp-ways-customer" data-testid="customer-ways-drawer">
        {!online && <p className="hp-banner hp-banner-info" role="status">{t('hosted.remind.offline')}</p>}
        {!canEditPayMethods(profile) && <span className="hp-ways-readonly">{t('hosted.payMethods.readOnly')}</span>}
        {ways.length === 0 ? (
          <p className="hp-ways-none">{t('hosted.payMethods.none')}</p>
        ) : (
          <>
            {writes && (
              <SegmentedTabs<Mode>
                label={t('hosted.payMethods.title')}
                options={[
                  { value: 'dflt', label: t('hosted.payMethods.dflt') },
                  { value: 'diff', label: t('hosted.payMethods.diff') },
                ]}
                value={mode}
                onChange={choose}
              />
            )}
            <ul className="hp-ways-ticks" aria-label={t('hosted.payMethods.title')}>
              {ways.map((m) => (
                <li key={m.id}>
                  <label>
                    <input type="checkbox" checked={current.payMethodIds.includes(m.id)} disabled={!writes || mode === 'dflt' || put.isPending} onChange={() => toggle(m.id)} />
                    <PayMethodIcon kind={m.kind} />
                    <span>{t(`hosted.payMethods.kind.${m.kind}`)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Drawer>
  );
}
