import type { Context } from 'hono';
import { ApiError } from '../errors.js';
import type { LedgerStore, SessionRecord, UserRecord } from '../repositories/ports.js';

/**
 * Basel's rule of 30 December 2026: nobody uses MTB3A without a Barmajiyat account, people who already have an MTB3A account included.
 * BARMAJIYAT_REQUIRED switches it on. While it is on, a signed-in person with no linked Barmajiyat account reaches only
 * DOOR_OPEN_ENDPOINTS; everything else answers 403 BARMAJIYAT_LINK_REQUIRED, before any profile, gate or read.
 *
 *   portal (cookie session)       owed at once
 *   phone (device session)        owed from the platform's build on (…_IOS_FROM_BUILD, …_ANDROID_FROM_BUILD): an older build has no
 *                                 screen for it. A request that names no platform or build passes until the minimum version has
 *                                 left no such phone behind (`unnamedOwes`).
 *   an agent on /mcp              owed: it acts as the person. The grant is kept and works again once the person is linked.
 *   API keys, paired devices, Malafat's delegated token, shared links, webhooks, jobs: never.
 */
export interface BarmajiyatDoor {
  required: boolean;
  /** Undefined = no build of this platform is asked. */
  iosFromBuild?: number | undefined;
  androidFromBuild?: number | undefined;
  /** A phone session that names no platform or build owes the link too. Only a build older than MUT-293, or a changed one, names none. */
  unnamedOwes?: boolean | undefined;
}

interface DoorSettings {
  BARMAJIYAT_REQUIRED: boolean;
  BARMAJIYAT_REQUIRED_IOS_FROM_BUILD?: number | undefined;
  BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD?: number | undefined;
  IOS_MIN_BUILD?: number | undefined;
  ANDROID_MIN_BUILD?: number | undefined;
  MIN_BUILD_CHECK_DISABLED: boolean;
}

/** Leaving the build out stops working as a way round once both minimum versions have reached the builds that have the screen. */
export function barmajiyatDoorOf(s: DoorSettings): BarmajiyatDoor {
  const reached = (min: number | undefined, from: number | undefined): boolean => min !== undefined && from !== undefined && min >= from;
  return {
    required: s.BARMAJIYAT_REQUIRED,
    iosFromBuild: s.BARMAJIYAT_REQUIRED_IOS_FROM_BUILD,
    androidFromBuild: s.BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD,
    unnamedOwes: !s.MIN_BUILD_CHECK_DISABLED && reached(s.IOS_MIN_BUILD, s.BARMAJIYAT_REQUIRED_IOS_FROM_BUILD) && reached(s.ANDROID_MIN_BUILD, s.BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD),
  };
}

export const DOOR_OFF: BarmajiyatDoor = { required: false };
export const BARMAJIYAT_LINK_ENDPOINT = 'POST /v1/me/barmajiyat-link';

/** What a person who owes the link still reaches: who they are, linking, signing out, and what the law gives them (closing the account, their data). */
export const DOOR_OPEN_ENDPOINTS: ReadonlySet<string> = new Set([
  'GET /v1/me',
  BARMAJIYAT_LINK_ENDPOINT,
  'DELETE /v1/sessions/current',
  'DELETE /v1/device-sessions/current',
  'POST /v1/me/closure',
  'DELETE /v1/me/closure',
  'GET /v1/records-export',
  'GET /v1/records-export/receipts/:receiptId',
  'GET /v1/records-export/conversation-files/:fileId',
]);

export const linkRequired = (): ApiError => new ApiError('BARMAJIYAT_LINK_REQUIRED', 'Continue with Barmajiyat to use this account');

type SessionKind = SessionRecord['kind'];

/** Whether this surface is asked at all. The kind comes from the session, never from a header, so a portal can't pass as a phone. */
export function doorCovers(door: BarmajiyatDoor, kind: SessionKind, header: (name: string) => string | undefined): boolean {
  if (!door.required) return false;
  if (kind === 'cookie') return true;
  const platform = header('x-app-platform');
  const build = Number.parseInt(header('x-app-build') ?? '', 10);
  if ((platform !== 'ios' && platform !== 'android') || !Number.isInteger(build)) return door.unnamedOwes === true;
  const from = platform === 'ios' ? door.iosFromBuild : door.androidFromBuild;
  return from !== undefined && build >= from;
}

export async function owesLink(store: Pick<LedgerStore, 'barmajiyatIdentities'>, userId: string): Promise<boolean> {
  return (await store.barmajiyatIdentities.findByUser(userId)) === null;
}

/** An operator is linked by the operator script only, so the console stays open to one who isn't yet; their own books don't. */
const isConsole = (user: UserRecord, endpoint: string): boolean => user.operatorAt !== null && / \/v1\/operator(\/|$)/.test(endpoint);

/** Throws the refusal when this session owes the link and `endpoint` isn't open to it. */
export async function assertThroughDoor(c: Context, door: BarmajiyatDoor, store: Pick<LedgerStore, 'barmajiyatIdentities'>, user: UserRecord, session: SessionRecord, endpoint: string): Promise<void> {
  if (!doorCovers(door, session.kind, (name) => c.req.header(name))) return;
  if (DOOR_OPEN_ENDPOINTS.has(endpoint) || isConsole(user, endpoint)) return;
  if (await owesLink(store, user.id)) throw linkRequired();
}
