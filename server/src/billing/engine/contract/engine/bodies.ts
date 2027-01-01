import { z } from 'zod';
import { INTERVALS } from '../catalog.schema.js';

/** What a person may send about an account or a payer: the door checks it, and the reference engine checks it again. */
const text = z.string().trim().min(1).max(200);
const billTo = z.strictObject({
  legalName: text, taxNumber: z.string().trim().min(1).max(40).optional(), email: z.email(),
  address: z.strictObject({ country: z.string().regex(/^[A-Z]{2}$/), line1: text.optional(), city: text.optional(), postalCode: z.string().trim().min(1).max(20).optional() }),
});
const soldTo = billTo.omit({ email: true });
export const accountId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const newOrg = z.strictObject({ soldTo, accountId, group: z.string().min(1).max(128).optional() });
export const editSoldTo = z.strictObject({ soldTo });
const currency = z.string().regex(/^[A-Z]{3}$/);
export const newAccount = z.strictObject({ name: text, currency, billTo });
/** What a person sends the door: the currency follows the invoice address. One sent is read and dropped (deprecated in 0.6.0). */
/** `line`, or `lines` for several: what the account is being made to pay for, when something. It says whether euros can pay for it (BAR-317). */
export const newAccountAsked = newAccount.extend({ currency: currency.optional(), line: z.string().min(1).max(80).optional(), lines: z.array(z.string().min(1).max(80)).max(10).optional() });
/** `country`: where the invoice would go, for a price before anyone pays. */
/** How many of a pack that can be bought more than once. */
const quantity = z.int().min(1).max(1000);
export const linePriceAsked = z.strictObject({ plan: z.string().max(80).optional(), interval: z.enum(INTERVALS).optional(), quantity: quantity.optional(), country: z.string().regex(/^[A-Z]{2}$/) });
export const editAccount = z.strictObject({ name: text.optional(), billTo: billTo.optional() });
export const wantedLine = z.strictObject({ line: z.string().min(1).max(80), plan: z.string().max(80).optional(), interval: z.enum(INTERVALS).optional(), quantity: quantity.optional() });
/** MUT-2827: what the buyer was shown as carried from small bills. Left out: not checked. */
export const shown = z.int().min(0).optional();
export const lineChoice = wantedLine.omit({ line: true });
/** What a call that can charge at once takes: the line, and what was shown as carried. */
export const lineBuy = lineChoice.extend({ carriedMinor: z.int().min(0).optional() });
/** Several apps at once (BAR-293). One line for each app: a pack needs its plan first. */
const severalLines = z.array(wantedLine.pick({ line: true, interval: true })).min(1).max(10).refine((l) => new Set(l.map((x) => x.line.split('.')[0])).size === l.length, 'one line for each app');
/** `carriedMinor`: what the buyer was shown as carried (MUT-2827), once for all the lines: it is the account's. */
export const linesAsked = z.strictObject({ lines: severalLines, carriedMinor: shown });
export const linesPriceAsked = z.strictObject({ lines: severalLines, country: z.string().regex(/^[A-Z]{2}$/).optional() });
export const askSomeone = z.strictObject({ email: z.email(), lines: z.array(wantedLine).max(20).optional() });
export const inviteManager = z.strictObject({ email: z.email() });
export type NewAccount = z.infer<typeof newAccount>;
export type EditAccount = z.infer<typeof editAccount>;
export type LineChoice = z.infer<typeof lineChoice>;
export type AskSomeone = z.infer<typeof askSomeone>;
