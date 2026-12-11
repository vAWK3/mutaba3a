import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { ApiError } from '../../../api/client';
import { VerifySenderPage } from '../VerifySenderPage';
import { senderTokenFromHash } from '../senderLink';

const hoisted = vi.hoisted(() => ({ hash: 't=abc.def', navigate: vi.fn(), verify: vi.fn() }));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const real = await importOriginal<typeof import('@tanstack/react-router')>();
  return { ...real, useLocation: () => ({ hash: hoisted.hash, search: {}, pathname: '/verify-sender' }), useNavigate: () => hoisted.navigate, Link: ({ children, to, className }: { children: React.ReactNode; to: string; className?: string }) => <a href={to} className={className}>{children}</a> };
});
vi.mock('../../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../api/client')>();
  return { ...real, api: { ...real.api, verifyReceiptEmailSender: hoisted.verify } };
});
vi.mock('../../../components/Brand', () => ({ LanguageControl: () => null, Wordmark: () => null }));

function show(language: 'en' | 'ar' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  render(
    <HostedLanguageProvider>
      <VerifySenderPage />
    </HostedLanguageProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  hoisted.hash = 't=abc.def';
  hoisted.navigate.mockReset();
  hoisted.verify.mockReset();
});

describe('senderTokenFromHash', () => {
  it('reads the token from #t=… and nothing else', () => {
    expect(senderTokenFromHash('#t=abc.def')).toBe('abc.def');
    expect(senderTokenFromHash('t=abc')).toBe('abc');
    expect(senderTokenFromHash('')).toBeNull();
    expect(senderTokenFromHash('#x=abc')).toBeNull();
  });
});

/** MUT-1075 (copy deck §9.3): the verification link's landing page. */
describe('VerifySenderPage', () => {
  it('confirms as it opens, with the token from the fragment, and drops it from the URL', async () => {
    hoisted.verify.mockResolvedValue({ state: 'confirmed', email: 'shop@example.com', profileName: 'Studio' });
    show();
    expect(await screen.findByRole('heading', { name: 'Confirmed · shop@example.com → Studio' })).toBeInTheDocument();
    expect(hoisted.verify).toHaveBeenCalledWith('abc.def');
    expect(hoisted.navigate).toHaveBeenCalledWith({ to: '/verify-sender', hash: '', replace: true });
    expect(screen.getByRole('link', { name: 'Open MTB3A' })).toBeInTheDocument();
  });

  it.each([
    ['already', 'This address is already confirmed.'],
    ['expired', 'This link has expired. Ask for a new one in the app.'],
    ['in_use', 'This address is already on another account.'],
  ])('says %s in one line', async (state, line) => {
    hoisted.verify.mockResolvedValue({ state, email: null, profileName: null });
    show();
    expect(await screen.findByRole('heading', { name: line })).toBeInTheDocument();
  });

  it('says the link is no longer active for a missing token or a refused one', async () => {
    hoisted.hash = '';
    show();
    expect(await screen.findByRole('heading', { name: 'This link is no longer active' })).toBeInTheDocument();
    expect(hoisted.verify).not.toHaveBeenCalled();
  });

  it('offers Try again after a failure', async () => {
    hoisted.verify.mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'boom')).mockResolvedValueOnce({ state: 'confirmed', email: 'a@b.co', profileName: 'P' });
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Confirmed · a@b.co → P' })).toBeInTheDocument();
  });

  it('reads in Arabic', async () => {
    hoisted.verify.mockResolvedValue({ state: 'already', email: null, profileName: null });
    show('ar');
    expect(await screen.findByRole('heading', { name: 'هذا العنوان موثَّق.' })).toBeInTheDocument();
  });
});
