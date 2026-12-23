import { contentHash } from './hash.js';
import { findPersonalData } from './personal-data.js';
import {
  REVIEW_CONTENT_KINDS,
  REVIEW_LOCALES,
  type LocalizedText,
  type NewReviewEvent,
  type ReviewActorKind,
  type ReviewContentKind,
  type ReviewDecisionRecord,
  type ReviewerPublic,
  type ReviewItemKind,
  type ReviewItemState,
  type ReviewOption,
  type ReviewOutcome,
  type ReviewPlan,
  type ReviewRefusal,
  type ReviewVersionFile,
  type ReviewVersionRecord,
} from './records.js';
import { latestSentVersion, liveDecisionsOn, statusOf } from './status.js';

/**
 * MUT-2257 (ADR-661): the review desk's rules, pure. Each takes the item's state (read under its lock) and answers a
 * plan for the repository to write in one transaction, or a refusal the route maps to its answer:
 *
 *   REVIEW_CLOSED (409)           the item is closed
 *   REVIEW_VERSION_STALE (409)    the decision names a version that is not the latest sent one
 *   REVIEW_NOT_MEETING (409)      confirm or correct without a meeting answer to confirm
 *   REVIEW_ALREADY_DECIDED (409)  the latest version already has the reviewer's decision
 *   REVIEWER_NAME_REQUIRED (409)  an approval before the reviewer consented to show his name
 *   REVIEW_PERSONAL_DATA (409)    customer data in the text ({ field, kind })
 *   REVIEW_INVALID (422)          a malformed input ({ field, reason })
 *   REVIEW_WITHDRAW_EXPIRED (409) a withdrawal after its window, or of someone else's decision
 */

/** The window in which the reviewer's own decision may be withdrawn (the client's Undo is 6 s; the server allows 10). */
export const WITHDRAW_WINDOW_MS = 10_000;
/**
 * Hosts a context link may point at: our public site only, the apex and its www, from the website's origin
 * (WEBSITE_ORIGIN, which Terraform sets from config/hosts.json). No origin: no link is ours.
 */
export function contextHostsOf(websiteOrigin: string | null | undefined): readonly string[] {
  if (!websiteOrigin) return [];
  const host = new URL(websiteOrigin).hostname;
  const apex = host.startsWith('www.') ? host.slice(4) : host;
  return [apex, `www.${apex}`];
}
export const MAX_TITLE = 200;
export const MAX_BODY = 20_000;
export const MAX_NOTE = 4_000;
export const MAX_OPTION_LABEL = 200;
export const MAX_OPTIONS = 6;
export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const FILE_TYPES: readonly string[] = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
const OPTION_KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const TICKET_KEY = /^[A-Z][A-Z0-9]{1,9}-\d{1,7}$/;
const SHA256 = /^[0-9a-f]{64}$/;

export interface ReviewActor {
  kind: ReviewActorKind;
  /** The person (reviewer or operator); null for the admin token and the system. */
  userId: string | null;
}

const refuse = (refused: string, details?: Record<string, unknown>): ReviewRefusal => (details ? { refused, details } : { refused });
const invalid = (field: string, reason: string): ReviewRefusal => refuse('REVIEW_INVALID', { field, reason });

export function isRefusal(x: unknown): x is ReviewRefusal {
  return typeof x === 'object' && x !== null && typeof (x as ReviewRefusal).refused === 'string';
}

/** At least one locale present, each trimmed, non-empty and within `max`. Unknown keys are refused. */
export function cleanText(value: unknown, field: string, max: number): LocalizedText | ReviewRefusal {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return invalid(field, 'not_localized');
  const out: LocalizedText = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!(REVIEW_LOCALES as readonly string[]).includes(key)) return invalid(field, 'unknown_locale');
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== 'string') return invalid(field, 'not_text');
    const text = raw.trim();
    if (text.length === 0) continue;
    if (text.length > max) return invalid(field, 'too_long');
    out[key as keyof LocalizedText] = text;
  }
  return Object.keys(out).length === 0 ? invalid(field, 'empty') : out;
}

export function checkContextUrl(url: string | null | undefined, hosts: readonly string[]): string | null | ReviewRefusal {
  if (url === null || url === undefined || url === '') return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return invalid('contextUrl', 'not_url');
  }
  if (parsed.protocol !== 'https:' || !hosts.includes(parsed.hostname) || parsed.username || parsed.password || parsed.port) return invalid('contextUrl', 'not_our_site');
  if (url.length > 300) return invalid('contextUrl', 'too_long');
  return parsed.toString();
}

/** A file as a caller sends it: its facts; `storageKey` only once its bytes are stored. */
export type ReviewFileInput = Omit<ReviewVersionFile, 'storageKey'> & { storageKey?: string | null | undefined };

function checkFiles(files: readonly ReviewFileInput[] | undefined): ReviewVersionFile[] | ReviewRefusal {
  const list = files ?? [];
  if (list.length > MAX_FILES) return invalid('files', 'too_many');
  for (const f of list) {
    if (!f.name || f.name.length > 200) return invalid('files', 'name');
    if (!FILE_TYPES.includes(f.mimeType)) return invalid('files', 'type');
    if (!Number.isInteger(f.sizeBytes) || f.sizeBytes <= 0 || f.sizeBytes > MAX_FILE_BYTES) return invalid('files', 'size');
    if (!SHA256.test(f.sha256)) return invalid('files', 'sha256');
  }
  return list.map((f) => ({ name: f.name, mimeType: f.mimeType, sizeBytes: f.sizeBytes, sha256: f.sha256, storageKey: f.storageKey ?? null }));
}

const textFields = (prefix: string, text: LocalizedText | null | undefined) => (text ? REVIEW_LOCALES.map((l) => [`${prefix}.${l}`, text[l]] as const) : []);

/** The guard over everything a version or an item carries. */
function guardPersonalData(fields: ReadonlyArray<readonly [string, string | null | undefined]>): ReviewRefusal | null {
  const hit = findPersonalData(fields);
  return hit ? refuse('REVIEW_PERSONAL_DATA', { field: hit.field, kind: hit.kind }) : null;
}

export interface NewItemInput {
  kind: ReviewItemKind;
  contentKind?: ReviewContentKind | null | undefined;
  title: unknown;
  body: unknown;
  options?: Array<{ key: string; label: unknown }> | null | undefined;
  contextUrl?: string | null | undefined;
  ticketKey?: string | null | undefined;
  files?: ReviewFileInput[] | undefined;
}

export interface CleanItem {
  kind: ReviewItemKind;
  contentKind: ReviewContentKind | null;
  title: LocalizedText;
  body: LocalizedText;
  options: ReviewOption[];
  contextUrl: string | null;
  ticketKey: string | null;
  files: ReviewVersionFile[];
}

/** A new item's input, checked and trimmed, or the first refusal. */
export function checkNewItem(input: NewItemInput, contextHosts: readonly string[] = []): CleanItem | ReviewRefusal {
  if (input.kind !== 'question' && input.kind !== 'content') return invalid('kind', 'unknown');
  const contentKind = input.kind === 'content' ? (input.contentKind ?? null) : null;
  if (input.kind === 'content' && (contentKind === null || !REVIEW_CONTENT_KINDS.includes(contentKind))) return invalid('contentKind', 'required');
  if (input.kind === 'question' && input.contentKind) return invalid('contentKind', 'question');
  const title = cleanText(input.title, 'title', MAX_TITLE);
  if (isRefusal(title)) return title;
  const body = cleanText(input.body, 'body', MAX_BODY);
  if (isRefusal(body)) return body;
  const rawOptions = input.options ?? [];
  if (input.kind === 'content' && rawOptions.length > 0) return invalid('options', 'content');
  if (rawOptions.length === 1 || rawOptions.length > MAX_OPTIONS) return invalid('options', 'count');
  const options: ReviewOption[] = [];
  for (const o of rawOptions) {
    if (typeof o.key !== 'string' || !OPTION_KEY.test(o.key) || options.some((x) => x.key === o.key)) return invalid('options', 'key');
    const label = cleanText(o.label, 'options', MAX_OPTION_LABEL);
    if (isRefusal(label)) return label;
    options.push({ key: o.key, label });
  }
  const contextUrl = checkContextUrl(input.contextUrl, contextHosts);
  if (isRefusal(contextUrl)) return contextUrl;
  const ticketKey = input.ticketKey ?? null;
  if (ticketKey !== null && !TICKET_KEY.test(ticketKey)) return invalid('ticketKey', 'format');
  const files = checkFiles(input.files);
  if (isRefusal(files)) return files;
  const leak = guardPersonalData([
    ...textFields('title', title),
    ...textFields('body', body),
    ...options.flatMap((o, i) => textFields(`options[${i}]`, o.label)),
    ...files.map((f, i) => [`files[${i}].name`, f.name] as const),
  ]);
  if (leak) return leak;
  return { kind: input.kind, contentKind, title, body, options, contextUrl, ticketKey, files };
}

/** A version record for an item (`n` given by the caller: 1 for a new item, the next one for a new version). */
export function buildVersion(input: { id: string; itemId: string; n: number; body: LocalizedText; whatChanged: LocalizedText | null; files: ReviewVersionFile[]; send: boolean; at: Date }): ReviewVersionRecord {
  return { id: input.id, itemId: input.itemId, n: input.n, body: input.body, whatChanged: input.whatChanged, files: input.files, contentHash: contentHash(input.body, input.files), sentAt: input.send ? input.at : null, createdAt: input.at };
}

const event = (itemId: string, actor: ReviewActor, action: NewReviewEvent['action'], id: string, at: Date, metadata: Record<string, unknown> | null = null): NewReviewEvent => ({
  id,
  itemId,
  action,
  actorKind: actor.kind,
  actorId: actor.userId,
  metadata,
  createdAt: at,
});

function planWith(state: ReviewItemState, change: Partial<Pick<ReviewItemState, 'versions' | 'decisions'>> & { closedAt?: Date | null }) {
  return statusOf({
    item: { ...state.item, closedAt: change.closedAt === undefined ? state.item.closedAt : change.closedAt },
    versions: change.versions ?? state.versions,
    decisions: change.decisions ?? state.decisions,
  });
}

export interface NewVersionInput {
  body: unknown;
  whatChanged: unknown;
  files?: ReviewFileInput[] | undefined;
  send: boolean;
}

/** A new version: the next number, sent now or kept as a draft; reopens the item. Refused on a closed item. */
export function addVersionRule(input: NewVersionInput & { versionId: string; eventIds: [string, string]; actor: ReviewActor; at: Date }) {
  return (state: ReviewItemState): { plan: ReviewPlan; value: ReviewVersionRecord } | ReviewRefusal => {
    if (state.item.closedAt !== null) return refuse('REVIEW_CLOSED');
    if (state.versions.some((v) => v.sentAt === null)) return refuse('REVIEW_DRAFT_PENDING');
    const body = cleanText(input.body, 'body', MAX_BODY);
    if (isRefusal(body)) return body;
    const whatChanged = cleanText(input.whatChanged, 'whatChanged', MAX_TITLE);
    if (isRefusal(whatChanged)) return whatChanged;
    const files = checkFiles(input.files);
    if (isRefusal(files)) return files;
    const leak = guardPersonalData([...textFields('body', body), ...textFields('whatChanged', whatChanged), ...files.map((f, i) => [`files[${i}].name`, f.name] as const)]);
    if (leak) return leak;
    const n = Math.max(0, ...state.versions.map((v) => v.n)) + 1;
    const version = buildVersion({ id: input.versionId, itemId: state.item.id, n, body, whatChanged, files, send: input.send, at: input.at });
    const events = [event(state.item.id, input.actor, 'version_added', input.eventIds[0], input.at, { n })];
    if (input.send) events.push(event(state.item.id, input.actor, 'sent', input.eventIds[1], input.at, { n }));
    return { plan: { version, status: planWith(state, { versions: [...state.versions, version] }), updatedAt: input.at, events }, value: version };
  };
}

/** Sends the item's draft version. Refused when there is none or the item is closed. */
export function sendRule(input: { eventId: string; actor: ReviewActor; at: Date }) {
  return (state: ReviewItemState): { plan: ReviewPlan; value: ReviewVersionRecord } | ReviewRefusal => {
    if (state.item.closedAt !== null) return refuse('REVIEW_CLOSED');
    const draft = state.versions.find((v) => v.sentAt === null);
    if (!draft) return refuse('REVIEW_NOTHING_TO_SEND');
    const sent = { ...draft, sentAt: input.at };
    const versions = state.versions.map((v) => (v.id === draft.id ? sent : v));
    return { plan: { sendVersionId: { id: draft.id, at: input.at }, status: planWith(state, { versions }), updatedAt: input.at, events: [event(state.item.id, input.actor, 'sent', input.eventId, input.at, { n: draft.n })] }, value: sent };
  };
}

export interface DecideInput {
  decisionId: string;
  eventId: string;
  actor: ReviewActor;
  versionId: string;
  outcome: ReviewOutcome;
  source: 'reviewer' | 'meeting';
  optionKey?: string | null | undefined;
  text?: string | null | undefined;
  /** Meeting answers: the day it was said (YYYY-MM-DD). */
  saidOn?: string | null;
  /** The reviewer's consented public name and title, read before the transaction; null without consent. */
  reviewerPublic: ReviewerPublic | null;
  at: Date;
}

const REVIEWER_OUTCOMES: Record<'question' | 'content', readonly ReviewOutcome[]> = {
  question: ['answered', 'confirmed', 'corrected'],
  content: ['approved', 'changes_asked'],
};

function checkDecision(state: ReviewItemState, input: DecideInput, last: ReviewDecisionRecord | undefined): ReviewRefusal | { optionKey: string | null; text: string | null } {
  const text = input.text?.trim() ? input.text.trim() : null;
  if (text !== null && text.length > MAX_BODY) return invalid('text', 'too_long');
  const optionKey = input.optionKey ?? null;
  if (optionKey !== null && !state.item.options.some((o) => o.key === optionKey)) return invalid('optionKey', 'not_offered');
  if (input.source === 'meeting') {
    if (state.item.kind !== 'question' || input.outcome !== 'answered') return invalid('outcome', 'meeting_answers_only');
    if (!input.saidOn || !/^\d{4}-\d{2}-\d{2}$/.test(input.saidOn)) return invalid('saidOn', 'required');
    if (last && last.source === 'reviewer') return refuse('REVIEW_ALREADY_DECIDED');
    if (optionKey === null && text === null) return invalid('text', 'empty');
    return { optionKey, text };
  }
  if (!REVIEWER_OUTCOMES[state.item.kind].includes(input.outcome)) return invalid('outcome', 'not_for_kind');
  if (input.outcome === 'confirmed' || input.outcome === 'corrected') {
    if (!last || last.source !== 'meeting') return refuse('REVIEW_NOT_MEETING');
    if (input.outcome === 'corrected' && optionKey === null && text === null) return invalid('text', 'empty');
    return input.outcome === 'confirmed' ? { optionKey: last.optionKey, text: last.text } : { optionKey, text };
  }
  if (last && last.source === 'reviewer') return refuse('REVIEW_ALREADY_DECIDED');
  if (last && last.source === 'meeting') return refuse('REVIEW_ALREADY_DECIDED', { confirm: true });
  if (input.outcome === 'answered' && optionKey === null && text === null) return invalid('text', 'empty');
  if (input.outcome === 'changes_asked' && text === null) return invalid('text', 'empty');
  if (input.outcome === 'approved') {
    if (!input.reviewerPublic) return refuse('REVIEWER_NAME_REQUIRED');
    if (optionKey !== null) return invalid('optionKey', 'not_offered');
  }
  return { optionKey, text };
}

/**
 * A decision on the latest sent version: the reviewer's answer, approval, request for changes, confirmation or
 * correction of a meeting answer, or the operator's record of a meeting answer.
 */
export function decideRule(input: DecideInput) {
  return (state: ReviewItemState): { plan: ReviewPlan; value: ReviewDecisionRecord } | ReviewRefusal => {
    if (state.item.closedAt !== null) return refuse('REVIEW_CLOSED');
    const version = latestSentVersion(state.versions);
    if (!version || version.id !== input.versionId) return refuse('REVIEW_VERSION_STALE');
    const last = liveDecisionsOn(state.decisions, version.id).at(-1);
    const checked = checkDecision(state, input, last);
    if (isRefusal(checked)) return checked;
    const reviewerSide = input.source === 'reviewer';
    const stored: Omit<ReviewDecisionRecord, 'withdrawnAt'> = {
      id: input.decisionId,
      itemId: state.item.id,
      versionId: version.id,
      outcome: input.outcome,
      source: input.source,
      optionKey: checked.optionKey,
      text: checked.text,
      reviewerUserId: reviewerSide ? input.actor.userId : state.item.reviewerUserId,
      reviewerPublic: reviewerSide ? input.reviewerPublic : null,
      recordedByUserId: reviewerSide ? null : input.actor.userId,
      saidOn: input.source === 'meeting' ? (input.saidOn ?? null) : null,
      createdAt: input.at,
    };
    const decision: ReviewDecisionRecord = { ...stored, withdrawnAt: null };
    const status = planWith(state, { decisions: [...state.decisions, decision] });
    const metadata = { decisionId: decision.id, outcome: decision.outcome, source: decision.source, n: version.n };
    return { plan: { decision: stored, status, updatedAt: input.at, events: [event(state.item.id, input.actor, 'decided', input.eventId, input.at, metadata)] }, value: decision };
  };
}

/** The reviewer's own decision, within its window: a `decision_withdrawn` event; the decision row stays as it was. */
export function withdrawRule(input: { decisionId: string; eventId: string; actor: ReviewActor; at: Date }) {
  return (state: ReviewItemState): { plan: ReviewPlan; value: ReviewDecisionRecord } | ReviewRefusal => {
    const decision = state.decisions.find((d) => d.id === input.decisionId);
    if (!decision || decision.source !== 'reviewer' || decision.reviewerUserId !== input.actor.userId) return refuse('REVIEW_DECISION_NOT_FOUND');
    if (decision.withdrawnAt !== null || input.at.getTime() - decision.createdAt.getTime() > WITHDRAW_WINDOW_MS) return refuse('REVIEW_WITHDRAW_EXPIRED');
    if (state.item.closedAt !== null) return refuse('REVIEW_CLOSED');
    const withdrawn = { ...decision, withdrawnAt: input.at };
    const status = planWith(state, { decisions: state.decisions.map((d) => (d.id === decision.id ? withdrawn : d)) });
    return { plan: { status, updatedAt: input.at, events: [event(state.item.id, input.actor, 'decision_withdrawn', input.eventId, input.at, { decisionId: decision.id })] }, value: withdrawn };
  };
}

/** Closes the item. Its notes and record stay readable. */
export function closeRule(input: { eventId: string; actor: ReviewActor; at: Date }) {
  return (state: ReviewItemState): { plan: ReviewPlan; value: null } | ReviewRefusal => {
    if (state.item.closedAt !== null) return refuse('REVIEW_CLOSED');
    return { plan: { status: 'closed', closedAt: input.at, updatedAt: input.at, events: [event(state.item.id, input.actor, 'closed', input.eventId, input.at)] }, value: null };
  };
}

/** A note under the item (the reviewer's or an operator's). Never changes the status. */
export function noteRule(input: { noteId: string; eventId: string; actor: ReviewActor; authorKind: 'reviewer' | 'operator'; authorName: string | null; body: string; at: Date }) {
  return (state: ReviewItemState): { plan: ReviewPlan; value: ReviewItemState['notes'][number] } | ReviewRefusal => {
    if (state.item.closedAt !== null) return refuse('REVIEW_CLOSED');
    const body = input.body.trim();
    if (body.length === 0 || body.length > MAX_NOTE) return invalid('body', body.length === 0 ? 'empty' : 'too_long');
    if (input.authorKind === 'operator') {
      const leak = guardPersonalData([['body', body]]);
      if (leak) return leak;
    }
    const note = { id: input.noteId, itemId: state.item.id, authorKind: input.authorKind, authorUserId: input.actor.userId, authorName: input.authorName, body, createdAt: input.at };
    return { plan: { note, status: state.item.status, updatedAt: input.at, events: [event(state.item.id, input.actor, 'note_added', input.eventId, input.at, { noteId: note.id })] }, value: note };
  };
}

/** The reviewer's public name and title: at least one name; titles optional. Checked for personal data too. */
export function checkPublicProfile(input: { names: unknown; titles?: unknown }): ReviewerPublic | ReviewRefusal {
  const names = cleanText(input.names, 'names', 120);
  if (isRefusal(names)) return names;
  const titles = input.titles === undefined || input.titles === null ? {} : cleanText(input.titles, 'titles', 120);
  if (isRefusal(titles)) {
    if (titles.details?.['reason'] !== 'empty') return titles;
    return { names, titles: {} };
  }
  const leak = guardPersonalData([...textFields('names', names), ...textFields('titles', titles)]);
  return leak ?? { names, titles };
}
