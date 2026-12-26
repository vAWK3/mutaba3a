import { useState, type ReactNode } from 'react';
import type { HostedProfile } from '../../api/client';
import { MoneyInDrawer } from './MoneyInDrawer';

/** The add drawer on You: money in, or what someone owes the person (today's form). */
export function YouIncomeDrawer({ profile, canOwe, owed, onClose, onSaved }: { profile: HostedProfile; canOwe: boolean; owed: ReactNode; onClose: () => void; onSaved?: (() => void) | undefined }) {
  const [asOwed, setAsOwed] = useState(false);
  if (asOwed) return <>{owed}</>;
  return <MoneyInDrawer profile={profile} onClose={onClose} onSaved={onSaved} onOwed={canOwe ? () => setAsOwed(true) : undefined} />;
}
