import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/hosted/hosted.css', 'utf8');
const bodyOf = (selector: string) => css.split('\n').find((line) => line.trim().startsWith(`${selector} {`)) ?? '';

describe('an issued document in the drawer (MUT-2503)', () => {
  it('stacks the details above the PDF, so they are not pinned over it', () => {
    expect(bodyOf('.hp-issued-doc-embedded .hp-issued-doc-layout')).toContain('display: block');
    expect(bodyOf('.hp-issued-doc-embedded .hp-issued-doc-rail')).toContain('position: static');
  });

  it('keeps the details pinned beside the PDF on the full page', () => {
    expect(css).toMatch(/^ {2}\.hp-issued-doc-rail \{[^}]*position: sticky/m);
  });
});
