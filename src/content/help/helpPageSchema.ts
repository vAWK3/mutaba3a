import type { HelpBlock, HelpLanguage, HelpPage } from './types.ts';

/**
 * MUT-692 (plans T1, T2): the one door a help page file passes through. Hand-rolled like `guideSchema.ts` (no schema
 * library on the website for ~150 lines of checks). It never throws: it returns every problem, so a bad file fails the
 * content test with its field named. Dependency-free, so `node --test`, the Vite config and the prerender load it as is.
 *
 * The rules that keep a page honest are structural, not editorial:
 * - Arabic and English on every text; Hebrew exactly when the page lists it.
 * - No price, currency or plan anywhere, except an amount inside a dated rule ("as of {date}, per the Tax Authority").
 * - No "Israel" in Arabic or English (Basel's marketing rule); Hebrew uses the authority's own names.
 * - A page that cites a rule links the Tax Authority's own page.
 */

export type ParseHelpResult = { ok: true; page: HelpPage } | { ok: false; problems: string[] };

/** A page slug is its file name: ASCII, lower case, shared by every language (T3). */
export const HELP_SLUG_SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const HELP_SLUG_MAX = 60;

export const HELP_PAGE_LANGUAGES: readonly HelpLanguage[] = ['ar', 'en', 'he'];
const TYPES = ['explainer', 'qa'];
const CLUSTERS = ['allocation', 'documents', 'receipts'];
const STATUSES = ['draft', 'published'];
const AUTHORITIES = ['tax-authority', 'other'];

/** Hosts a source may link: the authority's own pages (T2). */
export const SOURCE_HOSTS: readonly string[] = ['gov.il'];

const PAGE_KEYS = ['slug', 'type', 'cluster', 'status', 'languages', 'title', 'description', 'lead', 'blocks', 'qa', 'sources', 'citesRule', 'related'];
const SOURCE_KEYS = ['url', 'label', 'authority'];
const QA_KEYS = ['q', 'a'];
const BLOCK_KEYS: Readonly<Record<HelpBlock['kind'], readonly string[]>> = {
  h2: ['kind', 'text'],
  p: ['kind', 'text'],
  list: ['kind', 'ordered', 'items'],
  note: ['kind', 'text'],
  'dated-rule': ['kind', 'text', 'asOf', 'source'],
};

/** A currency sign or name: amounts belong in a dated rule only. */
export const MONEY = /₪|\$|€|\b(?:NIS|ILS|USD|shekels?)\b|شيكل|شواكل|ש["״׳']?ח\b|שקל|שקלים/i;
/** A plan, a price or a limit of ours (MUT-692 AC4). */
export const PLAN = /\b(?:Starter|Freelancer)\b|\bfree (?:plan|trial)\b|\bper month\b|\b(?:pricing|subscription)\b|باقة|اشتراك|الأسعار|ستارتر|מנוי|מסלול|תמחור/i;
/** Basel's rule: no "Israel" in Arabic or English copy. */
export const ISRAEL = /\bIsrael(?:i)?\b|إسرائيل/i;

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const isLine = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

function unknownKeys(at: string, raw: Raw, allowed: readonly string[]): string[] {
  return Object.keys(raw)
    .filter((key) => !allowed.includes(key))
    .map((key) => `${at}: "${key}" is not part of the format`);
}

/** YYYY-MM-DD that names a real day. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

interface TextRules {
  hebrew: boolean;
  /** Inside a dated rule: amounts allowed. */
  rule?: boolean;
}

function textProblems(at: string, raw: unknown, { hebrew, rule = false }: TextRules): string[] {
  if (!isObject(raw)) return [`${at}: needs { ar, en${hebrew ? ', he' : ''} }`];
  const problems = unknownKeys(at, raw, HELP_PAGE_LANGUAGES);
  for (const language of HELP_PAGE_LANGUAGES) {
    const value = raw[language];
    const wanted = language !== 'he' || hebrew;
    if (!wanted) {
      if (value !== undefined) problems.push(`${at}: has he, but the page's languages don't list he`);
      continue;
    }
    if (!isLine(value)) {
      problems.push(`${at}: needs a non-empty ${language} line`);
      continue;
    }
    if (!rule && MONEY.test(value)) problems.push(`${at}.${language}: an amount or currency belongs in a dated rule only`);
    if (PLAN.test(value)) problems.push(`${at}.${language}: names a plan, a price or a subscription`);
    if (language !== 'he' && ISRAEL.test(value)) problems.push(`${at}.${language}: says "Israel"; say "the Tax Authority"`);
  }
  return problems;
}

function isAllowedSource(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && SOURCE_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

function languagesProblems(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ['languages: needs a list, e.g. ["ar", "en"]'];
  const problems: string[] = [];
  for (const language of raw) if (!HELP_PAGE_LANGUAGES.includes(language as HelpLanguage)) problems.push(`languages: "${String(language)}" is not ar, en or he`);
  if (new Set(raw).size !== raw.length) problems.push('languages: a language is listed twice');
  if (raw[0] !== 'ar' || raw[1] !== 'en') problems.push('languages: starts with "ar", "en" (Arabic first; Hebrew is optional)');
  return problems;
}

function blockProblems(at: string, raw: unknown, hebrew: boolean, citesRule: boolean, sourceUrls: readonly string[]): string[] {
  if (!isObject(raw)) return [`${at}: a block is { kind, … }`];
  const kind = raw.kind as HelpBlock['kind'];
  const keys = BLOCK_KEYS[kind];
  if (!keys) return [`${at}: kind "${String(raw.kind)}" is not h2, p, list, note or dated-rule`];
  const problems = unknownKeys(at, raw, keys);
  if (kind === 'list') {
    if (raw.ordered !== undefined && typeof raw.ordered !== 'boolean') problems.push(`${at}.ordered: true or false`);
    if (!Array.isArray(raw.items) || raw.items.length === 0) problems.push(`${at}.items: needs at least one item`);
    else raw.items.forEach((item, i) => problems.push(...textProblems(`${at}.items[${i}]`, item, { hebrew })));
    return problems;
  }
  if (kind === 'dated-rule') {
    if (!citesRule) problems.push(`${at}: a dated rule needs "citesRule": true`);
    if (!isIsoDate(raw.asOf)) problems.push(`${at}.asOf: needs a date, YYYY-MM-DD`);
    if (typeof raw.source !== 'string' || !sourceUrls.includes(raw.source)) problems.push(`${at}.source: must be one of the page's sources[].url`);
    problems.push(...textProblems(`${at}.text`, raw.text, { hebrew, rule: true }));
    return problems;
  }
  problems.push(...textProblems(`${at}.text`, raw.text, { hebrew }));
  return problems;
}

function problemsOf(raw: unknown, fileSlug: string): string[] {
  if (!isObject(raw)) return ['a help page is a JSON object'];
  const problems = unknownKeys('page', raw, PAGE_KEYS);

  if (!HELP_SLUG_SHAPE.test(fileSlug) || fileSlug.length > HELP_SLUG_MAX) problems.push(`slug: the file name "${fileSlug}" is not a lower-case ASCII slug`);
  if (raw.slug !== fileSlug) problems.push(`slug: "${String(raw.slug)}" must equal the file name "${fileSlug}"`);
  if (!TYPES.includes(raw.type as string)) problems.push('type: explainer or qa');
  if (!CLUSTERS.includes(raw.cluster as string)) problems.push('cluster: allocation, documents or receipts');
  if (!STATUSES.includes(raw.status as string)) problems.push('status: draft or published');
  problems.push(...languagesProblems(raw.languages));
  const hebrew = Array.isArray(raw.languages) && raw.languages.includes('he');

  for (const field of ['title', 'description', 'lead'] as const) problems.push(...textProblems(field, raw[field], { hebrew }));

  if (typeof raw.citesRule !== 'boolean') problems.push('citesRule: true or false');
  const citesRule = raw.citesRule === true;

  const sourceUrls: string[] = [];
  if (!Array.isArray(raw.sources)) problems.push('sources: needs a list (may be empty)');
  else
    raw.sources.forEach((source, i) => {
      const at = `sources[${i}]`;
      if (!isObject(source)) return void problems.push(`${at}: needs { url, label, authority }`);
      problems.push(...unknownKeys(at, source, SOURCE_KEYS), ...textProblems(`${at}.label`, source.label, { hebrew }));
      if (!isAllowedSource(source.url)) problems.push(`${at}.url: must be an https link on ${SOURCE_HOSTS.join(', ')}`);
      else sourceUrls.push(source.url as string);
      if (!AUTHORITIES.includes(source.authority as string)) problems.push(`${at}.authority: tax-authority or other`);
    });
  if (citesRule && !(Array.isArray(raw.sources) && raw.sources.some((s) => isObject(s) && s.authority === 'tax-authority'))) {
    problems.push("sources: a page that cites a rule links the Tax Authority's own page");
  }

  if (!Array.isArray(raw.blocks)) problems.push('blocks: needs a list');
  else raw.blocks.forEach((block, i) => problems.push(...blockProblems(`blocks[${i}]`, block, hebrew, citesRule, sourceUrls)));

  if (raw.type === 'qa') {
    if (!Array.isArray(raw.qa) || raw.qa.length === 0) problems.push('qa: a Q and A page needs at least one question');
    else
      raw.qa.forEach((item, i) => {
        const at = `qa[${i}]`;
        if (!isObject(item)) return void problems.push(`${at}: needs { q, a }`);
        problems.push(...unknownKeys(at, item, QA_KEYS), ...textProblems(`${at}.q`, item.q, { hebrew }), ...textProblems(`${at}.a`, item.a, { hebrew }));
      });
  } else if (raw.qa !== undefined) problems.push('qa: only a Q and A page has questions');

  if (!Array.isArray(raw.related)) problems.push('related: needs a list of slugs (may be empty)');
  else {
    for (const slug of raw.related) if (typeof slug !== 'string' || !HELP_SLUG_SHAPE.test(slug)) problems.push(`related: "${String(slug)}" is not a slug`);
    if (raw.related.includes(fileSlug)) problems.push('related: a page does not list itself');
    if (new Set(raw.related).size !== raw.related.length) problems.push('related: a slug is listed twice');
  }
  return problems;
}

/** `raw` (a parsed JSON file) as a help page, or every problem with it. `fileSlug` is the file name without `.json`. */
export function parseHelpPage(raw: unknown, fileSlug: string): ParseHelpResult {
  const problems = problemsOf(raw, fileSlug);
  return problems.length > 0 ? { ok: false, problems } : { ok: true, page: raw as HelpPage };
}
