import { useQuery } from '@tanstack/react-query';
import { selfServiceQuery } from '../session/selfServiceDoors';

/**
 * MUT-1384 (AC16), MUT-1467: Ask for help with nobody signed in (the sign-in page, this device's You › Help). The server
 * says whether its desk takes signed-out questions through the self-service doors (`support`, true while
 * SUPPORT_DESK_ENABLED); a server that doesn't name it shows no door, so an ask that could only fail is never offered.
 */
export function useSignedOutSupport(enabled = true): boolean {
  const doors = useQuery({ ...selfServiceQuery, enabled }).data;
  return enabled && doors?.support === true;
}
