/**
 * MUT-2791: phone, email and website before the invoicing details exist. Those details need a legal name, a type and a
 * number, so a new business's contacts are held on the profile until the details are first saved, which takes them.
 * From then on the details alone hold the contacts. Pure: both stores use it.
 */
export interface Contacts {
  phone: string | null;
  email: string | null;
  website: string | null;
}

export const CONTACT_FIELDS = ['email', 'phone', 'website'] as const;

export const NO_CONTACTS: Readonly<Contacts> = Object.freeze({ phone: null, email: null, website: null });

/** A change to them: a field absent or undefined is left as it is. */
export type ContactsPatch = { [Field in keyof Contacts]?: Contacts[Field] | undefined };

const given = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);

/** The held contacts after a change (a field left out keeps its value; null or blank clears it) and what it changed. */
export function patchContacts(held: Contacts, patch: ContactsPatch): { contacts: Contacts; changed: Array<keyof Contacts> } {
  const contacts = { ...held };
  for (const field of CONTACT_FIELDS) if (patch[field] !== undefined) contacts[field] = given(patch[field]);
  return { contacts, changed: CONTACT_FIELDS.filter((field) => contacts[field] !== held[field]) };
}

/**
 * The contacts the details are created with: what the save sends wins; a field it sends empty takes the held one (the
 * phone app and older forms send null for a box they never showed filled).
 */
export function firstContacts(sent: Contacts, held: Contacts): Contacts {
  return { phone: given(sent.phone) ?? held.phone, email: given(sent.email) ?? held.email, website: given(sent.website) ?? held.website };
}
