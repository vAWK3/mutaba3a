import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MUT-741 (ADR-287, AC2 and AC3): the guard. Core code may not import `jurisdictions/il/**`; it goes through
 * `jurisdictions/index.ts` (the pack registry). The allowlist is the honest remainder: every entry names why, and an entry
 * whose file no longer imports Israel must be deleted (the second test), so the list only shrinks.
 */
const SRC = join(__dirname, '..', '..');

/** Files outside `jurisdictions/` that may import `jurisdictions/il/**` directly, and why. */
export const IL_IMPORT_ALLOWLIST: Readonly<Record<string, string>> = {
  'routes/tax-authority.ts': 'the Israel-only Tax Authority endpoints (/v1/tax-authority/*)',
  'routes/tax-authority-reminders.ts': 'the Israel-only reconnect-reminder doors',
  'routes/allocation-check.ts': 'the Israel-only check of a received allocation number (/v1/allocation-numbers/check, MUT-574)',
  'repositories/memory.ts': 'models the Postgres CHECK on expenses.allocation_number (a schema rule of the Israeli column, not a pack rule)',
  'tax-identity/plan-write.ts': 'a business profile\'s tax identity is Israel\'s registration (ח.פ., ת.ז., תיק ניכויים; MUT-1406, ADR-474): its numbers are checked by Israel\'s rules until a second country brings its own identity fields',
  'general-ledger/reader.ts': 'the journal readers speak the uniform file\'s entries, accounts and codes: derived from the records (MUT-1164), or the stored books (MUT-1289)',
  'accounting-export/card-map.ts': 'the accounting export targets Israeli bookkeeping software (חשבשבת, רווחית): its account keys are the uniform file\'s (MUT-1164, epic MUT-1162)',
  'business-papers/papers.ts': 'a profile\'s standard business papers are the kinds in Israel\'s business-papers.json (books-management approval, withholding-tax certificate; MUT-2012, ADR-656), read as data until a second country brings its own kinds',
};

/**
 * MUT-911, MUT-2639 (ADR-785): the shared code names no country: it asks the organization's rules (`rulesOf`). These are
 * the files that still write 'IL', each about Israel itself or about our own billing. The list only shrinks.
 */
export const NAMES_ISRAEL: Readonly<Record<string, string>> = {
  'billing/checkout.ts': 'our own billing: Barmajiyat\'s prices and the VAT it charges in Israel',
  'billing/engine/ledger.ts': 'our own billing, as above',
  'routes/billing.ts': 'our own billing, as above',
  'schemas.ts': 'our own billing\'s VAT line',
  'config.ts': 'the live-layers setting\'s default',
  'issuing/jurisdictions.ts': 'the live-layers setting\'s default',
  'issuing/clearance.ts': 'allocation numbers of Israeli documents: a WHERE on the documents Israel\'s layer issued',
  'issuing/export.ts': 'zero-rated export out of Israel: read only on a document under Israel\'s layer',
  'issuing/pdf/sign/certificates.ts': 'our own signing certificate',
  'issuing/retention.ts': 'the closed-profile sweep\'s one clock',
  'payroll/templates/il.ts': 'Israel\'s payroll checklist',
  'payroll/templates/index.ts': 'the countries with a payroll checklist',
  'receipts/extract/merge.ts': 'whether to read a scan again asks what an Israeli invoice prints',
  'regular-items/yearly-costs.ts': 'suggested yearly costs, by the country of the time zone',
};

const IMPORT = /(?:from|import\(|vi\.mock\()\s*['"](\.{1,2}\/[^'"]+)['"]/g;
/** `import type …` and `export type …` statements are erased at compile time: they cannot form a runtime cycle. */
const TYPE_ONLY = /^\s*(?:import|export)\s+type\b[^;]*;/gm;

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue;
      sourceFiles(full, out);
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

const posix = (p: string): string => relative(SRC, p).split(sep).join('/');

/** `{file: [resolved relative import targets]}` for the given sources. */
export function importsOf(sources: ReadonlyMap<string, string>): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  for (const [file, text] of sources) {
    const targets: string[] = [];
    for (const m of text.replace(TYPE_ONLY, '').matchAll(IMPORT)) targets.push(normalize(join(dirname(file), m[1]!.replace(/\.js$/, ''))).split(sep).join('/'));
    graph.set(file, targets);
  }
  return graph;
}

/** MUT-2740 (ADR-809): files outside `billing/jurisdictions/` that import a country's tax on our own price past its door. */
export function directBillingLayerImporters(graph: ReadonlyMap<string, string[]>): string[] {
  return [...graph]
    .filter(([file, targets]) => !file.startsWith('billing/jurisdictions/') && targets.some((t) => /^billing\/jurisdictions\/[a-z]{2}(\/|$)/.test(t)))
    .map(([file]) => file)
    .sort();
}

/** A pack's own directory, `jurisdictions/<cc>` (MUT-745: every pack, not only Israel's). */
const PACK_DIR = /^jurisdictions\/[a-z]{2}(\/|$)/;

/**
 * Files outside `jurisdictions/` that import something under a pack's directory (`jurisdictions/il/`, `jurisdictions/jo/`,
 * …), or under one pack's when `cc` is given.
 */
export function directPackImporters(graph: ReadonlyMap<string, string[]>, cc?: string): string[] {
  const inPack = (t: string) => (cc ? t === `jurisdictions/${cc}` || t.startsWith(`jurisdictions/${cc}/`) : PACK_DIR.test(t));
  return [...graph]
    .filter(([file, targets]) => !file.startsWith('jurisdictions/') && targets.some(inPack))
    .map(([file]) => file)
    .sort();
}

/** A cycle through any `jurisdictions/**` file, as a path of module names, or null. */
export function cycleThroughJurisdictions(graph: ReadonlyMap<string, string[]>): string[] | null {
  const resolve = (target: string): string | null => (graph.has(`${target}.ts`) ? `${target}.ts` : graph.has(`${target}/index.ts`) ? `${target}/index.ts` : null);
  const visit = (file: string, path: string[], seen: Set<string>): string[] | null => {
    for (const target of graph.get(file) ?? []) {
      const next = resolve(target);
      if (!next) continue;
      const at = path.indexOf(next);
      if (at >= 0) return path.slice(at).some((f) => f.startsWith('jurisdictions/')) ? [...path.slice(at), next] : null;
      if (seen.has(next)) continue;
      seen.add(next);
      const found = visit(next, [...path, next], seen);
      if (found) return found;
    }
    return null;
  };
  for (const file of graph.keys()) if (file.startsWith('jurisdictions/')) {
    const found = visit(file, [file], new Set([file]));
    if (found) return found;
  }
  return null;
}

const real = new Map(sourceFiles(SRC).map((f) => [posix(f), readFileSync(f, 'utf8')] as const));
const graph = importsOf(real);

/** Files outside `jurisdictions/`, `billing/jurisdictions/<cc>/` and the scripts whose code names Israel as a value. */
export function filesNamingIsrael(sources: ReadonlyMap<string, string>): string[] {
  return [...sources]
    .filter(([file, text]) => !/^(jurisdictions|scripts|billing\/jurisdictions\/[a-z]{2})\//.test(file) && /(?<!example: )'IL'/.test(text.replace(/^\s*(?:\/?\*|\/\/).*$/gm, '')))
    .map(([file]) => file)
    .sort();
}

describe('jurisdiction boundary (MUT-741)', () => {
  it('AC3: nothing outside jurisdictions/ imports a pack (jurisdictions/<cc>/**) except Israel\'s named allowlist', () => {
    const outside = directPackImporters(graph).filter((f) => !(f in IL_IMPORT_ALLOWLIST && directPackImporters(graph, 'il').includes(f)));
    expect(outside, 'core code must import a pack through jurisdictions/index.ts (or add a reasoned allowlist entry)').toEqual([]);
  });

  it('the allowlist only shrinks: every entry still imports Israel', () => {
    const importers = new Set(directPackImporters(graph, 'il'));
    expect(Object.keys(IL_IMPORT_ALLOWLIST).filter((f) => !importers.has(f)), 'delete these allowlist entries').toEqual([]);
  });

  it('no shared file names Israel except the reasoned list, and every entry still does', () => {
    const files = filesNamingIsrael(real);
    expect(files.filter((f) => !(f in NAMES_ISRAEL)), 'ask the organization\'s rules (rulesOf) instead of naming a country').toEqual([]);
    expect(Object.keys(NAMES_ISRAEL).filter((f) => !files.includes(f)), 'delete these entries').toEqual([]);
  });

  it('MUT-2740: core reaches a country\'s tax on our own price only through billing/jurisdictions/index.ts', () => {
    expect(directBillingLayerImporters(graph)).toEqual([]);
  });

  it('the issuing core and its routes name no currency (the pack does)', () => {
    for (const file of ['issuing/compose.ts', 'issuing/documents-due.ts', 'routes/issuing.ts', 'routes/documents-due.ts']) {
      expect(real.get(file) ?? '', file).not.toMatch(/'ILS'|"ILS"/);
    }
  });

  it('no import cycle runs through jurisdictions/**', () => {
    expect(cycleThroughJurisdictions(graph)).toBeNull();
  });

  describe('the guard itself fails when it should', () => {
    const fake = (files: Record<string, string>) => importsOf(new Map(Object.entries(files)));
    it('flags a core file that imports il directly', () => {
      const g = fake({ 'issuing/compose.ts': "import { x } from '../jurisdictions/il/tax-id.js';", 'jurisdictions/il/tax-id.ts': '' });
      expect(directPackImporters(g)).toEqual(['issuing/compose.ts']);
    });
    it('MUT-745: flags a core file that imports any other pack directly, and tells packs apart', () => {
      const g = fake({ 'routes/x.ts': "import { y } from '../jurisdictions/jo/vat.js';", 'jurisdictions/jo/vat.ts': '', 'jurisdictions/__tests__/z.ts': '' });
      expect(directPackImporters(g)).toEqual(['routes/x.ts']);
      expect(directPackImporters(g, 'il')).toEqual([]);
      expect(directPackImporters(g, 'jo')).toEqual(['routes/x.ts']);
    });
    it('lets the registry door and il itself import il', () => {
      const g = fake({ 'jurisdictions/index.ts': "export * from './il/tax-id.js';", 'jurisdictions/il/tax-id.ts': '', 'issuing/compose.ts': "import { x } from '../jurisdictions/index.js';" });
      expect(directPackImporters(g)).toEqual([]);
    });
    it('flags a country named in code, not in a comment or a pack', () => {
      expect(filesNamingIsrael(new Map([['issuing/compose.ts', "const c = country ?? 'IL';"], ['jurisdictions/registry.ts', "'IL'"], ['routes/x.ts', "// 'IL'"]]))).toEqual(['issuing/compose.ts']);
    });
    it('MUT-2740: flags core that imports a billing tax layer directly, and lets the door', () => {
      const g = fake({ 'billing/checkout.ts': "import { x } from './jurisdictions/il/index.js';", 'billing/jurisdictions/index.ts': "import { x } from './il/index.js';", 'routes/billing.ts': "import { y } from '../billing/jurisdictions/index.js';" });
      expect(directBillingLayerImporters(g)).toEqual(['billing/checkout.ts']);
    });
    it('MUT-2740: Israel may be named in its billing tax layer, not in the door beside it', () => {
      expect(filesNamingIsrael(new Map([['billing/jurisdictions/il/index.ts', "'IL'"], ['billing/jurisdictions/index.ts', "'IL'"]]))).toEqual(['billing/jurisdictions/index.ts']);
    });
    it('finds a cycle through jurisdictions', () => {
      const g = fake({ 'jurisdictions/il/a.ts': "import { b } from '../../issuing/b.js';", 'issuing/b.ts': "import { a } from '../jurisdictions/il/a.js';" });
      expect(cycleThroughJurisdictions(g)).not.toBeNull();
    });
    it('ignores a cycle that never touches jurisdictions', () => {
      const g = fake({ 'issuing/a.ts': "import { b } from './b.js';", 'issuing/b.ts': "import { a } from './a.js';" });
      expect(cycleThroughJurisdictions(g)).toBeNull();
    });
  });
});
