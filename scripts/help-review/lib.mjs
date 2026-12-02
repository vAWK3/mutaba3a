// Review record for help pages that cite tax law (MUT-698). The rules live in src/content/help/reviewRules.ts, the one
// source the page template and this check share; this file adds the file-system loader for the scripts.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export * from '../../src/content/help/reviewRules.ts';

/** Pages that cite a rule: every *.json in dir with citesRule === true that is published (a draft is not built). */
export function loadCitingPages(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().flatMap((f) => {
    const p = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    if (!p.citesRule || (p.status && p.status !== 'published')) return [];
    return [{ slug: p.slug ?? f.replace(/\.json$/, ''), languages: p.languages ?? ['ar', 'en'] }];
  });
}
