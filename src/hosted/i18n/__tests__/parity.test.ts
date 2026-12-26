import { describe, it, expect } from 'vitest';
import en from '../en.json';
import ar from '../ar.json';
import he from '../he.json';
import { HEBREW, parityProblems } from '../../../test/i18nParity';

/** hosted-portal.md §7.7, checked by the shared `parityProblems` (src/test/i18nParity.ts). */

describe('hosted i18n', () => {
  it('has en/ar parity across the whole portal dictionary', () => {
    expect(parityProblems(en, ar)).toEqual([]);
  });

  // MUT-1033: Hebrew ships (VITE_HEBREW_UI on in the production build), so he.json is whole: every key, the same {var}
  // names, Hebrew's plural forms, and no string left in English except names that stay Latin.
  it('has he/en parity across the whole portal dictionary', () => {
    expect(parityProblems(en, he, HEBREW)).toEqual([]);
  });

  it('leaves no string in English: one with no Hebrew letter holds only names, units and codes that stay Latin', () => {
    const LATIN_OK = /\{\w+\}|MTB3A|Malafat|Mthool|Sondok|Barmajiyat|WhatsApp|Claude|iPhone|Android|PDF|CSV|Excel|IBAN|English|Freelancer|Starter|Solo|Firm|p95|ms|LinkedIn|Instagram|Facebook|^X$|^A4$|^Letter$|^pt$/g;
    const untranslated: string[] = [];
    const walk = (node: unknown, path: string) => {
      if (typeof node === 'string') {
        if (!/[\u0590-\u05FF]/.test(node) && /[A-Za-z]/.test(node.replace(LATIN_OK, ''))) untranslated.push(`${path}: ${node}`);
      } else if (node && typeof node === 'object') {
        for (const [key, value] of Object.entries(node)) walk(value, `${path}.${key}`);
      }
    };
    walk(he, 'he');
    expect(untranslated).toEqual([]);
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
    expect(ar.hosted.expenses.errors.projectNotFound).toBe('هذا الملف لم يعد متاحًا');
  });
});
