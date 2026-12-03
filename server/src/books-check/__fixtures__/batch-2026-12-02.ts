import { conversion, expense, receipt, sha, snapshot } from './build.js';
import type { Snapshot } from '../types.js';

/**
 * MUT-1060 (plan D16): a synthetic mirror of Basel's نال batch of 2026-12-02 (no real names, amounts or numbers). USD
 * invoices against ILS expenses typed by hand with the dollar amount in their notes; one USD invoice against an ILS
 * expense through a recorded conversion; a Netlify-style invoice and receipt of one payment (one document number); two
 * byte-identical copies; one receipt that matches nothing; and a 153.00 expense for a 153.03 receipt.
 *
 * Expected: 19 of 19 expenses found (17 EXACT R5, the 153.03 one SUGGESTED, the pair as one EXACT R2), 2 R1 copies,
 * 1 R3, no R4 (every expense has its receipt).
 */
const VENDORS = ['Cloud Host', 'Code Forge', 'Design Board', 'Note Space', 'Team Chat', 'Model Lab', 'Edge Deploy', 'Net Shield', 'Video Meet', 'Task Track', 'Mail Relay', 'Error Watch', 'Issue Flow', 'Photo Suite', 'File Box', 'Domain Desk'];

export const BATCH_USD = VENDORS.map((vendor, i) => {
  const day = String(1 + i).padStart(2, '0');
  const usdMinor = BigInt(1000 + i * 137);
  const ilsMinor = (usdMinor * 371n) / 100n;
  const r = receipt({ id: `r-usd-${i}`, date: `2026-11-${day}`, totalMinor: usdMinor, currency: 'USD', vendorName: `${vendor} Inc.`, documentNumber: `INV-${7000 + i}`, contentSha256: sha(`usd-${i}`) });
  const e = expense({ id: `e-usd-${i}`, occurredOn: `2026-11-${day}`, amountMinor: ilsMinor, vendor, notes: `USD ${(Number(usdMinor) / 100).toFixed(2)}` });
  return { receipt: r, expense: e };
});

/** Paid in USD from an ILS account, recorded as a conversion two days later. */
export const BATCH_CONVERTED = {
  receipt: receipt({ id: 'r-conv', date: '2026-11-20', totalMinor: 4500n, currency: 'USD', vendorName: 'Server Rack GmbH', contentSha256: sha('conv') }),
  expense: expense({ id: 'e-conv', occurredOn: '2026-11-21', amountMinor: 16695n, vendor: 'Server Rack' }),
  conversion: conversion({ id: 'c-conv', occurredOn: '2026-11-22', amountMinor: 16695n, currency: 'ILS', toAmountMinor: 4500n, toCurrency: 'USD' }),
};

/** One payment, two documents: the invoice and its receipt print the same invoice number. */
export const BATCH_PAIR = {
  invoice: receipt({ id: 'r-pair-invoice', date: '2026-11-25', totalMinor: 1900n, currency: 'USD', vendorName: 'Static Sites', documentNumber: 'UESWCH-00020', contentSha256: sha('pair-invoice') }),
  receipt: receipt({ id: 'r-pair-receipt', date: '2026-11-25', totalMinor: 1900n, currency: 'USD', vendorName: 'Static Sites', documentNumber: 'Invoice UESWCH-00020', contentSha256: sha('pair-receipt') }),
  expense: expense({ id: 'e-pair', occurredOn: '2026-11-26', amountMinor: 7049n, vendor: 'Static Sites', notes: '$19.00' }),
};

/** 153.03 on the receipt, 153.00 typed. */
export const BATCH_SLIP = {
  receipt: receipt({ id: 'r-slip', date: '2026-11-28', totalMinor: 15303n, currency: 'ILS', vendorName: 'Phone Line Ltd', contentSha256: sha('slip') }),
  expense: expense({ id: 'e-slip', occurredOn: '2026-11-28', amountMinor: 15300n, vendor: 'Phone Line' }),
};

/** Uploaded twice: the same bytes as two of the USD invoices, a minute later. */
export const BATCH_COPIES = [
  receipt({ ...BATCH_USD[0]!.receipt, id: 'r-copy-0', createdAt: '2026-12-02T10:01:00.000Z' }),
  receipt({ ...BATCH_USD[3]!.receipt, id: 'r-copy-3', createdAt: '2026-12-02T10:01:00.000Z' }),
];

/** Nothing typed for it. */
export const BATCH_UNMATCHED = receipt({ id: 'r-unmatched', date: '2026-11-30', totalMinor: 999n, currency: 'USD', vendorName: 'Font Foundry', contentSha256: sha('unmatched') });

export function batchSnapshot(): Snapshot {
  return snapshot({
    receipts: [...BATCH_USD.map((x) => x.receipt), BATCH_CONVERTED.receipt, BATCH_PAIR.invoice, BATCH_PAIR.receipt, BATCH_SLIP.receipt, ...BATCH_COPIES, BATCH_UNMATCHED],
    expenses: [...BATCH_USD.map((x) => x.expense), BATCH_CONVERTED.expense, BATCH_PAIR.expense, BATCH_SLIP.expense],
    conversions: [BATCH_CONVERTED.conversion],
  });
}
