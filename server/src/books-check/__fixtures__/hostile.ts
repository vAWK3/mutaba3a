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

/**
 * The receipt names no vendor, and the expense is two days later. MUT-1306: a blank vendor alone no longer holds a match
 * back (see exact-unknown-vendor.ts); two days apart still does.
 */
export const BLANK_VENDOR = {
  receipt: receipt({ id: 'h-blank-r', date: '2026-11-16', totalMinor: 7700n, currency: 'ILS' }),
  expense: expense({ id: 'h-blank-e', occurredOn: '2026-11-18', amountMinor: 7700n, vendor: 'Fuel Stop' }),
};

/** MUT-1306: no vendor, and two expenses of the same amount in the window (one the same day, one the next). */
export const BLANK_VENDOR_TWO = {
  receipt: receipt({ id: 'h-blank2-r', date: '2026-11-17', totalMinor: 4200n, currency: 'ILS' }),
  first: expense({ id: 'h-blank2-e1', occurredOn: '2026-11-17', amountMinor: 4200n }),
  second: expense({ id: 'h-blank2-e2', occurredOn: '2026-11-18', amountMinor: 4200n }),
};

/** MUT-1306: no vendor, one open expense, but another expense of the same amount that day already has its receipt. */
export const BLANK_VENDOR_TWIN = {
  receipt: receipt({ id: 'h-twin-r', date: '2026-11-19', totalMinor: 3100n, currency: 'ILS' }),
  open: expense({ id: 'h-twin-e-open', occurredOn: '2026-11-19', amountMinor: 3100n }),
  filed: expense({ id: 'h-twin-e-filed', occurredOn: '2026-11-19', amountMinor: 3100n, receiptIds: ['h-twin-r-filed'] }),
};

/** MUT-1306: no vendor, and only the dollar amount in the expense's notes links them (another currency). */
export const BLANK_VENDOR_NOTES = {
  receipt: receipt({ id: 'h-notes-r', date: '2026-11-21', totalMinor: 2000n, currency: 'USD' }),
  expense: expense({ id: 'h-notes-e', occurredOn: '2026-11-21', amountMinor: 7420n, notes: 'USD 20.00' }),
};

/** MUT-1306: no vendor, an exact amount, but a 1% slip candidate too: two candidates. */
export const BLANK_VENDOR_SLIP_TOO = {
  receipt: receipt({ id: 'h-slip2-r', date: '2026-11-23', totalMinor: 50000n, currency: 'ILS' }),
  exact: expense({ id: 'h-slip2-e-exact', occurredOn: '2026-11-23', amountMinor: 50000n }),
  slip: expense({ id: 'h-slip2-e-slip', occurredOn: '2026-11-23', amountMinor: 49800n }),
};

/** MUT-1306: no printed date on a receipt with no vendor (the window is anchored on the upload day). */
export const BLANK_VENDOR_UNDATED = {
  receipt: receipt({ id: 'h-undated-r', receivedOn: '2026-11-25', totalMinor: 6600n, currency: 'ILS' }),
  expense: expense({ id: 'h-undated-e', occurredOn: '2026-11-25', amountMinor: 6600n }),
};

/** MUT-1306: the receipt's vendor is read and differs from the expense's: a known conflict, not an unknown. */
export const OTHER_VENDOR = {
  receipt: receipt({ id: 'h-other-r', date: '2026-11-26', totalMinor: 1800n, currency: 'ILS', vendorName: 'Green Grocer' }),
  expense: expense({ id: 'h-other-e', occurredOn: '2026-11-26', amountMinor: 1800n, vendor: 'Parking Garage' }),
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
