import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { MissingItem } from '../../data/malafatFirm';
import { MalafatMissing } from '../MalafatMissing';

/** MUT-1883 (ADR-542): what a Malafat firm lacks; branding and Business details are completed in MTB3A, by every role. */

const P = 'p1';
const item = (over: Partial<MissingItem>): MissingItem => ({ item: 'address', source: 'brand', required: true, fixIn: 'MTB3A', ...over }) as MissingItem;

function show(items: MissingItem[]) {
  render(
    <HostedLanguageProvider>
      <MalafatMissing items={items} profileId={P} />
    </HostedLanguageProvider>,
  );
  return screen.getByTestId('malafat-missing');
}

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});

describe('MalafatMissing (MUT-1883)', () => {
  it('links a missing address to MTB3A’s Business details in this tab, never to Malafat', () => {
    const banner = show([item({ fixUrl: 'https://app.mtb3a.com/p/p1/profiles/p1/business' })]);
    const link = within(banner).getByTestId('malafat-fix-address');
    expect(link).toHaveTextContent('Complete');
    expect(link).toHaveAttribute('href', '/p/p1/profiles/p1/business');
    expect(link).not.toHaveAttribute('target');
    expect(within(banner).getByText('Missing')).toBeInTheDocument();
    expect(within(banner).queryByText('A partner completes this in Malafat.')).toBeNull();
  });

  it('gives a Bookkeeper (no fixUrl) the MTB3A link too, built from the item', () => {
    const banner = show([item({ item: 'contact' })]);
    expect(within(banner).getByTestId('malafat-fix-contact')).toHaveAttribute('href', '/p/p1/profiles/p1/brand?tab=identity');
    expect(within(banner).getByText('Phone or email')).toBeInTheDocument();
  });

  it('keeps Fix in Malafat for Malafat’s own items', () => {
    const banner = show([item({ item: 'numbering', source: 'invoicing', fixIn: 'MALAFAT', fixUrl: 'https://a.malafat.app/invoicing/numbering' })]);
    const link = within(banner).getByTestId('malafat-fix-numbering');
    expect(link).toHaveTextContent('Fix in Malafat');
    expect(link).toHaveAttribute('target', '_blank');
    expect(within(banner).getByText('Missing in Malafat')).toBeInTheDocument();
  });
});
