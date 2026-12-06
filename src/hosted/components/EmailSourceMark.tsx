import { useState } from 'react';
import { EmailInIcon } from '../../components/icons/generated';

/**
 * MUT-1080 (Basel, 2026-12-06): that something came by email is never a sentence of its own. It is the email icon, and
 * the words ("From email", "Forwarded from your email") appear only when the person hovers it, focuses it or taps it.
 * `interactive` is a real button (hover, focus and tap reveal; Escape or leaving puts it away). Inside a link, where a
 * button cannot live, it is a labelled image whose native tooltip is the hover; the link's own tap opens the receipt,
 * whose From line has the button. The accessible name is always the words, so a screen reader hears them at once.
 */
export function EmailSourceMark({ label, interactive = false }: { label: string; interactive?: boolean }) {
  const [hover, setHover] = useState(false);
  const [tapped, setTapped] = useState(false);
  if (!interactive) {
    return (
      <span className="hp-email-mark" role="img" aria-label={label} title={label}>
        <EmailInIcon size={16} />
      </span>
    );
  }
  const shown = hover || tapped;
  return (
    <span className="hp-email-mark" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        type="button"
        className="hp-email-mark-button"
        aria-label={label}
        aria-expanded={shown}
        onClick={() => setTapped((value) => !value)}
        onBlur={() => setTapped(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setTapped(false);
            setHover(false);
          }
        }}
      >
        <EmailInIcon size={16} />
      </button>
      {shown && (
        <span role="tooltip" className="hp-email-mark-tip">
          {label}
        </span>
      )}
    </span>
  );
}
