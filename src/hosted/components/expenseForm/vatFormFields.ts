import type { RefCallBack } from 'react-hook-form';
import type { HOSTED_CURRENCIES } from '../../format/currencies';
import type { VAT_TREATMENTS } from '../../lib/expenseVat';

/** The four fields the VAT row works on. The expense form and the bill form both carry them (MUT-809). */
export interface VatFormFields {
  amount: string;
  currency: (typeof HOSTED_CURRENCIES)[number];
  vatTreatment: '' | (typeof VAT_TREATMENTS)[number];
  vatRate: string;
}

/** What the row needs of a controlled field; either form's controller gives it. */
export interface VatField<K extends 'vatTreatment' | 'vatRate'> {
  name: K;
  value: VatFormFields[K];
  onChange: (...event: unknown[]) => void;
  onBlur: () => void;
  ref: RefCallBack;
  disabled?: boolean;
}
