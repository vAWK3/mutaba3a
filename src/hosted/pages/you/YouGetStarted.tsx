import { Navigate } from '@tanstack/react-router';
import { GetStartedRows } from '../../components/GetStartedRows';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { RowGroup } from '../../components/YouRows';
import { useGetStarted } from '../../data/getStartedQueries';
import { useIsLocalMode } from '../../session/mode';
import { youPath } from '../../shell/youRoutes';

/**
 * You › Get started (MUT-676, ADR-345): every step that applies to the person and whether it is done, whether or not the
 * Home card is showing or was hidden. The same rows as the card. Signed out on this device, or with no steps (an
 * accountant with a grant), there is nothing to list and the part is not offered: arriving by address goes to Profiles.
 */
export function YouGetStarted({ profileId }: { profileId: string | null }) {
  const local = useIsLocalMode();
  const state = useGetStarted();
  if (local || state.data?.steps.length === 0) return <Navigate to={youPath(profileId, 'profiles')} replace />;
  if (state.isError) return <Unreachable onRetry={() => void state.refetch()} />;
  if (!state.data) return <Skeleton rows={4} />;
  return (
    <RowGroup>
      <GetStartedRows steps={state.data.steps} />
    </RowGroup>
  );
}
