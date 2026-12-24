import type { ReactNode } from 'react';
import { useController, useWatch } from 'react-hook-form';
import { ExpenseVatRow } from '../expenseForm/ExpenseVatRow';
import type { BillForm } from './billForm';

/** The bill form's four VAT fields, handed to the expense form's row (DR14, MUT-809). */
export function BillVatRow({ form, idPrefix, readOnly, hint }: { form: BillForm; idPrefix: string; readOnly?: boolean; hint?: ReactNode }) {
  const { control, setValue } = form;
  const [amount, currency] = useWatch({ control, name: ['amount', 'currency'] });
  const treatment = useController({ control, name: 'vatTreatment' });
  const rate = useController({ control, name: 'vatRate' });
  const remove = () => {
    setValue('vatTreatment', '', { shouldDirty: true });
    setValue('vatRate', '', { shouldDirty: true });
  };

  return (
    <ExpenseVatRow
      amount={amount}
      currency={currency}
      treatmentField={treatment.field}
      rateField={rate.field}
      rateError={rate.fieldState.error?.message}
      onRemove={remove}
      idPrefix={idPrefix}
      readOnly={readOnly}
      hint={hint}
    />
  );
}
