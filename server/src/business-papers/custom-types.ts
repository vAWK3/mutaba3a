import { createHash } from 'node:crypto';
import type { BusinessPaperTypeRecord, LedgerStore } from '../repositories/ports.js';
import type { DocumentTypeLibrary } from './type-library.js';

/**
 * MUT-2400 (ADR-766): document types a business that asks (an accountant's office) names itself. Makhzan owns the list;
 * a profile keeps a copy of the types it uses. The kind its papers store is `custom_` and a short id, never the name,
 * so the one-current rule, reminders, links and history work as for a fixed kind.
 */
export const CUSTOM_KIND_PATTERN = /^custom_[0-9a-f]{12}$/;
export const isCustomKind = (kind: string): boolean => CUSTOM_KIND_PATTERN.test(kind);

/** What analytics send for a kind: a custom one is only ever `custom`. */
export const eventKind = (kind: string): string => (isCustomKind(kind) ? 'custom' : kind);

/** The same asking business and type give the same kind on every client, with no table of the business's own. */
export const customKindOf = (askingOrganizationId: string, libraryTypeId: string): string =>
  `custom_${createHash('sha256').update(`${askingOrganizationId}\n${libraryTypeId}`).digest('hex').slice(0, 12)}`;

/** Custom types in use on one profile; a removed one no longer counts. */
export const MAX_CUSTOM_TYPES = 20;
export const TYPE_NAME_MAX = 60;

/** Control characters (line breaks included) and the direction overrides, which would reorder the text around a name. */
const FORBIDDEN = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u;

/** The name as kept (trimmed), or null when it can't be one: empty, over 60 characters, or with a forbidden character. */
export function cleanTypeName(raw: string): string | null {
  const name = raw.normalize('NFC').trim();
  const length = [...name].length;
  return length === 0 || length > TYPE_NAME_MAX || FORBIDDEN.test(name) ? null : name;
}

/** A name as a copy keeps it, whatever length Makhzan answers. */
export const copiedTypeName = (name: string): string => [...name].slice(0, TYPE_NAME_MAX).join('');

/**
 * MUT-2398: what a copy takes from the office's list; null = nothing. A type that is not listed was removed and its name
 * erased there, so ours stays on the papers already filed.
 */
export function copyChange(copy: Pick<BusinessPaperTypeRecord, 'name' | 'removedAt'>, listed: { name: string; removed: boolean } | null, at: Date): { name: string; removedAt: Date | null } | null {
  const name = listed ? copiedTypeName(listed.name) : copy.name;
  const removedAt = !listed || listed.removed ? (copy.removedAt ?? at) : null;
  return name === copy.name && (removedAt === null) === (copy.removedAt === null) ? null : { name, removedAt };
}

/** Two names are one type when they differ only by surrounding space or letter case. */
export const sameTypeName = (a: string, b: string): boolean => a.normalize('NFC').trim().toLowerCase() === b.normalize('NFC').trim().toLowerCase();

/**
 * Whether Makhzan is on for the business that asks: its app is connected to that profile and `docs.requests` is switched
 * on (MUT-1843, by the operator); MUT-2688: `docs.signatures` for documents to sign, apart from it. An accountant with no business of their own has neither.
 */
export async function makhzanOn(store: Pick<LedgerStore, 'integrations' | 'entitlements'>, organizationId: string, now: Date, key: 'docs.requests' | 'docs.signatures' = 'docs.requests'): Promise<boolean> {
  const connection = await store.integrations.findByOrganizationAndProvider(organizationId, 'DOCS');
  if (connection?.status !== 'CONNECTED') return false;
  const rows = await store.entitlements.liveRows(organizationId);
  return rows.some((r) => r.key === key && r.revokedAt === null && r.startsAt <= now && (r.endsAt === null || r.endsAt > now));
}

/**
 * Which of a profile's types can still be picked or first filled: not removed, a library wired, and Makhzan on for the
 * business that owns the type. The others stay only while they hold a paper.
 */
export async function offeredTypes(deps: { store: Pick<LedgerStore, 'integrations' | 'entitlements'>; library: DocumentTypeLibrary | null }, types: readonly BusinessPaperTypeRecord[], now: Date): Promise<ReadonlySet<string>> {
  if (!deps.library) return new Set();
  const asking = [...new Set(types.map((t) => t.askingOrganizationId))];
  const on = new Set<string>();
  await Promise.all(asking.map(async (id) => void ((await makhzanOn(deps.store, id, now)) && on.add(id))));
  return new Set(types.filter((t) => t.removedAt === null && on.has(t.askingOrganizationId)).map((t) => t.kind));
}
