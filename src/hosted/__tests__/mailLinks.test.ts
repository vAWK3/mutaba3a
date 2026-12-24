import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMemoryHistory } from '@tanstack/react-router';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { createPortalRouter } from '../router';
import { destinationOf } from '../notifications/notificationRules';

/**
 * MUT-2552: every portal address the server puts in a mail is a page the portal has. Four mails linked to addresses that
 * never existed (`/plans`, `/expenses/receipts`), and the router quietly sent everyone Home. The server's sources are
 * read as text (the portal never imports server code): `${…origin…}/path`, each `${…}` in the path standing for an id.
 */
const SERVER = join(__dirname, '../../../server/src');
const SKIPPED = new Set(['__tests__', 'generated', 'node_modules', 'scripts']);
/** The API's own addresses, and the ones the website serves. */
const NOT_THE_PORTAL = [/^\/v1\//, /^\/oauth\//, /^\/admin\//, /^\/d\//, /^\/help\//, /^\/scan$/, /^\/\.well-known\//, /^\/partner\/v1\//, /^\/privacy$/];

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sources(join(dir, entry.name));
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [join(dir, entry.name)] : [];
  });
}

/** `${origin}/p/${id}?x=${y}` → `/p/id`. Balanced braces, since an origin is often `${a.replace(/\/+$/, '')}`. */
function portalPaths(source: string): string[] {
  const found: string[] = [];
  const opener = /`\$\{(?=[^`]*?[oO]rigin)/g;
  for (let match = opener.exec(source); match; match = opener.exec(source)) {
    const end = closing(source, match.index + 2);
    if (!/[oO]rigin/.test(source.slice(match.index, end))) continue;
    let path = '';
    let at = end + 1;
    while (at < source.length && !/[`?#]/.test(source[at])) {
      if (source.startsWith('${', at)) {
        at = closing(source, at + 1) + 1;
        path += 'id';
      } else path += source[at++];
    }
    if (path.startsWith('/')) found.push(path);
  }
  return found;
}

/** The index of the `}` that closes the `{` at `open`. */
function closing(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}' && --depth === 0) return i;
  }
  return source.length;
}

const router = createPortalRouter(new QueryClient(), createMemoryHistory({ initialEntries: ['/'] }));
const depth = (path: string) => path.split('/').filter(Boolean).length;
/** The router also answers with the nearest parent of a missing page, so the found route must reach the path's end. */
const isPage = (path: string) => {
  const found = router.getMatchedRoutes(path, undefined).foundRoute;
  return found !== undefined && depth(found.fullPath) === depth(path);
};

describe('MUT-2552: links the server mails', () => {
  const links = sources(SERVER).flatMap((file) => portalPaths(readFileSync(file, 'utf8')).map((path) => ({ file: file.slice(SERVER.length + 1), path })));
  const portal = links.filter(({ path }) => !NOT_THE_PORTAL.some((own) => own.test(path)));

  it('finds the links it guards', () => {
    const paths = new Set(portal.map(({ path }) => path));
    expect([...paths]).toEqual(expect.arrayContaining(['/plans', '/expenses/receipts', '/recover', '/capture', '/client-books', '/mail-off', '/p/id/documents/issued/id', '/messages/id']));
  });

  it('knows a missing page when it sees one', () => {
    expect(isPage('/no-such-page')).toBe(false);
    expect(isPage('/p/id/no-such-page')).toBe(false);
  });

  it('each one is a page of the portal', () => {
    expect(portal.filter(({ path }) => !isPage(path))).toEqual([]);
  });
});

describe('MUT-2552: where a notification leads', () => {
  const targets = ['receipts', 'period', 'accountant', 'document', 'budget', 'business_papers', 'thread'] as const;
  it.each(targets)('%s opens a page of the portal', (type) => {
    const destination = destinationOf({ profileId: 'id', reminderKind: null, target: { type, profileId: 'id', documentId: 'id' } } as never);
    expect(destination?.kind).toBe('page');
    expect(isPage((destination as { to: string }).to)).toBe(true);
  });
});
