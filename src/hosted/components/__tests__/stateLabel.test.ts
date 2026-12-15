import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';
import ar from '../../i18n/ar.json';
import { stateLabel } from '../stateLabel';

type Tree = { [key: string]: string | Tree };
const translator = (tree: Tree) => (key: string, vars: Record<string, string> = {}) =>
  (key.split('.').reduce<string | Tree>((node, part) => (node as Tree)[part]!, tree) as string).replace(/\{(\w+)\}/g, (_, name: string) => vars[name] ?? '');

/** MUT-1975: a quote's words in the list and on its page. */
describe('stateLabel for a quote', () => {
  it('an open quote reads "Until <date>", with Levantine months in Arabic', () => {
    expect(stateLabel(translator(en as Tree), 'en', { key: 'QUOTE_OPEN', tone: 'plain', days: null, date: '2027-01-13' })).toMatch(/^Until (13 January|January 13)$/);
    expect(stateLabel(translator(ar as Tree), 'ar', { key: 'QUOTE_OPEN', tone: 'plain', days: null, date: '2027-01-13' })).toContain('كانون الثاني');
  });
  it('partly converted carries the percent; the rest are single words', () => {
    expect(stateLabel(translator(en as Tree), 'en', { key: 'QUOTE_PARTLY', tone: 'neutral', days: null, percent: '50' })).toBe('50% converted');
    expect(stateLabel(translator(ar as Tree), 'ar', { key: 'QUOTE_PARTLY', tone: 'neutral', days: null, percent: '50' })).toBe('حُوِّل 50%');
    expect(stateLabel(translator(en as Tree), 'en', { key: 'QUOTE_EXPIRED', tone: 'warning', days: null })).toBe('Expired');
  });
  it('the overdue forms are unchanged', () => {
    expect(stateLabel(translator(en as Tree), 'en', { key: 'OVERDUE', tone: 'overdue', days: 3 })).toBe('Overdue · 3 days');
  });
});
