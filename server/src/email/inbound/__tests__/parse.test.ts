import { describe, expect, it } from 'vitest';
import { checkEnvelope, envelopeFromHeaders, INBOUND_HEADERS, messageIdHashOf, signEnvelope } from '../envelope.js';
import { decodeWords, headerText, parseHeaderValue, parseMime, splitMessage, toBinary } from '../mime.js';
import { receivedLine } from '../outcomes.js';
import { MAX_RECEIPTS_PER_EMAIL, safeFilename, sniffReceiptMime, splitReceipts } from '../split.js';
import { arrivalSubject, parseLooseDate, readForwardBlock, stripForwardPrefix, unwrapOriginal } from '../unwrap.js';

/** MUT-1073: the MIME reader, the split, the forward-block reader and the Worker envelope, on hand-built mail. */

const PDF = (n: number) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(n, 0x41)]);
const PNG = (n: number) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(n, 0x01)]);
const JPG = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 0x02)]);
const b64 = (b: Buffer) => b.toString('base64').replace(/(.{76})/g, '$1\r\n');

interface Att {
  type: string;
  name?: string;
  bytes: Buffer;
  disposition?: 'attachment' | 'inline';
  cid?: string;
  rawNameParam?: string;
}

function mail(opts: { subject?: string; text?: string; html?: string; atts?: Att[]; extraHeaders?: string } = {}): string {
  const B = 'b0undary';
  const parts: string[] = [];
  parts.push(`Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${opts.text ?? 'hi'}`);
  if (opts.html) parts.push(`Content-Type: text/html; charset=utf-8\r\n\r\n${opts.html}`);
  for (const a of opts.atts ?? []) {
    const nameParam = a.rawNameParam ?? (a.name ? `; filename="${a.name}"` : '');
    parts.push(
      `Content-Type: ${a.type}${a.name ? `; name="${a.name}"` : ''}\r\nContent-Transfer-Encoding: base64\r\n` +
        `Content-Disposition: ${a.disposition ?? 'attachment'}${nameParam}\r\n${a.cid ? `Content-ID: <${a.cid}>\r\n` : ''}\r\n${b64(a.bytes)}`,
    );
  }
  const body = parts.map((p) => `--${B}\r\n${p}\r\n`).join('') + `--${B}--\r\n`;
  const subject = opts.subject ?? 'Fwd: Your receipt';
  return toBinary(
    Buffer.from(
      `From: Alice <alice@gmail.com>\r\nTo: receipts@mtb3a.cloud\r\nSubject: ${subject}\r\nDate: Tue, 1 Dec 2026 09:00:00 +0200\r\nMessage-ID: <m1@x>\r\n${opts.extraHeaders ?? ''}MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${B}"\r\n\r\n${body}`,
      'utf8',
    ),
  );
}

const split = (raw: string) => splitReceipts(parseMime(splitMessage(raw)));

describe('mime', () => {
  it('decodes RFC 2047 words, Arabic and Hebrew included', () => {
    expect(decodeWords('=?UTF-8?B?2YHYp9iq2YjYsdip?=')).toBe('فاتورة');
    expect(decodeWords('=?utf-8?Q?=D7=97=D7=A9=D7=91=D7=95=D7=A0=D7=99=D7=AA?= 12')).toBe('חשבונית 12');
  });

  it('reads RFC 2231 continued, charset-tagged parameters', () => {
    const v = parseHeaderValue("attachment; filename*0*=utf-8''%D9%81%D8%A7%D8%AA; filename*1*=%D9%88%D8%B1%D8%A9.pdf");
    expect(v.value).toBe('attachment');
    expect(v.params.filename).toBe('فاتورة.pdf');
  });

  it('decodes a raw UTF-8 subject', () => {
    expect(headerText(splitMessage(mail({ subject: 'Fwd: חשבונית' })), 'subject')).toBe('Fwd: חשבונית');
  });
});

describe('split', () => {
  it('files a PDF and a photo; skips a signature logo and a calendar file', () => {
    const r = split(
      mail({
        html: '<p>hi</p><img src="cid:logo1">',
        atts: [
          { type: 'application/pdf', name: 'invoice.pdf', bytes: PDF(30_000) },
          { type: 'image/jpeg', name: 'photo.jpg', bytes: JPG(250_000) },
          { type: 'image/png', name: 'logo.png', bytes: PNG(9_000), disposition: 'inline', cid: 'logo1' },
          { type: 'text/calendar', name: 'invite.ics', bytes: Buffer.from('BEGIN:VCALENDAR') },
        ],
      }),
    );
    expect(r.receipts.map((x) => x.filename)).toEqual(['invoice.pdf', 'photo.jpg']);
    expect(r.ignored).toBe(2);
    expect(r.attachments).toBe(4);
    expect(r.receipts[0]!.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('skips an inline image the body shows under 100 KB, keeps a big pasted one', () => {
    const r = split(
      mail({
        html: '<img src="cid:a"><img src="cid:b">',
        atts: [
          { type: 'image/png', bytes: PNG(60_000), disposition: 'inline', cid: 'a' },
          { type: 'image/png', bytes: PNG(300_000), disposition: 'inline', cid: 'b' },
        ],
      }),
    );
    expect(r.receipts).toHaveLength(1);
    expect(r.receipts[0]!.bytes.length).toBe(300_008);
  });

  it('2026-12-06: a big signature image the body shows by cid is not a receipt when a real attachment is there', () => {
    const r = split(
      mail({
        html: '<p>see attached</p><img src="cid:sig">',
        atts: [
          { type: 'image/jpeg', name: 'image1796507909406', bytes: JPG(129_000), disposition: 'inline', cid: 'sig' },
          { type: 'application/pdf', name: 'attachment.pdf', bytes: PDF(166_000), disposition: 'attachment' },
        ],
      }),
    );
    expect(r.receipts.map((x) => x.filename)).toEqual(['attachment.pdf']);
    expect(r.ignored).toBe(1);
  });

  it('2026-12-06: a big signature image under a body with real text is decoration, so the body is the receipt', () => {
    const text = 'Thank you for your order. '.repeat(20);
    const r = split(
      mail({
        text,
        html: `<p>${text}</p><img src="cid:sig">`,
        atts: [{ type: 'image/jpeg', name: 'image1796507890791', bytes: JPG(129_000), disposition: 'inline', cid: 'sig' }],
      }),
    );
    expect(r.receipts).toEqual([]);
    expect(r.ignored).toBe(1);
  });

  it('2026-12-06: a pasted receipt photo under a short note is still a receipt, however big the inline image', () => {
    const r = split(mail({ text: 'please file', html: '<p>please file</p><img src="cid:p">', atts: [{ type: 'image/jpeg', bytes: JPG(129_000), disposition: 'inline', cid: 'p' }] }));
    expect(r.receipts).toHaveLength(1);
  });

  it('2026-12-06: an image attached as a file (not shown by cid) stays a receipt beside a long body', () => {
    const text = 'Thank you for your order. '.repeat(20);
    const r = split(mail({ text, atts: [{ type: 'image/jpeg', name: 'receipt.jpg', bytes: JPG(129_000), disposition: 'attachment' }] }));
    expect(r.receipts.map((x) => x.filename)).toEqual(['receipt.jpg']);
  });

  it('goes by the bytes, not the declared type', () => {
    const r = split(mail({ atts: [{ type: 'application/octet-stream', name: 'scan', bytes: PDF(5_000) }, { type: 'application/pdf', name: 'fake.pdf', bytes: Buffer.alloc(5_000, 0x41) }] }));
    expect(r.receipts.map((x) => [x.filename, x.mimeType])).toEqual([['scan.pdf', 'application/pdf']]);
    expect(r.ignored).toBe(1);
  });

  it('counts over 10 MB as too large, and files at most 10', () => {
    const atts: Att[] = [{ type: 'application/pdf', name: 'big.pdf', bytes: PDF(10 * 1024 * 1024 + 1) }];
    for (let i = 0; i < 12; i++) atts.push({ type: 'application/pdf', name: `r${i}.pdf`, bytes: PDF(3_000 + i) });
    const r = split(mail({ atts }));
    expect(r.tooLarge).toBe(1);
    expect(r.receipts).toHaveLength(MAX_RECEIPTS_PER_EMAIL);
    expect(r.ignored).toBe(2);
  });

  it('files the same bytes once', () => {
    const pdf = PDF(4_000);
    const r = split(mail({ atts: [{ type: 'application/pdf', name: 'a.pdf', bytes: pdf }, { type: 'application/pdf', name: 'b.pdf', bytes: pdf }] }));
    expect(r.receipts).toHaveLength(1);
  });

  it('reads a receipt inside a forwarded-as-attachment message', () => {
    const inner = Buffer.from(mail({ subject: 'Order 42', atts: [{ type: 'application/pdf', name: 'order.pdf', bytes: PDF(4_000) }] }), 'latin1');
    const raw = mail({ atts: [] }).replace('--b0undary--', `--b0undary\r\nContent-Type: message/rfc822\r\nContent-Disposition: attachment\r\n\r\n${inner.toString('latin1')}\r\n--b0undary--`);
    const msg = splitMessage(raw);
    const root = parseMime(msg);
    expect(splitReceipts(root).receipts.map((r) => r.filename)).toEqual(['order.pdf']);
    expect(unwrapOriginal(msg, root).subject).toBe('Order 42');
  });

  it('sniffs and names safely', () => {
    expect(sniffReceiptMime(Buffer.from('GIF89a'))).toBeNull();
    expect(safeFilename('../../etc/passwd', 'application/pdf', 0)).toBe('passwd.pdf');
    expect(safeFilename(null, 'image/png', 2)).toBe('receipt-3.png');
  });
});

describe('unwrap', () => {
  it('reads Gmail\'s English forward block', () => {
    const block = readForwardBlock('Hi\n\n---------- Forwarded message ---------\nFrom: Shop <orders@shop.example>\nDate: Mon, Nov 30, 2026 at 10:12 AM\nSubject: Your order #123\nTo: <alice@gmail.com>\n\nThanks');
    expect(block).toEqual({ from: 'Shop <orders@shop.example>', date: 'Mon, Nov 30, 2026 at 10:12 AM', subject: 'Your order #123' });
    expect(parseLooseDate(block!.date!)?.getUTCDate()).toBe(30);
  });

  it('reads the Arabic and Hebrew labels', () => {
    expect(readForwardBlock('---------- الرسالة المُعاد توجيهها ---------\nمن: متجر <a@shop.example>\nالتاريخ: 2026-11-30\nالموضوع: طلبك\n')?.subject).toBe('طلبك');
    expect(readForwardBlock('---------- הודעה שהועברה ---------\nמאת: חנות <a@shop.example>\nתאריך: 2026-11-30\nנושא: ההזמנה שלך\n')?.subject).toBe('ההזמנה שלך');
  });

  it('reads Apple Mail and Outlook blocks', () => {
    expect(readForwardBlock('Begin forwarded message:\n\nFrom: Shop <a@shop.example>\nSubject: Receipt\nDate: November 30, 2026 at 10:12:00 GMT+2\n')?.subject).toBe('Receipt');
    const outlook = readForwardBlock('________________________________\nFrom: Shop <a@shop.example>\nSent: Monday, November 30, 2026 10:12 AM\nTo: Bob\nSubject: Invoice 7\n');
    expect(outlook?.subject).toBe('Invoice 7');
    expect(parseLooseDate('November 30, 2026 at 10:12:00 GMT+2')?.toISOString()).toBe('2026-11-30T08:12:00.000Z');
  });

  it('falls back to the forward\'s own subject and date', () => {
    const msg = splitMessage(mail({ subject: 'Fwd: FW: Receipt', text: 'no block here' }));
    const o = unwrapOriginal(msg, parseMime(msg));
    expect(o.subject).toBe('Receipt');
    expect(o.date?.toISOString()).toBe('2026-12-01T07:00:00.000Z');
    expect(stripForwardPrefix('إعادة توجيه: فاتورة')).toBe('فاتورة');
  });

  it('truncates the arrivals subject to 80', () => {
    expect([...arrivalSubject('x'.repeat(200))!].length).toBe(80);
    expect(arrivalSubject('  ')).toBeNull();
  });
});

describe('Worker envelope', () => {
  const secret = 's3cret';
  const now = 1_764_633_600_000;
  const env = { ts: String(now), from: 'alice@gmail.com', to: 'receipts@mtb3a.cloud', size: '1234', messageIdHash: messageIdHashOf('<m1@x>') };
  const sig = signEnvelope(secret, env);

  it('accepts a good one and refuses every change', () => {
    expect(checkEnvelope(secret, env, sig, now, 1234)).toBe('ok');
    expect(checkEnvelope(secret, { ...env, from: 'mallory@gmail.com' }, sig, now)).toBe('bad-signature');
    expect(checkEnvelope('other', env, sig, now)).toBe('bad-signature');
    expect(checkEnvelope(secret, env, sig, now + 6 * 60_000)).toBe('stale');
    expect(checkEnvelope(secret, env, sig, now, 999)).toBe('size-mismatch');
  });

  it('reads the headers, refusing malformed ones', () => {
    const h: Record<string, string> = {
      [INBOUND_HEADERS.ts]: env.ts,
      [INBOUND_HEADERS.from]: env.from,
      [INBOUND_HEADERS.to]: env.to,
      [INBOUND_HEADERS.size]: env.size,
      [INBOUND_HEADERS.messageIdHash]: env.messageIdHash,
      [INBOUND_HEADERS.signature]: sig,
    };
    expect(envelopeFromHeaders((n) => h[n])?.envelope).toEqual(env);
    expect(envelopeFromHeaders((n) => (n === INBOUND_HEADERS.size ? '12a' : h[n]))).toBeNull();
    expect(envelopeFromHeaders((n) => (n === INBOUND_HEADERS.signature ? undefined : h[n]))).toBeNull();
  });
});

describe('the outcome line', () => {
  it('carries codes and counts only', () => {
    expect(receivedLine('OVER_CAP', { mode: 'MANUAL', attachments: 3, receipts: 2 })).toEqual({ event: 'receipt_email_received', outcome: 'over_cap', mode: 'manual', attachments: 3, receipts: 2 });
  });
});
