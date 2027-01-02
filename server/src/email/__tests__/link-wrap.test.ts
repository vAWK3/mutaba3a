import { describe, expect, it } from 'vitest';
import { renderLayout } from '../templates/layout.js';
import { hrefsOf, linksOf, seen } from '../../test/mail-html.js';

// A link's token has no space to wrap at: unless it may break anywhere, the mail grows wider than the phone.
const url = (path: string) => `https://app.mtb3a.test/${path}#${'a1B2'.repeat(60)}`;

describe('long links on a phone', () => {
  const paths = ['inline', 'action', 'secondary', 'section', 'step', 'optout'] as const;
  const { html, text } = renderLayout('ar', {
    subject: 's',
    intro: [[{ ltr: url('inline'), href: url('inline') }]],
    action: { label: 'a', href: url('action') },
    secondary: { label: 'b', href: url('secondary') },
    sections: [{ title: 't', rows: [], link: { label: 'c', href: url('section') } }],
    steps: [{ chip: 'client', label: 'd', href: url('step') }],
    optOut: { text: '', label: 'e', href: url('optout'), after: '' },
  });

  it.each(paths.filter((p) => p !== 'inline'))('%s: behind its own words and on a line of its own in the text part', (path) => {
    expect(hrefsOf(html)).toContain(url(path));
    expect(text.split('\n')).toContain(url(path));
  });

  it('MUT-2884: an address in a sentence is printed once in each part, and pressed where it stands', () => {
    expect(text.split(url('inline'))).toHaveLength(2);
    expect(hrefsOf(html).filter((h) => h === url('inline'))).toHaveLength(1);
    expect(seen(html).split(url('inline'))).toHaveLength(2);
  });

  it('prints only the address a sentence names, left to right, where it may break anywhere', () => {
    expect(new Set(seen(html).match(/https:\/\/\S+/g))).toEqual(new Set([url('inline')]));
    expect(linksOf(html).map((a) => a.label)).toContain(url('inline'));
    expect(html).toContain(`<span dir="ltr">${url('inline')}</span>`);
    expect(html.match(/<body[^>]*>/)?.[0]).toContain('overflow-wrap:anywhere');
  });
});
