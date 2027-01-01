import { ApiError } from '../../errors.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { auditActorIdOf, type ActionContext } from '../actor.js';

/**
 * MUT-2496 (ADR-822): the operator's switch `makhzan_paper_copies`, one business at a time and off for all. On, each paper
 * changed from then on is copied to Makhzan (what is there already is MUT-2497's script). Off, nothing more is sent.
 */
export function paperCopyActions({ store }: { store: LedgerStore }) {
  async function set(organizationId: string, enabled: boolean, ctx: ActionContext) {
    const known = await store.paperCopies.setSwitch({
      organizationId,
      enabled,
      at: ctx.at,
      audit: [
        {
          organizationId,
          actorType: 'ADMIN',
          actorId: auditActorIdOf(ctx.actor),
          action: enabled ? 'organization.paper_copies_enabled' : 'organization.paper_copies_disabled',
          entityType: 'organization',
          entityId: organizationId,
          requestId: ctx.requestId,
        },
      ],
    });
    if (!known) throw new ApiError('NOT_FOUND', 'No such organization');
    return { organizationId, onSince: (await store.paperCopies.switchOf(organizationId))?.toISOString() ?? null };
  }
  async function overview() {
    const [businesses, erasures] = await Promise.all([store.paperCopies.overview(), store.paperCopies.erasuresWaiting()]);
    return { businesses, erasures };
  }
  return { set, overview };
}
