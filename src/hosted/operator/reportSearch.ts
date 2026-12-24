import { PARTNER_RANGE_KEYS, type PartnerRangeKey } from './partnerRange';
import type { ReferralSource, UsagePeopleFilter } from '../api/client';
import { SOURCES } from '../pages/operator/partnerLabels';

/** MUT-2553: what Usage and Partners keep in the address. A default carries no key; anything unknown is dropped. */
export const USAGE_VIEWS = ['plans', 'people', 'routes'] as const;
export type UsageView = (typeof USAGE_VIEWS)[number];
export const USAGE_FILTERS = ['near', 'capped', 'over', 'all'] as const;

export interface UsageSearch {
  view?: UsageView;
  month?: string;
  filter?: UsagePeopleFilter | 'all';
}

export interface PartnersSearch {
  range?: PartnerRangeKey;
  from?: string;
  to?: string;
  source?: ReferralSource;
}

const among = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined => (allowed.includes(value as T) ? (value as T) : undefined);
const matching = (value: unknown, shape: RegExp): string | undefined => (typeof value === 'string' && shape.test(value) ? value : undefined);
const kept = <T extends object>(search: T): T => Object.fromEntries(Object.entries(search).filter(([, value]) => value !== undefined)) as T;

export const parseUsageSearch = (raw: Record<string, unknown>): UsageSearch =>
  kept<UsageSearch>({ view: among(raw.view, USAGE_VIEWS), month: matching(raw.month, /^\d{4}-\d{2}$/), filter: among(raw.filter, USAGE_FILTERS) });

export const parsePartnersSearch = (raw: Record<string, unknown>): PartnersSearch =>
  kept<PartnersSearch>({ range: among(raw.range, PARTNER_RANGE_KEYS), from: matching(raw.from, /^\d{4}-\d{2}-\d{2}$/), to: matching(raw.to, /^\d{4}-\d{2}-\d{2}$/), source: among(raw.source, SOURCES) });
