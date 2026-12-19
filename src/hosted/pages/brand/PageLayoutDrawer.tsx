import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronIcon, ErrorIcon } from '../../../components/icons/generated';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useT, useDirection } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackPageLayout } from '../../analytics/portalAnalytics';
import { ApiError, apiErrorReason, type BusinessBrand, type HostedProfile, type IssuerDetails } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { useToast } from '../../components/Toast';
import { RowButton, RowGroup } from '../../components/YouRows';
import { useBusinessBrand, useSaveBusinessBrand } from '../../data/businessBrandQueries';
import { useMeOrNull } from '../../session/me';
import { LetterheadPreview } from '../invoicing/LetterheadPreview';
import {
  FAMILIES,
  FAMILY_NAME,
  PAGE_LAYOUT_KEY,
  pageLayoutOn,
  savedLookOf,
  useLayoutSummary,
  HEADING_SCALES,
  MARGIN_FIELDS,
  PAGE_SIZES,
  commitNumber,
  keepDraft,
  keptDraft,
  markPageLayoutSaved,
  pageLayoutJustSaved,
  roundToStep,
  sameLayout,
  savedEventProps,
  shownLayoutOf,
  showNumber,
  type Family,
  type NumberField,
  type PageLayoutDraft,
} from './pageLayout';
import './pageLayout.css';

type Raw = Record<string, unknown>;

const FACE: Record<Family, string> = { Sans: 'Assistant, sans-serif', Serif: '"Frank Ruhl Libre", serif', Plex: '"IBM Plex Sans", "IBM Plex Sans Hebrew", "IBM Plex Sans Arabic", sans-serif' };
const MARGIN_A11Y: Record<(typeof MARGIN_FIELDS)[number], string> = {
  marginTop: 'hosted.pageLayout.marginTopA11y',
  marginRight: 'hosted.pageLayout.marginRightA11y',
  marginBottom: 'hosted.pageLayout.marginBottomA11y',
  marginLeft: 'hosted.pageLayout.marginLeftA11y',
};
const MARGIN_SIDE: Record<(typeof MARGIN_FIELDS)[number], string> = { marginTop: 'top', marginRight: 'right', marginBottom: 'bottom', marginLeft: 'left' };

/** The row in Branding › Documents; it opens the drawer through the URL key and flashes once after a save. */
export function PageLayoutRow({ brand }: { brand: Pick<BusinessBrand, 'pageLayoutCustomised' | 'effectivePageLayout'> }) {
  const t = useT();
  const navigate = useNavigate();
  const summary = useLayoutSummary();
  const [flash] = useState(pageLayoutJustSaved);
  const value = brand.pageLayoutCustomised ? summary(shownLayoutOf(brand)) : t('hosted.pageLayout.default');
  return (
    <RowGroup>
      <RowButton
        label={t('hosted.pageLayout.title')}
        sub={value}
        className={flash ? 'row-flash' : undefined}
        tail={<ChevronIcon size={16} className="hp-pl-chevron" />}
        onClick={() => void navigate({ to: '.', search: ((prev: Raw) => ({ ...prev, [PAGE_LAYOUT_KEY]: 1 })) as never })}
      />
    </RowGroup>
  );
}

/**
 * Mounts the drawer from `?pageLayout=1` (opening pushes a history entry, so Back closes it; closing replaces it).
 * With the flag off nothing opens and the key is removed from the URL.
 */
export function PageLayoutHost({ profile, editable, imagesKey, issuer }: { profile: HostedProfile; editable: boolean; imagesKey: string; issuer: IssuerDetails | null }) {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as Raw;
  const on = pageLayoutOn(useMeOrNull());
  const brand = useBusinessBrand(profile.id);
  const asked = search[PAGE_LAYOUT_KEY] !== undefined;
  const close = () => void navigate({ to: '.', search: ((prev: Raw) => ({ ...prev, [PAGE_LAYOUT_KEY]: undefined })) as never, replace: true });
  useEffect(() => {
    if (asked && !on) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, on]);
  if (!asked || !on || !brand.data) return null;
  return <PageLayoutDrawer profile={profile} brand={brand.data} issuer={issuer} editable={editable} imagesKey={imagesKey} onClose={close} />;
}

type Failure = 'conflict' | 'failed' | null;

function PageLayoutDrawer({ profile, brand, issuer, editable, imagesKey, onClose }: { profile: HostedProfile; brand: BusinessBrand; issuer: IssuerDetails | null; editable: boolean; imagesKey: string; onClose: () => void }) {
  const t = useT();
  const tp = useTp();
  const showToast = useToast();
  const summary = useLayoutSummary();
  const saveBrand = useSaveBusinessBrand(profile.id);
  const brandQuery = useBusinessBrand(profile.id);
  const bounds = brand.pageLayoutBounds;
  const saved = useMemo(() => shownLayoutOf(brand), [brand]);
  const [draft, setDraft] = useState<PageLayoutDraft>(() => keptDraft(profile.id) ?? saved);
  const [failure, setFailure] = useState<Failure>(null);
  const [pages, setPages] = useState<number | null>(null);
  const dirty = !sameLayout(draft, saved);
  const look = useMemo(() => savedLookOf(issuer), [issuer]);

  useEffect(() => {
    trackPageLayout('brand_page_layout_opened', { can_edit: editable, customised: brand.pageLayoutCustomised });
    // Once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Everything but Cancel and a save keeps the draft for the session.
  useEffect(() => {
    if (editable) keepDraft(profile.id, dirty ? draft : null);
  }, [draft, dirty, editable, profile.id]);

  const change = (patch: Partial<PageLayoutDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const cancel = () => {
    keepDraft(profile.id, null);
    onClose();
  };

  const saveBody = async (version: number, layout: PageLayoutDraft) => {
    setFailure(null);
    try {
      const record = await saveBrand.mutateAsync({ version, body: { pageLayout: layout } });
      return record;
    } catch (refusal) {
      const reason = refusal instanceof ApiError ? apiErrorReason(refusal) : null;
      if (reason === 'PAGE_LAYOUT_OFF') onClose();
      else setFailure(reason === 'VERSION_MISMATCH' ? 'conflict' : 'failed');
      return null;
    }
  };

  const save = async (version = brand.version) => {
    const record = await saveBody(version, draft);
    if (!record) return;
    trackPageLayout('brand_page_layout_saved', savedEventProps(saved, draft, !brand.pageLayoutCustomised));
    keepDraft(profile.id, null);
    markPageLayoutSaved();
    showToast(t('hosted.pageLayout.saved'), { tone: 'info' });
    onClose();
  };

  const keepMine = async () => {
    const fresh = await brandQuery.refetch();
    await save(fresh.data?.version ?? brand.version);
  };
  const showSaved = async () => {
    const fresh = await brandQuery.refetch();
    setDraft(fresh.data ? shownLayoutOf(fresh.data) : saved);
    keepDraft(profile.id, null);
    setFailure(null);
  };

  const reset = async () => {
    const before = saved;
    setFailure(null);
    try {
      const record = await saveBrand.mutateAsync({ version: brand.version, body: { pageLayout: null } });
      trackPageLayout('brand_page_layout_reset');
      keepDraft(profile.id, null);
      setDraft(shownLayoutOf(record));
      showToast(t('hosted.pageLayout.resetDone'), {
        tone: 'info',
        action: {
          label: t('hosted.pageLayout.undo'),
          onAction: () => void saveBrand.mutateAsync({ version: record.version, body: { pageLayout: before } }).catch(() => undefined),
        },
      });
    } catch {
      setFailure('failed');
    }
  };

  const footer = editable ? (
    <>
      <div className="drawer-footer-left">
        {brand.pageLayoutCustomised && (
          <Button type="button" variant="secondary" onClick={() => void reset()} disabled={saveBrand.isPending}>
            {t('hosted.pageLayout.reset')}
          </Button>
        )}
      </div>
      <div className="drawer-footer-right">
        <Button type="button" variant="secondary" onClick={cancel}>
          {t('hosted.pageLayout.cancel')}
        </Button>
        <Button type="button" disabled={!dirty} aria-disabled={saveBrand.isPending || undefined} onClick={() => void (saveBrand.isPending ? null : save())}>
          {t('hosted.pageLayout.save')}
        </Button>
      </div>
    </>
  ) : undefined;

  return (
    <Drawer title={t('hosted.pageLayout.title')} size="wide" onClose={onClose} closeLabel={t('common.close')} footer={footer}>
      <div className="hp-pl" data-testid="page-layout-drawer">
        <div className="hp-pl-preview">
          <LetterheadPreview profileId={profile.id} choice={look} imagesKey={imagesKey} pageLayout={draft} onPageCount={setPages} />
          {pages !== null && pages > 1 && (
            <span className="hp-pl-pages" data-testid="page-count-chip">
              {tp('hosted.pageLayout.pages', pages)}
            </span>
          )}
        </div>
        <div className="hp-pl-controls">
          {failure === 'conflict' && (
            <div className="hp-banner hp-banner-warning hp-pl-conflict" role="alert" data-testid="page-layout-conflict">
              <span>{t('hosted.pageLayout.conflict')}</span>
              <span className="hp-pl-banner-actions">
                <Button type="button" variant="secondary" onClick={() => void keepMine()}>
                  {t('hosted.pageLayout.keepMine')}
                </Button>
                <Button type="button" variant="secondary" onClick={() => void showSaved()}>
                  {t('hosted.pageLayout.showSaved')}
                </Button>
              </span>
            </div>
          )}
          {failure === 'failed' && (
            <div className="hp-banner hp-banner-error" role="alert">
              <ErrorIcon className="hp-banner-icon" />
              <span>{t('hosted.pageLayout.saveFailed')}</span>
            </div>
          )}
          {editable ? <Controls draft={draft} bounds={bounds} onChange={change} /> : <ReadOnlyValues layout={saved} summary={summary} />}
          {!editable && (
            <p className="hp-readonly" role="note">
              {t('hosted.pageLayout.readOnly')}
            </p>
          )}
        </div>
      </div>
    </Drawer>
  );
}

function ReadOnlyValues({ layout, summary }: { layout: PageLayoutDraft; summary: (layout: PageLayoutDraft) => string }) {
  const t = useT();
  const rows: Array<[string, string]> = [
    [t('hosted.pageLayout.pageSize'), t(layout.pageSize === 'A4' ? 'hosted.pageLayout.a4' : 'hosted.pageLayout.letter')],
    ...MARGIN_FIELDS.map((field): [string, string] => [t(`hosted.pageLayout.${MARGIN_SIDE[field]}`), `${showNumber(layout[field])} ${t('hosted.pageLayout.cm')}`]),
    [t('hosted.pageLayout.bodyFont'), FAMILY_NAME[layout.bodyFont]],
    [t('hosted.pageLayout.headingFont'), FAMILY_NAME[layout.headingFont]],
    [t('hosted.pageLayout.textSize'), `${showNumber(layout.baseFontSize)} ${t('hosted.pageLayout.pt')}`],
    [t('hosted.pageLayout.lineSpacing'), showNumber(layout.lineHeight)],
    [t('hosted.pageLayout.headingSize'), t(`hosted.pageLayout.scale.${layout.headingScale}`)],
  ];
  return (
    <dl className="hp-pl-values" aria-label={summary(layout)}>
      {rows.map(([label, value]) => (
        <div key={label} className="hp-pl-value">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Controls({ draft, bounds, onChange }: { draft: PageLayoutDraft; bounds: BusinessBrand['pageLayoutBounds']; onChange: (patch: Partial<PageLayoutDraft>) => void }) {
  const t = useT();
  const direction = useDirection();
  const ids = useId();
  return (
    <>
      <span id={`${ids}-size`} className="hp-setup-label">
        {t('hosted.pageLayout.pageSize')}
      </span>
      <SegmentedControl labelledBy={`${ids}-size`} value={draft.pageSize} options={PAGE_SIZES.map((value) => ({ value, label: t(value === 'A4' ? 'hosted.pageLayout.a4' : 'hosted.pageLayout.letter') }))} onChange={(pageSize) => onChange({ pageSize })} />

      <span className="hp-setup-label">{t('hosted.pageLayout.margins')}</span>
      <div className="hp-pl-diagram" dir="ltr">
        {MARGIN_FIELDS.map((field) => (
          <div key={field} className={`hp-pl-side hp-pl-${MARGIN_SIDE[field]}`} dir={direction}>
            <NumberBox field={field} value={draft[field]} bounds={bounds} label={t(MARGIN_A11Y[field])} caption={t(`hosted.pageLayout.${MARGIN_SIDE[field]}`)} unit={t('hosted.pageLayout.cm')} rangeKey="hosted.pageLayout.rangeCm" onCommit={(value) => onChange({ [field]: value })} />
          </div>
        ))}
        <div className="hp-pl-page" aria-hidden="true" />
      </div>

      <FontPicker label={t('hosted.pageLayout.bodyFont')} value={draft.bodyFont} onChange={(bodyFont) => onChange({ bodyFont })} />
      <FontPicker label={t('hosted.pageLayout.headingFont')} value={draft.headingFont} onChange={(headingFont) => onChange({ headingFont })} />

      <div className="hp-pl-pair">
        <NumberBox field="baseFontSize" value={draft.baseFontSize} bounds={bounds} label={t('hosted.pageLayout.textSize')} caption={t('hosted.pageLayout.textSize')} unit={t('hosted.pageLayout.pt')} rangeKey="hosted.pageLayout.range" onCommit={(baseFontSize) => onChange({ baseFontSize })} />
        <NumberBox field="lineHeight" value={draft.lineHeight} bounds={bounds} label={t('hosted.pageLayout.lineSpacing')} caption={t('hosted.pageLayout.lineSpacing')} rangeKey="hosted.pageLayout.range" onCommit={(lineHeight) => onChange({ lineHeight })} />
      </div>

      <span id={`${ids}-scale`} className="hp-setup-label">
        {t('hosted.pageLayout.headingSize')}
      </span>
      <SegmentedControl labelledBy={`${ids}-scale`} value={draft.headingScale} options={HEADING_SCALES.map((value) => ({ value, label: t(`hosted.pageLayout.scale.${value}`) }))} onChange={(headingScale) => onChange({ headingScale })} />
    </>
  );
}

/** A number that commits on blur or Enter, steps with the arrows, and says its range under itself when a typed value was held to it. */
function NumberBox({ field, value, bounds, label, caption, unit, rangeKey, onCommit }: { field: NumberField; value: number; bounds: BusinessBrand['pageLayoutBounds']; label: string; caption: string; unit?: string; rangeKey: string; onCommit: (value: number) => void }) {
  const t = useT();
  const id = useId();
  const [text, setText] = useState(showNumber(value));
  const [outOfRange, setOutOfRange] = useState(false);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(showNumber(value));
  }
  const bound = bounds[field];

  const commit = (typed: string) => {
    const result = commitNumber(bounds, field, typed, value);
    setText(showNumber(result.value));
    setOutOfRange(result.outOfRange);
    if (result.value !== value) onCommit(result.value);
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit(text);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      commit(String(roundToStep(value + (event.key === 'ArrowUp' ? bound.step : -bound.step), bound.step)));
    }
  };
  return (
    <div className="hp-pl-number">
      <label htmlFor={id} className="hp-pl-caption">
        {caption}
      </label>
      <span className="hp-pl-input">
        <input id={id} className="input" type="text" inputMode="decimal" dir="ltr" aria-label={label} aria-invalid={outOfRange || undefined} aria-describedby={outOfRange ? `${id}-range` : undefined} value={text} onChange={(event) => setText(event.target.value)} onBlur={() => commit(text)} onKeyDown={onKey} />
        {unit && <span className="hp-pl-unit">{unit}</span>}
      </span>
      {outOfRange && (
        <p id={`${id}-range`} className="input-error-message" role="status">
          {t(rangeKey, { min: showNumber(bound.min), max: showNumber(bound.max) })}
        </p>
      )}
    </div>
  );
}

function FontPicker({ label, value, onChange }: { label: string; value: Family; onChange: (family: Family) => void }) {
  const t = useT();
  const id = useId();
  return (
    <>
      <span id={id} className="hp-setup-label">
        {label}
      </span>
      <div className="hp-pl-fonts" role="radiogroup" aria-labelledby={id}>
        {FAMILIES.map((family) => (
          <button key={family} type="button" role="radio" aria-checked={value === family} className="hp-pl-font press" style={{ fontFamily: FACE[family] }} onClick={() => onChange(family)}>
            <span className="hp-pl-font-name">{FAMILY_NAME[family]}</span>
            <span className="hp-pl-font-sample">{t('hosted.pageLayout.fontSample')}</span>
          </button>
        ))}
      </div>
    </>
  );
}
