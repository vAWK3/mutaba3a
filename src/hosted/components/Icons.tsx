/** The one glyph the portal still draws by hand; every other icon is the set's (`src/components/icons/generated`). */

/**
 * MUT-115 (DR9): the passkey mark at the start of "Sign in with a passkey": a person and a key, in currentColor,
 * decorative (the label says it), and never mirrored in RTL. The set has no passkey icon (`password` is a masked field,
 * not a passkey): needs passkey icon (Claude Design, MUT-1465). Until it is delivered this stays, and the inline-icon guard lists it.
 */
export function PasskeyIcon() {
  return (
    <svg className="hp-passkey-icon" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <circle cx="9" cy="7" r="4" />
      <path d="M2 19.5C2 15.9 5.1 13 9 13c1.3 0 2.5.3 3.5.9a5.5 5.5 0 0 0-.5 2.3c0 1.3.4 2.5 1.2 3.4H3a1 1 0 0 1-1-.1Z" />
      <path d="M17.5 12a3.5 3.5 0 0 0-1 6.86V22l1.25 1 1.25-1v-1l-.75-.75.75-.75v-.64A3.5 3.5 0 0 0 17.5 12Zm0 1.5a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z" />
    </svg>
  );
}
