import { generateKeyPairSync } from 'node:crypto';
import { dkimSign } from 'mailauth';
import { describe, expect, it } from 'vitest';
import { senderEmailKey } from '../../../receipt-email/senders.js';
import { attribute } from '../attribute.js';
import type { ResolveTxt } from '../auth.js';
import { splitMessage, toBinary } from '../mime.js';

/** Exchange Online signs From, Subject, Date and Message-ID but not To or Cc (2026-12-21): a manual forward still files, and the log says so. */

const key = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const resolveTxt: ResolveTxt = async (name) => {
  if (name === 'selector1._domainkey.firm.example') return [[`v=DKIM1; k=rsa; p=${key.publicKey.toString('base64')}`]];
  if (name === '_dmarc.firm.example') return [['v=DMARC1; p=reject']];
  throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
};
const liveSender = async (k: string) => (k === senderEmailKey('basel@firm.example') ? 'basel' : null);
const ctx = { resolveTxt, liveSender, autoForward: true, now: new Date('2026-12-01T12:00:00+02:00') };
const envelope = { from: 'basel@firm.example', to: 'receipts@mtb3a.cloud' };

/** `prepended` is added above the signed headers after signing, as a re-sender would. */
async function forward(to: string, headerFields: string, { sign = true, prepended = '', spf = 'pass smtp.mailfrom=firm.example' } = {}): Promise<ReturnType<typeof splitMessage>> {
  const mail = `From: Basel <basel@firm.example>\r\nTo: ${to}\r\nSubject: Fwd: receipt\r\nDate: Tue, 1 Dec 2026 09:00:00 +0200\r\nMessage-ID: <m1@x>\r\n\r\nHello\r\n`;
  const r = await dkimSign(mail, { signatureData: [{ signingDomain: 'firm.example', selector: 'selector1', privateKey: key.privateKey, headerList: headerFields.split(':') }] });
  const cf = `Authentication-Results: mx.cloudflare.net; dkim=pass header.d=firm.example; spf=${spf}; dmarc=pass header.from=firm.example\r\n`;
  return splitMessage(toBinary(Buffer.from(`${cf}${sign ? r.signatures : ''}${prepended}${mail}`, 'utf8')));
}

describe('manual forward from a provider that does not sign To', () => {
  it('files, marked to_unsigned, with the signed header names', async () => {
    const r = await attribute(await forward('receipts@mtb3a.cloud', 'from:subject:date:message-id'), envelope, ctx);
    expect(r).toMatchObject({ outcome: 'FILE', mode: 'MANUAL', toUnsigned: true, signed: ['date', 'from', 'message-id', 'subject'] });
  });

  it('files without the mark when the signature covers To', async () => {
    const r = await attribute(await forward('receipts@mtb3a.cloud', 'from:to:subject:date:message-id'), envelope, ctx);
    expect(r).toMatchObject({ outcome: 'FILE', mode: 'MANUAL' });
    expect((r as { toUnsigned?: boolean }).toUnsigned).toBeUndefined();
  });

  it('does not file a mail no aligned signature covers, even when DMARC passes on SPF', async () => {
    const r = await attribute(await forward('receipts@mtb3a.cloud', 'from:subject:date:message-id', { sign: false }), envelope, ctx);
    expect(r).toMatchObject({ outcome: 'NOT_ADDRESSED', reason: 'no_signature', signed: [] });
  });

  it('does not file a re-sent signed mail with a To added above the signed one', async () => {
    const msg = await forward('client@other.example', 'from:to:subject:date:message-id', { prepended: 'To: receipts@mtb3a.cloud\r\n' });
    const r = await attribute(msg, envelope, ctx);
    expect(r).toMatchObject({ outcome: 'NOT_ADDRESSED', reason: 'not_named' });
  });

  it('does not file a signed mail whose body was changed', async () => {
    const msg = await forward('receipts@mtb3a.cloud', 'from:subject:date:message-id');
    const r = await attribute({ ...msg, body: `${msg.body}changed\r\n` }, envelope, { ...ctx, resolveTxt });
    expect(r).toMatchObject({ outcome: 'NOT_ADDRESSED', reason: 'no_signature' });
  });

  it('does not file when To names someone else (a Bcc), and says why', async () => {
    const r = await attribute(await forward('client@other.example', 'from:subject:date:message-id'), envelope, ctx);
    expect(r).toMatchObject({ outcome: 'NOT_ADDRESSED', reason: 'not_named', signed: ['date', 'from', 'message-id', 'subject'] });
  });

  const unsigned = 'from:subject:date:message-id';

  it.each(['pass smtp.mailfrom=attacker.example', 'fail smtp.mailfrom=firm.example', 'none'])('does not file a re-sent mail that did not leave the sender\'s provider (spf=%s)', async (spf) => {
    const r = await attribute(await forward('receipts@mtb3a.cloud', unsigned, { spf }), envelope, ctx);
    expect(r).toMatchObject({ outcome: 'NOT_ADDRESSED', reason: 'spf_not_aligned' });
  });

  // Cloudflare's real header (2026-12-24): the HELO name's SPF first, then the envelope sender's.
  const HELO = 'none (mx.cloudflare.net: no SPF records found for postmaster@eur05.outbound.protection.outlook.com) smtp.helo=eur05.outbound.protection.outlook.com; spf=';
  const permitted = (address: string) => `${HELO}pass (mx.cloudflare.net: domain of ${address} designates 2a01:111:f403::1 as permitted sender) smtp.mailfrom=${address}`;

  it("files when the server name's SPF result comes before the sender's", async () => {
    const r = await attribute(await forward('receipts@mtb3a.cloud', unsigned, { spf: permitted('basel@firm.example') }), envelope, ctx);
    expect(r).toMatchObject({ outcome: 'FILE', mode: 'MANUAL', toUnsigned: true });
  });

  it.each([
    ['the sender is on another domain', permitted('x@attacker.example')],
    ['only the server name passes', 'pass smtp.helo=firm.example'],
    ['a comment claims a pass', `${HELO}fail (domain of a; spf=pass smtp.mailfrom=firm.example; does not designate) smtp.mailfrom=x@attacker.example`],
    ['two results claim a sender', 'pass smtp.mailfrom=firm.example; spf=fail smtp.mailfrom=x@attacker.example'],
    ['a quoted local part names the domain', 'pass smtp.mailfrom="a@firm.example; spf=pass smtp.mailfrom=firm.example"@attacker.example'],
    ['one result names two senders', 'pass smtp.mailfrom=x@attacker.example smtp.mailfrom=firm.example'],
  ])('does not file when %s', async (_why, spf) => {
    const r = await attribute(await forward('receipts@mtb3a.cloud', unsigned, { spf }), envelope, ctx);
    expect(r).toMatchObject({ outcome: 'NOT_ADDRESSED', reason: 'spf_not_aligned' });
  });

  it('does not file when a comment left open hides the real sender', async () => {
    const spf = 'pass (domain of x) smtp.mailfrom=firm.example ((@attacker.example is permitted) smtp.mailfrom=x@attacker.example';
    const r = await attribute(await forward('receipts@mtb3a.cloud', unsigned, { spf }), envelope, ctx);
    expect(r.outcome).not.toBe('FILE');
  });

  it.each(['2027-01-01T09:00:00+02:00', '2026-11-29T09:00:00+02:00'])('does not file when the signed Date is too old or too far ahead (now %s)', async (now) => {
    const r = await attribute(await forward('receipts@mtb3a.cloud', unsigned), envelope, { ...ctx, now: new Date(now) });
    expect(r).toMatchObject({ outcome: 'NOT_ADDRESSED', reason: 'stale' });
  });

  it('files a forward delivered 29 days after it was sent', async () => {
    const r = await attribute(await forward('receipts@mtb3a.cloud', unsigned), envelope, { ...ctx, now: new Date('2026-12-30T09:00:00+02:00') });
    expect(r).toMatchObject({ outcome: 'FILE' });
  });

  it('does not file when the Date is not signed', async () => {
    const r = await attribute(await forward('receipts@mtb3a.cloud', 'from:subject:message-id'), envelope, ctx);
    expect(r).toMatchObject({ outcome: 'NOT_ADDRESSED', reason: 'stale' });
  });

  it('asks neither where the signature covers To', async () => {
    const msg = await forward('receipts@mtb3a.cloud', 'from:to:subject:date:message-id', { spf: 'none' });
    expect(await attribute(msg, envelope, { ...ctx, now: new Date('2027-01-01T00:00:00Z') })).toMatchObject({ outcome: 'FILE' });
  });
});
