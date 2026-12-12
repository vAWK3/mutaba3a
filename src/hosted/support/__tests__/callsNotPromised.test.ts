import { describe, expect, it } from 'vitest';
import enHosted from '../../i18n/en.json';
import arHosted from '../../i18n/ar.json';
import heHosted from '../../i18n/he.json';
import enLanding from '../../../lib/i18n/translations/en/landing.json';
import arLanding from '../../../lib/i18n/translations/ar/landing.json';

/**
 * MUT-1245 (AC 5): nothing about calls or visits is a promise on a plan or pricing page. Calls are an allowance in the
 * support desk's settings, offered by a person from a thread; the landing page and the plan, pricing and billing copy
 * never mention them. The legal pages (privacy, terms) and the operator console are not plan copy and are left out.
 */
const CALL_WORDS = /\b(calls?|callbacks?|on-?site|visits?)\b|مكالم|اتصال بك|زيارة|שיחה|שיחות|ביקור/i;
const LEGAL = new Set(['privacyPolicy', 'terms', 'partnerTerms']);
const PLAN_PATH = /(^|\.)(plans?|pricing|billing)(\.|$)/;

function strings(node: unknown, path: string[] = []): [string, string][] {
  if (typeof node === 'string') return [[path.join('.'), node]];
  if (node && typeof node === 'object') return Object.entries(node).flatMap(([key, value]) => strings(value, [...path, key]));
  return [];
}

const hits = (all: [string, string][]) => all.filter(([, text]) => CALL_WORDS.test(text)).map(([key]) => key);

describe('calls are never promised on plan or pricing pages', () => {
  it('the landing page copy (outside the legal pages) has no call or visit wording', () => {
    for (const landing of [enLanding, arLanding]) {
      const copy = strings(landing).filter(([key]) => !key.split('.').some((part) => LEGAL.has(part)));
      expect(hits(copy)).toEqual([]);
    }
  });

  it('the portal’s plan, pricing and billing copy has none either, in every language', () => {
    for (const hosted of [enHosted, arHosted, heHosted]) {
      expect(hits(strings(hosted).filter(([key]) => PLAN_PATH.test(key) && !key.startsWith('hosted.operator.')))).toEqual([]);
    }
  });
});
