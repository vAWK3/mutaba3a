import { useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

const KEY = ['typed-email'] as const;

/** Holds `value` in memory with the page's cache. */
export function rememberTypedEmail(client: QueryClient, value: string): void {
  client.setQueryDefaults(KEY, { gcTime: Infinity });
  client.setQueryData(KEY, value);
}

/**
 * MUT-2765: the email typed at sign-in, so "Forgot your password?" and the way back have it. Held in memory with the
 * page's cache, which a sign-in and a sign-out empty. This portal never puts it in the address, the history or
 * the browser's storage; the phone app's link brings it after a `#` (`linkedEmail.ts`).
 */
export function useTypedEmail(): [string, (value: string) => void] {
  const client = useQueryClient();
  const [email, setEmail] = useState(() => client.getQueryData<string>(KEY) ?? '');
  const remember = (value: string) => {
    rememberTypedEmail(client, value);
    setEmail(value);
  };
  return [email, remember];
}
