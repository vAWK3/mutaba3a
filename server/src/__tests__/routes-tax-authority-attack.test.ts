import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import { issuingHarness } from './helpers/accountants.js';

/**
 * MUT-710 gap 3 (SHAAM security appendix §20): the Tax Authority callback is unauthenticated, so a forged, replayed or
 * expired `state` is the visible trace of someone trying to plant a connection on a profile. Each one writes an
 * `auth_event` line; a burst from one address opens an incident and logs the line the operator's alert policy reads.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const box = new TokenBox('route-test-secret-with-at-least-32-characters');
const FROM = { 'x-forwarded-for': '203.0.113.9' };

function harness(callbackFailures = 3) {
  const lines: Loose[] = [];
  const logger = pino({ level: 'info' }, { write: (line: string) => void lines.push(JSON.parse(line)) });
  const h = issuingHarness({
    logger,
    attackThresholds: { callbackFailures },
    taxAuthority: { client: new FakeTaxAuthority(), box, stateSecret: 'state-secret-for-tests', accountingSoftwareNumber: 987654321 },
  });
  return { h, authEvents: () => lines.filter((l) => l.event === 'auth_event') };
}

const forge = (h: ReturnType<typeof harness>['h'], headers: Record<string, string> = FROM) => h.app.request('/v1/issuing/tax-authority/callback?code=good-code&state=not.valid', { headers });

describe('forged Tax Authority callbacks (MUT-710 gap 3)', () => {
  it('each forged state writes one connect_failed line with no person and no token', async () => {
    const { h, authEvents } = harness();
    await forge(h);
    const lines = authEvents().filter((l) => l.kind === 'tax_authority.connect_failed');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ userId: null, outcome: 'bad_state' });
    expect(JSON.stringify(lines[0])).not.toContain('good-code');
    expect(JSON.stringify(lines[0])).not.toContain('not.valid');
  });

  it('a burst from one address opens one incident and logs attack_suspected once', async () => {
    const { h, authEvents } = harness(3);
    for (let i = 0; i < 5; i += 1) await forge(h);
    const suspected = authEvents().filter((l) => l.kind === 'security.attack_suspected');
    expect(suspected).toHaveLength(1);
    expect(suspected[0]).toMatchObject({ outcome: 'callback:3' });
    const open = await h.store.security.listIncidents({ open: true, limit: 10 });
    expect(open.map((i) => i.kind)).toEqual(['tax_authority_callback_forged']);
    expect(open[0]?.severity).toBe('high');
  });

  it('another address is counted on its own, and a bare visit with no state or code is not counted', async () => {
    const { h, authEvents } = harness(3);
    await forge(h);
    await forge(h);
    await forge(h, { 'x-forwarded-for': '198.51.100.4' });
    await h.app.request('/v1/issuing/tax-authority/callback', { headers: FROM });
    expect(authEvents().filter((l) => l.kind === 'security.attack_suspected')).toHaveLength(0);
    expect(authEvents().filter((l) => l.kind === 'tax_authority.connect_failed')).toHaveLength(3);
  });

  it('MUT-2413: a state edited to claim the phone app answers the plain page and is counted as forged', async () => {
    const { h, authEvents } = harness();
    const body = Buffer.from(JSON.stringify({ profileId: 'p1', userId: 'u1', expiresAt: h.now().getTime() + 60_000, app: true })).toString('base64url');
    const res = await h.app.request(`/v1/issuing/tax-authority/callback?code=good-code&state=${body}.bm90LXRoZS1tYWM`, { headers: FROM });
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
    expect(authEvents().filter((l) => l.kind === 'tax_authority.connect_failed')).toHaveLength(1);
  });
});
