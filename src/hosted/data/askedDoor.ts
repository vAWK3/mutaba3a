/** MUT-2690: where the person opened a request from, for `doc_request_opened`; an address that arrived on its own is `list`. */
export type AskedFrom = 'bell' | 'home' | 'waiting' | 'list';

const opened = new Map<string, AskedFrom>();
export const rememberAskedFrom = (requestId: string, from: AskedFrom): void => void opened.set(requestId, from);
export function takeAskedFrom(requestId: string): AskedFrom {
  const from = opened.get(requestId) ?? 'list';
  opened.delete(requestId);
  return from;
}
