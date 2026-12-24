import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useKeptDeskText } from './deskPlace';

const KEY = ['deskSearchText'] as const;

/**
 * MUT-1838: what the desk's search box holds, kept with the session's cache so Back finds it and signing out drops it.
 * Never in the address: it can be a customer's name. MUT-2543: with the sidebar on a reload finds it too (`deskPlace`).
 */
export function useRememberedDeskQuery(): [string, (value: string) => void] {
  const client = useQueryClient();
  const [kept, keepText] = useKeptDeskText();
  const [initial] = useState(() => client.getQueryData<string>(KEY) ?? kept);
  const remember = (value: string) => {
    client.setQueryDefaults(KEY, { gcTime: Infinity });
    client.setQueryData(KEY, value);
    keepText(value);
  };
  return [initial, remember];
}
