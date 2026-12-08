import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RECEIPTS_ADDRESS, senderEmailKey } from '../../../receipt-email/senders.js';
import { attribute, gmailConfirmUrl, gmailForwarder, parseGmailConfirmation, verifiedFrom } from '../attribute.js';
import { cloudflareVerdict, orgDomain, verifyDkim, type ResolveTxt } from '../auth.js';
import { splitMessage, toBinary } from '../mime.js';

/**
 * MUT-1073: the D3 rules (ADR-390) over the spike's SYNTHETIC fixtures (spike-1068/fixtures, keys made when they were
 * written, published only in dns.json). The real anonymised samples (spike §7) go to server/test/fixtures/inbound/ and
 * join these once Basel's live test has run. Each envelope names the outcome the spike proved.
 */

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, 'fixtures-synthetic');
const dns = JSON.parse(readFileSync(join(dir, 'dns.json'), 'utf8')) as Record<string, string>;

function resolver(stub: Record<string, string>): ResolveTxt {
  return async (name) => {
    const v = stub[name];
    if (v === undefined) throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
    return [[v]];
  };
}

const verified = new Set(['alice@gmail.com', 'bob@outlook.com', 'dana@studio.co.il'].map(senderEmailKey));
const liveSender = async (key: string) => (verified.has(key) ? key : null);
const read = (name: string) => splitMessage(toBinary(readFileSync(join(dir, name))));

/** The spike's expectations, in this pipeline's words (spike DROP splits into the outcomes a log line counts). */
function verdictOf(r: Awaited<ReturnType<typeof attribute<string>>>): string {
  if (r.outcome === 'FILE') return `FILE ${r.mode} ${r.sender}`;
  if (r.outcome === 'GMAIL_CONFIRMATION') return `GMAIL_CONFIRMATION ${r.sender}`;
  return 'DROP';
}

describe('RFC 8463 A.3 (independent of our signer)', () => {
  it('verifies the ed25519-sha256 and rsa-sha256 signatures and fails a changed body', async () => {
    const msg = read('rfc8463-a3.eml');
    const stub = resolver({
      'brisbane._domainkey.football.example.com': 'v=DKIM1; k=ed25519; p=11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=',
      'test._domainkey.football.example.com':
        'v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDkHlOQoBTzWRiGs5V6NpP3idY6Wk08a5qhdR6wy5bdOKb2jLQiY/J16JYi0Qvx/byYzCNb3W91y3FutACDfzwQ/BC/e/8uBsCR+yz1Lxj+PL6lHvqMKrM3rG4hstT5QjvHO9PzoxZyVYLzBfO2EeC3Ip3G+2kryOTIKT+l/K4w3QIDAQAB',
    });
    const results = await verifyDkim(msg, stub);
    expect(results.map((r) => r.result)).toEqual(['pass', 'pass']);
    msg.body = msg.body.replace('hungry', 'thirsty');
    expect((await verifyDkim(msg, stub))[1]!.result).toBe('fail');
  });
});

describe('D3 attribution over the synthetic fixtures', () => {
  const names = readdirSync(dir).filter((f) => f.endsWith('.envelope.json')).map((f) => f.replace(/\.envelope\.json$/, ''));

  it('has the spike set', () => {
    expect(names.length).toBeGreaterThanOrEqual(22);
  });

  for (const name of names) {
    it(name, async () => {
      const env = JSON.parse(readFileSync(join(dir, `${name}.envelope.json`), 'utf8')) as { from: string; to: string; expect: string };
      const r = await attribute(read(`${name}.eml`), env, { resolveTxt: resolver(dns), liveSender, autoForward: true });
      const want = env.expect.startsWith('FILE') || env.expect.startsWith('GMAIL') ? env.expect.replace(/ (\S+@\S+)$/, (_, a: string) => ` ${senderEmailKey(a)}`) : 'DROP';
      expect(verdictOf(r)).toBe(want);
    });
  }

  it('drops every Gmail automatic forward while EMAIL_RECEIPTS_AUTO_FORWARD is off', async () => {
    const env = JSON.parse(readFileSync(join(dir, 'gmail-filter-forward.envelope.json'), 'utf8')) as { from: string; to: string };
    const r = await attribute(read('gmail-filter-forward.eml'), env, { resolveTxt: resolver(dns), liveSender, autoForward: false });
    expect(r.outcome).toBe('AUTO_UNATTRIBUTABLE');
  });

  it('never files for a sender liveSenderFor refuses (paused, or its owner lost the profile)', async () => {
    const env = JSON.parse(readFileSync(join(dir, 'manual-gmail.envelope.json'), 'utf8')) as { from: string; to: string };
    const r = await attribute(read('manual-gmail.eml'), env, { resolveTxt: resolver(dns), liveSender: async () => null, autoForward: true });
    expect(r.outcome).toBe('UNKNOWN_SENDER');
  });

  it('refuses mail addressed elsewhere', async () => {
    const r = await attribute(read('manual-gmail.eml'), { from: 'alice@gmail.com', to: 'other@mtb3a.com' }, { resolveTxt: resolver(dns), liveSender, autoForward: true });
    expect(r.outcome).toBe('REFUSED');
  });

  it('parses the confirmation code and link', async () => {
    const r = await attribute(read('gmail-confirmation-en.eml'), { from: 'x@google.com', to: RECEIPTS_ADDRESS }, { resolveTxt: resolver(dns), liveSender, autoForward: true });
    expect(r.outcome).toBe('GMAIL_CONFIRMATION');
    if (r.outcome !== 'GMAIL_CONFIRMATION') return;
    expect(r.code).toBe('123456789');
    expect(String(r.url).startsWith('https://mail-settings.google.com/mail/vf-')).toBe(true);
  });
});

/**
 * MUT-1257: the address moved to receipts@mtb3a.cloud (Cloudflare Email Routing on its own domain mtb3a.cloud; the
 * apex domain's mail is Microsoft 365's). Mail that names only the old receipts@mtb3a.com is not ours.
 */
describe('MUT-1257 receipts@mtb3a.cloud', () => {
  const ctx = { resolveTxt: resolver(dns), liveSender, autoForward: true };
  const envelopeOf = (name: string) => JSON.parse(readFileSync(join(dir, `${name}.envelope.json`), 'utf8')) as { from: string; to: string };

  it('every fixture is addressed to the new address', () => {
    for (const name of readdirSync(dir).filter((f) => f.endsWith('.envelope.json'))) {
      expect(envelopeOf(name.replace(/\.envelope\.json$/, '')).to).toBe('receipts@mtb3a.cloud');
    }
  });

  it('files a direct forward whose signed To names the new address', async () => {
    const msg = read('manual-gmail.eml');
    expect(msg.headers.find((h) => h.key === 'to')?.value.trim()).toBe('receipts@mtb3a.cloud');
    const r = await attribute(msg, envelopeOf('manual-gmail'), ctx);
    expect(r).toMatchObject({ outcome: 'FILE', mode: 'MANUAL', sender: 'alice@gmail.com' });
  });

  it('files a Gmail automatic forward to the new address (+caf_=receipts=mtb3a.cloud)', async () => {
    const env = envelopeOf('gmail-filter-forward');
    expect(env.from).toBe('alice+caf_=receipts=mtb3a.cloud@gmail.com');
    const r = await attribute(read('gmail-filter-forward.eml'), env, ctx);
    expect(r).toMatchObject({ outcome: 'FILE', mode: 'AUTO', sender: 'alice@gmail.com' });
  });

  it('refuses an envelope to the old receipts@mtb3a.com', async () => {
    const r = await attribute(read('manual-gmail.eml'), { from: 'alice@gmail.com', to: 'receipts@mtb3a.com' }, ctx);
    expect(r).toMatchObject({ outcome: 'REFUSED', reason: 'not_our_address' });
  });

  it('does not file a forward whose signed To names only the old address', async () => {
    const r = await attribute(read('manual-gmail-old-address.eml'), envelopeOf('manual-gmail-old-address'), ctx);
    expect(r.outcome).toBe('NOT_ADDRESSED');
  });

  it('refuses a Gmail automatic forward set up to the old address', async () => {
    const env = envelopeOf('gmail-filter-forward-old-address');
    expect(env.from).toBe('alice+caf_=receipts=mtb3a.com@gmail.com');
    const r = await attribute(read('gmail-filter-forward-old-address.eml'), env, ctx);
    expect(r).toMatchObject({ outcome: 'REFUSED', reason: 'caf_target_mismatch' });
  });

  it('keeps Gmail\'s forwarding confirmation to the new address', async () => {
    const r = await attribute(read('gmail-confirmation-en.eml'), envelopeOf('gmail-confirmation-en'), ctx);
    expect(r).toMatchObject({ outcome: 'GMAIL_CONFIRMATION', sender: 'alice@gmail.com', code: '123456789' });
    const old = await attribute(read('gmail-confirmation-en.eml'), { ...envelopeOf('gmail-confirmation-en'), to: 'receipts@mtb3a.com' }, ctx);
    expect(old).toMatchObject({ outcome: 'REFUSED', reason: 'not_our_address' });
  });
});

describe('MUT-1088 Gmail\'s confirmation, parsed (en, ar, he)', () => {
  it.each([
    ['gmail-confirmation-en.eml', '123456789', 'alice@gmail.com'],
    ['gmail-confirmation-ar.eml', '987654321', 'alice@gmail.com'],
    // An encoded-word Subject and a base64 body; the Hebrew prefix glued to the address is not part of it.
    ['gmail-confirmation-he.eml', '246813579', 'a.lice@gmail.com'],
    // Quoted-printable with a soft break inside the link.
    ['gmail-confirmation-qp.eml', '135792468', 'alice@gmail.com'],
  ])('%s: code, requester and the whole Google link', (name, code, requester) => {
    const c = parseGmailConfirmation(read(name));
    expect(c).toMatchObject({ code, requester });
    expect(c!.url).toMatch(/^https:\/\/mail-settings\.google\.com\/mail\/vf-%5B[A-Za-z0-9_]+%5D-[a-z0-9]+$/);
  });

  it('a link on any other host is no link (the confirmation is dropped)', () => {
    expect(parseGmailConfirmation(read('gmail-confirmation-foreign-link.eml'))).toBeNull();
    for (const bad of [
      'https://mail-settings.google.com.evil.example/mail/vf-x',
      'http://mail-settings.google.com/mail/vf-x',
      'https://user@mail-settings.google.com/mail/vf-x',
      'https://mail-settings.google.com:8443/mail/vf-x',
      'https://mail-settings.google.com/other/vf-x',
      'https://evil.example/mail/vf-x',
    ]) expect(gmailConfirmUrl(bad)).toBeNull();
    expect(gmailConfirmUrl('https://mail.google.com/mail/vf-%5BX%5D-y')).toBe('https://mail.google.com/mail/vf-%5BX%5D-y');
  });
});

describe('helpers', () => {
  it('reads only the first Authentication-Results, and only Cloudflare\'s', () => {
    // The forged "pass" sits below Cloudflare's own "fail": only the first header is read.
    expect(cloudflareVerdict(read('forged-cf-verdict-below.eml'))?.dmarc).toBe('fail');
    expect(cloudflareVerdict(splitMessage('Authentication-Results: mx.evil.example; dmarc=pass\r\nFrom: a@b.c\r\n\r\n'))).toBeNull();
    expect(cloudflareVerdict(read('manual-gmail.eml'))?.dmarc).toBe('pass');
  });

  it('cuts organisational domains under two-level suffixes', () => {
    expect(orgDomain('mail.studio.co.il')).toBe('studio.co.il');
    expect(orgDomain('a.b.gmail.com')).toBe('gmail.com');
    expect(orgDomain('evil.github.io')).toBe('evil.github.io');
  });

  it('reads Gmail\'s forwarder envelope', () => {
    expect(gmailForwarder('alice+caf_=receipts=mtb3a.cloud@gmail.com')).toEqual({ user: 'alice@gmail.com', forwardedTo: 'receipts@mtb3a.cloud', domain: 'gmail.com' });
    expect(gmailForwarder('alice+caf_=receipts=mtb3a.com@gmail.com')).toEqual({ user: 'alice@gmail.com', forwardedTo: 'receipts@mtb3a.com', domain: 'gmail.com' });
    expect(gmailForwarder('alice@gmail.com')).toBeNull();
  });
});

describe('verifiedFrom (MUT-1510: the support desk keys nothing by an unauthenticated From)', () => {
  it('passes an aligned, signed From that is not a receipts sender', async () => {
    const r = await verifiedFrom(read('manual-unverified-sender.eml'), resolver(dns));
    expect(r).toMatchObject({ verified: true });
  });

  it('passes a person\'s own signed mail', async () => {
    const r = await verifiedFrom(read('manual-gmail.eml'), resolver(dns));
    expect(r).toMatchObject({ verified: true, address: 'alice@gmail.com' });
  });

  for (const name of ['forged-from-no-dkim', 'forged-from-bad-dkim', 'forged-from-unaligned-dkim', 'forged-cf-verdict-below', 'two-from-headers']) {
    it(`refuses ${name}`, async () => {
      expect((await verifiedFrom(read(`${name}.eml`), resolver(dns))).verified).toBe(false);
    });
  }

  it('refuses mail with no Cloudflare verdict at all', async () => {
    const r = await verifiedFrom(splitMessage(toBinary(Buffer.from('From: alice@gmail.com\r\nTo: support@mtb3a.cloud\r\n\r\nHi\r\n'))), resolver(dns));
    expect(r).toEqual({ verified: false, reason: 'no_cloudflare_verdict' });
  });
});
