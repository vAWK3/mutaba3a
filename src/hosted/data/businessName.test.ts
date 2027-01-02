import { describe, expect, it } from 'vitest';
import { matchesBusinessName, shownName } from './businessName';

const studio = { name: 'Rana Studio Ltd', names: { ar: 'استوديو رنا', he: 'סטודיו רנא', en: 'Rana Studio' } };

describe('shownName (MUT-2861)', () => {
  it('shows the name in the screen language', () => {
    expect(shownName(studio, 'ar')).toBe('استوديو رنا');
    expect(shownName(studio, 'he')).toBe('סטודיו רנא');
    expect(shownName(studio, 'en')).toBe('Rana Studio');
  });

  it('falls back to English, then to the main name', () => {
    expect(shownName({ name: 'Main', names: { en: 'English' } }, 'he')).toBe('English');
    expect(shownName({ name: 'Main', names: { ar: 'عربي' } }, 'he')).toBe('Main');
    expect(shownName({ name: 'Main' }, 'ar')).toBe('Main');
  });
});

describe('matchesBusinessName (MUT-2861)', () => {
  it('matches the main name and every language name', () => {
    for (const query of ['ltd', 'rana studio', 'استوديو', 'סטודיו', '']) expect(matchesBusinessName(studio, query)).toBe(true);
    expect(matchesBusinessName(studio, 'nasser')).toBe(false);
  });

  it('ignores Arabic letter variants', () => {
    expect(matchesBusinessName({ name: 'X', names: { ar: 'أحمد' } }, 'احمد')).toBe(true);
  });
});
