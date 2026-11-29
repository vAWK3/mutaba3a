import type { Language } from '../../lib/i18n';

/**
 * Real phone captures the landing may show beside a chapter's mock (2026-11 refresh). Empty on purpose: the 0.3.0
 * captures (client ledger card, Billing on Starter, two-step setup, supplier bills, receipt category) are made from
 * the real app on invented, localized demo data and registered here one by one, with the file under `public/` and the
 * size it was taken at. A capture must show no QA-only banner and no real-city client name.
 */
export type CaptureId = 'receipt' | 'invoice';

export interface Capture {
  /** Absolute path under `public/`, e.g. `/assets/landing/ar-receipt.jpg`. */
  src: string;
  width: number;
  height: number;
}

export const LANDING_CAPTURES: Partial<Record<CaptureId, Partial<Record<Language, Capture>>>> = {};
