import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { EntityTypeahead, type TypeaheadOption } from '../../../components/ui/EntityTypeahead';
import { useLanguage } from '../../../lib/i18n/core';
import { trackCategoryCreated, type CategoryCreatedPlace } from '../../analytics/portalAnalytics';
import { ApiError, apiErrorReason, type CreateExpenseCategoryRequest, type ExpenseCategory } from '../../api/client';
import { useAttemptKey } from '../../data/attemptKey';
import { useCreateExpenseCategory, useExpenseCategories } from '../../data/expenseQueries';
import { useMeOrNull } from '../../session/me';
import { exactCategory, filterCategories, groupCategories, normalizeName } from './categoryMatch';
import { GroupIcon } from './GroupIcon';

/**
 * MUT-2138 (epic MUT-1402): the category field of every portal form: the profile's categories under their group
 * headers (the server's `group` and `icon`), search in any of the three languages, and New category inside the list
 * (a name, Under, Add) without leaving the form. Replaces the native select while CATEGORY_SETUP is on.
 *
 * A name that exists in any language selects the existing one (no New row; a 409 `existingId` lands there too).
 * `canCreate` is false for anyone who may not write expenses; then there is no New row.
 */
export interface CategoryPickerProps {
  profileId: string;
  /** The chosen category's id, or ''. */
  value: string;
  onChange: (categoryId: string) => void;
  /** Where New category is used, for the `category_created` event. */
  place: CategoryCreatedPlace;
  canCreate?: boolean;
  disabled?: boolean;
  /** The input's id, so the form's `<label htmlFor>` names it. */
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
  invalid?: boolean;
  /** Emptying the box and leaving it clears the choice (an optional field). */
  clearable?: boolean;
  onBlur?: () => void;
}

const NEW_ID = 'new-category';
const NAME_MAX = 60;
const OTHER = 'other';

type Failure = 'empty' | 'taken' | 'failed';

/** Whether this session's CATEGORY_SETUP is on (`category_setup` in /v1/me features); off in the signed-out local portal. */
export function useCategorySetup(): boolean {
  return useMeOrNull()?.user.features.includes('category_setup') === true;
}

export function CategoryPicker({ profileId, value, onChange, place, canCreate = true, disabled, id, ariaLabel, placeholder, invalid, clearable, onBlur }: CategoryPickerProps) {
  const { t } = useLanguage();
  const query = useExpenseCategories(profileId);
  const create = useCreateExpenseCategory(profileId);
  const attempt = useAttemptKey();
  const live = useMemo(() => (query.data ?? []).filter((c) => !c.archived || c.id === value), [query.data, value]);
  const selected = live.find((c) => c.id === value);
  // The category made a moment ago, until the refetched list carries it.
  const [made, setMade] = useState<{ id: string; name: string } | null>(null);
  const selectedName = selected?.name ?? (made && made.id === value ? made.name : '');
  // What the person typed since focusing; null shows the chosen name and the whole list.
  const [typed, setTyped] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<{ name: string; group: string; failure: Failure | null } | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);

  const search = typed ?? '';
  const sections = useMemo(() => groupCategories(filterCategories(live, search)), [live, search]);
  const matchedByOther = (c: ExpenseCategory) => {
    const q = normalizeName(search);
    return q && !normalizeName(c.name).includes(q) ? c.otherNames.find((n) => normalizeName(n).includes(q)) : undefined;
  };

  const options = useMemo(() => {
    const rows: TypeaheadOption<ExpenseCategory>[] = sections.flatMap((section) =>
      section.items.map((c) => {
        const other = matchedByOther(c);
        return { id: c.id, label: c.name, isNew: false, item: c, ...(other ? { secondary: other } : {}), group: { key: section.key, label: section.name, icon: <GroupIcon name={section.icon} /> } };
      }),
    );
    if (canCreate && !exactCategory(live, search)) {
      const name = search.trim();
      rows.push({ id: NEW_ID, label: name ? t('hosted.categories.picker.newNamed', { name }) : t('hosted.categories.new'), isNew: true, keepOpen: true });
    }
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, canCreate, live, search, t]);

  const autoHighlight = (opts: TypeaheadOption<ExpenseCategory>[], text: string) => {
    const q = normalizeName(text);
    if (!q) return -1;
    const prefix = opts.findIndex((o) => !o.isNew && o.item && [o.item.name, ...o.item.otherNames].some((n) => normalizeName(n).startsWith(q)));
    if (prefix >= 0) return prefix;
    const first = opts.findIndex((o) => !o.isNew);
    return first >= 0 ? first : opts.findIndex((o) => o.isNew);
  };

  const choose = (categoryId: string) => {
    onChange(categoryId);
    setTyped(null);
  };

  const select = (option: TypeaheadOption<ExpenseCategory>) => {
    if (option.id === NEW_ID) {
      setDraft({ name: search.trim(), group: OTHER, failure: null });
      return;
    }
    choose(option.id);
  };

  const add = async (close: () => void) => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) return setDraft({ ...draft, failure: 'empty' });
    // The name exists in any language: that one is the answer, not an error.
    const existing = exactCategory(live, name);
    if (existing) {
      choose(existing.id);
      setDraft(null);
      return close();
    }
    const body: CreateExpenseCategoryRequest = { name, groupKey: draft.group as CreateExpenseCategoryRequest['groupKey'] };
    setDraft({ ...draft, failure: null });
    try {
      const created = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      setMade({ id: created.id, name: created.name });
      trackCategoryCreated(place, created.group.key);
      choose(created.id);
      setDraft(null);
      close();
    } catch (error) {
      const existingId = error instanceof ApiError && apiErrorReason(error) === 'CATEGORY_NAME_TAKEN' ? (error.details as { existingId?: unknown } | null)?.existingId : undefined;
      // An archived twin isn't in the list: it can't be picked here (restoring it is Categories' job).
      if (typeof existingId === 'string' && live.some((c) => c.id === existingId)) {
        choose(existingId);
        setDraft(null);
        return close();
      }
      setDraft((d) => (d ? { ...d, failure: error instanceof ApiError && error.status === 409 ? 'taken' : 'failed' } : d));
    }
  };

  const panel = draft
    ? ({ close }: { close: () => void }) => {
        const cancel = () => {
          setDraft(null);
          close();
        };
        const keys = (e: KeyboardEvent) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void add(close);
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            cancel();
          }
        };
        const groups = groupCategories(live);
        return (
          <div className="entity-typeahead-panel" onKeyDown={keys}>
            <input
              className="input"
              dir="auto"
              autoFocus
              maxLength={NAME_MAX}
              autoComplete="off"
              aria-label={t('hosted.categories.name')}
              aria-invalid={draft.failure === 'empty' || draft.failure === 'taken' || undefined}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value, failure: null })}
            />
            {groups.length > 0 && (
              <div className="entity-typeahead-panel-chips" role="group" aria-label={t('hosted.categories.picker.under')}>
                {groups.map((g) => (
                  <button key={g.key} type="button" className="hp-bill-term press" aria-pressed={draft.group === g.key} onClick={() => setDraft({ ...draft, group: g.key })}>
                    {g.name}
                  </button>
                ))}
              </div>
            )}
            {draft.failure && (
              <p className="form-error" role="alert">
                {t(draft.failure === 'empty' ? 'hosted.categories.errors.empty' : draft.failure === 'taken' ? 'hosted.categories.errors.taken' : 'hosted.categories.errors.failed')}
              </p>
            )}
            <div className="entity-typeahead-panel-actions">
              <Button type="button" variant="secondary" onClick={cancel}>
                {t('common.cancel')}
              </Button>
              <Button type="button" disabled={create.isPending} onClick={() => void add(close)}>
                {t('hosted.categories.picker.add')}
              </Button>
            </div>
          </div>
        );
      }
    : undefined;

  return (
    <EntityTypeahead<ExpenseCategory>
      options={options}
      inputValue={typed ?? selectedName}
      onInputChange={setTyped}
      onSelect={select}
      onFocus={() => {
        clearTimeout(settle.current);
        setFocused(true);
      }}
      onBlur={() => {
        setFocused(false);
        if (clearable && value && typed !== null && typed.trim() === '') onChange('');
        onBlur?.();
        // After a click on a row has landed: the box shows the chosen name again.
        settle.current = setTimeout(() => setTyped(null), 250);
      }}
      autoHighlight={autoHighlight}
      placeholder={placeholder ?? (focused && canCreate ? t('hosted.categories.picker.search') : t('hosted.expenses.drawer.categoryPlaceholder'))}
      disabled={disabled}
      id={id}
      ariaLabel={ariaLabel}
      panel={panel}
      invalid={invalid}
    />
  );
}
