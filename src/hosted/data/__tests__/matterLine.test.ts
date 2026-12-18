import { describe, expect, it } from 'vitest';
import { matterLineOf } from '../matterLine';

describe('matterLineOf (MUT-1899, wireframe C)', () => {
  it('no matters: no field', () => {
    expect(matterLineOf([], '', false)).toEqual({ mode: 'none', preselect: null });
  });
  it('one matter: a quiet line, preselected until the person chooses', () => {
    expect(matterLineOf(['g'], '', false)).toEqual({ mode: 'quiet', preselect: 'g' });
    expect(matterLineOf(['g'], 'g', false)).toEqual({ mode: 'quiet', preselect: null });
  });
  it('Change opens the field', () => {
    expect(matterLineOf(['g'], 'g', true)).toEqual({ mode: 'field', preselect: null });
  });
  it('several matters: the full field, nothing preselected', () => {
    expect(matterLineOf(['g', 'r'], '', false)).toEqual({ mode: 'field', preselect: null });
  });
});
