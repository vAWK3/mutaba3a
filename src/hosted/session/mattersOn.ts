import { useProjectsV2 } from './features';
import { useOptionalProfile } from './me';

/** MUT-2612 (ADR-791): whether an entry's field says "Matter or project": the profile has Malafat's matters beside its projects. */
export function useMattersOn(): boolean {
  const v2 = useProjectsV2();
  const profile = useOptionalProfile();
  return v2 && Boolean(profile?.matters);
}
