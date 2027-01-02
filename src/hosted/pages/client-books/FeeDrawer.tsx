import { useId, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { ProfileBanner } from '../../components/ProfileBanner';
import { useToast } from '../../components/Toast';
import { useAttemptKey } from '../../data/attemptKey';
import { useAddClientCharge, useSetClientFee, useSetCustomerLink } from '../../data/clientFeesQueries';
import { useCustomerDirectory } from '../../data/queries';
import { api } from '../../api/client';
import { formatMonth } from './feesFormat';
import { CADENCES, chargeBody, chargeFormValid, feeBody, feeFormOf, feeFormValid, feeRefusal, matchCustomers, monthOptions, type BillingRow, type ChargeForm, type FeeForm, type FeeRefusal } from './feesRules';
import { useShownName } from '../../data/businessName';

/**
 * MUT-1730 (ux F3, wireframe A): one client's Fees drawer on `?view=fees&fee=<profileId>`. Three sections: the
 * customer in the office's books (first, B10), the fee (cadence, amount, start, billing day) and a one-off charge.
 * A fee with no link can't be saved: Save stays disabled and the link section turns rose. A refusal is a banner at
 * the top, never a toast.
 */
interface Props {
  row: BillingRow;
  officeProfileId: string;
  officeCurrency: Currency;
  today: string;
  onClose: () => void;
  onSaved: (profileId: string) => void;
}

export function FeeDrawer({ row, officeProfileId, officeCurrency, today, onClose, onSaved }: Props) {
  const bizName = useShownName();
  const { t, language } = useLanguage();
  const showToast = useToast();
  const formId = useId();
  const currency = row.fee?.currency ?? officeCurrency;
  const [banner, setBanner] = useState<FeeRefusal | null>(null);
  const [form, setForm] = useState<FeeForm>(() => feeFormOf(row.fee, today));
  const [charge, setCharge] = useState<ChargeForm>({ label: '', amount: '' });
  const setFee = useSetClientFee();
  const addCharge = useAddClientCharge();
  const chargeAttempt = useAttemptKey();
  const set = (patch: Partial<FeeForm>) => setForm((f) => ({ ...f, ...patch }));

  const valid = feeFormValid(form, currency, row.linked);
  const submitFee = (event: FormEvent) => {
    event.preventDefault();
    const body = feeBody(form, currency);
    if (!body || !row.linked) return;
    setBanner(null);
    setFee.mutate(
      { profileId: row.profileId, body },
      {
        onSuccess: () => {
          showToast(t('hosted.fees.saved'));
          onSaved(row.profileId);
        },
        onError: (error) => setBanner(feeRefusal(error)),
      },
    );
  };

  const submitCharge = () => {
    const body = chargeBody(charge, currency);
    if (!body) return;
    setBanner(null);
    addCharge.mutate(
      { profileId: row.profileId, body, idempotencyKey: chargeAttempt.keyFor({ id: row.profileId, ...body }) },
      {
        onSuccess: () => {
          chargeAttempt.succeeded();
          setCharge({ label: '', amount: '' });
          showToast(t('hosted.fees.oneOff.added'));
        },
        onError: (error) => setBanner(feeRefusal(error)),
      },
    );
  };

  const saving = setFee.isPending;
  return (
    <Drawer
      title={t('hosted.fees.drawer.title', { client: bizName(row) })}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={!valid} aria-disabled={saving || undefined} data-testid="fee-save">
            {saving ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      }
    >
      {banner && <ProfileBanner banner={{ tone: 'error', key: banner.key, ...(banner.month ? { vars: { month: formatMonth(banner.month, language) } } : {}) }} />}
      <LinkSection row={row} officeProfileId={officeProfileId} onRefused={(error) => setBanner(feeRefusal(error))} onChanged={() => setBanner(null)} />
      <form id={formId} onSubmit={submitFee} noValidate>
        <section className="hp-fee-section" aria-labelledby={`${formId}-fee`}>
          <h3 id={`${formId}-fee`} className="hp-fee-heading">
            {t('hosted.fees.cols.fee')}
          </h3>
          <SegmentedControl<FeeForm['cadence']>
            labelledBy={`${formId}-fee`}
            value={form.cadence}
            onChange={(cadence) => set({ cadence })}
            options={[...CADENCES, 'NONE' as const].map((value) => ({ value, label: t(`hosted.fees.cadence.${value}`) }))}
          />
          {form.cadence !== 'NONE' && (
            <>
              <div className="form-group">
                <label className="form-label" htmlFor={`${formId}-amount`}>
                  {t('hosted.fees.amount')} · {currency}
                </label>
                <input id={`${formId}-amount`} className="input" inputMode="decimal" dir="ltr" value={form.amount} onChange={(e) => set({ amount: e.target.value })} data-testid="fee-amount" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor={`${formId}-start`}>
                  {t('hosted.fees.starts')}
                </label>
                <select id={`${formId}-start`} className="input" value={form.startMonth} onChange={(e) => set({ startMonth: e.target.value })} data-testid="fee-start">
                  {[...new Set([form.startMonth, ...monthOptions(today)])].sort().map((month) => (
                    <option key={month} value={month}>
                      {formatMonth(month, language)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor={`${formId}-day`}>
                  {t('hosted.fees.billingDay')}
                </label>
                <input id={`${formId}-day`} className="input" type="number" min={1} max={28} inputMode="numeric" dir="ltr" value={form.billingDay} onChange={(e) => set({ billingDay: e.target.value })} data-testid="fee-day" />
              </div>
            </>
          )}
        </section>
      </form>
      <section className="hp-fee-section" aria-labelledby={`${formId}-one`}>
        <h3 id={`${formId}-one`} className="hp-fee-heading">
          {t('hosted.fees.oneOff.title')}
        </h3>
        <div className="form-group">
          <label className="form-label" htmlFor={`${formId}-label`}>
            {t('hosted.fees.oneOff.descr')}
          </label>
          <input id={`${formId}-label`} className="input" dir="auto" value={charge.label} onChange={(e) => setCharge({ ...charge, label: e.target.value })} data-testid="charge-label" />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={`${formId}-camount`}>
            {t('hosted.fees.amount')} · {currency}
          </label>
          <input id={`${formId}-camount`} className="input" inputMode="decimal" dir="ltr" value={charge.amount} onChange={(e) => setCharge({ ...charge, amount: e.target.value })} data-testid="charge-amount" />
        </div>
        <Button type="button" variant="secondary" disabled={!chargeFormValid(charge, currency, row.linked) || addCharge.isPending} onClick={submitCharge} data-testid="charge-add">
          {t('hosted.fees.oneOff.add')}
        </Button>
      </section>
    </Drawer>
  );
}

function LinkSection({ row, officeProfileId, onRefused, onChanged }: { row: BillingRow; officeProfileId: string; onRefused: (error: unknown) => void; onChanged: () => void }) {
  const { t } = useLanguage();
  const link = useSetCustomerLink();
  const directory = useCustomerDirectory(officeProfileId);
  const attempt = useAttemptKey();
  const [picking, setPicking] = useState(false);
  const [typed, setTyped] = useState('');
  const linkedName = row.customerId ? directory.data?.get(row.customerId)?.name : undefined;
  const choices = matchCustomers([...(directory.data?.values() ?? [])].filter((c) => c.status === 'ACTIVE'), typed, { name: row.name, taxId: null });

  const choose = (customerId: string | null) => {
    onChanged();
    link.mutate(
      { profileId: row.profileId, customerId, officeProfileId },
      { onSuccess: () => setPicking(false), onError: onRefused },
    );
  };
  const createAndLink = async () => {
    onChanged();
    try {
      const created = await api.createCustomer(officeProfileId, { name: row.name, kind: 'BUSINESS' }, attempt.keyFor({ name: row.name }));
      attempt.succeeded();
      choose(created.id);
    } catch (error) {
      onRefused(error);
    }
  };

  return (
    <section className={`hp-fee-section${row.linked ? '' : ' hp-fee-unlinked'}`} aria-label={t('hosted.fees.link.heading')} data-testid="fee-link">
      <h3 className="hp-fee-heading">{t('hosted.fees.link.heading')}</h3>
      {row.linked && !picking && (
        <p className="hp-fee-linked">
          <bdi dir="auto" data-testid="fee-linked-name">
            {linkedName ?? '…'}
          </bdi>
          <span className="hp-fee-actions">
            <Button type="button" variant="secondary" onClick={() => setPicking(true)} data-testid="fee-link-change">
              {t('hosted.fees.link.change')}
            </Button>
            <Button type="button" variant="secondary" disabled={link.isPending} onClick={() => choose(null)} data-testid="fee-link-unlink">
              {t('hosted.fees.link.unlink')}
            </Button>
          </span>
        </p>
      )}
      {row.linked && !picking && row.customerId && (
        <Link to="/p/$profileId/clients/$customerId" params={{ profileId: officeProfileId, customerId: row.customerId }} data-testid="fee-link-open">
          {t('hosted.fees.link.open')} ›
        </Link>
      )}
      {!row.linked && !picking && (
        <Button type="button" onClick={() => setPicking(true)} data-testid="fee-link-link">
          {t('hosted.fees.link.link')}
        </Button>
      )}
      {picking && (
        <div className="hp-fee-picker">
          <input className="input" dir="auto" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} aria-label={t('hosted.fees.link.heading')} data-testid="fee-link-search" />
          <ul className="hp-fee-choices">
            {choices.map((c) => (
              <li key={c.id}>
                <button type="button" className="hp-fee-choice press" disabled={link.isPending || c.id === row.customerId} onClick={() => choose(c.id)} data-testid="fee-link-choice">
                  <bdi dir="auto">{c.name}</bdi>
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="hp-fee-choice press" onClick={() => void createAndLink()} data-testid="fee-link-new">
                {t('hosted.fees.link.new', { client: row.name })}
              </button>
            </li>
          </ul>
        </div>
      )}
    </section>
  );
}
