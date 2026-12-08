// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MOBILE_APP_LINKS } from '../download-config';

/** MUT-1419: the QR's page sends each phone to the store links the landing page uses; one copy of them in a static file, pinned here. */
describe('public/get', () => {
  const page = readFileSync('public/get/index.html', 'utf8');
  it('holds the App Store and Google Play links of download-config', () => {
    expect(page).toContain(MOBILE_APP_LINKS.ios.url);
    expect(page).toContain(MOBILE_APP_LINKS.android.url);
  });
  it('sends iPhone and Android by their user agent, and everything else home', () => {
    expect(page).toMatch(/iPhone\|iPad\|iPod/);
    expect(page).toMatch(/Android/);
    expect(page).toContain("var target = '/'");
  });
});
