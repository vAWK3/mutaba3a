/**
 * The portal's view of the records export (MUT-325, ADR-156). The export
 * lives in `src/hosted/recordsExport/` and runs server code (the records-file
 * codec) checked under its own program (tsconfig.hosted-export.json, the
 * server's strictness). The portal reaches it through a module alias:
 *
 *  - for types, tsconfig.hosted.json maps `@mut/records-export` to this file;
 *  - for code, vite.config.ts (hosted) and vitest.config.ts map it to
 *    `src/hosted/recordsExport/hostedExport.ts`, loaded only when someone
 *    presses Download.
 *
 * Never import `exportHostedRecords` from this file: it is a declaration only.
 */

export type RecordsFileError = 'not-a-records-file' | 'too-new';

/** A profile's file from the server that can't be used: cut off or not a records file, or written by a newer build than this page. */
export class RecordsFileRefused extends Error {
  readonly reason: RecordsFileError;

  constructor(reason: RecordsFileError) {
    super(`The records file can't be read: ${reason}`);
    this.name = 'RecordsFileRefused';
    this.reason = reason;
  }
}

/** By name, not `instanceof`: the class can reach the portal from the lazy chunk's own module instance. */
export function isRecordsFileRefused(error: unknown): error is RecordsFileRefused {
  return error instanceof Error && error.name === 'RecordsFileRefused';
}

/** How the export reaches the two routes; the portal passes its own `send()`-based one, tests a fake. */
export interface RecordsExportTransport {
  /** GET /v1/records-export for the profile; rejects with the portal's ApiError on a refusal. */
  records(profileId: string, signal?: AbortSignal): Promise<Response>;
  /** GET /v1/records-export/receipts/{receiptId} on the profile. */
  receipt(profileId: string, receiptId: string, signal?: AbortSignal): Promise<Response>;
}

export interface ExportProgress {
  phase: 'records' | 'receipts';
  /** Profiles read, or receipt files fetched, so far. */
  done: number;
  total: number;
}

export interface ExportHostedRecordsOptions {
  profileIds: readonly string[];
  transport: RecordsExportTransport;
  signal?: AbortSignal;
  onProgress?: (progress: ExportProgress) => void;
  /** Injected so tests don't wait; resolves after `ms`, rejects when `signal` aborts. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => Date;
  concurrency?: number;
}

export interface HostedExport {
  blob: Blob;
  /** Receipts whose file couldn't be fetched (twice) or arrived the wrong size; they're in the file without it. */
  missingReceipts: number;
  /** MUT-56: receipts the server hasn't finished checking for malware ("Checking…"); in the file without their files. Not counted in `missingReceipts`. */
  uncheckedReceipts: number;
  /** MUT-56: receipts the check blocked (harmful, or it couldn't check them); in the file without their files. Not counted in `missingReceipts`. */
  blockedReceipts: number;
}

export type ExportHostedRecords = (options: ExportHostedRecordsOptions) => Promise<HostedExport>;

/** Implemented by `src/hosted/recordsExport/hostedExport.ts`; reached only through `@mut/records-export` (see above). */
export declare const exportHostedRecords: ExportHostedRecords;
