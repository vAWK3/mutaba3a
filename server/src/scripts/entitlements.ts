import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

/**
 * MUT-1782 (ADR-519 d6): the operator switches a sold catalog item on or off for a profile, through the admin API of a
 * running service, like `billing:grant`. MUTABA3A_ADMIN_TOKEN comes from the environment, never a flag.
 *
 *   npm run entitlements -- list  --url "$URL" --profile <id>
 *   npm run entitlements -- grant --url "$URL" --profile <id> --key hr.work_hours [--until 2027-01-31] [--limit employees=25] [--ref <text>]
 *   npm run entitlements -- end   --url "$URL" --profile <id> --key hr.work_hours
 *
 * `end` ends the operator's own row only: an app that sold the item keeps it on.
 */
export interface EntitlementsCliDeps {
  fetch: typeof fetch;
  url: string;
  token: string | undefined;
  out: (line: string) => void;
  err: (line: string) => void;
}

interface Answer {
  version: number;
  items: Array<{ key: string; on: boolean; limits: Record<string, number | null>; sources: Array<{ source: string; provider?: string; until: string | null }> }>;
}

const USAGE = 'Usage: entitlements -- list|grant|end --profile <id> [--key <key>] [--until <YYYY-MM-DD or ISO time>] [--limit name=number]… [--ref <text>]';

export async function runEntitlementsCli(argv: string[], deps: EntitlementsCliDeps): Promise<number> {
  const [command, ...rest] = argv;
  const { values } = parseArgs({ args: rest, options: { url: { type: 'string' }, profile: { type: 'string' }, key: { type: 'string' }, until: { type: 'string' }, limit: { type: 'string', multiple: true }, ref: { type: 'string' } }, strict: true });
  if (!deps.token) {
    deps.err('MUTABA3A_ADMIN_TOKEN is not set');
    return 2;
  }
  if (!values.profile || !['list', 'grant', 'end'].includes(command ?? '') || (command !== 'list' && !values.key)) {
    deps.err(USAGE);
    return 2;
  }
  const limits = Object.fromEntries((values.limit ?? []).map((pair) => { const [name = '', value = ''] = pair.split('='); return [name, value === '' ? Number.NaN : Number(value)]; }));
  const until = values.until ? new Date(values.until) : null;
  if (Object.values(limits).some((n) => !Number.isInteger(n) || n < 0) || (until && Number.isNaN(until.getTime()))) {
    deps.err(USAGE);
    return 2;
  }
  const base = `${(values.url ?? deps.url).replace(/\/$/, '')}/admin/v1/organizations/${encodeURIComponent(values.profile)}/entitlements`;
  const headers = { 'content-type': 'application/json', 'x-admin-token': deps.token };
  const path = command === 'list' ? base : `${base}/${encodeURIComponent(values.key!)}`;
  const res = await deps.fetch(path, {
    method: command === 'list' ? 'GET' : command === 'grant' ? 'POST' : 'DELETE',
    headers,
    ...(command === 'grant' ? { body: JSON.stringify({ ...(values.limit ? { limits } : {}), ...(until ? { endsAt: until.toISOString() } : {}), ...(values.ref ? { sourceRef: values.ref } : {}) }) } : {}),
  });
  if (!res.ok) {
    deps.err(await res.text());
    return 1;
  }
  const answer = (await res.json()) as Answer;
  deps.out(`version ${answer.version}`);
  for (const item of answer.items.filter((i) => i.on && (command === 'list' || i.key === values.key))) {
    const caps = Object.entries(item.limits).map(([name, value]) => `${name}=${value ?? 'no limit'}`).join(' ');
    deps.out(`${item.key}  ${caps}  ${item.sources.map((s) => `${s.provider ?? s.source}${s.until ? ` until ${s.until}` : ''}`).join(', ')}`);
  }
  if (command === 'end' && !answer.items.some((i) => i.key === values.key && i.on)) deps.out(`${values.key} is off`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(
    await runEntitlementsCli(process.argv.slice(2), { fetch, url: process.env.MUTABA3A_URL ?? 'http://localhost:8787', token: process.env.MUTABA3A_ADMIN_TOKEN, out: (l) => console.log(l), err: (l) => console.error(l) }),
  );
}
