import { useEffect, type ReactNode } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { Select } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { addDays, termChips, termDaysOf } from '../../data/billRules';
import { useOptionalProfile } from '../../session/me';
import { useExpenseCategories } from '../../data/expenseQueries';
import { HOSTED_CURRENCIES } from '../../format/currencies';
import { ExpenseVatRow } from '../expenseForm/ExpenseVatRow';
import type { HostedExpenseForm } from '../expenseForm/useHostedExpenseForm';
import { VendorPicker } from '../VendorPicker';
import { CategoryPicker } from '../categoryPicker/CategoryPicker';
import { useCategorySetup } from '../categoryPicker/useCategorySetup';
import type { BillForm, BillFormValues } from './billForm';
import { DateInput } from '../../../components/ui/DateInput';

/**
 * The bill form's fields (MUT-309, S2/S5/S7): vendor, amount and currency, the VAT row (DR14, firm profiles only, and
 * bills are firm-only), bill date, due date with its 0/30/60-day chips (D5), title, the vendor's invoice no., category
 * and notes. The caller owns the `<form>` and its footer. `locked` (a bill paid in part, B308-11) disables vendor,
 * money and the bill date; `hints` are lines under the fields a receipt's reading filled.
 */
export type BillHintField = 'vendor' | 'amount' | 'currency' | 'issueDate' | 'vat';

export interface BillFieldsProps {
  form: BillForm;
  profileId: string;
  idPrefix?: string;
  locked?: boolean;
  readOnly?: boolean;
  /** The due-date chips; a new bill only. */
  showTerms?: boolean;
  hints?: Partial<Record<BillHintField, ReactNode>>;
}

export function BillFields({ form, profileId, idPrefix = 'hosted-bill', locked = false, readOnly = false, showTerms = false, hints = {} }: BillFieldsProps) {
  const { t } = useLanguage();
  const termDays = termDaysOf(useOptionalProfile() ?? {});
  const { control, formState, setValue, getFieldState } = form;
  const errors = formState.errors;
  const categories = useExpenseCategories(profileId).data ?? [];
  const categorySetup = useCategorySetup();
  const [issueDate, dueDate, categoryId] = useWatch({ control, name: ['issueDate', 'dueDate', 'categoryId'] });
  const disabled = readOnly;
  const moneyDisabled = readOnly || locked;

  // D5: while nobody picked a due date, it follows the bill date (+30 days). The form value only; no React state.
  useEffect(() => {
    if (!showTerms || !issueDate || getFieldState('dueDate').isDirty) return;
    setValue('dueDate', addDays(issueDate, termDays));
  }, [issueDate, showTerms, termDays, getFieldState, setValue]);

  const id = (name: string) => `${idPrefix}-${name}`;
  const error = (name: keyof BillFormValues) => {
    const message = errors[name]?.message;
    return message ? (
      <p className="form-error" id={`${id(name)}-error`}>
        {message.startsWith('hosted.') ? t(message) : message}
      </p>
    ) : null;
  };
  const hint = (name: BillHintField) => (hints[name] ? <p className="form-hint hp-source-caption">{hints[name]}</p> : null);
  const describedBy = (name: keyof BillFormValues) => (errors[name] ? `${id(name)}-error` : undefined);
  const shown = categories.filter((c) => !c.archived || c.id === categoryId);

  return (
    <>
      <div className="form-group">
        <label className="form-label" htmlFor={id('vendor')}>
          {t('hosted.bills.fields.vendor')} *
        </label>
        <Controller
          name="vendor"
          control={control}
          render={({ field }) => (
            <VendorPicker id={id('vendor')} profileId={profileId} value={field.value} onChange={field.onChange} onBlur={field.onBlur} disabled={moneyDisabled} />
          )}
        />
        {error('vendor')}
        {hint('vendor')}
      </div>

      <div className="form-row">
        <div className="form-group">
          <label className="form-label" htmlFor={id('amount')}>
            {t('hosted.bills.fields.amount')} *
          </label>
          <Controller
            name="amount"
            control={control}
            render={({ field }) => (
              <input id={id('amount')} type="text" inputMode="decimal" dir="ltr" className={`input ${errors.amount ? 'input-error' : ''}`} disabled={moneyDisabled} aria-invalid={Boolean(errors.amount)} aria-describedby={describedBy('amount')} {...field} />
            )}
          />
          {error('amount')}
          {hint('amount')}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={id('currency')}>
            {t('hosted.bills.fields.currency')}
          </label>
          <Controller
            name="currency"
            control={control}
            render={({ field }) => (
              <Select id={id('currency')} disabled={moneyDisabled} {...field}>
                {HOSTED_CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </Select>
            )}
          />
          {hint('currency')}
        </div>
      </div>

      {/* The expense form's VAT row (DR14): its fields share this form's names and types (billForm.ts). */}
      <ExpenseVatRow form={form as unknown as HostedExpenseForm['form']} idPrefix={idPrefix} readOnly={moneyDisabled} hint={hints.vat} />

      <div className="form-row">
        <div className="form-group">
          <label className="form-label" htmlFor={id('issueDate')}>
            {t('hosted.bills.fields.issueDate')} *
          </label>
          <Controller
            name="issueDate"
            control={control}
            render={({ field }) => <DateInput id={id('issueDate')} className={`input ${errors.issueDate ? 'input-error' : ''}`} disabled={moneyDisabled} aria-describedby={describedBy('issueDate')} {...field} />}
          />
          {error('issueDate')}
          {hint('issueDate')}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={id('dueDate')}>
            {t('hosted.bills.fields.dueDate')} *
          </label>
          <Controller
            name="dueDate"
            control={control}
            render={({ field }) => (
              <DateInput id={id('dueDate')} className={`input ${errors.dueDate ? 'input-error' : ''}`} disabled={disabled} min={issueDate || undefined} aria-invalid={Boolean(errors.dueDate)} aria-describedby={describedBy('dueDate')} {...field} />
            )}
          />
          {error('dueDate')}
        </div>
      </div>
      {showTerms && !disabled && (
        <div className="hp-bill-terms" role="group" aria-label={t('hosted.bills.terms.label')}>
          {termChips(termDays).map((days) => {
            const target = issueDate ? addDays(issueDate, days) : '';
            return (
              <button
                key={days}
                type="button"
                className="hp-bill-term press"
                aria-pressed={Boolean(target) && target === dueDate}
                disabled={!issueDate}
                onClick={() => setValue('dueDate', target, { shouldDirty: true, shouldValidate: Boolean(errors.dueDate) })}
              >
                {days === 0 ? t('hosted.bills.terms.onIssue') : t('hosted.bills.terms.days', { count: days })}
              </button>
            );
          })}
        </div>
      )}

      <div className="form-group">
        <label className="form-label" htmlFor={id('title')}>
          {t('hosted.bills.fields.title')}
        </label>
        <Controller name="title" control={control} render={({ field }) => <input id={id('title')} type="text" className="input" dir="auto" disabled={disabled} {...field} />} />
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor={id('reference')}>
          {t('hosted.bills.fields.reference')}
        </label>
        <Controller name="reference" control={control} render={({ field }) => <input id={id('reference')} type="text" className="input" dir="ltr" disabled={disabled} {...field} />} />
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor={id('category')}>
          {t('hosted.bills.fields.category')}
        </label>
        <Controller
          name="categoryId"
          control={control}
          render={({ field }) => (
            categorySetup ? (
              <CategoryPicker profileId={profileId} id={id('category')} value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} place="bill" canCreate={!disabled} disabled={disabled} clearable />
            ) : (
              <Select id={id('category')} disabled={disabled} {...field}>
                <option value="">—</option>
                {shown.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            )
          )}
        />
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor={id('notes')}>
          {t('hosted.bills.fields.notes')}
        </label>
        <Controller name="notes" control={control} render={({ field }) => <textarea id={id('notes')} className="textarea" dir="auto" disabled={disabled} {...field} />} />
      </div>
    </>
  );
}
