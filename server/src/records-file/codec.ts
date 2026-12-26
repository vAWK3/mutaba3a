import type { LocalSnapshotMaps } from '../repositories/memory.js';

/**
 * The records file's text (MUT-286 D2, brief §2.5), shared by the hosted export's
 * route (MUT-325) and the portal's Download (`src/hosted/recordsExport/recordsFile.ts`): a `MemoryLedgerStore` snapshot as JSON, with the three things
 * JSON can't hold tagged so they come back as themselves — `Map` (every
 * snapshot field), `Date` (timestamps) and `bigint` (minor-unit amounts,
 * which must never pass through a float). Pure: the portal bundles it.
 */

export const RECORDS_FILE_KIND = 'mutaba3a-local-records';

/** Every map a snapshot has, in `MemoryLedgerStore.snapshot()`'s order. A file missing one is refused, never half-restored. */
export const SNAPSHOT_FIELDS: readonly (keyof LocalSnapshotMaps)[] = [
  'orgs', 'ints', 'custs', 'projs', 'refs', 'rates', 'agrs', 'insts', 'charges', 'recs', 'supps', 'versions', 'files', 'pays',
  'allocs', 'credits', 'counters', 'props', 'people', 'members', 'exps', 'expCats', 'expReceipts', 'convs', 'expGroups', 'groupMarks', 'inbox',
  // MUT-254 (format 6)
  'vendors', 'vendorNames',
  // MUT-643 (format 22)
  'refunds',
  // MUT-1472 (format 31)
  'paymentAccounts',
  // MUT-1443 (format 34)
  'cheques',
  // MUT-1456 (format 46)
  'groupProjects',
  // MUT-1515 (format 47)
  'budgets', 'budgetLines', 'budgetLineChanges', 'budgetSettings',
  // MUT-2456 (format 48)
  'savingsGoals', 'savingsGoalEntries',
  // MUT-2452 (format 49)
  'ownWithdrawals',
  // MUT-2462 (format 51)
  'regularItems',
  'regularMonths',
];

/**
 * The format a field first appeared in. A file older than that has no such map and still restores (the local-mode
 * migrations add it empty); every other field must be present in every file.
 */
export const SNAPSHOT_FIELD_SINCE: Partial<Record<keyof LocalSnapshotMaps, number>> = { vendors: 6, vendorNames: 6, refunds: 22, paymentAccounts: 31, cheques: 33, groupProjects: 46, budgets: 47, budgetLines: 47, budgetLineChanges: 47, budgetSettings: 47, savingsGoals: 48, savingsGoalEntries: 48, ownWithdrawals: 49, regularItems: 51, regularMonths: 53 };

/** The fields a file of `formatVersion` must carry; a missing one is refused, never half-restored. */
export function requiredSnapshotFields(formatVersion: number): readonly (keyof LocalSnapshotMaps)[] {
  return SNAPSHOT_FIELDS.filter((field) => formatVersion >= (SNAPSHOT_FIELD_SINCE[field] ?? 0));
}

/**
 * MUT-325: a file made from a hosted account, not on a device. A label, not a format change: it sits beside `maps`,
 * so the format version stays and older builds read the file as they always did.
 */
export const HOSTED_EXPORT_ORIGIN = 'hosted-export';

export interface RecordsFileHeader {
  formatVersion: number;
  savedAt: Date;
  origin?: typeof HOSTED_EXPORT_ORIGIN;
}

/**
 * MUT-1732: one of the profile's conversations with an accountant, as the hosted export writes it. It sits beside `maps`
 * (like `origin`), so the format version stays, local mode's restore ignores it, and any build reads the file as before.
 * Plain JSON: ISO dates, no tags. Never another person's address or id.
 */
export interface ExportedConversation {
  profileId: string;
  accountantName: string | null;
  /** MUT-1714: `file` is the message's file (its bytes from GET /v1/records-export/conversation-files/{id}); absent without one. */
  messages: Array<{ from: 'client' | 'accountant'; mine: boolean; authorName: string | null; body: string; createdAt: string; file?: { id: string; filename: string } }>;
}

/** One run of one field's entries; a field's pages arrive together, fields in `SNAPSHOT_FIELDS` order. */
export interface RecordsFilePage {
  field: keyof LocalSnapshotMaps;
  entries: ReadonlyArray<readonly [unknown, unknown]>;
}

const MAP_TAG = '$map';
const DATE_TAG = '$date';
const BIGINT_TAG = '$bigint';

export function encodeTagged(value: unknown): unknown {
  if (value instanceof Map) return { [MAP_TAG]: [...value].map(([k, v]) => [k, encodeTagged(v)]) };
  if (value instanceof Date) return { [DATE_TAG]: value.toISOString() };
  if (typeof value === 'bigint') return { [BIGINT_TAG]: value.toString() };
  if (Array.isArray(value)) return value.map(encodeTagged);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encodeTagged(v)]));
  }
  return value;
}

/** The inverse of `encodeTagged`. `malformedEntry` is called for a `$map` entry that isn't a `[key, value]` pair. */
export function decodeTagged(value: unknown, malformedEntry: () => never = () => { throw new Error('malformed records file map entry'); }): unknown {
  if (Array.isArray(value)) return value.map((v) => decodeTagged(v, malformedEntry));
  if (value === null || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length === 1) {
    const [tag] = keys;
    const tagged = record[tag as string];
    if (tag === MAP_TAG && Array.isArray(tagged)) {
      return new Map(tagged.map((entry: unknown) => {
        if (!Array.isArray(entry) || entry.length !== 2) malformedEntry();
        return [entry[0], decodeTagged(entry[1], malformedEntry)] as const;
      }));
    }
    if (tag === DATE_TAG && typeof tagged === 'string') return new Date(tagged);
    if (tag === BIGINT_TAG && typeof tagged === 'string') return BigInt(tagged);
  }
  return Object.fromEntries(keys.map((k) => [k, decodeTagged(record[k], malformedEntry)]));
}

function headerJson(header: RecordsFileHeader): Record<string, unknown> {
  return { kind: RECORDS_FILE_KIND, formatVersion: header.formatVersion, savedAt: header.savedAt.toISOString(), ...(header.origin ? { origin: header.origin } : {}) };
}

/** The whole file in one string, from maps already in memory (a device's own download). */
export function encodeRecordsFileText(header: RecordsFileHeader, maps: LocalSnapshotMaps, conversations?: readonly ExportedConversation[]): string {
  return JSON.stringify({ ...headerJson(header), maps: encodeTagged(maps), ...(conversations && conversations.length > 0 ? { conversations } : {}) });
}

/** MUT-1732: a file's `conversations`, kept only when it is a list of objects (anything else reads as none). */
export function conversationsOfFile(parsed: unknown): ExportedConversation[] {
  const list = (parsed as { conversations?: unknown } | null)?.conversations;
  return Array.isArray(list) ? list.filter((c): c is ExportedConversation => c !== null && typeof c === 'object' && Array.isArray((c as ExportedConversation).messages)) : [];
}

/**
 * The same file, as its pages arrive (MUT-325): a hosted export never holds a
 * whole profile in memory, only the page being written, and is pulled a chunk
 * at a time so a slow reader slows the reads. Every field is written exactly
 * once, in `SNAPSHOT_FIELDS` order, an empty map for a field no page names; a
 * page for a field already passed is a bug and throws.
 */
export async function* recordsFileChunks(header: RecordsFileHeader, pages: AsyncIterable<RecordsFilePage>, conversations?: () => Promise<readonly ExportedConversation[]>): AsyncGenerator<string> {
  const head = JSON.stringify(headerJson(header));
  yield `${head.slice(0, -1)},"maps":{`;
  let next = 0; // the first field not yet written
  let open = false; // the last written field's map is still open
  let empty = true; // nothing written yet in the open map
  const opening = (index: number) => `${index === 0 ? '' : ','}${JSON.stringify(SNAPSHOT_FIELDS[index])}:{"${MAP_TAG}":[`;

  for await (const page of pages) {
    const index = SNAPSHOT_FIELDS.indexOf(page.field);
    const continuing = open && index === next - 1;
    if (!continuing && index < next) throw new Error(`records file pages out of order at ${String(page.field)}`);
    if (!continuing) {
      let skipped = open ? ']}' : '';
      for (; next < index; next++) skipped += `${opening(next)}]}`;
      yield `${skipped}${opening(index)}`;
      next = index + 1;
      open = true;
      empty = true;
    }
    if (page.entries.length === 0) continue;
    const body = page.entries.map(([k, v]) => JSON.stringify([k, encodeTagged(v)])).join(',');
    yield empty ? body : `,${body}`;
    empty = false;
  }

  let tail = open ? ']}' : '';
  for (; next < SNAPSHOT_FIELDS.length; next++) tail += `${opening(next)}]}`;
  // MUT-1732: the conversations after the maps, beside them; none written when there are none.
  const talks = conversations ? await conversations() : [];
  yield `${tail}}${talks.length > 0 ? `,"conversations":${JSON.stringify(talks)}` : ''}}`;
}

/** `recordsFileChunks`, pushed to `write` (tests, and callers with a sink rather than a reader). */
export async function writeRecordsFile(write: (chunk: string) => Promise<void>, header: RecordsFileHeader, pages: AsyncIterable<RecordsFilePage>, conversations?: () => Promise<readonly ExportedConversation[]>): Promise<void> {
  for await (const chunk of recordsFileChunks(header, pages, conversations)) await write(chunk);
}
