import { describe, expect, it } from 'vitest';
import type { HomeCard, HostedProfile } from '../../api/client';
import { allSent, canChase, collectionsFor, composeStepMessage, currentStage, dueCardOf, nextBoxOf, parseChase, readyFilesOf, rowAction, stageNumber, stagesOfLevel, trackNodes, type RunView } from '../collectionRules';

/** MUT-2324: the rules of Collections that need no screen. */

const run = (over: Partial<RunView> = {}): RunView => ({ state: 'ACTIVE', stage: 'friendly', dueOn: '2026-12-22', stages: ['friendly', 'firm'], sent: [], pauseReason: null, promisedOn: null, level: 'REMINDERS', ...over });

describe('who sees it', () => {
  const business = { business: true } as HostedProfile;
  it('is for a business profile with both flags', () => {
    expect(collectionsFor(business, ['collections', 'customer_reminders'])).toBe(true);
    expect(collectionsFor(business, ['customer_reminders'])).toBe(false);
    expect(collectionsFor(business, ['collections'])).toBe(false);
    expect(collectionsFor({ business: false } as HostedProfile, ['collections', 'customer_reminders'])).toBe(false);
  });
  it('lets a bookkeeper chase, not a read-only profile', () => {
    expect(canChase({ role: 'BOOKKEEPER' } as HostedProfile, true)).toBe(true);
    expect(canChase({ role: 'BOOKKEEPER' } as HostedProfile, false)).toBe(false);
  });
});

describe('the track', () => {
  it('marks sent, next and the rest', () => {
    expect(trackNodes(['friendly', 'firm', 'final'], ['friendly'], 'firm').map((n) => n.state)).toEqual(['done', 'next', 'todo']);
  });
  it('numbers a step within the level', () => {
    expect(stageNumber(stagesOfLevel('REMINDERS'), 'firm')).toEqual({ n: 2, total: 2 });
    expect(stageNumber(stagesOfLevel('ESCALATE'), 'prelegal')).toEqual({ n: 4, total: 4 });
  });
  it('points at the next step, else the last sent', () => {
    expect(currentStage(['friendly', 'firm'], ['friendly'], null)).toBe('friendly');
    expect(currentStage(['friendly', 'firm'], [], null)).toBe('friendly');
    expect(allSent(['friendly', 'firm'], ['friendly', 'firm'])).toBe(true);
    expect(allSent(['friendly', 'firm'], ['friendly'])).toBe(false);
  });
});

describe('a row and the next box', () => {
  it('sends only a due, active step', () => {
    expect(rowAction(run(), '2026-12-22')).toBe('send');
    expect(rowAction(run({ dueOn: '2026-12-23' }), '2026-12-22')).toBe('open');
    expect(rowAction(run({ state: 'PAUSED' }), '2026-12-22')).toBe('open');
    expect(rowAction(run({ stage: null, dueOn: null }), '2026-12-22')).toBe('open');
    expect(rowAction(undefined, '2026-12-22')).toBe('start');
  });
  it('names the box', () => {
    const sequence = { state: 'ACTIVE', nextStep: { due: true } } as never;
    expect(nextBoxOf(null, false)).toBe('not_started');
    expect(nextBoxOf(null, true)).toBe('closed');
    expect(nextBoxOf(sequence, false)).toBe('due');
    expect(nextBoxOf({ state: 'ACTIVE', nextStep: { due: false } } as never, false)).toBe('upcoming');
    expect(nextBoxOf({ state: 'PAUSED', nextStep: null } as never, false)).toBe('paused');
    expect(nextBoxOf({ state: 'ACTIVE', nextStep: null } as never, false)).toBe('all_sent');
    expect(nextBoxOf({ state: 'ENDED', nextStep: null } as never, false)).toBe('not_started');
  });
});

describe('the address and the Home cards', () => {
  it('reads ?chase= and nothing else', () => {
    expect(parseChase('c0000000-0000-4000-8000-000000000001:ILS')).toEqual({ customerId: 'c0000000-0000-4000-8000-000000000001', currency: 'ILS' });
    expect(parseChase('nope')).toBeNull();
    expect(parseChase(undefined)).toBeNull();
  });
  it('takes the grouped card and counts the ready files with the overflow', () => {
    const cards = [{ type: 'collection_steps_due', items: [{ name: 'A' }] }, { type: 'collection_case_ready' }, { type: 'collection_case_ready' }] as unknown as HomeCard[];
    expect(dueCardOf(cards)?.items).toHaveLength(1);
    expect(dueCardOf([])).toBeNull();
    expect(readyFilesOf(cards, [{ type: 'collection_case_ready', count: 3 }])?.count).toBe(5);
    expect(readyFilesOf([], [])).toBeNull();
  });
});

describe("a step's message", () => {
  const facts = { language: 'en' as const, firstName: 'Ahmad', business: 'Studio', currency: 'ILS' as const, items: [{ outstanding: '100.00', dueDate: '2026-12-01' }, { outstanding: '50.00', dueDate: '2026-11-01' }], statementUrl: 'https://s.test/x', today: '2026-12-22' };
  it('totals the items from the oldest due day and takes the server day', () => {
    const text = composeStepMessage({ ...facts, stage: 'final', deadlineOn: '2026-12-31' });
    expect(text).toContain('150');
    expect(text).toContain('Ahmad,');
    expect(text).toContain('https://s.test/x');
    expect(text).not.toContain('{');
  });
  it('gives the firm step seven days where the server names none', () => {
    expect(composeStepMessage({ ...facts, stage: 'firm', deadlineOn: null })).toContain('29');
  });
  it('has every step in every language with no placeholder left', () => {
    for (const language of ['ar', 'en', 'he'] as const)
      for (const stage of ['friendly', 'firm', 'final', 'prelegal'] as const) expect(composeStepMessage({ ...facts, language, stage, deadlineOn: null })).not.toContain('{');
  });
});
