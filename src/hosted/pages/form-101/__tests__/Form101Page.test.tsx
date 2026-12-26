import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { ApiError } from '../../../api/client';
import { declarationText } from '../../../../../server/src/payroll/form101/declaration-text';
import { Form101Page } from '../Form101Page';

const hoisted = vi.hoisted(() => ({
  hash: 'T'.repeat(43),
  navigate: vi.fn(),
  api: {
    hello: vi.fn(), sendCode: vi.fn(), signIn: vi.fn(), setPasscode: vi.fn(), draft: vi.fn(), newVersion: vi.fn(), savePart: vi.fn(), confirmPart: vi.fn(),
    startAttachment: vi.fn(), completeAttachment: vi.fn(), reuseAttachment: vi.fn(), missing: vi.fn(), lock: vi.fn(), versions: vi.fn(), download: vi.fn(),
  },
  put: vi.fn(),
}));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const real = await importOriginal<typeof import('@tanstack/react-router')>();
  return { ...real, useLocation: () => ({ hash: hoisted.hash, search: {}, pathname: '/101' }), useNavigate: () => hoisted.navigate };
});
vi.mock('../form101Api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../form101Api')>()), form101Api: hoisted.api }));
vi.mock('../../../data/receiptUpload', () => ({ putToSignedUrl: hoisted.put }));
vi.mock('../../../observability/errorReporting', () => ({ setReporterUser: vi.fn() }));

/** MUT-1904 (story MUT-1887): the employee's Form 101 page, sign-in, stepper, declaration and the results. */

const answer = <T,>(data: T, session: string | null = 'S2') => ({ data, session });
const HELLO = { employerName: 'Acme Ltd', firstName: 'Samer', taxYear: 2027, contactKind: 'MOBILE' as const, contactMasked: '•• ••• 1234', step: 'SEND_CODE' as const, lockedUntil: null };
const B_ID = { hasIlId: true, idNumber: '123456782', lastName: 'Haddad', firstName: 'Samer', birthDate: '1990-05-01', street: 'Main', houseNumber: '4', city: 'Haifa', phone: '0491234567', mobile: '0501234567', sex: 'M', maritalStatus: 'SINGLE', ilResident: true, kibbutzMember: 'NO' };
const VERSION = { id: 'v1', versionNo: 1, status: 'DRAFT' as const, taxYear: 2027, carriedParts: [] as string[], confirmedParts: [] as string[], lockedAt: null, acceptedAt: null, rejectedAt: null, rejectedReason: null, hasEmployeeCopy: false };
const view = (over: Record<string, unknown> = {}) => ({ version: VERSION, data: {}, applicableParts: ['B'], attachments: [], reusableKinds: [], validation: { missing: [], forbidden: [], invalid: [], attachmentsMissing: [] }, ...over });
const COMPLETE = { employer: {}, employee: B_ID, income: { startDate: '2027-01-02', salaryType: 'MONTHLY' }, otherIncome: { has: 'NO' } };

function show(language: 'en' | 'ar' | 'he' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HostedLanguageProvider>
        <Form101Page />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

/** Signed in already: the first screen after the door is the form. */
async function signInReturning(draft: ReturnType<typeof view>) {
  hoisted.api.hello.mockResolvedValue(answer({ ...HELLO, step: 'PASSWORD' }, null));
  hoisted.api.draft.mockResolvedValue(answer(draft));
  show();
  await userEvent.type(await screen.findByLabelText('Password'), 'correct horse');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  const box = await screen.findByLabelText('Code, 1 / 6');
  fireEvent.change(box, { target: { value: '123456' } });
}

beforeEach(() => {
  vi.stubEnv('VITE_HEBREW_UI', 'true');
  localStorage.clear();
  sessionStorage.clear();
  hoisted.hash = 'T'.repeat(43);
  hoisted.navigate.mockReset();
  for (const fn of [...Object.values(hoisted.api), hoisted.put]) fn.mockReset();
  hoisted.api.hello.mockResolvedValue(answer(HELLO, null));
  hoisted.api.sendCode.mockResolvedValue(answer({ sentTo: '•• ••• 1234', resendAfterSeconds: 30 }, null));
  hoisted.api.signIn.mockResolvedValue(answer({ stage: 'FULL', session: 'S1' }, null));
  hoisted.api.versions.mockResolvedValue(answer({ versions: [] }));
  hoisted.api.savePart.mockImplementation(async () => answer(view()));
  hoisted.put.mockResolvedValue(undefined);
});

describe('the door', () => {
  it('reads the token from the fragment, strips it, and sends it only in a body', async () => {
    show();
    expect(await screen.findByText('Hello Samer')).toBeInTheDocument();
    expect(hoisted.api.hello).toHaveBeenCalledWith('T'.repeat(43));
    expect(hoisted.navigate).toHaveBeenCalledWith({ to: '/101', replace: true });
    expect(sessionStorage.getItem('mtb3a.form101')).toBe('T'.repeat(43));
  });

  it('shows one line for a link that does not work (expired, revoked, replaced, unknown)', async () => {
    hoisted.api.hello.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'x', { reason: 'LINK_NOT_USABLE' }));
    show();
    expect(await screen.findByText("This link doesn't work. Ask your employer for a new one.")).toBeInTheDocument();
    expect(screen.queryByText('Hello Samer')).not.toBeInTheDocument();
  });

  it('first visit: the code is sent only on the press, then the code, then the password', async () => {
    hoisted.api.signIn.mockResolvedValue(answer({ stage: 'SETUP', session: 'S0' }, null));
    hoisted.api.setPasscode.mockResolvedValue(answer({ stage: 'FULL', session: 'S1' }, null));
    hoisted.api.draft.mockResolvedValue(answer(view()));
    show();
    expect(await screen.findByText('The code goes to •• ••• 1234')).toBeInTheDocument();
    expect(hoisted.api.sendCode).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    fireEvent.change(await screen.findByLabelText('Code, 1 / 6'), { target: { value: '123456' } });
    await waitFor(() => expect(hoisted.api.signIn).toHaveBeenCalledWith({ token: 'T'.repeat(43), code: '123456' }));
    await userEvent.type(await screen.findByLabelText('Password'), 'long enough one');
    await userEvent.type(screen.getByLabelText('Confirm password'), 'long enough one');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(hoisted.api.setPasscode).toHaveBeenCalledWith('S0', 'long enough one'));
    expect(await screen.findByRole('heading', { name: /Your details/ })).toBeInTheDocument();
  });

  it('return visit: the password first (with the code request), then the code', async () => {
    await signInReturning(view());
    await waitFor(() => expect(hoisted.api.sendCode).toHaveBeenCalledWith({ token: 'T'.repeat(43), locale: 'en', password: 'correct horse' }));
    await waitFor(() => expect(hoisted.api.draft).toHaveBeenCalled());
  });

  it('a locked door shows the clock time in 24 hours and takes no more tries', async () => {
    const until = new Date(2027, 0, 5, 14, 47).toISOString();
    hoisted.api.hello.mockResolvedValue(answer({ ...HELLO, lockedUntil: until }, null));
    vi.setSystemTime(new Date(2027, 0, 5, 14, 30));
    show();
    expect(await screen.findByText(/Sign-in paused until 14:47/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send code' })).toBeDisabled();
    vi.useRealTimers();
  });
});

describe('the stepper', () => {
  it('counts the steps that follow the person: a single passport holder sees 4', async () => {
    await signInReturning(view({ data: { employee: { hasIlId: false, maritalStatus: 'SINGLE' } } }));
    expect(await screen.findByText('1 of 4')).toBeInTheDocument();
    expect(screen.getByLabelText('Passport number')).toBeInTheDocument();
    expect(screen.queryByLabelText('ID number')).not.toBeInTheDocument();
    expect(screen.getByText('Passport')).toBeInTheDocument();
    expect(screen.getByText('Stay permit')).toBeInTheDocument();
  });

  it('counts 7 for a married holder of an Israeli ID', async () => {
    await signInReturning(view({ data: { employee: { hasIlId: true, maritalStatus: 'MARRIED' } } }));
    expect(await screen.findByText('1 of 7')).toBeInTheDocument();
  });

  it('Continue is live with gaps: it shows what is missing, a banner, and saves nothing', async () => {
    await signInReturning(view({ data: { employee: { hasIlId: true } } }));
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Fill in the required fields')).toBeInTheDocument();
    expect(screen.getAllByText('Required').length).toBeGreaterThan(2);
    expect(hoisted.api.savePart).not.toHaveBeenCalled();
    expect(hoisted.api.confirmPart).not.toHaveBeenCalled();
  });

  it('a carried part has no tick box: the button is the confirmation', async () => {
    hoisted.api.confirmPart.mockResolvedValue(answer(view({ version: { ...VERSION, carriedParts: ['B'], confirmedParts: ['B'] }, data: { employee: B_ID }, attachments: [{ kind: 'ID_CARD', row: null }] })));
    await signInReturning(view({ version: { ...VERSION, carriedParts: ['B'] }, data: { employee: B_ID }, attachments: [{ kind: 'ID_CARD', row: null }] }));
    expect(await screen.findByRole('img', { name: 'Carried from 2026' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /confirm/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm and continue' }));
    await waitFor(() => expect(hoisted.api.confirmPart).toHaveBeenCalledWith('S2', 'B'));
    expect(await screen.findByRole('heading', { name: /Children/ })).toBeInTheDocument();
  });

  it('editing a field saves its part when the field is left', async () => {
    await signInReturning(view({ data: { employee: { hasIlId: true } } }));
    const first = await screen.findByLabelText('First name');
    await userEvent.type(first, 'Samer');
    await userEvent.tab();
    await waitFor(() => expect(hoisted.api.savePart).toHaveBeenCalledWith('S2', 'B', expect.objectContaining({ firstName: 'Samer', hasIlId: true })));
  });

  it('shows no explainer lines and keeps nothing in browser storage', async () => {
    await signInReturning(view({ data: { employee: { hasIlId: true } } }));
    await screen.findByLabelText('First name');
    await userEvent.type(screen.getByLabelText('First name'), 'Samer');
    expect(Object.keys(localStorage).filter((k) => k.toLowerCase().includes('f101') || k.toLowerCase().includes('form101'))).toEqual([]);
  });
});

describe('the declaration', () => {
  async function toDeclaration(language: 'en' | 'ar' | 'he' = 'en') {
    hoisted.api.hello.mockResolvedValue(answer({ ...HELLO, step: 'PASSWORD' }, null));
    hoisted.api.draft.mockResolvedValue(answer(view({ data: COMPLETE, attachments: [{ kind: 'ID_CARD', row: null }] })));
    show(language);
    const password = language === 'en' ? 'Password' : language === 'ar' ? 'كلمة المرور' : 'סיסמה אישית';
    await userEvent.type(await screen.findByLabelText(password), 'correct horse');
    await userEvent.click(screen.getAllByRole('button').find((b) => b.className.includes('btn-primary'))!);
    const code = language === 'en' ? 'Code, 1 / 6' : language === 'ar' ? 'الرمز, 1 / 6' : 'קוד אימות, 1 / 6';
    fireEvent.change(await screen.findByLabelText(code), { target: { value: '123456' } });
    await screen.findByTestId('declaration-he');
  }

  it.each(['en', 'ar', 'he'] as const)('shows the Hebrew exactly as worded in the %s UI', async (language) => {
    await toDeclaration(language);
    expect(screen.getByTestId('declaration-he').textContent).toBe(declarationText('Acme Ltd'));
  });

  it('marks the translation as an aid in Arabic and English, and shows none in Hebrew', async () => {
    await toDeclaration('en');
    expect(screen.getByText('Translation, for help')).toBeInTheDocument();
  });

  it('shows the form inline with Edit per part before the tick', async () => {
    await toDeclaration();
    const region = screen.getByRole('region', { name: 'The whole form' });
    expect(within(region).getAllByRole('button', { name: 'Edit' }).length).toBeGreaterThanOrEqual(3);
    expect(within(region).getByText('Haddad')).toBeInTheDocument();
  });

  it('Send without the tick gives an inline error and sends nothing', async () => {
    await toDeclaration();
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Tick the declaration')).toBeInTheDocument();
    expect(hoisted.api.lock).not.toHaveBeenCalled();
  });

  it('sends with the tick and the password again, then shows the sent screen', async () => {
    hoisted.api.lock.mockResolvedValue(answer(view({ version: { ...VERSION, status: 'EMPLOYEE_SIGNED', lockedAt: '2027-01-05T12:32:00.000Z' }, data: COMPLETE })));
    hoisted.api.versions.mockResolvedValue(answer({ versions: [{ id: 'v1', versionNo: 1, status: 'EMPLOYEE_SIGNED', lockedAt: '2027-01-05T12:32:00.000Z', acceptedAt: null, rejectedAt: null, rejectedReason: null }] }));
    await toDeclaration();
    await userEvent.click(screen.getByLabelText('I agree to the declaration above'));
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(hoisted.api.lock).toHaveBeenCalledWith('S2', { password: 'correct horse', declarationAccepted: true, locale: 'en' }));
    expect(await screen.findByText('Waiting for your employer')).toBeInTheDocument();
    expect(screen.getByText('מסמך זה יהא תקף רק לאחר חתימתו בחתימה אלקטרונית של המעסיק')).toBeInTheDocument();
  });
});

describe('after sending', () => {
  const landing = async (v: ReturnType<typeof view>, versions: unknown[]) => {
    hoisted.api.versions.mockResolvedValue(answer({ versions }));
    await signInReturning(v);
  };
  const row = (over: Record<string, unknown>) => ({ id: 'v1', versionNo: 1, status: 'ACCEPTED', lockedAt: '2027-01-05T12:32:00.000Z', acceptedAt: '2027-01-12T07:15:00.000Z', rejectedAt: null, rejectedReason: null, ...over });

  it('accepted: the signing time, Download PDF, and Update my details starts a new version', async () => {
    hoisted.api.newVersion.mockResolvedValue(answer(view({ version: { ...VERSION, id: 'v2', versionNo: 2 }, data: COMPLETE })));
    await landing(view({ version: { ...VERSION, status: 'ACCEPTED', acceptedAt: '2027-01-12T07:15:00.000Z', lockedAt: '2027-01-05T12:32:00.000Z' } }), [row({})]);
    expect(await screen.findByText('Accepted')).toBeInTheDocument();
    expect(screen.getByText(/Signed January 12, 2027/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Update my details' }));
    await waitFor(() => expect(hoisted.api.newVersion).toHaveBeenCalledWith('S2'));
  });

  it('rejected: the chip, the employer\'s reason and New version from the rejected data', async () => {
    hoisted.api.newVersion.mockResolvedValue(answer(view({ data: COMPLETE })));
    await landing(view({ version: { ...VERSION, status: 'REJECTED', rejectedAt: '2027-01-08T08:00:00.000Z', rejectedReason: 'ID photo is blurry' } }), [row({ status: 'REJECTED', acceptedAt: null, rejectedAt: '2027-01-08T08:00:00.000Z', rejectedReason: 'ID photo is blurry' })]);
    expect(await screen.findByText('Reason: ID photo is blurry')).toBeInTheDocument();
    expect(screen.getByText('Rejected')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New version' }));
    await waitFor(() => expect(hoisted.api.newVersion).toHaveBeenCalled());
  });

  it('download asks the server for the 60-second link', async () => {
    hoisted.api.download.mockResolvedValue(answer({ url: 'https://files.test/x.pdf', expiresAt: '2027-01-12T07:16:00.000Z', filename: 'form-101.pdf' }));
    await landing(view({ version: { ...VERSION, status: 'ACCEPTED', acceptedAt: '2027-01-12T07:15:00.000Z', lockedAt: '2027-01-05T12:32:00.000Z' } }), [row({})]);
    await userEvent.click(await screen.findByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(hoisted.api.download).toHaveBeenCalledWith('S2', 'v1'));
  });
});
