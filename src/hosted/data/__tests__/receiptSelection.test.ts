import { describe, expect, it } from 'vitest';
import { between, emptySelection, selectionReducer as reduce, type SelectionAction, type SelectionState } from '../receiptSelection';

/** MUT-1333: the Receipts page's selection. */
const run = (actions: SelectionAction[], loaded: string[] = ['a', 'b', 'c', 'd', 'e']): SelectionState => actions.reduce((state, action) => reduce(state, action, loaded), emptySelection('k'));
const ordered = ['a', 'b', 'c', 'd', 'e'];

describe('between', () => {
  it('both ends included, whichever comes first; an unknown end is just the one clicked', () => {
    expect(between(ordered, 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(between(ordered, 'd', 'b')).toEqual(['b', 'c', 'd']);
    expect(between(ordered, 'x', 'c')).toEqual(['c']);
  });
});

describe('selectionReducer', () => {
  it('toggles one receipt on and off, keeping the order picked; touch mode is entered with Select', () => {
    expect(run([{ type: 'enter' }]).mode).toBe(true);
    expect(run([{ type: 'toggle', id: 'c' }, { type: 'toggle', id: 'a' }]).ids).toEqual(['c', 'a']);
    expect(run([{ type: 'toggle', id: 'c' }, { type: 'toggle', id: 'c' }]).ids).toEqual([]);
  });

  it('a range from the last picked to a later one, and to an earlier one; picking inside it again changes nothing', () => {
    expect(run([{ type: 'toggle', id: 'b' }, { type: 'range', id: 'd', ordered }]).ids).toEqual(['b', 'c', 'd']);
    expect(run([{ type: 'toggle', id: 'd' }, { type: 'range', id: 'b', ordered }]).ids).toEqual(['d', 'b', 'c']);
    expect(run([{ type: 'toggle', id: 'b' }, { type: 'range', id: 'd', ordered }, { type: 'range', id: 'c', ordered }]).ids).toEqual(['b', 'c', 'd']);
  });

  it('a range with nothing picked yet is just the one clicked; a toggle inside a range takes it out', () => {
    expect(run([{ type: 'range', id: 'c', ordered }]).ids).toEqual(['c']);
    expect(run([{ type: 'toggle', id: 'a' }, { type: 'range', id: 'c', ordered }, { type: 'toggle', id: 'b' }]).ids).toEqual(['a', 'c']);
  });

  it('select loaded, then select all matching: the ids are dropped and the filter is asked for', () => {
    const loaded = run([{ type: 'selectLoaded', ids: ordered }]);
    expect(loaded.ids).toEqual(ordered);
    const all = reduce(loaded, { type: 'selectAllMatching' });
    expect(all).toMatchObject({ allMatching: true, ids: [] });
  });

  it('unpicking one while all matching is on falls back to the loaded rows without it', () => {
    const all = run([{ type: 'selectAllMatching' }, { type: 'toggle', id: 'c' }]);
    expect(all).toMatchObject({ allMatching: false, ids: ['a', 'b', 'd', 'e'] });
  });

  it('a range while all matching is on falls back the same way, then adds the range', () => {
    const state = run([{ type: 'selectAllMatching' }, { type: 'range', id: 'c', ordered }]);
    expect(state.allMatching).toBe(false);
    expect(state.ids).toEqual(expect.arrayContaining(['a', 'b', 'c']));
  });

  it('a receipt refiled or deleted drops out of the selection; others stay', () => {
    expect(run([{ type: 'selectLoaded', ids: ordered }, { type: 'drop', ids: ['b', 'z'] }]).ids).toEqual(['a', 'c', 'd', 'e']);
  });

  it('clear empties it and keeps its key', () => {
    expect(run([{ type: 'selectLoaded', ids: ordered }, { type: 'clear' }])).toEqual(emptySelection('k'));
  });
});
