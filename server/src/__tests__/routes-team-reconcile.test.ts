import { describe, expect, it } from 'vitest';
import { JOB, accountantHarness } from './helpers/accountants.js';
import { recordingReporter } from './helpers/oauth-agent.js';
import type { TeamReconciler, TeamReconcileSummary } from '../identity/team-reconciler.js';

/** BAR-78: POST /jobs/v1/team-reconcile (the 5-minute scheduler job). */
const SUMMARY: TeamReconcileSummary = { dryRun: true, businesses: 2, inSync: 1, drift: 1, changed: 1, seeded: 0, skipped: 0, oldestUnmirroredSeconds: null, undatedChanges: 0, kept: 0, unsure: 0 };

function setup(summary: Partial<TeamReconcileSummary> = {}) {
  const runs: boolean[] = [];
  const reconciler: TeamReconciler = { run: async (dryRun) => { runs.push(dryRun); return { ...SUMMARY, ...summary, dryRun }; } };
  const rec = recordingReporter();
  return { runs, rec, ...accountantHarness({ teamReconciler: reconciler, reporter: rec.reporter }) };
}
const post = (h: { app: { request: (path: string, init: RequestInit) => Response | Promise<Response> } }, query = '', headers: Record<string, string> = JOB) => h.app.request(`/jobs/v1/team-reconcile${query}`, { method: 'POST', headers });

describe('POST /jobs/v1/team-reconcile', () => {
  it('needs the job token', async () => {
    const h = setup();
    expect((await post(h, '', {})).status).toBe(401);
    expect(h.runs).toEqual([]);
  });

  it('is a dry run unless dryRun=false', async () => {
    const h = setup();
    expect((await post(h)).status).toBe(200);
    expect((await post(h, '?dryRun=true')).status).toBe(200);
    expect((await post(h, '?dryRun=false')).status).toBe(200);
    expect(h.runs).toEqual([true, true, false]);
  });

  it('returns the counts', async () => {
    const h = setup();
    expect(await (await post(h, '?dryRun=false')).json()).toEqual({ ...SUMMARY, dryRun: false });
  });

  it('answers 404 when the reconciler is off', async () => {
    const h = accountantHarness();
    expect((await post(h)).status).toBe(404);
  });

  it('sends one Sentry message when the oldest unmirrored change is over 2 minutes, none otherwise', async () => {
    const quiet = setup({ oldestUnmirroredSeconds: 120 });
    await post(quiet, '?dryRun=false');
    expect(quiet.rec.messages).toEqual([]);
    const late = setup({ oldestUnmirroredSeconds: 121 });
    await post(late, '?dryRun=false');
    expect(late.rec.messages).toEqual([{ level: 'warning', message: 'team_mirror_lag', tags: { oldestUnmirroredSeconds: '121' } }]);
  });
});
