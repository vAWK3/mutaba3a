import { useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { Switch } from '../../../components/ui/Switch';
import { useT } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason, api, type SignImageKind } from '../../api/client';
import { trackLetterhead } from '../../analytics/portalAnalytics';
import { PdfPages } from '../../components/PdfPages';
import { useIssuerSignImageUrl, useSaveIssuerSignImage } from '../../data/issuingQueries';
import { ACCENT_KEYS, accentOfChoice, previewBodyOf, STYLE_DEFAULT_ACCENT, type AccentKey, type LetterheadChoice, type StyleKey } from './letterheadAccents';
import './letterheadDesign.css';

/** The most a signature or stamp image may weigh, as for the logo (the server refuses more with 413). */
const IMAGE_MAX_BYTES = 256 * 1024;
const STYLES: readonly StyleKey[] = ['PROFESSIONAL', 'MODERN', 'MINIMAL'];
const lower = (style: StyleKey) => style.toLowerCase();

/** A radio group's arrow keys: Down and the arrow toward the end go on, Up and the one toward the start go back (mirrored in RTL). */
function arrowStep(event: KeyboardEvent, current: number, count: number): number | null {
  const { key } = event;
  if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'ArrowUp' && key !== 'ArrowDown') return null;
  const rtl = getComputedStyle(event.currentTarget as HTMLElement).direction === 'rtl';
  const forward = key === 'ArrowDown' || (key === 'ArrowRight' && !rtl) || (key === 'ArrowLeft' && rtl);
  return (current + (forward ? 1 : -1) + count) % count;
}

/** A signature or stamp: a plate with the image (or an empty one), Choose a file, Replace and Remove. Each saves at once. */
function ImagePlate({ profileId, kind, has, label, removeLabel, onChanged }: { profileId: string; kind: SignImageKind; has: boolean; label: string; removeLabel: string; onChanged: (on: boolean) => void }) {
  const t = useT();
  const save = useSaveIssuerSignImage(profileId, kind);
  const url = useIssuerSignImageUrl(profileId, kind, has);
  const picker = useRef<HTMLInputElement>(null);
  const [tooLarge, setTooLarge] = useState(false);
  const notImage = save.error instanceof ApiError && (apiErrorReason(save.error) === 'LOGO_NOT_AN_IMAGE' || save.error.status === 413);

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setTooLarge(file.size > IMAGE_MAX_BYTES);
    if (file.size > IMAGE_MAX_BYTES) return;
    save.mutate(file, { onSuccess: () => onChanged(true) });
  };

  return (
    <div className="hp-plate" data-set={has || undefined} data-testid={`${kind}-plate`}>
      <span className="hp-setup-label">{label}</span>
      {has && url && (
        <div className="hp-plate-image">
          <img src={url} alt="" />
        </div>
      )}
      <input ref={picker} type="file" accept="image/png,image/jpeg" className="sr-only" data-testid={`${kind}-file`} onChange={pick} tabIndex={-1} aria-hidden="true" />
      <div className="hp-setup-actions">
        <Button type="button" variant="secondary" onClick={() => picker.current?.click()} disabled={save.isPending}>
          {save.isPending ? t('hosted.invoicing.design.uploading') : t(has ? 'hosted.invoicing.design.replace' : 'hosted.invoicing.design.choose')}
        </Button>
        {has && (
          <Button type="button" variant="ghost" onClick={() => save.mutate(null, { onSuccess: () => onChanged(false) })} disabled={save.isPending}>
            {removeLabel}
          </Button>
        )}
      </div>
      {tooLarge && (
        <p className="input-error-message" role="alert">
          {t('hosted.invoicing.logo.tooLarge')}
        </p>
      )}
      {notImage && (
        <p className="input-error-message" role="alert">
          {t('hosted.invoicing.logo.notImage')}
        </p>
      )}
    </div>
  );
}

/**
 * MUT-1615 (ux.md §10): the picker. Style as three cards (each a thumbnail drawn by the real renderer), the accent as six
 * swatches, the signature card (signature image, signer name, stamp image, the line to sign by hand). The choices live
 * in the parent (they are saved with the defaults and drawn by the preview as they change); images save at once.
 */
export function LetterheadDesign({ profileId, choice, onChange, hasSignature, hasStamp, imagesKey, onImagesChanged }: { profileId: string; choice: LetterheadChoice; onChange: (patch: Partial<LetterheadChoice>) => void; hasSignature: boolean; hasStamp: boolean; imagesKey: string; onImagesChanged?: (() => void) | undefined }) {
  const t = useT();
  const accent = accentOfChoice(choice.style, choice.accent);
  const styleRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const swatchRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const pickStyle = (style: StyleKey) => {
    if (style === choice.style) return;
    trackLetterhead('letterhead_style_changed', { style: lower(style), from: lower(choice.style) });
    onChange({ style });
  };
  const pickAccent = (key: AccentKey) => {
    if (key === accent && choice.accent === key) return;
    trackLetterhead('letterhead_accent_changed', { accent: key });
    onChange({ accent: key });
  };
  const move = (refs: Array<HTMLButtonElement | null>, index: number | null) => {
    if (index !== null) refs[index]?.focus();
    return index;
  };

  return (
    <div className="hp-design" data-testid="letterhead-design">
      <div className="hp-design-group">
        <span id="design-style-label" className="hp-design-title">
          {t('hosted.invoicing.defaults.style')}
        </span>
        <div className="hp-style-cards" role="radiogroup" aria-labelledby="design-style-label">
          {STYLES.map((style, i) => (
            <button
              key={style}
              ref={(el) => {
                styleRefs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={choice.style === style}
              tabIndex={choice.style === style ? 0 : -1}
              className="hp-style-card"
              data-testid={`style-${lower(style)}`}
              onClick={() => pickStyle(style)}
              onKeyDown={(event) => {
                const next = move(styleRefs.current, arrowStep(event, i, STYLES.length));
                if (next !== null) {
                  event.preventDefault();
                  pickStyle(STYLES[next] as StyleKey);
                }
              }}
            >
              <PdfPages
                thumbnail
                keepPrevious
                queryKey={[profileId, 'letterhead-thumb', style, choice.language, imagesKey]}
                fetchPdf={(signal) => api.letterheadPreviewPdf(profileId, previewBodyOf({ ...choice, style, accent: null, signLine: false, signerName: '' }, 'TAX_INVOICE'), signal)}
                label=""
              />
              <span>{t(`hosted.invoicing.defaults.styles.${style}`)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="hp-design-group">
        <span id="design-colour-label" className="hp-design-title">
          {t('hosted.invoicing.design.colour')}
          <small data-testid="accent-name">{t(`hosted.invoicing.design.colours.${accent}`)}</small>
        </span>
        <div className="hp-swatches" role="radiogroup" aria-labelledby="design-colour-label">
          {ACCENT_KEYS.map((key, i) => (
            <button
              key={key}
              ref={(el) => {
                swatchRefs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={accent === key}
              aria-label={t(`hosted.invoicing.design.colours.${key}`) + (STYLE_DEFAULT_ACCENT[choice.style] === key ? ` · ${t('hosted.invoicing.design.default')}` : '')}
              tabIndex={accent === key ? 0 : -1}
              className="hp-swatch"
              data-accent={key}
              data-testid={`accent-${key}`}
              onClick={() => pickAccent(key)}
              onKeyDown={(event) => {
                const next = move(swatchRefs.current, arrowStep(event, i, ACCENT_KEYS.length));
                if (next !== null) {
                  event.preventDefault();
                  pickAccent(ACCENT_KEYS[next] as AccentKey);
                }
              }}
            />
          ))}
        </div>
      </div>

      <div className="hp-design-group">
        <span className="hp-design-title">{t('hosted.invoicing.design.signature')}</span>
        <ImagePlate profileId={profileId} kind="signature" has={hasSignature} label={t('hosted.invoicing.design.signatureImage')} removeLabel={t('hosted.invoicing.design.remove')} onChanged={(on) => {
          trackLetterhead('letterhead_signature_set', { kind: 'image', on });
          onImagesChanged?.();
        }} />
        <Input id="issuer-signer-name" label={t('hosted.invoicing.design.signerName')} value={choice.signerName} dir="auto" maxLength={80} onChange={(e) => onChange({ signerName: e.target.value })} />
        <ImagePlate profileId={profileId} kind="stamp" has={hasStamp} label={t('hosted.invoicing.design.stampImage')} removeLabel={t('hosted.invoicing.design.stampRemove')} onChanged={(on) => {
          trackLetterhead('letterhead_signature_set', { kind: 'stamp', on });
          onImagesChanged?.();
        }} />
        <div className="hp-setup-switch">
          <span id="design-sign-line-label" className="hp-setup-label">
            {t('hosted.invoicing.design.signByHand')}
          </span>
          <Switch
            labelledBy="design-sign-line-label"
            checked={choice.signLine}
            onChange={(on) => {
              trackLetterhead('letterhead_signature_set', { kind: 'line', on });
              onChange({ signLine: on });
            }}
          />
        </div>
      </div>
    </div>
  );
}
