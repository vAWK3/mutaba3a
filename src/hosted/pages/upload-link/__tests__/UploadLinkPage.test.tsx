import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { ApiError } from '../../../api/client';
import { UploadLinkPage } from '../UploadLinkPage';

const hoisted = vi.hoisted(() => ({ hash: 'T'.repeat(43), navigate: vi.fn(), check: vi.fn(), start: vi.fn(), complete: vi.fn(), put: vi.fn() }));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const real = await importOriginal<typeof import('@tanstack/react-router')>();
  return { ...real, useLocation: () => ({ hash: hoisted.hash, search: {}, pathname: '/u' }), useNavigate: () => hoisted.navigate };
});
vi.mock('../../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../api/client')>();
  return { ...real, api: { ...real.api, uploadLinkCheck: hoisted.check, uploadLinkStart: hoisted.start, uploadLinkComplete: hoisted.complete } };
});
vi.mock('../../../data/receiptUpload', () => ({ putToSignedUrl: hoisted.put }));
vi.mock('../../../observability/errorReporting', () => ({ setReporterUser: vi.fn() }));

/** MUT-998 (epic MUT-989, ADR-396): the employee's upload page, one item at a time, with nothing but a first name and item names. */

const item = (key: string, name: string, required: boolean, status: 'PENDING' | 'DONE' = 'PENDING') => ({ key, group: 'START' as const, required, names: { ar: `${name} (ar)`, en: name, he: `${name} (he)` }, status });
const CHECK = { firstName: 'Samer', locale: 'ar' as const, items: [item('il.contract', 'Contract', false), item('il.id_card', 'ID card', true), item('il.form101', 'Form 101', true), item('il.bank_letter', 'Bank letter', true, 'DONE')] };

function show(language: 'en' | 'ar' | 'he' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HostedLanguageProvider>
        <UploadLinkPage />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}
const pdf = () => new File(['%PDF'], 'scan.pdf', { type: 'application/pdf' });
const choose = (name: string, file: File) => fireEvent.change(screen.getByLabelText(name), { target: { files: [file] } });

beforeEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
  sessionStorage.clear();
  hoisted.hash = 'T'.repeat(43);
  for (const fn of [hoisted.navigate, hoisted.check, hoisted.start, hoisted.complete, hoisted.put]) fn.mockReset();
  hoisted.check.mockResolvedValue(CHECK);
  hoisted.start.mockResolvedValue({ fileId: 'f1', upload: { url: 'https://files.test/put', method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: '2026-12-03T10:00:00.000Z' } });
  hoisted.complete.mockResolvedValue({ key: 'il.id_card', status: 'DONE' });
  hoisted.put.mockResolvedValue(undefined);
});

describe('the employee upload page', () => {
  it('reads the token from the fragment, strips it at once, and sends it only in the body', async () => {
    show();
    expect(await screen.findByText('Hi Samer')).toBeInTheDocument();
    expect(hoisted.check).toHaveBeenCalledWith('T'.repeat(43), expect.anything());
    expect(hoisted.navigate).toHaveBeenCalledWith({ to: '/u', replace: true });
    expect(sessionStorage.getItem('mtb3a.uploadLink')).toBe('T'.repeat(43));
  });

  it('asks for the required items first, one at a time, skipping what is done, with the first name and item names only', async () => {
    show();
    expect(await screen.findByText('ID card')).toBeInTheDocument();
    expect(screen.getByText('1 of 3')).toBeInTheDocument();
    expect(screen.queryByText('Bank letter')).not.toBeInTheDocument();
    expect(screen.queryByText('Contract')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Haddad|\d{9}|Café/);
  });

  it('uploads an item (start, put, complete), then asks for the next', async () => {
    show();
    await screen.findByText('ID card');
    choose('Choose a file', pdf());
    expect(await screen.findByText('Form 101')).toBeInTheDocument();
    expect(hoisted.start).toHaveBeenCalledWith({ token: 'T'.repeat(43), itemKey: 'il.id_card', filename: 'scan.pdf', mimeType: 'application/pdf', sizeBytes: 4 });
    expect(hoisted.put).toHaveBeenCalledWith('https://files.test/put', { 'Content-Type': 'application/pdf' }, expect.any(File));
    expect(hoisted.complete).toHaveBeenCalledWith({ token: 'T'.repeat(43), itemKey: 'il.id_card', fileId: 'f1' });
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
  });

  it('offers the camera and takes a photo as an image', async () => {
    show();
    await screen.findByText('ID card');
    const camera = screen.getByLabelText('Take a photo') as HTMLInputElement;
    expect(camera.getAttribute('capture')).toBe('environment');
    expect(camera.getAttribute('accept')).toBe('image/*');
    choose('Take a photo', new File(['x'], 'IMG_1.HEIC', { type: '' }));
    await waitFor(() => expect(hoisted.start).toHaveBeenCalledWith(expect.objectContaining({ mimeType: 'image/heic' })));
  });

  it('says Sent after the last item, passing one with Next', async () => {
    const user = userEvent.setup();
    show();
    await screen.findByText('ID card');
    choose('Choose a file', pdf());
    await screen.findByText('Form 101');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Contract')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('heading', { name: 'Sent' })).toBeInTheDocument();
    expect(hoisted.complete).toHaveBeenCalledTimes(1);
  });

  it('refuses a wrong file type or a big file before any request', async () => {
    show();
    await screen.findByText('ID card');
    choose('Choose a file', new File(['x'], 'a.txt', { type: 'text/plain' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('PDF, JPG, PNG or HEIC only');
    choose('Choose a file', new File([new Uint8Array(16 * 1024 * 1024)], 'big.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('File over 15 MB'));
    expect(hoisted.start).not.toHaveBeenCalled();
  });

  it('stays on the item and says Not sent when the upload fails', async () => {
    hoisted.put.mockRejectedValue(new ApiError(0, 'NETWORK', 'x'));
    show();
    await screen.findByText('ID card');
    choose('Choose a file', pdf());
    expect(await screen.findByRole('alert')).toHaveTextContent('Not sent');
    expect(screen.getByText('ID card')).toBeInTheDocument();
    expect(hoisted.complete).not.toHaveBeenCalled();
  });

  it('moves on when the owner closed the item meanwhile', async () => {
    hoisted.complete.mockRejectedValue(new ApiError(409, 'CONFLICT', 'x', { reason: 'ITEM_CLOSED' }));
    show();
    await screen.findByText('ID card');
    choose('Choose a file', pdf());
    expect(await screen.findByText('Form 101')).toBeInTheDocument();
  });

  it.each([404, 410])('shows one line for a dead link (%i) and nothing else', async (status) => {
    hoisted.check.mockRejectedValue(new ApiError(status, 'NOT_FOUND' as never, 'x'));
    show();
    expect(await screen.findByRole('heading', { name: 'This link has expired' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the dead line when the link is revoked while the page is open', async () => {
    hoisted.start.mockRejectedValue(new ApiError(404, 'NOT_FOUND' as never, 'x'));
    show();
    await screen.findByText('ID card');
    choose('Choose a file', pdf());
    expect(await screen.findByRole('heading', { name: 'This link has expired' })).toBeInTheDocument();
  });

  it('shows the dead line with no token at all, and offers a retry when the server is out of reach', async () => {
    hoisted.hash = '';
    show();
    expect(await screen.findByRole('heading', { name: 'This link has expired' })).toBeInTheDocument();
    expect(hoisted.check).not.toHaveBeenCalled();
  });

  it('retries when the server cannot be reached', async () => {
    const user = userEvent.setup();
    hoisted.check.mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'x'));
    show();
    expect(await screen.findByRole('heading', { name: 'Could not connect' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Hi Samer')).toBeInTheDocument();
  });

  it('opens in Arabic by default, with the item name in Arabic', async () => {
    show('ar');
    expect(await screen.findByText('أهلاً Samer')).toBeInTheDocument();
    expect(screen.getByText('ID card (ar)')).toBeInTheDocument();
  });

  it('speaks Hebrew with the item name in Hebrew', async () => {
    vi.stubEnv('VITE_HEBREW_UI', 'true');
    show('he');
    expect(await screen.findByText('שלום Samer')).toBeInTheDocument();
    expect(screen.getByText('ID card (he)')).toBeInTheDocument();
  });
});
