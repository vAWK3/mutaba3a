import { spawn } from 'node:child_process';
import http from 'node:http';
import { Readable } from 'node:stream';
import { instream, ping, ClamdError } from './clamd.mjs';
import { downloadMirror, updateMirror } from './mirror.mjs';

/**
 * MUT-56 (D4, D10): the scanner. POST /scan takes the object's bytes and answers { verdict, engine, signatures }; it holds no
 * database, bucket or key access except the signature mirror. Cloud Run's IAM admits only the API and the scheduler-invoker.
 *   GET  /healthz        200 once clamd answers PING (the startup probe waits up to about 4 minutes for the signatures)
 *   POST /scan           bytes in, verdict out; anything but OK or FOUND from clamd is a 502, never CLEAN
 *   POST /update-mirror  cvdupdate → mirror bucket (Cloud Scheduler, every 2 h)
 */
const PORT = Number(process.env.PORT ?? 8080);
const MIRROR_BUCKET = process.env.MIRROR_BUCKET ?? '';
const DB_DIR = process.env.CLAMAV_DB_DIR ?? '/var/lib/clamav';
const MAX_BYTES = 12 * 1024 * 1024;

const log = (level, msg, extra = {}) => console.log(JSON.stringify({ severity: level, msg, ...extra }));

let engine = 'clamav';
let ready = false;

async function startClamd() {
  if (MIRROR_BUCKET) {
    try {
      const n = await downloadMirror(MIRROR_BUCKET, DB_DIR);
      log('INFO', 'clamav.mirror_loaded', { files: n });
    } catch (err) {
      log('WARNING', 'clamav.mirror_unavailable', { err: String(err.message ?? err) });
    }
  }
  // Official signatures only (PUA off). clamd refuses to start with no database: the first run, before the mirror has been filled,
  // falls back to freshclam once, from the CDN.
  const child = spawn('clamd', ['--foreground', '--config-file=/etc/clamav/clamd.conf'], { stdio: 'inherit' });
  child.on('exit', (code) => {
    log('ERROR', 'clamd.exited', { code });
    process.exit(1);
  });
  for (let i = 0; i < 230 && !ready; i += 1) {
    ready = await ping();
    if (!ready) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!ready) {
    log('ERROR', 'clamd.not_ready');
    process.exit(1);
  }
  const version = await new Promise((resolve) => {
    const s = spawn('clamscan', ['--version']);
    let out = '';
    s.stdout.on('data', (d) => (out += d));
    s.on('close', () => resolve(out.trim().split('/')[0] || 'clamav'));
  });
  engine = version;
  log('INFO', 'clamd.ready', { engine });
}

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

async function* limited(stream) {
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > MAX_BYTES) throw new ClamdError('the object is larger than the scanner accepts');
    yield chunk;
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/healthz') return json(res, ready ? 200 : 503, { ready });
    if (req.method === 'POST' && req.url === '/scan') {
      if (!ready) return json(res, 503, { error: 'starting' });
      const result = await instream(limited(Readable.from(req)));
      return json(res, 200, { ...result, engine });
    }
    if (req.method === 'POST' && req.url === '/update-mirror') {
      if (!MIRROR_BUCKET) return json(res, 503, { error: 'no mirror bucket' });
      const files = await updateMirror(MIRROR_BUCKET);
      log('INFO', 'clamav.mirror_updated', { files });
      return json(res, 200, { files });
    }
    return json(res, 404, { error: 'not found' });
  } catch (err) {
    // Never a verdict on an error: the API leaves the file PENDING and retries.
    log('ERROR', 'scanner.error', { path: req.url, err: String(err.message ?? err) });
    return json(res, err instanceof ClamdError ? 502 : 500, { error: 'scan failed' });
  }
});

if (process.env.NODE_ENV !== 'test') {
  server.listen(PORT, () => log('INFO', 'scanner.listening', { port: PORT }));
  startClamd().catch((err) => {
    log('ERROR', 'clamd.start_failed', { err: String(err.message ?? err) });
    process.exit(1);
  });
}

export { server };
