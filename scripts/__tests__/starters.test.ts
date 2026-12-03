import { describe, it, expect } from 'vitest';
import starters from '../../server/src/accountant-messages/starters.json';

/**
 * MUT-979: the ready-made accountant message starters (ar, en, he) and their Meta utility versions.
 * The server seeds from this file (MUT-980). Rules: only the six fixed tokens, no amounts,
 * the Meta body keeps the same variables in order, and it fits Meta's 1024-character body limit.
 */

const LOCALES = ['ar', 'en', 'he'] as const;
const FIXED = ['clientName', 'businessName', 'accountantName', 'officeName', 'vatPeriod', 'vatDueDate'];
const KEYS = ['receipts', 'vatDue', 'missingDocs', 'officeClosed', 'newRule', 'holiday'];
const AMOUNT = /(?:[₪$€]|\b(?:ILS|USD|EUR|JOD|JD)\b|شيكل|شيقل|دينار|دولار|ש״ח)\s{0,3}\d|\d\s{0,3}(?:[₪$€]|\b(?:ILS|USD|EUR|JOD|JD)\b|شيكل|شيقل|دينار|دولار|ש״ח)/i;
const FSI = '⁨';
const PDI = '⁩';

const tokens = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
const positional = (s: string) => [...s.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));

describe('accountant message starters', () => {
  it('has the six starters, once each', () => {
    expect(starters.map((s) => s.key)).toEqual(KEYS);
  });

  for (const s of starters) {
    describe(s.key, () => {
      it('has a name and a body in every language', () => {
        for (const l of LOCALES) {
          expect(s.name[l].trim().length).toBeGreaterThan(0);
          expect(s.bodies[l].trim().length).toBeGreaterThan(0);
          expect(s.bodies[l].length).toBeLessThanOrEqual(1000);
        }
      });

      it('uses only the fixed tokens, and the same ones in every language', () => {
        const ar = tokens(s.bodies.ar);
        for (const l of LOCALES) {
          const t = tokens(s.bodies[l]);
          for (const name of t) expect(FIXED).toContain(name);
          expect([...t].sort()).toEqual([...ar].sort());
        }
      });

      it('carries no amount and no link', () => {
        for (const l of LOCALES) {
          for (const text of [s.bodies[l], s.meta.bodies[l]]) {
            expect(text).not.toMatch(AMOUNT);
            expect(text).not.toMatch(/https?:|www\./i);
          }
        }
      });

      it('has a Meta utility version with positional variables in order', () => {
        expect(s.meta.category).toBe('UTILITY');
        expect(s.meta.categoryNote.length).toBeGreaterThan(0);
        const manual = (s.meta as { manualVariables?: string[] }).manualVariables ?? [];
        // The Meta variables are the body's tokens in order, plus accountant-typed free text.
        expect(s.meta.variables.filter((v) => !manual.includes(v))).toEqual(tokens(s.bodies.ar));
        for (const l of LOCALES) {
          const body = s.meta.bodies[l];
          expect(positional(body)).toEqual(s.meta.variables.map((_, i) => i + 1));
          expect(body).not.toMatch(/\{\{[A-Za-z]/);
          expect(body.length).toBeLessThanOrEqual(1024);
          // Meta rejects a body that starts or ends with a variable, or has two side by side.
          expect(body.trim()).not.toMatch(/^\{\{\d+\}\}/);
          expect(body.trim()).not.toMatch(/\{\{\d+\}\}$/);
          expect(body).not.toMatch(/\}\}\s*\{\{/);
          expect(s.meta.sampleValues[l]).toHaveLength(s.meta.variables.length);
        }
      });

      it('keeps the sentence intact with a Latin business name filled in (ar bidi)', () => {
        const values: Record<string, string> = {
          clientName: 'Sami', businessName: 'Sami Design Studio', accountantName: 'Dana',
          officeName: 'Dana & Co', vatPeriod: 'تشرين الأول', vatDueDate: '15 كانون الأول',
        };
        for (const l of LOCALES) {
          const filled = s.bodies[l].replace(/\{\{(\w+)\}\}/g, (_m, k: string) => `${FSI}${values[k]}${PDI}`);
          expect(filled).not.toContain('{{');
          expect(filled.split(FSI).length).toBe(filled.split(PDI).length);
        }
        expect(s.bodies.ar).not.toMatch(/^[A-Za-z]/);
      });
    });
  }
});
