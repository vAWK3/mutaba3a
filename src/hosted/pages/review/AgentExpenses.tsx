import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, ReviewItem } from '../../api/client';
import { InPlaceConfirm, useConfirmStep } from '../../components/InPlaceConfirm';
import { useExpenseCategories } from '../../data/expenseQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { minorStringToDecimal } from '../../format/minor';
import { AGENT_APP } from '../../data/reviewRows';


/**
 * MUT-2236 (epic MUT-2232, ADR-708, wireframe A with Basel's amendment of 2026-12-19): the expenses an agent added, waiting
 * for the person, as one group in To review: «Expenses from Claude · n» with Confirm all, and per row Confirm and Delete.
 * Rows are bare (no «Added by» chip, no recorded mark): the group says where they came from. The name opens the usual
 * expense drawer to edit before confirming. Nothing here counts until confirmed (the server's rule).
 */
export function AgentExpenses({
  profileId,
  items,
  busy,
  leaving,
  onConfirm,
  onConfirmAll,
  onDelete,
  onEdit,
}: {
  profileId: string;
  items: readonly ReviewItem[];
  busy: boolean;
  leaving: ReadonlySet<string>;
  onConfirm: (item: ReviewItem) => void;
  onConfirmAll: () => void;
  onDelete: (item: ReviewItem) => void;
  onEdit: (item: ReviewItem) => void;
}) {
  const { t } = useLanguage();
  const categories = useExpenseCategories(profileId).data;
  const title = t('hosted.review.agent.group', { app: AGENT_APP });
  const categoryName = (id: string | null | undefined) => (id ? (categories?.find((c) => c.id === id)?.name ?? null) : null);
  return (
    <section className="hp-review-group" aria-label={title}>
      <div className="hp-review-group-head">
        <h2 className="hp-review-group-title">
          <bdi>{title}</bdi> · {items.length}
        </h2>
        <Button size="sm" onClick={onConfirmAll} disabled={busy}>
          {t('hosted.review.agent.confirmAll')}
        </Button>
      </div>
      <ul className="hp-review-list">
        {items.map((item) => (
          <AgentExpenseRow key={item.id} item={item} category={categoryName(item.categoryId)} busy={busy} leaving={leaving.has(item.id)} onConfirm={() => onConfirm(item)} onDelete={() => onDelete(item)} onEdit={() => onEdit(item)} />
        ))}
      </ul>
    </section>
  );
}

function AgentExpenseRow({ item, category, busy, leaving, onConfirm, onDelete, onEdit }: { item: ReviewItem; category: string | null; busy: boolean; leaving: boolean; onConfirm: () => void; onDelete: () => void; onEdit: () => void }) {
  const { t, language } = useLanguage();
  const { open, ask, cancel, close, triggerRef } = useConfirmStep();
  const name = item.read.party ?? t('hosted.review.unnamed');
  const currency = item.read.currency as Currency | null;
  const amount = item.read.amountMinor && currency ? formatDecimal(minorStringToDecimal(item.read.amountMinor, currency), currency, language) : null;
  const sub = [item.read.date ? formatDay(item.read.date, language) : null, category].filter(Boolean).join(' · ');
  return (
    <li className="hp-review-row" data-state="clean" data-leaving={leaving ? 'true' : undefined}>
      <span className="hp-review-select" aria-hidden="true" />
      <div className="hp-review-main">
        <button type="button" className="hp-review-title hp-review-title-btn" onClick={onEdit} dir="auto">
          {name}
        </button>
        {sub && <span className="hp-review-sub">{sub}</span>}
      </div>
      <div className="hp-review-amount">{amount ? <bdi>{amount}</bdi> : null}</div>
      <div className="hp-review-state" />
      <div className="hp-review-act">
        {open ? (
          <InPlaceConfirm
            appearance="row"
            message={t('hosted.review.agent.deleteAsk')}
            cancelLabel={t('common.cancel')}
            confirmLabel={t('common.delete')}
            busy={busy}
            onCancel={cancel}
            onConfirm={() => {
              close();
              onDelete();
            }}
          />
        ) : (
          <>
            <Button size="sm" onClick={onConfirm} disabled={busy}>
              {t('hosted.review.agent.confirm')}
            </Button>
            <Button ref={triggerRef} size="sm" variant="secondary" onClick={ask} disabled={busy}>
              {t('common.delete')}
            </Button>
          </>
        )}
      </div>
    </li>
  );
}
