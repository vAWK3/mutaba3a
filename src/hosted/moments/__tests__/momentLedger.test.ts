import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answerMoment, postEvents, recordNotSeen, recordShown, resetLedgerOutbox, undoMoment } from '../momentLedger';
import { tabMomentUsed } from '../momentSession';
import { useMomentStore, type ChosenMoment } from '../momentStore';

const mocks = vi.hoisted(() => ({ post: vi.fn(), shown: vi.fn(), answered: vi.fn() }));
vi.mock('../../api/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../api/client')>()), api: { postMomentEvents: mocks.post } }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackMomentShown: mocks.shown, trackMomentAnswered: mocks.answered }));

const tip = (): ChosenMoment => ({ slot: 'idle', moment: { id: 'tip.scan', class: 'discovery', interrupting: true, source: { kind: 'prompt', key: 'feature.scan', scope: 'user' }, payload: { guideId: null } } });
const consent = (): ChosenMoment => ({ slot: 'idle', moment: { id: 'consent.usage_analytics', class: 'consent', interrupting: true, source: { kind: 'consent', consentId: 'usage_analytics' }, payload: {} } });
const sent = () => mocks.post.mock.calls.flatMap(([events]) => events as Array<Record<string, unknown>>);

beforeEach(() => {
  sessionStorage.clear();
  useMomentStore.getState().reset();
  resetLedgerOutbox();
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.post.mockResolvedValue({ accepted: 1, duplicates: 0 });
});

/** MUT-1226 (plan §1.8): what the portal writes to the ledger and counts. */
describe('the portal writes the moments ledger', () => {
  it('shown: one row on the portal channel with its slot, once, and the tab is spent', async () => {
    useMomentStore.getState().choose(tip());
    await recordShown(tip());
    await recordShown(tip());
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ momentId: 'tip.scan', kind: 'shown', channel: 'portal', meta: { slot: 'idle' } });
    expect(String(sent()[0]!.clientEventId).length).toBeGreaterThanOrEqual(8);
    expect(mocks.shown).toHaveBeenCalledWith('tip.scan', 'discovery', 'idle');
    expect(tabMomentUsed()).toBe(true);
  });

  it('a consent moment writes no shown row (PUT /v1/me/consents writes its own) but is still counted', async () => {
    useMomentStore.getState().choose(consent());
    await recordShown(consent());
    expect(mocks.post).not.toHaveBeenCalled();
    expect(mocks.shown).toHaveBeenCalledWith('consent.usage_analytics', 'consent', 'idle');
  });

  it('left before the second: suppressed not_seen, spends nothing, not chosen again, tab not spent', async () => {
    useMomentStore.getState().choose(tip());
    await recordNotSeen(tip());
    expect(sent()).toEqual([expect.objectContaining({ momentId: 'tip.scan', kind: 'suppressed', meta: { slot: 'idle', reason: 'not_seen' } })]);
    expect(mocks.shown).not.toHaveBeenCalled();
    expect(useMomentStore.getState().chosen).toBeNull();
    expect(useMomentStore.getState().spent.has('tip.scan')).toBe(true);
    expect(tabMomentUsed()).toBe(false);
  });

  it('an answer within the second writes shown first, then the answer; the moment is over', async () => {
    useMomentStore.getState().choose(tip());
    expect(await answerMoment('tip.scan', 'stop')).toBe('done');
    expect(sent().map((e) => [e.kind, e.answer])).toEqual([['shown', undefined], ['answered', 'stop']]);
    expect(mocks.answered).toHaveBeenCalledWith('tip.scan', 'stop');
    expect(useMomentStore.getState().chosen).toBeNull();
    expect(tabMomentUsed()).toBe(true);
  });

  it('an answer after shown writes only the answer', async () => {
    useMomentStore.getState().choose(tip());
    await recordShown(tip());
    mocks.post.mockClear();
    await answerMoment('tip.scan', 'accept');
    expect(sent().map((e) => e.kind)).toEqual(['answered']);
  });

  it('a consent answer is counted but not posted', async () => {
    useMomentStore.getState().choose(consent());
    expect(await answerMoment('consent.usage_analytics', 'accept')).toBe('done');
    expect(mocks.post).not.toHaveBeenCalled();
    expect(mocks.answered).toHaveBeenCalledWith('consent.usage_analytics', 'accept');
  });

  it('answers a moment the arbiter did not choose with none, so the caller answers the old way', async () => {
    expect(await answerMoment('tip.scan', 'stop')).toBe('none');
    useMomentStore.getState().choose(consent());
    expect(await answerMoment('tip.scan', 'stop')).toBe('none');
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it('a failed answer keeps the moment up when asked to (the check-in card), and goes otherwise', async () => {
    mocks.post.mockRejectedValue(new Error('offline'));
    useMomentStore.getState().choose(tip());
    expect(await answerMoment('tip.scan', 'later', { keepOnFailure: true })).toBe('failed');
    expect(useMomentStore.getState().chosen).not.toBeNull();
    expect(mocks.answered).not.toHaveBeenCalled();
    expect(await answerMoment('tip.scan', 'later')).toBe('failed');
    expect(useMomentStore.getState().chosen).toBeNull();
  });

  it('a failed post waits in memory and goes out with the next one, with the same ids', async () => {
    mocks.post.mockRejectedValueOnce(new Error('offline'));
    expect(await postEvents([{ clientEventId: 'evt-aaaaaaaa', momentId: 'tip.scan', kind: 'shown', channel: 'portal', at: new Date().toISOString() }])).toBe(false);
    expect(await postEvents([{ clientEventId: 'evt-bbbbbbbb', momentId: 'tip.scan', kind: 'suppressed', channel: 'portal', at: new Date().toISOString() }])).toBe(true);
    expect((mocks.post.mock.calls[1]![0] as Array<{ clientEventId: string }>).map((e) => e.clientEventId)).toEqual(['evt-aaaaaaaa', 'evt-bbbbbbbb']);
  });
});

/** MUT-1248 (plan §1.8): Fewer like this and its Undo. */
describe('Fewer like this and Undo', () => {
  it('fewer_like_this is an answer like any other: shown first, then the answer, counted, the moment over', async () => {
    useMomentStore.getState().choose(tip());
    expect(await answerMoment('tip.scan', 'fewer_like_this', { keepOnFailure: true })).toBe('done');
    expect(sent().map((e) => [e.kind, e.answer])).toEqual([['shown', undefined], ['answered', 'fewer_like_this']]);
    expect(mocks.answered).toHaveBeenCalledWith('tip.scan', 'fewer_like_this');
    expect(useMomentStore.getState().chosen).toBeNull();
  });

  it('a failed fewer_like_this keeps the moment up (so the tip stays and the person can try again)', async () => {
    useMomentStore.getState().choose(tip());
    mocks.post.mockRejectedValue(new Error('offline'));
    expect(await answerMoment('tip.scan', 'fewer_like_this', { keepOnFailure: true })).toBe('failed');
    expect(useMomentStore.getState().chosen?.moment.id).toBe('tip.scan');
  });

  it('undo writes one answered row for that moment on the portal channel with the slot it was asked in, and is counted', async () => {
    expect(await undoMoment('tip.scan', 'after_save')).toBe(true);
    expect(sent()).toEqual([expect.objectContaining({ momentId: 'tip.scan', kind: 'answered', answer: 'undo', channel: 'portal', meta: { slot: 'after_save' } })]);
    expect(mocks.answered).toHaveBeenCalledWith('tip.scan', 'undo');
  });
});
