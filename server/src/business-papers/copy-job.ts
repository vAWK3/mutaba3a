import { createHash } from 'node:crypto';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { Logger } from '../logger.js';
import { MakhzanRefused, MakhzanUnavailable, type MakhzanClient } from '../makhzan/client.js';
import type { KeptPaper, PaperCopies, PaperMeta } from '../makhzan/paper-copies.js';
import type { LedgerStore } from '../repositories/ports.js';
import { COPY_LEASE_MS, WAITING_CODES, type CopyResult, type CopyTask, type MakhzanErasure, type PaperToCopy } from './copies.js';
import { PAPER_MAX_FILE_BYTES } from './papers.js';

/**
 * MUT-2496 (ADR-822): sends what is owed to Makhzan of the business papers, apart from the document requests' sweep so
 * that neither holds up the other. Every step can be run twice: the revision and the erasures are Makhzan's own guard. A
 * paper is never lost or held here because of it. Logs carry our ids and codes only.
 */
export interface PaperCopyJobDeps {
  store: Pick<LedgerStore, 'paperCopies'>;
  papers: PaperCopies;
  requests: Pick<MakhzanClient, 'cancelRequest' | 'eraseRequest'>;
  storage: AttachmentStorage;
  logger: Logger;
  now: () => Date;
}
export interface PaperCopyRun {
  arrived: number;
  waiting: number;
  failed: number;
  erased: number;
}

const MINUTE = 60_000;
/** The last one repeats: a copy is never given up. */
const GAPS_MINUTES = [2, 10, 30, 60, 180, 360] as const;
/** Makhzan is taken to be down after this many calls in a row without an answer; the rest waits for the next run. */
const DOWN_AFTER = 3;
export const INFECTED = 'INFECTED';
const nextTry = (tries: number, at: Date): Date => new Date(at.getTime() + GAPS_MINUTES[Math.min(tries, GAPS_MINUTES.length) - 1]! * MINUTE);

/** Our own code for why it didn't go; never Makhzan's words. */
const codeOf = (err: unknown): string => {
  if (err instanceof MakhzanRefused) return err.details.reason ?? err.code;
  return err instanceof MakhzanUnavailable ? 'UNAVAILABLE' : 'ERROR';
};

export class PaperCopyJob {
  constructor(private readonly deps: PaperCopyJobDeps) {}

  /** Erasures first, then papers, until nothing is due, the time is up, or Makhzan is down or asks for a pause. */
  async run(until: Date): Promise<PaperCopyRun> {
    const { store, now } = this.deps;
    const summary: PaperCopyRun = { arrived: 0, waiting: 0, failed: 0, erased: 0 };
    let unanswered = 0;
    /** True: stop here. */
    const pause = (err: unknown): boolean => {
      unanswered = err instanceof MakhzanUnavailable ? unanswered + 1 : 0;
      return unanswered >= DOWN_AFTER || (err instanceof MakhzanRefused && err.status === 429);
    };
    while (now() < until) {
      const erasure = await store.paperCopies.claimErasure(now(), COPY_LEASE_MS);
      if (!erasure) break;
      try {
        await this.#eraseBusiness(erasure);
        await store.paperCopies.settleErasure({ id: erasure.id, tries: erasure.tries, result: 'done' });
        summary.erased += 1;
        unanswered = 0;
      } catch (err) {
        const code = codeOf(err);
        await store.paperCopies.settleErasure({ id: erasure.id, tries: erasure.tries, result: { retryAt: this.#retryAt(erasure.tries, err), code } });
        this.#log('makhzan_erasure_retry', { erasureId: erasure.id, tries: erasure.tries, code });
        summary.waiting += 1;
        if (pause(err)) return summary;
      }
    }
    while (now() < until) {
      const task = await store.paperCopies.claimCopy(now(), COPY_LEASE_MS);
      if (!task) break;
      let result: CopyResult;
      let error: unknown = null;
      const sent = { ...task };
      try {
        result = await this.#work(sent);
      } catch (err) {
        error = err;
        result = { retryAt: this.#retryAt(task.tries, err), code: codeOf(err) };
      }
      await store.paperCopies.settleCopy({ ...sent, at: now(), result });
      this.#count(summary, sent, result);
      if (pause(error)) break;
    }
    return summary;
  }

  async #work(task: CopyTask): Promise<CopyResult> {
    if (task.erase) {
      await this.deps.papers.erase(task.organizationId, task.paperId);
      return 'erased';
    }
    const paper = await this.deps.store.paperCopies.toCopy(task.paperId);
    // Deleted for good since it was taken: its erasure is due on the same row.
    if (!paper) return { retryAt: this.deps.now(), code: 'GONE' };
    // Changed since it was taken: it goes as it is now, and is settled for that.
    task.revision = paper.revision;
    const known = paper.errorCode === INFECTED;
    const scan = paper.file?.scanStatus;
    if (scan === 'INFECTED') return { stopped: INFECTED };
    if (scan !== 'CLEAN') return this.#later(task, paper.file ? 'NOT_SCANNED' : 'FILE_MISSING');
    let sha256 = paper.sha256;
    let bytes: Uint8Array | null = null;
    const read = async (): Promise<boolean> => {
      bytes = await this.#read(paper.file!);
      if (bytes) sha256 = createHash('sha256').update(bytes).digest('hex');
      return bytes !== null;
    };
    if (!sha256 && !(await read())) return this.#later(task, 'FILE_MISSING');
    const put = (sent: Uint8Array | null) => this.deps.papers.put(paper.organizationId, paper.paperId, metaOf(paper, sha256!), sent);
    try {
      let kept: KeptPaper;
      try {
        // Bytes Makhzan found a virus in are not sent again: only what changed about them.
        kept = await put(known ? null : bytes);
      } catch (err) {
        if (!(err instanceof MakhzanRefused && err.code === 'FILE_NEEDED')) throw err;
        if (known) return { stopped: INFECTED };
        if (!(await read())) return this.#later(task, 'FILE_MISSING');
        kept = await put(bytes);
      }
      return this.#verdict(task, paper, sha256!, kept);
    } catch (err) {
      if (err instanceof MakhzanRefused && err.code === 'FILE_INFECTED') return { stopped: INFECTED };
      if (err instanceof MakhzanRefused && err.code === 'REVISION_CONFLICT') return { revise: paper.revision + 1 };
      throw err;
    }
  }

  #verdict(task: CopyTask, sent: PaperToCopy, sha256: string, kept: KeptPaper): CopyResult {
    if (kept.sha256 !== sha256) return this.#later(task, 'WRONG_SHA256');
    if (kept.scan === 'infected') return { stopped: INFECTED };
    if (kept.revision > sent.revision) return { revise: kept.revision + 1 };
    if (kept.revision < sent.revision) return this.#later(task, 'WRONG_REVISION');
    return kept.scan === 'clean' ? { arrived: sha256 } : { ...this.#later(task, 'CHECKING'), sha256 };
  }

  async #eraseBusiness({ id, organizationId, makhzanRequestId }: MakhzanErasure): Promise<void> {
    if (makhzanRequestId === null) return this.deps.papers.eraseAll(organizationId);
    // The people are gone here, so the app itself is named.
    const by = { id: organizationId, name: 'MTB3A' };
    const erase = () => this.deps.requests.eraseRequest(organizationId, makhzanRequestId, by);
    try {
      try {
        await erase();
      } catch (err) {
        if (!(err instanceof MakhzanRefused && err.code === 'REQUEST_OPEN')) throw err;
        await this.deps.requests.cancelRequest(organizationId, makhzanRequestId, by, `erase-${id}`);
        await erase();
      }
    } catch (err) {
      if (!(err instanceof MakhzanRefused && err.status === 404 && err.code === 'NOT_FOUND')) throw err;
    }
  }

  async #read(file: NonNullable<PaperToCopy['file']>): Promise<Uint8Array | null> {
    const stream = await this.deps.storage.read(file.storageKey, file.generation);
    if (!stream) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of stream) {
      size += chunk.byteLength;
      if (size > PAPER_MAX_FILE_BYTES) throw new Error('a paper over its own limit');
      chunks.push(chunk);
    }
    return new Uint8Array(Buffer.concat(chunks));
  }

  #later(task: CopyTask, code: string): { retryAt: Date; code: string } {
    return { retryAt: nextTry(task.tries, this.deps.now()), code };
  }

  #retryAt(tries: number, err: unknown): Date {
    const at = this.deps.now();
    const asked = err instanceof MakhzanRefused && err.status === 429 ? err.details.retryAfterSeconds : undefined;
    return asked ? new Date(at.getTime() + Math.min(asked, 6 * 3600) * 1000) : nextTry(tries, at);
  }

  #count(summary: PaperCopyRun, task: CopyTask, result: CopyResult): void {
    if (result === 'erased') summary.erased += 1;
    else if ('arrived' in result) summary.arrived += 1;
    // Due again at once under its new revision, or as an erasure.
    else if ('revise' in result || ('code' in result && result.code === 'GONE')) return;
    else {
      const code = 'stopped' in result ? result.stopped : result.code;
      summary[WAITING_CODES.has(code) || task.erase ? 'waiting' : 'failed'] += 1;
      this.#log('stopped' in result ? 'paper_copy_stopped' : 'paper_copy_retry', { paperId: task.paperId, organizationId: task.organizationId, revision: task.revision, tries: task.tries, code });
    }
  }

  #log(event: string, fields: Record<string, unknown>): void {
    this.deps.logger.warn({ event, ...fields }, 'paper copy not done');
  }
}

const metaOf = ({ revision, kind, name, issuedOn, expiresOn, state }: PaperToCopy, sha256: string): PaperMeta => ({ revision, sha256, kind, name, issuedOn, expiresOn, state });
