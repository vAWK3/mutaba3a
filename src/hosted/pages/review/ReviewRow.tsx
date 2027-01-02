import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { ReviewItem } from '../../api/client';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { minorStringToDecimal } from '../../format/minor';
import { lineCount } from '../../data/reconcileFindings';
import { DocumentKindChip } from './DocumentKindChip';
import { FindingsMark } from './ReviewFindings';
import { actionOf, chipLabel, chipOf, isClaudeBatch, isConfirmable, paperName, reviewPathOf } from '../../data/reviewRows';
import type { Currency } from '../../api/client';
import { useShownProfileName } from '../../data/businessName';

/**
 * MUT-1491: one To review row: where it came from, what was read (a party, an amount with its currency, a day), the one
 * thing it lacks, and the one thing to do. No icons yet: the camera, statement and cheque marks come from Claude Design
 * (needs camera, statement and cheque icons); the source is a word.
 */
export function ReviewRow({
  profileId,
  item,
  selected,
  busy,
  onSelect,
  onConfirm,
  onRoute,
  onFile,
  onOpened,
  onAlsoIn,
  onKind,
  leaving,
  onOpenDrawer,
}: {
  profileId: string;
  item: ReviewItem;
  selected: boolean;
  busy: boolean;
  onSelect: (selected: boolean) => void;
  onConfirm: () => void;
  onRoute: (direction: 'IN' | 'OUT') => void;
  onFile: () => void;
  onOpened: () => void;
  /** MUT-1365: Open on an «Also in» row: opens the drawer, where the notice is. */
  onAlsoIn: () => void;
  onKind: (next: NonNullable<ReviewItem['documentKind']>) => void;
  /** Confirm is in flight: the row starts leaving on the tap frame and comes back if the server refuses. */
  leaving?: boolean;
  /** Opens the wide review drawer; a statement has its own page and keeps its link. */
  onOpenDrawer: () => void;
}) {
  const shownProfile = useShownProfileName();
  const { t, language } = useLanguage();
  const tp = useTp();
  const action = actionOf(item);
  const chip = chipOf(item);
  const target = reviewPathOf(profileId, item);
  const party = item.read.party ?? t('hosted.review.unnamed');
  // MUT-2793: a paper with no name on it is told by its type and number.
  const paper = !item.read.party && item.paper?.number ? paperName(t, item.paper) : null;
  // MUT-1391: a set Claude sent has no party: it is its source and how many rows it holds, and the day it came.
  const batch = isClaudeBatch(item);
  const name = batch ? `${t('hosted.review.source.CLAUDE')} · ${tp('hosted.review.rows', item.rows ?? 0)}` : (paper ?? `${t(`hosted.review.kind.${item.kind}`)} ${party}`);
  const amount = item.read.amountMinor && item.read.currency ? formatDecimal(minorStringToDecimal(item.read.amountMinor, item.read.currency as Currency), item.read.currency as Currency, language) : null;
  const sub = [batch ? formatDay(item.arrivedAt.slice(0, 10), language) : t(`hosted.review.source.${item.source}`), item.read.date ? formatDay(item.read.date, language) : null, item.expiresOn ? t('hosted.review.expires', { date: formatDay(item.expiresOn, language) }) : null].filter(Boolean).join(' · ');
  const open = item.opens.kind !== 'STATEMENT' ? (
    <button type="button" className="hp-review-title hp-review-title-btn" onClick={() => { onOpened(); onOpenDrawer(); }}>
      {name}
    </button>
  ) : target ? (
    <Link to={target.to} {...(target.search ? { search: target.search } : {})} onClick={onOpened} className="hp-review-title">
      {name}
    </Link>
  ) : (
    <span className="hp-review-title">{name}</span>
  );
  return (
    <li className="hp-review-row" data-state={chip ?? 'clean'} data-leaving={leaving ? 'true' : undefined}>
      {isConfirmable(item) ? <input type="checkbox" checked={selected} onChange={(e) => onSelect(e.target.checked)} aria-label={t('hosted.review.select', { name })} className="hp-review-select" /> : <span className="hp-review-select" aria-hidden="true" />}
      <div className="hp-review-main">
        {open}
        <span className="hp-review-sub">{sub}</span>
      </div>
      <div className="hp-review-amount">{amount ? <bdi>{amount}</bdi> : null}</div>
      <div className="hp-review-state">
        {item.documentKind && item.opens.kind === 'RECEIPT' && <DocumentKindChip kind={item.documentKind} disabled={busy} onChange={onKind} />}
        {chip && <span className={`hp-review-chip hp-review-chip-${chip}`}>{chipLabel(t, item.alsoIn ? { ...item, alsoIn: { ...item.alsoIn, profileName: shownProfile(item.alsoIn.profileId, item.alsoIn.profileName) } } : item, chip)}</span>}
        <FindingsMark count={lineCount(item.findings)} />
        {item.creditLeft && <span className="hp-review-chip">{t('hosted.credits.creditLeft', { amount: formatDecimal(minorStringToDecimal(item.creditLeft.amountMinor, item.creditLeft.currency as Currency), item.creditLeft.currency as Currency, language) })}</span>}
      </div>
      <div className="hp-review-act">
        {action === 'confirm' && (
          <Button size="sm" onClick={onConfirm} disabled={busy}>
            {t('hosted.review.action.confirm')}
          </Button>
        )}
        {action === 'file' && (
          <Button size="sm" onClick={onFile} disabled={busy}>
            {t('hosted.review.action.file')}
          </Button>
        )}
        {action === 'direction' && (
          <>
            {/* Money in is chosen in the invoice's own review (its document type is the answer). */}
            {target ? (
              <Link to={target.to} {...(target.search ? { search: target.search } : {})} onClick={onOpened} className="hp-review-open">
                {t('hosted.review.action.income')}
              </Link>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => onRoute('IN')} disabled={busy}>
                {t('hosted.review.action.income')}
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => onRoute('OUT')} disabled={busy}>
              {t('hosted.review.action.expense')}
            </Button>
          </>
        )}
        {action === 'open' && item.alsoIn && (
          <Button size="sm" variant="secondary" onClick={() => { onAlsoIn(); onOpenDrawer(); }} disabled={busy}>
            {t('hosted.review.alsoIn.open')}
          </Button>
        )}
        {action === 'open' && !item.alsoIn && target && (
          <Link to={target.to} {...(target.search ? { search: target.search } : {})} onClick={onOpened} className="hp-review-open">
            {t('hosted.review.action.open')}
          </Link>
        )}
      </div>
    </li>
  );
}
