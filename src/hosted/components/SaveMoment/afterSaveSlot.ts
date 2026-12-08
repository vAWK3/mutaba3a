/**
 * MUT-628: the `after_save` slot (MUT-1222). It opens when the save confirmation's Done beat has ended, never during
 * the countdown. MUT-1226 plugs the portal's arbiter in here (`moments/MomentsProvider.tsx`): it asks the server at
 * Confirm (`registerSaveConfirmed`, plan §1.8) and claims the answer when Done has ended (`registerAfterSave`); an
 * answer that arrives later is dropped for that save. With no handler registered the slot does nothing.
 */

export interface AfterSaveEvent {
  kind: 'expense' | 'income';
  profileId: string;
}

export type AfterSaveHandler = (event: AfterSaveEvent) => void;

const handlers = new Set<AfterSaveHandler>();
const confirmHandlers = new Set<AfterSaveHandler>();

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

/** MUT-1226: register for the moment the save is confirmed (Confirm, or the countdown ending); never on Undo. */
export function registerSaveConfirmed(handler: AfterSaveHandler): () => void {
  confirmHandlers.add(handler);
  return () => {
    confirmHandlers.delete(handler);
  };
}

/** Called by the save confirmation when the entry is confirmed, before the request finishes. Never blocks the save. */
export function runSaveConfirmed(event: AfterSaveEvent): void {
  for (const handler of [...confirmHandlers]) {
    try {
      handler(event);
    } catch {
      // A moment failing to start must not touch the save.
    }
  }
}
