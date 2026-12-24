import type { BusinessPaperRow } from '../api/client';

/**
 * MUT-2224 (epic MUT-2005, server MUT-2012): the business papers' pure rules. The server sends each row's label in all
 * three languages and its state (`expiring` from 30 days out, `expired` the day after). `business_papers` in
 * /v1/me.features (flag BUSINESS_PAPERS): off, the section is not offered.
 */
export const papersOn = (features: readonly string[] | undefined): boolean => features?.includes('business_papers') === true;

export type PaperLanguage = 'ar' | 'en' | 'he';
export const paperLabel = (row: Pick<BusinessPaperRow, 'labels'>, language: string): string => row.labels[language === 'he' || language === 'en' ? language : 'ar'];

/** MUT-2400: what analytics send for a kind: an accountant's own type is only ever `custom`, never its name. */
export const paperEventKind = (kind: string): string => (kind.startsWith('custom_') ? 'custom' : kind);

/** The days a share link works, 7 first (Basel, 2026-12-18); 1 and 30 are offered. */
export const LINK_DAYS = [7, 1, 30] as const;
export type LinkDays = (typeof LINK_DAYS)[number];
export const DEFAULT_LINK_DAYS: LinkDays = 7;

/** PDF, JPEG, PNG or HEIC up to 15 MB (the server's rule; the server stays the judge). */
export const PAPER_ACCEPT = 'application/pdf,image/jpeg,image/png,image/heic,.pdf,.jpg,.jpeg,.png,.heic';
const PAPER_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/heic'];
export const PAPER_MAX_BYTES = 15 * 1024 * 1024;
export type PaperFileProblem = 'type' | 'size' | null;
export function paperFileProblem(file: { type: string; size: number }): PaperFileProblem {
  if (!PAPER_TYPES.includes(file.type)) return 'type';
  if (file.size <= 0 || file.size > PAPER_MAX_BYTES) return 'size';
  return null;
}

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;
/** Whole days from `today` to `expiresOn` (negative once past). */
export const daysUntil = (expiresOn: string, today: string): number => Math.round(dayNumber(expiresOn) - dayNumber(today));

/** The one coloured state: a badge only when something is wrong (expiring within 30 days, or expired); missing rows and healthy ones stay quiet. */
export type PaperBadge = { tone: 'warn' | 'error'; kind: 'expiresIn'; days: number } | { tone: 'error'; kind: 'expired' } | null;
export function paperBadge(row: Pick<BusinessPaperRow, 'state' | 'paper'>, today: string): PaperBadge {
  const expiresOn = row.paper?.expiresOn;
  if (!expiresOn) return null;
  if (row.state === 'expired') return { tone: 'error', kind: 'expired' };
  if (row.state === 'expiring') return { tone: 'warn', kind: 'expiresIn', days: Math.max(0, daysUntil(expiresOn, today)) };
  return null;
}

/** The paper can be shared and opened only once its file is scanned and clean. */
export const paperReady = (row: Pick<BusinessPaperRow, 'paper'>): boolean => row.paper?.file?.ready === true;

export const whatsappShareUrl = (label: string, url: string): string => `https://wa.me/?text=${encodeURIComponent(`${label}\n${url}`)}`;
export const mailShareUrl = (label: string, url: string): string => `mailto:?subject=${encodeURIComponent(label)}&body=${encodeURIComponent(url)}`;

export type ShareChannel = 'whatsapp' | 'email' | 'copy';
