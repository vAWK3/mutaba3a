import type { components } from '../api/schema';

/** MUT-1384 (AC3): the server's support categories, in its order (server/src/support/priority.ts). */
export type SupportCategory = components['schemas']['SupportCategory'];

export const SUPPORT_CATEGORIES = ['signin', 'money', 'tax_authority', 'security', 'how_to', 'billing', 'idea', 'other'] as const satisfies readonly SupportCategory[];

/** Where Ask was opened (AC10, the analytics `door`). */
export const SUPPORT_DOORS = ['help', 'guide', 'error', 'page'] as const;
export type SupportDoor = (typeof SUPPORT_DOORS)[number];

/** A message is plain text, 1 to 5,000 characters (the server's SUPPORT_BODY_MAX). */
export const SUPPORT_BODY_MAX = 5000;
