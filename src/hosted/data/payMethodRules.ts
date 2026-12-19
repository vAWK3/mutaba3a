import type { CustomerPayMethods, HostedProfile, PayMethod, PayMethodInput, PayMethodList } from '../api/client';

/**
 * MUT-2277 (epic MUT-2274, server MUT-2274/2275): the rules of ways to pay that need no screen. Pure, so the phone
 * (MUT-2278) can follow them line by line. The business keeps an ordered set; a way left out is off.
 */
export type PayKind = PayMethod['kind'];

/** The first order a business sees (plan: paying-now ways first, contact ways last). */
export const DEFAULT_KIND_ORDER: readonly PayKind[] = ['PAY_LINK', 'BANK_TRANSFER', 'CHEQUE', 'CASH', 'PHONE', 'OFFICE'];

/** The server's limit for a payment link. */
export const PAY_LINK_MAX = 300;

/** `how_to_pay` in /v1/me.features (flag HOW_TO_PAY). Off: nothing of this shows. */
export const payMethodsOn = (features: readonly string[] | undefined): boolean => features?.includes('how_to_pay') === true;

/** Ways to pay belong to business profiles only (a personal profile has no Business details to read from). */
export const isBusinessProfile = (profile: HostedProfile): boolean => profile.type === 'BUSINESS';

/** Shown at all: the flag is on and the profile is a business. */
export const showsPayMethods = (profile: HostedProfile, features: readonly string[] | undefined): boolean => payMethodsOn(features) && isBusinessProfile(profile);

/** The business's set and each customer's choice are the owner's and co-owners' to write; everyone else reads. */
export const canEditPayMethods = (profile: HostedProfile): boolean => isBusinessProfile(profile) && profile.owned === true;

/** https only, no user name or password, within the server's limit (the server checks again). */
export function isPayLinkUrl(value: string): boolean {
  const text = value.trim();
  if (text.length === 0 || text.length > PAY_LINK_MAX) return false;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.username === '' && url.password === '';
  } catch {
    return false;
  }
}

export interface WayRow {
  kind: PayKind;
  /** The live method, or null while the way is off (a way left out is off). */
  method: PayMethod | null;
}

/** The six rows: the business's ways in its order, then the ways that are off in the default order. */
export function rowsOf(list: PayMethodList): WayRow[] {
  const present = list.methods.map((method): WayRow => ({ kind: method.kind, method }));
  const absent = DEFAULT_KIND_ORDER.filter((kind) => !list.methods.some((m) => m.kind === kind)).map((kind): WayRow => ({ kind, method: null }));
  return [...present, ...absent];
}

/** What a PUT carries for the ways that are on, in the order shown. A way's own fields travel with it. */
export function inputsOf(rows: readonly WayRow[], printedAccountId: string | null): PayMethodInput[] {
  const inputs: PayMethodInput[] = [];
  for (const { kind, method } of rows) {
    if (!method) continue;
    const base = { kind, onByDefault: true } satisfies PayMethodInput;
    if (kind === 'BANK_TRANSFER') inputs.push({ ...base, paymentAccountId: printedAccountId ?? method.paymentAccountId });
    else if (kind === 'PAY_LINK') inputs.push({ ...base, url: method.url });
    else if (kind === 'CHEQUE') inputs.push({ ...base, chequePayee: method.chequePayee });
    else if (kind === 'OFFICE') inputs.push({ ...base, officeHours: method.officeHours });
    else inputs.push(base);
  }
  return inputs;
}

/** The input of one way being switched on (a bank transfer names the printed account; a payment link needs its URL first). */
export function inputOn(kind: PayKind, printedAccountId: string | null, fields: { url?: string; chequePayee?: string | null; officeHours?: string | null } = {}): PayMethodInput | null {
  switch (kind) {
    case 'BANK_TRANSFER':
      return printedAccountId ? { kind, onByDefault: true, paymentAccountId: printedAccountId } : null;
    case 'PAY_LINK':
      return fields.url && isPayLinkUrl(fields.url) ? { kind, onByDefault: true, url: fields.url.trim() } : null;
    case 'CHEQUE':
      return { kind, onByDefault: true, chequePayee: fields.chequePayee?.trim() || null };
    case 'OFFICE':
      return { kind, onByDefault: true, officeHours: fields.officeHours?.trim() || null };
    default:
      return { kind, onByDefault: true };
  }
}

/** The ways after a way moves one place up (-1) or down (+1); only ways that are on move among themselves. */
export function moved(rows: readonly WayRow[], index: number, step: -1 | 1): WayRow[] {
  const target = index + step;
  const live = (i: number) => rows[i]?.method !== null && rows[i] !== undefined;
  if (!live(index) || !live(target)) return [...rows];
  const next = [...rows];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

/** What the Business details row says: the names of the ways that are on, in order. */
export const summaryKinds = (list: PayMethodList | undefined): PayKind[] => (list?.methods ?? []).filter((m) => m.onByDefault && m.complete).map((m) => m.kind);

/** The ways a person can tick for one customer or one send: on by default and complete now (the customer's own picks stay). */
export function choosableMethods(list: PayMethodList | undefined, keep: readonly string[] = []): PayMethod[] {
  return (list?.methods ?? []).filter((m) => m.complete && (m.onByDefault || keep.includes(m.id)));
}

/** The customer's own choice, or follow the business. */
export const customerFollowsBusiness = (customer: CustomerPayMethods | undefined): boolean => !customer?.custom;

export const hasBank = (list: PayMethodList, ids: readonly string[]): boolean => list.methods.some((m) => m.kind === 'BANK_TRANSFER' && ids.includes(m.id));
