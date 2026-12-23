import type { UsedFeature } from '../moments/ladder.js';
import type { UserLocale } from '../repositories/ports.js';
import guideTextFile from './guide-text.json' with { type: 'json' };

/**
 * MUT-2053 (epic MUT-2048, ADR-745): which guides the Sunday mail teaches, and in which order. A person gets the first one
 * whose feature (`usedWhen`, the ladder's own signal) they do not use yet and were never sent. A guide with no such signal
 * is not on the list, and a feature is on it once: what a person was sent is kept by feature.
 *
 * `guideId` is a file of the portal's `src/content/guides/`. The server image does not carry that folder, so
 * `guide-text.json` holds a copy of each listed guide's title and lead. A test keeps the two the same; after changing the
 * order or a guide's words: `npx vitest run src/weekly-guide -u`.
 */
export interface GuideEntry {
  guideId: GuideId;
  usedWhen: UsedFeature;
}

type GuideText = Partial<Record<UserLocale, string>>;
export type GuideId = keyof typeof guideTextFile;
const GUIDE_TEXT: Readonly<Record<GuideId, { title: GuideText; lead: GuideText }>> = guideTextFile;

/** DRAFT (the planner's order): MUT-2055 lands the one Basel approves. */
export const WEEKLY_GUIDE_ORDER: readonly GuideEntry[] = [
  { guideId: 'scan-a-receipt', usedWhen: 'scan' },
  { guideId: 'receipts-by-email', usedWhen: 'emailReceipts' },
  { guideId: 'share-a-bank-text', usedWhen: 'bankTexts' },
  { guideId: 'issue-first-invoice', usedWhen: 'invoicing' },
  { guideId: 'owed-and-payments', usedWhen: 'payments' },
  { guideId: 'add-a-client-and-read-a-statement', usedWhen: 'clients' },
  { guideId: 'record-and-pay-a-bill', usedWhen: 'bills' },
  { guideId: 'use-mtb3a-on-the-web', usedWhen: 'portal' },
  { guideId: 'accountant-access', usedWhen: 'accountantAccess' },
  { guideId: 'add-a-co-owner', usedWhen: 'coOwners' },
  { guideId: 'tax-authority', usedWhen: 'taxAuthority' },
  { guideId: 'convert-between-currencies', usedWhen: 'conversions' },
  { guideId: 'connect-claude', usedWhen: 'claude' },
];

/** True only once Basel has approved the order and every subject and button on the Review Desk (MUT-2055). Until then nothing is sent. */
export const WEEKLY_GUIDE_APPROVED: boolean = false;

/** The guide's own title and lead in `locale`; null when it is not written in that language (it is then never sent in another). */
export function guideTextOf(guideId: GuideId, locale: UserLocale): { title: string; lead: string } | null {
  const { title, lead } = GUIDE_TEXT[guideId];
  return title[locale] && lead[locale] ? { title: title[locale], lead: lead[locale] } : null;
}

/** The portal page the mail's button opens: the guide in its drawer, on any device, signed in or not. */
export const guidePath = (guideId: GuideId): string => `/?guide=${guideId}`;
