import type { Me } from '../api/client';
import type { components } from '../api/schema';
import { someBusinessOffers } from '../data/jurisdiction';
import { isAccountantRole } from '../pages/client-books/clientBooksRules';

/** MUT-1384 (AC3): the server's support categories, in its order (server/src/support/priority.ts). */
export type SupportCategory = components['schemas']['SupportCategory'];

export const SUPPORT_CATEGORIES = ['signin', 'money', 'tax_authority', 'security', 'how_to', 'billing', 'idea', 'other'] as const satisfies readonly SupportCategory[];

/** MUT-2754: the Tax Authority is a topic only for someone with a business (or, an accountant, clients) it concerns; signed out, for anyone. */
export const topicsFor = (me: Me | null): readonly SupportCategory[] =>
  me === null || isAccountantRole(me) || someBusinessOffers(me, 'CLEARANCE') ? SUPPORT_CATEGORIES : SUPPORT_CATEGORIES.filter((c) => c !== 'tax_authority');

/** Where Ask was opened (AC10, the analytics `door`). */
export const SUPPORT_DOORS = ['help', 'guide', 'error', 'page'] as const;
export type SupportDoor = (typeof SUPPORT_DOORS)[number];

/** A message is plain text, 1 to 5,000 characters (the server's SUPPORT_BODY_MAX). */
export const SUPPORT_BODY_MAX = 5000;
