import { useEffect, useMemo, useRef, useState } from 'react';
import { EntityTypeahead, type TypeaheadOption } from '../../components/ui/EntityTypeahead';
import { useVendorSuggestions, type VendorContext } from '../data/expenseQueries';
import { useLanguage } from '../../lib/i18n/core';
import { formatDecimal } from '../format/DecimalAmount';
import { modeOfRanking, type SuggestionMode } from '../analytics/vendorSuggestions';
import type { VendorSuggestion } from '../api/client';

/**
 * The hosted expense drawer's vendor field (MUT-254, ADR-183). Free text: whatever is typed is the vendor, and the
 * server links it to the profile's saved vendor on save (exact match only, decision V1). This only suggests: the
 * profile's vendors whose name or alias matches what was typed (GET /v1/vendors, fuzzy), the most recently used when
 * the box is empty. Picking one fills its name and tells the drawer (`onPick`), which prefills the vendor's last
 * category when none is chosen yet. Not the local app's VendorTypeahead, which is Dexie-backed.
 */
export interface VendorPickerProps {
  profileId: string;
  value: string;
  onChange: (vendor: string) => void;
  /** `rank` is the row's 1-based position; `typed` is whether text was typed before the pick (MUT-1031). */
  onPick?: (vendor: VendorSuggestion, info: { rank: number; typed: boolean }) => void;
  /** MUT-1031: a new expense's date and amount, so an empty box lists the vendors ranked for it, with their usual amounts. */
  context?: VendorContext;
  /** MUT-1031: the profile's categories, to name a vendor's category on its row (with `context`). */
  categories?: ReadonlyArray<{ id: string; name: string }>;
  /** MUT-1031: the list opened with nothing typed, with this many rows (once per opening of the box). */
  onListShown?: (count: number, mode: SuggestionMode) => void;
  onBlur?: () => void;
  placeholder?: string;
  disabled?: boolean;
  /** The input's id, so the drawer's `<label htmlFor>` names it. */
  id?: string;
}

const TYPED_OPTION_ID = 'typed';
const DEBOUNCE_MS = 200;

export function VendorPicker({ profileId, value, onChange, onPick, context, categories, onListShown, onBlur, placeholder, disabled, id }: VendorPickerProps) {
  const { t, language } = useLanguage();
  const [query, setQuery] = useState(value.trim());
  useEffect(() => {
    const timer = setTimeout(() => setQuery(value.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  const { data } = useVendorSuggestions(profileId, query, context);
  const suggestions = data?.items;
  // The server's own exact match ("Super Deal Ltd" saves as Super Deal), trusted only for the text it was asked about.
  const current = data?.q === value.trim();

  const categoryLine = (s: VendorSuggestion) => {
    const name = context && !value.trim() && s.suggestedCategoryId ? categories?.find((c) => c.id === s.suggestedCategoryId)?.name : undefined;
    return name ? { secondary: name } : {};
  };

  const options: TypeaheadOption<VendorSuggestion>[] = useMemo(() => {
    const typed = value.trim();
    const results: TypeaheadOption<VendorSuggestion>[] = (suggestions ?? []).map((s) => ({
      id: s.id,
      label: s.name,
      isNew: false,
      item: s,
      ...(s.matchedName !== s.name ? { secondary: t('hosted.expenses.drawer.vendorAlias', { name: s.matchedName }) } : categoryLine(s)),
      ...(context && !typed && s.usualAmount ? { trailing: formatDecimal(s.usualAmount.amount, s.usualAmount.currency, language) } : {}),
    }));
    // The typed text is a vendor of its own unless it saves as a suggestion (the server says `exact`: "Super Deal
    // Ltd" is Super Deal, "احمد" is أحمد); while the answer is for older text, a plain spelling match stands in.
    const spelled = (suggestions ?? []).some((s) => (current ? s.exact : [s.name, s.matchedName].some((n) => n.toLowerCase() === typed.toLowerCase())));
    if (typed && !spelled) results.push({ id: TYPED_OPTION_ID, label: typed, isNew: true });
    return results;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestions, current, value, t, context, categories, language]);

  // Enter keeps what was typed (or the suggestion the server would match it to), never a suggestion that merely
  // starts with it: "Super" stays Super unless Super Deal is picked.
  const autoHighlight = (opts: TypeaheadOption<VendorSuggestion>[], typed: string) => {
    const lower = typed.trim().toLowerCase();
    const exact = opts.findIndex((o) => !o.isNew && o.item && (current ? o.item.exact : [o.item.name, o.item.matchedName].some((n) => n.toLowerCase() === lower)));
    return exact >= 0 ? exact : opts.findIndex((o) => o.isNew);
  };

  function select(option: TypeaheadOption<VendorSuggestion>) {
    const typed = value.trim() !== '';
    onChange(option.label);
    if (option.item) onPick?.(option.item, { rank: options.findIndex((o) => o.id === option.id) + 1, typed });
  }

  // MUT-1031: the list a person sees on focusing an empty box, counted once per opening of the drawer's box.
  const [listOpened, setListOpened] = useState(false);
  const reported = useRef(false);
  const emptyListReady = listOpened && value.trim() === '' && data?.q === '' && (suggestions?.length ?? 0) > 0;
  useEffect(() => {
    if (!emptyListReady || reported.current || !onListShown) return;
    reported.current = true;
    onListShown(suggestions?.length ?? 0, modeOfRanking(data?.ranking));
  }, [emptyListReady, suggestions, data?.ranking, onListShown]);

  return (
    <EntityTypeahead<VendorSuggestion>
      options={options}
      inputValue={value}
      onInputChange={onChange}
      onSelect={select}
      onFocus={() => setListOpened(true)}
      onBlur={onBlur}
      autoHighlight={autoHighlight}
      placeholder={placeholder}
      disabled={disabled}
      createLabel={t('hosted.expenses.drawer.vendorNew')}
      id={id}
    />
  );
}
