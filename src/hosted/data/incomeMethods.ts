import { incomeMethodsFor, type FormPaymentMethod } from '../components/incomeForm';
import { useMeOrNull } from '../session/me';

/** MUT-1414: the methods the income forms offer for this person's profile: Cheque only while the `cheques` feature is on (MUT-1443 turns it on with its fields). */
export function useIncomeMethods(): readonly FormPaymentMethod[] {
  return incomeMethodsFor(useMeOrNull()?.user.features.includes('cheques') === true);
}
