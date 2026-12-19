import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import type { BusinessBrand, HostedProfile, IssuerDetails, IssuingSetup } from '../../../api/client';
import { keepDraft } from '../pageLayout';

/** MUT-2107 (epic MUT-2105, layout A): the Page and font drawer from Branding › Documents. */
const mocks = vi.hoisted(() => ({ track: vi.fn(), getDocument: vi.fn() }));
vi.mock('../../../components/pdf/loadPdfjs', () => ({ loadPdfjs: async () => ({ getDocument: mocks.getDocument }) }));
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<object>()), trackPageLayout: mocks.track }));

const SHOP = 'd5555555-5555-4555-8555-555555555555';
const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], fields: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Safa Garage Ltd', vatId: '515555555', country: 'IL', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '04-6000000', email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'he', paymentTermsDays: 30, bankDetails: null, footerNote: null, offerAfterSave: true, defaultDocumentsPreference: 'ON_PAYMENT', offerSendAfterIssue: false, accent: null, signLine: false, signerName: null, version: 4 } as unknown as IssuerDetails;
const NATIVE = { pageSize: 'A4', marginTop: 1.2, marginBottom: 1.8, marginLeft: 1.4, marginRight: 1.4, bodyFont: 'Plex', headingFont: 'Plex', baseFontSize: 9.5, lineHeight: 1.3, headingScale: 'STANDARD' } as const;
const BOUNDS = { marginTop: { min: 0.9, max: 5, step: 0.1 }, marginBottom: { min: 1.8, max: 5, step: 0.1 }, marginLeft: { min: 0.5, max: 5, step: 0.1 }, marginRight: { min: 0.5, max: 5, step: 0.1 }, baseFontSize: { min: 8, max: 16, step: 0.5 }, lineHeight: { min: 1, max: 2, step: 0.1 } };

function brandOf(over: Partial<BusinessBrand> = {}): BusinessBrand {
  return {
    profileId: SHOP,
    version: 2,
    identity: { legalName: 'Safa Garage Ltd', tradeName: null, businessType: 'COMPANY', number: null, address: null },
    contacts: { phone: '04-6000000', email: null, website: null },
    images: { logo: false, signature: false, stamp: false },
    letterhead: null,
    brandColor: null,
    documentLanguages: ['he'],
    locales: [],
    socialLinks: { linkedin: null, instagram: null, facebook: null, x: null },
    replyToEmail: null,
    disclaimer: null,
    pageLayout: { ...NATIVE },
    pageLayoutCustomised: false,
    effectivePageLayout: { ...NATIVE },
    pageLayoutBounds: BOUNDS,
    issuerVersion: 4,
    importPending: false,
    tiers: { essential: [], recommended: [], next: null },
    ...over,
  } as BusinessBrand;
}

function portal(path: string, { brand = brandOf(), features = ['document_look', 'page_layout'], shop = {}, routes = {} }: { brand?: BusinessBrand; features?: string[]; shop?: Partial<HostedProfile>; routes?: Parameters<typeof stubApi>[0] } = {}) {
  const business = profile({ id: SHOP, name: 'Safa Garage', writerOfRecord: null, owned: true, type: 'BUSINESS', version: 1, ...shop });
  const account = me([business]);
  account.user.features = [...account.user.features, 'invoicing', 'business_details', 'one_business_identity', ...features];
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/business-brand': () => ok(brand),
    'POST /v1/issuing/letterhead/preview/pdf': () => new Response('%PDF', { headers: { 'Content-Type': 'application/pdf', 'X-Page-Count': '2' } }),
    ...routes,
  });
  return { ...renderPortal(`/p/${SHOP}/profiles/${SHOP}/brand?tab=documents${path}`), api };
}

const drawer = () => screen.findByRole('dialog', { name: 'Page and font' });

describe('Page and font (MUT-2107)', () => {
  beforeEach(() => {
    // jsdom's Blob has no arrayBuffer.
    Blob.prototype.arrayBuffer ??= function (this: Blob) {
      return new Response(this).arrayBuffer();
    };
    keepDraft(SHOP, null);
    mocks.track.mockClear();
    mocks.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 1, getPage: async () => ({ getViewport: () => ({ width: 595, height: 842 }), render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }) }) }), destroy: vi.fn().mockResolvedValue(undefined) });
  });

  it('shows no row, and opens nothing for ?pageLayout=1, while the flag is off', async () => {
    portal('&pageLayout=1', { features: ['document_look'] });
    await screen.findByTestId('brand-section');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Page and font' })).toBeNull());
    expect(screen.queryByRole('button', { name: /Page and font/ })).toBeNull();
  });

  it('shows Default on the row, then the style’s own values with IBM Plex chosen and no Reset', async () => {
    const { user } = portal('');
    const row = await screen.findByRole('button', { name: /Page and font/ });
    expect(row).toHaveTextContent('Default');
    await user.click(row);
    const dialog = await drawer();
    expect(within(dialog).getByLabelText('Top margin, cm')).toHaveValue('1.2');
    expect(within(dialog).getAllByRole('radio', { name: /IBM Plex/ }).every((radio) => radio.getAttribute('aria-checked') === 'true')).toBe(true);
    expect(within(dialog).queryByRole('button', { name: 'Reset' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(mocks.track).toHaveBeenCalledWith('brand_page_layout_opened', { can_edit: true, customised: false });
  });

  it('holds a typed margin to that side’s server bound and names the range under it', async () => {
    const { user } = portal('&pageLayout=1');
    const dialog = await drawer();
    const top = within(dialog).getByLabelText('Top margin, cm');
    await user.clear(top);
    await user.type(top, '0.5{Enter}');
    expect(top).toHaveValue('0.9');
    expect(within(dialog).getByText('From 0.9 to 5 cm')).toBeInTheDocument();
    const bottom = within(dialog).getByLabelText('Bottom margin, cm');
    await user.clear(bottom);
    await user.type(bottom, '1.5');
    await user.tab();
    expect(bottom).toHaveValue('1.8');
  });

  it('draws the preview with the unsaved layout and shows the page-count chip from X-Page-Count', async () => {
    const { user, api } = portal('&pageLayout=1');
    const dialog = await drawer();
    const size = within(dialog).getByLabelText('Text size');
    await user.clear(size);
    await user.type(size, '11{Enter}');
    await waitFor(() => expect(api.calls.filter((c) => c.url.pathname === '/v1/issuing/letterhead/preview/pdf').at(-1)?.body).toMatchObject({ pageLayout: { baseFontSize: 11 } }));
    expect(await within(dialog).findByTestId('page-count-chip')).toHaveTextContent('2 pages');
  });

  it('saves the whole layout with If-Match and fires the event with closed values', async () => {
    const saved = brandOf({ version: 3, pageLayoutCustomised: true, pageLayout: { ...NATIVE, baseFontSize: 11 } });
    const { user, api } = portal('&pageLayout=1', { routes: { 'PUT /v1/business-brand': () => ok(saved) } });
    const dialog = await drawer();
    const size = within(dialog).getByLabelText('Text size');
    await user.clear(size);
    await user.type(size, '11{Enter}');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.count('PUT /v1/business-brand')).toBe(1));
    const put = api.calls.filter((c) => c.method === 'PUT').at(-1)!;
    expect(put.headers.get('If-Match')).toBe('2');
    expect(put.body).toEqual({ pageLayout: { ...NATIVE, baseFontSize: 11 } });
    expect(mocks.track).toHaveBeenCalledWith('brand_page_layout_saved', expect.objectContaining({ base_size_changed: true, margins_changed: false, from_default: true }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Page and font' })).toBeNull());
  });

  it('keeps the draft on a 409 and offers Save mine and Show saved', async () => {
    const { user } = portal('&pageLayout=1', { routes: { 'PUT /v1/business-brand': () => fail(409, 'CONFLICT', { reason: 'VERSION_MISMATCH' }) } });
    const dialog = await drawer();
    const bottom = within(dialog).getByLabelText('Bottom margin, cm');
    await user.clear(bottom);
    await user.type(bottom, '3{Enter}');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Someone else saved changes just now.')).toBeInTheDocument();
    expect(bottom).toHaveValue('3');
    expect(within(dialog).getByRole('button', { name: 'Save mine' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Show saved' })).toBeInTheDocument();
  });

  it('names a failed save and keeps the draft', async () => {
    const { user } = portal('&pageLayout=1', { routes: { 'PUT /v1/business-brand': () => fail(500, 'INTERNAL') } });
    const dialog = await drawer();
    const size = within(dialog).getByLabelText('Text size');
    await user.clear(size);
    await user.type(size, '12{Enter}');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Couldn’t save.')).toBeInTheDocument();
    expect(size).toHaveValue('12');
  });

  it('shows the Reset of a customised business, and sends pageLayout: null', async () => {
    const custom = brandOf({ pageLayoutCustomised: true, pageLayout: { ...NATIVE, bodyFont: 'Serif', baseFontSize: 10.5, headingScale: 'FORMAL' }, effectivePageLayout: { ...NATIVE, bodyFont: 'Serif', baseFontSize: 10.5, headingScale: 'FORMAL' } });
    const { user, api } = portal('', { brand: custom, routes: { 'PUT /v1/business-brand': () => ok(brandOf({ version: 3 })) } });
    expect(await screen.findByRole('button', { name: /Page and font/ })).toHaveTextContent('A4 · Frank Ruhl 10.5 · Formal');
    await user.click(screen.getByRole('button', { name: /Page and font/ }));
    const dialog = await drawer();
    await user.click(within(dialog).getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(api.count('PUT /v1/business-brand')).toBe(1));
    expect(api.calls.filter((c) => c.method === 'PUT').at(-1)!.body).toEqual({ pageLayout: null });
    expect(mocks.track).toHaveBeenCalledWith('brand_page_layout_reset');
    await waitFor(() => expect(within(dialog).getByLabelText('Text size')).toHaveValue('9.5'));
  });

  it('gives a Bookkeeper values as rows, the preview and the owner line, with no controls or footer', async () => {
    portal('&pageLayout=1', { shop: { owned: false, role: 'BOOKKEEPER', managedInMalafat: true, writerOfRecord: 'MALAFAT' } });
    const dialog = await drawer();
    expect(within(dialog).getByText('Only an owner can edit')).toBeInTheDocument();
    expect(within(dialog).getByTestId('letterhead-preview')).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /^(Reset|Cancel|Save)$/ })).toBeNull();
    expect(mocks.track).toHaveBeenCalledWith('brand_page_layout_opened', { can_edit: false, customised: false });
  });
});
