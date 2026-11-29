import { useState } from 'react';
import { useT } from '../../../lib/i18n/core';
import { ChoiceBusinessIcon, ChoicePrivateIcon } from '../../../components/icons/generated';
import type { SignupChoice } from './signupPath';

/** Motion spec `motion-choice-tile-spec.md`: the selected tile holds for 160 ms, then the next screen starts. */
const SELECTED_MS = 160;

/** Reduced motion: the colour change only, and the next screen at once (the spec's rule). */
function selectedDelay(): number {
  if (typeof window === 'undefined' || !window.matchMedia) return SELECTED_MS;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : SELECTED_MS;
}

/**
 * MUT-788, screen 1: "What will you track?" before the password. Two tiles, no default, no skip. Choosing one
 * records it and moves on; the choice decides the path after sign-in (and the business flag at the redeem).
 */
export function SignupChoiceStep({ onChoose }: { onChoose: (choice: SignupChoice) => void }) {
  const t = useT();
  const [picked, setPicked] = useState<SignupChoice | null>(null);

  function pick(choice: SignupChoice) {
    if (picked) return;
    setPicked(choice);
    window.setTimeout(() => onChoose(choice), selectedDelay());
  }

  return (
    <section className="hp-card hp-signin-card hp-signup-choice" aria-labelledby="signup-choice-title">
      <h1 id="signup-choice-title">{t('hosted.signup.choice.title')}</h1>
      <div className="hp-signup-tiles">
        <button type="button" className="hp-signup-tile press" aria-pressed={picked === 'business'} onClick={() => pick('business')}>
          <span className="hp-signup-tile-icon" aria-hidden="true">
            <ChoiceBusinessIcon size={24} />
          </span>
          <span>{t('hosted.signup.choice.business')}</span>
        </button>
        <button type="button" className="hp-signup-tile press" aria-pressed={picked === 'private'} onClick={() => pick('private')}>
          <span className="hp-signup-tile-icon" aria-hidden="true">
            <ChoicePrivateIcon size={24} />
          </span>
          <span>{t('hosted.signup.choice.private')}</span>
        </button>
      </div>
    </section>
  );
}
