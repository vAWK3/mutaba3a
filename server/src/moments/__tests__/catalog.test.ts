import { describe, expect, it } from 'vitest';
import catalogFile from '../catalog.json' with { type: 'json' };
import { CLIENT_DETECTORS, MOMENTS_CATALOG, momentForConsent, momentForPromptKey, momentsCatalogProblems, serverDecides } from '../catalog.js';
import { FEATURE_CATALOG, featureKey } from '../../prompts/feature-catalog.js';

/** MUT-1224 (ADR-441): the catalog's own rules and its cross-checks against ADR-383 and ADR-386. */
const clone = () => JSON.parse(JSON.stringify(catalogFile)) as { moments: Array<Record<string, unknown>> } & Record<string, unknown>;

describe('moments catalog', () => {
  it('is valid as shipped', () => {
    expect(momentsCatalogProblems(catalogFile)).toEqual([]);
    expect(MOMENTS_CATALOG.moments.length).toBeGreaterThanOrEqual(24);
  });

  it('fails on a prompt key with no ADR-383 policy, or of the wrong scope', () => {
    const raw = clone();
    raw.moments.push({ id: 'tip.nothing', class: 'discovery', surfaces: ['phone'], interrupting: true, source: { kind: 'prompt', key: 'nothing', scope: 'user' } });
    raw.moments.push({ id: 'ask.rhythm_user', class: 'service', surfaces: ['phone'], interrupting: true, source: { kind: 'prompt', key: 'feature.x', scope: 'profile' } });
    const problems = momentsCatalogProblems(raw);
    expect(problems.some((p) => p.includes('tip.nothing') && p.includes('no ADR-383 policy'))).toBe(true);
    expect(problems.some((p) => p.includes('ask.rhythm_user') && p.includes('user-scoped'))).toBe(true);
  });

  it('fails on a consent id that is not in the consent catalog, and on a device consent the server would decide', () => {
    const raw = clone();
    raw.moments.push({ id: 'consent.nothing', class: 'consent', surfaces: ['phone'], interrupting: true, source: { kind: 'consent', consentId: 'nothing' } });
    const desk = raw.moments.find((m) => m.id === 'consent.notifications_desk')!;
    desk.source = { kind: 'consent', consentId: 'notifications_desk' };
    const problems = momentsCatalogProblems(raw);
    expect(problems.some((p) => p.includes('consent.nothing'))).toBe(true);
    expect(problems.some((p) => p.includes('consent.notifications_desk') && p.includes('needsCandidate'))).toBe(true);
  });

  it('fails on an unknown client detector, a duplicate id, a class order change and a free non-celebration', () => {
    const raw = clone();
    raw.moments.push({ id: 'gate.nothing', class: 'required', surfaces: ['phone'], interrupting: true, source: { kind: 'client', detector: 'nothing' } });
    expect(momentsCatalogProblems(raw).length).toBeGreaterThan(0);
    const dup = clone();
    dup.moments.push({ ...dup.moments[0]!, source: { kind: 'client', detector: 'trial' } });
    expect(momentsCatalogProblems(dup).some((p) => p.includes('duplicate id'))).toBe(true);
    const order = clone();
    order.classes = ['consent', 'required', 'service', 'accountant', 'celebration', 'discovery', 'commercial'];
    expect(momentsCatalogProblems(order).some((p) => p.includes('classes'))).toBe(true);
    const free = clone();
    free.moments.find((m) => m.id === 'tip.scan')!.freeInSaveConfirmation = true;
    expect(momentsCatalogProblems(free).some((p) => p.includes('only a celebration'))).toBe(true);
  });

  it('maps every MUT-611 feature prompt and the ADR-383 asks to a moment', () => {
    for (const entry of FEATURE_CATALOG) expect(momentForPromptKey(featureKey(entry.id)), entry.id).not.toBeNull();
    // MUT-1229: the feature catalog names the moment it is, and that moment sits on the ladder.
    for (const entry of FEATURE_CATALOG) {
      expect(momentForPromptKey(featureKey(entry.id))?.id, entry.id).toBe(entry.momentId);
      expect(momentForPromptKey(featureKey(entry.id))?.ladder, entry.id).toBeDefined();
    }
    for (const key of ['rhythm', 'inviteAccountant', 'notifications', 'dailyCheckin']) expect(momentForPromptKey(key), key).not.toBeNull();
    expect(momentForConsent('usage_analytics')?.id).toBe('consent.usage_analytics');
  });

  it('only feature tips, person consents, server detectors and the invite offer (MUT-609) are decided by the server alone', () => {
    const alone = MOMENTS_CATALOG.moments.filter(serverDecides).map((m) => m.id).sort();
    expect(alone).toEqual(['accountant.message', 'ask.invite_accountant', 'consent.usage_analytics', 'push.accountant_accepted', 'push.accountant_message', 'push.accountant_request', 'push.accountant_request_accepted', 'push.daily_checkin', 'push.form101_sent', 'push.period_ready', 'push.receipts_asked', 'push.receipts_ready', 'tip.bank_texts', 'tip.claude', 'tip.co_owners', 'tip.invoicing', 'tip.malafat', 'tip.portal', 'tip.scan', 'tip.tax_authority', 'tip.widgets']);
  });

  it('uses every client detector it lists (no dead detector for the clients to implement)', () => {
    const used = new Set(MOMENTS_CATALOG.moments.flatMap((m) => (m.source.kind === 'client' ? [m.source.detector] : [])));
    expect([...CLIENT_DETECTORS].sort()).toEqual([...used].sort());
  });
});
