import { describe, expect, it, vi } from 'vitest';
import { htmlAttachmentText } from '../html-attachment.js';
import { parseMime, splitMessage, toBinary } from '../mime.js';
import { documentsOf } from '../pipeline.js';
import { MAX_RECEIPTS_PER_EMAIL, splitReceipts } from '../split.js';

/** Government receipts arrive as .htm / .html attachments (2026-12-24): each becomes a text PDF in To review. */

const RECEIPT = '<html><head><title>x</title><style>td{color:red}</style></head><body><script>alert(1)</script><h1>אישור תשלום</h1><table><tr>\r\n<td>סכום</td>\r\n<td>1,250.00</td></tr><tr><td>תאריך</td><td>24/12/2026</td></tr></table><img src="https://tracker.example/p.png"></body></html>';

interface Att {
  name: string;
  type?: string;
  bytes: Buffer;
}
const root = (atts: Att[], text = '') =>
  parseMime(
    splitMessage(
      toBinary(
        Buffer.from(
          `From: a@firm.example\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\n${text}\r\n` +
            atts.map((a) => `--b\r\nContent-Type: ${a.type ?? 'text/html'}; name="${a.name}"\r\nContent-Disposition: attachment; filename="${a.name}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${a.bytes.toString('base64')}\r\n`).join('') +
            '--b--\r\n',
        ),
      ),
    ),
  );
const html = (s = RECEIPT) => Buffer.from(s, 'utf8');
const original = { subject: 'Fwd: receipt', from: null, date: null } as unknown as Parameters<typeof documentsOf>[2];

async function filed(atts: Att[], text = '') {
  const rendered: { title: string | null; text: string }[] = [];
  const renderBody = async (title: string | null, t: string) => {
    rendered.push({ title, text: t });
    return Buffer.from(`%PDF-${Math.random()}`);
  };
  return { ...(await documentsOf({ renderBody }, root(atts, text), original)), rendered };
}

describe('htmlAttachmentText', () => {
  it('keeps each table row on a line, its cells apart, and drops scripts, styles and images', () => {
    expect(htmlAttachmentText(html())).toBe('אישור תשלום\nסכום   1,250.00\nתאריך   24/12/2026');
  });

  it.each([
    ['its meta tag', '<meta http-equiv="Content-Type" content="text/html; charset=windows-1255">', undefined],
    ['the mail header', '', 'windows-1255'],
    ['nothing (Hebrew assumed)', '', undefined],
  ])('reads a windows-1255 page named by %s', (_by, meta, charset) => {
    const bytes = Buffer.concat([Buffer.from(`<html>${meta}<p>`), Buffer.from([0xf9, 0xec, 0xe5, 0xed]), Buffer.from('</p></html>')]);
    expect(htmlAttachmentText(bytes, charset)).toBe('שלום');
  });

  it('leaves out rows the page has commented out', () => {
    expect(htmlAttachmentText(html('<p>Total: 12.00</p><!-- <tr><td>Total: 99.00</td></tr> --><p>Paid</p>'))).toBe('Total: 12.00\nPaid');
  });

  it('reads letters written as numeric entities', () => {
    expect(htmlAttachmentText(html('<p>&#x5E9;&#1500;&#x5D5;&#1501;</p>'))).toBe('שלום');
  });

  it('reads UTF-16 by its byte order mark, and UTF-8 whatever the header says', () => {
    expect(htmlAttachmentText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('<p>שלום</p>', 'utf16le')]))).toBe('שלום');
    expect(htmlAttachmentText(html('<p>فاتورة</p>'), 'iso-8859-1')).toBe('فاتورة');
  });
});

describe('an HTML attachment', () => {
  it('becomes one PDF named after it, with or without a note in the body', async () => {
    for (const note of ['', 'Sent from Outlook']) {
      const r = await filed([{ name: 'receipt.htm', bytes: html() }], note);
      expect(r.documents.map((d) => [d.filename, d.mimeType])).toEqual([['receipt.pdf', 'application/pdf']]);
      expect(r.rendered).toEqual([{ title: 'receipt', text: expect.stringContaining('1,250.00') }]);
      expect(r.body).toBeUndefined();
      expect(r.split.ignored).toBe(0);
    }
  });

  it('is known by its extension when the type is generic', async () => {
    expect((await filed([{ name: 'receipt.HTML', type: 'application/octet-stream', bytes: html() }])).documents).toHaveLength(1);
  });

  it('files beside a PDF', async () => {
    const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(3000, 0x41)]);
    expect((await filed([{ name: 'a.pdf', type: 'application/pdf', bytes: pdf }, { name: 'b.htm', bytes: html() }])).documents.map((d) => d.filename)).toEqual(['a.pdf', 'b.pdf']);
  });

  it('has the same hash each time it is sent, so it files once', async () => {
    const [a, b] = [await filed([{ name: 'a.htm', bytes: html() }]), await filed([{ name: 'a.htm', bytes: html() }, { name: 'copy.htm', bytes: html() }])];
    expect(b.documents).toHaveLength(1);
    expect(b.documents[0]!.sha256).toBe(a.documents[0]!.sha256);
  });

  it("skips Exchange's ATT00001.htm and a page with no figures to read", async () => {
    const r = await filed([{ name: 'ATT00001.htm', bytes: html() }, { name: 'viewer.html', bytes: html('<script>run()</script><p>Open in a browser</p>') }]);
    expect(r.documents).toHaveLength(0);
    expect(r.split.ignored).toBe(2);
  });

  it('counts toward the ten per email', () => {
    const many = Array.from({ length: MAX_RECEIPTS_PER_EMAIL + 2 }, (_, i) => ({ name: `r${i}.htm`, bytes: html(RECEIPT.replace('1,250', `${i},250`)) }));
    const r = splitReceipts(root(many), { html: true });
    expect(r.pages).toHaveLength(MAX_RECEIPTS_PER_EMAIL);
    expect(r.ignored).toBe(2);
  });

  it('stays ignored where the caller does not take HTML (invoice copies)', () => {
    expect(splitReceipts(root([{ name: 'a.htm', bytes: html() }]))).toMatchObject({ receipts: [], pages: [], ignored: 1 });
  });

  it('loads and links nothing the page names', async () => {
    const urls = ['https://tracker.example/p.png', 'http://169.254.169.254/latest/meta-data', 'file:///etc/passwd', 'http://localhost:8787/x'];
    const hostile = `${RECEIPT}<link rel="stylesheet" href="${urls[0]}"><img src="${urls[1]}"><iframe src="${urls[2]}"></iframe><a href="${urls[3]}">open 1</a><object data="${urls[2]}"></object><meta http-equiv="refresh" content="0;url=${urls[1]}"><svg><image href="${urls[0]}"/></svg>`;
    const fetched = vi.spyOn(globalThis, 'fetch');
    const text = htmlAttachmentText(html(hostile));
    const r = await documentsOf({}, root([{ name: 'receipt.htm', bytes: html(hostile) }]), original);
    for (const url of urls) expect(text).not.toContain(url);
    expect(Buffer.from(r.documents[0]!.bytes).toString('latin1')).not.toMatch(/\/(URI|JavaScript|Launch|EmbeddedFile)\b/);
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockRestore();
  });

  it.each(['<', '<td', '</td ', '<script>', '<!--', '<!---->', '&#x', ' ', 'charset='])('reads 5 MB of %j in linear time', (piece) => {
    const bytes = Buffer.from(piece.repeat(Math.ceil((5 * 1024 * 1024) / piece.length)));
    const started = performance.now();
    htmlAttachmentText(bytes);
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  it('renders a real PDF', async () => {
    const r = await documentsOf({}, root([{ name: 'receipt.htm', bytes: html() }]), original);
    expect(Buffer.from(r.documents[0]!.bytes).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
