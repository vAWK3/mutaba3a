import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError, type Me } from '../../../api/client';
import { selfServiceQuery } from '../../../session/selfServiceDoors';

/**
 * MUT-2598/2599/2600: while the server makes new accounts through Barmajiyat only, an invitation or a first setup link
 * asks for a Barmajiyat account where it asked for a password. The ID token brought back by `/identity/return` waits
 * here for the form that asked for it: memory only.
 */
let held: string | null = null;
export function holdNewAccountProof(idToken: string): void {
  held = idToken;
}
export function dropNewAccountProof(): void {
  held = null;
}

export function newAccountProofHeld(): boolean {
  return held !== null;
}

export function useNewAccountDoor(): { pending: boolean; barmajiyatOnly: boolean; proof: string | null; drop: () => void } {
  const doors = useQuery(selfServiceQuery);
  const [proof, setProof] = useState(() => held);
  return {
    pending: doors.isPending,
    barmajiyatOnly: doors.data?.barmajiyatSignupOnly === true,
    proof,
    drop: () => {
      dropNewAccountProof();
      setProof(null);
    },
  };
}

/** The session of the account just made, on the proof it was made with. */
export async function signInWithProof(idToken: string): Promise<Me> {
  const state = await api.identitySignIn(idToken);
  if (state.state !== 'signed_in' || !state.me) throw new Error('not signed in');
  return state.me;
}

export type ProofRefusal = { kind: 'otherAddress'; maskedEmail: string } | { kind: 'expired' | 'unverified' | 'alreadyLinked' };

/** The refusals that are about the Barmajiyat account itself: the person continues with it again (or another one). */
export function proofRefusalOf(error: unknown): ProofRefusal | null {
  if (!(error instanceof ApiError)) return null;
  const details = error.details as { reason?: string; maskedEmail?: string } | null;
  if (error.code === 'INVITE_EMAIL_MISMATCH') return { kind: 'otherAddress', maskedEmail: details?.maskedEmail ?? '' };
  if (details?.reason === 'TOKEN_INVALID' || details?.reason === 'TOKEN_STALE') return { kind: 'expired' };
  if (details?.reason === 'EMAIL_NOT_VERIFIED') return { kind: 'unverified' };
  if (details?.reason === 'ALREADY_LINKED') return { kind: 'alreadyLinked' };
  return null;
}
