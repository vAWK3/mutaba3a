import { describe, it, expect } from 'vitest';
import { listOfNames } from '../useProfileKind';

/** MUT-373: the shared cue's list of names (DR12). */
describe('listOfNames', () => {
  it('joins names the way each language does', () => {
    expect(listOfNames(['Sara'], 'en')).toBe('Sara');
    expect(listOfNames(['Sara', 'Omar'], 'en')).toBe('Sara and Omar');
    expect(listOfNames(['سارة', 'عمر'], 'ar')).toBe('سارة وعمر');
  });
});
