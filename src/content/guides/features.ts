/**
 * MUT-1243 (help pattern, MUT-1445): the one list of features a guide can say it explains. A page head or a record
 * drawer head passes one of these to its "?" button, and a guide's `features` (checked against this list in
 * `guideSchema.ts`) is what the Help drawer lists for it. The phone reads the same ids from the guide bundle (MUT-1387).
 */
export const HELP_FEATURES = [
  'home',
  'income',
  'expenses',
  'customers',
  'customer',
  'reports',
  'owed',
  'documents',
  'bills',
  'needs-receipt',
  'statements',
  'client-books',
  'projects',
  'income-drawer',
  'expense-drawer',
  'customer-drawer',
  'issue-document',
  'bill-payment',
  'settings',
  // MUT-2608: the phone's Business, Goals and Events pages.
  'business',
  'goals',
  'events',
] as const;

export type HelpFeature = (typeof HELP_FEATURES)[number];

export const isHelpFeature = (value: unknown): value is HelpFeature => typeof value === 'string' && (HELP_FEATURES as readonly string[]).includes(value);
