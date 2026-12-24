import { describe, expect, it } from 'vitest';
import { cleanUpBackups, KEEP_DAYS, type BackupRun } from '../backup-cleanup.js';

const NOW = Date.parse('2027-02-01T08:20:00Z');
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const backup = (id: string, days: number, over: Partial<BackupRun> = {}): BackupRun => ({ id, type: 'ON_DEMAND', status: 'SUCCESSFUL', startTime: daysAgo(days), ...over });

/** A Cloud SQL Admin API that holds `runs`, answers in pages of `pageSize`, and deletes at once unless told otherwise. */
function cloudSql(runs: BackupRun[], { pageSize = 100, busy = 0, stuck = false, refuse = 0 } = {}) {
  let held = [...runs];
  const deleted: string[] = [];
  const urls: string[] = [];
  const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    urls.push(url.href);
    if (url.hostname === 'metadata.google.internal') return Response.json({ access_token: 'token' });
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer token');
    if (init?.method === 'DELETE') {
      if (refuse) return new Response('no', { status: refuse });
      if (busy-- > 0) return new Response('busy', { status: 409 });
      const id = url.pathname.split('/').at(-1)!;
      deleted.push(id);
      if (!stuck) held = held.filter((r) => r.id !== id);
      return Response.json({ name: 'op' });
    }
    const from = Number(url.searchParams.get('pageToken') ?? 0);
    const next = from + pageSize;
    return Response.json({ items: held.slice(from, next), ...(next < held.length && { nextPageToken: String(next) }) });
  }) as typeof fetch;
  let clock = NOW;
  const sleep = async (ms: number) => void (clock += ms);
  const run = () => cleanUpBackups({ project: 'p', instance: 'i', fetchImpl, now: () => clock, sleep, log: () => {} });
  return { run, deleted, urls };
}

describe('cleanUpBackups (MUT-2476)', () => {
  it('leaves a day before the 14 the terms promise', () => expect(KEEP_DAYS).toBe(13));

  it('deletes an on-demand backup at 13 days and keeps a younger one', async () => {
    const sql = cloudSql([backup('1', 13), backup('2', 12.99), backup('3', 40)]);
    expect(await sql.run()).toEqual({ deleted: ['1', '3'], kept: 1 });
    expect(sql.deleted).toEqual(['1', '3']);
  });

  it('never touches an automatic backup, or a type it does not know', async () => {
    const sql = cloudSql([backup('1', 30, { type: 'AUTOMATED' }), backup('2', 30, { type: undefined }), backup('3', 30, { type: 'FINAL' })]);
    expect(await sql.run()).toEqual({ deleted: [], kept: 0 });
    expect(sql.deleted).toEqual([]);
  });

  it('deletes a failed one too, by the time it was asked for, and leaves one still running', async () => {
    const sql = cloudSql([backup('1', 0, { status: 'FAILED', startTime: undefined, enqueuedTime: daysAgo(20) }), backup('2', 20, { status: 'RUNNING' })]);
    expect((await sql.run()).deleted).toEqual(['1']);
  });

  it('fails on an old-looking backup with no date, rather than keeping it in silence', async () => {
    const sql = cloudSql([backup('1', 0, { startTime: undefined })]);
    await expect(sql.run()).rejects.toThrow(/backup 1 has no date/);
    expect(sql.deleted).toEqual([]);
  });

  it('reads every page', async () => {
    const sql = cloudSql([backup('1', 1, { type: 'AUTOMATED' }), backup('2', 1, { type: 'AUTOMATED' }), backup('3', 20)], { pageSize: 1 });
    expect((await sql.run()).deleted).toEqual(['3']);
  });

  it('waits while another operation runs on the instance', async () => {
    const sql = cloudSql([backup('1', 20)], { busy: 3 });
    expect((await sql.run()).deleted).toEqual(['1']);
  });

  it('gives up when the instance stays busy', async () => {
    await expect(cloudSql([backup('1', 20)], { busy: 1e6 }).run()).rejects.toThrow(/backup 1.*busy/);
  });

  it('fails when a deleted backup is still listed', async () => {
    await expect(cloudSql([backup('1', 20)], { stuck: true }).run()).rejects.toThrow(/backup 1 is still listed/);
  });

  it('fails when Google refuses', async () => {
    await expect(cloudSql([backup('1', 20)], { refuse: 403 }).run()).rejects.toThrow(/HTTP 403/);
  });

  it('only calls the instance it was given', async () => {
    const sql = cloudSql([backup('1', 20)]);
    await sql.run();
    const calls = sql.urls.filter((u) => !u.includes('metadata'));
    expect(calls.every((u) => u.startsWith('https://sqladmin.googleapis.com/v1/projects/p/instances/i/backupRuns'))).toBe(true);
  });
});
