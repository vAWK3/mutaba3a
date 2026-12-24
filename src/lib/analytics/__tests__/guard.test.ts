import { describe, it, expect } from 'vitest';
import { guardEvent, type AnalyticsCapture, type GuardContext } from '../guard';

const LANDING: GuardContext = { surface: 'landing', appVersion: '0.1.12', locale: 'ar', environment: 'production', origin: 'https://landing.example' };
const PORTAL: GuardContext = { surface: 'portal', appVersion: '0.1.12', locale: 'en', environment: 'production', origin: 'https://portal.example' };

/** What posthog-js hands `before_send`: routing, identity, control and context properties around the event's own. */
function capture(event: string, properties: Record<string, unknown> = {}, extra: Partial<AnalyticsCapture> = {}): AnalyticsCapture {
  return {
    uuid: '0190-uuid',
    event,
    properties: {
      token: 'phc_test',
      distinct_id: 'random-id',
      $device_id: 'device-id',
      $insert_id: 'ins',
      $time: 1_700_000_000,
      $lib: 'web',
      $lib_version: '1.435.5',
      $process_person_profile: false,
      $session_id: 'sess',
      $window_id: 'win',
      $os: 'Mac OS X',
      $os_version: '14.0',
      $browser: 'Chrome',
      $browser_version: 129,
      $device_type: 'Desktop',
      $current_url: 'https://portal.example/p/profile-1/clients/customer-9?tab=owed',
      $pathname: '/p/profile-1/clients/customer-9',
      $host: 'portal.example',
      $referrer: '$direct',
      $referring_domain: '$direct',
      $screen_width: 1440,
      $timezone: 'Asia/Jerusalem',
      $browser_language: 'ar',
      gclid: 'ad-click',
      ...properties,
    },
    ...extra,
  };
}

describe('guardEvent: which events pass', () => {
  it('drops an event the contract does not list', () => {
    expect(guardEvent(capture('$autocapture'), LANDING)).toBeNull();
    expect(guardEvent(capture('$pageleave'), LANDING)).toBeNull();
    expect(guardEvent(capture('$exception'), PORTAL)).toBeNull();
  });

  it('drops a listed event from a surface that is not one of its emitters', () => {
    expect(guardEvent(capture('portal_opened'), LANDING)).toBeNull();
    expect(guardEvent(capture('$pageview'), PORTAL)).toBeNull();
    expect(guardEvent(capture('client_created'), PORTAL)).toBeNull();
  });

  it('passes a null capture through as null', () => {
    expect(guardEvent(null, LANDING)).toBeNull();
  });
});

describe('guardEvent: event properties', () => {
  it('keeps a valid enum value and drops an unknown one', () => {
    expect(guardEvent(capture('landing_cta_clicked', { cta: 'malafat' }), LANDING)?.properties.cta).toBe('malafat');
    expect(guardEvent(capture('landing_cta_clicked', { cta: 'download_mac' }), LANDING)?.properties).not.toHaveProperty('cta');
  });

  it('keeps a contract currency and a boolean, and drops values of the wrong type', () => {
    const kept = guardEvent(capture('income_recorded', { currency: 'JOD', paid: true }), PORTAL);
    expect(kept?.properties).toMatchObject({ currency: 'JOD', paid: true });
    const dropped = guardEvent(capture('income_recorded', { currency: 'GBP', paid: 'yes' }), PORTAL);
    expect(dropped?.properties).not.toHaveProperty('currency');
    expect(dropped?.properties).not.toHaveProperty('paid');
  });

  it('drops a property the event does not declare, even a harmless-looking one', () => {
    const out = guardEvent(capture('income_recorded', { currency: 'USD', amount_minor: 5000, client: 'Acme' }), PORTAL);
    expect(out?.properties).not.toHaveProperty('amount_minor');
    expect(out?.properties).not.toHaveProperty('client');
  });
});

describe('guardEvent: shared and control properties', () => {
  it('injects surface, app_version and locale, overriding anything the caller set', () => {
    const out = guardEvent(capture('portal_opened', { surface: 'landing', locale: 'he', environment: 'production' }), { ...PORTAL, environment: 'development' });
    expect(out?.properties).toMatchObject({ surface: 'portal', app_version: '0.1.12', locale: 'en', environment: 'development' });
  });

  it('MUT-1694: stamps the pilot cohort of a tester on every event, a listed value only, never on the welcome instance', () => {
    expect(guardEvent(capture('portal_opened'), { ...PORTAL, pilotCohort: 'dec_2026' })?.properties.pilot_cohort).toBe('dec_2026');
    expect(guardEvent(capture('portal_opened'), { ...PORTAL, pilotCohort: 'other' })?.properties.pilot_cohort).toBe('other');
    expect(guardEvent(capture('portal_opened'), { ...PORTAL, pilotCohort: 'dec-2026' })?.properties).not.toHaveProperty('pilot_cohort');
    expect(guardEvent(capture('portal_opened'), PORTAL)?.properties).not.toHaveProperty('pilot_cohort');
    expect(guardEvent(capture('portal_opened', { pilot_cohort: 'dec_2026' }), PORTAL)?.properties).not.toHaveProperty('pilot_cohort');
    expect(guardEvent(capture('sign_in_method_chosen', { method: 'code', again: false }), { ...PORTAL, cookieless: true, pilotCohort: 'dec_2026' })?.properties).not.toHaveProperty('pilot_cohort');
  });

  it('always sends $geoip_disable and keeps the routing, identity and control fields', () => {
    const out = guardEvent(capture('portal_opened'), PORTAL)!;
    expect(out.properties).toMatchObject({
      $geoip_disable: true,
      token: 'phc_test',
      distinct_id: 'random-id',
      $device_id: 'device-id',
      $insert_id: 'ins',
      $time: 1_700_000_000,
      $lib: 'web',
      $lib_version: '1.435.5',
      $process_person_profile: false,
    });
    expect(out.uuid).toBe('0190-uuid');
  });

  it('strips $set, $set_once and $unset', () => {
    const out = guardEvent(capture('portal_opened', {}, { $set: { email: 'a@b.c' }, $set_once: { $initial_referrer: 'x' }, $unset: ['x'] }), PORTAL)!;
    expect(out).not.toHaveProperty('$set');
    expect(out).not.toHaveProperty('$set_once');
    expect(out).not.toHaveProperty('$unset');
    expect(guardEvent(capture('portal_opened', { $set: { email: 'a@b.c' } }), PORTAL)?.properties).not.toHaveProperty('$set');
  });

  it('drops session, window, screen, timezone, language and ad-click properties everywhere', () => {
    for (const [event, ctx] of [['$pageview', LANDING], ['portal_opened', PORTAL]] as const) {
      const props = guardEvent(capture(event), ctx)!.properties;
      for (const key of ['$session_id', '$window_id', '$screen_width', '$timezone', '$browser_language', '$browser_version', 'gclid']) {
        expect(props, `${event} ${key}`).not.toHaveProperty(key);
      }
    }
  });
});

describe('guardEvent: the landing allowance', () => {
  it('keeps URL, UTM, referrer, device and the cookieless hash inputs on landing events', () => {
    const out = guardEvent(
      capture('$pageview', {
        $current_url: 'https://landing.example/?utm_source=x',
        $pathname: '/',
        $referrer: 'https://google.com/',
        $referring_domain: 'google.com',
        utm_source: 'x',
        $cookieless_mode: true,
        $raw_user_agent: 'Mozilla/5.0',
      }),
      LANDING,
    )!;
    expect(out.properties).toMatchObject({
      $current_url: 'https://landing.example/?utm_source=x',
      $pathname: '/',
      $referrer: 'https://google.com/',
      $referring_domain: 'google.com',
      utm_source: 'x',
      $cookieless_mode: true,
      $raw_user_agent: 'Mozilla/5.0',
      $host: 'portal.example',
      $device_type: 'Desktop',
    });
  });

  it('drops the OS and browser on the landing: the contract allows only URL, UTM, referrer and device type (review F3)', () => {
    const out = guardEvent(capture('$pageview', {}), LANDING)!;
    expect(out.properties).not.toHaveProperty('$os');
    expect(out.properties).not.toHaveProperty('$browser');
  });

  it('drops the referrer when it is this site\'s local app (/app)', () => {
    const out = guardEvent(
      capture('$pageview', { $referrer: 'https://landing.example/app/settings?tx=1', $referring_domain: 'landing.example' }),
      LANDING,
    )!;
    expect(out.properties).not.toHaveProperty('$referrer');
    expect(out.properties).not.toHaveProperty('$referring_domain');
  });

  it('keeps a same-site referrer that is another landing page', () => {
    const out = guardEvent(capture('$pageview', { $referrer: 'https://landing.example/hosted' }), LANDING)!;
    expect(out.properties.$referrer).toBe('https://landing.example/hosted');
  });
});

describe('guardEvent: the portal allowance', () => {
  it('drops every URL, path, host and referrer property, because portal URLs carry profile and client ids', () => {
    const props = guardEvent(capture('portal_opened'), PORTAL)!.properties;
    for (const key of ['$current_url', '$pathname', '$host', '$referrer', '$referring_domain', '$raw_user_agent', '$cookieless_mode', 'utm_source']) {
      expect(props, key).not.toHaveProperty(key);
    }
    expect(props).toMatchObject({ $browser: 'Chrome', $os: 'Mac OS X', $os_version: '14.0', $device_type: 'Desktop' });
  });
});

// MUT-513, MUT-562 (ADR-230, ADR-250): the public pages count before anyone signs in, the landing's cookieless way: only
// the fields PostHog's daily hash reads, and the event's own enums. Nothing that tells one browser from another, and no other event.
describe('guardEvent: the portal pages opened before sign-in (MUT-513, MUT-562)', () => {
  const PUBLIC_PAGE: GuardContext = { ...PORTAL, cookieless: true };
  const COOKIELESS = { $cookieless_mode: true, $raw_user_agent: 'Mozilla/5.0', $referrer: 'https://elsewhere.example/', utm_source: 'mail' };

  it("keeps the cookieless routing fields and the event's enums, and drops the rest", () => {
    const guarded = guardEvent(capture('sign_in_method_chosen', { method: 'code', again: false, ...COOKIELESS }), PUBLIC_PAGE);

    expect(guarded?.properties).toMatchObject({ method: 'code', again: false, surface: 'portal', $cookieless_mode: true, $raw_user_agent: 'Mozilla/5.0', $host: 'portal.example' });
    for (const field of ['$referrer', 'utm_source', '$browser', '$os', '$session_id', '$pathname']) expect(guarded?.properties).not.toHaveProperty(field);
  });

  it('keeps the page address without its query or fragment', () => {
    const guarded = guardEvent(capture('sign_in_method_chosen', { method: 'code', $current_url: 'https://portal.example/sign-in?next=%2Fp%2F1#x' }), PUBLIC_PAGE);
    expect(guarded?.properties.$current_url).toBe('https://portal.example/sign-in');
  });

  it('sends nothing but the public pages\' own events, not even another portal event', () => {
    expect(guardEvent(capture('income_recorded', { currency: 'USD' }), PUBLIC_PAGE)).toBeNull();
    expect(guardEvent(capture('portal_opened'), PUBLIC_PAGE)).toBeNull();
  });

  it('drops an unknown value', () => {
    expect(guardEvent(capture('sign_in_method_chosen', { method: 'sms' }), PUBLIC_PAGE)?.properties).not.toHaveProperty('method');
  });

  it('a signed-in portal event never carries the cookieless fields', () => {
    const guarded = guardEvent(capture('sign_in_method_chosen', { method: 'code', ...COOKIELESS }), PORTAL);
    expect(guarded?.properties).not.toHaveProperty('$cookieless_mode');
    expect(guarded?.properties).not.toHaveProperty('$raw_user_agent');
  });
});

describe('the guide events (MUT-674)', () => {
  it('keeps the guide id of a portal guide_opened and guide_finished', () => {
    for (const event of ['guide_opened', 'guide_finished']) {
      expect(guardEvent(capture(event, { guide: 'tax_authority' }), PORTAL)?.properties, event).toMatchObject({ guide: 'tax_authority', surface: 'portal' });
    }
  });

  it('drops a guide id the contract does not list, and sends nothing from another surface', () => {
    expect(guardEvent(capture('guide_opened', { guide: 'someone-private' }), PORTAL)?.properties).not.toHaveProperty('guide');
    expect(guardEvent(capture('guide_opened', { guide: 'tax_authority' }), LANDING)).toBeNull();
  });
});

// MUT-582 (contract 2.19.0): the partner funnel. An unlisted property is dropped on every surface, the two signed-out
// events pass the cookieless instance, and the code, the partner and the address never get through.
describe('guardEvent: the partner funnel (MUT-582)', () => {
  const PUBLIC_PAGE: GuardContext = { ...PORTAL, cookieless: true };
  const IOS: GuardContext = { ...PORTAL, surface: 'ios' };
  const ANDROID: GuardContext = { ...PORTAL, surface: 'android' };
  const LEAK = { code: 'ABCDEFGHJK', partner_id: 'p-1', email: 'a@b.example', partnerCode: 'ABCDEFGHJK' };

  it('partner_link_opened passes the cookieless instance on the portal with no event properties', () => {
    const guarded = guardEvent(capture('partner_link_opened', { ...LEAK, $current_url: 'https://portal.example/join/ABCDEFGHJK?x=1' }), PUBLIC_PAGE);
    expect(guarded?.properties).toMatchObject({ surface: 'portal', $host: 'portal.example', $current_url: 'https://portal.example/join/ABCDEFGHJK' });
    for (const field of Object.keys(LEAK)) expect(guarded?.properties).not.toHaveProperty(field);
  });

  it('partner_link_opened is a portal event only', () => {
    expect(guardEvent(capture('partner_link_opened'), IOS)).toBeNull();
    expect(guardEvent(capture('partner_link_opened'), ANDROID)).toBeNull();
    expect(guardEvent(capture('partner_link_opened'), LANDING)).toBeNull();
  });

  it('partner_signup_attributed keeps a boolean referred and drops everything else, on all three surfaces', () => {
    for (const ctx of [PUBLIC_PAGE, PORTAL, IOS, ANDROID]) {
      const guarded = guardEvent(capture('partner_signup_attributed', { referred: true, ...LEAK }), ctx);
      expect(guarded?.properties.referred).toBe(true);
      for (const field of Object.keys(LEAK)) expect(guarded?.properties).not.toHaveProperty(field);
    }
    expect(guardEvent(capture('partner_signup_attributed', { referred: 'yes' }), PORTAL)?.properties).not.toHaveProperty('referred');
    expect(guardEvent(capture('partner_signup_attributed', { referred: false }), PORTAL)?.properties.referred).toBe(false);
  });

  it('partner_link_copied keeps method copy | share | qr | download (2.19.0, MUT-583) and nothing else; signed in only', () => {
    for (const method of ['copy', 'share', 'qr', 'download']) expect(guardEvent(capture('partner_link_copied', { method, ...LEAK }), IOS)?.properties.method).toBe(method);
    const guarded = guardEvent(capture('partner_link_copied', { method: 'email', ...LEAK }), PORTAL);
    expect(guarded?.properties).not.toHaveProperty('method');
    for (const field of Object.keys(LEAK)) expect(guarded?.properties).not.toHaveProperty(field);
    expect(guardEvent(capture('partner_link_copied', { method: 'copy' }), PUBLIC_PAGE)).toBeNull();
  });

  it('partner_page_viewed carries no event properties and is signed in only', () => {
    const guarded = guardEvent(capture('partner_page_viewed', LEAK), ANDROID);
    for (const field of Object.keys(LEAK)) expect(guarded?.properties).not.toHaveProperty(field);
    expect(guardEvent(capture('partner_page_viewed'), PUBLIC_PAGE)).toBeNull();
  });
});
