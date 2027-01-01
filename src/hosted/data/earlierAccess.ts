import { ApiError, apiErrorReason } from '../api/client';

/** MUT-2781: what the server says an address had here before, on its 409 `EARLIER_ACCESS` (sent only for `earlierAccess: ASK`). */
export interface EarlierAccess {
  role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER' | 'ACCOUNTANT';
  from: string | null;
  until: string | null;
}

export function earlierAccessOf(error: unknown): EarlierAccess | null {
  if (!(error instanceof ApiError) || apiErrorReason(error) !== 'EARLIER_ACCESS') return null;
  const { role, from, until } = error.details as EarlierAccess;
  return { role, from, until };
}
