// REUSE_DB_RUN (lib/release-gate.sh): may this release go on from a db phase that already passed?
//   node reuse-db-phase.mjs <records dir> <run> <full sha>
// Yes (exit 0) only when the gate's own records say that this run's backup, clone rehearsal and contract check passed for
// exactly this commit, on production, less than 6 hours ago, and that the clone is deleted. Otherwise exit 1 and why.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const MAX_HOURS = 6;
const [dir, run, sha] = process.argv.slice(2);
const no = (why) => {
  console.error(`cannot reuse the db phase of run ${run}: ${why}`);
  process.exit(1);
};
for (const surface of ['api', 'portal']) {
  const at = join(dir, surface);
  const records = (existsSync(at) ? readdirSync(at) : [])
    .filter((f) => f.includes('-db-') && f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(at, f), 'utf8')))
    .filter((r) => r.run === run && r.phase === 'db')
    .sort((a, b) => (a.at < b.at ? 1 : -1));
  const last = records[0];
  if (!last) no(`${surface} has no db record for it`);
  if (last.sha !== sha) no(`${surface} was checked for ${last.sha}, not ${sha}`);
  if (last.production !== true) no(`${surface} was not a production run`);
  if (last.verdict !== 'pass') no(`${surface} is ${last.verdict}`);
  const hours = (Date.now() - Date.parse(last.at)) / 36e5;
  if (!(hours >= 0 && hours < MAX_HOURS)) no(`${surface} is ${hours.toFixed(1)} hours old (at most ${MAX_HOURS})`);
  if (surface !== 'api') continue;
  const item = (id) => last.results?.find((r) => r.id === id);
  for (const id of ['WM-1', 'WM-3', 'WM-4']) if (item(id)?.status !== 'pass') no(`${id} is ${item(id)?.status ?? 'missing'}`);
  const dry = item('WM-3').dryRun;
  if (dry?.pending?.length && !(dry.ok === true && dry.deleted === true)) no('its rehearsal did not pass, or the clone is not deleted');
  console.log(`  reused from run ${run} (${last.at}): backup and rehearsal of ${dry?.pending?.join(', ') || 'no migration'}`);
}
