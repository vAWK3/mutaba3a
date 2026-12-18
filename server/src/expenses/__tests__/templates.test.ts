import { describe, expect, it } from 'vitest';
import { CATEGORY_GROUPS, resolveGroupAndIcon } from '../category-groups.js';
import { FARM_ENTRIES, GENERAL_PRESET } from '../presets.js';
import { OFFERABLE_KEYS, offersFor, TEMPLATES, templateEntries } from '../templates.js';

/** MUT-2136 (ADR-647): templates as preset-key lists, offers as a pure read, groups as server data. */
const row = (id: string, name: string, archived = false) => ({ id, name, archivedAt: archived ? new Date(0) : null });
const offer = (rows: ReturnType<typeof row>[], key: string, counts: Record<string, number> = {}) => offersFor(rows, counts).find((o) => o.key === key)!;

describe('templates', () => {
  it('are the general list without their off entries, then their own', () => {
    const farm = TEMPLATES.find((t) => t.key === 'farm_livestock')!;
    expect(templateEntries(farm)).toEqual([...GENERAL_PRESET.map((t) => t.key).filter((k) => !['office_rent', 'ai_services', 'cloud_hosting'].includes(k)), ...FARM_ENTRIES.map((t) => t.key)]);
    expect(templateEntries(TEMPLATES[0]!)).toEqual(GENERAL_PRESET.map((t) => t.key));
    expect(OFFERABLE_KEYS.has('groceries')).toBe(false);
  });

  it('offer nothing a profile has in any language, and restore what it archived', () => {
    const rows = GENERAL_PRESET.map((t, i) => row(`g${i}`, t.key === 'salaries' ? 'שכר' : t.nameAr));
    expect(offer(rows, 'general')).toEqual({ key: 'general', add: [], restore: [], off: [] });
    const archived = [...rows.filter((r) => r.name !== 'مصاريف الموظفين'), row('e', 'Employee Expenses', true)];
    expect(offer(archived, 'general').restore).toEqual([{ presetKey: 'employee_expenses', categoryId: 'e' }]);
  });

  it('switch off only live entries no expense uses', () => {
    const rows = [row('rent', 'Office Rent'), row('ai', 'AI Services'), row('cloud', 'الاستضافة والسحابة', true)];
    expect(offer(rows, 'farm_livestock', { rent: 3 }).off).toEqual([{ presetKey: 'ai_services', categoryId: 'ai' }]);
    expect(offer(rows, 'services').off).toEqual([]);
  });
});

describe('category groups', () => {
  it('are ordered general first, then the template groups, Other last', () => {
    expect(CATEGORY_GROUPS.map((g) => `${g.order}:${g.key}:${g.kind}`)).toEqual([
      '1:workplace:general', '2:workers:general', '3:vehicles:general', '4:tech:general', '5:fees:general', '6:marketing:general',
      '7:wholesale:specific', '8:services:specific', '9:animals:specific', '10:upkeep:specific', '11:other:general',
    ]);
  });

  it('resolve a stored group, else the preset entry’s, else Other; the icon is the group’s unless one is stored', () => {
    expect(resolveGroupAndIcon({ name: 'أعلاف', groupKey: null, iconKey: null }, 'en')).toEqual({ group: { key: 'animals', order: 9, name: 'Animals' }, icon: 'animals' });
    expect(resolveGroupAndIcon({ name: 'Coffee', groupKey: null, iconKey: null }, 'ar')).toEqual({ group: { key: 'other', order: 11, name: 'أخرى' }, icon: 'tag' });
    expect(resolveGroupAndIcon({ name: 'Coffee', groupKey: 'workers', iconKey: 'cup' }, 'he')).toEqual({ group: { key: 'workers', order: 2, name: 'עובדים' }, icon: 'cup' });
    expect(resolveGroupAndIcon({ name: 'Feed', groupKey: 'retired-key', iconKey: null }, 'en').group.key).toBe('animals');
  });
});
