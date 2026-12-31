import { describe, expect, it } from 'vitest';
import catalogFile from '../catalog.json' with { type: 'json' };
import { CLIENT_DETECTORS, MOMENT_CLASSES, MOMENTS_CATALOG, momentForConsent, momentForPromptKey, momentsCatalogProblems, serverDecides } from '../catalog.js';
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
    expect(alone).toEqual(['accountant.message', 'ask.invite_accountant', 'ask.receipt_ai_home', 'ask.receipt_ai_start', 'consent.usage_analytics', 'push.accountant_accepted', 'push.accountant_message', 'push.accountant_request', 'push.accountant_request_accepted', 'push.approvals_waiting', 'push.business_paper_expiring', 'push.claude_review', 'push.daily_checkin', 'push.document_request', 'push.document_request_answered', 'push.document_sent_back', 'push.expense_decided', 'push.form101_sent', 'push.invoices_arrived', 'push.member_joined', 'push.payroll_hours_filed', 'push.period_ready', 'push.period_taken', 'push.quote_accepted', 'push.quote_changes_asked', 'push.receipts_asked', 'push.receipts_ready', 'tip.bank_texts', 'tip.claude', 'tip.co_owners', 'tip.invoicing', 'tip.malafat', 'tip.portal', 'tip.scan', 'tip.tax_authority', 'tip.widgets']);
  });

  it('P16 (MUT-1647): the AI reading ask is three moments on the one receiptAi key; the review one is inline and named by the review', () => {
    const asks = MOMENTS_CATALOG.moments.filter((m) => m.source.kind === 'prompt' && m.source.key === 'receiptAi');
    expect(asks.map((m) => [m.id, m.interrupting, serverDecides(m), m.goal])).toEqual([
      ['ask.receipt_ai_start', true, true, 'receipt_ai_on'],
      ['ask.receipt_ai_review', false, false, 'receipt_ai_on'],
      ['ask.receipt_ai_home', true, true, 'receipt_ai_on'],
    ]);
  });

  it('MUT-2526: the approval loop’s two endings are phone-only, never interrupting, detected by the phone', () => {
    for (const id of ['notice.expense_sent', 'notice.approvals_cleared']) {
      expect(MOMENTS_CATALOG.moments.find((m) => m.id === id)).toMatchObject({ class: 'service', surfaces: ['phone'], interrupting: false, source: { kind: 'client' } });
    }
  });

  it('MUT-2381: the marketing-email ask is a consent moment of the sign-up flow, never decided by the server alone', () => {
    const entry = MOMENTS_CATALOG.moments.find((m) => m.id === 'ask.marketing_email')!;
    expect([entry.class, entry.surfaces, serverDecides(entry)]).toEqual(['consent', ['phone', 'portal'], false]);
  });

  it('only a windowed prompt key may back more than one moment', () => {
    const twice = { version: '9.9.9', classes: [...MOMENT_CLASSES], moments: [0, 1].map((i) => ({ id: `ask.rhythm_${i}`, class: 'service', surfaces: ['portal'], interrupting: true, source: { kind: 'prompt', key: 'rhythm', scope: 'profile' } })) };
    expect(momentsCatalogProblems(twice).join('\n')).toMatch(/prompt:rhythm already belongs to another moment/);
  });

  it('uses every client detector it lists (no dead detector for the clients to implement)', () => {
    const used = new Set(MOMENTS_CATALOG.moments.flatMap((m) => (m.source.kind === 'client' ? [m.source.detector] : [])));
    expect([...CLIENT_DETECTORS].sort()).toEqual([...used].sort());
  });
});
