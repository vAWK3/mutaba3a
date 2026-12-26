import type { HostedProfile, Schemas } from '../api/client';
import { useMeOrNull } from '../session/me';
import { navKindOf } from '../shell/places';

/** MUT-2622 (ADR-795): money in on a person's own You. The pure part and its switch. */
export const MONEY_IN_FEATURE = 'money_in';

export type MoneyKind = Schemas['MoneyKind'];
export type RegularItem = Schemas['RegularItem'];
export type RegularQuestion = Schemas['RegularQuestion'];

export const MONEY_KINDS: readonly MoneyKind[] = ['SALARY', 'FROM_BUSINESS', 'RENT', 'PENSION', 'INVESTMENTS', 'GIFT', 'OTHER'];
const REPEATING: ReadonlySet<MoneyKind> = new Set(['SALARY', 'RENT', 'PENSION']);
export const LAST_DAY = 31;

export const repeatsByDefault = (kind: MoneyKind | null): boolean => kind !== null && REPEATING.has(kind);
export const moneyKindKey = (kind: MoneyKind | null | undefined): string => `hosted.moneyIn.kinds.${kind ? kind.toLowerCase() : 'none'}`;
export const moneyKindEvent = (kind: MoneyKind | null | undefined): string => kind?.toLowerCase() ?? 'none';
export const payerLabelKey = (kind: MoneyKind | null): string => `hosted.moneyIn.${kind === 'SALARY' ? 'employer' : kind === 'RENT' ? 'tenant' : 'from'}`;
export const payDayLabelKey = (kind: MoneyKind | null): string => `hosted.moneyIn.${kind === 'SALARY' ? 'payday' : 'dayOfMonth'}`;

/** The day a payday falls on in `month` (YYYY-MM): 29 to 31 fall on the last day of a shorter month. */
export function payDateIn(payDay: number, month: string): string {
  const [year, at] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, at, 0)).getUTCDate();
  return `${month}-${String(Math.min(payDay, last)).padStart(2, '0')}`;
}

/** Money in shows only to the person, on their own You, when the server offers it. Off: the portal is as before. */
export function useMoneyInOn(profile: HostedProfile | null | undefined): boolean {
  const features = useMeOrNull()?.user.features;
  return Boolean(profile) && navKindOf(profile!) === 'you' && features?.includes(MONEY_IN_FEATURE) === true;
}
