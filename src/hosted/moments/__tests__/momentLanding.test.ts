// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { blockedByDeepLink, entryOf, landingOf, leftLanding } from '../momentLanding';

const ID = '11111111-1111-4111-8111-111111111111';

/** MUT-1226 (AC2): a moment never covers the first render of a deep-linked page. */
describe('the landing page of a tab', () => {
  it('Home is not a deep link: the slot is open from the start', () => {
    const landing = landingOf(`/p/${ID}`);
    expect(landing.deep).toBe(false);
    expect(blockedByDeepLink(landing, `/p/${ID}`)).toBe(false);
    expect(entryOf(landing, `/p/${ID}`)).toBe('app');
  });

  it.each([`/p/${ID}/expenses`, `/p/${ID}/clients/22222222-2222-4222-8222-222222222222`, '/reports', `/p/${ID}/you`, '/client-books'])('%s is a deep link, blocked until the person leaves it', (path) => {
    const landing = landingOf(path);
    expect(landing.deep).toBe(true);
    expect(blockedByDeepLink(landing, path)).toBe(true);
    expect(entryOf(landing, path)).toBe('deeplink');
  });

  it('a drawer or a filter on the same page is the same visit', () => {
    const landing = landingOf(`/p/${ID}/expenses`);
    expect(leftLanding(landing, `/p/${ID}/expenses`)).toBe(landing);
  });

  it('leaving opens the slot for good, even coming back to the page', () => {
    const landing = landingOf(`/p/${ID}/expenses`);
    const left = leftLanding(landing, `/p/${ID}`);
    expect(left.over).toBe(true);
    expect(blockedByDeepLink(left, `/p/${ID}`)).toBe(false);
    expect(blockedByDeepLink(leftLanding(left, `/p/${ID}/expenses`), `/p/${ID}/expenses`)).toBe(false);
    expect(entryOf(left, `/p/${ID}/expenses`)).toBe('app');
  });
});
