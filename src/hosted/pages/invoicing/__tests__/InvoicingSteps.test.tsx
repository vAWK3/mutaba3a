import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ApiError, type IssuerDetails } from '../../../api/client';
import { billingQuery } from '../../../data/billingQueries';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { usePortalUsage } from '../../../analytics/portalAnalytics';
import { DefaultsStep, DetailsStep, LOGO_MAX_BYTES, LogoStep, NumberingStep, TaxAuthorityStep } from '../InvoicingSteps';
import { MeProvider } from '../../../session/me';
import { me as meOf } from '../../../__tests__/harness';
import he from '../../../i18n/he.json';
import { Letterhead } from '../Letterhead';
import { afterTaxAuthority, endsSoon, wholeNumber, type PaperModel } from '../setupSteps';

const api = vi.hoisted(() => ({ identity: vi.fn(), lookup: vi.fn(), saveIssuer: vi.fn(), saveDefaults: vi.fn(), numbering: vi.fn(), saveLogo: vi.fn(), removeLogo: vi.fn(), letterheadPdf: vi.fn(), taxStatus: vi.fn(), taxConnect: vi.fn(), taxDisconnect: vi.fn(), brand: vi.fn(), hold: vi.fn() }));
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));
const drawers = vi.hoisted(() => ({ openBilling: vi.fn(), openTwoFactor: vi.fn(), openGuide: vi.fn() }));
vi.mock('../../../shell/AccountDrawers', () => ({ useAccountDrawers: () => drawers }));
vi.mock('../../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../api/client')>();
  return {
    ...real,
    api: { ...real.api, businessBrand: api.brand, holdBusinessContacts: api.hold, taxIdentity: api.identity, businessLookup: api.lookup, saveIssuer: api.saveIssuer, saveIssuerDefaults: api.saveDefaults, answerNumbering: api.numbering, saveIssuerLogo: api.saveLogo, removeIssuerLogo: api.removeLogo, letterheadPreviewPdf: api.letterheadPdf, taxAuthorityStatus: api.taxStatus, taxAuthorityConnect: api.taxConnect, taxAuthorityDisconnect: api.taxDisconnect, issuingStyles: async () => ({ styles: [{ key: 'PROFESSIONAL' }, { key: 'MODERN' }, { key: 'MINIMAL' }] }) },
  };
});

function wrap(children: ReactNode, language: 'en' | 'ar' | 'he' = 'en', billing?: unknown) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  if (billing) queryClient.setQueryData(billingQuery.queryKey, billing as never);
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>{children}</HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

const PAPER: PaperModel = { legalName: '', vatId: '', dealerType: 'LICENSED', address: '', city: '', phone: '', email: '', style: 'PROFESSIONAL', ink: 'BLACK', language: 'he', bankDetails: '', footerNote: '', logoUrl: null, nextNumber: 1 };
const SETUP = { liveJurisdictions: ['IL'], countryLocked: false, fields: [] as ('address' | 'city' | 'phone|email')[] };
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: 'Nazareth', phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, version: 1 } as IssuerDetails;

/** A step beside the letterhead, the way the page puts them: the paper follows the form (AC3). */
function WithPaper({ step }: { step: (preview: (patch: Partial<PaperModel>) => void) => ReactNode }) {
  const [draft, setDraft] = useState<Partial<PaperModel>>({});
  return (
    <>
      <Letterhead model={{ ...PAPER, ...draft }} current="details" done={new Set()} onPick={() => undefined} />
      {step((patch) => setDraft((d) => ({ ...d, ...patch })))}
    </>
  );
}

beforeEach(() => {
  localStorage.clear();
  Object.values(api).forEach((fn) => fn.mockReset());
  Object.values(drawers).forEach((fn) => fn.mockReset());
  trackPortal.mockClear();
});

describe('invoicing setup steps (MUT-646)', () => {
  it('details (MUT-2791): the contacts held on a business with no details fill the form and the paper', async () => {
    api.brand.mockResolvedValue({ contacts: { phone: '04-6000000', email: 'office@safa.co.il', website: 'safa.co.il' } });
    wrap(<WithPaper step={(preview) => <DetailsStep profileId="p1" issuer={null} setup={SETUP} onPreview={preview} onDone={() => undefined} />} />);
    await waitFor(() => expect(screen.getByLabelText('Phone')).toHaveValue('04-6000000'));
    expect(screen.getByLabelText('Email')).toHaveValue('office@safa.co.il');
    expect(screen.getByLabelText('Website')).toHaveValue('safa.co.il');
    expect(screen.getByTestId('letterhead')).toHaveTextContent('04-6000000');
  });

  it('reads whole numbers only', () => {
    expect(wholeNumber(' 1043 ')).toBe(1043);
    expect(wholeNumber('10.5')).toBeNull();
    expect(wholeNumber('')).toBeNull();
  });

  it('details: a company number fills the name and address from the registry, the paper shows them, and it saves', async () => {
    api.lookup.mockResolvedValue({ taxId: '516123452', kind: 'company', name: 'ברמג׳יאת בע״מ', nameEn: null, status: 'פעילה', active: true, address: 'הרמון 12, נצרת' });
    api.saveIssuer.mockResolvedValue({ ...ISSUER, version: 1 });
    const onDone = vi.fn();
    wrap(<WithPaper step={(preview) => <DetailsStep profileId="p1" issuer={null} setup={SETUP} onPreview={preview} onDone={onDone} />} />);
    await userEvent.selectOptions(screen.getByLabelText('Country'), 'IL');
    await userEvent.type(screen.getByLabelText('VAT file or company number'), '516123452');
    await waitFor(() => expect(screen.getByLabelText('Legal name')).toHaveValue('ברמג׳יאת בע״מ'));
    expect(screen.getByLabelText('Address')).toHaveValue('הרמון 12, נצרת');
    expect(screen.getByLabelText('Business type')).toHaveValue('COMPANY');
    expect(screen.getByTestId('letterhead')).toHaveTextContent('ברמג׳יאת בע״מ');
    expect(screen.getByTestId('letterhead')).toHaveTextContent('ח.פ. 516123452');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('City'), 'נצרת');
    await userEvent.type(screen.getByLabelText('Phone'), '0501234567');
    await userEvent.type(screen.getByLabelText('Website'), 'barmajiyat.example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.saveIssuer).toHaveBeenCalledWith('p1', null, { country: 'IL', vatId: '516123452', legalName: 'ברמג׳יאת בע״מ', dealerType: 'COMPANY', address: 'הרמון 12, נצרת', city: 'נצרת', phone: '0501234567', email: null, website: 'barmajiyat.example.com' });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it('MUT-1409: where the business type is answered, details does not ask the dealer type again and sends the answer’s', async () => {
    api.identity.mockResolvedValue({ legalName: 'Safa', tradeName: null, businessType: 'PARTNERSHIP', incomeTaxTrack: null, companyNumber: null, idNumber: null, withholdingFileNumber: null, vatFileNumber: null, answeredAt: null, laterAt: null, fieldChanges: {}, changedByAccountant: [], version: 1, warnings: [] });
    api.lookup.mockResolvedValue({ taxId: '516123452', kind: 'company', name: 'Safa', nameEn: null, status: 'x', active: true, address: null });
    api.saveIssuer.mockResolvedValue({ ...ISSUER, version: 1 });
    const identityMe = meOf();
    identityMe.user.features = ['client_identity'];
    wrap(
      <MeProvider me={identityMe}>
        <DetailsStep profileId="p1" issuer={null} setup={SETUP} onPreview={() => undefined} onDone={() => undefined} />
      </MeProvider>,
    );
    await waitFor(() => expect(screen.queryByLabelText('Business type')).toBeNull());
    await userEvent.selectOptions(screen.getByLabelText('Country'), 'IL');
    await userEvent.type(screen.getByLabelText('VAT file or company number'), '516123452');
    await userEvent.type(screen.getByLabelText('Legal name'), 'Safa');
    await userEvent.type(screen.getByLabelText('Address'), 'Main St 1');
    await userEvent.type(screen.getByLabelText('City'), 'Haifa');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(api.saveIssuer).toHaveBeenCalled());
    expect(api.saveIssuer.mock.calls[0]![2]).toMatchObject({ dealerType: 'LICENSED' });
  });

  it('MUT-1617: address, city and a phone or an email are required: Next stays disabled until they are filled', async () => {
    api.saveIssuer.mockResolvedValue({ ...ISSUER, version: 1 });
    wrap(<DetailsStep profileId="p1" issuer={null} setup={SETUP} onPreview={() => undefined} onDone={() => undefined} />);
    await userEvent.selectOptions(screen.getByLabelText('Country'), 'IL');
    const next = screen.getByRole('button', { name: 'Next' });
    expect(next).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Address'), 'Main St 1');
    await userEvent.type(screen.getByLabelText('City'), 'Haifa');
    expect(next).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    expect(next).toBeEnabled();
    await userEvent.clear(screen.getByLabelText('Address'));
    expect(next).toBeDisabled();
    expect(api.saveIssuer).not.toHaveBeenCalled();
  });

  it('MUT-1617: a saved row the server still holds back opens with the missing fields flagged', () => {
    wrap(<DetailsStep profileId="p1" issuer={ISSUER} setup={{ ...SETUP, fields: ['address', 'phone|email'] }} onPreview={() => undefined} onDone={() => undefined} />);
    expect(screen.getByTestId('details-contact-required')).toHaveAttribute('role', 'alert');
    expect(screen.getByLabelText('Address')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('City')).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('MUT-1617: the required marks read in Arabic and Hebrew', async () => {
    wrap(<DetailsStep profileId="p1" issuer={ISSUER} setup={{ ...SETUP, fields: ['address'] }} onPreview={() => undefined} onDone={() => undefined} />, 'ar');
    expect(screen.getByTestId('details-contact-required')).toHaveTextContent('هاتف أو بريد إلكتروني · مطلوب');
    expect(screen.getByLabelText('الموقع الإلكتروني')).toBeInTheDocument();
    // Hebrew is a portal language behind its own gate (ADR-354): the strings are checked as they are shipped.
    expect(he.hosted.invoicing.details).toMatchObject({ required: 'חובה', phoneOrEmail: 'טלפון או אימייל', website: 'אתר' });
  });

  it('details: refuses to save without a complete number and a legal name', async () => {
    api.lookup.mockRejectedValue(new ApiError(404, 'NOT_FOUND' as never, 'not found', { reason: 'NOT_IN_REGISTRY' }));
    wrap(<DetailsStep profileId="p1" issuer={null} setup={SETUP} onPreview={() => undefined} onDone={() => undefined} />);
    await userEvent.selectOptions(screen.getByLabelText('Country'), 'IL');
    await userEvent.type(screen.getByLabelText('VAT file or company number'), '12345');
    await userEvent.type(screen.getByLabelText('Address'), 'Main St 1');
    await userEvent.type(screen.getByLabelText('City'), 'Haifa');
    await userEvent.type(screen.getByLabelText('Phone'), '0501234567');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('This number is not valid. Please check the digits.')).toBeInTheDocument();
    expect(screen.getByText('Enter the legal name.')).toBeInTheDocument();
    expect(api.saveIssuer).not.toHaveBeenCalled();
  });

  it('details (MUT-740): the country has no default for a new profile, and saving asks for one', async () => {
    wrap(<DetailsStep profileId="p1" issuer={null} setup={SETUP} onPreview={() => undefined} onDone={() => undefined} />);
    expect(screen.getByLabelText('Country')).toHaveValue('');
    expect(screen.queryByTestId('country-not-live')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Address'), 'Main St 1');
    await userEvent.type(screen.getByLabelText('City'), 'Haifa');
    await userEvent.type(screen.getByLabelText('Phone'), '0501234567');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Choose the country of the business.')).toBeInTheDocument();
    expect(api.saveIssuer).not.toHaveBeenCalled();
  });

  it('details (MUT-740): a country that is not live shows the notice, disables Next and saves nothing', async () => {
    wrap(<DetailsStep profileId="p1" issuer={null} setup={SETUP} onPreview={() => undefined} onDone={() => undefined} />);
    await userEvent.selectOptions(screen.getByLabelText('Country'), 'JO');
    expect(screen.getByTestId('country-not-live')).toHaveTextContent("Invoicing isn't available for businesses in Jordan yet.");
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Country'), 'IL');
    expect(screen.queryByTestId('country-not-live')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Address'), 'Main St 1');
    await userEvent.type(screen.getByLabelText('City'), 'Haifa');
    await userEvent.type(screen.getByLabelText('Phone'), '0501234567');
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    expect(api.saveIssuer).not.toHaveBeenCalled();
  });

  it('details (MUT-740): a saved profile shows its country, and after the first document it is locked', () => {
    wrap(<DetailsStep profileId="p1" issuer={ISSUER} setup={{ ...SETUP, countryLocked: true }} onPreview={() => undefined} onDone={() => undefined} />);
    expect(screen.getByLabelText('Country')).toHaveValue('IL');
    expect(screen.getByLabelText('Country')).toBeDisabled();
    expect(screen.getByText("The country can't be changed after the first document.")).toBeInTheDocument();
  });

  it('details (MUT-740): the Arabic labels read right to left, with the notice in Arabic', async () => {
    wrap(<DetailsStep profileId="p1" issuer={null} setup={SETUP} onPreview={() => undefined} onDone={() => undefined} />, 'ar');
    await userEvent.selectOptions(screen.getByLabelText('الدولة'), 'JO');
    expect(screen.getByTestId('country-not-live')).toHaveTextContent('إصدار الفواتير غير متاح بعد للمصالح في الأردن.');
  });

  it('details (MUT-740): the server refusing the number’s check digit reads as an invalid number', async () => {
    api.lookup.mockResolvedValue({ taxId: '516123452', kind: 'company', name: 'X', nameEn: null, status: 'פעילה', active: true, address: null });
    api.saveIssuer.mockRejectedValue(new ApiError(422, 'VALIDATION_FAILED' as never, 'invalid', { reason: 'VAT_ID_INVALID' }));
    wrap(<DetailsStep profileId="p1" issuer={null} setup={SETUP} onPreview={() => undefined} onDone={() => undefined} />);
    await userEvent.selectOptions(screen.getByLabelText('Country'), 'IL');
    await userEvent.type(screen.getByLabelText('VAT file or company number'), '516123452');
    await waitFor(() => expect(screen.getByLabelText('Legal name')).toHaveValue('X'));
    await userEvent.type(screen.getByLabelText('Address'), 'Main St 1');
    await userEvent.type(screen.getByLabelText('City'), 'Haifa');
    await userEvent.type(screen.getByLabelText('Phone'), '0501234567');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('This number is not valid. Please check the digits.')).toBeInTheDocument();
  });

  it('defaults: style, ink and language change the paper at once (AC3), then save with the details’ version', async () => {
    api.saveDefaults.mockResolvedValue({ ...ISSUER, version: 2 });
    wrap(<WithPaper step={(preview) => <DefaultsStep profileId="p1" issuer={ISSUER} onPreview={preview} onDone={() => undefined} />} />);
    const paper = screen.getByTestId('letterhead');
    expect(paper).toHaveAttribute('data-ink', 'BLACK');
    await userEvent.click(screen.getByRole('radio', { name: 'Blue' }));
    expect(paper).toHaveAttribute('data-ink', 'BLUE');
    await userEvent.click(screen.getByRole('radio', { name: 'Modern' }));
    expect(paper).toHaveClass('hp-paper--modern');
    await userEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(paper).toHaveAttribute('dir', 'ltr');
    expect(paper).toHaveTextContent('Tax invoice 1');
    await userEvent.type(screen.getByLabelText('Payment terms, in days'), '30');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.saveDefaults).toHaveBeenCalledWith('p1', 1, { documentStyle: 'MODERN', ink: 'BLUE', defaultLanguage: 'en', pricesIncludeVat: false, paymentTermsDays: 30, bankDetails: null, footerNote: null, offerAfterSave: true, defaultDocumentsPreference: 'ON_PAYMENT' });
  });

  it('defaults with document_look on (MUT-1615): the picker replaces style and ink, and accent, hand line and signer name are saved', async () => {
    const m = meOf();
    m.user.features = [...m.user.features, 'document_look'];
    api.letterheadPdf.mockRejectedValue(new Error('no pdf in this test'));
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    api.saveDefaults.mockResolvedValue({ ...ISSUER, version: 2 });
    wrap(
      <MeProvider me={m}>
        <DefaultsStep profileId="p1" issuer={ISSUER} onPreview={() => undefined} onDone={() => undefined} />
      </MeProvider>,
    );
    expect(screen.queryByRole('radio', { name: 'Blue' })).toBeNull();
    await userEvent.click(screen.getByTestId('style-modern'));
    await userEvent.click(screen.getByTestId('accent-wine'));
    await userEvent.click(screen.getByRole('switch', { name: 'Line to sign by hand' }));
    await userEvent.type(screen.getByLabelText('Signer name'), 'Dana Levi');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.saveDefaults).toHaveBeenCalledWith('p1', 1, expect.objectContaining({ documentStyle: 'MODERN', accent: 'wine', signLine: true, signerName: 'Dana Levi' }));
    vi.unstubAllGlobals();
  });

  it('defaults with the business details on (MUT-1580): no payment terms or bank box; the stored values go back unchanged', async () => {
    const m = meOf();
    m.user.features = [...m.user.features, 'business_details'];
    const stored = { ...ISSUER, paymentTermsDays: 45, bankDetails: 'Bank 12-532-284417' } as IssuerDetails;
    api.saveDefaults.mockResolvedValue({ ...stored, version: 2 });
    wrap(
      <MeProvider me={m}>
        <DefaultsStep profileId="p1" issuer={stored} onPreview={() => undefined} onDone={() => undefined} />
      </MeProvider>,
    );
    expect(screen.queryByLabelText('Payment terms, in days')).toBeNull();
    expect(screen.queryByLabelText(/Bank details/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.saveDefaults).toHaveBeenCalledWith('p1', 1, expect.objectContaining({ paymentTermsDays: 45, bankDetails: 'Bank 12-532-284417' }));
  });

  it('defaults (MUT-1582): "Offer to email after issuing" shows only with document_send, defaults to No, and saves with the choice', async () => {
    const without = meOf();
    api.saveDefaults.mockResolvedValue({ ...ISSUER, version: 2 });
    wrap(
      <MeProvider me={without}>
        <DefaultsStep profileId="p1" issuer={ISSUER} onPreview={() => undefined} onDone={() => undefined} />
      </MeProvider>,
    );
    expect(screen.queryByText('Offer to email after issuing')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.saveDefaults.mock.calls[0]![2]).not.toHaveProperty('offerSendAfterIssue');
  });

  it('defaults (MUT-1582): with document_send the row is there, off by default, and its choice is saved', async () => {
    const m = meOf();
    m.user.features = [...m.user.features, 'document_send'];
    api.saveDefaults.mockResolvedValue({ ...ISSUER, version: 2 });
    wrap(
      <MeProvider me={m}>
        <DefaultsStep profileId="p1" issuer={ISSUER} onPreview={() => undefined} onDone={() => undefined} />
      </MeProvider>,
    );
    const row = screen.getByRole('radiogroup', { name: 'Offer to email after issuing' });
    expect(within(row).getByRole('radio', { name: 'No' })).toBeChecked();
    await userEvent.click(within(row).getByRole('radio', { name: 'Yes' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.saveDefaults).toHaveBeenCalledWith('p1', 1, expect.objectContaining({ offerSendAfterIssue: true }));
  });

  it('defaults: waits for the details', () => {
    wrap(<DefaultsStep profileId="p1" issuer={null} onPreview={() => undefined} onDone={() => undefined} />);
    expect(screen.getByText('Complete the business details first.')).toBeInTheDocument();
  });

  it('numbering: “No” starts from 1; “Yes” needs at least one next number and shows it on the paper', async () => {
    api.numbering.mockResolvedValue({ steps: {}, canIssue: true, missing: [], introSeen: true, hasLogo: false });
    wrap(<WithPaper step={(preview) => <NumberingStep profileId="p1" answered={false} counters={undefined} onPreview={preview} onDone={() => undefined} />} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Yes, continue my numbering' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Enter the next number for at least one document type.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Tax invoice: next number'), '1043');
    expect(screen.getByTestId('letterhead')).toHaveTextContent('חשבונית מס 1043');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.numbering).toHaveBeenCalledWith('p1', { alreadyIssuing: true, starts: { TAX_INVOICE: 1043 } });
  });

  it('numbering: a type already issued here can’t be renumbered', async () => {
    const counters = { counters: [{ docType: 'TAX_INVOICE', start: 1, next: 4, hasDocuments: true }] } as never;
    wrap(<NumberingStep profileId="p1" answered counters={counters} onPreview={() => undefined} onDone={() => undefined} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Yes, continue my numbering' }));
    expect(screen.getByLabelText('Tax invoice: next number')).toBeDisabled();
  });

  it('logo: a file over 256 KB is refused before upload; the server’s refusal is said in words', async () => {
    wrap(<LogoStep profileId="p1" hasLogo={false} onPreview={() => undefined} onDone={() => undefined} />);
    const input = screen.getByTestId('logo-file');
    await userEvent.upload(input, new File([new Uint8Array(LOGO_MAX_BYTES + 1)], 'big.png', { type: 'image/png' }));
    expect(screen.getByText('The file is larger than 256 KB.')).toBeInTheDocument();
    expect(api.saveLogo).not.toHaveBeenCalled();
    api.saveLogo.mockRejectedValue(new ApiError(422, 'VALIDATION_FAILED' as never, 'no', { reason: 'LOGO_NOT_AN_IMAGE' }));
    await userEvent.upload(input, new File([new Uint8Array(10)], 'logo.png', { type: 'image/png' }));
    expect(await screen.findByText('This file is not a PNG or JPEG image that can be printed.')).toBeInTheDocument();
  });

  it('the letterhead: each region opens its step, says which it is, and is ticked once done', async () => {
    const onPick = vi.fn();
    wrap(<Letterhead model={PAPER} current="logo" done={new Set(['details'])} onPick={onPick} />, 'ar');
    const details = screen.getByRole('button', { name: 'الخطوة 1: بيانات المصلحة' });
    expect(details).toHaveAttribute('data-done', 'true');
    expect(screen.getByRole('button', { name: 'الخطوة 2: الشعار' })).toHaveAttribute('aria-current', 'step');
    await userEvent.click(screen.getByRole('button', { name: 'الخطوة 4: الترقيم' }));
    expect(onPick).toHaveBeenCalledWith('numbering');
  });
});

describe('the Tax Authority step (MUT-571 follow-ups)', () => {
  const DAY = 86_400_000;
  const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();
  const connected = (until: string) => ({ state: 'connected', connectedAt: inDays(-80), until, environment: 'sandbox' });

  afterEach(() => window.history.replaceState(null, '', '/'));

  it('ends soon only within the last ten days, never after the end', () => {
    const now = new Date('2026-11-22T10:00:00Z');
    expect(endsSoon('2026-12-02T10:00:00Z', now)).toBe(true);
    expect(endsSoon('2026-12-02T10:00:01Z', now)).toBe(false);
    expect(endsSoon('2026-11-22T09:59:59Z', now)).toBe(false);
    expect(endsSoon(null, now)).toBe(false);
  });

  it('AC3: ten days before the end it says so and offers Connect again; earlier it just says connected', async () => {
    api.taxStatus.mockResolvedValue(connected(inDays(6)));
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    expect(await screen.findByTestId('tax-authority-ending')).toHaveTextContent('ends on');
    expect(screen.getByTestId('tax-authority-connect')).toHaveTextContent('Connect again');
  });

  it('a connection with weeks left shows "connected until" and no Connect', async () => {
    api.taxStatus.mockResolvedValue(connected(inDays(40)));
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    expect(await screen.findByTestId('tax-authority-connected')).toBeInTheDocument();
    expect(screen.queryByTestId('tax-authority-connect')).toBeNull();
  });

  it('back from a refused consent it says the connection was not approved, in Arabic too', async () => {
    window.history.replaceState(null, '', '/p/p1/you/invoicing?taxAuthority=refused');
    api.taxStatus.mockResolvedValue({ state: 'none', connectedAt: null, until: null, environment: null });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />, 'ar');
    expect(await screen.findByTestId('tax-authority-returned')).toHaveTextContent('لم يُوافَق على الربط');
  });

  it('before connecting it shows three numbered steps, no paragraph (MUT-1581)', async () => {
    cleanup();
    window.history.replaceState(null, '', '/');
    api.taxStatus.mockResolvedValue({ state: 'none', connectedAt: null, until: null, environment: null });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    const steps = await screen.findByTestId('tax-authority-steps');
    const items = Array.from(steps.querySelectorAll('li')).map((li) => li.textContent);
    expect(items).toEqual(["Connect", "Sign in on the Tax Authority's site", 'Come back here']);
    expect(await screen.findAllByTestId('tax-authority-connect')).not.toHaveLength(0);
  });
});

/**
 * MUT-736 (ADR-282): the connection is on Solo and above. On a plan without it (Starter) the step offers the upgrade
 * instead of Connect, and a kept connection can still be disconnected. No explanatory lines (Basel, 2026-11-26).
 */
describe('the Tax Authority step on a plan without the connection (MUT-736)', () => {
  const NOT_ON_PLAN = { allowed: false, nextPlan: 'solo' } as const;
  const ALLOWED = { allowed: true, nextPlan: null } as const;
  afterEach(() => {
    window.history.replaceState(null, '', '/');
    vi.unstubAllEnvs();
  });

  it.each([
    ['en', "Subscriptions aren't open yet."],
    ['ar', 'الاشتراك غير متاح بعد.'],
    ['he', 'המנויים עדיין לא פתוחים.'],
  ] as const)('payments closed (ADR-811, %s): says so where Upgrade was, above Later', async (language, text) => {
    api.taxStatus.mockResolvedValue({ state: 'none', connectedAt: null, until: null, environment: null, plan: NOT_ON_PLAN });
    vi.stubEnv('VITE_HEBREW_UI', 'true');
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />, language, { paymentsOpen: false });
    const line = await screen.findByText(text);
    expect(screen.queryByTestId('tax-authority-upgrade')).toBeNull();
    const [later] = screen.getAllByRole('button').slice(-1);
    expect(line.compareDocumentPosition(later!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('payments open: Upgrade, and nothing about subscriptions', async () => {
    api.taxStatus.mockResolvedValue({ state: 'none', connectedAt: null, until: null, environment: null, plan: NOT_ON_PLAN });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />, 'en', { paymentsOpen: true });
    expect(await screen.findByTestId('tax-authority-upgrade')).toBeVisible();
    expect(screen.queryByText("Subscriptions aren't open yet.")).toBeNull();
  });

  it('offers Upgrade to Solo (Billing) and no Connect, with no explanatory line', async () => {
    api.taxStatus.mockResolvedValue({ state: 'none', connectedAt: null, until: null, environment: null, plan: NOT_ON_PLAN });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    await waitFor(() => expect(screen.getByTestId('tax-authority-step')).toHaveAttribute('data-plan-allowed', 'false'));
    expect(screen.queryByTestId('tax-authority-connect')).toBeNull();
    expect(screen.queryByText(/Solo and above/)).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Upgrade to Pro' }));
    expect(drawers.openBilling).toHaveBeenCalledWith();
  });

  it('a kept connection (suspended) can still be disconnected', async () => {
    api.taxStatus.mockResolvedValue({ state: 'suspended', connectedAt: new Date().toISOString(), until: null, environment: 'sandbox', plan: NOT_ON_PLAN });
    api.taxDisconnect.mockResolvedValue(undefined);
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    await waitFor(() => expect(screen.getByTestId('tax-authority-step')).toHaveAttribute('data-state', 'suspended'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(api.taxDisconnect).toHaveBeenCalledWith('p1');
  });

  it('in Arabic the button names «مستقل»', async () => {
    api.taxStatus.mockResolvedValue({ state: 'none', connectedAt: null, until: null, environment: null, plan: NOT_ON_PLAN });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />, 'ar');
    expect(await screen.findByRole('button', { name: 'الترقية إلى «احترافي»' })).toBeVisible();
  });

  it('back from a connect the plan no longer allowed: says nothing was connected', async () => {
    window.history.replaceState(null, '', '/p/p1/you/invoicing?taxAuthority=plan');
    api.taxStatus.mockResolvedValue({ state: 'none', connectedAt: null, until: null, environment: null, plan: NOT_ON_PLAN });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    expect(await screen.findByTestId('tax-authority-returned')).toHaveTextContent('Nothing was connected.');
  });

  it('a PLAN_LIMIT refusal on Connect (the plan changed meanwhile) reads the status again instead of a generic failure', async () => {
    api.taxStatus.mockResolvedValueOnce({ state: 'none', connectedAt: null, until: null, environment: null, plan: ALLOWED }).mockResolvedValue({ state: 'none', connectedAt: null, until: null, environment: null, plan: NOT_ON_PLAN });
    api.taxConnect.mockRejectedValue(new ApiError(409, 'PLAN_LIMIT', 'The Tax Authority connection is on Solo and above', { limit: 'taxAuthority', plan: 'starter', nextPlan: 'solo', canUpgrade: true }));
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    await userEvent.setup().click(await screen.findByTestId('tax-authority-connect'));
    expect(await screen.findByRole('button', { name: 'Upgrade to Pro' })).toBeVisible();
    expect(screen.queryByText('The changes could not be saved. Please try again.')).toBeNull();
  });

  it('on a paid plan it offers Connect and no upgrade', async () => {
    api.taxStatus.mockResolvedValue({ state: 'none', connectedAt: null, until: null, environment: null, plan: ALLOWED });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    expect(await screen.findByTestId('tax-authority-connect')).toBeVisible();
    expect(screen.queryByTestId('tax-authority-upgrade')).toBeNull();
  });
});

/** MUT-679: the guide's button sits beside Connect, exactly where Connect is offered, and nowhere else on the step. */
describe('the Tax Authority step opens its guide (MUT-679)', () => {
  const DAY = 86_400_000;
  const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();
  const NONE = { state: 'none', connectedAt: null, until: null, environment: null } as const;
  const ALLOWED = { allowed: true, nextPlan: null } as const;
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('shows "How to connect" when not connected, and it opens the Tax Authority guide', async () => {
    api.taxStatus.mockResolvedValue({ ...NONE, plan: ALLOWED });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    const button = await screen.findByRole('button', { name: 'How to connect' });
    await userEvent.setup().click(button);
    expect(drawers.openGuide).toHaveBeenCalledWith('tax-authority');
  });

  it('shows it when the connection has ended, beside Connect again', async () => {
    api.taxStatus.mockResolvedValue({ state: 'expired', connectedAt: inDays(-100), until: inDays(-10), environment: 'sandbox', plan: ALLOWED });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    expect(await screen.findByRole('button', { name: 'How to connect' })).toBeVisible();
  });

  it('shows it ten days before the end', async () => {
    api.taxStatus.mockResolvedValue({ state: 'connected', connectedAt: inDays(-80), until: inDays(6), environment: 'sandbox', plan: ALLOWED });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    expect(await screen.findByRole('button', { name: 'How to connect' })).toBeVisible();
  });

  it('is not there while connected with time left', async () => {
    api.taxStatus.mockResolvedValue({ state: 'connected', connectedAt: inDays(-10), until: inDays(80), environment: 'sandbox', plan: ALLOWED });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    await screen.findByTestId('tax-authority-connected');
    expect(screen.queryByRole('button', { name: 'How to connect' })).toBeNull();
  });

  it('is not offered on a plan without the connection', async () => {
    api.taxStatus.mockResolvedValue({ ...NONE, plan: { allowed: false, nextPlan: 'solo' } });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    await screen.findByRole('button', { name: 'Upgrade to Pro' });
    expect(screen.queryByRole('button', { name: 'How to connect' })).toBeNull();
  });

  it('is not offered when the status fails to load', async () => {
    api.taxStatus.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'not configured'));
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    await waitFor(() => expect(api.taxStatus).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'How to connect' })).toBeNull();
  });

  it('MUT-1642: on a server with no Tax Authority connection (the pilot) it offers no Connect and says automatic numbers are coming', async () => {
    api.taxStatus.mockRejectedValue(new ApiError(404, 'NOT_FOUND' as never, 'off', { reason: 'TAX_AUTHORITY_OFF' }));
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
    expect(await screen.findByTestId('tax-authority-soon')).toHaveTextContent('Allocation numbers will come automatically soon');
    expect(screen.queryByTestId('tax-authority-connect')).toBeNull();
    expect(screen.queryByRole('button', { name: 'How to connect' })).toBeNull();
  });

  it('is named in Arabic', async () => {
    api.taxStatus.mockResolvedValue({ ...NONE, plan: ALLOWED });
    wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />, 'ar');
    expect(await screen.findByRole('button', { name: 'كيف أربط؟' })).toBeVisible();
  });
});

/** MUT-1579: Later on the last step used to fall back to the same step once the required ones were done. */
describe('leaving the Tax Authority step (MUT-1579)', () => {
  const DONE = { details: 'done', logo: 'todo', defaults: 'todo', numbering: 'done', taxAuthority: 'todo' };

  it('with the required steps done there is nowhere to go on in setup: the page leaves', () => {
    expect(afterTaxAuthority(DONE)).toBeNull();
  });

  it('a required step still to do is where it goes', () => {
    expect(afterTaxAuthority({ ...DONE, numbering: 'todo' })).toBe('numbering');
    expect(afterTaxAuthority({ ...DONE, details: 'todo', numbering: 'todo' })).toBe('details');
  });

  it('Later hands over to the page on a plan with the connection and on Starter', async () => {
    for (const plan of [{ allowed: true, nextPlan: null }, { allowed: false, nextPlan: 'solo' }]) {
      api.taxStatus.mockResolvedValue({ state: 'none', connectedAt: null, until: null, environment: null, plan });
      const onDone = vi.fn();
      wrap(<TaxAuthorityStep profileId="p1" onDone={onDone} />);
      await waitFor(() => expect(screen.getByTestId(plan.allowed ? 'tax-authority-connect' : 'tax-authority-step')).toBeInTheDocument());
      if (!plan.allowed) await waitFor(() => expect(screen.getByTestId('tax-authority-step')).toHaveAttribute('data-plan-allowed', 'false'));
      await userEvent.setup().click(screen.getByRole('button', { name: 'Later' }));
      expect(onDone).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });
});

/** MUT-1964: with ONE_BUSINESS_IDENTITY, step 1 reads the identity from Business details and asks only the contacts. */
describe('contact details step (MUT-1964)', () => {
  const DONE_IDENTITY = { legalName: 'Safa Garage Ltd', businessType: 'LICENSED' as const, number: { kind: 'idNumber' as const, value: null, last4: '1234' }, address: { line1: 'Main St 1', city: 'Nazareth' }, gaps: [], addressMissing: false, complete: true };
  const GAP_IDENTITY = { legalName: 'Safa Garage Ltd', businessType: 'LICENSED' as const, number: null, address: null, gaps: ['idNumber' as const], addressMissing: true, complete: false };
  const withIdentity = (identity: typeof DONE_IDENTITY | typeof GAP_IDENTITY) => ({ ...SETUP, identity });
  const flagged = () => {
    const m = meOf();
    m.user.features = ['client_identity', 'one_business_identity'];
    return m;
  };
  const step = (setup: ReturnType<typeof withIdentity>, issuer: IssuerDetails | null = null, onDone = () => undefined) =>
    wrap(
      <MeProvider me={flagged()}>
        <WithPaper step={(preview) => <DetailsStep profileId="p1" issuer={issuer} setup={setup} onPreview={preview} onDone={onDone} />} />
      </MeProvider>,
    );

  it('shows name, type, number (a dealer’s ID masked) and address as done rows, asks only country and contacts, and saves only those', async () => {
    api.saveIssuer.mockResolvedValue({ ...ISSUER, version: 1 });
    const onDone = vi.fn();
    step(withIdentity(DONE_IDENTITY), null, onDone);
    const rows = screen.getByTestId('setup-identity');
    expect(within(rows).getByText('Safa Garage Ltd')).toBeInTheDocument();
    expect(within(rows).getByText('Licensed dealer')).toBeInTheDocument();
    expect(within(rows).getByText('•••••1234')).toBeInTheDocument();
    expect(within(rows).getByText('Main St 1')).toBeInTheDocument();
    expect(within(rows).getByText('Nazareth')).toBeInTheDocument();
    expect(screen.queryByLabelText('VAT file or company number')).toBeNull();
    expect(screen.queryByLabelText('Legal name')).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('invoicing_identity_shown', { state: 'complete' }));
    await userEvent.selectOptions(screen.getByLabelText('Country'), 'IL');
    await userEvent.type(screen.getByLabelText('Phone'), '0501234567');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(api.saveIssuer).toHaveBeenCalledWith('p1', null, { country: 'IL', phone: '0501234567', email: null, website: null });
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it('a gap reads as one line with Complete, Next stays off, and Complete opens Business details over the step', async () => {
    api.identity.mockResolvedValue({ legalName: 'Safa Garage Ltd', tradeName: null, businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', activity: 'SERVICES', companyNumber: null, idNumber: null, withholdingFileNumber: null, vatFileNumber: null, answeredAt: null, laterAt: null, fieldChanges: {}, changedByAccountant: [], version: 1, warnings: [] });
    step(withIdentity(GAP_IDENTITY));
    const missing = screen.getByTestId('identity-missing');
    expect(missing).toHaveTextContent('To issue documents, add: ID number (ת.ז.) · Address');
    expect(screen.queryByTestId('identity-change')).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('invoicing_identity_shown', { state: 'missing' }));
    await userEvent.click(within(missing).getByRole('button', { name: 'Complete' }));
    expect(await screen.findByRole('dialog', { name: 'Business details' })).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('invoicing_identity_change_opened', { from: 'complete' });
  });

  it('Edit on the done rows opens Business details and says so to analytics', async () => {
    api.identity.mockResolvedValue({ legalName: 'Safa Garage Ltd', tradeName: null, businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', activity: 'SERVICES', companyNumber: null, idNumber: { last4: '1234' }, withholdingFileNumber: null, vatFileNumber: null, answeredAt: null, laterAt: null, fieldChanges: {}, changedByAccountant: [], version: 1, warnings: [] });
    step(withIdentity(DONE_IDENTITY));
    await userEvent.click(screen.getByTestId('identity-change'));
    expect(await screen.findByRole('dialog', { name: 'Business details' })).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('invoicing_identity_change_opened', { from: 'change' });
  });

  it('the letterhead shows the company number in full', () => {
    step(withIdentity({ ...DONE_IDENTITY, businessType: 'COMPANY' as never, number: { kind: 'companyNumber', value: '516123452', last4: '3452' } as never }));
    expect(screen.getByTestId('letterhead')).toHaveTextContent('516123452');
    expect(screen.getByTestId('letterhead')).toHaveTextContent('Safa Garage Ltd');
  });

  it('without the flag, or without identity in the setup, the step is as before', () => {
    wrap(<DetailsStep profileId="p1" issuer={null} setup={withIdentity(DONE_IDENTITY)} onPreview={() => undefined} onDone={() => undefined} />);
    expect(screen.getByLabelText('VAT file or company number')).toBeInTheDocument();
    expect(screen.queryByTestId('setup-identity')).toBeNull();
  });
});

/** MUT-2415 (contract 2.245.0): the connection's events. The browser leaving and coming back is one attempt. */
describe('the Tax Authority events (MUT-2415)', () => {
  const NONE = { state: 'none', connectedAt: null, until: null, environment: null, plan: { allowed: true, nextPlan: null } };
  const CONNECTED = { ...NONE, state: 'connected', connectedAt: new Date().toISOString(), until: new Date(Date.now() + 60 * 86_400_000).toISOString(), environment: 'sandbox' };
  const step = () => wrap(<TaxAuthorityStep profileId="p1" onDone={() => undefined} />);
  const sent = (event: string) => (trackPortal.mock.calls as unknown[][]).filter((call) => call[0] === event).map((call) => call[1]);
  const assign = vi.fn();
  const realLocation = window.location;

  beforeEach(() => {
    sessionStorage.clear();
    assign.mockClear();
    usePortalUsage.setState({ choice: 'on', owner: 'u1', ask: false });
  });
  afterEach(() => {
    usePortalUsage.setState({ choice: null, owner: null, ask: false });
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    window.history.replaceState(null, '', '/');
  });

  const leave = async () => {
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, search: '', assign } });
    api.taxStatus.mockResolvedValue(NONE);
    step();
    await userEvent.setup().click(await screen.findByTestId('tax-authority-connect'));
  };
  const comeBack = (outcome: string) => {
    cleanup();
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    window.history.replaceState(null, '', `/p/p1/you/invoicing?taxAuthority=${outcome}`);
    step();
  };

  it('counts Connect with place setup, before leaving', async () => {
    api.taxConnect.mockResolvedValue({ authorizeUrl: 'https://tax.example/authorize' });
    await leave();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://tax.example/authorize'));
    expect(sent('tax_authority_connect_started')).toEqual([{ place: 'setup' }]);
  });

  it('counts nothing when Connect is refused', async () => {
    api.taxConnect.mockRejectedValue(new ApiError(500, 'INTERNAL', 'no'));
    await leave();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(trackPortal).not.toHaveBeenCalled();
  });

  it.each(['connected', 'refused', 'failed', 'plan'])('counts the return %s once, not again on a reload', async (outcome) => {
    api.taxConnect.mockResolvedValue({ authorizeUrl: 'https://tax.example/authorize' });
    await leave();
    await waitFor(() => expect(assign).toHaveBeenCalled());
    comeBack(outcome);
    await waitFor(() => expect(sent('tax_authority_connect_finished')).toEqual([{ outcome }]));
    comeBack(outcome);
    await screen.findByTestId('tax-authority-step');
    expect(sent('tax_authority_connect_finished')).toEqual([{ outcome }]);
  });

  it('counts no return from an address nobody left for, or an unknown value', async () => {
    api.taxStatus.mockResolvedValue(NONE);
    comeBack('connected');
    await screen.findByTestId('tax-authority-steps');
    api.taxConnect.mockResolvedValue({ authorizeUrl: 'https://tax.example/authorize' });
    cleanup();
    await leave();
    await waitFor(() => expect(assign).toHaveBeenCalled());
    comeBack('nonsense');
    await screen.findByTestId('tax-authority-steps');
    expect(sent('tax_authority_connect_finished')).toEqual([]);
  });

  it('counts a disconnect once the server confirms it', async () => {
    api.taxStatus.mockResolvedValue(CONNECTED);
    api.taxDisconnect.mockResolvedValueOnce(undefined);
    step();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(sent('tax_authority_disconnected')).toEqual([{}]));
  });
});
