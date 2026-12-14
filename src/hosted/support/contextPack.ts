import type { HelpFeature } from '../../content/guides/features';
import { REQUEST_ID_RING_SIZE } from './requestIds';

/**
 * MUT-1384 (AC5, ADR-470): what a question carries about where it was asked, built here and nowhere else. Pure, so
 * every rule is a unit test. The server keeps only its allow-list (platform, appVersion, route, screen, lastErrorId,
 * lastRequestIds, guideId) and adds the plan and the language itself.
 *
 * The route is a pattern, never an address: the profile and any record id become placeholders, and the query and hash
 * are dropped, so no id, filter or search text leaves in it.
 */

export interface SupportContextPack {
  platform: 'web';
  appVersion: string;
  route: string;
  screen: string;
  lastRequestIds?: string[];
  lastErrorId?: string;
  guideId?: string;
  /** MUT-1243: the page or drawer Help was opened from. */
  feature?: HelpFeature;
  /** MUT-1952: the refusal's code (an upper-case code such as ALLOCATION_HELD) and the refused request's id, from an Ask for help on a refused issue. */
  errorCode?: string;
  requestId?: string;
}

export interface ContextPackInput {
  appVersion: string;
  /** The page the question is about: the current one, or You › Help's `?back=` page. */
  pathname: string;
  requestIds: string[];
  /** Sentry's last event id, through the telemetry gate; null while Sentry is off. */
  lastErrorId: string | null;
  guideId?: string;
  feature?: HelpFeature;
  /** The error door's own request: kept even when the ring has moved on. */
  errorRequestId?: string;
  /** MUT-1952: the refusal's code, with the request id above (the issue drawer's Ask for help). */
  errorCode?: string;
}

/** An id-shaped segment: a uuid, or anything with a digit and no lower-case word shape (`abc123def456`, `42`). */
const ID_SEGMENT = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?=.*\d)[\w-]+)$/i;

function pathOnly(path: string): string[] {
  return path.split(/[?#]/)[0].split('/').filter(Boolean);
}

export function routePatternOf(path: string): string {
  const segments = pathOnly(path).map((segment, index, all) => {
    if (index === 1 && all[0] === 'p') return '$profileId';
    return ID_SEGMENT.test(segment) ? '$id' : segment;
  });
  return `/${segments.join('/')}`;
}

/** The section a path is in (`home` for a profile's bare path, `you` for the You page), else its first segment. */
export function screenOf(path: string): string {
  const segments = pathOnly(path);
  if (segments[0] === 'p') {
    const section = segments[2];
    if (!section) return 'home';
    return section;
  }
  return segments[0] ?? 'home';
}

export function buildContextPack(input: ContextPackInput): SupportContextPack {
  const ids = input.errorRequestId ? [...input.requestIds.filter((id) => id !== input.errorRequestId), input.errorRequestId] : input.requestIds;
  const lastRequestIds = ids.slice(-REQUEST_ID_RING_SIZE);
  return {
    platform: 'web',
    appVersion: input.appVersion,
    route: routePatternOf(input.pathname),
    screen: screenOf(input.pathname),
    ...(lastRequestIds.length > 0 ? { lastRequestIds } : {}),
    ...(input.lastErrorId ? { lastErrorId: input.lastErrorId } : {}),
    ...(input.guideId ? { guideId: input.guideId } : {}),
    ...(input.feature ? { feature: input.feature } : {}),
    ...(input.errorCode ? { errorCode: input.errorCode, ...(input.errorRequestId ? { requestId: input.errorRequestId } : {}) } : {}),
  };
}
