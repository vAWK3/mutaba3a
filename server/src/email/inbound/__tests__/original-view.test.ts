import { describe, expect, it } from 'vitest';
import { originalEmailViewOf, renderOriginalEmailPdf } from '../original-view.js';

/** MUT-1143: the original email is drawn as text only: what the message carries never reaches the viewer as markup. */

const mail = (headers: string[], body: string) => Buffer.from([...headers, '', body].join('\r\n'));

describe('MUT-1143 originalEmailViewOf', () => {
  it('an HTML body becomes text: no tag, script, style, link target or remote image survives', () => {
    const html = '<html><head><style>p{background:url(https://evil.example/a.png)}</style></head><body><p>Order 1234</p><script>fetch("https://evil.example/x")</script><img src="https://evil.example/pixel.gif"><a href="https://evil.example/go">Track</a></body></html>';
    const view = originalEmailViewOf(mail(['From: Shop <orders@shop.example>', 'Subject: Your order', 'Date: Mon, 30 Nov 2026 10:12:00 +0200', 'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8'], html));
    expect(view.subject).toBe('Your order');
    expect(view.text).toContain('Order 1234');
    expect(view.text).not.toMatch(/<|evil\.example|fetch\(|pixel/);
  });

  it('a forward keeps the original sender and date in the byline', () => {
    const view = originalEmailViewOf(
      mail(['From: alice@gmail.com', 'Subject: Fwd: Receipt', 'Date: Tue, 1 Dec 2026 09:00:00 +0200', 'Content-Type: text/plain; charset=utf-8'], 'Hi\n\n---------- Forwarded message ---------\nFrom: Cafe <hello@cafe.example>\nDate: Mon, Nov 30, 2026 at 10:12 AM\nSubject: Receipt\n\nTotal 42'),
    );
    expect(view.subject).toBe('Receipt');
    expect(view.byline).toContain('hello@cafe.example');
    expect(view.byline).toContain('2026-11-30');
  });

  it('an enclosed message/rfc822 shows its own body, not the forward\'s', () => {
    const raw = mail(
      ['From: alice@gmail.com', 'Subject: Fwd: Receipt', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="B"'],
      ['--B', 'Content-Type: text/plain', '', 'see attached', '--B', 'Content-Type: message/rfc822', '', 'From: Cafe <hello@cafe.example>', 'Subject: Receipt', 'Content-Type: text/plain', '', 'Total 42 ILS', '--B--'].join('\r\n'),
    );
    const view = originalEmailViewOf(raw);
    expect(view.text).toContain('Total 42 ILS');
    expect(view.text).not.toContain('see attached');
  });

  it('draws a PDF, Arabic included', async () => {
    const pdf = await renderOriginalEmailPdf(mail(['From: a@b.example', 'Subject: إيصال', 'Content-Type: text/plain; charset=utf-8'], 'المجموع 42'));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
