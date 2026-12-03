// node run.mjs [--write-fixtures <dir>]   (node >= 20, no dependencies, no network)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitMessage, verifyDkim, makeResolver, signEnvelope, checkEnvelope } from './mail.mjs';
import { attribute } from './attribute.mjs';
import { buildFixtures, bigMessage, dnsStub } from './fixtures.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
let failures = 0;
const check = (name, got, want, note = '') => {
  const ok = got === want;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(36)} ${got}${ok ? '' : `  (want ${want})`}${note ? `  - ${note}` : ''}`);
};

// 1. Independent vector: RFC 8463 A.3 (one ed25519-sha256 and one rsa-sha256 signature, relaxed/relaxed)
const rfc = splitMessage(fs.readFileSync(path.join(here, 'rfc8463-a3.eml'), 'utf8'));
const rfcDns = makeResolver({
  'brisbane._domainkey.football.example.com': 'v=DKIM1; k=ed25519; p=11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=',
  'test._domainkey.football.example.com': 'v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDkHlOQoBTzWRiGs5V6NpP3idY6Wk08a5qhdR6wy5bdOKb2jLQiY/J16JYi0Qvx/byYzCNb3W91y3FutACDfzwQ/BC/e/8uBsCR+yz1Lxj+PL6lHvqMKrM3rG4hstT5QjvHO9PzoxZyVYLzBfO2EeC3Ip3G+2kryOTIKT+l/K4w3QIDAQAB',
});
console.log('# RFC 8463 A.3 vector (independent of our signer)');
const rv = await verifyDkim(rfc, rfcDns);
check('rfc8463 ed25519-sha256', rv[0].result, 'pass');
check('rfc8463 rsa-sha256', rv[1].result, 'pass');
rfc.body = rfc.body.replace('hungry', 'thirsty');
check('rfc8463 body changed', (await verifyDkim(rfc, rfcDns))[1].result, 'fail');

// 2. D3 rules over the synthetic fixtures
console.log('\n# D3 attribution over synthetic fixtures');
const verified = new Set(['alice@gmail.com', 'bob@outlook.com', 'dana@studio.co.il']);
const ctx = { resolveTxt: makeResolver(dnsStub), isVerifiedSender: (a) => verified.has(a) };
const fixtures = buildFixtures();
const outDir = process.argv[2] === '--write-fixtures' ? process.argv[3] : null;
if (outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  // the stub DNS (public keys + DMARC records) these fixtures were signed against: keys are made per run
  fs.writeFileSync(path.join(outDir, 'dns.json'), JSON.stringify(dnsStub, null, 2) + '\n');
}
for (const f of fixtures) {
  const r = await attribute(f.raw, f.envelope, ctx);
  const got = r.outcome === 'FILE' ? `FILE ${r.mode} ${r.sender}` : r.outcome === 'GMAIL_CONFIRMATION' ? `GMAIL_CONFIRMATION ${r.sender}` : r.outcome;
  check(f.name, got, f.expect, r.reason || f.note || '');
  if (outDir) {
    fs.writeFileSync(path.join(outDir, `${f.name}.eml`), f.raw);
    fs.writeFileSync(path.join(outDir, `${f.name}.envelope.json`), JSON.stringify({ ...f.envelope, expect: f.expect, note: f.note }, null, 2) + '\n');
  }
}
const conf = await attribute(fixtures.find((f) => f.name === 'gmail-confirmation-en').raw, { from: 'x@google.com', to: 'receipts@mtb3a.com' }, ctx);
check('confirmation code parsed', conf.code, '123456789');
check('confirmation link parsed', String(conf.url).startsWith('https://mail-settings.google.com/mail/vf-'), true);

// 3. Worker → API envelope signature
console.log('\n# Worker envelope signature');
const env = { ts: String(Date.now()), from: 'alice+caf_=receipts=mtb3a.com@gmail.com', to: 'receipts@mtb3a.com', size: '1234', messageIdHash: 'abc' };
const sig = signEnvelope('s3cret', env);
check('envelope ok', checkEnvelope('s3cret', env, sig, Date.now(), 1234), 'ok');
check('envelope from swapped', checkEnvelope('s3cret', { ...env, from: 'mallory+caf_=receipts=mtb3a.com@gmail.com' }, sig), 'bad-signature');
check('envelope replayed after 6 min', checkEnvelope('s3cret', env, sig, Date.now() + 6 * 60_000), 'stale');
check('body swapped (size differs)', checkEnvelope('s3cret', env, sig, Date.now(), 999), 'size-mismatch');

// 4. Our side's cost on the largest message Cloudflare accepts (25 MiB incl. base64 → ~18.7 MB of attachment)
console.log('\n# Cost on our side');
for (const mb of [1, 10, 18.5]) {
  const raw = bigMessage(Math.round(mb * 1024 * 1024));
  global.gc?.();
  const m0 = process.memoryUsage().rss;
  const t0 = performance.now();
  const r = await attribute(raw, { from: 'alice@gmail.com', to: 'receipts@mtb3a.com' }, ctx);
  const ms = performance.now() - t0;
  console.log(`${(Buffer.byteLength(raw) / 1048576).toFixed(1).padStart(5)} MiB raw: ${r.outcome} ${r.mode ?? ''} in ${ms.toFixed(0)} ms, rss +${((process.memoryUsage().rss - m0) / 1048576).toFixed(0)} MiB`);
}
console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exitCode = failures ? 1 : 0;
