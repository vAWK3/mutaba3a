import { existsSync, readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MalafatMark } from '../MalafatMark';

/** The portal ships `src/hosted/public`, not the website's `public`: a mark only in the latter is a broken image. */
describe('MalafatMark', () => {
  it('points at files the portal ships, the same as the website’s', () => {
    const { container } = render(<MalafatMark />);
    const sources = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src') ?? '');
    expect(sources).toHaveLength(2);
    for (const src of sources) {
      expect(existsSync(`src/hosted/public${src}`), src).toBe(true);
      expect(readFileSync(`src/hosted/public${src}`, 'utf8')).toBe(readFileSync(`public${src}`, 'utf8'));
    }
  });
});
