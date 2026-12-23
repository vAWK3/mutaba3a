import type { ReviewDecision, ReviewDetail, ReviewLocale, ReviewSummary, ReviewText, ReviewVersion } from './reviewsApi';

/**
 * MUT-2270 (epic MUT-2250, ux.md §3, §4): the reviewer page's rules, pure. Open is grouped To confirm → To answer →
 * To approve, newest first in each group; the pane moves to the next open item after each decision.
 */
/** The kind's label key: a question, or the content's own kind (ux.md §1). */
export const KIND_KEY: Record<'question' | 'help_page' | 'post' | 'calculator', string> = {
  question: 'hosted.reviews.kindQuestion',
  help_page: 'hosted.reviews.kindHelpPage',
  post: 'hosted.reviews.kindPost',
  calculator: 'hosted.reviews.kindCalculator',
};

/** MUT-2271: the operator's status filters and their labels. */
export const REVIEW_FILTERS = ['all', 'open', 'to_confirm', 'answered', 'approved', 'changes_asked', 'closed'] as const;
export type ReviewFilter = (typeof REVIEW_FILTERS)[number];
export const STATUS_LABEL: Record<ReviewFilter, string> = {
  all: 'hosted.operator.reviews.all',
  open: 'hosted.operator.reviews.statusOpen',
  to_confirm: 'hosted.operator.reviews.statusToConfirm',
  answered: 'hosted.operator.reviews.statusAnswered',
  approved: 'hosted.operator.reviews.statusApproved',
  changes_asked: 'hosted.operator.reviews.statusChangesAsked',
  closed: 'hosted.operator.reviews.statusClosed',
};

export type OpenGroup = 'confirm' | 'answer' | 'approve';
export const GROUP_ORDER: readonly OpenGroup[] = ['confirm', 'answer', 'approve'];

export function groupOf(item: Pick<ReviewSummary, 'status' | 'kind'>): OpenGroup {
  if (item.status === 'to_confirm') return 'confirm';
  return item.kind === 'question' ? 'answer' : 'approve';
}

const newestFirst = (a: ReviewSummary, b: ReviewSummary) => (a.waitingSince < b.waitingSince ? 1 : a.waitingSince > b.waitingSince ? -1 : a.id.localeCompare(b.id));

/** The open items in their groups, empty groups left out. */
export function groupOpen(items: readonly ReviewSummary[]): Array<{ group: OpenGroup; items: ReviewSummary[] }> {
  return GROUP_ORDER.map((group) => ({ group, items: items.filter((i) => groupOf(i) === group).sort(newestFirst) })).filter((g) => g.items.length > 0);
}

/** The open items in the order the list shows them. */
export function openOrder(items: readonly ReviewSummary[]): ReviewSummary[] {
  return groupOpen(items).flatMap((g) => g.items);
}

/** After deciding `doneId`, the item to open next: the one after it in the list, else the first, else null. */
export function nextOpenId(items: readonly ReviewSummary[], doneId: string): string | null {
  const order = openOrder(items);
  const i = order.findIndex((x) => x.id === doneId);
  const rest = order.filter((x) => x.id !== doneId);
  if (rest.length === 0) return null;
  if (i < 0) return rest[0]!.id;
  return (order[i + 1] ?? rest[0]!).id;
}

/** The text in the reader's language, else the first one written (Hebrew first). */
export function textIn(text: ReviewText | null | undefined, language: ReviewLocale): string {
  if (!text) return '';
  return text[language] ?? text.he ?? text.ar ?? text.en ?? '';
}

export function latestVersion(item: Pick<ReviewDetail, 'versions'>): ReviewVersion | null {
  return item.versions.reduce<ReviewVersion | null>((a, v) => (a === null || v.n > a.n ? v : a), null);
}

export function liveDecisions(item: Pick<ReviewDetail, 'decisions'>): ReviewDecision[] {
  return item.decisions.filter((d) => !d.withdrawn);
}

/** The meeting answer waiting for his Confirm or Correct on the latest version, or null. */
export function meetingAnswer(item: ReviewDetail): ReviewDecision | null {
  const v = latestVersion(item);
  if (!v || item.status !== 'to_confirm') return null;
  return liveDecisions(item).filter((d) => d.versionId === v.id && d.source === 'meeting').at(-1) ?? null;
}

/** His latest decision (History's line), or null. */
export function lastDecision(item: ReviewDetail): ReviewDecision | null {
  return liveDecisions(item).at(-1) ?? null;
}

/** His note on the version before (asked for changes), shown under "Show version {n}". */
export function noteOnVersion(item: ReviewDetail, versionId: string): string | null {
  return liveDecisions(item).filter((d) => d.versionId === versionId && d.outcome === 'changes_asked').at(-1)?.text ?? null;
}

/** A question can be sent once an option is picked (Other needs text) or text is written. */
export function canSendAnswer(input: { hasOptions: boolean; optionKey: string | null; other: boolean; text: string }): boolean {
  const text = input.text.trim().length > 0;
  if (!input.hasOptions) return text;
  if (input.other) return text;
  return input.optionKey !== null || text;
}

/** The public byline, as the website renders it from the approval record. */
export function bylinePreview(template: string, name: string, title: string, date: string, separator: string): string {
  const who = [name.trim(), title.trim()].filter(Boolean).join(separator);
  return template.replace('{name}', who).replace('{date}', date);
}

/** Drafts stay on this device per item (offline, or a send that failed): never sent by themselves. */
const DRAFT_PREFIX = 'mtb3a.reviewDraft.';
export interface ReviewDraft {
  optionKey: string | null;
  other: boolean;
  text: string;
}

export function loadDraft(itemId: string, storage: Pick<Storage, 'getItem'> = localStorage): ReviewDraft | null {
  try {
    const raw = storage.getItem(DRAFT_PREFIX + itemId);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<ReviewDraft>;
    return { optionKey: typeof d.optionKey === 'string' ? d.optionKey : null, other: d.other === true, text: typeof d.text === 'string' ? d.text : '' };
  } catch {
    return null;
  }
}

export function saveDraft(itemId: string, draft: ReviewDraft | null, storage: Pick<Storage, 'setItem' | 'removeItem'> = localStorage): void {
  try {
    if (!draft || (!draft.optionKey && !draft.other && !draft.text.trim())) storage.removeItem(DRAFT_PREFIX + itemId);
    else storage.setItem(DRAFT_PREFIX + itemId, JSON.stringify(draft));
  } catch {
    /* storage full or blocked: the draft lives in the page only */
  }
}
