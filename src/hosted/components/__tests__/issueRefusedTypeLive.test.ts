import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MUT-1975 (D-B3): a quote never counts toward Starter's documents. At the cap the issue form opens refused, its
 * fields dimmed and dead; the Document type must stay live, or Quote can never be chosen. jsdom does not load the
 * stylesheet, so the rule and the field's class are read from source.
 */
const css = readFileSync(resolve(__dirname, '../../hosted.css'), 'utf8');
const drawer = readFileSync(resolve(__dirname, '../IssueDocumentDrawer.tsx'), 'utf8');

describe('a refused issue form keeps the Document type live', () => {
  it('dims every field but the type field', () => {
    expect(css).toMatch(/\.hp-issue-form\[data-refused="true"\] \.hp-issue-field:not\(\.hp-issue-type-field\)\s*\{[^}]*pointer-events:\s*none/);
    expect(css).not.toMatch(/\.hp-issue-form\[data-refused="true"\] \.hp-issue-field\s*\{/);
  });

  it('marks the Document type field as the one kept live', () => {
    expect(drawer).toMatch(/className="hp-issue-field hp-issue-type-field"[^>]*>\s*<span id=\{`\$\{formId\}-type`\}/);
  });
});
