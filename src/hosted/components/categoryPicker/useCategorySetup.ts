import { useMeOrNull } from '../../session/me';

/** Whether this session's CATEGORY_SETUP is on (`category_setup` in /v1/me features); off in the signed-out local portal. */
export function useCategorySetup(): boolean {
  return useMeOrNull()?.user.features.includes('category_setup') === true;
}
