import { useOptionalProfile } from '../session/me';
import { Scene } from './Scene';

/**
 * MUT-1699 (epic MUT-1101, Claude Design D1, ANIMATION-SPEC 13): the paid moment. A pilot tester's Checkout has just
 * confirmed; Billing's "is active" banner is the headline and this is the picture above it, at the 160 px `ChangePlan` gives
 * `plan-upgraded`. Playful (sparkles, overshoot) for a personal profile, restrained (no sparkles) for a firm. It plays once
 * on mount; a pilot converts once, and a reload no longer carries the Checkout memory. Decoration only.
 */
export function PilotKeptScene() {
  const firm = useOptionalProfile()?.firm === true;
  return (
    <div className="hp-pilot-kept" data-testid="pilot-kept" data-tone={firm ? 'restrained' : 'playful'}>
      <Scene name="pilot-kept" size={160} motion="pilot-kept" className={firm ? 'hp-scene--restrained' : undefined} />
    </div>
  );
}
