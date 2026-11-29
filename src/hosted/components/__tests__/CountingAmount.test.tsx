import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider } from '../../../lib/i18n/core';
import { CountingAmount } from '../CountingAmount';

/**
 * MUT-309 motion 1 (and 2's Left): a money figure that counts to its new value on the spring, a dash when there is
 * none, a cross-fade under reduced motion. The moving digits are hidden from screen readers, which read the final
 * figure; nothing is announced.
 */

function wrap(children: ReactNode) {
  return (
    <I18nProvider translations={{ ar: {}, en: {} }} language="en" setLanguage={() => {}}>
      {children}
    </I18nProvider>
  );
}

function reducedMotion(on: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: on && query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
}

const digits = (container: HTMLElement) => container.querySelector('.hp-counting') as HTMLElement;
const spoken = (container: HTMLElement) => container.querySelector('.sr-only') as HTMLElement;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('CountingAmount', () => {
  it('shows its first value at once, the digits hidden and the final figure for screen readers, with no live region', () => {
    const { container } = render(wrap(<CountingAmount value="670.00" currency="ILS" />));
    expect(digits(container)).toHaveTextContent('₪670.00');
    expect(digits(container)).toHaveAttribute('aria-hidden', 'true');
    expect(spoken(container)).toHaveTextContent('₪670.00');
    expect(container.querySelector('[aria-live]')).toBeNull();
  });

  it('waits for typing to pause before counting, then lands exactly on the new figure', async () => {
    reducedMotion(false);
    const { container, rerender } = render(wrap(<CountingAmount value="670.00" currency="ILS" delayMs={120} />));
    rerender(wrap(<CountingAmount value="170.00" currency="ILS" delayMs={120} />));
    expect(spoken(container)).toHaveTextContent('₪170.00');
    expect(digits(container)).toHaveTextContent('₪670.00');
    await waitFor(() => expect(digits(container)).toHaveTextContent('₪170.00'), { timeout: 3000 });
  });

  it('a newer value before the pause ends replaces the pending count', async () => {
    reducedMotion(false);
    const { container, rerender } = render(wrap(<CountingAmount value="670.00" currency="ILS" delayMs={120} />));
    rerender(wrap(<CountingAmount value="620.00" currency="ILS" delayMs={120} />));
    rerender(wrap(<CountingAmount value="170.00" currency="ILS" delayMs={120} />));
    await waitFor(() => expect(digits(container)).toHaveTextContent('₪170.00'), { timeout: 3000 });
  });

  it('shows a dash for no value, at once', () => {
    reducedMotion(false);
    const { container, rerender } = render(wrap(<CountingAmount value="670.00" currency="ILS" delayMs={120} />));
    rerender(wrap(<CountingAmount value={null} currency="ILS" delayMs={120} />));
    expect(digits(container)).toHaveTextContent('—');
    expect(spoken(container)).toHaveTextContent('—');
  });

  it('under reduced motion, swaps to the new figure at once (a cross-fade, no count)', () => {
    reducedMotion(true);
    const { container, rerender } = render(wrap(<CountingAmount value="670.00" currency="ILS" delayMs={120} />));
    rerender(wrap(<CountingAmount value="170.00" currency="ILS" delayMs={120} />));
    expect(digits(container)).toHaveTextContent('₪170.00');
  });

  it('keeps the digits steady with tabular numerals', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const css = readFileSync(join(process.cwd(), 'src/hosted/hosted.css'), 'utf8');
    expect(css).toMatch(/\.hp-counting \{[^}]*font-variant-numeric: tabular-nums/);
  });
});
