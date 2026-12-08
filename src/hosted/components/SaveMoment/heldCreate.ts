/**
 * MUT-628: a create request held back while the save confirmation counts down, so Undo can never fail (nothing was
 * sent). It is sent once: on Confirm, when the 6 s run out, or, if the tab is closed or reloaded meanwhile, by a
 * keepalive request on `pagehide`, so the entry is never lost (the phone's "background counts as confirmed").
 */

/** What a hold does when it sends: `keepalive` lets the request outlive the page (the browser caps its body at 64 KiB). */
export interface HeldSendOptions {
  keepalive: boolean;
}

export type HeldSend<T> = (options: HeldSendOptions) => Promise<T>;

export class HeldCreate<T> {
  private promise: Promise<T> | null = null;
  private cancelled = false;
  private readonly onPageHide = () => {
    if (this.promise || this.cancelled) return;
    this.detach();
    this.onBackgrounded?.();
    // The page is going away: nobody can read the answer, so a refusal here has nowhere to go.
    this.promise = this.send({ keepalive: true });
    this.promise.catch(() => undefined);
  };

  private readonly send: HeldSend<T>;
  private readonly onBackgrounded: (() => void) | undefined;

  constructor(send: HeldSend<T>, onBackgrounded?: () => void) {
    this.send = send;
    this.onBackgrounded = onBackgrounded;
  }

  /** Start listening for the page leaving. */
  start(): void {
    if (typeof window !== 'undefined') window.addEventListener('pagehide', this.onPageHide);
  }

  private detach(): void {
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.onPageHide);
  }

  get sent(): boolean {
    return this.promise !== null;
  }

  /** Send now (once; a second call returns the first call's answer). Never after Undo. */
  confirm(): Promise<T> {
    this.detach();
    if (this.cancelled) return Promise.reject(new Error('The held request was cancelled'));
    this.promise ??= this.send({ keepalive: false });
    return this.promise;
  }

  /** Undo: nothing is sent, ever. A no-op once the request went out. */
  cancel(): boolean {
    if (this.promise) return false;
    this.cancelled = true;
    this.detach();
    return true;
  }
}
