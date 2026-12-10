import { describe, expect, it } from 'vitest';
import { serverPostHogEnabled } from '../telemetry-gate.js';

const KEY = 'phc_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';

describe('serverPostHogEnabled (ADR-236, MUT-1018)', () => {
  it('sends from production with a key', () => {
    expect(serverPostHogEnabled({ runtimeEnv: 'production', flag: undefined, key: KEY })).toBe(true);
  });
  it.each(['development', 'test', 'staging'])('sends nothing from %s', (runtimeEnv) => {
    expect(serverPostHogEnabled({ runtimeEnv, flag: undefined, key: KEY })).toBe(false);
  });
  it('POSTHOG_ENABLED=false forces off even in production', () => {
    expect(serverPostHogEnabled({ runtimeEnv: 'production', flag: false, key: KEY })).toBe(false);
  });
  it('POSTHOG_ENABLED=true forces on outside production', () => {
    expect(serverPostHogEnabled({ runtimeEnv: 'development', flag: true, key: KEY })).toBe(true);
  });
  it('no key is always off', () => {
    expect(serverPostHogEnabled({ runtimeEnv: 'production', flag: true, key: undefined })).toBe(false);
  });
});
