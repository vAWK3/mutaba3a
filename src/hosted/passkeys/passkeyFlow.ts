/**
 * The passkey rules that do not depend on the screen (BAR-59, `.claude/designs/bar-44-passkey-ux.md` rules 1-2).
 * The Barmajiyat page (barmajiyat-platform `apps/id/src/lib/passkeyFlow.ts`) carries a copy of the counter: change both.
 */

/** After this many cancels in a row the email way in gets the focus. */
export const CANCELS_BEFORE_EMPHASIS = 2;

export class CancelCounter {
  private n = 0;
  /** Returns true once the email way in should be emphasised. */
  cancel(): boolean {
    this.n += 1;
    return this.emphasise;
  }
  /** Any success or a real failure ends the run of cancels. */
  reset(): void {
    this.n = 0;
  }
  get emphasise(): boolean {
    return this.n >= CANCELS_BEFORE_EMPHASIS;
  }
}
