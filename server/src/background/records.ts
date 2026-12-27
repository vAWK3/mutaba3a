/** MUT-1640 (ADR-742): long work done in steps outside the request. Ids and counts only in `input`, `cursor` and `progress`: never a name or an amount. */
export const BACKGROUND_JOB_KINDS = ['gl_replay', 'documents_zip', 'document_request_batch'] as const;
export type BackgroundJobKind = (typeof BACKGROUND_JOB_KINDS)[number];
export type BackgroundJobStatus = 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED';

export interface BackgroundJob {
  id: string;
  kind: BackgroundJobKind;
  organizationId: string;
  /** What the job is about, within its kind and profile. */
  key: string;
  status: BackgroundJobStatus;
  input: unknown;
  /** Where the next step starts; null before the first. */
  cursor: unknown;
  /** What it has done so far, for whoever asked. */
  progress: unknown;
  /** Steps that failed in a row. */
  attempts: number;
  nextRunAt: Date;
  /** The run that holds it: a save under another lease changes nothing. */
  leaseId: string | null;
  leaseUntil: Date | null;
  lastError: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

/** What a step leaves behind. */
export type JobSave =
  | { kind: 'step'; cursor: unknown; progress: unknown; leaseUntil: Date }
  /** Out of time: the next run goes on from here. */
  | { kind: 'release'; at: Date }
  | { kind: 'retry'; error: string; nextRunAt: Date }
  | { kind: 'done'; progress: unknown; at: Date }
  | { kind: 'failed'; error: string; at: Date };

export interface BackgroundJobRepository {
  /** The live job of this kind, profile and key, or a new one. */
  enqueue(input: Pick<BackgroundJob, 'id' | 'kind' | 'organizationId' | 'key' | 'input'> & { at: Date }): Promise<{ job: BackgroundJob; created: boolean }>;
  /** The latest of its kind on the profile, whatever its status. */
  latest(organizationId: string, kind: BackgroundJobKind): Promise<BackgroundJob | null>;
  /** The latest of its kind and key on the profile, whatever its status. */
  find(organizationId: string, kind: BackgroundJobKind, key: string): Promise<BackgroundJob | null>;
  /**
   * Leases one due job, oldest first, or null: queued, or running with its lease over (the run died). At most `limits[kind]`
   * of a kind run at once; a kind that is not in `limits` is left alone. `id`: that job only.
   */
  claim(input: { at: Date; leaseId: string; leaseUntil: Date; limits: Partial<Record<BackgroundJobKind, number>>; id?: string }): Promise<BackgroundJob | null>;
  /** False: the lease is no longer this run's, and nothing was saved. */
  save(id: string, leaseId: string, change: JobSave): Promise<boolean>;
  /** Finished jobs older than `before` are forgotten. Returns how many. */
  prune(before: Date): Promise<number>;
}
