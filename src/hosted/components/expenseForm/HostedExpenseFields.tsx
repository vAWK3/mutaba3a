import { useEffect, useState, type ReactNode } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { ExpenseFormFields, type ExpenseFormHintField } from '../../../components/expenses/ExpenseFormFields';
import { useLanguage } from '../../../lib/i18n/core';
import { HOSTED_CURRENCIES } from '../../format/currencies';
import { moneyDateCeiling, todayInZone, todayLocalISO } from '../../format/dates';
import { ClientPicker } from '../ClientPicker';
import { ProjectPicker } from '../ProjectPicker';
import { VendorPicker } from '../VendorPicker';
import { vendorDefaultFills } from '../../lib/vendorDefaults';
import { effectiveDueOn, type PaidFormValue } from '../../data/paidHow';
import { termDaysOf } from '../../data/billRules';
import { useOptionalProfile } from '../../session/me';
import { ExpenseAllocationNumberRow } from './ExpenseAllocationNumberRow';
import { PaidHowRow } from './PaidHowRow';
import { PaymentAccountLine } from '../paymentAccounts/PaymentAccountLine';
import { accountKindOf, mayManageAccounts } from '../../data/paymentAccountRules';
import { useVendorLastPayment } from '../../data/paymentAccountQueries';
import { ExpenseVatRow } from './ExpenseVatRow';
import type { HostedExpenseForm } from './useHostedExpenseForm';

/**
 * The hosted expense form's fields (MUT-260 D6, A9): `components/expenses/ExpenseFormFields` with the portal's vendor
 * typeahead (MUT-254), client and matter pickers in its slots. Extracted from ExpenseDrawer unchanged; the caller
 * owns the `<form>`, so the drawer and the receipt review page each keep their own submit and footer. `idPrefix`
 * names the pickers' ids (the drawer's stay `hosted-expense-*`).
 */
export type HostedExpenseHintField = ExpenseFormHintField | 'vendor' | 'vat' | 'allocationNumber';

export interface HostedExpenseFieldsProps {
  expenseForm: HostedExpenseForm;
  profileId: string;
  timezone?: string;
  /** The client and matter fields offer Add «name» (`canAddClient(profile)`, MUT-286/318). */
  canAddClient?: boolean;
  readOnly?: boolean;
  idPrefix?: string;
  /** MUT-260: lines under the fields a receipt's suggestion filled. */
  hints?: Partial<Record<HostedExpenseHintField, ReactNode>>;
  /** MUT-302 (AC3): the VAT row shows on a firm profile only (`profile.firm`, never the profile type). */
  firm?: boolean;
  /** MUT-557: the receipt reads as an invoice that needs an allocation number and none was read. */
  allocationNumberNeeded?: boolean;
  /**
   * MUT-303 (R4): a picked vendor also fills its last currency and VAT. On for a new expense and a receipt review; off
   * in the edit drawer, where a pick must never change saved money. `readFields` are what the receipt read, never
   * replaced.
   */
  prefillDefaults?: boolean;
  readFields?: { currency?: boolean; vat?: boolean };
  /**
   * MUT-303 (review): what a vendor filled, when the caller keeps it (Receipt Review, where a later reading may replace
   * a vendor's value and the hints live). Without it the fields keep their own record.
   */
  vendorFilled?: VendorFilled;
  onVendorFill?: (fills: VendorFilled) => void;
  /**
   * MUT-1420: ask "How was it paid?" (business profiles; the caller decides). `unpaidOffered` adds Not paid yet, which the
   * caller routes: the drawer keeps its own state (`expenseForm.unpaid`), the receipt review leaves for the bill form
   * (`onUnpaid`).
   */
  paidHow?: { unpaidOffered: boolean; onUnpaid?: () => void; hint?: string; surface?: 'expense' | 'review' };
}

/** MUT-303: the values a vendor's defaults put in the form, so they can be said and later replaced. */
export type VendorFilled = { currency?: string; vatTreatment?: string; categoryId?: string };

export function HostedExpenseFields({ expenseForm, profileId, timezone, canAddClient = false, readOnly = false, idPrefix = 'hosted-expense', hints, firm = false, allocationNumberNeeded = false, prefillDefaults = false, readFields, vendorFilled: keptFilled, onVendorFill, paidHow }: HostedExpenseFieldsProps) {
  const { t } = useLanguage();
  const { form, categories, labels, clientFlash, picks, unpaid } = expenseForm;
  const profile = useOptionalProfile();
  const termDays = termDaysOf(profile ?? {});
  // MUT-1473: the vendor picked from the saved ones; its last payment answers "As last time".
  const [pickedVendorId, setPickedVendorId] = useState<string | null>(null);
  const lastPayment = useVendorLastPayment(profileId, pickedVendorId).data;
  const { control, formState, getValues, setValue, getFieldState } = form;
  const [selectedClientId, selectedCurrency, allocationNumber, occurredAt, paidWith, paymentAccountId] = useWatch({ control, name: ['clientId', 'currency', 'allocationNumber', 'occurredAt', 'paidWith', 'paymentAccountId'] });
  // MUT-303: what a picked vendor filled, for the "from this vendor" line while the field still holds it.
  const [ownFilled, setOwnFilled] = useState<VendorFilled>({});
  const vendorFilled = keptFilled ?? ownFilled;
  const recordFill = (fills: VendorFilled) => (onVendorFill ? onVendorFill(fills) : setOwnFilled((prev) => ({ ...prev, ...fills })));
  const { vendor: vendorHint, allocationNumber: allocationHint, vat: vatHint, ...fieldHints } = hints ?? {};
  const changed = (name: 'currency' | 'vatTreatment' | 'vatRate') => {
    const state = getFieldState(name);
    return state.isDirty || state.isTouched;
  };

  // MUT-1420 (D8): the vendor's last answer is pre-selected, only from that evidence and only into an untouched row; saved
  // with the person's own Save.
  const lastAnswer = lastPayment?.paidWith ?? null;
  useEffect(() => {
    if (!paidHow || !lastAnswer || getFieldState('paidWith').isDirty || getValues('paidWith')) return;
    setValue('paidWith', lastAnswer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastAnswer]);

  return (
    <>
      <ExpenseFormFields
        control={control}
        dateMax={moneyDateCeiling(timezone ? todayInZone(timezone) : todayLocalISO())}
        errors={formState.errors}
        categories={categories ?? []}
        currencyOptions={HOSTED_CURRENCIES}
        amountInputMode="decimalText"
        labels={labels}
        hints={fieldHints}
        vendorField={
          <>
            <label className="form-label" htmlFor={`${idPrefix}-vendor`}>
              {t('hosted.expenses.drawer.vendor')}
            </label>
            <div data-suggested={vendorHint ? 'true' : undefined}>
              <Controller
                name="vendor"
                control={control}
                render={({ field }) => (
                  <VendorPicker
                    id={`${idPrefix}-vendor`}
                    profileId={profileId}
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    onPick={(vendor) => {
                      setPickedVendorId(vendor.id);
                      // The vendor's last category, only into an empty field and never an archived one (MUT-254).
                      const category = categories?.find((c) => c.id === vendor.lastCategoryId);
                      if (!getValues('categoryId') && category && !category.archived) setValue('categoryId', category.id, { shouldDirty: true });
                      if (!prefillDefaults) return;
                      // MUT-303: its last currency and VAT, only into fields nothing read or changed (not dirtied, so a
                      // later receipt reading may still replace them).
                      // A VAT the last picked vendor filled is this pick's to replace (review #9), as on the phone.
                      const values = getValues();
                      const vendorsVat = vendorFilled.vatTreatment !== undefined && values.vatTreatment === vendorFilled.vatTreatment;
                      const fills = vendorDefaultFills(
                        { currency: vendor.lastCurrency, vat: vendor.lastVat },
                        { ...values, vatTreatment: vendorsVat ? '' : values.vatTreatment },
                        { currency: !!readFields?.currency || changed('currency'), vat: !!readFields?.vat || changed('vatTreatment') || changed('vatRate') },
                        firm,
                      );
                      if (fills.currency) setValue('currency', fills.currency);
                      if (fills.vatTreatment) {
                        setValue('vatTreatment', fills.vatTreatment);
                        setValue('vatRate', fills.vatRate ?? '');
                      }
                      if (fills.currency || fills.vatTreatment) recordFill(fills);
                    }}
                    placeholder={t('hosted.expenses.drawer.vendorPlaceholder')}
                    disabled={readOnly}
                  />
                )}
              />
            </div>
            {vendorHint && (
              <p className="form-hint" data-hint-for="vendor">
                {vendorHint}
              </p>
            )}
          </>
        }
        clientField={
          <>
            <label className="form-label" htmlFor={`${idPrefix}-client`}>
              {t('hosted.expenses.drawer.client')}
            </label>
            <Controller
              name="clientId"
              control={control}
              render={({ field }) => (
                <ClientPicker
                  id={`${idPrefix}-client`}
                  profileId={profileId}
                  value={field.value || ''}
                  onChange={field.onChange}
                  placeholder={t('hosted.expenses.drawer.clientPlaceholder')}
                  canCreate={canAddClient}
                  flashSignal={clientFlash}
                  onCreatingChange={picks.track}
                />
              )}
            />
            {formState.errors.clientId && <p className="form-error">{formState.errors.clientId.message}</p>}
          </>
        }
        projectField={
          <>
            <label className="form-label" htmlFor={`${idPrefix}-matter`}>
              {t('hosted.expenses.drawer.matter')}
            </label>
            <Controller
              name="projectId"
              control={control}
              render={({ field }) => (
                <ProjectPicker
                  id={`${idPrefix}-matter`}
                  profileId={profileId}
                  customerId={selectedClientId || undefined}
                  value={field.value || ''}
                  onChange={field.onChange}
                  placeholder={t('hosted.expenses.drawer.matterPlaceholder')}
                  canCreate={canAddClient}
                  currency={selectedCurrency}
                  onCreatingChange={picks.track}
                />
              )}
            />
            {formState.errors.projectId && <p className="form-error">{formState.errors.projectId.message}</p>}
          </>
        }
      />
      {paidHow && (
        <PaidHowRow
          idPrefix={idPrefix}
          value={(paidWith ?? '') as PaidFormValue}
          unpaid={unpaid.on}
          unpaidOffered={paidHow.unpaidOffered}
          disabled={readOnly}
          onPaid={(next) => {
            unpaid.set(false);
            setValue('paidWith', next, { shouldDirty: true });
          }}
          onUnpaid={(on) => {
            if (on && paidHow.onUnpaid) return paidHow.onUnpaid();
            if (on) setValue('paidWith', '', { shouldDirty: true });
            unpaid.set(on);
          }}
          occurredOn={occurredAt}
          dueOn={effectiveDueOn(unpaid.dueOn, occurredAt, termDays)}
          onDue={unpaid.setDueOn}
          hint={paidHow.hint ?? (lastAnswer && paidWith === lastAnswer && !getFieldState('paidWith').isDirty ? t('hosted.paidHow.asLast') : undefined)}
        />
      )}
      {paidHow && profile && !unpaid.on && accountKindOf(paidWith) && (
        <PaymentAccountLine
          key={accountKindOf(paidWith)}
          profileId={profileId}
          kind={accountKindOf(paidWith)!}
          value={paymentAccountId || null}
          onChange={(id) => setValue('paymentAccountId', id ?? '', { shouldDirty: true })}
          canManage={mayManageAccounts(profile)}
          surface={paidHow.surface ?? 'expense'}
          lastAccountId={lastPayment && lastPayment.paidWith === paidWith ? lastPayment.paymentAccountId : null}
          disabled={readOnly}
        />
      )}
      {firm && <ExpenseVatRow form={form} idPrefix={idPrefix} readOnly={readOnly} hint={vatHint} />}
      {/* MUT-557: Israeli invoices carry it, so it shows on ILS (and whenever one is already there). */}
      {firm && (selectedCurrency === 'ILS' || Boolean(allocationNumber)) && (
        <ExpenseAllocationNumberRow form={form} idPrefix={idPrefix} readOnly={readOnly} hint={allocationHint} needed={allocationNumberNeeded && !allocationNumber} />
      )}
    </>
  );
}
