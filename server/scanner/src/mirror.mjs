import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * MUT-56 (D10): the signature mirror in a private bucket. `cvdupdate` (cvd update) refreshes a local copy from ClamAV's CDN every
 * 2 hours (Cloud Scheduler → /update-mirror) and this uploads it; a cold start copies it down, so no instance ever runs
 * freshclam against the CDN's rate limit. The Cloud Run service account's token comes from the metadata server.
 */
const META = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

async function token() {
  const response = await fetch(META, { headers: { 'Metadata-Flavor': 'Google' } });
  if (!response.ok) throw new Error(`no access token (${response.status})`);
  return (await response.json()).access_token;
}

const api = (path, init) => fetch(`https://storage.googleapis.com${path}`, init);

/** Copies every signature file in the mirror bucket into `dir`; returns how many (0 = an empty mirror). */
export async function downloadMirror(bucket, dir) {
  const bearer = { Authorization: `Bearer ${await token()}` };
  const list = await api(`/storage/v1/b/${bucket}/o`, { headers: bearer });
  if (!list.ok) throw new Error(`mirror list failed (${list.status})`);
  const items = (await list.json()).items ?? [];
  await mkdir(dir, { recursive: true });
  for (const item of items) {
    const response = await api(`/storage/v1/b/${bucket}/o/${encodeURIComponent(item.name)}?alt=media`, { headers: bearer });
    if (!response.ok) throw new Error(`mirror download of ${item.name} failed (${response.status})`);
    await writeFile(join(dir, item.name), Buffer.from(await response.arrayBuffer()));
  }
  return items.length;
}

function run(cmd, args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: 'inherit' });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))));
    child.on('error', reject);
  });
}

/** `cvd update`, then uploads main.cvd, daily.cvd and bytecode.cvd (and their .cld forms) to the mirror bucket. */
export async function updateMirror(bucket) {
  const home = '/tmp/cvdupdate';
  await mkdir(home, { recursive: true });
  await run('cvd', ['update'], { HOME: home });
  const dir = join(home, '.cvdupdate', 'database');
  const bearer = { Authorization: `Bearer ${await token()}` };
  let uploaded = 0;
  for (const name of await readdir(dir)) {
    if (!/\.(cvd|cld)$/.test(name)) continue;
    const body = await readFile(join(dir, name));
    const response = await api(`/upload/storage/v1/b/${bucket}/o?uploadType=media&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { ...bearer, 'Content-Type': 'application/octet-stream' }, body });
    if (!response.ok) throw new Error(`mirror upload of ${name} failed (${response.status})`);
    uploaded += 1;
  }
  if (uploaded === 0) throw new Error('cvd update produced no signature files');
  return uploaded;
}
