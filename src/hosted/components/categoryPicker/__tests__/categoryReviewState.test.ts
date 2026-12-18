import { describe, it, expect } from 'vitest';
import { EMPTY_REVIEW, removable, reviewCounts, reviewPayload, reviewReducer, templateState, type CategoryOffers } from '../categoryReviewState';

const group = { key: 'animals', order: 9, name: 'Animals' };
const entry = (presetKey: string, categoryId: string | null) => ({ presetKey, name: presetKey, group, categoryId });
const offers = {
  groups: [],
  reviewedAt: null,
  templates: [
    { key: 'general', name: 'General', add: [entry('employee_expenses', null)], restore: [], off: [] },
    { key: 'farm_livestock', name: 'Farm', add: [entry('feed', null)], restore: [entry('breeding', 'arch-1')], off: [entry('office_rent', 'live-1'), entry('ai_services', 'live-2')] },
  ],
} as unknown as CategoryOffers;

describe('categories review plan (MUT-2139)', () => {
  it('a template adds its entries, restores its archived ones and strikes the live ones it switches off', () => {
    const s = templateState(offers, 'farm_livestock');
    expect(s.added).toEqual([{ presetKey: 'feed', categoryId: null }, { presetKey: 'breeding', categoryId: 'arch-1' }]);
    expect([...s.removed]).toEqual(['live-1', 'live-2']);
  });

  it('turns the plan into one payload: preset keys to add, ids to restore, ids to archive', () => {
    expect(reviewPayload(templateState(offers, 'farm_livestock'))).toEqual({ outcome: 'done', add: ['feed'], restore: ['arch-1'], archive: ['live-1', 'live-2'] });
  });

  it('Undo brings a struck row back; ✕ on an added row drops it; switching template starts the plan again', () => {
    let s = reviewReducer(EMPTY_REVIEW, { type: 'template', offers, key: 'farm_livestock' });
    s = reviewReducer(s, { type: 'toggle', categoryId: 'live-1' });
    expect([...s.removed]).toEqual(['live-2']);
    s = reviewReducer(s, { type: 'unadd', presetKey: 'feed' });
    expect(s.added.map((a) => a.presetKey)).toEqual(['breeding']);
    s = reviewReducer(s, { type: 'template', offers, key: 'general' });
    expect(s.added.map((a) => a.presetKey)).toEqual(['employee_expenses']);
    expect(s.removed.size).toBe(0);
  });

  it('keeps a typed name across a template switch and refuses it twice', () => {
    let s = reviewReducer(EMPTY_REVIEW, { type: 'custom', name: 'Courier', groupKey: 'other' });
    s = reviewReducer(s, { type: 'custom', name: 'courier', groupKey: 'other' });
    s = reviewReducer(s, { type: 'template', offers, key: 'general' });
    expect(s.custom).toEqual([{ name: 'Courier', groupKey: 'other' }]);
  });

  it('counts kept, removed and added; Other cannot be removed', () => {
    const s = reviewReducer(templateState(offers, 'farm_livestock'), { type: 'custom', name: 'Courier', groupKey: 'other' });
    expect(reviewCounts(s, 10)).toEqual({ kept: 8, removed: 2, added: 3 });
    expect(removable({ presetKey: 'other' })).toBe(false);
    expect(removable({ presetKey: null })).toBe(true);
  });
});
