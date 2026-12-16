import { describe, expect, it } from 'vitest';
import en from '../../../i18n/en.json';
import ar from '../../../i18n/ar.json';
import he from '../../../i18n/he.json';

/** CarryOverDetails builds its keys from the summary's codes: a code with no copy would show its raw key. */
const NOT_CARRIED_CODES = ['receipt-file-unreadable'];

describe('the carry-over summary copy', () => {
  it.each([
    ['en', en],
    ['ar', ar],
    ['he', he],
  ])('%s has a line for every code', (_language, dictionary) => {
    const { notCarried } = dictionary.hosted.carryOver as { notCarried: Record<string, string> };
    expect(NOT_CARRIED_CODES.filter((code) => !notCarried[code])).toEqual([]);
  });
});
