import { checkFile, type FileRuleReason } from '../attachments/rules.js';
import { eventKind } from './custom-types.js';
import ilPapers from '../jurisdictions/il/business-papers.json' with { type: 'json' };

/**
 * MUT-2012 (epic MUT-2005, ADR-656): a profile's standard business papers (books-management approval, withholding-tax
 * certificate, …): one current file per kind with an optional expiry, reminders before it lapses, and sharing by an
 * expiring, revocable link. The kinds are data of the jurisdiction pack (Israel first). Pure.
 */
export type PaperLanguage = 'he' | 'ar' | 'en';
export interface PaperKindSpec {
  kind: string;
  /** typical: the date field shows first; never: it is offered but not expected. */
  expires: 'typical' | 'never';
  /** What the business's country must offer for the kind to exist there; absent: every country. */
  needs?: 'withholding';
  labels: Record<PaperLanguage, string>;
}

export const PAPER_KINDS: readonly PaperKindSpec[] = ilPapers.kinds as PaperKindSpec[];
export const PAPER_KIND_IDS = PAPER_KINDS.map((k) => k.kind) as [string, ...string[]];
export const paperKindSpec = (kind: string): PaperKindSpec | null => PAPER_KINDS.find((k) => k.kind === kind) ?? null;

/** MUT-2754: the kinds a business is asked for, by what its country offers. A paper already kept shows whatever the country. */
export const paperKindOffered = (spec: PaperKindSpec, offers: { withholding: boolean }): boolean => spec.needs === undefined || offers[spec.needs];

/** The link lifetimes a person may pick; 7 days is the default (Basel, 2026-12-18). */
export const LINK_EXPIRY_DAYS = [1, 7, 30] as const;
export const DEFAULT_LINK_EXPIRY_DAYS = 7;
/** Live links per profile. */
export const MAX_LIVE_LINKS = 10;
/** A deleted or replaced version stays this long (the undo), then its row and file go. */
export const KEEP_OLD_VERSIONS_DAYS = 30;
/** A paper's download link (owner, accountant, visitor) works this long. */
export const PAPER_DOWNLOAD_TTL_SECONDS = 120;
/** Views per link per minute on the public page. */
export const PAPER_LINK_VIEWS_PER_MINUTE = 30;

/** Reminders: 30 and 7 days before the expiry, and on the day it lapses (the day after `expiresOn`). */
export const REMINDER_THRESHOLDS = [30, 7, 0] as const;
export type ReminderThreshold = (typeof REMINDER_THRESHOLDS)[number];

/** The contract's snake_case value of each threshold (docs/analytics/events.json `business_paper_reminder_sent.threshold`). */
const REMINDER_EVENT_VALUE: Record<ReminderThreshold, 'days_30' | 'days_7' | 'lapsed'> = { 30: 'days_30', 7: 'days_7', 0: 'lapsed' };

export type PaperState = 'ok' | 'expiring' | 'expired' | 'missing';

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;

/** Days from `today` to `expiresOn` (negative once past). */
export const daysLeft = (expiresOn: string, today: string) => dayNumber(expiresOn) - dayNumber(today);

/** A paper's state on `today`: expired the day after `expiresOn`, expiring within 30 days, ok otherwise (or with no date). */
export function paperState(paper: { expiresOn: string | null } | null, today: string): PaperState {
  if (!paper) return 'missing';
  if (!paper.expiresOn) return 'ok';
  const left = daysLeft(paper.expiresOn, today);
  if (left < 0) return 'expired';
  return left <= 30 ? 'expiring' : 'ok';
}

/**
 * The one reminder due on `today` for a paper, given the last threshold already sent (null = none): the smallest
 * threshold reached and not yet sent. A paper that jumps past several at once (a late upload) sends only the latest.
 * 0 is the lapse: the day after `expiresOn`.
 */
export function dueReminder(expiresOn: string | null, lastSent: number | null, today: string): ReminderThreshold | null {
  if (!expiresOn) return null;
  const left = daysLeft(expiresOn, today);
  const reached = left < 0 ? 0 : left <= 7 ? 7 : left <= 30 ? 30 : null;
  if (reached === null) return null;
  return lastSent === null || reached < lastSent ? reached : null;
}

export function businessPaperStorageKey(organizationId: string, fileId: string): string {
  return `org/${organizationId}/business-papers/${fileId}`;
}

/** PDF, JPEG, PNG or HEIC (a phone's camera) up to 15 MB; the filename's rules are the attachments'. */
export const PAPER_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/heic'] as const;
export const PAPER_MAX_FILE_BYTES = 15 * 1024 * 1024;
export function checkPaperFile(input: { mimeType: string; sizeBytes: number; filename: string }): { ok: true } | { ok: false; reason: FileRuleReason } {
  if (!(PAPER_MIME_TYPES as readonly string[]).includes(input.mimeType)) return { ok: false, reason: 'MIME_TYPE_UNSUPPORTED' };
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > PAPER_MAX_FILE_BYTES) return { ok: false, reason: 'FILE_TOO_LARGE' };
  return checkFile({ mimeType: 'application/pdf', sizeBytes: 1, filename: input.filename });
}

/** The server's events (docs/analytics/events.json `serverEvents`): codes only, never a file name, a number or a kind's holder. */
export interface BusinessPaperEvents {
  reminderSent(event: { threshold: ReminderThreshold }): void;
  linkViewed(event: { kind: string }): void;
}
export function loggedBusinessPaperEvents(logger: { info(obj: object, msg: string): void }): BusinessPaperEvents {
  return {
    reminderSent: (e) => logger.info({ event: 'business_paper_reminder_sent', threshold: REMINDER_EVENT_VALUE[e.threshold] }, 'business_paper_reminder_sent'),
    linkViewed: (e) => logger.info({ event: 'business_paper_link_viewed', kind: eventKind(e.kind) }, 'business_paper_link_viewed'),
  };
}
export const SILENT_BUSINESS_PAPER_EVENTS: BusinessPaperEvents = { reminderSent: () => {}, linkViewed: () => {} };
