import { useId, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { Drawer } from '../../components/Drawer';
import { Scene } from '../../components/Scene';
import { AskMoreIcon, VatPeriodIcon } from '../../components/VatIcons';
import { useMissingReceipts, useReviewVatPeriod, useSetClientVatPeriod } from '../../data/vatPeriodQueries';
import { ApiError } from '../../api/client';
import { trackPeriodReviewed } from '../../analytics/clientBookAnalytics';
import { useMe } from '../../session/me';
import { VatBadge } from './VatBadge';
import { canReview, MAX_ASKS, VAT_KINDS, vatDueWords, vatPeriodWords, type ClientVat, type VatKind } from './vatPeriodRules';

/** The accountant's note on Ask for more: the server's limit (VAT_PERIOD_NOTE_MAX). */
const NOTE_MAX = 200;

/**
 * MUT-783 (ADR-343): one client's VAT period on the desk (`/client-books?vat=<profileId>`): the latest period and where
 * it stands, Confirm or Ask for more (its own pane, with a note), and how often this client files. A refusal is a banner
 * at the top of the body (DESIGN.md); one drawer, panes swap rather than a drawer on a drawer.
 */
export function VatPeriodDrawer({ profileId, name, item, onClose, startAsking = false }: { profileId: string; name: string; item: ClientVat | undefined; onClose: () => void; /** MUT-2543: opened by the book's Ask, on that pane; it closes once asked. */ startAsking?: boolean }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const noteId = useId();
  const countId = useId();
  const kindId = useId();
  const setKind = useSetClientVatPeriod();
  const review = useReviewVatPeriod();
  const [asking, setAsking] = useState(() => startAsking && item?.period != null && canReview(item.period.state) && (item.period.askedCount ?? 0) < MAX_ASKS);
  const [note, setNote] = useState('');
  // MUT-614: the count the ask names. Untouched, it is the server's default (the period's expenses without a receipt) and is not sent.
  const [typedCount, setTypedCount] = useState<string | null>(null);
  const [failed, setFailed] = useState<'save' | 'limit' | false>(false);
  const { user } = useMe();
  const period = item?.period ?? null;
  const missing = useMissingReceipts(profileId, period?.periodKey ?? null, asking);
  const shownCount = typedCount ?? (missing.data ? String(missing.data.count) : '');
  // eslint-disable-next-line no-restricted-syntax -- a count of receipts (1 to 4 digits, checked here), not an amount
  const count = /^\d{1,4}$/.test(shownCount) ? Number(shownCount) : null;
  const asksLeft = period ? (period.askedCount ?? 0) < MAX_ASKS : true;

  const run = async (action: () => Promise<unknown>, after?: () => void) => {
    setFailed(false);
    try {
      await action();
      after?.();
    } catch (error) {
      setFailed(error instanceof ApiError && error.status === 409 && (error.details as { reason?: string } | null)?.reason === 'ASK_LIMIT' ? 'limit' : 'save');
    }
  };
  const confirm = () => period && run(() => review.mutateAsync({ profileId, periodKey: period.periodKey, decision: 'CONFIRMED' }), () => trackPeriodReviewed('desk', 'confirmed', false));
  const ask = () =>
    period &&
    run(
      () => review.mutateAsync({ profileId, periodKey: period.periodKey, decision: 'MORE_NEEDED', ...(note.trim() ? { note: note.trim() } : {}), ...(typedCount !== null && count !== null ? { missingCount: count } : {}) }),
      () => {
        trackPeriodReviewed(startAsking ? 'book' : 'desk', 'asked', false);
        if (startAsking) return onClose();
        setAsking(false);
        setNote('');
        setTypedCount(null);
      },
    );
  const busy = review.isPending;

  const footer = asking ? (
    <div className="drawer-footer-right">
      <Button type="button" variant="secondary" onClick={() => (startAsking ? onClose() : setAsking(false))}>
        {t('common.cancel')}
      </Button>
      <Button type="button" onClick={() => void ask()} isLoading={busy} disabled={typedCount !== null && count === null} keepLabelWhileLoading>
        {t('hosted.vat.ask')}
      </Button>
    </div>
  ) : period && canReview(period.state) ? (
    <div className="drawer-footer-right">
      <Button type="button" variant="secondary" onClick={() => setAsking(true)} disabled={!asksLeft} title={asksLeft ? undefined : t('hosted.vat.askLimit')}>
        <AskMoreIcon width={18} height={18} /> {t('hosted.vat.ask')}
      </Button>
      <Button type="button" onClick={() => void confirm()} isLoading={busy} keepLabelWhileLoading>
        {t('hosted.vat.confirm')}
      </Button>
    </div>
  ) : undefined;

  return (
    <Drawer title={name} onClose={onClose} closeLabel={t('common.close')} footer={footer}>
      {failed && (
        <div className="hp-banner hp-banner-error" role="alert">
          <span>{failed === 'limit' ? t('hosted.vat.askLimit') : t('hosted.vat.failed')}</span>
        </div>
      )}
      {asking && period ? (
        <>
          <div className="form-group">
            <label className="form-label" htmlFor={countId}>
              {t('hosted.vat.count')}
            </label>
            <input id={countId} className="input" type="number" inputMode="numeric" min={0} max={9999} value={shownCount} onChange={(event) => setTypedCount(event.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor={noteId}>
              {t('hosted.vat.note')}
            </label>
            <textarea id={noteId} className="input" rows={4} maxLength={NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)} dir="auto" autoFocus />
          </div>
          {/* The owner's mail and card, exactly as they read: from this accountant, counts and period only */}
          <section className="hp-vat-preview" aria-label={t('hosted.vat.preview')}>
            <p className="hp-muted">{t('hosted.vat.preview')}</p>
            <p className="hp-vat-line">{t('hosted.period.asks.title', { accountant: user.displayName })}</p>
            {count !== null && <p>{tp('hosted.period.asks.body', count, { period: vatPeriodWords(period, language) })}</p>}
            {note.trim() && (
              <p dir="auto">{t('hosted.period.asks.note', { note: note.trim() })}</p>
            )}
          </section>
        </>
      ) : (
        <>
          {period ? (
            <div className="hp-vat-drawer-period">
              <VatPeriodIcon width={24} height={24} />
              <div>
                <p className="hp-vat-line">{t('hosted.vat.title', { period: vatPeriodWords(period, language) })}</p>
                {vatDueWords(period.due, language) && <p className="hp-muted">{vatDueWords(period.due, language)}</p>}
              </div>
              <VatBadge state={period.state} />
            </div>
          ) : (
            <div className="hp-vat-unset" aria-hidden="true">
              <Scene name="period-unset" size={96} />
            </div>
          )}
          {period?.state === 'MORE_NEEDED' && period.note && (
            <p className="hp-muted" dir="auto">
              {period.note}
            </p>
          )}
          <div className="form-group">
            <label className="form-label" htmlFor={kindId}>
              {t('hosted.vat.period.label')}
            </label>
            <select
              id={kindId}
              className="input"
              value={item?.kind ?? 'NONE'}
              disabled={setKind.isPending}
              onChange={(event) => void run(() => setKind.mutateAsync({ profileId, kind: event.target.value as VatKind }))}
            >
              {VAT_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`hosted.vat.period.${kind}`)}
                </option>
              ))}
            </select>
          </div>
        </>
      )}
    </Drawer>
  );
}
