import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { VendorSuggestion } from '../../../api/client';
import { VendorSuggestionChips } from '../VendorSuggestionChips';

const vendor = (id: string, name: string, usual?: string): VendorSuggestion =>
  ({ id, name, matchedName: name, exact: false, registrationNo: null, phone: null, email: null, lastCategoryId: null, lastCurrency: null, lastVat: null, suggestedCategoryId: null, usualAmount: usual ? { amount: usual, amountMinor: usual.replace('.', ''), currency: 'ILS' } : null }) as VendorSuggestion;
const A = vendor('a', 'Aroma', '18.00');
const B = vendor('b', 'Pango');
const C = vendor('c', 'A very long vendor name that the chip has to cut somewhere before it grows');

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));

interface HarnessProps {
  items: VendorSuggestion[];
  dir?: 'ltr' | 'rtl';
  showAmounts?: boolean;
  onAccept?: () => void;
  onUndo?: () => void;
}
function Harness({ items, dir = 'ltr', showAmounts = true, onAccept = vi.fn(), onUndo = vi.fn() }: HarnessProps) {
  const [active, setActive] = useState<string | null>(null);
  return (
    <div dir={dir}>
      <VendorSuggestionChips
        items={items}
        activeId={active}
        showAmounts={showAmounts}
        onAccept={(v) => {
          setActive(v.id);
          onAccept();
        }}
        onUndo={() => {
          setActive(null);
          onUndo();
        }}
      />
    </div>
  );
}
const wrap = (props: HarnessProps) => (
  <HostedLanguageProvider>
    <Harness {...props} />
  </HostedLanguageProvider>
);
const names = () => Array.from(document.querySelectorAll('.hp-vendor-chip-name')).map((n) => n.textContent);

describe('VendorSuggestionChips (MUT-1031)', () => {
  it('names each chip with its vendor and usual amount, the full name as title', () => {
    render(wrap({ items: [A, C] }));
    expect(screen.getByRole('button', { name: /^Aroma, .*18\.00/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: C.name })).toHaveAttribute('title', C.name);
  });

  it('shows no usual amount once Amount has a value', () => {
    render(wrap({ items: [A], showAmounts: false }));
    expect(screen.getByRole('button', { name: 'Aroma' })).toBeInTheDocument();
  });

  it('is one Tab stop; arrows walk in reading direction (LTR)', async () => {
    const user = userEvent.setup();
    render(wrap({ items: [A, B, C] }));
    await user.tab();
    expect(screen.getByRole('button', { name: /^Aroma/ })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'Pango' })).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('button', { name: /^Aroma/ })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('button', { name: C.name })).toHaveFocus();
    await user.tab();
    expect(document.body).toHaveFocus();
  });

  it('in RTL the left arrow goes to the next chip', async () => {
    const user = userEvent.setup();
    render(wrap({ items: [A, B], dir: 'rtl' }));
    await user.tab();
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('button', { name: 'Pango' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: /^Aroma/ })).toHaveFocus();
  });

  it('a click accepts; the lit chip is pressed and a second click undoes', async () => {
    const user = userEvent.setup();
    const onAccept = vi.fn();
    const onUndo = vi.fn();
    render(wrap({ items: [A, B], onAccept, onUndo }));
    await user.click(screen.getByRole('button', { name: 'Pango' }));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Pango' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Pango' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('keeps its order while a chip is hovered, and re-ranks once the pointer has left', async () => {
    const user = userEvent.setup();
    const { rerender } = render(wrap({ items: [A, B] }));
    expect(names()).toEqual(['Aroma', 'Pango']);
    await user.hover(screen.getByRole('button', { name: 'Pango' }));
    rerender(wrap({ items: [B, A] }));
    expect(names()).toEqual(['Aroma', 'Pango']);
    await user.unhover(screen.getByRole('button', { name: 'Pango' }));
    expect(names()).toEqual(['Pango', 'Aroma']);
  });

  it('keeps its order while a chip has focus', async () => {
    const user = userEvent.setup();
    const { rerender } = render(wrap({ items: [A, B] }));
    await user.tab();
    rerender(wrap({ items: [B, A] }));
    expect(names()).toEqual(['Aroma', 'Pango']);
    await user.tab();
    expect(names()).toEqual(['Pango', 'Aroma']);
  });
});
