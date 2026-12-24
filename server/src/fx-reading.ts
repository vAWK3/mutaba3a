import { ApiError } from './errors.js';
import { crossRates, type CachedFxRates, type FxRate } from './fx-rates.js';
import type { Currency } from './money.js';

/** The reference rates behind a converted figure: units of each currency per 1 of the base, and the day they are from. */
export interface RatesReading {
  rates: FxRate[];
  date: string;
  stale: boolean;
}

/** As the verdict (summaries.ts, X3): the rates when they can be read, else null, never an error for the whole answer. */
export async function readRates(fxRates: CachedFxRates | null, base: Currency, reportError: (err: unknown) => void): Promise<RatesReading | null> {
  if (!fxRates) return null;
  try {
    const reading = await fxRates.get();
    return { rates: crossRates(reading.snapshot, base), date: reading.snapshot.rateDate, stale: reading.source === 'stale' };
  } catch (err) {
    if (!(err instanceof ApiError && err.code === 'FX_RATES_UNAVAILABLE')) reportError(err);
    return null;
  }
}
