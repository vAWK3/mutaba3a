import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type StubRequest } from '../../../__tests__/harness';
import type { BusinessBrand, HostedProfile, IssuerDetails, IssuingSetup } from '../../../api/client';

/** MUT-1883 (layout B): the business's Branding page, on the profile's settings page. */

const SHOP = 'd5555555-5555-4555-8555-555555555555';

const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], fields: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };

const ISSUER = {
  legalName: 'Safa Garage Ltd',
  vatId: '515555555',
  country: 'IL',
  dealerType: 'COMPANY',
  address: 'Main St 1',
  city: 'Nazareth',
  phone: '04-6000000',
  email: null,
  website: null,
  ink: 'BLACK',
  documentStyle: 'PROFESSIONAL',
  pricesIncludeVat: false,
  defaultLanguage: 'he',
  paymentTermsDays: 30,
  bankDetails: 'Bank 12',
  footerNote: 'Thank you',
  offerAfterSave: true,
  defaultDocumentsPreference: 'ON_PAYMENT',
  offerSendAfterIssue: false,
  accent: null,
  signLine: false,
  signerName: null,
  version: 4,
} as unknown as IssuerDetails;

const BOUNDS = { marginTop: { min: 0.9, max: 5, step: 0.1 }, marginBottom: { min: 1.8, max: 5, step: 0.1 }, marginLeft: { min: 0.5, max: 5, step: 0.1 }, marginRight: { min: 0.5, max: 5, step: 0.1 }, baseFontSize: { min: 8, max: 16, step: 0.5 }, lineHeight: { min: 1, max: 2, step: 0.1 } };

function brandOf(over: Partial<BusinessBrand> = {}): BusinessBrand {
  return {
    profileId: SHOP,
    version: 2,
    identity: { legalName: 'Safa Garage Ltd', tradeName: null, businessType: 'COMPANY', number: { kind: 'companyNumber', last4: '5555' }, address: { line1: 'Main St 1', city: 'Nazareth' } },
    contacts: { phone: '04-6000000', email: null, website: null },
    images: { logo: false, signature: false, stamp: false },
    letterhead: { documentStyle: 'PROFESSIONAL', ink: 'BLACK', accent: null, signerName: null, signLine: false, footerNote: 'Thank you' },
    brandColor: null,
    documentLanguages: ['he'],
    locales: [],
    socialLinks: { linkedin: null, instagram: null, facebook: null, x: null },
    replyToEmail: null,
    disclaimer: null,
    pageLayout: { pageSize: 'A4', marginTop: 2.5, marginBottom: 2.5, marginLeft: 2, marginRight: 2, bodyFont: 'Noto Sans', headingFont: 'Noto Sans', baseFontSize: 11, lineHeight: 1.6, headingScale: 'STANDARD' },
    pageLayoutCustomised: false,
    effectivePageLayout: { pageSize: 'A4', marginTop: 1.2, marginBottom: 1.8, marginLeft: 1.4, marginRight: 1.4, bodyFont: 'Plex', headingFont: 'Serif', baseFontSize: 9.5, lineHeight: 1.3, headingScale: 'STANDARD' },
    pageLayoutBounds: BOUNDS,
    issuerVersion: 4,
    importPending: false,
    tiers: { essential: [], recommended: ['logo'], next: 'logo' },
    ...over,
  } as BusinessBrand;
}

function portal(path: string, { brand = brandOf(), shop = {}, routes = {} }: { brand?: BusinessBrand; shop?: Partial<HostedProfile>; routes?: Parameters<typeof stubApi>[0] } = {}) {
  const business = profile({ id: SHOP, name: 'Safa Garage', writerOfRecord: null, owned: true, type: 'BUSINESS', version: 1, ...shop });
  const account = me([business]);
  account.user.features = [...account.user.features, 'invoicing', 'business_details', 'one_business_identity'];
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/business-brand': () => ok(brand),
    ...routes,
  });
  return { ...renderPortal(`/p/${SHOP}/profiles/${SHOP}/brand${path}`), api };
}

const section = () => screen.findByTestId('brand-section');
const lastCall = (calls: StubRequest[], key: string) => calls.filter((c) => `${c.method} ${c.url.pathname}` === key).at(-1);

describe('Branding (MUT-1883)', () => {
  it('shows the four tabs, the next suggestion, and a dot on Identity while an essential is missing', async () => {
    portal('', { brand: brandOf({ contacts: { phone: null, email: null, website: null }, tiers: { essential: ['contact'], recommended: ['logo'], next: 'logo' } }) });
    const page = await section();
    const tabs = within(page).getByRole('navigation', { name: 'Branding' });
    expect(within(tabs).getAllByRole('link').map((link) => link.textContent)).toEqual(['Identity', 'Documents', 'Mail', 'Invoicing']);
    expect(within(tabs).getByRole('link', { name: /Identity/ })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('img', { name: 'Something is missing' })).toBeInTheDocument();
    expect(within(page).getByTestId('brand-next')).toHaveTextContent('Next: Logo');
    expect(within(page).getByTestId('brand-contact-hint')).toHaveTextContent('At least one');
  });

  it('saves a changed phone through the issuer details, contacts only with one business identity', async () => {
    const { user, api } = portal('?tab=identity', { routes: { 'PUT /v1/issuer': () => ok({ ...ISSUER, phone: '04-6111111', version: 5 }) } });
    const page = await section();
    const phone = within(page).getByLabelText('Phone');
    await user.clear(phone);
    await user.type(phone, '04-6111111');
    await user.click(within(page).getByTestId('brand-save'));
    await waitFor(() => expect(api.count('PUT /v1/issuer')).toBe(1));
    const put = lastCall(api.calls, 'PUT /v1/issuer')!;
    expect(put.body).toEqual({ country: 'IL', phone: '04-6111111', email: null, website: null });
    expect(put.headers.get('If-Match')).toBe('4');
    expect(api.count('PUT /v1/business-brand')).toBe(0);
  });

  it('refuses to clear both the phone and the email', async () => {
    const { user, api } = portal('?tab=identity');
    const page = await section();
    await user.clear(within(page).getByLabelText('Phone'));
    await user.click(within(page).getByTestId('brand-save'));
    expect(await within(page).findByRole('alert')).toHaveTextContent('At least one');
    expect(api.count('PUT /v1/issuer')).toBe(0);
  });

  it('saves the brand colour and a language’s name with the record’s version', async () => {
    const { user, api } = portal('?tab=identity', { routes: { 'PUT /v1/business-brand': () => ok(brandOf({ version: 3 })) } });
    const page = await section();
    await user.click(within(page).getByTestId('brand-colour-green'));
    await user.type(within(page).getByLabelText('Name in Hebrew'), 'ספא מוסך');
    await user.click(within(page).getByTestId('brand-save'));
    await waitFor(() => expect(api.count('PUT /v1/business-brand')).toBe(1));
    const put = lastCall(api.calls, 'PUT /v1/business-brand')!;
    expect(put.body).toEqual({ brandColor: '#0f5c55', locales: { he: { firmName: 'ספא מוסך' } } });
    expect(put.headers.get('If-Match')).toBe('2');
  });

  it('picks the brand colour from swatches and a colour well, with no hex field', async () => {
    const { user, api } = portal('?tab=identity', { routes: { 'PUT /v1/business-brand': () => ok(brandOf({ version: 3 })) } });
    const page = await section();
    expect(within(page).queryByRole('textbox', { name: 'Brand colour' })).toBeNull();
    expect(within(page).queryByPlaceholderText(/#/)).toBeNull();
    fireEvent.change(within(page).getByLabelText('Other colour'), { target: { value: '#a1b2c3' } });
    await user.click(within(page).getByTestId('brand-save'));
    await waitFor(() => expect(api.count('PUT /v1/business-brand')).toBe(1));
    expect(lastCall(api.calls, 'PUT /v1/business-brand')!.body).toEqual({ brandColor: '#a1b2c3' });
  });

  it('clears a saved brand colour when its swatch is pressed again', async () => {
    const { user, api } = portal('?tab=identity', { brand: brandOf({ brandColor: '#0f5c55' }), routes: { 'PUT /v1/business-brand': () => ok(brandOf({ version: 3 })) } });
    const page = await section();
    const green = within(page).getByTestId('brand-colour-green');
    expect(green).toHaveAttribute('aria-pressed', 'true');
    await user.click(green);
    await user.click(within(page).getByTestId('brand-save'));
    await waitFor(() => expect(api.count('PUT /v1/business-brand')).toBe(1));
    expect(lastCall(api.calls, 'PUT /v1/business-brand')!.body).toEqual({ brandColor: null });
  });

  it('says to complete the business details first when contacts cannot save without them', async () => {
    const { user, api } = portal('?tab=identity', { routes: { 'PUT /v1/issuer': () => fail(409, 'CONFLICT', { reason: 'ISSUING_SETUP_INCOMPLETE', missing: ['TAX_IDENTITY'], fields: [] }) } });
    const page = await section();
    const phone = within(page).getByLabelText('Phone');
    await user.clear(phone);
    await user.type(phone, '04-6111111');
    await user.click(within(page).getByTestId('brand-save'));
    expect(await within(page).findByTestId('brand-save-error')).toHaveTextContent('Complete the business details first.');
    expect(api.count('PUT /v1/business-brand')).toBe(0);
  });

  it('saves the footer with the letterhead and the disclaimer as the brand’s, invoicing defaults as they stand', async () => {
    const { user, api } = portal('?tab=documents', {
      routes: { 'PUT /v1/issuer/defaults': () => ok({ ...ISSUER, footerNote: 'Paid with thanks', version: 5 }), 'PUT /v1/business-brand': () => ok(brandOf({ version: 3, disclaimer: 'Terms apply' })) },
    });
    const page = await section();
    const footer = within(page).getByLabelText('Footer note');
    await user.clear(footer);
    await user.type(footer, 'Paid with thanks');
    await user.type(within(page).getByLabelText('Disclaimer'), 'Terms apply');
    await user.click(within(page).getByTestId('brand-save'));
    await waitFor(() => expect(api.count('PUT /v1/business-brand')).toBe(1));
    expect(lastCall(api.calls, 'PUT /v1/issuer/defaults')!.body).toMatchObject({ footerNote: 'Paid with thanks', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', pricesIncludeVat: false, paymentTermsDays: 30, bankDetails: 'Bank 12' });
    expect(lastCall(api.calls, 'PUT /v1/business-brand')!.body).toEqual({ disclaimer: 'Terms apply' });
  });

  it('saves social links as https and the reply-to address', async () => {
    const { user, api } = portal('?tab=mail', { routes: { 'PUT /v1/business-brand': () => ok(brandOf({ version: 3 })) } });
    const page = await section();
    await user.type(within(page).getByLabelText('Replies go to'), 'office@safa.co.il');
    await user.type(within(page).getByLabelText('LinkedIn'), 'linkedin.com/company/safa');
    await user.click(within(page).getByTestId('brand-save'));
    await waitFor(() => expect(api.count('PUT /v1/business-brand')).toBe(1));
    expect(lastCall(api.calls, 'PUT /v1/business-brand')!.body).toEqual({ replyToEmail: 'office@safa.co.il', socialLinks: { linkedin: 'https://linkedin.com/company/safa' } });
  });

  it('says so and saves nothing while Malafat’s last brand pack is being moved', async () => {
    portal('?tab=mail', { brand: brandOf({ importPending: true }) });
    const page = await section();
    expect(within(page).getByTestId('brand-import-pending')).toHaveTextContent('Updating from Malafat. Try again in a few minutes.');
    expect(within(page).getByTestId('brand-save')).toBeDisabled();
    expect(within(page).getByLabelText('LinkedIn')).toBeDisabled();
  });

  it('names a refusal that arrives while the import runs', async () => {
    const { user } = portal('?tab=mail', { routes: { 'PUT /v1/business-brand': () => fail(409, 'CONFLICT', { reason: 'BRAND_IMPORT_PENDING' }) } });
    const page = await section();
    await user.type(within(page).getByLabelText('Replies go to'), 'office@safa.co.il');
    await user.click(within(page).getByTestId('brand-save'));
    expect(await within(page).findByTestId('brand-save-error')).toHaveTextContent('Updating from Malafat.');
  });

  it('is read-only for a Malafat firm’s Bookkeeper', async () => {
    portal('?tab=identity', { shop: { owned: false, role: 'BOOKKEEPER', managedInMalafat: true, writerOfRecord: 'MALAFAT' } });
    const page = await section();
    expect(within(page).getByTestId('brand-read-only')).toHaveTextContent('Only an owner can edit');
    expect(within(page).getByLabelText('Phone')).toBeDisabled();
    expect(within(page).getByTestId('brand-save')).toBeDisabled();
    expect(within(page).queryByTestId('brand-next')).toBeNull();
  });

  it('links the identity row to Business details', async () => {
    portal('?tab=identity');
    const page = await section();
    expect(within(page).getByTestId('brand-identity-row')).toHaveTextContent('Safa Garage Ltd');
    expect(within(page).getByTestId('brand-identity-edit')).toHaveAttribute('href', `/p/${SHOP}/profiles/${SHOP}/details`);
  });
});

describe('Identity before the invoicing details exist (MUT-2791)', () => {
  const bare = brandOf({ contacts: { phone: null, email: null, website: null }, identity: { legalName: null, tradeName: null, businessType: null, number: null, address: null }, letterhead: null, issuerVersion: null, tiers: { essential: ['legalName', 'businessType', 'number', 'address', 'contact'], recommended: ['logo'], next: 'logo' } });
  const noIssuer = () => fail(404, 'NOT_FOUND', { reason: 'ISSUER_DETAILS_REQUIRED' });
  const notYet = () => fail(409, 'CONFLICT', { reason: 'ISSUING_SETUP_INCOMPLETE', missing: ['TAX_IDENTITY'], fields: [] });
  const held = () => ok(bare);
  const saved = () => ok({ ...bare, version: 3 });

  async function fill(routes: Parameters<typeof stubApi>[0], email = 'office@safa.co.il') {
    const view = portal('?tab=identity', { brand: bare, routes: { 'GET /v1/issuer': noIssuer, ...routes } });
    const page = await section();
    await view.user.type(within(page).getByLabelText('Phone'), '04-6111111');
    await view.user.type(within(page).getByLabelText('Email'), email);
    await view.user.click(within(page).getByTestId('brand-colour-green'));
    await view.user.click(within(page).getByTestId('brand-save'));
    return { ...view, page };
  }

  it('saves the contacts and the colour with no error, although the details cannot be made yet', async () => {
    const { api, page } = await fill({ 'PUT /v1/business-brand/contacts': held, 'PUT /v1/issuer': notYet, 'PUT /v1/business-brand': saved });
    await waitFor(() => expect(api.count('PUT /v1/business-brand')).toBe(1));
    expect(lastCall(api.calls, 'PUT /v1/business-brand/contacts')!.body).toEqual({ phone: '04-6111111', email: 'office@safa.co.il', website: null });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(within(page).queryByTestId('brand-save-error')).toBeNull();
  });

  it('holds the contacts before making the details where Business details can', async () => {
    const { api } = await fill({ 'PUT /v1/business-brand/contacts': held, 'PUT /v1/issuer': () => ok(ISSUER), 'PUT /v1/business-brand': saved });
    await waitFor(() => expect(api.count('PUT /v1/issuer')).toBe(1));
    const writes = api.calls.filter((c) => c.method === 'PUT').map((c) => c.url.pathname);
    expect(writes.indexOf('/v1/business-brand/contacts')).toBeLessThan(writes.indexOf('/v1/issuer'));
  });

  it('saves the colour when the contacts are refused, and keeps what was typed beside the refusal', async () => {
    const { api } = await fill({ 'PUT /v1/business-brand/contacts': () => fail(409, 'CONFLICT', { reason: 'VERSION_MISMATCH' }), 'PUT /v1/business-brand': saved });
    await waitFor(() => expect(api.count('PUT /v1/business-brand')).toBe(1));
    expect(await screen.findByTestId('brand-save-error')).toBeInTheDocument();
    expect(screen.getByLabelText('Phone')).toHaveValue('04-6111111');
  });

  it('saves the colour when the email is not one, without sending the contacts', async () => {
    const { api, page } = await fill({ 'PUT /v1/business-brand': saved }, 'office');
    await waitFor(() => expect(api.count('PUT /v1/business-brand')).toBe(1));
    expect(api.count('PUT /v1/business-brand/contacts')).toBe(0);
    expect(within(page).getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(within(page).getByLabelText('Phone')).toHaveValue('04-6111111');
  });
});

describe('Branding with the sidebar (MUT-2553)', () => {
  const withNav = () => {
    const business = profile({ id: SHOP, name: 'Safa Garage', writerOfRecord: null, owned: true, type: 'BUSINESS', version: 1 });
    const account = me([business]);
    account.user.features = [...account.user.features, 'invoicing', 'business_details', 'one_business_identity', 'portal_nav'];
    return account;
  };

  it('has no Invoicing tab, and its old address opens the Invoicing section', async () => {
    const tabs = portal('', { routes: { 'GET /v1/me': () => ok(withNav()) } });
    const nav = within(await section()).getByRole('navigation', { name: 'Branding' });
    await waitFor(() => expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['Identity', 'Documents', 'Mail']));
    tabs.unmount();
    const old = portal('?tab=invoicing', { routes: { 'GET /v1/me': () => ok(withNav()) } });
    await waitFor(() => expect(old.router.state.location.pathname).toBe(`/p/${SHOP}/profiles/${SHOP}/invoicing`));
  });
});
