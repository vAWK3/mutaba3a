import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { installFakeIntersectionObserver } from '../../../../test/intersectionObserver';
import { LetterheadDesign } from '../LetterheadDesign';
import { LetterheadPreview } from '../LetterheadPreview';
import { PREVIEW_DEBOUNCE_MS, previewBodyOf, useDebounced, type LetterheadChoice } from '../letterheadAccents';

const mocks = vi.hoisted(() => ({
  preview: vi.fn(),
  saveImage: vi.fn(),
  removeImage: vi.fn(),
  readImage: vi.fn(),
  track: vi.fn(),
  getDocument: vi.fn(),
  phone: { value: false },
}));
vi.mock('../../../components/pdf/loadPdfjs', () => ({ loadPdfjs: async () => ({ getDocument: mocks.getDocument }) }));
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<object>()), trackLetterhead: mocks.track }));
vi.mock('../../../../lib/motion/mediaQuery', () => ({ useMediaQuery: () => mocks.phone.value }));
vi.mock('../../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../api/client')>();
  return { ...real, api: { ...real.api, letterheadPreviewPdf: mocks.preview, saveIssuerSignImage: mocks.saveImage, removeIssuerSignImage: mocks.removeImage, issuerSignImage: mocks.readImage } };
});

const pdfBlob = () => Promise.resolve({ arrayBuffer: async () => new Uint8Array([37, 80, 68, 70]).buffer } as Blob);
const CHOICE: LetterheadChoice = { style: 'PROFESSIONAL', accent: null, language: 'en', signLine: false, signerName: '' };

function fakeDocument() {
  mocks.getDocument.mockReturnValue({
    promise: Promise.resolve({ numPages: 1, getPage: async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale }), render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }) }) }),
    destroy: vi.fn().mockResolvedValue(undefined),
  });
}

function wrap(node: React.ReactNode) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <HostedLanguageProvider>{node}</HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

/** The design card with its choice held in state, as the defaults step holds it. */
function Design({ initial = CHOICE, hasSignature = false, hasStamp = false, onImages }: { initial?: LetterheadChoice; hasSignature?: boolean; hasStamp?: boolean; onImages?: () => void }) {
  const [choice, setChoice] = useState(initial);
  return <LetterheadDesign profileId="p1" choice={choice} onChange={(patch) => setChoice((c) => ({ ...c, ...patch }))} hasSignature={hasSignature} hasStamp={hasStamp} imagesKey="0" onImagesChanged={onImages} />;
}

beforeEach(() => {
  Object.values(mocks).forEach((m) => typeof m === 'function' && 'mockReset' in m && m.mockReset());
  mocks.phone.value = false;
  mocks.preview.mockImplementation(pdfBlob);
  mocks.readImage.mockResolvedValue(new Blob([new Uint8Array([1])], { type: 'image/png' }));
  fakeDocument();
  installFakeIntersectionObserver();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('previewBodyOf', () => {
  it('carries the unsaved choices; an empty signer name goes as null', () => {
    expect(previewBodyOf({ ...CHOICE, style: 'MODERN', accent: 'wine', signLine: true, signerName: '  ' }, 'RECEIPT')).toEqual({ style: 'MODERN', accent: 'wine', language: 'en', signLine: true, signerName: null, sample: 'RECEIPT' });
  });
});

describe('useDebounced', () => {
  it('settles on the last value after the pause', () => {
    vi.useFakeTimers();
    function Probe({ v }: { v: string }) {
      return <span data-testid="v">{useDebounced(v, PREVIEW_DEBOUNCE_MS)}</span>;
    }
    const { rerender } = render(<Probe v="a" />);
    rerender(<Probe v="b" />);
    rerender(<Probe v="c" />);
    expect(screen.getByTestId('v')).toHaveTextContent('a');
    act(() => void vi.advanceTimersByTime(PREVIEW_DEBOUNCE_MS));
    expect(screen.getByTestId('v')).toHaveTextContent('c');
  });
});

describe('LetterheadPreview', () => {
  it('asks the server for the real PDF with the choices, and again with the other sample', async () => {
    wrap(<LetterheadPreview profileId="p1" choice={CHOICE} imagesKey="0" />);
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(1));
    expect(mocks.preview.mock.calls[0]![0]).toBe('p1');
    expect(mocks.preview.mock.calls[0]![1]).toMatchObject({ style: 'PROFESSIONAL', language: 'en', sample: 'TAX_INVOICE' });
    expect(mocks.preview.mock.calls[0]![2]).toBeInstanceOf(AbortSignal);
    await userEvent.click(screen.getByRole('radio', { name: 'Receipt' }));
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(2));
    expect(mocks.preview.mock.calls[1]![1]).toMatchObject({ sample: 'RECEIPT' });
  });

  it('draws once the person stops changing things, not on every change', async () => {
    const { rerender } = wrap(<LetterheadPreview profileId="p1" choice={CHOICE} imagesKey="0" />);
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(1));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const again = (choice: LetterheadChoice) => rerender(<QueryClientProvider client={client}><HostedLanguageProvider><LetterheadPreview profileId="p1" choice={choice} imagesKey="0" /></HostedLanguageProvider></QueryClientProvider>);
    vi.useFakeTimers();
    again({ ...CHOICE, accent: 'wine' });
    again({ ...CHOICE, accent: 'violet' });
    mocks.preview.mockClear();
    await act(async () => void vi.advanceTimersByTime(PREVIEW_DEBOUNCE_MS - 1));
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it('at desktop width the page does not open full screen; at phone width a tap opens it and Close and Escape shut it', async () => {
    wrap(<LetterheadPreview profileId="p1" choice={CHOICE} imagesKey="0" />);
    await waitFor(() => expect(mocks.preview).toHaveBeenCalled());
    expect(screen.queryByTestId('letterhead-preview-full')).toBeNull();
    cleanupAll();
    mocks.phone.value = true;
    wrap(<LetterheadPreview profileId="p1" choice={CHOICE} imagesKey="0" />);
    await userEvent.click(await screen.findByRole('img', { name: /Professional/ }));
    expect(screen.getByTestId('letterhead-preview-full')).toBeInTheDocument();
    expect(mocks.track).toHaveBeenCalledWith('letterhead_preview_opened');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('letterhead-preview-full')).toBeNull();
    await userEvent.click(screen.getAllByRole('img', { name: /Professional/ })[0]!);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('letterhead-preview-full')).toBeNull();
  });

  it('a failed render says so and Retry asks again', async () => {
    mocks.preview.mockRejectedValueOnce(new Error('503'));
    wrap(<LetterheadPreview profileId="p1" choice={CHOICE} imagesKey="0" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mocks.preview.mock.calls.length).toBeGreaterThanOrEqual(2));
  });
});

function cleanupAll() {
  document.body.innerHTML = '';
}

describe('LetterheadDesign', () => {
  it('style: three radios, the current one checked; picking another changes it and is tracked with where from', async () => {
    wrap(<Design />);
    expect(screen.getByTestId('style-professional')).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByTestId('style-modern'));
    expect(screen.getByTestId('style-modern')).toHaveAttribute('aria-checked', 'true');
    expect(mocks.track).toHaveBeenCalledWith('letterhead_style_changed', { style: 'modern', from: 'professional' });
    await userEvent.click(screen.getByTestId('style-modern'));
    expect(mocks.track).toHaveBeenCalledTimes(1);
  });

  it('style cards move with the arrow keys', async () => {
    wrap(<Design />);
    screen.getByTestId('style-professional').focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByTestId('style-modern')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('style-modern')).toHaveFocus();
  });

  it('colour: six named swatches; the style’s own colour is marked default and follows the style until one is picked', async () => {
    wrap(<Design />);
    expect(screen.getAllByRole('radio').filter((el) => el.hasAttribute('data-accent'))).toHaveLength(6);
    expect(screen.getByTestId('accent-blue')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('accent-blue').getAttribute('aria-label')).toMatch(/default/i);
    await userEvent.click(screen.getByTestId('style-modern'));
    expect(screen.getByTestId('accent-green')).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByTestId('accent-wine'));
    expect(screen.getByTestId('accent-wine')).toHaveAttribute('aria-checked', 'true');
    expect(mocks.track).toHaveBeenCalledWith('letterhead_accent_changed', { accent: 'wine' });
    await userEvent.click(screen.getByTestId('style-minimal'));
    expect(screen.getByTestId('accent-wine')).toHaveAttribute('aria-checked', 'true');
  });

  it('the hand line switch and the signer name change the choice; the switch is tracked', async () => {
    wrap(<Design />);
    await userEvent.click(screen.getByRole('switch'));
    expect(screen.getByRole('switch')).toBeChecked();
    expect(mocks.track).toHaveBeenCalledWith('letterhead_signature_set', { kind: 'line', on: true });
    await userEvent.type(screen.getByLabelText('Signer name'), 'Dana Levi');
    expect(screen.getByLabelText('Signer name')).toHaveValue('Dana Levi');
  });

  it('a stamp file saves at once, is tracked and tells the page the images changed; Remove undoes it', async () => {
    mocks.saveImage.mockResolvedValue(undefined);
    mocks.removeImage.mockResolvedValue(undefined);
    const onImages = vi.fn();
    wrap(<Design hasStamp onImages={onImages} />);
    await userEvent.upload(screen.getByTestId('stamp-file'), new File([new Uint8Array(10)], 'stamp.png', { type: 'image/png' }));
    await waitFor(() => expect(mocks.saveImage).toHaveBeenCalledWith('p1', 'stamp', expect.any(Blob)));
    await waitFor(() => expect(mocks.track).toHaveBeenCalledWith('letterhead_signature_set', { kind: 'stamp', on: true }));
    expect(onImages).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Remove stamp' }));
    await waitFor(() => expect(mocks.removeImage).toHaveBeenCalledWith('p1', 'stamp'));
    await waitFor(() => expect(mocks.track).toHaveBeenCalledWith('letterhead_signature_set', { kind: 'stamp', on: false }));
  });

  it('a signature image over the size limit is refused before any request', async () => {
    wrap(<Design />);
    await userEvent.upload(screen.getByTestId('signature-file'), new File([new Uint8Array(256 * 1024 + 1)], 'big.png', { type: 'image/png' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(mocks.saveImage).not.toHaveBeenCalled();
  });
});
