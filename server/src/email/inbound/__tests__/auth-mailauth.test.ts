import { generateKeyPairSync } from 'node:crypto';
import { dkimSign } from 'mailauth';
import { describe, expect, it } from 'vitest';
import { orgDomain, verifyDkim, type ResolveTxt } from '../auth.js';
import { splitMessage, toBinary } from '../mime.js';

/** MUT-1129: the policy on top of mailauth (rsa-sha1, weak keys, l=, the signature cap) and the full Public Suffix List. */

const rsa = (bits: number) => generateKeyPairSync('rsa', { modulusLength: bits, publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const strong = rsa(2048);
const weak = rsa(512);

const body = 'Hello\r\nTotal 40.00\r\n';
const mail = `From: Alice <alice@shop.example>\r\nTo: receipts@inbox.mtb3a.com\r\nSubject: receipt\r\nDate: Tue, 1 Dec 2026 09:00:00 +0200\r\nMessage-ID: <m1@x>\r\n\r\n${body}`;

const keyRecord = (der: Buffer) => `v=DKIM1; k=rsa; p=${der.toString('base64')}`;
const dnsFor = (selector: string, der: Buffer): ResolveTxt => async (name) => {
  if (name === `${selector}._domainkey.shop.example`) return [[keyRecord(der)]];
  throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
};

async function signed(opts: { selector: string; privateKey: string; algorithm?: string; maxBodyLength?: number }): Promise<string> {
  const r = await dkimSign(mail, {
    signatureData: [{ signingDomain: 'shop.example', selector: opts.selector, privateKey: opts.privateKey, ...(opts.algorithm ? { algorithm: opts.algorithm } : {}), ...(opts.maxBodyLength ? { maxBodyLength: opts.maxBodyLength } : {}) }],
  });
  return `${r.signatures}${mail}`;
}
const read = (raw: string) => splitMessage(toBinary(Buffer.from(raw, 'utf8')));

describe('DKIM policy on mailauth', () => {
  it('passes a plain rsa-sha256 signature', async () => {
    const msg = read(await signed({ selector: 'a', privateKey: strong.privateKey }));
    const [r] = await verifyDkim(msg, dnsFor('a', strong.publicKey));
    expect(r).toMatchObject({ result: 'pass', d: 'shop.example', s: 'a' });
    expect(r!.h).toContain('from');
  });

  it('refuses rsa-sha1', async () => {
    const msg = read(await signed({ selector: 'a', privateKey: strong.privateKey, algorithm: 'rsa-sha1' }));
    expect((await verifyDkim(msg, dnsFor('a', strong.publicKey)))[0]!.result).not.toBe('pass');
  });

  it('refuses a key under 1024 bits', async () => {
    const msg = read(await signed({ selector: 'w', privateKey: weak.privateKey }));
    expect((await verifyDkim(msg, dnsFor('w', weak.publicKey)))[0]!.result).not.toBe('pass');
  });

  it('refuses l= (a body that can be appended to)', async () => {
    const msg = read(await signed({ selector: 'a', privateKey: strong.privateKey, maxBodyLength: 5 }));
    const [r] = await verifyDkim(msg, dnsFor('a', strong.publicKey));
    expect(r!.result).toBe('neutral');
    expect(r!.reason).toBe('l= refused');
  });

  it('fails a changed body and a missing key', async () => {
    const raw = await signed({ selector: 'a', privateKey: strong.privateKey });
    const tampered = read(raw.replace('40.00', '4000.00'));
    expect((await verifyDkim(tampered, dnsFor('a', strong.publicKey)))[0]!.result).toBe('fail');
    expect((await verifyDkim(read(raw), dnsFor('zz', strong.publicKey)))[0]!.result).not.toBe('pass');
  });

  it('checks at most 8 signatures', async () => {
    const sigs = Array.from({ length: 10 }, () => '').map(() => 'DKIM-Signature: v=1; a=rsa-sha256; d=shop.example; s=a; h=from; bh=AAAA; b=AAAA\r\n').join('');
    expect((await verifyDkim(read(sigs + mail), dnsFor('a', strong.publicKey))).length).toBeLessThanOrEqual(8);
  });
});

describe('organizational domain from the full Public Suffix List', () => {
  it.each([
    ['mail.studio.co.il', 'studio.co.il'],
    ['a.b.gmail.com', 'gmail.com'],
    ['evil.github.io', 'evil.github.io'],
    ['x.evil.github.io', 'evil.github.io'],
    ['shop.example.com.ng', 'example.com.ng'],
    ['mail.acme.co.kr', 'acme.co.kr'],
    ['a.b.org.nz', 'b.org.nz'],
    ['news.acme.com.tw', 'acme.com.tw'],
    ['Mail.Acme.CO.UK.', 'acme.co.uk'],
  ])('%s -> %s', (domain, org) => {
    expect(orgDomain(domain)).toBe(org);
  });
});
