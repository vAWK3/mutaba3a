import { todayFor, validationError } from '../agreements/compose.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { ApiError } from '../errors.js';
import { rulesOf } from '../jurisdictions/index.js';
import type { AttachmentRecord, BusinessPaperRecord, BusinessPaperTypeRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { isCustomKind, offeredTypes } from './custom-types.js';
import { PAPER_DOWNLOAD_TTL_SECONDS, PAPER_KINDS, paperKindOffered, paperKindSpec, paperState } from './papers.js';
import type { DocumentTypeLibrary } from './type-library.js';

/**
 * MUT-2790: what a profile's papers show and which kinds take a file, for everyone who keeps them: MTB3A's own screens
 * (routes/business-papers.ts) and the Barmajiyat business page (platform/setup/papers.ts). Where the files are kept is
 * behind `store.businessPapers`, so neither changes if they move.
 */
export interface PaperShelfDeps {
  store: Pick<LedgerStore, 'businessPapers' | 'issuing'>;
  /** Beneath the guard: the office's side of a custom type. */
  baseStore: Pick<LedgerStore, 'integrations' | 'entitlements'>;
  /** Makhzan's list of custom types; null = none are offered. */
  library: DocumentTypeLibrary | null;
}

export const serializeFile = (f: AttachmentRecord | null) => (f ? { name: f.filename, mimeType: f.mimeType, sizeBytes: f.sizeBytes, ready: f.status === 'READY' && f.scanStatus === 'CLEAN' } : null);

export const paperVersionView = async (store: PaperShelfDeps['store'], p: BusinessPaperRecord) => ({
  id: p.id,
  issuedOn: p.issuedOn,
  expiresOn: p.expiresOn,
  savedAt: p.createdAt.toISOString(),
  endedAt: (p.replacedAt ?? p.deletedAt)?.toISOString() ?? null,
  file: serializeFile(await store.businessPapers.fileOf(p.organizationId, p.attachmentId)),
});

export function assertPaperDates(issuedOn: string | null | undefined, expiresOn: string | null | undefined): void {
  if (issuedOn && expiresOn && expiresOn < issuedOn) throw validationError('EXPIRES_BEFORE_ISSUED', 'The expiry is before the issue date', { field: 'expiresOn' });
}

/** MUT-2400: the profile's copy of a custom kind; null for a fixed one, 404 for a kind the profile doesn't use. */
export async function paperTypeOf(store: PaperShelfDeps['store'], organizationId: string, kind: string): Promise<BusinessPaperTypeRecord | null> {
  if (!isCustomKind(kind)) return null;
  const type = (await store.businessPapers.types(organizationId)).find((t) => t.kind === kind);
  if (!type) throw new ApiError('NOT_FOUND', 'No paper of this kind');
  return type;
}

/** MUT-2400: a type no longer offered takes a new file only while it still holds one; so does a kind the country doesn't have (MUT-2754). */
export async function assertPaperFillable(deps: PaperShelfDeps, organizationId: string, kind: string, now: Date): Promise<void> {
  const { store } = deps;
  const type = await paperTypeOf(store, organizationId, kind);
  const spec = paperKindSpec(kind);
  if (spec && spec.needs === undefined) return;
  if ((await store.businessPapers.current(organizationId)).some((p) => p.kind === kind)) return;
  const offered = spec
    ? paperKindOffered(spec, (await rulesOf(store, organizationId)).offers)
    : type !== null && (await offeredTypes({ store: deps.baseStore, library: deps.library }, [type], now)).has(kind);
  if (!offered) throw new ApiError('NOT_FOUND', 'No paper of this kind');
}

/**
 * One row per kind, in the pack's order, then the custom types. A type shows while it holds a paper; empty, only while
 * offered, and only where `showsEmptyType` (an accountant sees their own office's).
 */
export async function paperRows(deps: PaperShelfDeps, organization: Organization, now: Date, showsEmptyType: (type: BusinessPaperTypeRecord) => boolean = () => true) {
  const { store } = deps;
  const today = todayFor(organization, now);
  const [papers, types, rules] = await Promise.all([store.businessPapers.current(organization.id), store.businessPapers.types(organization.id), rulesOf(store, organization.id)]);
  const current = new Map(papers.map((p) => [p.kind, p]));
  const row = async (kind: string) => {
    const p = current.get(kind) ?? null;
    return { state: paperState(p, today), paper: p ? await paperVersionView(store, p) : null };
  };
  const kinds = PAPER_KINDS.filter((spec) => current.has(spec.kind) || paperKindOffered(spec, rules.offers));
  const offered = await offeredTypes({ store: deps.baseStore, library: deps.library }, types, now);
  const shown = types.filter((t) => current.has(t.kind) || (offered.has(t.kind) && showsEmptyType(t)));
  const [items, custom] = await Promise.all([
    Promise.all(kinds.map(async (spec) => ({ kind: spec.kind, labels: spec.labels, expires: spec.expires, ...(await row(spec.kind)) }))),
    Promise.all(shown.map(async (t) => ({ kind: t.kind, name: t.name, labels: { he: t.name, ar: t.name, en: t.name }, expires: 'typical' as const, ...(await row(t.kind)) }))),
  ]);
  return { items, custom };
}

/** A paper's file as a short signed link: 404 when it isn't there, 409 FILE_NOT_READY until its scan is clean. */
export async function signedFile(storage: AttachmentStorage, file: AttachmentRecord | null, now: Date): Promise<{ url: string; expiresAt: string }> {
  if (!file) throw new ApiError('NOT_FOUND', 'No such file');
  if (file.status !== 'READY' || file.scanStatus !== 'CLEAN') throw new ApiError('CONFLICT', 'The file is not ready yet', { reason: 'FILE_NOT_READY' });
  const signed = await storage.signDownload(file.storageKey, { filename: file.filename, mimeType: file.mimeType, ttlSeconds: PAPER_DOWNLOAD_TTL_SECONDS, now, disposition: 'inline', generation: file.objectGeneration ?? null });
  return { url: signed.url, expiresAt: signed.expiresAt.toISOString() };
}
