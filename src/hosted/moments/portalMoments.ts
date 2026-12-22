/**
 * MUT-1226 (epic MUT-1222, ADR-441, ADR-443): what the portal can render, and when. Pure, so every rule is a unit test.
 *
 * The server's catalog (`server/src/moments/catalog.json`) lists every moment; the portal may not import server code, so
 * the portal-surface ids sit here, held to the catalog by `__tests__/portalMoments.test.ts`. The portal renders six of them
 * today, each with the component it always had (no visual change); the rest are named in `exclude` so the arbiter never
 * picks what this page cannot draw. MUT-609 adds the invite-your-accountant offer, which the server alone decides.
 */

export type MomentSlot = 'after_save' | 'idle' | 'launch';

/** Every catalog moment with `portal` among its surfaces and `interrupting`, in catalog order. */
export const PORTAL_SURFACE_MOMENT_IDS = [
  'gate.terms',
  'gate.closing',
  'consent.usage_analytics',
  'ask.receipt_ai_start',
  'ask.receipt_ai_home',
  // MUT-2381: a step of the sign-up flow (`marketingEmailAsk` on Me), never drawn by the arbiter.
  'ask.marketing_email',
  'ask.rhythm',
  'ask.daily_checkin',
  'notice.plan_limit',
  'accountant.message',
  'celebration.milestone',
  'celebration.pilot_milestone',
  'tip.scan',
  'ask.passkey',
  'ask.second_way_in',
  'tip.malafat',
  'tip.co_owners',
  'tip.tax_authority',
  'tip.claude',
  'tip.invoicing',
  'ask.invite_accountant',
  'ask.business_type',
  'notice.trial',
  'notice.pilot_recap',
  'notice.pilot_starter',
] as const;

/** MUT-609: the invite-your-accountant offer, a tip-shaped card the server decides (`inviteAccountantEligible`). */
export const INVITE_ACCOUNTANT_ID = 'ask.invite_accountant';

/** Where a moment's answer is stored: `consent` keeps PUT /v1/me/consents, `prompt` the ADR-383 key, `client` only the ledger. */
export type MomentSourceKind = 'consent' | 'prompt' | 'client';

export interface PortalMomentDef {
  id: string;
  source: MomentSourceKind;
  /** The drawer or sheet is the moment itself: an open drawer does not hide it. */
  overlayOk: boolean;
  /** False for a moment only the server can detect (MUT-609): the portal never names it as a candidate. Absent = named when drawable. */
  named?: boolean;
}

/** The moments the portal draws (ticket scope). The tip moments are matched by their `tip.` prefix. */
export const PORTAL_MOMENTS: readonly PortalMomentDef[] = [
  { id: 'consent.usage_analytics', source: 'consent', overlayOk: true },
  { id: 'ask.daily_checkin', source: 'prompt', overlayOk: false },
  { id: 'tip.scan', source: 'prompt', overlayOk: false },
  // MUT-1209: the catalog tips the portal draws with the same card (title, body, Show me how when the server names a guide).
  { id: 'tip.malafat', source: 'prompt', overlayOk: false },
  { id: 'tip.co_owners', source: 'prompt', overlayOk: false },
  { id: 'tip.tax_authority', source: 'prompt', overlayOk: false },
  { id: 'tip.claude', source: 'prompt', overlayOk: false },
  { id: 'tip.invoicing', source: 'prompt', overlayOk: false },
  { id: INVITE_ACCOUNTANT_ID, source: 'prompt', overlayOk: false, named: false },
  { id: 'ask.passkey', source: 'client', overlayOk: false },
  { id: 'ask.business_type', source: 'client', overlayOk: false },
  { id: 'notice.trial', source: 'client', overlayOk: true },
  // MUT-1697: the recap sheet at 7 days and the "now on Starter" sheet are drawers themselves, so an open drawer does not hide them.
  { id: 'notice.pilot_recap', source: 'client', overlayOk: true },
  { id: 'notice.pilot_starter', source: 'client', overlayOk: true },
  { id: 'celebration.pilot_milestone', source: 'client', overlayOk: false },
  // MUT-1647: the AI reading ask's start screen and Home drawer; the server decides which approach is due (one counter).
  { id: 'ask.receipt_ai_start', source: 'prompt', overlayOk: true, named: false },
  { id: 'ask.receipt_ai_home', source: 'prompt', overlayOk: true, named: false },
];

/** Every feature tip the portal draws: wherever a tip can draw, any of them can (the server offers at most one). */
export const PORTAL_TIP_IDS: readonly string[] = PORTAL_MOMENTS.filter((m) => m.id.startsWith('tip.')).map((m) => m.id);

export const portalMomentOf = (id: string): PortalMomentDef | undefined => PORTAL_MOMENTS.find((m) => m.id === id);

/** What each moment's own component says right now, before the arbiter and the page position are applied. */
export interface RenderFacts {
  onHome: boolean;
  homeView: 'todo' | 'in-out';
  /** The profile the page is under (`/p/$profileId`), or null: a profile ask is requested for it. */
  profileId: string | null;
  /** A drawer or dialog is open over the page (URL overlay keys or a drawer in the DOM). */
  drawerOpen: boolean;
  /** MUT-1115's own rule for the usage ask, without the drawer check: the server says ask, on Home, not signed out. */
  usageAsk: boolean;
  /** The passkey card's own rule (`passkeySuggestionShows`). */
  passkeyDue: boolean;
  /** MUT-1409: the business-type card's own rule (`typePromptDue`): an owned business profile still MISSING its type. */
  businessTypeDue: boolean;
  /** The daily check-in card's own rule (`offerDue`). */
  checkinOfferDue: boolean;
  /** MUT-418's first-run trial step is due (`trialWelcomeDue`) and a profile is open. */
  trialWelcomeDue: boolean;
  /** MUT-1697: the `pilot_recap_due` detector (`pilotRecapSheetOf`): PILOT_END on, a pilot in d7..end with a recap to show. */
  pilotRecapDue: boolean;
  /** MUT-1697 M2: the `pilot_starter_due` detector (`pilotStarterSheetOf`): PILOT_END on and the pilot's grace is over. */
  pilotStarterDue: boolean;
  /** A pilot milestone is waiting to be celebrated. */
  pilotQueued: boolean;
  /** MUT-1647: `/v1/me` says the AI reading ask due now is the start screen, or the Home drawer (signed in, not local). */
  receiptAiStart: boolean;
  receiptAiHome: boolean;
  /** The save confirmation is on screen: a celebration waits for its Done. */
  saving: boolean;
}

/**
 * The moments this page could draw right now. `ignoreDrawer` is for the `after_save` request, made while the drawer that
 * saved is still open and about to close; `afterSave` lets the tip card draw on any page (it floats over the page).
 */
export function renderableNow(facts: RenderFacts, options: { ignoreDrawer?: boolean; afterSave?: boolean } = {}): ReadonlySet<string> {
  const free = options.ignoreDrawer === true || !facts.drawerOpen;
  const out = new Set<string>();
  if (facts.usageAsk) out.add('consent.usage_analytics');
  if (facts.trialWelcomeDue && free) out.add('notice.trial');
  if (facts.pilotRecapDue && free) out.add('notice.pilot_recap');
  if (facts.pilotStarterDue && free) out.add('notice.pilot_starter');
  if (facts.pilotQueued && !facts.saving && free) out.add('celebration.pilot_milestone');
  // MUT-1248: after a save the tip is a card over whichever page the save was on; idle it is Home's notice.
  if (options.afterSave === true && free) for (const id of PORTAL_TIP_IDS) out.add(id);
  // MUT-609: the offer takes the same two places a tip does, on a page under a profile.
  if (facts.profileId !== null && free && (options.afterSave === true || facts.onHome)) out.add(INVITE_ACCOUNTANT_ID);
  if (facts.onHome && free) {
    if (facts.receiptAiStart) out.add('ask.receipt_ai_start');
    if (facts.receiptAiHome) out.add('ask.receipt_ai_home');
    for (const id of PORTAL_TIP_IDS) out.add(id);
    if (facts.passkeyDue) out.add('ask.passkey');
    if (facts.businessTypeDue) out.add('ask.business_type');
    if (facts.checkinOfferDue && facts.homeView === 'todo') out.add('ask.daily_checkin');
  }
  return out;
}

/** The client-detected moments among the renderable ones: the ids the server cannot know are due, so we name them. */
export function candidatesOf(renderable: ReadonlySet<string>): string[] {
  return PORTAL_MOMENTS.filter((m) => m.source !== 'consent' && m.named !== false && !m.id.startsWith('tip.') && renderable.has(m.id)).map((m) => m.id);
}

/** Every portal-surface moment that cannot be drawn now (or was already skipped this page load), sorted, for `exclude`. */
export function exclusionsOf(renderable: ReadonlySet<string>, skipped: ReadonlySet<string> = new Set()): string[] {
  return PORTAL_SURFACE_MOMENT_IDS.filter((id) => !renderable.has(id) || skipped.has(id)).sort();
}

/**
 * The feature-prompt id a `tip.*` moment draws, as the copy deck names it (`feature.scan` → `scan`, `feature.co-owners` →
 * `coOwners`), or null for a moment that is not a feature tip.
 */
export function tipIdOf(source: { key?: string } | undefined): string | null {
  const key = source?.key;
  if (key === undefined || !key.startsWith('feature.')) return null;
  return key.slice('feature.'.length).replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}
