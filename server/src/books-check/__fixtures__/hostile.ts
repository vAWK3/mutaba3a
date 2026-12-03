import { expense, receipt } from './build.js';

/**
 * MUT-1060 (plan D16): cases where a confident answer would be wrong. Each must come out SUGGESTED or not at all.
 */

/** Two coffees on one day at one café, one expense typed: which receipt is it? Neither, surely. */
export const TWO_SAME_DAY = {
  a: receipt({ id: 'h-coffee-a', date: '2026-11-10', totalMinor: 1200n, currency: 'ILS', vendorName: 'Corner Café', createdAt: '2026-11-10T08:00:00.000Z' }),
  b: receipt({ id: 'h-coffee-b', date: '2026-11-10', totalMinor: 1200n, currency: 'ILS', vendorName: 'Corner Café', createdAt: '2026-11-10T16:00:00.000Z' }),
  expense: expense({ id: 'h-coffee-e', occurredOn: '2026-11-10', amountMinor: 1200n, vendor: 'Corner Café' }),
};

/** 0.8% apart: a slip, maybe. */
export const ONE_PERCENT = {
  receipt: receipt({ id: 'h-slip-r', date: '2026-11-12', totalMinor: 50000n, currency: 'ILS', vendorName: 'Office Supply' }),
  expense: expense({ id: 'h-slip-e', occurredOn: '2026-11-12', amountMinor: 49600n, vendor: 'Office Supply' }),
};

/** Only the day's FX rate links them (EUR 100.00 at 4.00 = ILS 400.00; typed 404.00, within 2%). */
export const FX_ONLY = {
  receipt: receipt({ id: 'h-fx-r', date: '2026-11-14', totalMinor: 10000n, currency: 'EUR', vendorName: 'Hotel Lumen' }),
  expense: expense({ id: 'h-fx-e', occurredOn: '2026-11-15', amountMinor: 40400n, vendor: 'Hotel Lumen' }),
  rates: new Map([['2026-11-14|EUR|ILS', 4]]),
};

/** The receipt names no vendor. */
export const BLANK_VENDOR = {
  receipt: receipt({ id: 'h-blank-r', date: '2026-11-16', totalMinor: 7700n, currency: 'ILS' }),
  expense: expense({ id: 'h-blank-e', occurredOn: '2026-11-16', amountMinor: 7700n, vendor: 'Fuel Stop' }),
};

/** The same amount as a bill payment's expense: a receipt files to the bill, never to its expense. */
export const BILL_POSTED = {
  receipt: receipt({ id: 'h-bill-r', date: '2026-11-18', totalMinor: 120000n, currency: 'ILS', vendorName: 'Print House' }),
  expense: expense({ id: 'h-bill-e', occurredOn: '2026-11-18', amountMinor: 120000n, vendor: 'Print House', billPosted: true }),
};

/** One receipt, two expenses it could be (same vendor, same amount, two days apart). */
export const TWO_CANDIDATES = {
  receipt: receipt({ id: 'h-two-r', date: '2026-11-20', totalMinor: 3500n, currency: 'ILS', vendorName: 'Taxi Line' }),
  first: expense({ id: 'h-two-e1', occurredOn: '2026-11-20', amountMinor: 3500n, vendor: 'Taxi Line' }),
  second: expense({ id: 'h-two-e2', occurredOn: '2026-11-22', amountMinor: 3500n, vendor: 'Taxi Line', createdAt: '2026-11-22T10:00:00.000Z' }),
};

/** An exact match that a person dismissed; then they edited the expense. */
export const DISMISSED = {
  receipt: receipt({ id: 'h-dis-r', date: '2026-11-24', totalMinor: 2600n, currency: 'ILS', vendorName: 'Book Shop' }),
  expense: expense({ id: 'h-dis-e', occurredOn: '2026-11-24', amountMinor: 2600n, vendor: 'Book Shop' }),
};
