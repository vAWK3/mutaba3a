import { describe, expect, it } from 'vitest';
import { runReplay, formatReport } from '../vendor-ranking-replay.js';
import { syntheticProfiles } from '../../vendors/__fixtures__/synthetic-history.js';

describe('vendor ranking replay (MUT-1028)', () => {
  it('on the synthetic set the full ranking beats recent only on top-3', () => {
    const report = runReplay(syntheticProfiles(7, 3), undefined, { grid: false });
    const [a, , , d] = report.rankings;
    expect(a!.id).toBe('A');
    expect(d!.overall.top3).toBeGreaterThan(a!.overall.top3);
    expect(report.evaluated).toBeGreaterThan(100);
  });

  it('is reproducible and prints rates only', () => {
    const one = formatReport(runReplay(syntheticProfiles(3, 2), undefined, { grid: false }));
    expect(one).toBe(formatReport(runReplay(syntheticProfiles(3, 2), undefined, { grid: false })));
    expect(one).not.toMatch(/cafe|supermarket|one-off|parking/);
  });
});
