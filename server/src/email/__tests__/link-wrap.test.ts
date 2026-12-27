import { describe, expect, it } from 'vitest';
import { renderLayout } from '../templates/layout.js';

// A link's token has no space to wrap at: unless it may break anywhere, the mail grows wider than the phone.
const url = (path: string) => `https://app.mtb3a.test/${path}#${'a1B2'.repeat(60)}`;

describe('printed links wrap on a phone', () => {
  const { html } = renderLayout('ar', {
    subject: 's',
    intro: [[{ ltr: url('inline'), href: url('inline') }]],
    action: { label: 'a', href: url('action') },
    secondary: { label: 'b', href: url('secondary') },
    sections: [{ title: 't', rows: [], link: { label: 'c', href: url('section') } }],
    steps: [{ chip: 'client', label: 'd', href: url('step') }],
    optOut: { text: '', label: 'e', href: url('optout'), after: '' },
  });

  it.each(['inline', 'action', 'secondary', 'section', 'step', 'optout'])('%s', (path) => {
    expect(html).toContain(`<span style="word-break:break-all;"><bdi dir="ltr">${url(path)}</bdi></span>`);
  });
});
