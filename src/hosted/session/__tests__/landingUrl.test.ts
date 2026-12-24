import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { landingUrl, leaveFor, leaving, useLeaving } from '../landingUrl';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  useLeaving.setState({ leaving: false });
});

describe('landingUrl (MUT-2548)', () => {
  it("is the website's home in the person's language, on the origin the build names", () => {
    vi.stubGlobal('__HOSTED_OFFER_URL__', 'https://landing.test/hosted');
    expect(landingUrl('ar')).toBe('https://landing.test/');
    expect(landingUrl('en')).toBe('https://landing.test/en/');
    expect(landingUrl('he')).toBe('https://landing.test/he/');
  });

  it('is null in a build that names no website', () => {
    expect(landingUrl('en')).toBeNull();
    vi.stubGlobal('__HOSTED_OFFER_URL__', '');
    expect(landingUrl('en')).toBeNull();
  });
});

describe('leaveFor', () => {
  beforeEach(() => {
    vi.spyOn(leaving, 'replace').mockImplementation(() => {});
  });

  it('takes the page off the screen before it navigates', () => {
    vi.mocked(leaving.replace).mockImplementation(() => expect(useLeaving.getState().leaving).toBe(true));
    leaveFor('https://landing.test/');
    expect(leaving.replace).toHaveBeenCalledExactlyOnceWith('https://landing.test/');
  });
});
