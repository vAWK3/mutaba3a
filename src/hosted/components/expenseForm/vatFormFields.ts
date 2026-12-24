import type { HOSTED_CURRENCIES } from '../../format/currencies';
import type { VAT_TREATMENTS } from '../../lib/expenseVat';

/** The four fields the VAT row works on. The expense form and the bill form both carry them (MUT-809). */
export interface VatFormFields {
  amount: string;
  currency: (typeof HOSTED_CURRENCIES)[number];
  vatTreatment: '' | (typeof VAT_TREATMENTS)[number];
  vatRate: string;
}
