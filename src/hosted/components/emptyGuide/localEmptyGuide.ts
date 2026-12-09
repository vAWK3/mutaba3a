import type { Schemas } from '../../api/client';

/**
 * MUT-1432: signed out, the portal's local backend has no prompt routes, so Hide (and "the page has had data") is kept on
 * this device, in the same shape the server answers (`GET /v1/me/prompts`). A per-viewer convenience: storage that cannot
 * be read or written reads as nothing hidden.
 */
export const LOCAL_EMPTY_GUIDE_KEY = 'mut-empty-guide';
type UserPrompts = Schemas['UserPromptsResponse'];

function readStopped(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(LOCAL_EMPTY_GUIDE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** The stopped keys as the server's prompts response, so the hook has one shape to read. */
export function readLocalEmptyGuide(): UserPrompts {
  const prompts: UserPrompts['prompts'] = {};
  for (const [key, stoppedAt] of Object.entries(readStopped())) {
    prompts[key] = { timesShown: 1, hiddenUntil: null, lastAnswer: 'stop', stoppedAt, due: false };
  }
  return { prompts };
}

export function answerLocalEmptyGuide(key: string, answer: 'stop' | 'undo'): void {
  const stopped = readStopped();
  if (answer === 'stop') stopped[key] = new Date().toISOString();
  else delete stopped[key];
  try {
    localStorage.setItem(LOCAL_EMPTY_GUIDE_KEY, JSON.stringify(stopped));
  } catch {
    // The memory is a convenience; the row simply shows again next visit.
  }
}
