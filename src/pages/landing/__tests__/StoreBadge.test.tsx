import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StoreBadge } from '../components/StoreBadge';
import { badgeSrc } from '../components/storeBadgeSrc';

describe('StoreBadge (MUT-2269)', () => {
  it('picks the official badge by the page language: ar, he, and en for anything else', () => {
    expect(badgeSrc('ios', 'ar')).toBe('/badges/app-store-ar.svg');
    expect(badgeSrc('ios', 'he')).toBe('/badges/app-store-he.svg');
    expect(badgeSrc('android', 'en')).toBe('/badges/google-play-en.svg');
    expect(badgeSrc('android', 'fr')).toBe('/badges/google-play-en.svg');
  });

  it('every badge file exists as an svg', () => {
    for (const store of ['ios', 'android'] as const) {
      for (const language of ['ar', 'he', 'en']) {
        expect(readFileSync(`public${badgeSrc(store, language)}`, 'utf8')).toContain('<svg');
      }
    }
  });

  it('links to the store with its name as alt, and keeps the link as given', () => {
    render(<StoreBadge store="android" href="https://play.google.com/store/apps/details?id=x&referrer=y" language="he" />);
    expect(screen.getByRole('link', { name: 'Google Play' })).toHaveAttribute('href', 'https://play.google.com/store/apps/details?id=x&referrer=y');
    expect(screen.getByAltText('Google Play')).toHaveAttribute('src', '/badges/google-play-he.svg');
  });
});
