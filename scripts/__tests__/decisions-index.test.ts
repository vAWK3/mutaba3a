import { describe, it, expect } from 'vitest';
import { parseAdrs, renderIndex, replaceIndex, indexProblems } from '../decisions-index-core';

/**
 * The Decision Index at the top of .claude/DECISIONS.md is generated from each
 * ADR's own heading and Status line (ADR cleanup, 2026-12-15), so the index can
 * never disagree with the ADR it lists.
 */

const log = [
  '# DECISIONS.md',
  '',
  '## Decision Index',
  '',
  '<!-- index:start -->',
  'stale table',
  '<!-- index:end -->',
  '',
  '## ADR-001: Offline-First with IndexedDB',
  '',
  '**Status**: Retired by ADR-203 (2026-10-26): the local app it governed is deleted.',
  '**Date**: 2024-01',
  '',
  '## ADR-002: Pipes | in a title (MUT-7), 2026-12-08',
  '**Status:** Active · **Date:** 2026-12-03',
  '',
  '## ADR-002 Amendment 1: not an ADR of its own',
  '**Status:** Accepted',
  '',
  '## ADR-004: Status mid-line',
  '**Date:** 2026-12-04. **Status:** Accepted (built dark). **Number:** next after ADR-003.',
  '',
  '## ADR-003: No status line yet',
  'Body.',
].join('\n');

describe('parseAdrs', () => {
  it('reads number, title, status and date from each ADR heading', () => {
    const [first, second] = parseAdrs(log);
    expect(first).toEqual({ id: 'ADR-001', title: 'Offline-First with IndexedDB', status: 'Retired by ADR-203 (2026-10-26): the local app it governed is deleted.', date: '2024-01' });
    expect(second.status).toBe('Active');
    expect(second.date).toBe('2026-12-08');
  });

  it('skips amendment headings and leaves a missing status empty', () => {
    const adrs = parseAdrs(log);
    expect(adrs.map((a) => a.id)).toEqual(['ADR-001', 'ADR-002', 'ADR-004', 'ADR-003']);
    expect(adrs[3].status).toBe('');
  });

  it('reads a status that follows a date on the same line, up to the next field', () => {
    const adr = parseAdrs(log).find((a) => a.id === 'ADR-004');
    expect(adr?.status).toBe('Accepted (built dark).');
    expect(adr?.date).toBe('2026-12-04');
  });
});

describe('indexProblems', () => {
  it('names duplicate numbers and ADRs with no status', () => {
    const dup = `${log}\n\n## ADR-001: Second use of a number\n**Status:** Active`;
    expect(indexProblems(parseAdrs(dup))).toEqual(['ADR-001 is used 2 times', 'ADR-003 has no Status line']);
  });
});

describe('the known older entries (MUT-2666)', () => {
  const adr = (id: number, body: string) => `\n\n## ADR-${id}: Entry\n${body}`;
  const stated = '**Status:** Active';

  it('reads `**Status.**` and `**Status (date):**`', () => {
    const [dot, dated] = parseAdrs(`${adr(752, '**Status.** Active.')}${adr(475, '**Status (2026-12-26):** Overridden by ADR-793.')}`);
    expect(dot.status).toBe('Active.');
    expect(dated.status).toBe('Overridden by ADR-793.');
  });

  it('lets the named ones pass and no others', () => {
    const known = `${adr(621, 'Body.')}${adr(705, stated)}${adr(705, stated)}`;
    expect(indexProblems(parseAdrs(known))).toEqual([]);
    const fresh = `${known}${adr(705, stated)}${adr(900, stated)}${adr(900, stated)}${adr(901, 'Body.')}`;
    expect(indexProblems(parseAdrs(fresh))).toEqual(['ADR-705 is used 3 times', 'ADR-900 is used 2 times', 'ADR-901 has no Status line']);
  });
});

describe('renderIndex / replaceIndex', () => {
  it('escapes pipes and replaces only the marked block', () => {
    const table = renderIndex(parseAdrs(log));
    expect(table).toContain('| ADR-002 | Pipes \\| in a title (MUT-7), 2026-12-08 | Active | 2026-12-08 |');
    const next = replaceIndex(log, table);
    expect(next).not.toContain('stale table');
    expect(next).toContain('## ADR-001: Offline-First with IndexedDB');
  });

  it('refuses a file without the markers', () => {
    expect(() => replaceIndex('# no markers', '| x |')).toThrow(/index:start/);
  });
});
