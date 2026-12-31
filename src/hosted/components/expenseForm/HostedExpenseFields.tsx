import { offeredCurrencies } from '../../data/currencyChoice';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMattersOn } from '../../session/mattersOn';
import { Controller, useWatch } from 'react-hook-form';
import { ExpenseFormFields, type ExpenseFormHintField } from '../../../components/expenses/ExpenseFormFields';
import { useLanguage } from '../../../lib/i18n/core';
import { moneyDateCeiling, todayInZone, todayLocalISO } from '../../format/dates';
import { ClientPicker } from '../ClientPicker';
import { ProjectPicker } from '../ProjectPicker';
import { VendorPicker } from '../VendorPicker';
import { autofillWords, offeredCategoryId, undoVendorAccept, vendorPickFills, type VendorAccept, type VendorPickFills } from '../../lib/vendorPick';
import { useVendorChips } from '../../data/expenseQueries';
import { decimalToMinorString } from '../../format/minor';
import { modeOfRanking, trackSuggestionAccepted, trackSuggestionShown, type SuggestionMode } from '../../analytics/vendorSuggestions';
import { VendorSuggestionChips } from './VendorSuggestionChips';
import type { Currency, ExpenseAllocationCheck, VendorSuggestion } from '../../api/client';
import { asPaidAnswer, effectiveDueOn, type PaidFormValue } from '../../data/paidHow';
import { termDaysOf } from '../../data/billRules';
import { useOptionalProfile } from '../../session/me';
import { ExpenseAllocationNumberRow } from './ExpenseAllocationNumberRow';
import { useAllocationFill } from './useAllocationFill';
import { problemLine } from '../../lib/allocationProblem';
import { PaidHowRow } from './PaidHowRow';
import { ChequeBlock } from '../cheques/ChequeBlock';
import type { ChequeDraft } from '../cheques/chequeForm';
import { PaymentAccountLine } from '../paymentAccounts/PaymentAccountLine';
import { accountKindOf, mayManageAccounts } from '../../data/paymentAccountRules';
import { useVendorLastPayment } from '../../data/paymentAccountQueries';
import { offers } from '../../data/jurisdiction';
import { ExpenseVatFields } from './ExpenseVatFields';
import { RowSwitch } from '../YouRows';
import { trackPortal } from '../../analytics/portalAnalytics';
import { CategoryPicker } from '../categoryPicker/CategoryPicker';
import { useCategorySetup } from '../categoryPicker/useCategorySetup';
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
  /** MUT-2472: the Event line (`InGroupsLine`), shown under the Project field. */
  eventLine?: ReactNode;
  profileId: string;
  timezone?: string;
  /** The client and matter fields offer Add «name» (`canAddClient(profile)`, MUT-286/318). */
  canAddClient?: boolean;
  readOnly?: boolean;
  idPrefix?: string;
  /** MUT-260: lines under the fields a receipt's suggestion filled. */
  hints?: Partial<Record<HostedExpenseHintField, ReactNode>>;
  /** MUT-1792: the date the reader found none for, said under it (no "filled" mark). */
  unreadHints?: Partial<Record<ExpenseFormHintField, ReactNode>>;
  /** MUT-302 (AC3), MUT-960: the VAT row shows on a business profile (`profile.business`, ADR-512). */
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
  paidHow?: { unpaidOffered: boolean; onUnpaid?: () => void; hint?: string; surface?: 'expense' | 'review'; /** MUT-1424: Cheque grows the cheque block (a new expense, CHEQUES on). */ cheque?: boolean };
  /**
   * MUT-1031 (ADR-525): suggest vendors for this entry: up to three chips under the empty Vendor input, the vendor's category
   * as a chip under Category, and a ranked list on focus. On for the drawer's new expense only; the receipt review and an
   * edit leave it off, and nothing changes there.
   */
  vendorSuggestions?: boolean;
  /** MUT-1576: read from a bank transfer confirmation: the name is who was paid, not a supplier. */
  payee?: boolean;
  /** MUT-574: the saved expense's kept allocation check (an edit); only a problem shows, under the number. */
  keptCheck?: ExpenseAllocationCheck | null;
  /** MUT-2138: which form the category picker's New category is used in (the `category_created` event). */
  categoryPlace?: 'expense_form' | 'receipt_review';
}

/** The amount typed so far, as the API's minor units; undefined while empty or not a valid amount. */
function amountMinorOf(amount: string, currency: string): string | undefined {
  const minor = amount ? decimalToMinorString(amount, currency as Currency) : null;
  return minor ?? undefined;
}

/** A value that follows `value` after `ms` of quiet (the amount while typing). */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

const AMOUNT_SETTLE_MS = 300;

/** MUT-303: the values a vendor's defaults put in the form, so they can be said and later replaced. */
export type VendorFilled = { currency?: string; vatTreatment?: string; categoryId?: string };

export function HostedExpenseFields({ expenseForm, eventLine, profileId, timezone, canAddClient = false, readOnly = false, idPrefix = 'hosted-expense', hints, unreadHints, firm = false, allocationNumberNeeded = false, prefillDefaults = false, readFields, vendorFilled: keptFilled, onVendorFill, paidHow, vendorSuggestions = false, keptCheck = null, categoryPlace = 'expense_form', payee = false }: HostedExpenseFieldsProps) {
  const { t, language } = useLanguage();
  const mattersOn = useMattersOn();
  const categorySetup = useCategorySetup();
  const { form, categories, labels, clientFlash, picks, unpaid, vendorOrigin } = expenseForm;
  const profile = useOptionalProfile();
  const termDays = termDaysOf(profile ?? {});
  // MUT-574 phase 2: Fill beside the allocation number, and the "Doesn't match" lines under the fields that differ.
  const allocationFill = useAllocationFill(form, profile, readOnly);
  // MUT-1473: the vendor picked from the saved ones; its last payment answers "As last time".
  const [pickedVendorId, setPickedVendorId] = useState<string | null>(null);
  const lastPayment = useVendorLastPayment(profileId, pickedVendorId).data;
  const { control, formState, getValues, setValue, getFieldState } = form;
  const [selectedClientId, selectedCurrency, allocationNumber, occurredAt, paidWith, paymentAccountId, amountValue, vendorValue, categoryValue, selectedProjectId] = useWatch({ control, name: ['clientId', 'currency', 'allocationNumber', 'occurredAt', 'paidWith', 'paymentAccountId', 'amount', 'vendor', 'categoryId', 'projectId'] });
  // MUT-303: what a picked vendor filled, for the "from this vendor" line while the field still holds it.
  const [ownFilled, setOwnFilled] = useState<VendorFilled>({});
  const vendorFilled = keptFilled ?? ownFilled;
  const recordFill = (fills: VendorFilled) => (onVendorFill ? onVendorFill(fills) : setOwnFilled((prev) => ({ ...prev, ...fills })));
  const { vendor: vendorHint, allocationNumber: allocationHint, vat: vatHint, ...fieldHints } = hints ?? {};
  const changed = (name: 'currency' | 'vatTreatment' | 'vatRate' | 'amount') => {
    const state = getFieldState(name);
    return state.isDirty || state.isTouched;
  };

  // MUT-1031: the suggestions. `suggest` is the drawer's new expense; chips are asked for only while Vendor is empty.
  const suggest = vendorSuggestions && !readOnly;
  const vendorText = (vendorValue ?? '').trim();
  const settledAmount = useSettled(amountValue ?? '', AMOUNT_SETTLE_MS);
  const context = {
    on: /^\d{4}-\d{2}-\d{2}$/.test(occurredAt ?? '') ? occurredAt : todayLocalISO(),
    amountMinor: amountMinorOf(settledAmount, selectedCurrency),
    currency: settledAmount ? (selectedCurrency as Currency) : undefined,
  };
  const chips = useVendorChips(profileId, context, suggest && vendorText === '');
  const [accept, setAccept] = useState<VendorAccept | null>(null);
  const [autofill, setAutofill] = useState('');
  const [pickedVendor, setPickedVendor] = useState<VendorSuggestion | null>(null);
  const activeAccept = accept && accept.name === vendorText ? accept : null;
  const shownCounted = useRef(false);
  const countShown = (count: number, mode: SuggestionMode) => {
    if (shownCounted.current) return;
    shownCounted.current = true;
    trackSuggestionShown(count, mode);
  };
  const chipsReady = chips.status === 'ready' && chips.items.length > 0;
  const chipCount = chips.status === 'ready' ? chips.items.length : 0;
  const chipMode = chips.status === 'ready' ? modeOfRanking(chips.ranking) : 'recent';
  useEffect(() => {
    if (suggest && chipsReady) countShown(chipCount, chipMode);
  }, [suggest, chipsReady, chipCount, chipMode]);

  /** Puts a vendor's defaults in the form (only into empty, untouched fields) and says what it filled. */
  const applyVendorPick = (vendor: VendorSuggestion, withAmount: boolean): VendorPickFills => {
    const values = getValues();
    // A VAT the last picked vendor filled is this pick's to replace (review #9), as on the phone.
    const vendorsVat = vendorFilled.vatTreatment !== undefined && values.vatTreatment === vendorFilled.vatTreatment;
    const fills = vendorPickFills({
      vendor,
      categories: categories ?? [],
      values: { ...values, vatTreatment: vendorsVat ? '' : values.vatTreatment },
      locked: { currency: !!readFields?.currency || changed('currency'), vat: !!readFields?.vat || changed('vatTreatment') || changed('vatRate'), amount: changed('amount') },
      firm,
      prefillDefaults,
      withAmount,
    });
    // The category is the person's to change later, so it is dirty; the rest are not, so a later receipt reading may replace them (MUT-303).
    if (fills.categoryId) setValue('categoryId', fills.categoryId, { shouldDirty: true });
    if (fills.currency) setValue('currency', fills.currency);
    if (fills.amount) setValue('amount', fills.amount);
    if (fills.vatTreatment) {
      setValue('vatTreatment', fills.vatTreatment);
      setValue('vatRate', fills.vatRate ?? '');
    }
    if (fills.currency || fills.vatTreatment) recordFill({ ...(fills.currency ? { currency: fills.currency } : {}), ...(fills.vatTreatment ? { vatTreatment: fills.vatTreatment } : {}) });
    return fills;
  };
  const putBack = (back: VendorPickFills) => {
    for (const [name, value] of Object.entries(back)) setValue(name as keyof VendorPickFills, value as never);
  };
  const acceptChip = (vendor: VendorSuggestion, rank: number) => {
    // Another chip while one is lit: the lit one's fills go back first.
    if (activeAccept) putBack(undoVendorAccept(activeAccept, getValues()));
    const previousCurrency = getValues('currency');
    setPickedVendorId(vendor.id);
    setPickedVendor(vendor);
    const filled = applyVendorPick(vendor, true);
    setValue('vendor', vendor.name, { shouldDirty: true });
    setAccept({ vendorId: vendor.id, name: vendor.name, filled, previousCurrency });
    setAutofill(autofillWords(filled));
    vendorOrigin.current = { source: 'suggestion', name: vendor.name };
    trackSuggestionAccepted(rank, 'vendor');
  };
  const undoChip = () => {
    if (!activeAccept) return;
    putBack(undoVendorAccept(activeAccept, getValues()));
    setValue('vendor', '', { shouldDirty: true });
    setAccept(null);
    setAutofill('');
    setPickedVendorId(null);
    setPickedVendor(null);
    vendorOrigin.current = null;
  };
  // The vendor's category as one chip under Category, when a known vendor is set and the category is still empty.
  const knownVendor = [pickedVendor, ...(chips.status === 'ready' ? chips.items : [])].find((v) => v && v.name === vendorText) ?? null;
  const categoryOffer = suggest && !categoryValue && knownVendor ? offeredCategoryId(knownVendor, categories ?? []) : null;
  const categoryOfferName = categoryOffer ? (categories?.find((c) => c.id === categoryOffer)?.name ?? '') : '';

  // MUT-1420 (D8): the vendor's last answer is pre-selected, only from that evidence and only into an untouched row; saved
  // with the person's own Save.
  const lastAnswer = asPaidAnswer(lastPayment?.paidWith) || null;
  useEffect(() => {
    if (!paidHow || !lastAnswer || getFieldState('paidWith').isDirty || getValues('paidWith')) return;
    setValue('paidWith', lastAnswer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastAnswer]);

  const projectFieldNode = (
  <>
      <label className="form-label" htmlFor={`${idPrefix}-matter`}>
        {t(mattersOn ? 'hosted.mattersPage.either' : 'hosted.expenses.drawer.matter')}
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
            onUseCustomer={(id) => setValue('clientId', id, { shouldDirty: true })}
          />
        )}
      />
      {formState.errors.projectId && <p className="form-error">{formState.errors.projectId.message}</p>}
    </>
  );

  // MUT-2137: Assign to a customer. Off by default; on when the expense already has a customer or a project (the switch follows the
  // form until the person flips it). Off drops the customer and matter, said under the switch until saved; on again brings
  // them back. Saving sends null for both (the edit body already does).
  const [assign, setAssign] = useState<boolean | null>(null);
  const [dropped, setDropped] = useState<{ clientId: string; projectId: string } | null>(null);
  const assignOn = assign ?? Boolean(selectedClientId || selectedProjectId);
  const toggleAssign = () => {
    const next = !assignOn;
    setAssign(next);
    if (!next) {
      const values = getValues();
      setDropped(values.clientId || values.projectId ? { clientId: values.clientId ?? '', projectId: values.projectId ?? '' } : null);
      setValue('clientId', '', { shouldDirty: true });
      setValue('projectId', '', { shouldDirty: true });
    } else if (dropped) {
      setValue('clientId', dropped.clientId, { shouldDirty: true });
      setValue('projectId', dropped.projectId, { shouldDirty: true });
      setDropped(null);
    }
    void trackPortal('expense_client_switch_toggled', { on: next, place: categoryPlace });
  };
  const assignField = (
    <>
      <RowSwitch label={t('hosted.expenses.drawer.assign')} on={assignOn} inert={readOnly} onToggle={toggleAssign} {...(dropped ? { sub: t('hosted.expenses.drawer.assignRemoved') } : {})} />
      {assignOn && (
        <>
          <div className="form-group">
            <label className="form-label" htmlFor={`${idPrefix}-client`}>
              {t('hosted.expenses.drawer.assignClient')}
            </label>
            <Controller
              name="clientId"
              control={control}
              render={({ field }) => <ClientPicker id={`${idPrefix}-client`} profileId={profileId} value={field.value || ''} onChange={field.onChange} placeholder={t('hosted.expenses.drawer.clientPlaceholder')} canCreate={canAddClient} flashSignal={clientFlash} onCreatingChange={picks.track} />}
            />
            {formState.errors.clientId && <p className="form-error">{formState.errors.clientId.message}</p>}
          </div>
          <div className="form-group">{projectFieldNode}</div>
        </>
      )}
      {/* An expense is in an event with or without a customer. */}
      {eventLine}
    </>
  );

  return (
    <>
      <div className="hp-autofill-scope hp-autofill-fields" data-autofill={autofill || undefined}>
      <ExpenseFormFields
        control={control}
        dateMax={moneyDateCeiling(timezone ? todayInZone(timezone) : todayLocalISO())}
        errors={formState.errors}
        categories={categories ?? []}
        currencyOptions={offeredCurrencies(profile, selectedCurrency)}
        amountInputMode="decimalText"
        labels={labels}
        hints={fieldHints}
        unreadHints={{ ...unreadHints, ...(allocationFill.lines.amount ? { amount: allocationFill.lines.amount } : {}), ...(allocationFill.lines.date ? { date: allocationFill.lines.date } : {}) }}
        assignField={categorySetup ? assignField : undefined}
        renderCategory={
          categorySetup
            ? (field) => (
                <div data-suggested={field.suggested}>
                  <CategoryPicker profileId={profileId} id={field.id} value={field.value} onChange={field.onChange} onBlur={field.onBlur} invalid={field.invalid} place={categoryPlace} canCreate={!readOnly} disabled={readOnly} />
                </div>
              )
            : undefined
        }
        categoryAddon={
          categoryOffer ? (
            <button
              type="button"
              className="hp-vendor-chip hp-vendor-category-chip"
              title={t('hosted.expenses.drawer.vendorChip', { name: categoryOfferName })}
              aria-label={t('hosted.expenses.drawer.vendorChip', { name: categoryOfferName })}
              onClick={() => {
                setValue('categoryId', categoryOffer, { shouldDirty: true });
                setAutofill('category');
                trackSuggestionAccepted(1, 'category');
              }}
            >
              <bdi className="hp-vendor-chip-name">{categoryOfferName}</bdi>
            </button>
          ) : undefined
        }
        vendorField={
          <>
            <label className="form-label" htmlFor={`${idPrefix}-vendor`}>
              {t(payee ? 'hosted.cheques.fields.payeeName' : 'hosted.expenses.drawer.vendor')}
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
                    context={suggest ? context : undefined}
                    categories={categories}
                    onListShown={suggest ? countShown : undefined}
                    onPick={(vendor, info) => {
                      setPickedVendorId(vendor.id);
                      setPickedVendor(vendor);
                      // Nothing typed before the pick: a suggestion taken from the ranked list, with its usual amount (MUT-1031).
                      const fromList = suggest && !info.typed;
                      const filled = applyVendorPick(vendor, fromList);
                      setAccept(null);
                      setAutofill(autofillWords(filled));
                      vendorOrigin.current = { source: fromList ? 'suggestion' : 'picked', name: vendor.name };
                      if (fromList) trackSuggestionAccepted(info.rank, 'vendor');
                    }}
                    placeholder={t('hosted.expenses.drawer.vendorPlaceholder')}
                    disabled={readOnly}
                  />
                )}
              />
            </div>
            {suggest && chips.status === 'ready' && (vendorText === '' || activeAccept) && chips.items.length > 0 && (
              <VendorSuggestionChips items={chips.items} activeId={activeAccept?.vendorId ?? null} showAmounts={(amountValue ?? '') === ''} onAccept={acceptChip} onUndo={undoChip} />
            )}
            {vendorHint && (
              <p className="form-hint" data-hint-for="vendor">
                {vendorHint}
              </p>
            )}
            {allocationFill.lines.issuer && <p className="form-hint">{allocationFill.lines.issuer}</p>}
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
        projectField={<>{projectFieldNode}{eventLine}</>}
      />
      </div>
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
      {paidHow?.cheque && profile && !unpaid.on && paidWith === 'CHEQUE' && (
        <div className="form-group" data-testid="expense-cheque-block">
          <ChequeBlock
            profileId={profileId}
            direction="ISSUED"
            currency={(selectedCurrency ?? 'ILS') as Currency}
            drafts={expenseForm.cheque.drafts}
            onChange={(update) =>
              expenseForm.cheque.setDrafts((current) => {
                const next: ChequeDraft[] = typeof update === 'function' ? update(current) : update;
                const known = new Set(current.map((d) => d.key));
                return next.map((d) => (known.has(d.key) ? d : { ...d, drawerName: d.drawerName || (vendorValue ?? '').trim(), amount: d.amount || (amountValue ?? '') }));
              })
            }
            errors={expenseForm.cheque.errors}
            blockError={expenseForm.cheque.blockError}
            max={1}
            disabled={readOnly}
            compare={{ paying: amountValue ?? '', supplier: (vendorValue ?? '').trim() || null, handedOn: occurredAt, onUseAmount: (said) => setValue('amount', said, { shouldDirty: true }) }}
          />
        </div>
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
      {firm && <ExpenseVatFields
          form={form}
          idPrefix={idPrefix}
          readOnly={readOnly}
          hint={
            vatHint || allocationFill.lines.vat ? (
              <>
                {vatHint}
                {allocationFill.lines.vat}
              </>
            ) : undefined
          }
        />}
      {/* MUT-557: Israeli invoices carry it, so it shows on ILS (and whenever one is already there). */}
      {firm && ((selectedCurrency === 'ILS' && offers(profile, 'CLEARANCE')) || Boolean(allocationNumber)) && (
        <ExpenseAllocationNumberRow form={form} idPrefix={idPrefix} readOnly={readOnly} hint={allocationHint} needed={allocationNumberNeeded && !allocationNumber} fill={allocationFill} keptProblem={problemLine(t, keptCheck, language)} />
      )}
    </>
  );
}
