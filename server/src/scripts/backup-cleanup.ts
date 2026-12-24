import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

/**
 * MUT-2476: deletes the production instance's on-demand backups before they are 14 days old. The release gate takes one
 * before every migration (MUT-543), Cloud SQL never expires them, and the terms say backups clear 14 days after an
 * account is deleted. Automatic backups rotate by themselves and are never touched.
 *
 * Runs daily as the Cloud Run job in infrastructure/terraform/backup_cleanup.tf, on the API's image but under its own
 * identity. It imports nothing of the API and reads no secret:
 *   GCP_PROJECT=… SQL_INSTANCE=… node dist/scripts/backup-cleanup.js
 */

/** Deleted at 13 days: with one run a day, none reaches 14, and a failed day still has the next one. */
export const KEEP_DAYS = 13;

const DAY_MS = 86_400_000;
const REQUEST_TIMEOUT_MS = 30_000;
const POLL_MS = 10_000;
/** How long one backup may take to go, a busy instance included. */
const DELETE_DEADLINE_MS = 10 * 60_000;
const FINISHED = new Set(['SUCCESSFUL', 'FAILED', 'SKIPPED', 'DELETION_FAILED']);
const TOKEN_URL = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

export interface BackupRun {
  id: string;
  type?: string | undefined;
  status?: string | undefined;
  startTime?: string | undefined;
  enqueuedTime?: string | undefined;
}

interface Options {
  project: string;
  instance: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<unknown>;
  log?: (entry: Record<string, unknown>) => void;
}

export async function cleanUpBackups({ project, instance, fetchImpl = fetch, now = Date.now, sleep = delay, log = print }: Options): Promise<{ deleted: string[]; kept: number }> {
  const base = `https://sqladmin.googleapis.com/v1/projects/${project}/instances/${instance}/backupRuns`;
  const token = await accessToken(fetchImpl);
  const call = (url: string, method = 'GET') => fetchImpl(url, { method, headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

  const list = async (): Promise<BackupRun[]> => {
    const runs: BackupRun[] = [];
    let page: string | undefined;
    do {
      const res = await call(page ? `${base}?pageToken=${encodeURIComponent(page)}` : base);
      if (!res.ok) throw new Error(`listing the backups answered HTTP ${res.status}`);
      const body = (await res.json()) as { items?: BackupRun[]; nextPageToken?: string };
      runs.push(...(body.items ?? []));
      page = body.nextPageToken;
    } while (page);
    return runs;
  };

  /** Asks for the delete, then waits until the backup is no longer listed: the answer only says that it started. */
  const remove = async (id: string): Promise<void> => {
    const deadline = now() + DELETE_DEADLINE_MS;
    for (;;) {
      const res = await call(`${base}/${encodeURIComponent(id)}`, 'DELETE');
      if (res.ok || res.status === 404) break;
      if (res.status !== 409) throw new Error(`deleting backup ${id} answered HTTP ${res.status}`);
      if (now() >= deadline) throw new Error(`backup ${id} was not deleted: the instance stayed busy`);
      await sleep(POLL_MS);
    }
    while ((await list()).some((run) => run.id === id && run.status !== 'DELETED')) {
      if (now() >= deadline) throw new Error(`backup ${id} is still listed after its delete`);
      await sleep(POLL_MS);
    }
  };

  const onDemand = (await list()).filter((run) => run.type === 'ON_DEMAND' && FINISHED.has(run.status ?? ''));
  const cutoff = now() - KEEP_DAYS * DAY_MS;
  const old = onDemand.filter((run) => takenAt(run) <= cutoff);
  const deleted: string[] = [];
  for (const run of old) {
    await remove(run.id);
    deleted.push(run.id);
    log({ severity: 'INFO', message: 'backup_deleted', backupId: run.id, takenAt: run.startTime ?? run.enqueuedTime });
  }
  return { deleted, kept: onDemand.length - deleted.length };
}

function takenAt(run: BackupRun): number {
  const at = Date.parse(run.startTime ?? run.enqueuedTime ?? '');
  if (Number.isNaN(at)) throw new Error(`backup ${run.id} has no date, so its age is unknown`);
  return at;
}

async function accessToken(fetchImpl: typeof fetch): Promise<string> {
  const res = await fetchImpl(TOKEN_URL, { headers: { 'metadata-flavor': 'Google' }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`the metadata server answered HTTP ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

/** One JSON line: Cloud Logging reads `severity`, and the alert in backup_cleanup.tf matches ERROR. */
function print(entry: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(entry)}\n`);
}

async function main(): Promise<void> {
  const project = process.env.GCP_PROJECT;
  const instance = process.env.SQL_INSTANCE;
  if (!project || !instance) throw new Error('GCP_PROJECT and SQL_INSTANCE are required');
  const { deleted, kept } = await cleanUpBackups({ project, instance });
  print({ severity: 'INFO', message: 'backup_cleanup_done', deleted: deleted.length, kept });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    print({ severity: 'ERROR', message: 'backup_cleanup_failed', error: err instanceof Error ? err.message : String(err) });
    process.exitCode = 1;
  });
}
