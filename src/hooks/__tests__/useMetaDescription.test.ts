import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useMetaDescription } from '../useMetaDescription';

const tags = () => document.head.querySelectorAll('meta[name="description"]');

beforeEach(() => {
  tags().forEach((tag) => tag.remove());
});

describe('useMetaDescription', () => {
  it('adds the tag, follows the line when it changes, and never adds a second tag', () => {
    const { rerender } = renderHook(({ line }) => useMetaDescription(line), { initialProps: { line: 'Who owes you' } });
    expect(tags()).toHaveLength(1);
    expect(tags()[0]).toHaveAttribute('content', 'Who owes you');

    rerender({ line: 'من عليه لك' });
    expect(tags()).toHaveLength(1);
    expect(tags()[0]).toHaveAttribute('content', 'من عليه لك');
  });

  it("rewrites the page's own tag instead of adding one beside it", () => {
    const own = document.createElement('meta');
    own.name = 'description';
    own.content = 'default';
    document.head.appendChild(own);
    renderHook(() => useMetaDescription('Who owes you'));
    expect(tags()).toHaveLength(1);
    expect(own).toHaveAttribute('content', 'Who owes you');
  });
});
