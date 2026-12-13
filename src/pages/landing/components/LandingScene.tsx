import type { ComponentType } from 'react';
import { useDirection } from '../../../lib/i18n';
import type { SceneArtProps } from '../../../components/illustrations/generated/types';
import { LandingReceiptsScene } from '../../../components/illustrations/generated/LandingReceiptsScene';
import { LandingReceiptsRtlScene } from '../../../components/illustrations/generated/LandingReceiptsRtlScene';
import { LandingInvoicesScene } from '../../../components/illustrations/generated/LandingInvoicesScene';
import { LandingInvoicesRtlScene } from '../../../components/illustrations/generated/LandingInvoicesRtlScene';
import { LandingChequesScene } from '../../../components/illustrations/generated/LandingChequesScene';
import { LandingChequesRtlScene } from '../../../components/illustrations/generated/LandingChequesRtlScene';
import { LandingAccountantShareScene } from '../../../components/illustrations/generated/LandingAccountantShareScene';
import { LandingAccountantShareRtlScene } from '../../../components/illustrations/generated/LandingAccountantShareRtlScene';

/**
 * The website's chapter art (Claude Design, 2026-11). Each scene has a reading direction, so Arabic shows its own
 * `-rtl` drawing: nothing is mirrored with CSS. The scenes are imported by name, not through the generated barrel, so
 * the website bundle carries these and not the portal's whole scene set. Decoration only: the copy beside it
 * carries the meaning.
 */
const SCENES = {
  receipts: [LandingReceiptsScene, LandingReceiptsRtlScene],
  invoices: [LandingInvoicesScene, LandingInvoicesRtlScene],
  cheques: [LandingChequesScene, LandingChequesRtlScene],
  accountantShare: [LandingAccountantShareScene, LandingAccountantShareRtlScene],
} as const satisfies Record<string, readonly [ComponentType<SceneArtProps>, ComponentType<SceneArtProps>]>;

export type LandingSceneName = keyof typeof SCENES;

export function LandingScene({ name, size, className }: { name: LandingSceneName; size: number; className?: string }) {
  const rtl = useDirection() === 'rtl';
  const Art = SCENES[name][rtl ? 1 : 0];
  return (
    <span className={`landing-scene${className ? ` ${className}` : ''}`} data-scene={name}>
      <Art size={size} />
    </span>
  );
}
