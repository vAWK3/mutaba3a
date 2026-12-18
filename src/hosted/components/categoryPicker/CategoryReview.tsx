import { useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { ErrorIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { api, type ExpenseCategory } from '../../api/client';
import { useAttemptKey } from '../../data/attemptKey';
import { useCategoryOffers, useExpenseCategories, useReviewCategories } from '../../data/expenseQueries';
import { exactCategory, normalizeName } from './categoryMatch';
import { EMPTY_REVIEW, removable, reviewCounts, reviewPayload, reviewReducer, type CategoryOffers, type ReviewState, type TemplateKey } from './categoryReviewState';
import { GroupIcon } from './GroupIcon';

/**
 * MUT-2139 (epic MUT-1402, pick A): "Your categories", one step shared by business signup and the Get started drawer.
 * Start from (four templates), the profile's categories under their group headers with ✕ (struck, Undo in place) and
 * + Add per group, Skip and Next. Nothing is written until Next, which is one review call; Skip writes only the stamp.
 */
export interface CategoryReviewProps {
  profileId: string;
  entry: 'signup' | 'get_started';
  /** The review was written (Next or Skip): the host moves on. */
  onFinished: () => void;
}

type Row =
  | { kind: 'live'; id: string; name: string; presetKey: string | null; removable: boolean }
  | { kind: 'added'; id: string; name: string; presetKey: string }
  | { kind: 'custom'; id: string; name: string };

interface Section {
  key: string;
  name: string;
  icon: string;
  order: number;
  rows: Row[];
}

function sectionsOf(live: readonly ExpenseCategory[], offers: CategoryOffers, state: ReviewState): Section[] {
  const sections = new Map<string, Section>();
  const at = (key: string, name: string, icon: string, order: number) => {
    const found = sections.get(key) ?? { key, name, icon, order, rows: [] };
    sections.set(key, found);
    return found;
  };
  for (const c of live) at(c.group.key, c.group.name, c.icon, c.group.order).rows.push({ kind: 'live', id: c.id, name: c.name, presetKey: c.presetKey, removable: removable(c) });
  const template = offers.templates.find((t) => t.key === state.template);
  const entries = [...(template?.add ?? []), ...(template?.restore ?? [])];
  for (const a of state.added) {
    const entry = entries.find((e) => e.presetKey === a.presetKey);
    if (!entry) continue;
    const group = offers.groups.find((g) => g.key === entry.group.key);
    at(entry.group.key, entry.group.name, group?.icon ?? 'tag', entry.group.order).rows.push({ kind: 'added', id: `added-${a.presetKey}`, name: entry.name, presetKey: a.presetKey });
  }
  for (const c of state.custom) {
    const group = offers.groups.find((g) => g.key === c.groupKey);
    if (group) at(group.key, group.name, group.icon, group.order).rows.push({ kind: 'custom', id: `custom-${c.name}`, name: c.name });
  }
  return [...sections.values()].sort((a, b) => a.order - b.order);
}

export function CategoryReview({ profileId, entry, onFinished }: CategoryReviewProps) {
  const { t } = useLanguage();
  const offersQuery = useCategoryOffers(profileId);
  const categories = useExpenseCategories(profileId);
  const review = useReviewCategories(profileId);
  const attempt = useAttemptKey();
  const [state, dispatch] = useReducer(reviewReducer, EMPTY_REVIEW);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const offers = offersQuery.data;
  const live = useMemo(() => (categories.data ?? []).filter((c) => !c.archived), [categories.data]);

  // The first template (General) is the starting plan; nothing is written for it until Next.
  useEffect(() => {
    if (offers && state.template === null) dispatch({ type: 'template', offers, key: offers.templates[0]?.key ?? 'general' });
  }, [offers, state.template]);

  const shown = useRef(false);
  useEffect(() => {
    if (shown.current || !offers) return;
    shown.current = true;
    void trackPortal('categories_review_shown', { entry });
  }, [offers, entry]);

  if (offersQuery.isError || categories.isError) {
    return (
      <div className="hp-banner hp-banner-error" role="alert">
        <ErrorIcon className="hp-banner-icon" />
        <span>{t('hosted.categories.errors.failed')}</span>
      </div>
    );
  }
  if (!offers || !categories.data) return <p role="status" className="hp-option-sub">{t('common.loading')}</p>;

  const sections = sectionsOf(live, offers, state);
  const knownNames = [...live, ...state.added.map((a) => ({ name: offers.templates.flatMap((x) => [...x.add, ...x.restore]).find((e) => e.presetKey === a.presetKey)?.name ?? '', otherNames: [] as string[] })), ...state.custom.map((c) => ({ name: c.name, otherNames: [] as string[] }))];

  const skip = async () => {
    setFailed(false);
    setSaving(true);
    try {
      const body = { outcome: 'skipped' as const, add: [], archive: [], restore: [] };
      await review.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      void trackPortal('categories_review_skipped', { entry });
      onFinished();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const next = async () => {
    setFailed(false);
    setSaving(true);
    try {
      // A name typed into an Add is made first, under its group, then the one review call.
      for (const c of state.custom) await api.createExpenseCategory(profileId, { name: c.name, groupKey: c.groupKey as never }, crypto.randomUUID());
      const body = reviewPayload(state);
      await review.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      void trackPortal('categories_review_completed', { entry, template: state.template ?? 'general', ...reviewCounts(state, live.length) });
      onFinished();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="hp-category-review">
      {failed && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.categories.errors.failed')}</span>
        </div>
      )}
      <div className="hp-category-review-start" role="group" aria-label={t('hosted.categories.review.startFrom')}>
        <span className="hp-category-review-label">{t('hosted.categories.review.startFrom')}</span>
        <div className="hp-category-review-templates">
          {offers.templates.map((template) => (
            <button key={template.key} type="button" className="hp-bill-term press" aria-pressed={state.template === template.key} disabled={saving} onClick={() => dispatch({ type: 'template', offers, key: template.key as TemplateKey })}>
              {template.name}
            </button>
          ))}
        </div>
      </div>
      {sections.map((section) => (
        <section key={section.key} className="hp-category-group" aria-label={section.name}>
          <h3 className="hp-category-group-title">
            <GroupIcon name={section.icon} />
            <span>{section.name}</span>
          </h3>
          <ul className="hp-passkey-list hp-category-list">
            {section.rows.map((row) => {
              const struck = row.kind === 'live' && state.removed.has(row.id);
              return (
                <li key={row.id} className="hp-passkey-row hp-category-review-row" data-struck={struck || undefined}>
                  <span className="hp-passkey-name" dir="auto">
                    {row.name}
                  </span>
                  {row.kind === 'live' && row.removable && (
                    <button type="button" className="hp-link-button" disabled={saving} onClick={() => dispatch({ type: 'toggle', categoryId: row.id })} aria-label={`${t(struck ? 'hosted.categories.review.undo' : 'hosted.categories.review.remove')}: ${row.name}`}>
                      {struck ? t('hosted.categories.review.undo') : '✕'}
                    </button>
                  )}
                  {row.kind === 'added' && (
                    <button type="button" className="hp-link-button" disabled={saving} onClick={() => dispatch({ type: 'unadd', presetKey: row.presetKey })} aria-label={`${t('hosted.categories.review.remove')}: ${row.name}`}>
                      ✕
                    </button>
                  )}
                  {row.kind === 'custom' && (
                    <button type="button" className="hp-link-button" disabled={saving} onClick={() => dispatch({ type: 'uncustom', name: row.name })} aria-label={`${t('hosted.categories.review.remove')}: ${row.name}`}>
                      ✕
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <AddInGroup groupKey={section.key} disabled={saving} taken={(name) => exactCategory(knownNames as never, name) !== undefined || normalizeName(name) === ''} onAdd={(name) => dispatch({ type: 'custom', name, groupKey: section.key })} />
        </section>
      ))}
      <div className="hp-category-review-actions">
        <Button type="button" variant="secondary" disabled={saving} onClick={() => void skip()}>
          {t('hosted.categories.review.skip')}
        </Button>
        <Button type="button" disabled={saving} onClick={() => void next()}>
          {t('hosted.categories.review.next')}
        </Button>
      </div>
    </div>
  );
}

/** "+ Add" at the end of a group: a name field, Enter adds, Escape closes. A name the profile already has is not added twice. */
function AddInGroup({ groupKey, disabled, taken, onAdd }: { groupKey: string; disabled: boolean; taken: (name: string) => boolean; onAdd: (name: string) => void }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const trimmed = name.trim();
      if (trimmed && !taken(trimmed)) onAdd(trimmed);
      setName('');
      setOpen(false);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      setName('');
      setOpen(false);
    }
  };
  if (!open) {
    return (
      <button type="button" className="hp-link-button" disabled={disabled} onClick={() => setOpen(true)} data-group={groupKey}>
        + {t('hosted.categories.review.add')}
      </button>
    );
  }
  return <input className="input" dir="auto" autoFocus maxLength={60} autoComplete="off" aria-label={t('hosted.categories.name')} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={keys} />;
}
