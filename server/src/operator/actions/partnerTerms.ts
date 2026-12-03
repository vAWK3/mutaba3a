import { personalOrganizationIdOf } from '../../accountants/provision.js';
import { ApiError } from '../../errors.js';
import type { Logger } from '../../logger.js';
import { CURRENT_PARTNER_TERMS, partnerTermsStatusOf, type PartnerTermsStatusView } from '../../partners/terms.js';
import type { AuditEventInput, LedgerStore, PartnerTermsState, PartnerTermsStatusRecord } from '../../repositories/ports.js';
import { auditActorIdOf, byLabelOf, type ActionContext } from '../actor.js';

/**
 * MUT-1065 (epic MUT-579): the operator makes the current partner terms final, with no deploy, after the adviser
 * approves them; or back to draft for a mistake, until someone has accepted that version. Shared by the portal's operator
 * console (passkey step-up through the operator gate) and the admin token, like the other actions in this folder. Runs
 * on the unguarded base store (`setTermsStatus` is an `operator` method of the store guard).
 *
 * The status rows are the audit trail (who, when, version, the fingerprints made final); an operator's change also
 * writes an AuditEvent on his own profile, as the partner report's export does, and each change is one log line.
 */
export interface PartnerTermsActionOptions {
  store: Pick<LedgerStore, 'partners' | 'memberships' | 'organizations'>;
  logger: Logger;
}

export interface PartnerTermsOperatorView extends PartnerTermsStatusView {
  /** The fingerprints of the current texts, per locale. */
  sha256: Readonly<Record<string, string>>;
  /** How many partners accepted this version: once above 0 it can't go back to draft. */
  acceptances: number;
  history: PartnerTermsStatusRecord[];
}

export const PARTNER_TERMS_AUDIT_ACTION: Record<PartnerTermsState, string> = { FINAL: 'partner_terms.made_final', DRAFT: 'partner_terms.made_draft' };

export function partnerTermsActions(options: PartnerTermsActionOptions) {
  const { store, logger } = options;
  const version = CURRENT_PARTNER_TERMS.version;

  async function view(): Promise<PartnerTermsOperatorView> {
    const [latest, acceptances, history] = await Promise.all([store.partners.termsStatus(version), store.partners.termsAcceptances(version), store.partners.termsStatusHistory(version)]);
    return { ...partnerTermsStatusOf(latest), sha256: CURRENT_PARTNER_TERMS.sha256, acceptances, history };
  }

  /**
   * Sets the current version's status. Asking for the state it already has changes nothing (idempotent, no row).
   * Back to DRAFT once anyone accepted the version: 409 CONFLICT `details.reason` TERMS_ACCEPTED.
   */
  async function setState(ctx: ActionContext, state: PartnerTermsState): Promise<PartnerTermsOperatorView> {
    const before = partnerTermsStatusOf(await store.partners.termsStatus(version));
    if (before.state === state) return view();
    const actorId = auditActorIdOf(ctx.actor);
    const audit: AuditEventInput[] = actorId
      ? [
          {
            organizationId: await personalOrganizationIdOf(store, actorId),
            actorType: 'ADMIN',
            actorId,
            action: PARTNER_TERMS_AUDIT_ACTION[state],
            entityType: 'partner_terms',
            entityId: null,
            metadata: { termsVersion: version, sha256: { ...CURRENT_PARTNER_TERMS.sha256 } },
            requestId: ctx.requestId,
          },
        ]
      : [];
    const result = await store.partners.setTermsStatus({ termsVersion: version, state, textSha256: { ...CURRENT_PARTNER_TERMS.sha256 }, createdBy: byLabelOf(ctx.actor, 'admin'), at: ctx.at, audit });
    if ('refused' in result) throw new ApiError('CONFLICT', 'Partners have accepted these terms; they stay in force', { reason: 'TERMS_ACCEPTED' });
    logger.info({ action: PARTNER_TERMS_AUDIT_ACTION[state], termsVersion: version, by: result.status.createdBy }, 'partner terms status changed');
    return view();
  }

  return { view, setState };
}
