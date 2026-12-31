import { z } from 'zod';
import catalogFile from './catalog.json' with { type: 'json' };
import { CONSENT_CATALOG, consentEntry, type ConsentCatalog } from '../consent/catalog.js';
import { promptPolicy } from '../prompts/policy.js';
import { LadderRuleSchema } from './ladder.js';

/**
 * MUT-1224 (epic MUT-1222, ADR-441): the one moments catalog. Every interrupting ask, tip, celebration, gate and push the
 * product can put in front of a person is one entry here, so one arbiter can choose between them and one ledger can
 * count them. `catalog.json` beside this file is canonical; the portal imports it from here and the phone keeps a
 * byte-identical copy pinned by sha256 (`scripts/__tests__/moments-catalog.test.ts`). How to add a moment:
 * `docs/moments/README.md`.
 *
 * Per-ask state is not here and does not move (ADR-441 d2): `prompt` moments read ADR-383's `prompts` JSON by their
 * key, `consent` moments read `consent_answers` through ADR-386's `shouldAsk`, `client` moments are detected by a client
 * and sent as candidates, `server` moments are detected here (`eligibility.ts`).
 *
 * Validated when this module loads (shape, then cross-checks against the prompt policies and the consent catalog), so a
 * broken catalog stops the server at boot rather than answering wrongly.
 */
export const MOMENT_CLASSES = ['required', 'consent', 'service', 'accountant', 'celebration', 'discovery', 'commercial'] as const;
export type MomentClass = (typeof MOMENT_CLASSES)[number];
export const MOMENT_SURFACES = ['phone', 'portal', 'push'] as const;
export type MomentSurface = (typeof MOMENT_SURFACES)[number];

/** Higher first: a lower rank wins (`choose.ts`). */
export const CLASS_RANK: Readonly<Record<MomentClass, number>> = Object.fromEntries(MOMENT_CLASSES.map((c, i) => [c, i])) as Record<MomentClass, number>;

/**
 * Detectors a client implements. The phone and the portal each keep the list of the detectors they implement; a test in
 * each client fails when a catalog `client` detector for its surface has no implementation there.
 */
export const CLIENT_DETECTORS = [
  'update_forced',
  'update_soft',
  'terms',
  'closing',
  'app_lock_unlock',
  'app_lock_offer',
  'plan_limit',
  'backoff_line',
  'get_started',
  'local_reminder',
  'milestone',
  'streak',
  'pilot_milestone',
  'passkey_suggestion',
  'second_way_in',
  'issue_offer',
  'trial',
  'business_type_missing',
  // MUT-1209: the phone's voice card (Add to Siri, a spoken preview).
  'voice_onboarding',
  // MUT-1696 (epic MUT-1101): the pilot-end sheets. The recap at 7 days and "now on Starter" once the grace is over; both dark behind PILOT_END.
  'pilot_recap_due',
  'pilot_starter_due',
  'joined_business',
  // MUT-2526 (epic MUT-2509): the approval loop's endings, inside the sheet that ends it.
  'expense_sent',
  'approvals_cleared',
] as const;
/** Detectors the server implements (`eligibility.ts` for in-app ones; the sweep itself for pushes). */
export const SERVER_DETECTORS = ['accountant_message', 'accountant_message_push', 'daily_checkin_sweep', 'receipts_ready_push', 'accountant_accepted_push', 'accountant_request_push', 'accountant_request_accepted_push', 'receipts_asked_push', 'period_ready_push', 'form101_sent_push', 'quote_accepted_push', 'quote_changes_asked_push', 'business_paper_expiring_push', 'claude_review_push', 'approvals_waiting_push', 'expense_decided_push', 'member_joined_push', 'period_taken_push', 'invoices_arrived_push', 'document_request_push', 'document_sent_back_push', 'payroll_hours_filed_push', 'document_request_answered_push'] as const;

const ID = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;

const SourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('prompt'), key: z.string().min(1).max(48), scope: z.enum(['user', 'profile']), needsCandidate: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal('consent'), consentId: z.string().min(1).max(48), needsCandidate: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal('client'), detector: z.enum(CLIENT_DETECTORS) }).strict(),
  z.object({ kind: z.literal('server'), detector: z.enum(SERVER_DETECTORS) }).strict(),
]);

const EntrySchema = z
  .object({
    id: z.string().max(64).regex(ID, 'id must be <family>.<name>, lower snake case'),
    class: z.enum(MOMENT_CLASSES),
    surfaces: z.array(z.enum(MOMENT_SURFACES)).min(1),
    /** Covers what the person was doing (a sheet, a card in the save confirmation, a full-screen gate). Only these spend the in-app budget. */
    interrupting: z.boolean(),
    source: SourceSchema,
    /** The tip group "Fewer like this" lowers (MUT-1231). */
    group: z.string().regex(/^[a-z][A-Za-z]*$/).optional(),
    /** What a person doing the thing looks like (MUT-1232 counts it). */
    goal: z.string().regex(/^[a-z][a-z_]*$/).optional(),
    goalWindowDays: z.number().int().min(1).max(90).optional(),
    /** Dropped this many days after it was first eligible (a `suppressed` row, reason `expired`). */
    expiryDays: z.number().int().min(1).max(365).optional(),
    /** Basel 2026-12-04: shown inside the save confirmation it spends nothing; in its own sheet it spends like the rest. */
    freeInSaveConfirmation: z.boolean().optional(),
    /**
     * MUT-1233: a discovery tip for a feature the month's product-news issue covers waits this many days after the issue was sent
     * (`sentAt`): the email introduces the feature first. Feature tips only.
     */
    newsHoldDays: z.number().int().min(1).max(30).optional(),
    /** MUT-1229: where the discovery moment sits on the feature ladder (`ladder.ts`): prerequisites and the feature that means it is used. */
    ladder: LadderRuleSchema.optional(),
  })
  .strict();

const CatalogSchema = z
  .object({
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    classes: z.array(z.enum(MOMENT_CLASSES)),
    moments: z.array(EntrySchema).min(1),
  })
  .strict();

export type MomentEntry = z.infer<typeof EntrySchema>;
export type MomentSource = MomentEntry['source'];
export interface MomentsCatalog {
  readonly version: string;
  readonly moments: readonly MomentEntry[];
}

/** Every problem with a catalog, as readable lines; empty means valid. Exported for the catalog test. */
export function momentsCatalogProblems(raw: unknown, consents: ConsentCatalog = CONSENT_CATALOG): string[] {
  const parsed = CatalogSchema.safeParse(raw);
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
  const catalog = parsed.data;
  const problems: string[] = [];
  if (catalog.classes.join() !== MOMENT_CLASSES.join()) problems.push(`classes must be exactly ${MOMENT_CLASSES.join(' > ')} (the order is the rank)`);
  const ids = new Set<string>();
  const sources = new Set<string>();
  for (const entry of catalog.moments) {
    const at = entry.id;
    if (ids.has(at)) problems.push(`${at}: duplicate id`);
    ids.add(at);
    if (new Set(entry.surfaces).size !== entry.surfaces.length) problems.push(`${at}: surfaces repeat`);
    const { source } = entry;
    const sourceKey = source.kind === 'prompt' ? `prompt:${source.key}` : source.kind === 'consent' ? `consent:${source.consentId}` : `${source.kind}:${source.detector}`;
    // MUT-1647: a windowed prompt key (one counter, several approaches) may back one moment per approach.
    const shared = source.kind === 'prompt' && promptPolicy(source.key)?.windowDays !== undefined;
    if (sources.has(sourceKey) && !shared) problems.push(`${at}: ${sourceKey} already belongs to another moment`);
    sources.add(sourceKey);
    if (source.kind === 'prompt') {
      const policy = promptPolicy(source.key);
      if (!policy) problems.push(`${at}: prompt key ${source.key} has no ADR-383 policy (prompts/policy.ts)`);
      else if (policy.scope !== source.scope) problems.push(`${at}: prompt key ${source.key} is ${policy.scope}-scoped, not ${source.scope}`);
    }
    if (source.kind === 'consent') {
      const consent = consentEntry(source.consentId, consents);
      if (!consent) problems.push(`${at}: consent ${source.consentId} is not in consent/catalog.json`);
      else if (consent.scope === 'device' && !source.needsCandidate) problems.push(`${at}: a device-scope consent is known only to the device (needsCandidate: true)`);
    }
    if (entry.surfaces.includes('push') && (entry.interrupting || entry.surfaces.length > 1)) problems.push(`${at}: a push moment is push only and not interrupting`);
    if (entry.freeInSaveConfirmation && entry.class !== 'celebration') problems.push(`${at}: only a celebration is free inside the save confirmation`);
    if (entry.newsHoldDays !== undefined && !(entry.source.kind === 'prompt' && entry.source.key.startsWith('feature.'))) problems.push(`${at}: only a feature tip can wait for the product news`);
    if (entry.ladder && entry.class !== 'discovery') problems.push(`${at}: only a discovery moment sits on the feature ladder`);
    if (entry.class === 'required' && entry.source.kind !== 'client') problems.push(`${at}: a required moment is a client gate`);
  }
  return problems;
}

export function parseMomentsCatalog(raw: unknown, consents: ConsentCatalog = CONSENT_CATALOG): MomentsCatalog {
  const problems = momentsCatalogProblems(raw, consents);
  if (problems.length > 0) throw new Error(`moments catalog is invalid:\n- ${problems.join('\n- ')}`);
  return raw as MomentsCatalog;
}

export const MOMENTS_CATALOG: MomentsCatalog = parseMomentsCatalog(catalogFile);

export function momentEntry(id: string, catalog: MomentsCatalog = MOMENTS_CATALOG): MomentEntry | null {
  return catalog.moments.find((m) => m.id === id) ?? null;
}

/** The moment whose state is ADR-383's `key`, if any (the legacy answer routes write their ledger rows under it). */
export function momentForPromptKey(key: string, catalog: MomentsCatalog = MOMENTS_CATALOG): MomentEntry | null {
  return catalog.moments.find((m) => m.source.kind === 'prompt' && m.source.key === key) ?? null;
}

export function momentForConsent(consentId: string, catalog: MomentsCatalog = MOMENTS_CATALOG): MomentEntry | null {
  return catalog.moments.find((m) => m.source.kind === 'consent' && m.source.consentId === consentId) ?? null;
}

/** True when the server alone can tell whether the moment is due; otherwise a client must name it as a candidate. */
export function serverDecides(entry: MomentEntry): boolean {
  const { source } = entry;
  if (source.kind === 'client') return false;
  if (source.kind === 'server') return true;
  return !source.needsCandidate;
}
