import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const language = vi.hoisted(() => ({ current: 'he' }));
const statements = vi.hoisted(() => vi.fn());

vi.mock('../../../lib/i18n/core', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLanguage: () => ({ language: language.current }),
}));
vi.mock('../../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/client')>();
  return { ...actual, api: { ...actual.api, statements } };
});

import { ApiError } from '../../api/client';
import { useStatementsAvailability } from '../bankStatementQueries';

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('useStatementsAvailability', () => {
  beforeEach(() => {
    statements.mockReset();
    client = new QueryClient();
  });

  it.each(['he', 'ar', 'en'])('is on in %s once the list loads (Basel 2026-12-11: statements for everybody)', async (lang) => {
    language.current = lang;
    statements.mockResolvedValue({ items: [] });
    const { result } = renderHook(() => useStatementsAvailability('p1'), { wrapper });
    expect(result.current.availability).toBe('checking');
    await waitFor(() => expect(result.current.availability).toBe('on'));
  });

  it('is off in Hebrew when the server has statements off', async () => {
    language.current = 'he';
    statements.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'off'));
    const { result } = renderHook(() => useStatementsAvailability('p1'), { wrapper });
    await waitFor(() => expect(result.current.availability).toBe('off'));
  });
});
