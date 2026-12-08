import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { repoPath } from '../../../test/css/brandCss';
import { RECEIPTS_ADDRESS } from '../../../lib/receiptsAddress';
import { ForwardScene } from '../components/ForwardScene';

afterEach(cleanup);

describe('the receipts address on the website (MUT-1080)', () => {
  it('is the server\'s RECEIPTS_ADDRESS, on mtb3a.cloud and never the apex', () => {
    const server = readFileSync(repoPath('server/src/receipt-email/senders.ts'), 'utf8');
    expect(server).toContain(`export const RECEIPTS_ADDRESS = '${RECEIPTS_ADDRESS}';`);
    expect(RECEIPTS_ADDRESS).toMatch(/@mtb3a\.cloud$/);
  });
});

describe('ForwardScene (D4 art, D5 motion)', () => {
  const ids = (container: HTMLElement) => Array.from(container.querySelectorAll('[id]'), (el) => el.id);

  it.each([
    ['wide', '0 0 1600 1000'],
    ['square', '0 0 800 800'],
  ] as const)('draws the %s composition with the named parts', (layout, viewBox) => {
    const { container } = render(<ForwardScene layout={layout} rtl={false} />);
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveAttribute('viewBox', viewBox);
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(ids(container)).toEqual(
      expect.arrayContaining(['ground', 'speed', 'trail', 'address', 'envelope-1', 'envelope-2', 'envelope-3', 'receipt-flying', 'read-fields', 'stack', 'receipt-back-1', 'receipt-back-2', 'receipt-back-3', 'receipt-top', 'tray', 'nuqta', 'sparks']),
    );
  });

  it('composes the reading direction instead of mirroring: positions, tilt and the stack fan follow it, the stamps do not', () => {
    const ltr = render(<ForwardScene layout="wide" rtl={false} />).container;
    const rtl = render(<ForwardScene layout="wide" rtl />).container;
    // Attribute selectors: both scenes sit in one document, and a plain #id query would find the first scene's element.
    const stampOf = (root: HTMLElement) => root.querySelectorAll('[id="stamp"]')[0]!;
    const transformOf = (root: HTMLElement, id: string) => root.querySelector(`[id="${id}"]`)!.getAttribute('transform');
    expect(transformOf(ltr, 'envelope-2')).toBe('translate(200 545) rotate(5) scale(3.2)');
    expect(transformOf(rtl, 'envelope-2')).toBe('translate(1400 545) rotate(-5) scale(3.2)');
    expect(ltr.querySelector('.a-env-ltr')).not.toBeNull();
    expect(rtl.querySelector('.a-env-rtl')).not.toBeNull();
    expect(rtl.querySelector('.a-env-ltr')).toBeNull();
    // the glyph stays as drawn; only its seat on the envelope follows the direction
    expect(stampOf(ltr).querySelector('path')!.getAttribute('d')).toBe(stampOf(rtl).querySelector('path')!.getAttribute('d'));
    expect(stampOf(ltr).getAttribute('transform')).toBe('translate(18 10)');
    expect(stampOf(rtl).getAttribute('transform')).toBe('translate(-18 10)');
    expect(ltr.querySelector('[id="receipt-back-1"]')!.getAttribute('transform')).toBe('translate(4 -8) rotate(-4)');
    expect(rtl.querySelector('[id="receipt-back-1"]')!.getAttribute('transform')).toBe('translate(-4 -8) rotate(4)');
  });

  it('starts its motion only when asked to play, and uses brand tokens for every colour', () => {
    const still = render(<ForwardScene layout="wide" rtl={false} />).container.querySelector('svg')!;
    expect(still.getAttribute('class')).not.toContain('--play');
    const playing = render(<ForwardScene layout="wide" rtl={false} play />).container.querySelector('svg')!;
    expect(playing.getAttribute('class')).toContain('landing-forward-scene--play');
    expect(playing.outerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});
