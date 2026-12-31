import { z } from 'zod';
import { MORE_CURRENCIES_ON, type Currency } from './money.js';

/**
 * MUT-2421: EGP, LBP and KWD from Frankfurter's blended v2 feed (https://frankfurter.dev/methodology). The ECB prices
 * none of them. The blend is a weighted mean of what central banks and other official sources published, outliers left
 * out; Frankfurter's terms let it be used and stored. Every other currency stays on the v1 ECB feed. Read only while
 * MORE_CURRENCIES is on; the request carries the currencies and the day, nothing else.
 */
export const BLENDED_CURRENCIES = ['EGP', 'LBP', 'KWD'] as const satisfies readonly Currency[];
export type BlendedCurrency = (typeof BLENDED_CURRENCIES)[number];
export const isBlended = (currency: string): currency is BlendedCurrency => (BLENDED_CURRENCIES as readonly string[]).includes(currency);

/** Units per 1 USD, in the provider's digits, and the newest day a source it was made from published. */
export interface BlendedRate {
  perUsd: string;
  rateDate: string;
}
export type Blend = Partial<Record<BlendedCurrency, BlendedRate>>;

/** A figure whose newest source is older than this, for the day asked, is no rate. */
export const BLEND_MAX_AGE_DAYS = 7;
/** A blend resting on fewer sources than this is no rate. */
export const BLEND_MIN_SOURCES = 3;
/**
 * Before this the feed's Lebanese pound is the old official rate (15,000 to the dollar while the market traded near
 * 90,000), so an earlier day has no LBP rate.
 */
export const LBP_MARKET_RATE_FROM = '2024-03-01';
const DAY_MS = 24 * 60 * 60 * 1000;

const DaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const AnswerSchema = z.array(
  z.object({
    base: z.literal('USD'),
    quote: z.string(),
    rate: z.number().positive(),
    providers: z.array(z.object({ date: DaySchema, excluded: z.boolean().optional() })).optional(),
  }),
);

/** The v2 address beside the v1 `latest` one; null for any other address (a fake in QA), which then has no blend. */
export function blendUrl(latestUrl: string, date?: string): URL | null {
  const url = new URL(latestUrl);
  if (!/\/v1\/latest\/?$/.test(url.pathname)) return null;
  url.pathname = url.pathname.replace(/\/v1\/latest\/?$/, '/v2/rates');
  url.search = '';
  url.searchParams.set('base', 'USD');
  url.searchParams.set('quotes', BLENDED_CURRENCIES.join(','));
  url.searchParams.set('expand', 'providers');
  if (date) url.searchParams.set('date', date);
  return url;
}

export interface BlendRequest {
  url: string;
  timeoutMs: number;
  fetch?: typeof fetch | undefined;
  /** The day wanted; absent = the latest, judged against `today`. */
  date?: string;
  today: string;
}

/** The three for a day. Throws when the provider can't be asked or answers something else; a currency may be absent. */
export async function fetchBlend(request: BlendRequest): Promise<Blend> {
  const url = MORE_CURRENCIES_ON ? blendUrl(request.url, request.date) : null;
  if (!url) return {};
  const res = await (request.fetch ?? fetch)(url, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(request.timeoutMs) });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`FX provider answered ${res.status}`);
  }
  const asked = request.date ?? request.today;
  const blend: Blend = {};
  for (const row of AnswerSchema.parse(await res.json())) {
    if (!isBlended(row.quote)) continue;
    const days = (row.providers ?? []).filter((p) => !p.excluded).map((p) => p.date).sort();
    const rateDate = days.at(-1);
    if (!rateDate || days.length < BLEND_MIN_SOURCES) continue;
    // Some sources date a day ahead of this clock; more than that is no answer.
    const age = (Date.parse(asked) - Date.parse(rateDate)) / DAY_MS;
    if (age > BLEND_MAX_AGE_DAYS || age < (request.date ? 0 : -1)) continue;
    if (row.quote === 'LBP' && rateDate < LBP_MARKET_RATE_FROM) continue;
    blend[row.quote] = { perUsd: String(row.rate), rateDate };
  }
  return blend;
}
