import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, type InvoiceCopyEmail } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { useAttemptKey } from '../../data/attemptKey';
import { isInboxOff } from '../../data/incomeInvoiceQueries';
import { copyEmailToneOf, useInvoiceCopies, useInvoiceCopyEmails, useReplaceInvoiceCopiesAddress, useSetInvoiceCopiesEnabled } from '../../data/invoiceCopiesQueries';
import { formatInstant, formatInstantTime } from '../../format/dates';
import { useWriteGate } from '../../session/me';
import { CopyField } from '../CopyField';
import { Drawer } from '../Drawer';
import { InPlaceConfirm } from '../InPlaceConfirm';
import { Skeleton, Unreachable } from '../QueryView';
import { RowButton, RowGroup, RowSwitch } from '../YouRows';

/**
 * MUT-1297 (ADR-458): the copies address's drawer. The address with Copy; On; Replace address with an in-place
 * confirm; then Recent emails (30 days, at most 20), each with what it became. A row with items opens the first in the
 * review drawer. A read-only profile sees it all, with the switch and Replace inert.
 */
export interface InvoiceCopiesDrawerProps {
  profileId: string;
  onClose: () => void;
  onOpenItem: (id: string) => void;
}

export function InvoiceCopiesDrawer({ profileId, onClose, onOpenItem }: InvoiceCopiesDrawerProps) {
  const { t } = useLanguage();
  const { writable } = useWriteGate();
  const copies = useInvoiceCopies(profileId, true);
  const off = copies.isError && isInboxOff(copies.error);
  useEffect(() => {
    if (off) onClose();
  }, [off, onClose]);
  return (
    <Drawer title={t('hosted.invoiceCopies.title')} onClose={onClose} closeLabel={t('common.close')} readOnly={!writable}>
      {copies.isPending ? (
        <Skeleton rows={3} />
      ) : copies.isError ? (
        <Unreachable onRetry={() => void copies.refetch()} />
      ) : (
        <>
          {copies.data.address && (
            <section className="hp-email-in-section">
              <CopyField label={t('hosted.invoiceCopies.title')} value={copies.data.address} onCopied={() => void trackPortal('invoice_copies_address_copied', { place: 'drawer' })} />
            </section>
          )}
          {copies.data.address && <Controls profileId={profileId} enabled={copies.data.enabled} writable={writable} />}
          <Recent profileId={profileId} onOpenItem={onOpenItem} />
        </>
      )}
    </Drawer>
  );
}

function Controls({ profileId, enabled, writable }: { profileId: string; enabled: boolean; writable: boolean }) {
  const { t } = useLanguage();
  const set = useSetInvoiceCopiesEnabled(profileId);
  const replace = useReplaceInvoiceCopiesAddress(profileId);
  const attempt = useAttemptKey();
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const replaceRow = useRef<HTMLDivElement>(null);

  const toggle = () => {
    setProblem(null);
    set.mutate(!enabled, {
      onSuccess: (data) => void trackPortal('invoice_copies_switched', { on: data.enabled }),
      onError: () => setProblem(t('hosted.invoiceCopies.failed')),
    });
  };
  const cancel = () => {
    setConfirming(false);
    requestAnimationFrame(() => replaceRow.current?.querySelector('button')?.focus());
  };
  const confirm = () => {
    setProblem(null);
    replace.mutate(attempt.keyFor({ replace: true }), {
      onSuccess: () => {
        attempt.succeeded();
        setConfirming(false);
      },
      onError: (error) => {
        setConfirming(false);
        setProblem(t(error instanceof ApiError && error.status === 429 ? 'hosted.invoiceCopies.replaceLimited' : 'hosted.invoiceCopies.failed'));
      },
    });
  };

  return (
    <>
      <RowGroup>
        <RowSwitch label={t('hosted.invoiceCopies.switch')} on={enabled} busy={set.isPending} inert={!writable} onToggle={toggle} />
        <div ref={replaceRow}>
          {confirming ? (
            <InPlaceConfirm
              message={t('hosted.invoiceCopies.replaceConfirm')}
              cancelLabel={t('hosted.invoiceCopies.cancel')}
              confirmLabel={t('hosted.invoiceCopies.replaceGo')}
              busy={replace.isPending}
              onCancel={cancel}
              onConfirm={confirm}
            />
          ) : (
            <RowButton label={t('hosted.invoiceCopies.replace')} tone="danger" inert={!writable} onClick={() => setConfirming(true)} />
          )}
        </div>
      </RowGroup>
      {problem && (
        <p role="alert" className="hp-email-in-note hp-email-in-problem">
          {problem}
        </p>
      )}
    </>
  );
}

function Recent({ profileId, onOpenItem }: { profileId: string; onOpenItem: (id: string) => void }) {
  const { t } = useLanguage();
  const emails = useInvoiceCopyEmails(profileId, true);
  return (
    <section className="hp-email-in-section" aria-labelledby="invoice-copies-recent">
      <h3 id="invoice-copies-recent" className="hp-email-in-heading">
        {t('hosted.invoiceCopies.recent')}
      </h3>
      {emails.isPending ? (
        <Skeleton rows={2} />
      ) : emails.isError ? (
        <p className="hp-email-in-note">{t('hosted.invoiceCopies.loadFailed')}</p>
      ) : emails.data.emails.length === 0 ? (
        <p className="hp-email-in-note">{t('hosted.invoiceCopies.empty')}</p>
      ) : (
        <ul className="hp-email-in-list">
          {emails.data.emails.map((email) => (
            <EmailRow key={email.id} email={email} onOpenItem={onOpenItem} />
          ))}
        </ul>
      )}
    </section>
  );
}

function EmailRow({ email, onOpenItem }: { email: InvoiceCopyEmail; onOpenItem: (id: string) => void }) {
  const { t, language } = useLanguage();
  const time = formatInstantTime(email.receivedAt, language);
  const first = email.items[0];
  const title = first?.number ? [t('hosted.invoiceCopies.item', { number: first.number }), first.client].filter(Boolean).join(' · ') : (email.subject ?? time);
  const outcome = email.outcome === 'held' && email.heldUntil ? t('hosted.invoiceCopies.outcome.held', { date: formatInstant(email.heldUntil, language) }) : t(`hosted.invoiceCopies.outcome.${email.outcome}`);
  const notAdded = email.outcome !== 'not_accepted' && email.notAdded > 0 ? t('hosted.invoiceCopies.notAddedCount', { n: email.notAdded }) : null;
  const body = (
    <>
      <span className="hp-email-in-row-main">
        <bdi className="hp-email-in-subject">{title}</bdi>
        {email.items.length > 1 && <span className="hp-email-in-sub">{t('hosted.invoiceCopies.more', { n: email.items.length - 1 })}</span>}
        <span className="hp-email-in-sub">{[time, notAdded].filter(Boolean).join(' · ')}</span>
      </span>
      <span className={`hp-email-in-chip hp-invoice-copies-chip-${copyEmailToneOf(email.outcome)}`}>{outcome}</span>
    </>
  );
  return (
    <li data-outcome={email.outcome}>
      {first ? (
        <button type="button" className="hp-email-in-row hp-invoice-copies-email press" onClick={() => onOpenItem(first.id)}>
          {body}
        </button>
      ) : (
        <div className="hp-email-in-row">{body}</div>
      )}
    </li>
  );
}
