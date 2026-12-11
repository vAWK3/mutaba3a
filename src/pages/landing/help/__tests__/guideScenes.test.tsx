import fs from 'node:fs';
import path from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GuideScene } from '../GuideScene';

/**
 * Release QA 2026-12-11 (web-built.help.promoted-guide-pages): four guides promoted to the website drew no pictures
 * because their scenes were never added to GuideScene's map. Every scene a web guide names must draw.
 */
const GUIDES = path.resolve(__dirname, '../../../../content/guides');

describe('the website guide pages', () => {
  it('draw every scene a web guide names, its hero and each step', () => {
    const missing: string[] = [];
    for (const file of fs.readdirSync(GUIDES).filter((name) => name.endsWith('.json'))) {
      const guide = JSON.parse(fs.readFileSync(path.join(GUIDES, file), 'utf8')) as { surfaces?: string[]; hero?: unknown; steps?: Array<{ scene?: string }> };
      if (!guide.surfaces?.includes('web')) continue;
      const scenes = [typeof guide.hero === 'string' ? guide.hero : null, ...(guide.steps ?? []).map((step) => step.scene ?? null)];
      for (const scene of scenes) {
        if (!scene) continue;
        const { container, unmount } = render(<GuideScene name={scene} size={10} />);
        if (!container.querySelector('.help-scene svg')) missing.push(`${file}: ${scene}`);
        unmount();
      }
    }
    expect(missing).toEqual([]);
  });
});
