import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { NOTIFICATION_REMINDER_KINDS } from '../repositories/ports.js';

/**
 * MUT-2606: a bell row stored with no business has nowhere to go. Every send of a kind the bell keeps must name the
 * profile, in the push's `data`. Read from the source, so a new sender is covered without being listed here.
 */
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BELL: ReadonlySet<string> = new Set(NOTIFICATION_REMINDER_KINDS);

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '__tests__') return [];
    const full = path.join(dir, e.name);
    return e.isDirectory() ? sources(full) : /(?<!\.test)\.ts$/.test(e.name) ? [full] : [];
  });

/** The string literals an argument can be: `'a'`, or both branches of `x ? 'a' : 'b'`. */
const literals = (node: ts.Expression): string[] =>
  ts.isStringLiteralLike(node) ? [node.text] : ts.isConditionalExpression(node) ? [...literals(node.whenTrue), ...literals(node.whenFalse)] : [];

const propertyOf = (node: ts.Expression, name: string): ts.ObjectLiteralElementLike | undefined =>
  ts.isObjectLiteralExpression(node) ? node.properties.find((p) => p.name && ts.isIdentifier(p.name) && p.name.text === name) : undefined;

/** Whether an object written in place (or both branches of a choice between two) names `profileId`. */
const namesProfile = (node: ts.Expression): boolean =>
  ts.isConditionalExpression(node)
    ? namesProfile(node.whenTrue) && namesProfile(node.whenFalse)
    : ts.isObjectLiteralExpression(node) && node.properties.some((p) => p.name && ts.isIdentifier(p.name) && p.name.text === 'profileId');

function sendsIn(file: string): { where: string; kind: string; named: boolean }[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: { where: string; kind: string; named: boolean }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const input = node.arguments.find((a) => propertyOf(a, 'eventKey'));
      const kinds = node.arguments.flatMap(literals).filter((k) => BELL.has(k));
      if (input && kinds.length > 0) {
        const data = propertyOf(input, 'data');
        // `data` is written in place at every sender, so its `profileId` can be read here.
        const named = Boolean(data && ts.isPropertyAssignment(data) && namesProfile(data.initializer));
        for (const kind of kinds) found.push({ where: `${path.relative(SRC, file)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`, kind, named });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('bell kinds have somewhere to go (MUT-2606)', () => {
  const sends = sources(SRC).flatMap(sendsIn);

  it('finds the senders', () => {
    expect(new Set(sends.map((s) => s.kind))).toContain('receipts_ready');
    expect(sends.length).toBeGreaterThan(10);
  });

  it('every send of a bell kind names the profile', () => {
    expect(sends.filter((s) => !s.named).map((s) => `${s.kind} at ${s.where}`)).toEqual([]);
  });
});
