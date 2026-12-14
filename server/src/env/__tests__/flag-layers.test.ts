import { describe, expect, it } from 'vitest';
import { applyFlagLayers, describeFlagDrift, layerFiles, NEXT_RELEASE_FLAGS_FILE, PROD_FLAGS_FILE, WIP_FLAGS_FILE } from '../flag-layers.js';
import { FLAGS_SECTION, STAND_INS_SECTION } from '../prod-flags.js';

const PROD = `${FLAGS_SECTION}: x\nA=true\nB=false\nC=true\n\n${STAND_INS_SECTION}: y\nMAILER=memory\n`;
const files = (map: Record<string, string>) => (name: string) => map[name];

describe('layer order', () => {
  it('is wip, next release (only when asked), then production, strongest first', () => {
    expect(layerFiles(false)).toEqual([WIP_FLAGS_FILE, PROD_FLAGS_FILE]);
    expect(layerFiles(true)).toEqual([WIP_FLAGS_FILE, NEXT_RELEASE_FLAGS_FILE, PROD_FLAGS_FILE]);
  });

  it('lets .env and the shell win, then wip over next release over production', () => {
    const env: NodeJS.ProcessEnv = { A: 'from-env' };
    const origin = applyFlagLayers(env, {
      nextRelease: true,
      read: files({ [PROD_FLAGS_FILE]: 'A=prod\nB=prod\nC=prod\nD=prod', [NEXT_RELEASE_FLAGS_FILE]: 'B=next\nC=next', [WIP_FLAGS_FILE]: 'C=wip' }),
    });
    expect(env).toEqual({ A: 'from-env', B: 'next', C: 'wip', D: 'prod' });
    expect(origin).toEqual({ B: NEXT_RELEASE_FLAGS_FILE, C: WIP_FLAGS_FILE, D: PROD_FLAGS_FILE });
  });

  it('ignores the next-release file unless asked, and tolerates missing files', () => {
    const env: NodeJS.ProcessEnv = {};
    applyFlagLayers(env, { nextRelease: false, read: files({ [PROD_FLAGS_FILE]: 'B=prod', [NEXT_RELEASE_FLAGS_FILE]: 'B=next' }) });
    expect(env.B).toBe('prod');
    expect(applyFlagLayers({}, { nextRelease: true, read: () => undefined })).toEqual({});
  });
});

describe('the startup line', () => {
  it('says the flags match production', () => {
    expect(describeFlagDrift({ A: 'true', B: 'false', C: 'true', MAILER: 'log' }, PROD, {})).toEqual({ line: 'flags match production', matchesProduction: true });
  });

  it('lists each difference with where it came from', () => {
    const { line, matchesProduction } = describeFlagDrift({ A: 'false', B: 'false' }, PROD, { A: WIP_FLAGS_FILE });
    expect(matchesProduction).toBe(false);
    expect(line).toBe('flags differ from production: A=false (production true; WIP file), C=(unset) (production true; .env or shell)');
  });

  it('names the next release when it is the only difference', () => {
    const { line } = describeFlagDrift({ A: 'true', B: 'true', C: 'true' }, PROD, { B: NEXT_RELEASE_FLAGS_FILE });
    expect(line).toBe('flags match production plus the next release: B=true (production false; next release)');
  });

  it('says so when there is no generated file to compare with', () => {
    expect(describeFlagDrift({}, undefined, {}).line).toMatch(/no \.env\.prod-flags/);
  });
});
