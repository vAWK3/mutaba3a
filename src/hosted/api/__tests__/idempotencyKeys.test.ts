import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Every write whose route needs an Idempotency-Key sends one. The server answers 422 without it, which a stubbed test
 * never sees: the statement's Undo, archiving a project and a cheque's details failed on every press for weeks.
 */
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

/** `POST /v1/projects/*` + `/archive` … from the generated contract, where the header is required. */
function writesNeedingAKey(): Set<string> {
  const schema = read('../schema.d.ts');
  const start = schema.indexOf('export interface paths');
  const needing = new Set<string>();
  let path = '';
  let method = '';
  for (const line of schema.slice(start, schema.indexOf('\nexport ', start + 1)).split('\n')) {
    const newPath = /^ {4}"(\/[^"]*)": \{/.exec(line);
    if (newPath) path = newPath[1]!.replace(/\{[^}]+\}/g, '*');
    const newMethod = /^ {8}(get|put|post|delete|patch)\??: /.exec(line);
    if (newMethod) method = newMethod[1]!.toUpperCase();
    if (/^\s+"?idempotency-key"?:/i.test(line)) needing.add(`${method} ${path}`);
  }
  return needing;
}

/** Each `request(...)` of the client with a path written in place: its route and the text of the call. */
function clientWrites(): { route: string; call: string }[] {
  const client = read('../client.ts');
  return [...client.matchAll(/'(POST|PUT|PATCH|DELETE)', (`(?:\$\{[^}]*\}|[^`$])*`|'[^']*')/g)].map((match) => ({
    route: `${match[1]} ${match[2]!.slice(1, -1).replace(/\$\{[^}]*\}/g, '*')}`,
    call: client.slice(match.index, client.indexOf('\n', match.index)),
  }));
}

describe('Idempotency-Key', () => {
  it('goes with every write whose route requires it', () => {
    const needing = writesNeedingAKey();
    const writes = clientWrites().filter(({ route }) => needing.has(route));
    expect(writes.length).toBeGreaterThan(60);
    expect(writes.filter(({ call }) => !/idempotencyKey/i.test(call)).map(({ route }) => route)).toEqual([]);
  });
});
