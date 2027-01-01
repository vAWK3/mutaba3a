import { useEffect, useId, useMemo, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason, type Currency } from '../../api/client';
import { trackPriceList } from '../../analytics/priceListAnalytics';
import { useIssuedDocuments } from '../../data/issuedQueries';
import { validPrice } from '../../data/documentCurrency';
import { groupItems, itemName, lineFromItem, recentLinesOf, type DocLanguage, type RecentLine, type SavedItem } from '../../data/priceList';
import { useSavedItemMutations, useSavedItems } from '../../data/savedItemQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { useToast } from '../Toast';
import '../../pages/price-list/priceList.css';

export interface PickedLine {
  description: string;
  kind: 'GOODS' | 'SERVICE';
  unitPrice: string;
  pricesIncludeVat?: boolean;
  vatExempt?: boolean;
}

interface Option {
  key: string;
  label: string;
  chip?: string;
  chipNeutral?: boolean;
  /** MUT-1955: an item in another currency than the document's (the second list). */
  other?: boolean;
  pick: () => PickedLine;
  from: 'suggest' | 'list' | 'recent';
}

/**
 * MUT-2217 (epic MUT-2005, W2 A + C): a line's description as a combobox over the price list. Typing searches the items'
 * names in all three languages; the list shows the items in the document's currency, then Other currencies under their
 * own heading (MUT-1955 Q5: picking one copies its number unchanged, never converted; a chip shows its own currency), then the lines typed three times
 * or more in your documents. Arrows and Enter pick, Escape closes. Under a typed line, Add to price list saves it
 * (a same-named item at the same price is offered, not duplicated). Absent while SAVED_ITEMS is off: a plain field.
 */
export function LineDescription({
  profileId,
  on,
  id,
  label,
  value,
  error,
  maxLength,
  currency,
  language,
  pricesIncludeVat,
  linePrice,
  lineKind,
  lineIncludesVat,
  lineExempt,
  canSave,
  onChange,
  onPick,
}: {
  profileId: string;
  on: boolean;
  id: string;
  label: string;
  value: string;
  error: string | undefined;
  maxLength: number;
  currency: Currency;
  language: DocLanguage;
  pricesIncludeVat: boolean;
  linePrice: string;
  lineKind: 'GOODS' | 'SERVICE';
  lineIncludesVat: boolean;
  lineExempt: boolean;
  canSave: boolean;
  onChange: (value: string) => void;
  onPick: (line: PickedLine) => void;
}) {
  const { t, language: portalLanguage } = useLanguage();
  const toast = useToast();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [typed, setTyped] = useState(value);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setTyped(value), 200);
    return () => window.clearTimeout(timer);
  }, [value]);
  const items = useSavedItems(profileId, { q: typed, enabled: on && open });
  const recent = useIssuedDocuments(profileId, {}, on && open);
  const mutations = useSavedItemMutations(profileId);
  const options = useMemo<Option[]>(() => {
    const all = items.data?.items ?? [];
    const groups = groupItems(all, currency);
    const money = (item: SavedItem) => formatDecimal(item.unitPrice, item.currency as Currency, portalLanguage);
    const asOption = (item: SavedItem, other: boolean): Option => {
      const { name, missing } = itemName(item, language);
      return {
        key: item.id,
        label: name,
        ...(other ? { chip: money(item), other: true } : missing ? { chip: t('hosted.priceList.noName', { language: t(`hosted.priceList.lang.${missing}`) }), chipNeutral: true } : {}),
        pick: () => lineFromItem(item, language, pricesIncludeVat),
        from: value.trim() ? 'suggest' : 'list',
      };
    };
    const needle = value.trim().toLocaleLowerCase();
    const recents: RecentLine[] = recentLinesOf(recent.data?.items ?? [], all).filter((r) => r.currency === currency && (!needle || r.description.toLocaleLowerCase().includes(needle)));
    return [
      ...groups.sameCurrency.map((i) => asOption(i, false)),
      ...groups.otherCurrencies.map((i) => asOption(i, true)),
      ...recents.slice(0, 4).map<Option>((r) => ({
        key: `recent:${r.description}:${r.unitPrice}`,
        label: r.description,
        chip: formatDecimal(r.unitPrice, currency, portalLanguage),
        pick: () => ({ description: r.description, kind: r.kind, unitPrice: r.unitPrice, ...(r.pricesIncludeVat !== pricesIncludeVat ? { pricesIncludeVat: r.pricesIncludeVat } : {}), ...(r.vatExempt ? { vatExempt: true } : {}) }),
        from: 'recent',
      })),
    ];
  }, [items.data, recent.data, currency, language, portalLanguage, pricesIncludeVat, value, t]);
  const firstOther = options.findIndex((o) => o.other);
  const shown = on && open && options.length > 0;
  const pick = (option: Option) => {
    onPick(option.pick());
    trackPriceList('saved_item_picked', { from: option.from });
    setOpen(false);
  };
  const priceOk = validPrice(linePrice, currency);
  const saveKey = `${value.trim()}|${linePrice}`;
  const canAdd = on && canSave && value.trim().length > 0 && priceOk && saved !== saveKey;
  const addToList = () =>
    mutations.create.mutate(
      { fromLine: { description: value.trim(), language, kind: lineKind, unitPrice: linePrice.trim(), currency, pricesIncludeVat: lineIncludesVat, vatExempt: lineExempt } },
      {
        onSuccess: () => {
          setSaved(saveKey);
          trackPriceList('saved_item_created', { source: 'save_line' });
          toast(t('hosted.priceList.savedToast'));
        },
        onError: (e) => {
          if (e instanceof ApiError && apiErrorReason(e) === 'SAVED_ITEM_EXISTS') {
            setSaved(saveKey);
            toast(t('hosted.priceList.exists'));
          } else toast(t('hosted.priceList.failed'));
        },
      },
    );
  return (
    <div className="hp-line-desc">
      <Input
        label={label}
        id={id}
        value={value}
        dir="auto"
        maxLength={maxLength}
        autoComplete="off"
        role={on ? 'combobox' : undefined}
        aria-expanded={on ? shown : undefined}
        aria-controls={on ? listId : undefined}
        aria-autocomplete={on ? 'list' : undefined}
        aria-activedescendant={shown ? `${listId}-${active}` : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (!shown) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((active + 1) % options.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((active - 1 + options.length) % options.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const option = options[active];
            if (option) pick(option);
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            setOpen(false);
          }
        }}
        error={error}
      />
      {shown && (
        <ul className="hp-line-desc-list" role="listbox" id={listId} aria-label={t('hosted.priceList.title')} data-testid="line-picker">
          {options.map((option, i) => [
            i === firstOther && (
              <li key="other-heading" role="presentation" className="hp-line-desc-heading" data-testid="line-picker-other-heading">
                {t('hosted.priceList.otherCurrencies')}
              </li>
            ),
            <li key={option.key} id={`${listId}-${i}`} role="option" aria-selected={i === active} className="hp-line-desc-option" data-testid="line-picker-option" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(option)}>
              <span dir="auto">{option.label}</span>
              {option.chip && <bdi className={`hp-line-desc-chip${option.chipNeutral ? ' hp-line-desc-chip-neutral' : ''}`}>{option.chip}</bdi>}
            </li>,
          ])}
        </ul>
      )}
      {canAdd && (
        <Button type="button" variant="ghost" size="sm" isLoading={mutations.create.isPending} onClick={addToList} data-testid="line-add-to-list">
          {t('hosted.priceList.saveLine')}
        </Button>
      )}
    </div>
  );
}
