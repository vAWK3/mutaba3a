import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

const KEY = ['typed-email'] as const;

/**
 * MUT-2765: the email typed at sign-in, so "Forgot your password?" and the way back have it. Held in memory with the
 * page's cache, which a sign-in and a sign-out empty. Never in the address, the history or the browser's storage.
 */
export function useTypedEmail(): [string, (value: string) => void] {
  const client = useQueryClient();
  const [email, setEmail] = useState(() => client.getQueryData<string>(KEY) ?? '');
  const remember = (value: string) => {
    client.setQueryDefaults(KEY, { gcTime: Infinity });
    client.setQueryData(KEY, value);
    setEmail(value);
  };
  return [email, remember];
}
