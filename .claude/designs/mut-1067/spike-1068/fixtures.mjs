// MUT-1068 spike: SYNTHETIC fixtures. Real header layouts as documented/observed, but every signature is made here
// with keys generated per run and published through a stubbed DNS. They prove our rules and code paths, not what
// Gmail/Outlook actually emit: the live samples (spike §7) replace them under server/test/fixtures/inbound/.
import crypto from 'node:crypto';
import { splitMessage, canonBody } from './mail.mjs';

const keys = {};
const dnsStub = {
  '_dmarc.gmail.com': 'v=DMARC1; p=none; sp=quarantine', // gmail.com publishes p=none: Cloudflare will NOT reject a forged gmail From
  '_dmarc.outlook.com': 'v=DMARC1; p=none',
  '_dmarc.google.com': 'v=DMARC1; p=reject',
  '_dmarc.shop.example': 'v=DMARC1; p=reject',
  '_dmarc.studio.co.il': 'v=DMARC1; p=quarantine',
};
function key(name, domain, selector) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  keys[name] = { privateKey, domain, selector };
  dnsStub[`${selector}._domainkey.${domain}`] = `v=DKIM1; k=rsa; p=${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`;
}
key('gmail', 'gmail.com', '20230601');
key('google', 'google.com', '20230601');
key('googleArc', 'google.com', 'arc-20160816');
key('outlook', 'outlook.com', 'selector1');
key('msArc', 'microsoft.com', 'arcselector10001');
key('shop', 'shop.example', 's1');
key('studio', 'studio.co.il', 'google');
// the attacker's own key, never published under gmail.com
const evil = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
keys.evilAsGmail = { privateKey: evil.privateKey, domain: 'gmail.com', selector: '20230601' };
export { dnsStub };

const relaxedHeader = (name, value) => `${name.toLowerCase()}:${value.replace(/\r\n/g, '').replace(/[ \t]+/g, ' ').trim()}\r\n`;
function pick(msg, names) {
  const used = new Set(); const out = [];
  for (const n of names) for (let i = msg.headers.length - 1; i >= 0; i--) if (msg.headers[i].key === n && !used.has(i)) { used.add(i); out.push(msg.headers[i]); break; }
  return out;
}
function rsaSign(k, data) { return crypto.sign('sha256', Buffer.from(data, 'binary'), k.privateKey).toString('base64'); }

export function dkimSign(raw, k, headerName = 'DKIM-Signature', extra = '', hNames = ['from', 'to', 'subject', 'date', 'message-id']) {
  const msg = splitMessage(raw);
  const bh = crypto.createHash('sha256').update(canonBody(msg.body, 'relaxed'), 'binary').digest('base64');
  const v = `${headerName === 'DKIM-Signature' ? 'v=1; ' : ''}${extra}a=rsa-sha256; c=relaxed/relaxed; d=${k.domain}; s=${k.selector}; t=1764633600; h=${hNames.join(':')}; bh=${bh}; b=`;
  const data = pick(msg, hNames).map((h) => relaxedHeader(h.name, h.value)).join('') + relaxedHeader(headerName, v).replace(/\r\n$/, '');
  return `${headerName}: ${v}${rsaSign(k, data)}\r\n` + raw.replace(/\r?\n/g, '\r\n');
}

export function arcSeal(raw, k, amsKey, i, aar, cv) {
  const withAms = dkimSign(raw, amsKey, 'ARC-Message-Signature', `i=${i}; `);
  const amsLine = withAms.slice(0, withAms.indexOf('\r\n') + 2);
  const rest = withAms.slice(amsLine.length);
  const aarLine = `ARC-Authentication-Results: i=${i}; ${aar}\r\n`;
  const prev = splitMessage(rest).headers.filter((h) => /^arc-/.test(h.key));
  const set = (n) => ['arc-authentication-results', 'arc-message-signature', 'arc-seal'].map((key) => prev.find((h) => h.key === key && new RegExp(`(^|;)\\s*i\\s*=\\s*${n}\\s*;`).test(h.value)));
  let data = '';
  for (let j = 1; j < i; j++) data += set(j).map((h) => relaxedHeader(h.name, h.value)).join('');
  data += relaxedHeader('ARC-Authentication-Results', aarLine.slice(28, -2)) + relaxedHeader('ARC-Message-Signature', amsLine.slice(23, -2));
  const asV = `i=${i}; a=rsa-sha256; t=1764633600; cv=${cv}; d=${k.domain}; s=${k.selector}; b=`;
  data += relaxedHeader('ARC-Seal', asV).replace(/\r\n$/, '');
  return `ARC-Seal: ${asV}${rsaSign(k, data)}\r\n${amsLine}${aarLine}${rest}`;
}

const cfAR = (s) => `Authentication-Results: mx.cloudflare.net; ${s}\r\n`;
// MUT-1257 (amended): the address is on its own domain mtb3a.cloud (the apex mtb3a.com's mail is Microsoft 365's); OLD_RCPT is only
// for the fixtures that prove mail naming the old address is not ours.
export const RCPT = 'receipts@mtb3a.cloud';
const OLD_RCPT = 'receipts@mtb3a.com';
// Every message is its UTF-8 bytes held as a binary (latin1) string, so a signature covers the bytes written to disk
// (run.mjs writes them with Buffer.from(raw, 'binary')), Hebrew and Arabic headers included.
const utf8Bytes = (s) => Buffer.from(s, 'utf8').toString('binary');
const base = (from, subject, body, extra = '', to = RCPT) =>
  utf8Bytes(`From: ${from}\r\nTo: ${to}\r\nSubject: ${subject}\r\nDate: Tue, 1 Dec 2026 09:00:00 +0200\r\nMessage-ID: <${crypto.randomUUID()}@x>\r\nMIME-Version: 1.0\r\n${extra}Content-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n`);
const shopMail = () => dkimSign(base('Shop <orders@shop.example>', 'Your order #A1234 is confirmed', 'Order A1234\r\nTotal: 129.90 ILS\r\n').replace(`To: ${RCPT}`, 'To: alice@gmail.com'), keys.shop);
const gmailForward = (raw, user, to = RCPT) =>
  arcSeal(`X-Forwarded-To: ${to}\r\nX-Forwarded-For: ${user} ${to}\r\n${raw}`, keys.googleArc, keys.googleArc, 1,
    'mx.google.com; dkim=pass header.i=@shop.example; spf=pass smtp.mailfrom=shop.example; dmarc=pass header.from=shop.example', 'none');
// Gmail's automatic-forward envelope: <user>+caf_=<to-local>=<to-domain>@gmail.com
const CAF = (u, to = RCPT) => `${u}+caf_=${to.replace('@', '=')}@gmail.com`;

export function buildFixtures() {
  const F = [];
  const add = (name, raw, envelope, expect, note) => F.push({ name, raw, envelope: { to: RCPT, ...envelope }, expect, note });

  // ---- manual forwards ----
  add('manual-gmail', cfAR('dkim=pass header.d=gmail.com; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=gmail.com') +
    dkimSign(base('Alice <alice@gmail.com>', 'Fwd: Your order #A1234 is confirmed', '---------- Forwarded message ---------\r\nFrom: Shop <orders@shop.example>\r\nTotal: 129.90 ILS'), keys.gmail),
    { from: 'alice@gmail.com' }, 'FILE MANUAL alice@gmail.com');
  add('manual-outlook-rule-forward', cfAR('dkim=pass header.d=outlook.com; spf=pass smtp.mailfrom=outlook.com; dmarc=pass header.from=outlook.com') +
    dkimSign(base('Bob <bob@outlook.com>', 'FW: Invoice 0042', '________________________________\r\nFrom: Supplier <billing@supplier.example>'), keys.outlook),
    { from: 'bob@outlook.com' }, 'FILE MANUAL bob@outlook.com', 'an Outlook rule set to "Forward" sends a new FW: message From the person');
  add('manual-custom-domain', cfAR('dkim=pass header.d=studio.co.il; spf=pass smtp.mailfrom=studio.co.il; dmarc=pass header.from=studio.co.il') +
    dkimSign(base('Dana <dana@studio.co.il>', 'Fwd: חשבונית', 'Begin forwarded message:'), keys.studio),
    { from: 'dana@studio.co.il' }, 'FILE MANUAL dana@studio.co.il');
  add('manual-gmail-dotted-alias', cfAR('dkim=pass header.d=gmail.com; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=gmail.com') +
    dkimSign(base('Alice <A.lice@gmail.com>', 'Fwd: receipt', 'x'), keys.gmail),
    { from: 'a.lice@gmail.com' }, 'FILE MANUAL alice@gmail.com', 'Gmail ignores dots and case: normalised before the sender match');
  add('replayed-dkim-mail-from-alice', cfAR('dkim=pass header.d=gmail.com; spf=pass smtp.mailfrom=bob.example; dmarc=pass header.from=gmail.com') +
    dkimSign(base('Alice <alice@gmail.com>', 'lunch?', 'see you at 1').replace(`To: ${RCPT}`, 'To: bob@bob.example'), keys.gmail),
    { from: 'bob@bob.example' }, 'DROP', 'Bob re-sends a signed mail Alice once sent him: the signed To must name our address');
  add('manual-unverified-sender', cfAR('dkim=pass header.d=gmail.com; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=gmail.com') +
    dkimSign(base('Carol <carol@gmail.com>', 'Fwd: receipt', 'x'), keys.gmail), { from: 'carol@gmail.com' }, 'DROP');
  add('manual-gmail-old-address', cfAR('dkim=pass header.d=gmail.com; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=gmail.com') +
    dkimSign(base('Alice <alice@gmail.com>', 'Fwd: Your order #A1234 is confirmed', 'Total: 129.90 ILS', '', OLD_RCPT), keys.gmail),
    { from: 'alice@gmail.com' }, 'DROP', 'MUT-1257: the signed To names only the old receipts@mtb3a.com, so it is not addressed to us');

  // ---- forged From ----
  add('forged-from-no-dkim', cfAR('dkim=none; spf=pass smtp.mailfrom=evil.example; dmarc=fail header.from=gmail.com') +
    base('Alice <alice@gmail.com>', 'Fwd: invoice', 'pay this'), { from: 'x@evil.example' }, 'DROP',
    'gmail.com is p=none, so Cloudflare accepts it; our rule needs DMARC pass, not "not rejected"');
  add('forged-from-bad-dkim', cfAR('dkim=fail header.d=gmail.com; spf=pass smtp.mailfrom=evil.example; dmarc=fail header.from=gmail.com') +
    dkimSign(base('Alice <alice@gmail.com>', 'Fwd: invoice', 'pay this'), keys.evilAsGmail), { from: 'x@evil.example' }, 'DROP');
  add('forged-from-unaligned-dkim', cfAR('dkim=pass header.d=shop.example; spf=pass smtp.mailfrom=shop.example; dmarc=fail header.from=gmail.com') +
    dkimSign(base('Alice <alice@gmail.com>', 'Fwd: invoice', 'pay this'), keys.shop), { from: 'x@shop.example' }, 'DROP', 'valid DKIM for another domain is not alignment');
  add('forged-cf-verdict-below', cfAR('dkim=none; spf=fail smtp.mailfrom=evil.example; dmarc=fail header.from=gmail.com') +
    cfAR('dkim=pass header.d=gmail.com; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=gmail.com') +
    base('Alice <alice@gmail.com>', 'Fwd: invoice', 'pay'), { from: 'x@evil.example' }, 'DROP', 'only the first Authentication-Results counts');
  add('two-from-headers', cfAR('dkim=pass header.d=gmail.com; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=gmail.com') +
    dkimSign(base('Carol <carol@gmail.com>', 'x', 'x'), keys.gmail).replace('From: Carol', 'From: Alice <alice@gmail.com>\r\nFrom: Carol'),
    { from: 'carol@gmail.com' }, 'DROP');

  // ---- Gmail auto-forward ----
  add('gmail-filter-forward', cfAR('dkim=pass header.d=shop.example; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=shop.example; arc=pass') +
    gmailForward(shopMail(), 'alice@gmail.com'), { from: CAF('alice') }, 'FILE AUTO alice@gmail.com');
  add('gmail-filter-forward-dotted', cfAR('dkim=pass header.d=shop.example; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=shop.example; arc=pass') +
    gmailForward(shopMail(), 'a.lice@gmail.com'), { from: CAF('a.lice') }, 'FILE AUTO alice@gmail.com');
  add('gmail-filter-forward-old-address', cfAR('dkim=pass header.d=shop.example; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=shop.example; arc=pass') +
    gmailForward(shopMail(), 'alice@gmail.com', OLD_RCPT), { from: CAF('alice', OLD_RCPT) }, 'DROP', 'MUT-1257: a Gmail filter still set up to the old receipts@mtb3a.com is not ours');
  add('gmail-forged-x-forwarded-for', cfAR('dkim=pass header.d=shop.example; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=shop.example; arc=pass') +
    gmailForward(shopMail(), 'alice@gmail.com'), { from: 'mallory@gmail.com' }, 'DROP',
    'Mallory sends through Gmail with a hand-written X-Forwarded-For: identity comes from the envelope, never the header');
  add('gmail-mallory-own-forward', cfAR('dkim=pass header.d=shop.example; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=shop.example; arc=pass') +
    gmailForward(shopMail(), 'alice@gmail.com'), { from: CAF('mallory') }, 'DROP', "Mallory's real Gmail forward attributes to Mallory, who isn't verified");
  add('gmail-caf-from-non-google-ip', cfAR('dkim=pass header.d=shop.example; spf=softfail smtp.mailfrom=gmail.com; dmarc=pass header.from=shop.example; arc=fail') +
    shopMail(), { from: CAF('alice') }, 'DROP', 'a forged +caf_ envelope cannot pass SPF for gmail.com');
  const tampered = gmailForward(shopMail(), 'alice@gmail.com').replace('Total: 129.90 ILS', 'Total: 9129.90 ILS');
  add('gmail-forward-tampered-after-seal', cfAR('dkim=fail header.d=shop.example; spf=pass smtp.mailfrom=gmail.com; dmarc=fail header.from=shop.example; arc=fail') +
    tampered, { from: CAF('alice') }, 'DROP');

  // ---- Outlook redirect ----
  const redirect = arcSeal(`X-MS-Exchange-Inbox-Rules-Loop: bob@outlook.com\r\n${shopMail()}`, keys.msArc, keys.msArc, 1, 'mx.microsoft.com 1; spf=pass smtp.mailfrom=shop.example; dkim=pass header.d=shop.example; dmarc=pass header.from=shop.example', 'none');
  add('outlook-redirect-rule', cfAR('dkim=pass header.d=shop.example; spf=pass smtp.mailfrom=outlook.com; dmarc=pass header.from=shop.example; arc=pass') + redirect,
    { from: 'bounces+SRS=k2Lx3=FU=shop.example=orders@outlook.com' }, 'DROP', 'v1: no forwarder identity we can trust');

  // ---- Gmail forwarding confirmation (MUT-1088) ----
  const confBody = (u) => `${u} has requested to automatically forward mail to your email\r\naddress ${RCPT}.\r\nConfirmation code: 123456789\r\n\r\nTo allow ${u} to automatically forward mail to your address,\r\nplease click the link below to confirm the request:\r\n\r\nhttps://mail-settings.google.com/mail/vf-%5BANGjdJ_EXAMPLE%5D-abc123\r\n`;
  const conf = (u, k) => dkimSign(base('Gmail Team <forwarding-noreply@google.com>', `(#123456789) Gmail Forwarding Confirmation - Receive Mail from ${u}`, confBody(u)), k);
  add('gmail-confirmation-en', cfAR('dkim=pass header.d=google.com; spf=pass smtp.mailfrom=google.com; dmarc=pass header.from=google.com') + conf('alice@gmail.com', keys.google),
    { from: '3abc@google.com' }, 'GMAIL_CONFIRMATION alice@gmail.com');
  add('gmail-confirmation-ar', cfAR('dkim=pass header.d=google.com; spf=pass smtp.mailfrom=google.com; dmarc=pass header.from=google.com') +
    dkimSign(base('Gmail Team <forwarding-noreply@google.com>', '(#987654321) تأكيد إعادة التوجيه في Gmail - تلقي البريد من alice@gmail.com', 'رمز التأكيد: 987654321\r\nhttps://mail-settings.google.com/mail/vf-%5BX%5D-y'), keys.google),
    { from: '3abc@google.com' }, 'GMAIL_CONFIRMATION alice@gmail.com', 'subject wording is a guess; the parser keys on (#code), the trailing address and the vf- link only');
  add('gmail-confirmation-unknown', cfAR('dkim=pass header.d=google.com; spf=pass smtp.mailfrom=google.com; dmarc=pass header.from=google.com') + conf('stranger@gmail.com', keys.google),
    { from: '3abc@google.com' }, 'DROP');
  add('gmail-confirmation-forged', cfAR('dkim=none; spf=pass smtp.mailfrom=evil.example; dmarc=fail header.from=google.com') +
    base('Gmail Team <forwarding-noreply@google.com>', '(#123456789) Gmail Forwarding Confirmation - Receive Mail from alice@gmail.com', confBody('alice@gmail.com').replace('mail-settings.google.com', 'mail-settings.google.com.evil.example')),
    { from: 'x@evil.example' }, 'DROP', 'google.com is p=reject, so Cloudflare would already refuse it at SMTP');
  return F;
}

// 25 MiB-class message: one base64 PDF-sized attachment, for the cost measurement
export function bigMessage(bytes) {
  const b64 = crypto.randomBytes(bytes).toString('base64').replace(/.{76}/g, '$&\r\n');
  const raw = `From: Alice <alice@gmail.com>\r\nTo: ${RCPT}\r\nSubject: Fwd: big\r\nDate: Tue, 1 Dec 2026 09:00:00 +0200\r\nMessage-ID: <big@x>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nsee attached\r\n--b\r\nContent-Type: application/pdf; name=a.pdf\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64}\r\n--b--\r\n`;
  return cfAR('dkim=pass header.d=gmail.com; spf=pass smtp.mailfrom=gmail.com; dmarc=pass header.from=gmail.com') + dkimSign(raw, keys.gmail);
}
