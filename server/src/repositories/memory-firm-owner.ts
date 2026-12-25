import type { MembershipRecord } from './ports.js';

/**
 * MUT-2651 (ADR-791): the memory store's side of the `memberships_settle_firm_owner` constraint trigger. Every write to
 * the memberships asks for its firm to be settled, once, after the writing call's own block has run (Postgres settles
 * at commit). A role changed in place says so with `changed`.
 */
export class FirmMembers extends Map<string, MembershipRecord> {
  private readonly pending = new Set<string>();

  constructor(private readonly settle: (organizationId: string) => void) {
    super();
  }

  override set(key: string, membership: MembershipRecord): this {
    super.set(key, membership);
    this.changed(membership.organizationId);
    return this;
  }

  override delete(key: string): boolean {
    const membership = this.get(key);
    const removed = super.delete(key);
    if (membership) this.changed(membership.organizationId);
    return removed;
  }

  changed(organizationId: string): void {
    if (this.pending.size === 0) {
      queueMicrotask(() => {
        const due = [...this.pending];
        this.pending.clear();
        for (const id of due) this.settle(id);
      });
    }
    this.pending.add(organizationId);
  }
}
