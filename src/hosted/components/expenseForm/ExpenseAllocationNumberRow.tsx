import type { ReactNode } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import type { AllocationFillState } from './useAllocationFill';
import { ALLOCATION_NUMBER_INVALID, type HostedExpenseForm } from './useHostedExpenseForm';

/**
 * MUT-557 (ADR-246): the Israeli allocation number (מספר הקצאה) of a supplier's tax invoice, under the VAT row on a
 * firm profile's ILS expense. Digits are left to right in either language (<bdi>, ADR-101). `needed` marks it when the
 * receipt reads as an invoice above the threshold and no number was read (the server's `allocationNumberExpected`).
 */
export interface ExpenseAllocationNumberRowProps {
  form: HostedExpenseForm['form'];
  idPrefix: string;
  readOnly?: boolean;
  /** A line under the field: what the receipt read. */
  hint?: ReactNode;
  needed?: boolean;
  /** MUT-574 phase 2: Fill beside the field (a connected profile with nine digits) and the lines under it. */
  fill?: AllocationFillState;
  /** MUT-574: the kept check's problem line (an edit of a saved expense); nothing for a checked one. */
  keptProblem?: string | null;
}

export function ExpenseAllocationNumberRow({ form, idPrefix, readOnly = false, hint, needed = false, fill, keptProblem = null }: ExpenseAllocationNumberRowProps) {
  const { t } = useLanguage();
  const { register, formState } = form;
  const id = `${idPrefix}-allocation-number`;
  const error = formState.errors.allocationNumber?.message;
  return (
    <div className="form-group" data-testid="expense-allocation-number" data-needed={needed ? 'true' : undefined}>
      <label className="form-label" htmlFor={id}>
        {t('hosted.expenses.allocation.label')}
      </label>
      <div className={fill?.canFill ? 'hp-allocation-fill' : undefined}>
      <input
        id={id}
        className="form-input"
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        placeholder={t('hosted.expenses.allocation.placeholder')}
        readOnly={readOnly}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-note`}
        {...register('allocationNumber')}
      />
      {fill?.canFill && (
        <Button type="button" variant="secondary" size="sm" disabled={fill.busy} onClick={fill.fill} data-testid="allocation-fill">
          {t('hosted.allocationCheck.fill')}
        </Button>
      )}
      </div>
      {(fill?.couldnt || keptProblem) && !error && (
        <p className="form-hint" data-testid="allocation-problem">
          {fill?.couldnt ? t('hosted.allocationCheck.couldnt') : keptProblem}
        </p>
      )}
      {error ? (
        <p className="form-error" id={`${id}-note`}>
          {error === ALLOCATION_NUMBER_INVALID ? t('hosted.expenses.allocation.invalid') : error}
        </p>
      ) : needed ? (
        <p className="form-hint" id={`${id}-note`} data-hint-for="allocationNumber">
          {t('hosted.expenses.allocation.needed')}
        </p>
      ) : hint ? (
        <p className="form-hint" id={`${id}-note`} data-hint-for="allocationNumber">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
