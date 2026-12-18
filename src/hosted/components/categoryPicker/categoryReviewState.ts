import type { Schemas } from '../../api/client';
import type { ExpenseCategory } from '../../api/client';

/**
 * MUT-2139 (ADR-647): the categories review as a pure reducer, so the step, the Get started drawer and the tests share
 * one rule. Nothing is written until Next: the state is a plan (what a template adds or restores, what is struck) that
 * `reviewPayload` turns into the one `POST /v1/expense-categories/review`.
 */
export type CategoryOffers = Schemas['CategoryOffers'];
export type TemplateKey = CategoryOffers['templates'][number]['key'];
type OfferEntry = CategoryOffers['templates'][number]['add'][number];

export interface ReviewState {
  template: TemplateKey | null;
  /** Live category ids struck from the list (archived at Next). */
  removed: ReadonlySet<string>;
  /** Entries a template (or an Add) puts in: preset keys to add, archived ids to restore. */
  added: ReadonlyArray<{ presetKey: string; categoryId: string | null }>;
  /** Names typed into a group's Add, created at Next under that group. */
  custom: ReadonlyArray<{ name: string; groupKey: string }>;
}

export const EMPTY_REVIEW: ReviewState = { template: null, removed: new Set(), added: [], custom: [] };

export type ReviewAction =
  | { type: 'template'; offers: CategoryOffers; key: TemplateKey }
  | { type: 'toggle'; categoryId: string }
  | { type: 'unadd'; presetKey: string }
  | { type: 'custom'; name: string; groupKey: string }
  | { type: 'uncustom'; name: string };

const OTHER_KEY = 'other';

/** A template's plan: its add and restore entries come in, the live entries it switches off start struck. */
export function templateState(offers: CategoryOffers, key: TemplateKey): ReviewState {
  const template = offers.templates.find((t) => t.key === key);
  if (!template) return EMPTY_REVIEW;
  const entry = (e: OfferEntry) => ({ presetKey: e.presetKey, categoryId: e.categoryId });
  return { template: key, removed: new Set(template.off.flatMap((e) => (e.categoryId ? [e.categoryId] : []))), added: [...template.add.map(entry), ...template.restore.map(entry)], custom: [] };
}

export function reviewReducer(state: ReviewState, action: ReviewAction): ReviewState {
  switch (action.type) {
    case 'template':
      // A new template starts the plan again; what was typed into an Add stays.
      return { ...templateState(action.offers, action.key), custom: state.custom };
    case 'toggle': {
      const removed = new Set(state.removed);
      if (removed.has(action.categoryId)) removed.delete(action.categoryId);
      else removed.add(action.categoryId);
      return { ...state, removed };
    }
    case 'unadd':
      return { ...state, added: state.added.filter((a) => a.presetKey !== action.presetKey) };
    case 'custom':
      return state.custom.some((c) => c.name.toLowerCase() === action.name.toLowerCase()) ? state : { ...state, custom: [...state.custom, { name: action.name, groupKey: action.groupKey }] };
    case 'uncustom':
      return { ...state, custom: state.custom.filter((c) => c.name !== action.name) };
  }
}

/** Other is the profile's fallback: it has no ✕. */
export const removable = (c: Pick<ExpenseCategory, 'presetKey'>): boolean => c.presetKey !== OTHER_KEY;

/** The one write: archived ids, preset keys to add, archived ids to restore (the server skips what now exists). */
export function reviewPayload(state: ReviewState): Schemas['ReviewCategoriesRequest'] {
  return {
    outcome: 'done',
    add: state.added.filter((a) => a.categoryId === null).map((a) => a.presetKey),
    restore: state.added.flatMap((a) => (a.categoryId ? [a.categoryId] : [])),
    archive: [...state.removed],
  };
}

/** What the person did, for `categories_review_completed`: untouched rows, archived rows, rows added or restored (typed names count). */
export function reviewCounts(state: ReviewState, liveCount: number): { kept: number; removed: number; added: number } {
  return { kept: Math.max(0, liveCount - state.removed.size), removed: state.removed.size, added: state.added.length + state.custom.length };
}
