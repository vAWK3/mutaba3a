import { useEffect, useRef, useState } from 'react';
import type { IssuerDetails } from '../../api/client';
import { useBusinessBrand } from '../../data/businessBrandQueries';
import type { PaperModel } from './setupSteps';

type Contacts = { phone: string; email: string; website: string };

/** What is held, for the boxes still empty. */
export const emptyOnly = (typed: Contacts, held: Partial<Contacts>): Partial<Contacts> =>
  Object.fromEntries(Object.entries(held).filter(([field]) => !typed[field as keyof Contacts]));

/**
 * MUT-2791: a business with no issuer details may hold a phone, email and website already (saved on the Identity tab or
 * the setup page). The details' first form starts from them, once, and the letterhead shows them.
 */
export function useHeldContacts(profileId: string, issuer: IssuerDetails | null, onPreview: (patch: Partial<PaperModel>) => void, fill: (held: Partial<Contacts>) => void) {
  const brand = useBusinessBrand(profileId, issuer === null);
  const [taken, setTaken] = useState<Partial<Contacts> | null>(null);
  const contacts = issuer === null ? brand.data?.contacts : undefined;
  if (contacts && !taken) {
    const held: Partial<Contacts> = Object.fromEntries(Object.entries(contacts).filter(([, value]) => value));
    setTaken(held);
    fill(held);
  }
  const preview = useRef(onPreview);
  useEffect(() => {
    preview.current = onPreview;
  });
  useEffect(() => {
    if (!taken) return;
    // the letterhead prints the phone and the email
    const printed: Partial<PaperModel> = { ...(taken.phone ? { phone: taken.phone } : {}), ...(taken.email ? { email: taken.email } : {}) };
    if (Object.keys(printed).length > 0) preview.current(printed);
  }, [taken]);
}
