import type { LocalSnapshotMaps } from '../../../server/src/repositories/memory.js';
import { CURRENT_STORE_SNAPSHOT_VERSION } from '../../../server/src/records-file/format.js';
import { conversationsOfFile, decodeTagged, encodeRecordsFileText, HOSTED_EXPORT_ORIGIN, RECORDS_FILE_KIND, requiredSnapshotFields, SNAPSHOT_FIELDS, type ExportedConversation, type RecordsFileHeader } from '../../../server/src/records-file/codec.js';
import { RecordsFileRefused } from '../session/recordsExportContract.js';

/**
 * The "Download my records" file (D2, brief §2.5): the snapshot as JSON, with
 * the three things JSON can't hold tagged so they come back as themselves:
 * `Map` (every snapshot field), `Date` (timestamps) and `bigint` (minor-unit
 * amounts, which must never pass through a float). The export reads each
 * profile's file from the server with it, refuses one that is cut off or
 * newer than this build, and writes the merged file.
 */

export { RECORDS_FILE_KIND };

/** The server's own number, never a second counter that could drift from it. */
export const RECORDS_FORMAT_VERSION = CURRENT_STORE_SNAPSHOT_VERSION;

export interface RecordsSnapshot {
  formatVersion: number;
  savedAt: Date;
  maps: LocalSnapshotMaps;
}

interface RecordsFile {
  kind: typeof RECORDS_FILE_KIND;
  formatVersion: number;
  savedAt: string;
  origin?: string;
  maps: unknown;
}

function refuseMalformed(): never {
  throw new RecordsFileRefused('not-a-records-file');
}

/** MUT-1732: a hosted export also writes the account's conversations beside `maps`. */
export function encodeRecordsFile(snapshot: RecordsSnapshot, origin?: RecordsFileHeader['origin'], conversations?: readonly ExportedConversation[]): string {
  return encodeRecordsFileText({ formatVersion: snapshot.formatVersion, savedAt: snapshot.savedAt, ...(origin ? { origin } : {}) }, snapshot.maps, conversations);
}

/** The file's snapshot, in this build's format. */
export function decodeRecordsFile(text: string): RecordsSnapshot {
  return decodeRecordsFileWithOrigin(text).snapshot;
}

/** The snapshot, whether the file is an export from an account (MUT-325), and the account's conversations (MUT-1732). */
export function decodeRecordsFileWithOrigin(text: string): { snapshot: RecordsSnapshot; fromAccount: boolean; conversations: ExportedConversation[] } {
  let parsed: Partial<RecordsFile>;
  try {
    parsed = JSON.parse(text) as Partial<RecordsFile>;
  } catch {
    throw new RecordsFileRefused('not-a-records-file');
  }
  if (parsed?.kind !== RECORDS_FILE_KIND || typeof parsed.formatVersion !== 'number' || typeof parsed.savedAt !== 'string') {
    throw new RecordsFileRefused('not-a-records-file');
  }
  if (parsed.formatVersion > RECORDS_FORMAT_VERSION) throw new RecordsFileRefused('too-new');
  const maps = decodeTagged(parsed.maps, refuseMalformed);
  if (!isSnapshotMaps(maps, parsed.formatVersion)) throw new RecordsFileRefused('not-a-records-file');
  return {
    snapshot: { formatVersion: RECORDS_FORMAT_VERSION, savedAt: new Date(parsed.savedAt), maps: withEveryField(maps) },
    fromAccount: parsed.origin === HOSTED_EXPORT_ORIGIN,
    conversations: conversationsOfFile(parsed),
  };
}

/** Every field the file's format has must be a Map; a file missing one (or from something else) is refused, never half-read. */
function isSnapshotMaps(value: unknown, formatVersion: number): value is LocalSnapshotMaps {
  if (value === null || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return requiredSnapshotFields(formatVersion).every((field) => record[field] instanceof Map);
}

/** A field newer than the file's format is absent (an API a release behind this page): it reads as empty. */
function withEveryField(maps: LocalSnapshotMaps): LocalSnapshotMaps {
  const missing = SNAPSHOT_FIELDS.filter((field) => !(maps[field] instanceof Map));
  return missing.length === 0 ? maps : { ...maps, ...Object.fromEntries(missing.map((field) => [field, new Map()])) };
}
