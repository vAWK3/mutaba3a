import { describe, it, expect } from 'vitest';
import en from '../en.json';
import ar from '../ar.json';
import { parityProblems } from '../../../test/i18nParity';

/** hosted-portal.md §7.7, checked by the shared `parityProblems` (src/test/i18nParity.ts). */

describe('hosted i18n', () => {
  it('has en/ar parity across the whole portal dictionary', () => {
    expect(parityProblems(en, ar)).toEqual([]);
  });

  // TODO(MUT-1033): he.json is still English (or absent), so a he parity case can't pass yet. MUT-1033 unskips it: every
  // key present, the same {var} names, no empty string except hosted.terms.englishOnly, and no value equal to en's
  // except the allow-list (brand names, units, currency codes).
  it.skip('has he/en parity across the whole portal dictionary (TODO MUT-1033)', async () => {
    const heFile = "../he.json";
    const he = (await import(/* @vite-ignore */ heFile)).default;
    expect(parityProblems(en, he)).toEqual([]);
  });

  it('has only `common` and `hosted` at the top level', () => {
    expect(Object.keys(en).sort()).toEqual(['common', 'hosted']);
  });

  it('says Matter as «الملف», never «القضية» (Basel, MTB3A is for everyone, not only lawyers)', () => {
    const offenders: string[] = [];
    const walk = (node: unknown, path: string) => {
      if (typeof node === 'string') {
        if (/قضي|قضا/.test(node)) offenders.push(`${path}: ${node}`);
      } else if (node && typeof node === 'object') {
        for (const [key, value] of Object.entries(node)) walk(value, `${path}.${key}`);
      }
    };
    walk(ar, 'ar');
    expect(offenders).toEqual([]);
    expect(ar.hosted.expenses.drawer.matter).toBe('الملف');
    expect(ar.hosted.expenses.errors.projectNotFound).toBe('هذا الملف لم يعد متاحاً');
  });
});
