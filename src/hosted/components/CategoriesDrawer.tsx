import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { ApiError, apiErrorReason, type ExpenseCategory } from '../api/client';
import { useAttemptKey } from '../data/attemptKey';
import { CATEGORIES_LIST, CATEGORIES_NEW, CATEGORIES_REVIEW } from '../data/filters';
import { useAllExpenseCategories, useCreateExpenseCategory, useUpdateExpenseCategory } from '../data/expenseQueries';
import { Drawer } from './Drawer';
import { ErrorIcon } from '../../components/icons/generated';
import { InPlaceConfirm, useConfirmStep } from './InPlaceConfirm';
import { QueryView } from './QueryView';
import { useCategorySetup } from './categoryPicker/useCategorySetup';
import { groupCategories } from './categoryPicker/categoryMatch';
import { GroupIcon } from './categoryPicker/GroupIcon';
import { CategoryReview } from './categoryPicker/CategoryReview';
import { CategorySuggested } from './categoryPicker/CategorySuggested';
import { trackCategoryCreated } from '../analytics/portalAnalytics';

/**
 * MUT-964: the expense category editor, opened from `?categories=` beside the Expenses title. One drawer, three panes
 * swapped in place: the list (name, expense count, Edit; archived ones below with Restore), New category, and Edit with
 * an in-place archive confirm in the footer. Archive only, never delete: an archived category stays on the expenses that
 * have it. The same drawer on every profile; the server decides which roles may write (every firm role may).
 */
export interface CategoriesDrawerProps {
  profileId: string;
  /** `?categories=`: CATEGORIES_LIST, CATEGORIES_NEW, or a category id. */
  pane: string;
  onPane: (pane: string) => void;
  onList: () => void;
  onNew: () => void;
  onClose: () => void;
}

const FORM_ID = 'hosted-category-form';
const NAME_MAX = 60;

type Banner = 'changed' | 'failed';

export function CategoriesDrawer({ profileId, pane, onPane, onList, onNew, onClose }: CategoriesDrawerProps) {
  const { t } = useLanguage();
  const query = useAllExpenseCategories(profileId);
  const categories = query.data;
  const editing = pane !== CATEGORIES_LIST && pane !== CATEGORIES_NEW ? categories?.find((c) => c.id === pane) : undefined;

  if (pane === CATEGORIES_REVIEW) {
    return (
      <Drawer title={t('hosted.categories.review.title')} onClose={onClose} closeLabel={t('common.close')}>
        <CategoryReview profileId={profileId} entry="get_started" onFinished={onClose} />
      </Drawer>
    );
  }
  if (pane === CATEGORIES_NEW || editing) {
    return <CategoryPane key={editing?.id ?? CATEGORIES_NEW} profileId={profileId} category={editing} onDone={onList} onClose={onClose} />;
  }
  return (
    <Drawer
      title={t('hosted.categories.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" onClick={onClose}>
            {t('hosted.categories.done')}
          </Button>
        </div>
      }
    >
      <QueryView
        queries={[query]}
        data={categories}
        isEmpty={(items) => items.length === 0}
        empty={<Empty profileId={profileId} onNew={onNew} />}
      >
        {(items) => <CategoryList profileId={profileId} items={items} onEdit={onPane} onNew={onNew} />}
      </QueryView>
    </Drawer>
  );
}

function Empty({ profileId, onNew }: { profileId: string; onNew: () => void }) {
  const { t } = useLanguage();
  const grouped = useCategorySetup();
  return (
    <>
      {grouped && <CategorySuggested profileId={profileId} />}
      <div className="hp-empty">
        <h2>{t('hosted.categories.empty')}</h2>
        <Button type="button" onClick={onNew}>
          {t('hosted.categories.new')}
        </Button>
      </div>
    </>
  );
}

function CategoryList({ profileId, items, onEdit, onNew }: { profileId: string; items: ExpenseCategory[]; onEdit: (id: string) => void; onNew: () => void }) {
  const { t } = useLanguage();
  const update = useUpdateExpenseCategory(profileId);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const grouped = useCategorySetup();
  const live = items.filter((c) => !c.archived);
  const archived = items.filter((c) => c.archived);

  const restore = async (category: ExpenseCategory) => {
    setRestoreFailed(false);
    try {
      await update.mutateAsync({ categoryId: category.id, body: { archived: false }, version: String(category.version) });
    } catch {
      setRestoreFailed(true);
    }
  };

  return (
    <>
      {restoreFailed && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.categories.errors.failed')}</span>
        </div>
      )}
      <Button type="button" variant="secondary" onClick={onNew}>
        + {t('hosted.categories.new')}
      </Button>
      {grouped && <CategorySuggested profileId={profileId} />}
      {grouped ? (
        groupCategories(live).map((section) => (
          <section key={section.key} className="hp-category-group" aria-label={section.name}>
            <h3 className="hp-category-group-title">
              <GroupIcon name={section.icon} />
              <span>{section.name}</span>
            </h3>
            <ul className="hp-passkey-list hp-category-list">
              {section.items.map((c) => (
                <CategoryRow key={c.id} category={c} onEdit={onEdit} />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <ul className="hp-passkey-list hp-category-list" aria-label={t('hosted.categories.title')}>
          {live.map((c) => (
            <CategoryRow key={c.id} category={c} onEdit={onEdit} />
          ))}
        </ul>
      )}
      {archived.length > 0 && (
        <section className="hp-category-archived" aria-label={t('hosted.categories.archived')}>
          <h3 className="hp-category-archived-title">
            {t('hosted.categories.archived')} · <span className="num">{archived.length}</span>
          </h3>
          <ul className="hp-passkey-list hp-category-list">
            {archived.map((c) => (
              <li key={c.id} className="hp-passkey-row hp-category-row-archived">
                <span className="hp-passkey-name" dir="auto">
                  {c.name}
                </span>
                <button type="button" className="hp-link-button" disabled={update.isPending} onClick={() => void restore(c)}>
                  {t('hosted.categories.restore')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function CategoryRow({ category: c, onEdit }: { category: ExpenseCategory; onEdit: (id: string) => void }) {
  const { t } = useLanguage();
  const tp = useTp();
  return (
    <li className="hp-passkey-row">
      <span className="hp-passkey-name" dir="auto">
        {c.name}
      </span>
      <span className="hp-category-count num" aria-label={tp('hosted.categories.expenses', c.expenseCount ?? 0)}>
        {c.expenseCount ?? 0}
      </span>
      <button type="button" className="hp-link-button" onClick={() => onEdit(c.id)}>
        {t('hosted.categories.edit')}
      </button>
    </li>
  );
}

/** New category (no `category`) or Edit: the name, and on Edit the live expense count and Archive. */
function CategoryPane({ profileId, category, onDone, onClose }: { profileId: string; category: ExpenseCategory | undefined; onDone: () => void; onClose: () => void }) {
  const { t } = useLanguage();
  const tp = useTp();
  const create = useCreateExpenseCategory(profileId);
  const update = useUpdateExpenseCategory(profileId);
  const attempt = useAttemptKey();
  const [name, setName] = useState(category?.name ?? '');
  const [nameError, setNameError] = useState<'empty' | 'taken' | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const { open: confirming, ask, cancel, close: closeConfirm, triggerRef } = useConfirmStep();
  const busy = create.isPending || update.isPending;

  const fail = (error: unknown) => {
    if (error instanceof ApiError && apiErrorReason(error) === 'CATEGORY_NAME_TAKEN') setNameError('taken');
    else setBanner(error instanceof ApiError && error.status === 409 ? 'changed' : 'failed');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    setBanner(null);
    if (trimmed === '') return setNameError('empty');
    setNameError(null);
    if (category && trimmed === category.name) return onDone();
    try {
      if (category) {
        await update.mutateAsync({ categoryId: category.id, body: { name: trimmed }, version: String(category.version) });
      } else {
        const body = { name: trimmed };
        const created = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
        attempt.succeeded();
        trackCategoryCreated('settings', (created.group?.key ?? 'other'));
      }
      onDone();
    } catch (error) {
      fail(error);
    }
  };

  const archive = async () => {
    if (!category) return;
    setBanner(null);
    try {
      await update.mutateAsync({ categoryId: category.id, body: { archived: true }, version: String(category.version) });
      onDone();
    } catch (error) {
      closeConfirm();
      fail(error);
    }
  };

  const count = category?.expenseCount ?? 0;
  return (
    <Drawer
      title={category ? category.name : t('hosted.categories.new')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        confirming && category ? (
          <InPlaceConfirm
            message={t('hosted.categories.archiveConfirm', { name: category.name })}
            cancelLabel={t('common.cancel')}
            confirmLabel={t('hosted.categories.archive')}
            busy={update.isPending}
            onCancel={cancel}
            onConfirm={() => void archive()}
          />
        ) : (
          <>
            <div className="drawer-footer-left">
              {category && (
                <Button ref={triggerRef} type="button" variant="danger" onClick={ask}>
                  {t('hosted.categories.archive')}
                </Button>
              )}
            </div>
            <div className="drawer-footer-right">
              <Button type="button" variant="secondary" onClick={onDone}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" form={FORM_ID} disabled={busy}>
                {busy ? t('common.saving') : t('common.save')}
              </Button>
            </div>
          </>
        )
      }
    >
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(`hosted.categories.errors.${banner}`)}</span>
        </div>
      )}
      <form id={FORM_ID} onSubmit={(e) => void submit(e)} noValidate>
        <div className="form-group">
          <label className="form-label" htmlFor="hosted-category-name">
            {t('hosted.categories.name')}
          </label>
          <input
            id="hosted-category-name"
            className="input"
            dir="auto"
            maxLength={NAME_MAX}
            autoComplete="off"
            autoFocus
            value={name}
            aria-invalid={nameError !== null}
            aria-describedby={nameError ? 'hosted-category-name-error' : undefined}
            onChange={(e) => setName(e.target.value)}
          />
          {nameError && (
            <p className="form-error" id="hosted-category-name-error">
              {t(`hosted.categories.errors.${nameError}`)}
            </p>
          )}
        </div>
        {category && <p className="hp-option-sub">{tp('hosted.categories.expenses', count)}</p>}
      </form>
    </Drawer>
  );
}
