/**
 * BAR-77 (ADR-720, ADR-721): MTB3A's client for the passkey service (`barmajiyat-platform/services/passkey`, contract
 * `openapi.yaml` 0.9.0, read by hand: consumers never install a service). Two reads, both safe to lose:
 *  - `count(uid)`: how many Barmajiyat passkeys the person holds, by uid with this app's service key
 *    (`GET /v1/people/{uid}/passkeys/count`). The offer never shows when one exists.
 *  - `door()`: the kill switch (`GET /v1/config`, public, cached 60 s): `passkeyDoor` false hides the Passkey link.
 * Any failure is "unknown": the count is null (the offer stays hidden) and the door stays on (sign-in never depends on this).
 */
export interface PasskeyServiceClient {
  /** null = unknown (the service is down or refused). Never throws. */
  count(uid: string): Promise<number | null>;
  /** false only when the service says the door is off; unknown = true. Cached 60 s. Never throws. */
  door(): Promise<boolean>;
}

export interface PasskeyServiceConfig {
  baseUrl: string;
  /** This app's name in the service's key list (`mtb3a`). */
  app: string;
  /** The raw secret; the service holds only its SHA-256. Never logged. */
  secret: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  /** A call that takes longer is "unknown": /v1/me and the sign-in door must stay quick. */
  timeoutMs?: number;
}

/** The config answer is reused this long (the service itself caches it 60 s). */
export const PASSKEY_DOOR_TTL_MS = 60_000;
const TIMEOUT_MS = 1_500;

export function createPasskeyServiceClient(config: PasskeyServiceConfig): PasskeyServiceClient {
  const doFetch = config.fetch ?? globalThis.fetch;
  const now = config.now ?? Date.now;
  let door: { on: boolean; at: number } | null = null;
  let doorInFlight: Promise<boolean> | null = null;

  async function get(path: string, headers: Record<string, string>): Promise<unknown | null> {
    try {
      const res = await doFetch(new URL(path, config.baseUrl), { method: 'GET', headers, signal: AbortSignal.timeout(config.timeoutMs ?? TIMEOUT_MS) });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async function readDoor(): Promise<boolean> {
    const body = (await get('/v1/config', {})) as { passkeyDoor?: unknown } | null;
    // Unknown keeps the last answer for this long too, then reads again; a first failure keeps the door on.
    const on = typeof body?.passkeyDoor === 'boolean' ? body.passkeyDoor : (door?.on ?? true);
    door = { on, at: now() };
    return on;
  }

  return {
    async count(uid) {
      const body = (await get(`/v1/people/${encodeURIComponent(uid)}/passkeys/count`, { 'x-service-key': `${config.app}.${config.secret}` })) as { count?: unknown } | null;
      return typeof body?.count === 'number' && Number.isInteger(body.count) && body.count >= 0 ? body.count : null;
    },
    async door() {
      if (door && now() - door.at < PASSKEY_DOOR_TTL_MS) return door.on;
      doorInFlight ??= readDoor().finally(() => {
        doorInFlight = null;
      });
      return doorInFlight;
    },
  };
}
