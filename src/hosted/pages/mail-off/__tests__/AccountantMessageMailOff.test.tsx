import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { ApiError } from '../../../api/client';
import { MailOffPage } from '../MailOffPage';

const hoisted = vi.hoisted(() => ({ hash: 'tok.sig', navigate: vi.fn(), muteByLink: vi.fn() }));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const real = await importOriginal<typeof import('@tanstack/react-router')>();
  return { ...real, useLocation: () => ({ hash: hoisted.hash, search: { mail: 'accountant-messages' }, pathname: '/mail-off' }), useNavigate: () => hoisted.navigate };
});
vi.mock('../../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../api/client')>();
  return { ...real, api: { ...real.api, messageMuteByLink: hoisted.muteByLink } };
});
vi.mock('../../../components/Brand', () => ({ LanguageControl: () => null, Wordmark: () => null }));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  hoisted.hash = 'tok.sig';
  hoisted.navigate.mockReset();
  hoisted.muteByLink.mockReset();
});
const show = () =>
  render(
    <HostedLanguageProvider>
      <MailOffPage />
    </HostedLanguageProvider>,
  );

/** MUT-984 (ADR-394): one accountant's message mail: it names the accountant and asks before acting. */
describe('the accountant message mail-off page', () => {
  it('reads the accountant first, changes nothing until pressed, then mutes and offers to turn it back on', async () => {
    hoisted.muteByLink.mockResolvedValueOnce({ accountantName: 'Sami Khoury', muted: false }).mockResolvedValueOnce({ accountantName: 'Sami Khoury', muted: true }).mockResolvedValueOnce({ accountantName: 'Sami Khoury', muted: false });
    const user = userEvent.setup();
    show();
    expect(await screen.findByRole('heading', { name: 'Stop emails from Sami Khoury?' })).toBeInTheDocument();
    expect(hoisted.muteByLink).toHaveBeenCalledTimes(1);
    expect(hoisted.muteByLink).toHaveBeenCalledWith('tok.sig');
    await user.click(screen.getByRole('button', { name: 'Stop these emails' }));
    expect(await screen.findByRole('heading', { name: 'Emails from Sami Khoury stopped' })).toBeInTheDocument();
    expect(hoisted.muteByLink).toHaveBeenLastCalledWith('tok.sig', true);
    await user.click(screen.getByRole('button', { name: 'Turn back on' }));
    expect(await screen.findByRole('heading', { name: 'Emails from Sami Khoury are back on' })).toBeInTheDocument();
    expect(hoisted.navigate).toHaveBeenCalledWith(expect.objectContaining({ hash: '', replace: true }));
  });

  it('says the link no longer works on a 404, and with no token', async () => {
    hoisted.muteByLink.mockRejectedValueOnce(new ApiError(404, 'NOT_FOUND', 'x'));
    show();
    expect(await screen.findByText('This link no longer works')).toBeInTheDocument();
    await waitFor(() => expect(hoisted.muteByLink).toHaveBeenCalledTimes(1));
  });
});
