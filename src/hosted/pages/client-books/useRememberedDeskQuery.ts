import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

const KEY = ['deskSearchText'] as const;

/**
 * MUT-1838: what the desk's search box holds, kept with the session's cache so Back finds it and signing out drops it.
 * In memory only, never in the address: it can be a customer's name.
 */
export function useRememberedDeskQuery(): [string, (value: string) => void] {
  const client = useQueryClient();
  const [initial] = useState(() => client.getQueryData<string>(KEY) ?? '');
  const remember = (value: string) => {
    client.setQueryDefaults(KEY, { gcTime: Infinity });
    client.setQueryData(KEY, value);
  };
  return [initial, remember];
}
