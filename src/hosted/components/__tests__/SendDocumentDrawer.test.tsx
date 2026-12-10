import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { profile } from '../../__tests__/harness';
import { ToastProvider } from '../Toast';
import { SendDocumentDrawer } from '../SendDocumentDrawer';

const api = vi.hoisted(() => ({ consents: vi.fn(), send: vi.fn() }));
vi.mock('../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/client')>();
  return { ...real, api: { ...real.api, documentConsents: api.consents, sendIssuedDocument: api.send } };
});
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', () => ({ trackPortal }));

const P = profile({});
const DOC = { id: 'd1', customerId: 'c1' };
const GIVEN = { contacts: [{ contactKind: 'EMAIL', contact: 'rami@example.com', current: { state: 'GIVEN' }, history: [] }] };
const NONE = { contacts: [] };

function open(props: { customerEmail?: string | null; online?: boolean } = {}) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  const onSent = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>
          <SendDocumentDrawer profile={P} document={DOC} customerEmail={props.customerEmail ?? null} online={props.online ?? true} onClose={() => undefined} onSent={onSent} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onSent };
}
const sendButton = () => screen.getByRole('button', { name: 'Send' });

beforeEach(() => {
  localStorage.clear();
  api.consents.mockReset();
  api.send.mockReset();
  trackPortal.mockClear();
});

/** MUT-1411: the Send drawer (server MUT-1435, consent MUT-1184). */
describe('SendDocumentDrawer', () => {
  it('prefills the customer email; with consent on record it is one action', async () => {
    api.consents.mockResolvedValue(GIVEN);
    api.send.mockResolvedValue({ copyIndex: 0, to: 'rami@example.com', deliveryState: 'SENT' });
    const { onSent } = open({ customerEmail: 'rami@example.com' });
    expect(screen.getByLabelText('To')).toHaveValue('rami@example.com');
    await waitFor(() => expect(sendButton()).toBeEnabled());
    expect(screen.queryByTestId('send-consent')).not.toBeInTheDocument();
    await userEvent.click(sendButton());
    await waitFor(() => expect(onSent).toHaveBeenCalled());
    expect(api.send).toHaveBeenCalledWith(P.id, 'd1', { channel: 'EMAIL', to: 'rami@example.com' }, expect.any(String));
    expect(trackPortal).toHaveBeenCalledWith('document_sent', { channel: 'email' });
  });

  it('asks for the address when the customer has none, saves it, and asks consent before sending', async () => {
    api.consents.mockResolvedValue(NONE);
    api.send.mockResolvedValue({ copyIndex: 0, to: 'rami@example.com', deliveryState: 'SENT' });
    const { onSent } = open();
    expect(sendButton()).toBeDisabled();
    await userEvent.type(screen.getByLabelText('To'), 'Rami@Example.com');
    const consent = await screen.findByTestId('send-consent');
    expect(sendButton()).toBeDisabled();
    await userEvent.click(consent);
    await userEvent.click(sendButton());
    await waitFor(() => expect(onSent).toHaveBeenCalled());
    expect(api.send).toHaveBeenCalledWith(P.id, 'd1', { channel: 'EMAIL', to: 'rami@example.com', consent: { method: 'ELECTRONIC', wordingVersion: 'v1', source: 'portal' }, saveToCustomer: true }, expect.any(String));
  });

  it('keeps Send disabled for an invalid address and when offline', async () => {
    api.consents.mockResolvedValue(GIVEN);
    open({ customerEmail: 'not-an-email', online: false });
    expect(sendButton()).toBeDisabled();
    expect(screen.getByText('Enter a valid email.')).toBeInTheDocument();
  });

  it('shows "Not sent. Try again." on a failure and retries with the same key', async () => {
    api.consents.mockResolvedValue(GIVEN);
    api.send.mockRejectedValueOnce(new ApiError(502, 'SEND_FAILED' as never, 'x', null)).mockResolvedValueOnce({ copyIndex: 0, to: 'rami@example.com', deliveryState: 'SENT' });
    const { onSent } = open({ customerEmail: 'rami@example.com' });
    await waitFor(() => expect(sendButton()).toBeEnabled());
    await userEvent.click(sendButton());
    expect(await screen.findByTestId('send-failed')).toHaveTextContent('Not sent. Try again.');
    await userEvent.click(sendButton());
    await waitFor(() => expect(onSent).toHaveBeenCalled());
    expect(api.send.mock.calls[0]![3]).toBe(api.send.mock.calls[1]![3]);
  });

  it('a 409 consent refusal shows the box and says so; a 429 says too many', async () => {
    api.consents.mockRejectedValue(new ApiError(500, 'INTERNAL' as never, 'x', null));
    api.send.mockRejectedValueOnce(new ApiError(409, 'DIGITAL_CONSENT_REQUIRED' as never, 'x', null)).mockRejectedValueOnce(new ApiError(429, 'RATE_LIMITED' as never, 'x', null));
    open({ customerEmail: 'rami@example.com' });
    await userEvent.click(await screen.findByTestId('send-consent'));
    await userEvent.click(sendButton());
    expect(await screen.findByTestId('send-failed')).toHaveTextContent('Tick that they agreed');
    await userEvent.click(sendButton());
    expect(await screen.findByTestId('send-failed')).toHaveTextContent('Too many sent');
  });
});
