import { randomUUID } from 'node:crypto';
import type { LedgerStore } from '../repositories/ports.js';
import type { LocalizedText, NewReviewEvent, ReviewerProfileRecord, ReviewerPublic, ReviewItemState, ReviewLocale, ReviewRefusal, ReviewTransactResult } from './records.js';
import {
  addVersionRule,
  buildVersion,
  checkNewItem,
  checkPublicProfile,
  closeRule,
  decideRule,
  isRefusal,
  noteRule,
  sendRule,
  withdrawRule,
  type DecideInput,
  type NewItemInput,
  type ReviewActor,
  type ReviewFileInput,
} from './rules.js';

/**
 * MUT-2257 (epic MUT-2250, ADR-661): the review desk's service. Every action goes through a pure rule (rules.ts) and
 * writes its audit event in the same transaction as its change. Who may call what is the routes' business (MUT-2258):
 * the reviewer's routes check REVIEW_POLICY first; the operator's and the agents' are behind their own gates.
 */
export interface ReviewDeps {
  store: Pick<LedgerStore, 'reviewDesk' | 'features'>;
  now: () => Date;
  newId?: () => string;
  /** The hosts a context link may name (contextHostsOf the website origin); none by default. */
  contextHosts?: readonly string[];
}

export type ReviewResult<T> = { ok: true; value: T; state: ReviewItemState } | { ok: false; refusal: ReviewRefusal };

const idOf = (deps: ReviewDeps) => deps.newId ?? randomUUID;

function resultOf<T>(r: ReviewTransactResult<T>): ReviewResult<T> {
  if (r.kind === 'missing') return { ok: false, refusal: { refused: 'REVIEW_NOT_FOUND' } };
  if (r.kind === 'refused') return { ok: false, refusal: r.refusal };
  return { ok: true, value: r.value, state: r.state };
}

/** The reviewer's consented public name and title, or null (no profile, or no consent yet). */
export async function reviewerPublicOf(deps: Pick<ReviewDeps, 'store'>, userId: string): Promise<ReviewerPublic | null> {
  const profile = await deps.store.reviewDesk.getProfile(userId);
  return profile && profile.nameShownConsentedAt !== null ? { names: profile.names, titles: profile.titles } : null;
}

export interface CreateReviewInput extends NewItemInput {
  reviewerUserId: string;
  via: 'operator' | 'agent';
  /** False keeps version 1 as a draft (the operator sends it later). Default: sent now. */
  send?: boolean | undefined;
  locale?: ReviewLocale;
}

/** Files an item: the thread, the item and version 1. The reviewer must hold the role (REVIEWER_NOT_FOUND otherwise). */
export async function createReview(deps: ReviewDeps, input: CreateReviewInput, actor: ReviewActor): Promise<ReviewResult<null>> {
  const clean = checkNewItem(input, deps.contextHosts ?? []);
  if (isRefusal(clean)) return { ok: false, refusal: clean };
  if ((await deps.store.reviewDesk.reviewerAt(input.reviewerUserId)) === null) return { ok: false, refusal: { refused: 'REVIEWER_NOT_FOUND' } };
  const at = deps.now();
  const newId = idOf(deps);
  const id = newId();
  const send = input.send ?? true;
  const version = buildVersion({ id: newId(), itemId: id, n: 1, body: clean.body, whatChanged: null, files: clean.files, send, at });
  const item = {
    id,
    kind: clean.kind,
    contentKind: clean.contentKind,
    title: clean.title,
    contextUrl: clean.contextUrl,
    ticketKey: clean.ticketKey,
    options: clean.options,
    // A new item has no decision: open (a draft too: the reviewer sees nothing until it is sent).
    status: 'open' as const,
    reviewerUserId: input.reviewerUserId,
    createdVia: input.via,
    createdAt: at,
    updatedAt: at,
    closedAt: null,
  };
  const base = { itemId: id, actorKind: actor.kind, actorId: actor.userId, createdAt: at };
  const events: NewReviewEvent[] = [{ ...base, id: newId(), action: 'created', metadata: { kind: clean.kind, via: input.via } }];
  if (send) events.push({ ...base, id: newId(), action: 'sent', metadata: { n: 1 } });
  const state = await deps.store.reviewDesk.createItem({ item, version, events, locale: input.locale ?? 'he' });
  return { ok: true, value: null, state };
}

export async function addVersion(deps: ReviewDeps, itemId: string, input: { body: unknown; whatChanged: unknown; files?: ReviewFileInput[] | undefined; send?: boolean | undefined }, actor: ReviewActor) {
  const newId = idOf(deps);
  return resultOf(await deps.store.reviewDesk.transact(itemId, addVersionRule({ ...input, send: input.send ?? true, versionId: newId(), eventIds: [newId(), newId()], actor, at: deps.now() })));
}

export async function sendDraft(deps: ReviewDeps, itemId: string, actor: ReviewActor) {
  return resultOf(await deps.store.reviewDesk.transact(itemId, sendRule({ eventId: idOf(deps)(), actor, at: deps.now() })));
}

export type DecisionRequest = Pick<DecideInput, 'versionId' | 'outcome' | 'optionKey' | 'text'>;

/** The reviewer's decision (answer, approve, ask for changes, confirm or correct a meeting answer). */
export async function decideAsReviewer(deps: ReviewDeps, itemId: string, input: DecisionRequest, reviewerUserId: string) {
  const newId = idOf(deps);
  const reviewerPublic = input.outcome === 'approved' ? await reviewerPublicOf(deps, reviewerUserId) : null;
  return resultOf(
    await deps.store.reviewDesk.transact(itemId, decideRule({ ...input, decisionId: newId(), eventId: newId(), actor: { kind: 'user', userId: reviewerUserId }, source: 'reviewer', reviewerPublic, at: deps.now() })),
  );
}

/** The operator's record of what the reviewer said in a meeting: `to_confirm` until the reviewer confirms or corrects it. */
export async function recordMeetingAnswer(deps: ReviewDeps, itemId: string, input: { versionId: string; optionKey?: string | null | undefined; text?: string | null | undefined; saidOn: string }, operatorUserId: string) {
  const newId = idOf(deps);
  return resultOf(
    await deps.store.reviewDesk.transact(
      itemId,
      decideRule({ ...input, outcome: 'answered', source: 'meeting', decisionId: newId(), eventId: newId(), actor: { kind: 'operator', userId: operatorUserId }, reviewerPublic: null, at: deps.now() }),
    ),
  );
}

/** The reviewer's Undo: within WITHDRAW_WINDOW_MS of his own decision. */
export async function withdrawDecision(deps: ReviewDeps, itemId: string, decisionId: string, reviewerUserId: string) {
  return resultOf(await deps.store.reviewDesk.transact(itemId, withdrawRule({ decisionId, eventId: idOf(deps)(), actor: { kind: 'user', userId: reviewerUserId }, at: deps.now() })));
}

export async function closeReview(deps: ReviewDeps, itemId: string, actor: ReviewActor) {
  return resultOf(await deps.store.reviewDesk.transact(itemId, closeRule({ eventId: idOf(deps)(), actor, at: deps.now() })));
}

export async function addNote(deps: ReviewDeps, itemId: string, input: { body: string; authorKind: 'reviewer' | 'operator'; authorName: string | null }, actor: ReviewActor) {
  const newId = idOf(deps);
  return resultOf(await deps.store.reviewDesk.transact(itemId, noteRule({ ...input, noteId: newId(), eventId: newId(), actor, at: deps.now() })));
}

/** Records the reviewer's first open of an item (an `opened` event once) and moves his read forward. */
export async function markSeen(deps: ReviewDeps, itemId: string, reviewerUserId: string): Promise<void> {
  const at = deps.now();
  const events = await deps.store.reviewDesk.eventsOf(itemId);
  if (!events.some((e) => e.action === 'opened' && e.actorId === reviewerUserId)) {
    await deps.store.reviewDesk.appendEvents([{ id: idOf(deps)(), itemId, action: 'opened', actorKind: 'user', actorId: reviewerUserId, metadata: null, createdAt: at }]);
  }
  await deps.store.reviewDesk.markSeen({ itemId, userId: reviewerUserId, at });
}

/**
 * The operator makes a person a reviewer: the role (`users.reviewerAt`) and the `review_desk` grant together. False when
 * the person does not exist. Removing does both too; the items assigned stay, and the policy stops showing them.
 */
export async function setReviewerRole(deps: ReviewDeps, input: { userId: string; on: boolean; operatorUserId: string }): Promise<boolean> {
  const at = deps.now();
  const event = { id: idOf(deps)(), itemId: null, action: input.on ? ('reviewer_granted' as const) : ('reviewer_removed' as const), actorKind: 'operator' as const, actorId: input.operatorUserId, metadata: { userId: input.userId }, createdAt: at };
  if (!(await deps.store.reviewDesk.setReviewer({ userId: input.userId, at: input.on ? at : null, event }))) return false;
  if (input.on) await deps.store.features.grant({ userId: input.userId, feature: 'review_desk', grantedBy: input.operatorUserId, at, audit: [] });
  else await deps.store.features.revoke({ userId: input.userId, feature: 'review_desk', at, audit: [] });
  return true;
}

/**
 * The reviewer sets his own public name and professional title (Basel, 2026-12-18: name + title + date on a reviewed
 * page, only after his consent at his first approval). Saving it is the consent: `nameShownConsentedAt` is stamped the
 * first time and kept. A later change applies to later approvals only (a decision keeps the name it was made under).
 */
export async function putReviewerProfile(deps: ReviewDeps, userId: string, input: { names: unknown; titles?: unknown }): Promise<{ ok: true; profile: ReviewerProfileRecord } | { ok: false; refusal: ReviewRefusal }> {
  const clean = checkPublicProfile(input);
  if (isRefusal(clean)) return { ok: false, refusal: clean };
  const at = deps.now();
  const before = await deps.store.reviewDesk.getProfile(userId);
  const profile: ReviewerProfileRecord = { userId, names: clean.names as LocalizedText, titles: clean.titles as LocalizedText, nameShownConsentedAt: before?.nameShownConsentedAt ?? at, updatedAt: at };
  const saved = await deps.store.reviewDesk.putProfile({ profile, event: { id: idOf(deps)(), itemId: null, action: 'profile_set', actorKind: 'user', actorId: userId, metadata: { first: before === null }, createdAt: at } });
  return { ok: true, profile: saved };
}
