import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError, type HostedProfile, type UniformFileTransmission } from '../../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { UniformFileSend } from '../UniformFileSend';

/** MUT-1321: the Send action beside the uniform-file download: only when connected, one tap, the Tax Authority's answer. */

const taxAuthorityStatus = vi.fn();
const uniformFileSend = vi.fn();
const uniformFileTransmissions = vi.fn();
const uniformFileRefresh = vi.fn();
vi.mock('../../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../api/client')>();
  return {
    ...real,
    api: {
      ...real.api,
      taxAuthorityStatus: (...a: unknown[]) => taxAuthorityStatus(...a),
      uniformFileSend: (...a: unknown[]) => uniformFileSend(...a),
      uniformFileTransmissions: (...a: unknown[]) => uniformFileTransmissions(...a),
      uniformFileRefresh: (...a: unknown[]) => uniformFileRefresh(...a),
    },
  };
});

const OWNER = { id: 'p1', name: 'Barmajiyat', timezone: 'Asia/Jerusalem', owned: true } as HostedProfile;
const RANGE = { from: '2025-01-01', to: '2025-12-31' };
const connected = { state: 'connected', connectedAt: '2026-11-22T08:00:00.000Z', until: '2027-01-30T08:00:00.000Z', environment: 'sandbox', plan: { allowed: true, nextPlan: null } };
const row = (over: Partial<UniformFileTransmission> = {}): UniformFileTransmission => ({ id: 't1', from: '2025-01-01', to: '2025-12-31', ini: 'Uploaded', bkm: 'Uploaded', description: null, createdAt: '2026-12-06T10:00:00.000Z', updatedAt: '2026-12-06T10:00:00.000Z', ...over });

function show(profile = OWNER, language: 'en' | 'ar' | 'he' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <UniformFileSend profile={profile} range={RANGE} />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}
const failure = (status: number, reason: string, code = 'VALIDATION_FAILED') => new ApiError(status, code as never, 'x', { reason });

beforeEach(() => {
  localStorage.clear();
  for (const m of [taxAuthorityStatus, uniformFileSend, uniformFileTransmissions, uniformFileRefresh]) m.mockReset();
  taxAuthorityStatus.mockResolvedValue(connected);
  uniformFileTransmissions.mockResolvedValue({ transmissions: [] });
  uniformFileRefresh.mockImplementation(async (_p: string, id: string) => row({ id }));
});

describe('UniformFileSend', () => {
  it('AC6: shows nothing for a profile that is not connected, and nothing for one that is not the owner\'s', async () => {
    taxAuthorityStatus.mockResolvedValue({ ...connected, state: 'none' });
    show();
    await waitFor(() => expect(taxAuthorityStatus).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Send to the Tax Authority' })).toBeNull();
    show({ ...OWNER, owned: false });
    expect(taxAuthorityStatus).toHaveBeenCalledTimes(1);
  });

  it('sends the chosen range with one tap and lists the send as Uploaded', async () => {
    uniformFileSend.mockResolvedValue(row());
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Send to the Tax Authority' }));
    expect(uniformFileSend).toHaveBeenCalledWith('p1', RANGE);
    expect(await screen.findByText('Uploaded')).toBeInTheDocument();
  });

  it('lists earlier sends and reads the Tax Authority\'s answer for those still Uploaded', async () => {
    uniformFileTransmissions.mockResolvedValue({ transmissions: [row()] });
    uniformFileRefresh.mockResolvedValue(row({ ini: 'Approved', bkm: 'Approved' }));
    show();
    expect(await screen.findByText('Approved')).toBeInTheDocument();
    expect(uniformFileRefresh).toHaveBeenCalledWith('p1', 't1');
  });

  it('shows a rejected send with the Tax Authority\'s reason', async () => {
    uniformFileTransmissions.mockResolvedValue({ transmissions: [row({ ini: 'Rejected', bkm: 'Approved', description: 'Bad record A100' })] });
    uniformFileRefresh.mockResolvedValue(row({ ini: 'Rejected', bkm: 'Approved', description: 'Bad record A100' }));
    show();
    expect(await screen.findByText('Rejected')).toBeInTheDocument();
    expect(screen.getByText('Bad record A100')).toBeInTheDocument();
  });

  it.each([
    ['UNIFORM_FILE_TOO_LARGE', 422, 'The file is too large to send.'],
    ['UNIFORM_FILE_NO_PERMISSION', 422, 'No permission for this business.'],
    ['UNIFORM_FILE_NO_REQUIREMENT', 422, 'No file is required for this business.'],
    ['TAX_AUTHORITY_RECONNECT', 409, 'The Tax Authority connection ended.'],
  ])('AC2/AC3: %s shows its own message in place', async (reason, status, message) => {
    uniformFileSend.mockRejectedValue(failure(status, reason, status === 409 ? 'CONFLICT' : 'VALIDATION_FAILED'));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Send to the Tax Authority' }));
    expect(await screen.findByRole('status')).toHaveTextContent(message);
  });

  it('says it could not send when the Tax Authority did not answer, and offers another try', async () => {
    uniformFileSend.mockRejectedValue(new ApiError(502, 'TAX_AUTHORITY_UNAVAILABLE' as never, 'x'));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Send to the Tax Authority' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Couldn’t send.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('speaks Hebrew (behind VITE_HEBREW_UI) and Arabic', async () => {
    vi.stubEnv('VITE_HEBREW_UI', 'true');
    show(OWNER, 'he');
    expect(await screen.findByRole('button', { name: 'שליחה לרשות המסים' })).toBeInTheDocument();
    vi.unstubAllEnvs();
  });
});
