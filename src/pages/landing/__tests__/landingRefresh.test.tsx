import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { LanguageProvider } from '../../../lib/i18n';
import { LandingScene } from '../components/LandingScene';
import { PhoneCapture } from '../components/PhoneCapture';
import { SAMPLE_CLIENT_STATEMENT, SAMPLE_INVOICE } from '../sampleData';

const registry = vi.hoisted(() => ({ captures: {} as Record<string, unknown> }));

vi.mock('../captures', () => ({
  get LANDING_CAPTURES() {
    return registry.captures;
  },
}));

function renderIn(language: 'en' | 'ar', ui: ReactElement) {
  localStorage.setItem('mutaba3a-language', language);
  return render(<LanguageProvider>{ui}</LanguageProvider>);
}

beforeEach(() => {
  localStorage.clear();
  registry.captures = {};
});

describe('PhoneCapture slot', () => {
  it('renders nothing while no capture is registered: never a placeholder image', () => {
    const { container } = renderIn('en', <PhoneCapture id="receipt" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the registered capture of the page's language, as decoration", () => {
    registry.captures = {
      receipt: {
        en: { src: '/assets/landing/en-receipt.jpg', width: 1206, height: 2622 },
        ar: { src: '/assets/landing/ar-receipt.jpg', width: 1206, height: 2622 },
      },
    };
    const { container } = renderIn('ar', <PhoneCapture id="receipt" />);
    const img = container.querySelector('img')!;
    expect(img).toHaveAttribute('src', '/assets/landing/ar-receipt.jpg');
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('width', '1206');
  });

  it('renders nothing for a language with no capture', () => {
    registry.captures = { receipt: { en: { src: '/x.jpg', width: 1, height: 1 } } };
    const { container } = renderIn('ar', <PhoneCapture id="receipt" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('LandingScene', () => {
  it.each(['receipts', 'invoices', 'accountantShare', 'soon'] as const)('draws %s in its own direction, never mirrored', (name) => {
    const en = renderIn('en', <LandingScene name={name} size={96} />).container.innerHTML;
    document.body.innerHTML = '';
    const ar = renderIn('ar', <LandingScene name={name} size={96} />).container.innerHTML;
    expect(en).toContain('<svg');
    expect(ar).toContain('<svg');
    expect(ar).not.toBe(en);
    expect(ar).not.toMatch(/scale\(-1|scaleX/);
  });

  it('is decoration: hidden from assistive technology', () => {
    const { container } = renderIn('en', <LandingScene name="soon" size={80} />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('landing sample data', () => {
  it("keeps the client statement's balance a running sum, so a row never contradicts the one above", () => {
    let running = 0;
    for (const row of SAMPLE_CLIENT_STATEMENT) {
      running += row.deltaMinor;
      expect(row.balanceMinor).toBe(running);
    }
  });

  it('adds up the invoice: net plus VAT is the total', () => {
    expect(SAMPLE_INVOICE.netMinor + SAMPLE_INVOICE.vatMinor).toBe(SAMPLE_INVOICE.totalMinor);
    expect(Number.isInteger(SAMPLE_INVOICE.vatMinor)).toBe(true);
  });
});
