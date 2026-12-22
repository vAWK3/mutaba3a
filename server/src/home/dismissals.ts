import type { IsoDate } from '../dates.js';

/**
 * MUT-2341 (epic MUT-2321, ux-refined §7): Home items a person can put away until tomorrow. The dismissal is theirs,
 * per profile, and held by the server so every device agrees. Only the Reminders to send item in v1.
 */
export const HOME_DISMISSIBLE_ITEMS = ['collection_steps_due'] as const;
export type HomeDismissibleItem = (typeof HOME_DISMISSIBLE_ITEMS)[number];

/** `until` is the first day the item shows again, in the profile's zone. */
export function isDismissed(until: IsoDate, today: IsoDate): boolean {
  return today < until;
}

export interface HomeDismissal {
  item: string;
  until: IsoDate;
}

export interface HomeDismissalRepository {
  /** The person's dismissals on this profile, past ones too. */
  listOf(organizationId: string, userId: string): Promise<HomeDismissal[]>;
  /** One row per profile, person and item. */
  put(input: { organizationId: string; userId: string; item: HomeDismissibleItem; until: IsoDate; at: Date }): Promise<void>;
  /** False when there was none. */
  remove(organizationId: string, userId: string, item: HomeDismissibleItem): Promise<boolean>;
}
