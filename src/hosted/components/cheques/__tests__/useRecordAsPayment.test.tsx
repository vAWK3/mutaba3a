import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { HostedProfile } from '../../../api/client';
import { ChequeBlock } from '../ChequeBlock';
import { emptyDraft, type ChequeDraft } from '../chequeForm';
import { useRecordAsPayment } from '../useRecordAsPayment';

/** MUT-1827: the own-cheque card offers Record as a payment only where bills can be written; it opens What does it pay?. */

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('../../../analytics/portalAnalytics', () => ({ trackPortal: vi.fn(async () => {}) }));

const OWN: ChequeDraft = { ...emptyDraft('own1'), number: '004812', bankCode: '10', branch: '912', account: '165521', maturityOn: '2026-12-20', amount: '4680.00', payee: 'Ramallah Print House', own: true, ownAccount: '5521', source: 'scan', read: ['number'] };

function Host({ bills }: { bills: boolean }) {
  const profile = { id: 'org-1', access: { bills: bills ? 'read-write' : 'none' } } as unknown as HostedProfile;
  const record = useRecordAsPayment(profile, 'ILS', true);
  return (
    <>
      <ChequeBlock profileId="org-1" direction="RECEIVED" currency="ILS" drafts={[OWN]} onChange={() => undefined} reader {...record.props} />
      {record.sheet}
    </>
  );
}

const mount = (bills: boolean) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HostedLanguageProvider>
        <Host bills={bills} />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
});
afterEach(() => vi.unstubAllGlobals());

describe('useRecordAsPayment', () => {
  it('shows Record as a payment beside It\'s received, and the button opens What does it pay?', async () => {
    const user = userEvent.setup();
    mount(true);
    await user.click(screen.getByRole('button', { name: 'Record as a payment' }));
    expect(await screen.findByText('What does it pay?')).toBeInTheDocument();
    expect(screen.getByTestId('what-pays-expense')).toBeInTheDocument();
  });

  it('offers only It\'s received where the profile cannot write bills', () => {
    mount(false);
    expect(screen.queryByRole('button', { name: 'Record as a payment' })).toBeNull();
    expect(screen.getByTestId('cheque-own-received')).toBeInTheDocument();
  });
});
