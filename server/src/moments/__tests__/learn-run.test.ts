import { describe, expect, it } from 'vitest';
import type { MomentEventRecord } from '../../repositories/ports.js';
import { runLearning } from '../learn-run.js';

/** MUT-1230: the nightly run over a fake store: batches, idempotency, entries and ledger per person. */
const NOW = new Date('2026-12-05T02:00:00Z');
const DAY = 86_400_000;
const ids = (n: number) => Array.from({ length: n }, (_, i) => `u${String(i).padStart(3, '0')}`);

function fakeStore(people: string[], entriesOf: (id: string) => Date[] = () => [], rows: MomentEventRecord[] = []) {
  const profiles = new Map<string, { profile: Record<string, unknown>; computedAt: Date }>();
  const picks: number[] = [];
  const store = {
    momentProfiles: {
      of: async () => ({ profile: null, computedAt: null }),
      dueForLearning: async ({ staleBefore, limit }: { staleBefore: Date; activeSince: Date; limit: number }) => {
        const due = people.filter((id) => !profiles.has(id) || profiles.get(id)!.computedAt < staleBefore).slice(0, limit);
        picks.push(due.length);
        return due;
      },
      save: async (entries: ReadonlyArray<{ userId: string; profile: Record<string, unknown>; computedAt: Date }>) => {
        for (const e of entries) profiles.set(e.userId, { profile: e.profile, computedAt: e.computedAt });
        return entries.length;
      },
    },
    moments: { rowsOfUsers: async (userIds: readonly string[]) => rows.filter((r) => userIds.includes(r.userId)) },
    goalFacts: { times: async (_fact: unknown, userIds: readonly string[]) => userIds.flatMap((userId) => entriesOf(userId).map((at) => ({ userId, at }))) },
  };
  return { store: store as unknown as Parameters<typeof runLearning>[0]['store'], profiles, picks };
}

describe('runLearning', () => {
  it('takes people in batches and stores a profile for each', async () => {
    const { store, profiles } = fakeStore(ids(5));
    expect(await runLearning({ store, now: NOW, batchSize: 2 })).toEqual({ users: 5, batches: 3, more: false });
    expect(profiles.size).toBe(5);
    expect(profiles.get('u000')!.profile).toMatchObject({ rhythm: 'unclear', multiplier: 1, computedAt: NOW.toISOString() });
  });

  it('is idempotent: a second run the same night, or a retry, finds nobody due and writes nothing', async () => {
    const { store } = fakeStore(ids(3));
    await runLearning({ store, now: NOW });
    expect(await runLearning({ store, now: new Date(NOW.getTime() + 3_600_000) })).toEqual({ users: 0, batches: 0, more: false });
  });

  it('computes again the next night', async () => {
    const { store } = fakeStore(ids(2));
    await runLearning({ store, now: NOW });
    expect(await runLearning({ store, now: new Date(NOW.getTime() + DAY) })).toMatchObject({ users: 2 });
  });

  it('stops at its ceiling and says people are still due', async () => {
    const { store, profiles } = fakeStore(ids(7));
    expect(await runLearning({ store, now: NOW, batchSize: 2, maxBatches: 2 })).toEqual({ users: 4, batches: 2, more: true });
    expect(profiles.size).toBe(4);
  });

  it('reads each person’s own entries and ledger rows (a daily logger and an unclear person in one batch)', async () => {
    const entries = (id: string) => (id === 'u000' ? Array.from({ length: 20 }, (_, i) => new Date(NOW.getTime() - (i + 1) * DAY)) : []);
    const opens: MomentEventRecord[] = [0, 1, 2].map((i) => ({ userId: 'u001', profileId: null, momentId: 'push.daily_checkin', class: 'service', kind: 'opened', channel: 'push_server', answer: null, interrupting: false, at: new Date(NOW.getTime() - (i + 1) * DAY), clientEventId: `o${i}`, meta: null }));
    const { store, profiles } = fakeStore(ids(2), entries, opens);
    await runLearning({ store, now: NOW });
    expect(profiles.get('u000')!.profile).toMatchObject({ rhythm: 'daily', multiplier: 1.1, pushHour: null });
    expect(profiles.get('u001')!.profile).toMatchObject({ rhythm: 'unclear', multiplier: 1.15, pushHour: 4 });
  });

  it('a batch that writes nothing ends the run instead of looping', async () => {
    const { store } = fakeStore(ids(3));
    store.momentProfiles.save = async () => 0;
    expect(await runLearning({ store, now: NOW, batchSize: 2 })).toEqual({ users: 0, batches: 1, more: false });
  });
});
