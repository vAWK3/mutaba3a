/**
 * MUT-147 (ADR-091, R9): the Sentry org's privacy settings, which the Terraform provider can't
 * hold. `scripts/sentry-org-settings.ts` is the CLI; this module is the testable part.
 *
 * The settings come from `docs/observability/sentry-rules.json`: its `orgSettings` switches, and
 * its `orgSensitiveFields` as the org's sensitive fields. That list is curated, not the deny
 * tokens: Sentry's server-side scrubber removes any value that merely *contains* a sensitive
 * field, so a short token such as `ip` or `name` would wipe ordinary error text (D2).
 */

export type OrgSettings = {
  dataScrubber: boolean;
  dataScrubberDefaults: boolean;
  scrubIPAddresses: boolean;
  enhancedPrivacy: boolean;
  allowSharedIssues: boolean;
  require2FA: boolean;
  safeFields: string[];
  sensitiveFields: string[];
};

export type OrgSettingsArgs = { mode: 'apply' | 'check'; org: string; baseUrl: string; token: string };
export type Drift = { field: string; expected: string; actual: string };

type ScrubRules = { region: string; orgSensitiveFields: string[]; orgSettings: Record<string, boolean> };
/** MUT-935: the `projectRules` block of the contract. */
export type ProjectRules = { projects: string[]; removeFromAll: string[]; removeFrom: Record<string, string[]> };
/** The slice of a project (`GET /api/0/projects/{org}/{slug}/`) the check reads; `relayPiiConfig` is a JSON string. */
type ProjectResponse = { relayPiiConfig?: string | null };
type OrgResponse = Partial<OrgSettings> & { links?: { regionUrl?: string } };

const SWITCHES = [
  'dataScrubber',
  'dataScrubberDefaults',
  'scrubIPAddresses',
  'enhancedPrivacy',
  'allowSharedIssues',
  'require2FA',
] as const;
const DEFAULT_BASE_URL = 'https://de.sentry.io';
/** Only Sentry's own API hosts ever receive the admin token (D9). */
const SENTRY_HOST = /^https:\/\/([a-z0-9-]+\.)?sentry\.io$/;
/** Every Terraform-managed project slug starts with this (server/infrastructure/sentry/main.tf). */
/**
 * ADR-091 amendment 9: the products whose projects share barmajiyat-ltd. The org settings this script
 * writes apply to all of them, which E33's owner (Basel) accepted on 2026-10-22. Add a product here only
 * with that same decision; anything else in the org means the token points at the wrong org.
 */
const ALLOWED_PROJECT_PREFIXES = ['mutaba3a-', 'e33-'];
/** A stalled connection fails the run instead of hanging the operator's shell. */
const REQUEST_TIMEOUT_MS = 15_000;

export function desiredOrgSettings(rules: ScrubRules): OrgSettings {
  const switches = Object.fromEntries(SWITCHES.map((field) => [field, rules.orgSettings[field] === true]));
  return { ...(switches as Pick<OrgSettings, (typeof SWITCHES)[number]>), safeFields: [], sensitiveFields: [...rules.orgSensitiveFields] };
}

export function expectedRegionUrl(rules: ScrubRules): string {
  return `https://${rules.region}`;
}

/** Each project's selectors that must carry a Remove · Anything rule: the contract's `removeFromAll` plus its own. */
export function expectedProjectSelectors(rules: ProjectRules): Map<string, string[]> {
  return new Map(rules.projects.map((slug) => [slug, [...rules.removeFromAll, ...(rules.removeFrom[slug] ?? [])]]));
}

type PiiConfig = { rules?: Record<string, { type?: string; redaction?: { method?: string; text?: string } }>; applications?: Record<string, string[]> };

/** The selectors a project's Advanced Data Scrubbing rules remove: Sentry stores one application per rule entry, selectors joined by `||`. */
function removedSelectors(raw: string | null | undefined): Set<string> {
  const removed = new Set<string>();
  if (!raw) return removed;
  let config: PiiConfig;
  try {
    config = JSON.parse(raw) as PiiConfig;
  } catch {
    return removed;
  }
  const removes = (id: string) => {
    if (id === '@anything:remove') return true;
    const rule = config.rules?.[id];
    // The UI's "Remove" is stored either as method remove or as a replace with empty text.
    return rule?.type === 'anything' && (rule.redaction?.method === 'remove' || (rule.redaction?.method === 'replace' && (rule.redaction.text ?? '') === ''));
  };
  for (const [selector, ids] of Object.entries(config.applications ?? {})) {
    if (!ids.some(removes)) continue;
    for (const part of selector.split('||')) removed.add(part.trim());
  }
  return removed;
}

/** One drift per selector the project doesn't remove. */
export function projectRuleDrift(slug: string, project: ProjectResponse, selectors: string[]): Drift[] {
  const removed = removedSelectors(project.relayPiiConfig);
  return selectors.filter((selector) => !removed.has(selector)).map((selector) => ({ field: `${slug} scrubbing rule`, expected: `Remove · Anything · from ${selector}`, actual: 'missing' }));
}

/** What the org has that differs from `desired`. Extra sensitive fields added by hand are fine; any safe field is not. */
export function orgSettingsDrift(current: Partial<OrgSettings>, desired: OrgSettings): Drift[] {
  const drift: Drift[] = SWITCHES.filter((field) => current[field] !== desired[field]).map((field) => ({
    field,
    expected: String(desired[field]),
    actual: current[field] === undefined ? 'missing' : String(current[field]),
  }));
  if ((current.safeFields ?? []).length > 0) {
    drift.push({ field: 'safeFields', expected: 'none', actual: (current.safeFields ?? []).join(', ') });
  }
  const present = new Set((current.sensitiveFields ?? []).map((field) => field.toLowerCase()));
  const missing = desired.sensitiveFields.filter((field) => !present.has(field.toLowerCase()));
  if (missing.length > 0) drift.push({ field: 'sensitiveFields', expected: missing.join(', '), actual: 'missing' });
  return drift;
}

/** `--apply` or `--check` and nothing else; SENTRY_ORG, SENTRY_ADMIN_TOKEN, optional SENTRY_BASE_URL. */
export function parseOrgSettingsArgs(argv: string[], env: Record<string, string | undefined>): OrgSettingsArgs {
  if (argv.length !== 1 || (argv[0] !== '--apply' && argv[0] !== '--check')) {
    throw new Error('Pass exactly one of --apply or --check, and nothing else. The org comes from SENTRY_ORG.');
  }
  const org = env.SENTRY_ORG;
  if (!org) throw new Error('Set SENTRY_ORG to the Mutaba3a Sentry org slug.');
  // Never SENTRY_AUTH_TOKEN: that name belongs to the upload-only build token (D8).
  const token = env.SENTRY_ADMIN_TOKEN;
  if (!token) {
    throw new Error(
      'Set SENTRY_ADMIN_TOKEN to a personal (user) auth token (sntryu_…) with org:write, for this command only. An org token (sntrys_…) cannot carry the admin scopes.',
    );
  }
  const baseUrl = (env.SENTRY_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, '').replace(/\/api(\/0)?$/, '');
  if (!SENTRY_HOST.test(baseUrl)) {
    throw new Error('SENTRY_BASE_URL must be https://sentry.io or a regional https://<region>.sentry.io host.');
  }
  return { mode: argv[0] === '--apply' ? 'apply' : 'check', org, baseUrl, token };
}

async function call(fetchFn: typeof fetch, method: 'GET' | 'PUT', url: string, token: string, body?: OrgSettings) {
  const response = await fetchFn(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    // The admin token goes only to the host the operator named, never to a redirect target.
    redirect: 'error',
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 200);
    throw new Error(`Sentry answered ${method} ${url} with ${response.status}: ${detail}`);
  }
  return response;
}

const readOrg = async (fetchFn: typeof fetch, url: string, token: string) =>
  (await (await call(fetchFn, 'GET', url, token)).json()) as OrgResponse;

const withoutTrailingSlash = (url: string | undefined) => url?.replace(/\/+$/, '');

/**
 * ADR-091 (D16, amendment 9): the org holds only the allowed products' projects. A personal admin
 * token reaches every org its owner belongs to, so refuse one holding any other project before
 * writing a thing. An empty org passes: on the first run Terraform may not have created the projects yet.
 */
async function assertKnownProjectsOnly(fetchFn: typeof fetch, orgUrl: string, args: OrgSettingsArgs) {
  const response = await call(fetchFn, 'GET', `${orgUrl}projects/`, args.token);
  // Sentry pages this list (Link header); a project past page one would go unseen, so fail closed.
  if (/rel="next"; results="true"/.test(response.headers.get('link') ?? '')) {
    throw new Error(`Org "${args.org}" has more than one page of projects, so it can't check every project. Stop: check SENTRY_ORG.`);
  }
  const projects = (await response.json()) as Array<{ slug?: string }>;
  const foreign = projects
    .map((project) => project.slug ?? '(no slug)')
    .filter((slug) => !ALLOWED_PROJECT_PREFIXES.some((prefix) => slug.startsWith(prefix)));
  if (foreign.length > 0) {
    throw new Error(
      `Org "${args.org}" holds projects outside ${ALLOWED_PROJECT_PREFIXES.map((prefix) => `${prefix}…`).join(' and ')} (${foreign.join(', ')}). ` +
        'Stop: check SENTRY_ORG. These settings apply to every project in the org, so a new product joins only by decision (ADR-091 amendment 9).',
    );
  }
}

/** Keeps every field already on the org (added by hand) and adds the desired ones, case-insensitively. */
function mergeFields(current: string[] = [], wanted: string[]): string[] {
  const present = new Set(current.map((field) => field.toLowerCase()));
  return [...current, ...wanted.filter((field) => !present.has(field.toLowerCase()))];
}

/**
 * Reads the org and refuses one outside the expected region (D5); for apply, writes the settings
 * and reads them back. Returns any drift.
 */
export async function syncOrgSettings(
  args: OrgSettingsArgs,
  desired: OrgSettings,
  regionUrl: string,
  fetchFn: typeof fetch,
  projectSelectors?: Map<string, string[]>,
): Promise<Drift[]> {
  const url = `${args.baseUrl}/api/0/organizations/${encodeURIComponent(args.org)}/`;
  const before = await readOrg(fetchFn, url, args.token);
  const actualRegion = withoutTrailingSlash(before.links?.regionUrl);
  if (actualRegion !== withoutTrailingSlash(regionUrl)) {
    throw new Error(
      `Org "${args.org}" is in ${actualRegion ?? 'an unknown region'}, not ${regionUrl}. Stop: Mutaba3a's reports must stay in the EU (ADR-091).`,
    );
  }
  // MUT-935: the daily check reads only, and names the org itself (`make sentry-check`), so an org that now also holds
  // other Barmajiyat products (Malafat, Kataloj, YomYom) is no reason to stop it. Every write still takes the guard.
  if (!projectSelectors) await assertKnownProjectsOnly(fetchFn, url, args);
  if (args.mode === 'check') {
    const drift = orgSettingsDrift(before, desired);
    for (const [slug, selectors] of projectSelectors ?? []) {
      const project = (await (await call(fetchFn, 'GET', `${args.baseUrl}/api/0/projects/${encodeURIComponent(args.org)}/${encodeURIComponent(slug)}/`, args.token)).json()) as ProjectResponse;
      drift.push(...projectRuleDrift(slug, project, selectors));
    }
    return drift;
  }
  // The PUT's body is never read: the GET after it is the verification.
  await call(fetchFn, 'PUT', url, args.token, { ...desired, sensitiveFields: mergeFields(before.sensitiveFields, desired.sensitiveFields) });
  return orgSettingsDrift(await readOrg(fetchFn, url, args.token), desired);
}
