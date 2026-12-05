/**
 * MUT-628: the `after_save` slot (MUT-1222). It opens when the save confirmation's Done beat has ended, never during
 * the countdown. MUT-1226 plugs `useMoment('after_save')` in here: it registers a handler and decides what to show.
 * No moment code lives in this ticket; with no handler registered the slot does nothing.
 */

export interface AfterSaveEvent {
  kind: 'expense' | 'income';
  profileId: string;
}

export type AfterSaveHandler = (event: AfterSaveEvent) => void;

const handlers = new Set<AfterSaveHandler>();

/** Register a handler for the slot; returns its unregister function. */
export function registerAfterSave(handler: AfterSaveHandler): () => void {
  handlers.add(handler);
  return () => {
    handlers.delete(handler);
  };
}

/** Called by the save confirmation once Done has ended. A throwing handler never blocks the others or the save. */
export function runAfterSave(event: AfterSaveEvent): void {
  for (const handler of [...handlers]) {
    try {
      handler(event);
    } catch {
      // A moment failing to show must not touch the save that already happened.
    }
  }
}
