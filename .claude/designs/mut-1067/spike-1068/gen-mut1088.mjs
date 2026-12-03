// MUT-1088: three more SYNTHETIC Gmail confirmation fixtures (he with an encoded-word Subject and a base64 body, en
// quoted-printable with a soft break inside the link, and a Google-signed one whose link is not on a Google host).
// Signed with a new google.com key under its own selector, appended to dns.json.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
const [spikeDir, outDir] = process.argv.slice(2);
const { dkimSign } = await import(path.join(spikeDir, 'fixtures.mjs'));
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const k = { privateKey, domain: 'google.com', selector: 'mut1088' };
const dnsPath = path.join(outDir, 'dns.json');
const dns = JSON.parse(fs.readFileSync(dnsPath, 'utf8'));
dns['mut1088._domainkey.google.com'] = `v=DKIM1; k=rsa; p=${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`;
fs.writeFileSync(dnsPath, JSON.stringify(dns, null, 2) + '\n');
const cfAR = 'Authentication-Results: mx.cloudflare.net; dkim=pass header.d=google.com; spf=pass smtp.mailfrom=google.com; dmarc=pass header.from=google.com\r\n';
const msg = (subject, cte, body) =>
  `From: Gmail Team <forwarding-noreply@google.com>\r\nTo: receipts@mtb3a.com\r\nSubject: ${subject}\r\nDate: Tue, 1 Dec 2026 09:00:00 +0200\r\nMessage-ID: <${crypto.randomUUID()}@x>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: ${cte}\r\n\r\n${body}\r\n`;
const b64lines = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n');
const write = (name, raw, envelope, expect, note) => {
  fs.writeFileSync(path.join(outDir, `${name}.eml`), Buffer.from(raw, 'binary'));
  fs.writeFileSync(path.join(outDir, `${name}.envelope.json`), JSON.stringify({ to: 'receipts@mtb3a.com', from: envelope, expect, ...(note ? { note } : {}) }, null, 2) + '\n');
};
// he: Gmail encodes a non-ASCII Subject as an RFC 2047 word and the body in base64; the requester follows a Hebrew prefix.
const heSubject = '(#246813579) אישור העברה ב-Gmail - קבלת דואר מ-a.lice@gmail.com';
const heBody = `a.lice@gmail.com ביקש/ה להעביר דואר באופן אוטומטי לכתובת receipts@mtb3a.com.\nקוד אישור: 246813579\n\nכדי לאשר את הבקשה, יש ללחוץ על הקישור:\nhttps://mail-settings.google.com/mail/vf-%5BANGjdJ_HE%5D-he246813579\n`;
write('gmail-confirmation-he', cfAR + dkimSign(msg(`=?UTF-8?B?${Buffer.from(heSubject, 'utf8').toString('base64')}?=`, 'base64', b64lines(heBody)), k), '3abc@google.com', 'GMAIL_CONFIRMATION alice@gmail.com',
  'encoded-word Subject, base64 body, a Hebrew prefix glued to the requester; the dotted Gmail address is the verified alice@gmail.com');
// en, quoted-printable: the soft line break falls inside the link.
const qp = `alice@gmail.com has requested to automatically forward mail to your email=\r\naddress receipts@mtb3a.com.\r\nConfirmation code: 135792468\r\n\r\nhttps://mail-settings.google.com/mail/vf-%5BANGjdJ_QP_EXAMPLE_LONG_TOKEN_0123456789=\r\nabcdef%5D-qp135792468\r\n`;
write('gmail-confirmation-qp', cfAR + dkimSign(msg('(#135792468) Gmail Forwarding Confirmation - Receive Mail from alice@gmail.com', 'quoted-printable', qp), k), '3abc@google.com', 'GMAIL_CONFIRMATION alice@gmail.com', 'quoted-printable body with a soft break inside the link');
// Google-signed, but the link is on another host: dropped, never stored.
write('gmail-confirmation-foreign-link', cfAR + dkimSign(msg('(#123456780) Gmail Forwarding Confirmation - Receive Mail from alice@gmail.com', '7bit', 'Confirmation code: 123456780\r\nhttps://mail-settings.google.com.evil.example/mail/vf-%5BX%5D-y\r\nhttps://evil.example/mail/vf-%5BX%5D-z\r\n'), k), '3abc@google.com', 'DROP', 'a confirmation link must be on mail-settings.google.com or mail.google.com');
console.log('ok');
