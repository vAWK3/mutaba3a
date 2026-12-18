import { describe, it, expect } from 'vitest';
import { exactCategory, filterCategories, groupCategories, normalizeName } from '../categoryMatch';

const feed = { name: 'Feed', otherNames: ['أعلاف', 'מספוא'], group: { key: 'animals', order: 7, name: 'Animals' }, icon: 'animals' };
const rent = { name: 'Office Rent', otherNames: ['إيجار المكتب', 'שכירות משרד'], group: { key: 'workplace', order: 1, name: 'Workplace' }, icon: 'workplace' };
const typedByHand = { name: 'Courier runs', otherNames: [], group: { key: 'other', order: 99, name: 'Other' }, icon: 'tag' };
const all = [feed, rent, typedByHand];

describe('category search (MUT-2138)', () => {
  it('finds a seeded category by its name in any of the three languages', () => {
    expect(filterCategories(all, 'feed')).toEqual([feed]);
    expect(filterCategories(all, 'أعلاف')).toEqual([feed]);
    expect(filterCategories(all, 'מספוא')).toEqual([feed]);
    expect(filterCategories(all, 'שכירות')).toEqual([rent]);
  });

  it('ignores case, Arabic marks and letter variants, and Hebrew points', () => {
    expect(normalizeName('إِيجار')).toBe(normalizeName('ايجار'));
    expect(normalizeName('מִסְפּוֹא')).toBe(normalizeName('מספוא'));
    expect(filterCategories(all, 'OFFICE')).toEqual([rent]);
  });

  it('keeps everything on empty text, and finds a typed name only by what it says', () => {
    expect(filterCategories(all, '  ')).toEqual(all);
    expect(filterCategories(all, 'courier')).toEqual([typedByHand]);
  });

  it('knows the exact name in another language, so New category is not offered next to it', () => {
    expect(exactCategory(all, 'أعلاف')).toBe(feed);
    expect(exactCategory(all, ' FEED ')).toBe(feed);
    expect(exactCategory(all, 'Fee')).toBeUndefined();
    expect(exactCategory(all, '')).toBeUndefined();
  });

  it('puts the rows under their group headers in the server order, rows keeping their order', () => {
    const sections = groupCategories([typedByHand, feed, rent]);
    expect(sections.map((s) => [s.key, s.name, s.icon])).toEqual([
      ['workplace', 'Workplace', 'workplace'],
      ['animals', 'Animals', 'animals'],
      ['other', 'Other', 'tag'],
    ]);
  });
});
