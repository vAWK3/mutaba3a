import { useId, useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import { ChevronIcon, LockIcon } from '../../../components/icons/generated';
import { minorStringToDecimal, type Row, type Side } from '../../data/booksCheckRules';
import { DETAILS, NOTHING_CHOSEN, canPick, canUntick, isChanged, isEqual, lockOf, resolveBodyOf, resultOf, standingSide, togglePicture, type Choices, type CompareSide, type Comparison, type Detail } from '../../data/comparisonRules';
import type { Currency, ResolveBooksCheckFindingRequest } from '../../api/client';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { Amount } from './BooksCheckParts';
import { ComparePictures, PictureThumb } from './ComparePictures';
import { sideAmountText } from './booksCheckFormat';

/**
 * MUT-2819, option A: both records side by side, one choice per detail that differs, the pictures with a tick when there
 * are two, the result before saving, and one button. Nothing is saved until it is pressed; the choices live here, so
 * another row or page drops them. Read-only draws the same without the choices.
 */

export interface ComparePaneProps {
  profileId: string;
  row: Row;
  comparison: Comparison;
  readOnly: boolean;
  /** Online, not running, and the person may write. */
  canAct: boolean;
  busy: boolean;
  /** The last save was refused. */
  failed: boolean;
  openedId: string | null;
  onOpenRecord: (side: Side) => void;
  onSave: (body: ResolveBooksCheckFindingRequest) => void;
  /** Keep, the expense as it is: the item is settled until one of the two records changes. */
  onKeep: () => void;
  /** Both are right, or Ignore. */
  onDismiss: () => void;
}

const DETAIL_LABEL: Record<Detail, string> = { amount: 'hosted.expenses.drawer.amount', date: 'hosted.expenses.drawer.date', supplier: 'hosted.expenses.drawer.vendor' };

export function ComparePane({ profileId, row, comparison, readOnly, canAct, busy, failed, openedId, onOpenRecord, onSave, onKeep, onDismiss }: ComparePaneProps) {
  const { t } = useLanguage();
  const [choices, setChoices] = useState<Choices>(NOTHING_CHOSEN);
  const { compare, sides, kind } = comparison;
  const choosing = !readOnly && compare.blocked === null;
  const merges = kind !== 'expense-receipt';
  const changed = isChanged(comparison, choices);
  const note = sides.find((s) => s.note?.trim())?.note;
  // A server word the portal has no label for reads as a receipt, as in the rest of the report.
  const roleOf = (side: CompareSide) => t(`hosted.booksCheck.sides.${side.role === 'document' ? 'receipt' : side.role}`);
  const pick = (detail: Detail, id: string) => setChoices((current) => ({ ...current, picked: { ...current.picked, [detail]: id } }));

  return (
    <div className="hp-cmp">
      <h3 className="hp-cmp-title">
        {t(`hosted.booksCheck.g.${row.kind}`)}
        {readOnly && <span className="hp-bc-chip hp-cmp-readonly">{t('hosted.officeBook.readOnly')}</span>}
      </h3>
      <div className="hp-cmp-grid">
        {sides.map((side) => (
          <SideHead key={side.id} label={roleOf(side)} record={row.sides.find((s) => s.id === side.id && s.found)} opened={openedId === side.id} onOpen={onOpenRecord} />
        ))}
        <ComparePictures
          profileId={profileId}
          comparison={comparison}
          removed={choices.removed}
          canTick={choosing && canUntick(comparison)}
          disabled={!canAct || busy}
          labelOf={roleOf}
          onToggle={(id) => setChoices((current) => togglePicture(comparison, current, id))}
        />
      </div>
      {DETAILS.map((detail) => (
        <DetailRow key={detail} detail={detail} comparison={comparison} choices={choices} choosing={choosing} disabled={!canAct || busy} roleOf={roleOf} onPick={(id) => pick(detail, id)} />
      ))}
      {note && (
        <p className="hp-cmp-note">
          <span>{t('hosted.expenses.drawer.notes')}:</span> <bdi dir="auto">{note}</bdi>
        </p>
      )}
      {choosing && <Result profileId={profileId} comparison={comparison} choices={choices} />}
      {compare.blocked && <BlockedLine reason={compare.blocked} />}
      {failed && (
        <p className="hp-cmp-failed" role="alert">
          {t('hosted.bills.errors.generic')}
        </p>
      )}
      {!readOnly && (
        <div className="hp-bc-actions">
          {choosing && (
            <Button variant="primary" onClick={() => (merges || changed ? onSave(resolveBodyOf(comparison, choices)) : onKeep())} disabled={!canAct} isLoading={busy} keepLabelWhileLoading>
              {t(merges ? 'hosted.booksCheck.act.R2' : changed ? 'common.save' : 'hosted.groups.drawer.keep')}
            </Button>
          )}
          {(merges || !choosing) && (
            <Button variant="secondary" onClick={onDismiss} disabled={!canAct || busy}>
              {t(kind === 'two-expenses' ? 'hosted.booksCheck.r8.both' : 'hosted.booksCheck.dismiss')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** A column's name; it opens its record over the page when the report has it (MUT-2091). */
function SideHead({ label, record, opened, onOpen }: { label: string; record: Side | undefined; opened: boolean; onOpen: (side: Side) => void }) {
  const { t, language } = useLanguage();
  if (!record) return <span className="hp-cmp-head">{label}</span>;
  return (
    <button
      type="button"
      className="hp-cmp-head hp-cmp-head-open"
      aria-expanded={opened}
      aria-label={t('hosted.booksCheck.openRecord', { kind: label, vendor: record.vendor ?? t('hosted.booksCheck.noVendor'), amount: sideAmountText(record, language), date: formatDay(record.date, language) })}
      onClick={() => onOpen(record)}
    >
      {label}
      <ChevronIcon size={14} className="hp-cmp-head-chevron" />
    </button>
  );
}

function DetailRow({ detail, comparison, choices, choosing, disabled, roleOf, onPick }: { detail: Detail; comparison: Comparison; choices: Choices; choosing: boolean; disabled: boolean; roleOf: (side: CompareSide) => string; onPick: (id: string) => void }) {
  const { t } = useLanguage();
  const name = useId();
  const label = t(DETAIL_LABEL[detail]);
  const lock = lockOf(comparison, detail);
  const open = choosing && lock === null;
  const standing = standingSide(comparison, choices, detail);
  if (isEqual(comparison, detail)) {
    return (
      <div className="hp-cmp-detail" role="group" aria-label={label}>
        <span className="hp-cmp-label">{label}</span>
        <div className="hp-cmp-same">
          <DetailValue detail={detail} side={comparison.sides[0]} />
        </div>
      </div>
    );
  }
  return (
    <fieldset className="hp-cmp-detail" disabled={disabled}>
      <legend className="hp-cmp-label">{label}</legend>
      <div className="hp-cmp-grid">
        {comparison.sides.map((side, index) =>
          open ? (
            <label key={side.id} className="hp-cmp-option" data-on={standing?.id === side.id ? 'true' : undefined}>
              <input type="radio" name={name} checked={standing?.id === side.id} disabled={!canPick(comparison, detail, side)} onChange={() => onPick(side.id)} />
              <span>
                <span className="sr-only">{roleOf(side)} </span>
                <DetailValue detail={detail} side={side} />
              </span>
            </label>
          ) : (
            <div key={side.id} className="hp-cmp-plain">
              <span>
                <span className="sr-only">{roleOf(side)} </span>
                <DetailValue detail={detail} side={side} />
                {index === 0 && lock === 'MATCHED_TO_STATEMENT' && choosing && <small className="hp-cmp-vat">{t('hosted.review.source.STATEMENT')}</small>}
              </span>
              {index === 0 && lock !== null && choosing && <LockIcon size={18} className="hp-cmp-lock" aria-hidden="true" />}
            </div>
          ),
        )}
      </div>
    </fieldset>
  );
}

function DetailValue({ detail, side }: { detail: Detail; side: CompareSide }) {
  const { language } = useLanguage();
  if (detail === 'date') return <span>{formatDay(side.date, language)}</span>;
  if (detail === 'supplier') return <bdi dir="auto">{side.supplier?.trim() || '—'}</bdi>;
  return (
    <>
      <Amount side={side} />
      <VatLine vatMinor={side.vatMinor} currency={side.currency} />
    </>
  );
}

function VatLine({ vatMinor, currency }: { vatMinor: string | null; currency: string | null }) {
  const { t, language } = useLanguage();
  if (!vatMinor || !currency || /^0*$/.test(vatMinor)) return null;
  return <small className="hp-cmp-vat">{t('hosted.booksCheck.compare.inclVat', { amount: formatDecimal(minorStringToDecimal(vatMinor, currency), currency as Currency, language) })}</small>;
}

/** The expense as it will be, with the pictures it will hold. */
function Result({ profileId, comparison, choices }: { profileId: string; comparison: Comparison; choices: Choices }) {
  const { t, language } = useLanguage();
  const result = resultOf(comparison, choices);
  const kept = comparison.compare.pictures.filter((p) => !choices.removed.includes(p.id));
  return (
    <div className="hp-cmp-result" role="status" data-testid="compare-result">
      <span className="hp-cmp-result-pictures" aria-hidden="true">
        {kept.map((picture) => (
          <PictureThumb key={picture.id} profileId={profileId} picture={picture} />
        ))}
      </span>
      <span>
        <span className="hp-cmp-label">{t('hosted.booksCheck.compare.after')}</span>
        <span className="hp-cmp-result-line">
          <bdi dir="auto">{result.supplier?.trim() || t('hosted.booksCheck.noVendor')}</bdi> · <Amount side={result} /> · <span>{formatDay(result.date, language)}</span>
        </span>
        <VatLine vatMinor={result.vatMinor} currency={result.currency} />
      </span>
    </div>
  );
}

const BLOCKED_TEXT = { PERIOD_CLOSED: 'hosted.credits.errors.closed', POSTED_BY_BILL: 'hosted.bills.posted.lock', MATCHED_TO_STATEMENT: 'hosted.review.source.STATEMENT' } as const;

function BlockedLine({ reason }: { reason: keyof typeof BLOCKED_TEXT }) {
  const { t } = useLanguage();
  return (
    <p className="hp-cmp-blocked">
      <LockIcon size={18} aria-hidden="true" />
      {t(BLOCKED_TEXT[reason])}
    </p>
  );
}
