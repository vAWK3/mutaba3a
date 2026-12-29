import { Input } from '../../components/ui/Input';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { useT } from '../../lib/i18n/core';
import { TAX_NAME_MAX, TAX_RATE_MAX_LENGTH, type OwnTaxDraft, type OwnTaxField } from '../data/ownTax';

/**
 * MUT-2420 (wireframe 2): the tax of a business whose country sets none. Neither answer is chosen for the person, no rate
 * is suggested and no number is checked.
 */
export interface OwnTaxFieldsProps {
  id: string;
  draft: OwnTaxDraft;
  onChange: (patch: Partial<OwnTaxDraft>) => void;
  pricesIncludeTax: boolean;
  onPricesIncludeTax: (value: boolean) => void;
  /** The fields to mark. */
  problems: ReadonlySet<OwnTaxField>;
}

export function OwnTaxFields({ id, draft, onChange, pricesIncludeTax, onPricesIncludeTax, problems }: OwnTaxFieldsProps) {
  const t = useT();
  return (
    <section className="hp-own-tax" aria-labelledby={`${id}-tax-label`} data-testid="own-tax">
      <span id={`${id}-tax-label`} className="hp-setup-label">
        {t('hosted.ownTax.title')}
      </span>
      <SegmentedControl<'none' | 'add' | ''>
        labelledBy={`${id}-tax-label`}
        value={draft.charges === null ? '' : draft.charges ? 'add' : 'none'}
        options={[
          { value: 'none', label: t('hosted.ownTax.none') },
          { value: 'add', label: t('hosted.ownTax.add') },
        ]}
        onChange={(value) => onChange({ charges: value === 'add' })}
      />
      {problems.has('charges') && (
        <p className="input-error-message" role="alert">
          {t('hosted.ownTax.errors.choose')}
        </p>
      )}
      {draft.charges && (
        <>
          <div className="hp-setup-pair">
            <Input id={`${id}-tax-name`} label={t('hosted.ownTax.name')} value={draft.name} dir="auto" autoComplete="off" maxLength={TAX_NAME_MAX} required onChange={(event) => onChange({ name: event.target.value })} error={problems.has('name') ? t('hosted.ownTax.errors.name') : undefined} />
            <Input id={`${id}-tax-rate`} label={t('hosted.ownTax.rate')} value={draft.rate} dir="ltr" inputMode="decimal" autoComplete="off" maxLength={TAX_RATE_MAX_LENGTH} required onChange={(event) => onChange({ rate: event.target.value })} error={problems.has('rate') ? t('hosted.ownTax.errors.rate') : undefined} />
          </div>
          <label className="hp-issue-switch">
            <input type="checkbox" checked={pricesIncludeTax} onChange={(event) => onPricesIncludeTax(event.target.checked)} />
            {t('hosted.ownTax.included')}
          </label>
        </>
      )}
    </section>
  );
}
