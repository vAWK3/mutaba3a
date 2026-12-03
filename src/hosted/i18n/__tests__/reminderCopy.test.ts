import { describe, it, expect } from 'vitest';
import en from '../en.json';
import ar from '../ar.json';

/**
 * MUT-602: the reminder voice, enforced. Every string under the reminder groups of the portal dictionary (the same keys the
 * phone's ARB files carry as `reminders*`) obeys Basel's tone rules: title <= 40, body <= 100, no "!", no emoji, no banned
 * phrase; every notification kind has 2 or 3 variants; lock-screen text takes no name or amount. Sample values are the longest
 * a caller passes, so a limit that holds here holds in the app.
 */

type Node = string | { [key: string]: Node };
const GROUPS = ['reminders', 'rhythm', 'period', 'invite', 'backoff', 'checkin', 'mailPrefs', 'tips'] as const;
const PLURAL_FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];

const SAMPLES: Record<string, Record<string, string>> = {
  ar: {
    count: '100', period: 'كانون الأول–كانون الثاني', date: '15 تشرين الثاني', day: 'الخميس', since: '3 تشرين الأول',
    oldest: '100 يومًا', accountant: 'استوديو نور للمحاسبة', profile: 'استوديو نور للتصميم', withReceipt: '100', expenses: '100',
    note: 'x', rhythm: 'كل شهرين', host: 'portal.example.test',
  },
  en: {
    count: '100', period: 'Dec–Jan', date: '15 Nov', day: 'Thursday', since: '3 Oct', oldest: '100 days',
    accountant: 'Nour Accounting Studio', profile: 'Nour Design Studio', withReceipt: '100', expenses: '100', note: 'x', rhythm: 'Every two months', host: 'portal.example.test',
  },
};

const BANNED: Record<string, RegExp[]> = {
  en: [/don['’]?t forget/i, /\bhurry\b/i, /last chance/i, /\bonly\b/i, /we miss you/i, /you haven['’]?t/i, /you forgot/i, /\bdon['’]t miss\b/i],
  ar: [/لا تنس/, /أسرع/, /آخر فرصة/, /لم تسجّل/, /لم تسجل/, /اشتقنا/, /نسيت/],
};
// "Read-only" is a state, not scarcity.
const stripAllowed = (s: string) => s.replace(/read-only/gi, 'readable');
const EMOJI = /\p{Extended_Pictographic}/u;
const LOCK_SCREEN_ALLOWED = ['count', 'period', 'date', 'day', 'since', 'oldest'];

function isPlural(node: Node): node is Record<string, string> {
  return typeof node === 'object' && 'other' in node && Object.keys(node).every((k) => PLURAL_FORMS.includes(k));
}

interface Leaf { path: string; text: string; leaf: string }

function leaves(node: Node, path: string[], out: Leaf[]) {
  if (typeof node === 'string') out.push({ path: path.join('.'), text: node, leaf: path[path.length - 1] });
  else if (isPlural(node)) for (const [form, text] of Object.entries(node)) out.push({ path: `${path.join('.')}.${form}`, text, leaf: path[path.length - 1] });
  else for (const [k, v] of Object.entries(node)) leaves(v, [...path, k], out);
}

function deck(dict: typeof en): Leaf[] {
  const out: Leaf[] = [];
  const hosted = dict.hosted as unknown as Record<string, Node>;
  for (const g of GROUPS) leaves(hosted[g], [g], out);
  return out;
}

const fill = (lang: 'ar' | 'en', text: string) => text.replace(/\{(\w+)\}/g, (_, n) => SAMPLES[lang][n] ?? `<${n}>`);
const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

describe.each([['ar', ar], ['en', en]] as const)('reminder copy (%s)', (lang, dict) => {
  const all = deck(dict as typeof en);

  it('has the deck', () => {
    expect(all.length).toBeGreaterThan(150);
  });

  it('has no exclamation mark, no emoji, no banned phrase', () => {
    const bad = all.filter(({ text }) => /[!！]/.test(text) || EMOJI.test(text) || BANNED[lang].some((re) => re.test(stripAllowed(text))));
    expect(bad.map((b) => `${b.path}: ${b.text}`)).toEqual([]);
  });

  it('keeps titles at 40 characters and bodies at 100', () => {
    const bad = all.filter(({ leaf, text }) => {
      const len = [...fill(lang, text)].length;
      return (leaf === 'title' && len > 40) || (leaf === 'body' && len > 100) || (leaf === 'subject' && len > 60);
    });
    expect(bad.map((b) => `${b.path}: ${[...fill(lang, b.text)].length}`)).toEqual([]);
  });

  it('gives every notification kind two or three variants, each with a title and a body', () => {
    const kinds = (dict.hosted.reminders as unknown as { notif: Record<string, Record<string, Node>> }).notif;
    for (const [kind, variants] of Object.entries(kinds)) {
      if (kind === 'actions') continue;
      const names = Object.keys(variants);
      expect(names.length, kind).toBeGreaterThanOrEqual(2);
      expect(names.length, kind).toBeLessThanOrEqual(3);
      names.forEach((n, i) => expect(n, kind).toBe(`v${i + 1}`));
      for (const v of Object.values(variants) as Record<string, Node>[]) expect(Object.keys(v).sort(), kind).toEqual(['body', 'title']);
    }
  });

  it('never gives two variants of a kind the same title and body', () => {
    const kinds = (dict.hosted.reminders as unknown as { notif: Record<string, Record<string, Node>> }).notif;
    for (const [kind, variants] of Object.entries(kinds)) {
      if (kind === 'actions') continue;
      const seen = new Set(Object.values(variants).map((v) => JSON.stringify(v)));
      expect(seen.size, kind).toBe(Object.keys(variants).length);
    }
  });

  it('puts no name, amount or client on the lock screen', () => {
    const lock = all.filter(({ path }) => path.startsWith('reminders.notif.'));
    const bad = lock.flatMap(({ path, text }) => vars(text).filter((v) => !LOCK_SCREEN_ALLOWED.includes(v)).map((v) => `${path}: {${v}}`));
    expect(bad).toEqual([]);
    expect(lock.filter(({ text }) => /\d[\d,.٬٫]*\s?(₪|\$|€|JOD|ILS|USD)/.test(text))).toEqual([]);
  });

  it('writes Arabic counts with every form a count needs', () => {
    if (lang !== 'ar') return;
    const plurals: string[] = [];
    const walk = (node: Node, path: string[]) => {
      if (typeof node === 'string') return;
      if (isPlural(node)) { if ('few' in node) plurals.push(path.join('.')); return; }
      for (const [k, v] of Object.entries(node)) walk(v, [...path, k]);
    };
    const hosted = dict.hosted as unknown as Record<string, Node>;
    for (const g of GROUPS) walk(hosted[g], [g]);
    expect(plurals.length).toBeGreaterThan(10);
    const notAll = plurals.filter((p) => {
      let cur: unknown = hosted;
      for (const part of p.split('.')) cur = (cur as Record<string, unknown>)[part];
      return PLURAL_FORMS.some((f) => !(f in (cur as object)));
    });
    expect(notAll).toEqual([]);
  });
});
