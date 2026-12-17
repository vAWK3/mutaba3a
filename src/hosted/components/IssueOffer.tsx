/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { omitShellOverlay, parseProfileDrawer } from '../data/filters';
import { markQuickEntrySaved } from '../analytics/quickEntryAnalytics';
import { canIssueOn } from '../data/issuingAccess';
import type { HostedProfile } from '../api/client';
import { IssueDocumentDrawer, type IssueStart } from './IssueDocumentDrawer';
import { DocumentsPreferenceAsk, type PreferenceAsk } from './DocumentsPreferenceAsk';

/**
 * MUT-648 follow-up: the save toast's "Issue …" opens the issue drawer for the entry just saved. The toast lives for
 * six seconds above every page, but the page that saved can be left inside them (Owed → Home), and with it the income
 * drawer host. So the drawer the offer opens belongs to the profile, not to the page: this provider sits in the
 * profile's layout (keyed by profile, so a switch drops an offer), and the button still works on whatever page the
 * person is on by then. MUT-1935: the ✦ corner's Issue document tile opens the same drawer over any page by its shell key
 * (`?issueDocument=1`); closing it drops the key.
 */
const OfferIssueContext = createContext<((start: IssueStart) => void) | null>(null);
const PreferenceAskContext = createContext<((ask: PreferenceAsk) => void) | null>(null);
/** The ✦ tile's issue drawer starts blank: the person picks the client and the type. */
const BLANK_START: IssueStart = { from: 'special_corner' };

export function IssueOfferProvider({ profile, children }: { profile: HostedProfile; children: ReactNode }) {
  const [start, setStart] = useState<IssueStart | null>(null);
  const [ask, setAsk] = useState<PreferenceAsk | null>(null);
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const fromCorner = canIssueOn(profile) && parseProfileDrawer(search).issueDocument === true;
  const shown = start ?? (fromCorner ? BLANK_START : null);
  const close = () => {
    setStart(null);
    if (fromCorner) void navigate({ to: '.', search: (prev: Record<string, unknown>) => omitShellOverlay(prev), replace: true } as never);
  };
  return (
    <OfferIssueContext.Provider value={setStart}>
      <PreferenceAskContext.Provider value={setAsk}>{children}</PreferenceAskContext.Provider>
      {ask && <DocumentsPreferenceAsk profile={profile} ask={ask} onClose={() => setAsk(null)} />}
      {shown && (
        <IssueDocumentDrawer
          profile={profile}
          start={shown}
          onClose={close}
          onIssued={(doc) => {
            setStart(null);
            markQuickEntrySaved();
            void navigate({ to: `/p/${profile.id}/documents/issued/${doc.id}`, search: { issued: true } } as never);
          }}
        />
      )}
    </OfferIssueContext.Provider>
  );
}

/** Opens the issue drawer for a just-saved entry; null outside a profile (no offer is made there). */
export function useOfferIssue(): ((start: IssueStart) => void) | null {
  return useContext(OfferIssueContext);
}

/** MUT-661: asks which documents a client takes, once; null outside a profile. */
export function useAskDocumentsPreference(): ((ask: PreferenceAsk) => void) | null {
  return useContext(PreferenceAskContext);
}
