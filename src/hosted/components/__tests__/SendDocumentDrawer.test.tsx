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
const consentsFor = (given: string[]) => async (_profile: string, email: string) => (given.includes(email) ? { contacts: [{ contactKind: 'EMAIL', contact: email, current: { state: 'GIVEN' }, history: [] }] } : { contacts: [] });
const NONE = { contacts: [] };

function open(props: { customerEmail?: string | null; online?: boolean } = {}) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  const onSent = vi.fn();
  const onClose = vi.fn();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>
          <SendDocumentDrawer profile={P} document={DOC} customerEmail={props.customerEmail ?? null} online={props.online ?? true} onClose={onClose} onSent={onSent} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onSent, onClose };
}
const sendButton = (name = 'Send') => screen.getByRole('button', { name });
const SENT = { copyIndex: 0, to: 'x', deliveryState: 'SENT' };
const addEmail = async (address: string) => {
  const input = screen.getByLabelText(/^(To|Add email)$/);
  await userEvent.type(input, `${address}{Enter}`);
};

beforeEach(() => {
  localStorage.clear();
  api.consents.mockReset();
  api.send.mockReset();
  trackPortal.mockClear();
});

/** MUT-1411, MUT-1582: the Send drawer (server MUT-1435, consent MUT-1184). */
describe('SendDocumentDrawer', () => {
  it('shows the customer email as a chip; with consent on record it is one action', async () => {
    api.consents.mockResolvedValue(GIVEN);
    api.send.mockResolvedValue(SENT);
    const { onSent } = open({ customerEmail: 'rami@example.com' });
    expect(screen.getByText('rami@example.com')).toBeInTheDocument();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    expect(screen.queryByTestId('send-consent')).not.toBeInTheDocument();
    await userEvent.click(sendButton());
    await waitFor(() => expect(onSent).toHaveBeenCalledWith(1));
    expect(api.send).toHaveBeenCalledWith(P.id, 'd1', { channel: 'EMAIL', to: 'rami@example.com' }, expect.any(String));
    expect(trackPortal).toHaveBeenCalledWith('document_sent', { channel: 'email', recipients: 1 });
  });

  it('asks for the address when the customer has none, saves it to the customer, and asks consent before sending', async () => {
    api.consents.mockResolvedValue(NONE);
    api.send.mockResolvedValue(SENT);
    const { onSent } = open();
    expect(sendButton()).toBeDisabled();
    await addEmail('Rami@Example.com');
    const consent = await screen.findByTestId('send-consent');
    expect(screen.getByText('rami@example.com agreed to get documents by email')).toBeInTheDocument();
    expect(sendButton()).toBeDisabled();
    await userEvent.click(consent);
    await userEvent.click(sendButton());
    await waitFor(() => expect(onSent).toHaveBeenCalled());
    expect(api.send).toHaveBeenCalledWith(P.id, 'd1', { channel: 'EMAIL', to: 'rami@example.com', consent: { method: 'ELECTRONIC', wordingVersion: 'v1', source: 'portal' }, saveToCustomer: true }, expect.any(String));
  });

  it('does not save to the customer when that is unticked', async () => {
    api.consents.mockResolvedValue(GIVEN);
    api.send.mockResolvedValue(SENT);
    const { onSent } = open();
    await addEmail('rami@example.com');
    await userEvent.click(await screen.findByTestId('send-save-to-customer'));
    await waitFor(() => expect(sendButton()).toBeEnabled());
    await userEvent.click(sendButton());
    await waitFor(() => expect(onSent).toHaveBeenCalled());
    expect(api.send).toHaveBeenCalledWith(P.id, 'd1', { channel: 'EMAIL', to: 'rami@example.com' }, expect.any(String));
  });

  it('an invalid extra address stays in the field with a message; a valid one becomes a chip; duplicates are ignored', async () => {
    api.consents.mockImplementation(consentsFor(['rami@example.com', 'dana@example.com']));
    open({ customerEmail: 'rami@example.com' });
    await addEmail('not-an-email');
    expect(screen.getByText('Enter a valid email.')).toBeInTheDocument();
    expect(screen.queryByText('not-an-email', { selector: 'bdi' })).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Add email'));
    await addEmail('dana@example.com');
    await addEmail('Rami@Example.com');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    await waitFor(() => expect(sendButton('Send to 2')).toBeEnabled());
  });

  it('sends one request per address, each with its own key', async () => {
    api.consents.mockImplementation(consentsFor(['rami@example.com', 'dana@example.com']));
    api.send.mockResolvedValue(SENT);
    const { onSent } = open({ customerEmail: 'rami@example.com' });
    await addEmail('dana@example.com');
    await waitFor(() => expect(sendButton('Send to 2')).toBeEnabled());
    await userEvent.click(sendButton('Send to 2'));
    await waitFor(() => expect(onSent).toHaveBeenCalledWith(2));
    expect(api.send.mock.calls.map((c) => c[2].to)).toEqual(['rami@example.com', 'dana@example.com']);
    expect(api.send.mock.calls[0]![3]).not.toBe(api.send.mock.calls[1]![3]);
    expect(trackPortal).toHaveBeenCalledWith('document_sent', { channel: 'email', recipients: 2 });
  });

  it('allows at most five addresses', async () => {
    api.consents.mockImplementation(consentsFor([]));
    open({ customerEmail: 'a@example.com' });
    for (const a of ['b', 'c', 'd', 'e']) await addEmail(`${a}@example.com`);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.queryByLabelText('Add email')).not.toBeInTheDocument();
    expect(screen.getByText('Up to 5 addresses.')).toBeInTheDocument();
  });

  it('a partial failure keeps the drawer; Try again resends only the address that did not go, with its first key', async () => {
    api.consents.mockImplementation(consentsFor(['rami@example.com', 'dana@example.com']));
    api.send.mockResolvedValueOnce(SENT).mockRejectedValueOnce(new ApiError(502, 'SEND_FAILED' as never, 'x', null)).mockResolvedValueOnce(SENT);
    const { onSent } = open({ customerEmail: 'rami@example.com' });
    await addEmail('dana@example.com');
    await waitFor(() => expect(sendButton('Send to 2')).toBeEnabled());
    await userEvent.click(sendButton('Send to 2'));
    expect(await screen.findByTestId('send-failed')).toHaveTextContent('Not sent. Try again.');
    expect(screen.getByText('Not sent')).toBeInTheDocument();
    expect(onSent).not.toHaveBeenCalled();
    await userEvent.click(sendButton('Try again'));
    await waitFor(() => expect(onSent).toHaveBeenCalledWith(2));
    expect(api.send).toHaveBeenCalledTimes(3);
    expect(api.send.mock.calls[2]![2].to).toBe('dana@example.com');
    expect(api.send.mock.calls[2]![3]).toBe(api.send.mock.calls[1]![3]);
  });

  it('keeps Send disabled when offline, and closing sends nothing', async () => {
    api.consents.mockResolvedValue(GIVEN);
    const { onClose } = open({ customerEmail: 'rami@example.com', online: false });
    expect(sendButton()).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledWith(false);
    expect(api.send).not.toHaveBeenCalled();
  });

  it('a 409 consent refusal shows that address\'s box; a 429 says too many', async () => {
    api.consents.mockRejectedValue(new ApiError(500, 'INTERNAL' as never, 'x', null));
    api.send.mockRejectedValueOnce(new ApiError(409, 'DIGITAL_CONSENT_REQUIRED' as never, 'x', null)).mockRejectedValueOnce(new ApiError(429, 'RATE_LIMITED' as never, 'x', null));
    open({ customerEmail: 'rami@example.com' });
    await userEvent.click(await screen.findByTestId('send-consent'));
    await userEvent.click(sendButton());
    expect(await screen.findByTestId('send-failed')).toHaveTextContent('Tick that they agreed');
    await userEvent.click(sendButton('Try again'));
    expect(await screen.findByTestId('send-failed')).toHaveTextContent('Too many sent');
  });
});
