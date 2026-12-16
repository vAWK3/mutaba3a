// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PORTAL_MOMENTS, PORTAL_SURFACE_MOMENT_IDS, PORTAL_TIP_IDS, candidatesOf, exclusionsOf, renderableNow, tipIdOf, type RenderFacts } from '../portalMoments';

/**
 * MUT-1226 (ADR-443): the portal's list of moments held to the server's catalog, and what each one's own rule says. The
 * portal may not import server code, so the catalog is read as a file here.
 */
const catalog = JSON.parse(readFileSync('server/src/moments/catalog.json', 'utf8')) as {
  moments: Array<{ id: string; surfaces: string[]; interrupting: boolean; source: { kind: string; key?: string } }>;
};

const NOTHING: RenderFacts = { profileId: null, onHome: true, homeView: 'todo', drawerOpen: false, usageAsk: false, passkeyDue: false, businessTypeDue: false, checkinOfferDue: false, trialWelcomeDue: false, pilotRecapDue: false, pilotStarterDue: false, pilotQueued: false, saving: false, receiptAiStart: false, receiptAiHome: false };
const facts = (over: Partial<RenderFacts>): RenderFacts => ({ ...NOTHING, ...over });
/** MUT-1209: every feature tip the portal draws, in catalog order. */
const TIPS = ['tip.scan', 'tip.malafat', 'tip.co_owners', 'tip.tax_authority', 'tip.claude', 'tip.invoicing'];

describe('the portal moment list against the catalog', () => {
  it('names every interrupting portal-surface catalog moment, in catalog order (a new one fails here until the portal says what it does)', () => {
    const ids = catalog.moments.filter((m) => m.surfaces.includes('portal') && m.interrupting).map((m) => m.id);
    expect([...PORTAL_SURFACE_MOMENT_IDS]).toEqual(ids);
  });

  it('draws only moments the catalog lists on the portal, with the source kind the catalog gives (tips are prompts)', () => {
    for (const moment of PORTAL_MOMENTS) {
      const entry = catalog.moments.find((m) => m.id === moment.id);
      expect(entry, moment.id).toBeDefined();
      expect(PORTAL_SURFACE_MOMENT_IDS as readonly string[]).toContain(moment.id);
      expect(entry!.source.kind, moment.id).toBe(moment.source);
    }
  });
});

describe('MUT-1209: the catalog tips the portal draws', () => {
  it('draws every portal feature tip of the catalog, each with a title and a body in Arabic, English and Hebrew', () => {
    const portalTips = catalog.moments.filter((m) => m.surfaces.includes('portal') && m.source.key?.startsWith('feature.')).map((m) => m.id);
    expect([...PORTAL_TIP_IDS]).toEqual(portalTips);
    expect([...PORTAL_TIP_IDS]).toEqual(TIPS);
    for (const locale of ['ar', 'en', 'he']) {
      const tips = (JSON.parse(readFileSync(`src/hosted/i18n/${locale}.json`, 'utf8')) as { hosted: { tips: Record<string, { title?: string; body?: string }> } }).hosted.tips;
      for (const id of PORTAL_TIP_IDS) {
        const tipId = tipIdOf(catalog.moments.find((m) => m.id === id)!.source)!;
        expect(tips[tipId]?.title, `${locale} ${tipId}`).toBeTruthy();
        expect(tips[tipId]?.body, `${locale} ${tipId}`).toBeTruthy();
      }
    }
  });
});

describe('renderableNow: each ask’s own rule, then the page', () => {
  it('draws nothing when nothing is due', () => {
    expect([...renderableNow(NOTHING)]).toEqual(TIPS);
    expect(candidatesOf(renderableNow(NOTHING))).toEqual([]);
  });

  it('names a client-detected ask only while it is due and the page can draw it', () => {
    const due = renderableNow(facts({ passkeyDue: true, checkinOfferDue: true }));
    expect(candidatesOf(due)).toEqual(['ask.daily_checkin', 'ask.passkey']);
    expect(candidatesOf(renderableNow(facts({ passkeyDue: true, onHome: false })))).toEqual([]);
    expect(candidatesOf(renderableNow(facts({ checkinOfferDue: true, homeView: 'in-out' })))).toEqual([]);
  });

  it('MUT-1409: the business-type card is named while an owned business profile has no type, on idle Home only', () => {
    expect(candidatesOf(renderableNow(facts({ businessTypeDue: true })))).toEqual(['ask.business_type']);
    expect(candidatesOf(renderableNow(facts({ businessTypeDue: true, onHome: false })))).toEqual([]);
    expect(candidatesOf(renderableNow(facts({ businessTypeDue: true, drawerOpen: true })))).toEqual([]);
    expect(renderableNow(facts({ businessTypeDue: false })).has('ask.business_type')).toBe(false);
  });

  it('MUT-1248: after a save the tip can draw on any page (it is a card over the page); idle it is Home’s only', () => {
    expect([...renderableNow(facts({ onHome: false }))]).toEqual([]);
    expect([...renderableNow(facts({ onHome: false }), { afterSave: true })]).toEqual(TIPS);
    expect([...renderableNow(facts({ onHome: false, drawerOpen: true }), { afterSave: true })]).toEqual([]);
    expect([...renderableNow(facts({ onHome: false, drawerOpen: true }), { afterSave: true, ignoreDrawer: true })]).toEqual(TIPS);
  });

  it('MUT-609: the invite offer needs a page under a profile, draws on idle Home or after a save, and is never named as a candidate', () => {
    expect(renderableNow(NOTHING).has('ask.invite_accountant')).toBe(false);
    const under = facts({ profileId: 'p1' });
    expect(renderableNow(under).has('ask.invite_accountant')).toBe(true);
    expect(renderableNow(facts({ profileId: 'p1', onHome: false })).has('ask.invite_accountant')).toBe(false);
    expect(renderableNow(facts({ profileId: 'p1', onHome: false }), { afterSave: true }).has('ask.invite_accountant')).toBe(true);
    expect(renderableNow(facts({ profileId: 'p1', drawerOpen: true })).has('ask.invite_accountant')).toBe(false);
    expect(candidatesOf(renderableNow(under))).toEqual([]);
  });

  it('an open drawer hides the in-page asks and the celebration; the usage ask is its own sheet, so it only needs its own rule', () => {
    const open = renderableNow(facts({ drawerOpen: true, passkeyDue: true, pilotQueued: true, usageAsk: true, trialWelcomeDue: true }));
    expect([...open].sort()).toEqual(['consent.usage_analytics']);
    // the request made at Confirm sees the page as it will be once the drawer that saved has closed
    const afterClose = renderableNow(facts({ drawerOpen: true, passkeyDue: true, pilotQueued: true }), { ignoreDrawer: true });
    expect([...afterClose].sort()).toEqual(['ask.passkey', 'celebration.pilot_milestone', ...TIPS].sort());
  });

  it('a celebration waits for the save confirmation’s Done', () => {
    expect(renderableNow(facts({ pilotQueued: true, saving: true })).has('celebration.pilot_milestone')).toBe(false);
    expect(renderableNow(facts({ pilotQueued: true, onHome: false })).has('celebration.pilot_milestone')).toBe(true);
  });

  it('the first-run trial step needs no Home, only no drawer', () => {
    expect(renderableNow(facts({ trialWelcomeDue: true, onHome: false })).has('notice.trial')).toBe(true);
    expect(renderableNow(facts({ trialWelcomeDue: true, drawerOpen: true })).has('notice.trial')).toBe(false);
  });
});

describe('what the page tells the arbiter', () => {
  it('excludes every portal moment it cannot draw now, sorted, and what was already spent this page load', () => {
    const exclude = exclusionsOf(renderableNow(facts({ usageAsk: true })), new Set(['tip.scan']));
    expect(exclude).not.toContain('consent.usage_analytics');
    expect(exclude).toContain('tip.scan');
    expect(exclude).toContain('accountant.message');
    expect(exclude).toEqual([...exclude].sort());
    expect(exclusionsOf(renderableNow(NOTHING))).toEqual(PORTAL_SURFACE_MOMENT_IDS.filter((id) => !TIPS.includes(id)).sort());
  });

  it('stays under the endpoint’s 1000-character limit with every id excluded', () => {
    expect(exclusionsOf(new Set()).join(',').length).toBeLessThan(1000);
  });

  it('reads the feature tip id from a prompt key', () => {
    expect(tipIdOf({ key: 'feature.scan' })).toBe('scan');
    expect(tipIdOf({ key: 'feature.bank-texts' })).toBe('bankTexts');
    expect(tipIdOf({ key: 'feature.co-owners' })).toBe('coOwners');
    expect(tipIdOf({ key: 'feature.tax-authority' })).toBe('taxAuthority');
    expect(tipIdOf({ key: 'dailyCheckin' })).toBeNull();
    expect(tipIdOf(undefined)).toBeNull();
  });
});

describe('AC5: nothing a person already answered or hid is offered again', () => {
  const answered: Array<[string, Partial<RenderFacts>, string]> = [
    ['usage ask answered (the server says do not ask)', { usageAsk: false }, 'consent.usage_analytics'],
    ['passkey hidden or added (the server says not due)', { passkeyDue: false }, 'ask.passkey'],
    ['daily check-in on, answered or too early (offerDue false)', { checkinOfferDue: false }, 'ask.daily_checkin'],
    ['first-run trial step answered on any device', { trialWelcomeDue: false }, 'notice.trial'],
    ['the business type is answered or put off (the server says not MISSING)', { businessTypeDue: false }, 'ask.business_type'],
    ['no pilot milestone waiting', { pilotQueued: false }, 'celebration.pilot_milestone'],
    ['MUT-1647: the AI reading ask is not the start screen now', { receiptAiStart: false }, 'ask.receipt_ai_start'],
    ['MUT-1647: the AI reading ask is not the Home drawer now', { receiptAiHome: false }, 'ask.receipt_ai_home'],
  ];
  it.each(answered)('%s: not renderable, so excluded and never named', (_label, state, id) => {
    const renderable = renderableNow(facts(state));
    expect(renderable.has(id)).toBe(false);
    expect(candidatesOf(renderable)).not.toContain(id);
    expect(exclusionsOf(renderable)).toContain(id);
  });
});

describe('MUT-1647: the AI reading ask over Home (PT6, PT11)', () => {
  it('draws the start screen or the Home drawer only on Home with nothing open, and never names them (the server decides)', () => {
    expect(renderableNow(facts({ receiptAiStart: true })).has('ask.receipt_ai_start')).toBe(true);
    expect(renderableNow(facts({ receiptAiHome: true })).has('ask.receipt_ai_home')).toBe(true);
    expect(renderableNow(facts({ receiptAiHome: true, onHome: false })).has('ask.receipt_ai_home')).toBe(false);
    expect(renderableNow(facts({ receiptAiHome: true, drawerOpen: true })).has('ask.receipt_ai_home')).toBe(false);
    expect(candidatesOf(renderableNow(facts({ receiptAiStart: true, receiptAiHome: true })))).toEqual([]);
  });

  it('the inline review ask is not an arbiter moment on the portal', () => {
    expect(PORTAL_SURFACE_MOMENT_IDS as readonly string[]).not.toContain('ask.receipt_ai_review');
  });
});
