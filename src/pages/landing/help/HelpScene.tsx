import type { ComponentType } from 'react';
import type { SceneArtProps } from '../../../components/illustrations/generated/types';
import { HelpClusterAllocationScene } from '../../../components/illustrations/generated/HelpClusterAllocationScene';
import { HelpClusterAllocationRtlScene } from '../../../components/illustrations/generated/HelpClusterAllocationRtlScene';
import { HelpClusterDocumentsScene } from '../../../components/illustrations/generated/HelpClusterDocumentsScene';
import { HelpClusterReceiptsScene } from '../../../components/illustrations/generated/HelpClusterReceiptsScene';
import { HelpClusterReceiptsRtlScene } from '../../../components/illustrations/generated/HelpClusterReceiptsRtlScene';
import { HelpExplainerAllocationScene } from '../../../components/illustrations/generated/HelpExplainerAllocationScene';
import { HelpExplainerAllocationRtlScene } from '../../../components/illustrations/generated/HelpExplainerAllocationRtlScene';
import { HelpExplainerDocumentsScene } from '../../../components/illustrations/generated/HelpExplainerDocumentsScene';
import { HelpExplainerReceiptsScene } from '../../../components/illustrations/generated/HelpExplainerReceiptsScene';
import { HelpExplainerReceiptsRtlScene } from '../../../components/illustrations/generated/HelpExplainerReceiptsRtlScene';
import { HelpNotFoundScene } from '../../../components/illustrations/generated/HelpNotFoundScene';
import { HelpNotFoundRtlScene } from '../../../components/illustrations/generated/HelpNotFoundRtlScene';
import type { HelpCluster } from '../../../content/help/types.ts';
import { directionOf } from '../seo/languages';
import { useHelpLanguage } from './HelpShell';

/**
 * The help centre's delivered art (Claude Design, MUT-690): cluster cards 120×96, explainer heads and the 404 at
 * 160×160. Arabic and Hebrew draw the `-rtl` file where one exists; documents has none (drawn symmetric, ux.md §9),
 * so both directions use the one file. Imported by name, not through the generated barrel. Decoration only.
 */
type Pair = readonly [ComponentType<SceneArtProps>, ComponentType<SceneArtProps>];

const CLUSTER: Readonly<Record<HelpCluster, Pair>> = {
  allocation: [HelpClusterAllocationScene, HelpClusterAllocationRtlScene],
  documents: [HelpClusterDocumentsScene, HelpClusterDocumentsScene],
  receipts: [HelpClusterReceiptsScene, HelpClusterReceiptsRtlScene],
};

const EXPLAINER: Readonly<Record<HelpCluster, Pair>> = {
  allocation: [HelpExplainerAllocationScene, HelpExplainerAllocationRtlScene],
  documents: [HelpExplainerDocumentsScene, HelpExplainerDocumentsScene],
  receipts: [HelpExplainerReceiptsScene, HelpExplainerReceiptsRtlScene],
};

const NOT_FOUND: Pair = [HelpNotFoundScene, HelpNotFoundRtlScene];

export type HelpSceneName = { kind: 'cluster' | 'explainer'; cluster: HelpCluster } | { kind: 'not-found' };

export function HelpScene({ scene, size, className }: { scene: HelpSceneName; size: number; className?: string }) {
  const rtl = directionOf(useHelpLanguage()) === 'rtl';
  const pair = scene.kind === 'not-found' ? NOT_FOUND : (scene.kind === 'cluster' ? CLUSTER : EXPLAINER)[scene.cluster];
  const Art = pair[rtl ? 1 : 0];
  return (
    <span className={`help-scene${className ? ` ${className}` : ''}`} aria-hidden="true">
      <Art size={size} />
    </span>
  );
}
