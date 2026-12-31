import { z } from 'zod';
import { parseTermDays } from '../data/billRules';
import { HOSTED_CURRENCIES } from '../format/currencies';

/**
 * The profile forms' rules, matching the server's (MUT-182: name 1–80 trimmed,
 * type PERSONAL | BUSINESS, an API currency). Messages are i18n keys, resolved
 * with `t()` where they render. The type has no default (eng review R5): the
 * form starts it as '' and the schema asks for a choice.
 */

const NAME_MAX = 80;

const name = z
  .string()
  .trim()
  .min(1, { message: 'hosted.profiles.errors.nameRequired' })
  .max(NAME_MAX, { message: 'hosted.profiles.errors.nameTooLong' });

const type = z.enum(['PERSONAL', 'BUSINESS'], { message: 'hosted.profiles.errors.typeRequired' });

const defaultCurrency = z.enum(HOSTED_CURRENCIES, { message: 'hosted.profiles.errors.currencyInvalid' });

export const createProfileSchema = z.object({
  name,
  type,
  defaultCurrency,
  timezone: z.string().min(1, { message: 'hosted.profiles.errors.timezoneInvalid' }),
});

/** MUT-1420: "Bills due after N days", 0 to 365, a business profile's only (absent elsewhere). */
const billTermDays = z.string().refine((text) => parseTermDays(text) !== null, { message: 'hosted.profiles.errors.billTermDays' }).optional();

/** MUT-2028: the VAT choice an Owed opens on (true VAT included, false Before VAT), a business profile that charges VAT only. */
const owedVatIncluded = z.boolean().optional();

/** MUT-2773: the currencies beside the default one, only where the business chooses them. */
const alsoUse = z.array(z.enum(HOSTED_CURRENCIES)).optional();

export const editProfileSchema = z.object({ name, type, defaultCurrency, alsoUse, billTermDays, owedVatIncluded });

export type CreateProfileValues = z.infer<typeof createProfileSchema>;
/** MUT-899: the one edit-values type; profileRules' `ProfileEditValues` is this same type. */
export type EditProfileValues = z.infer<typeof editProfileSchema>;
/** What the create form holds before validation: the type may still be unchosen. */
export type CreateProfileFormValues = Omit<CreateProfileValues, 'type'> & { type: CreateProfileValues['type'] | '' };
