import { z } from 'zod';
import { INTERVALS } from '../catalog.schema.js';

/** What a person may send about an account or a payer: the door checks it, and the reference engine checks it again. */
const text = z.string().trim().min(1).max(200);
const billTo = z.strictObject({
  legalName: text, taxNumber: z.string().trim().min(1).max(40).optional(), email: z.email(),
  address: z.strictObject({ country: z.string().regex(/^[A-Z]{2}$/), line1: text.optional(), city: text.optional(), postalCode: z.string().trim().min(1).max(20).optional() }),
});
const currency = z.string().regex(/^[A-Z]{3}$/);
export const newAccount = z.strictObject({ name: text, currency, billTo });
/** What a person sends the door: the currency follows the invoice address. One sent is read and dropped (deprecated in 0.6.0). */
export const newAccountAsked = newAccount.extend({ currency: currency.optional() });
/** `country`: where the invoice would go, for a price before anyone pays. */
export const linePriceAsked = z.strictObject({ plan: z.string().max(80).optional(), interval: z.enum(INTERVALS).optional(), country: z.string().regex(/^[A-Z]{2}$/) });
export const editAccount = z.strictObject({ name: text.optional(), billTo: billTo.optional() });
export const wantedLine = z.strictObject({ line: z.string().min(1).max(80), plan: z.string().max(80).optional(), interval: z.enum(INTERVALS).optional() });
export const lineChoice = wantedLine.omit({ line: true });
export const askSomeone = z.strictObject({ email: z.email(), lines: z.array(wantedLine).max(20).optional() });
export const inviteManager = z.strictObject({ email: z.email() });
export const accountId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export type NewAccount = z.infer<typeof newAccount>;
export type EditAccount = z.infer<typeof editAccount>;
export type LineChoice = z.infer<typeof lineChoice>;
export type AskSomeone = z.infer<typeof askSomeone>;
