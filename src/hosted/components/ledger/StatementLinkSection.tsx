import { useId, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason, type Currency } from '../../api/client';
import { useStatementLinkActions, useStatementLinks, type StatementLanguage, type StatementLink } from '../../data/statementLinks';
import { formatDay } from '../../format/dates';
import { useToast } from '../Toast';

/**
 * MUT-665 (ADR-355 point 9): the live statement link for this client in the chosen currency. Owner only and on the
 * PDF formats only; the drawer decides when it shows. No link: Create link. On: its open count and date, Copy link,
 * and Turn off behind a short confirm, then an Undo toast (the server allows it for 10 minutes while no newer link
 * exists). Printing never makes a link.
 */

export interface StatementLinkSectionProps {
  profileId: string;
  customerId: string;
  currency: Currency;
  language: StatementLanguage;
}

export function StatementLinkSection({ profileId, customerId, currency, language }: StatementLinkSectionProps) {
  const { t, language: uiLanguage } = useLanguage();
  const showToast = useToast();
  const titleId = useId();
  const links = useStatementLinks(profileId, customerId, true);
  const actions = useStatementLinkActions(profileId, customerId);
  const [confirming, setConfirming] = useState(false);
  const link = links.data?.find((l) => l.currency === currency);
  const failed = () => showToast(t('hosted.ledger.statement.link.failed'), { tone: 'error' });

  const copy = async (current: StatementLink) => {
    try {
      await navigator.clipboard.writeText(current.url);
      showToast(t('hosted.ledger.statement.link.copied'), { tone: 'info' });
    } catch {
      failed();
    }
  };
  const restore = (current: StatementLink) =>
    actions.restore.mutate(current.id, {
      onError: (error) => showToast(t(isGoneForGood(error) ? 'hosted.ledger.statement.link.restoreFailed' : 'hosted.ledger.statement.link.failed'), { tone: 'error' }),
    });
  const turnOff = (current: StatementLink) =>
    actions.turnOff.mutate(current.id, {
      onSuccess: () => {
        setConfirming(false);
        showToast(t('hosted.ledger.statement.link.offDone'), { tone: 'info', motion: 'undo', action: { label: t('hosted.ledger.statement.link.undo'), onAction: () => restore(current) } });
      },
      onError: failed,
    });

  return (
    <section className="hp-statement-link" aria-labelledby={titleId}>
      <h3 id={titleId} className="hp-statement-link-title">
        {t('hosted.ledger.statement.link.title')}
      </h3>
      {links.isSuccess && !link && (
        <div className="hp-statement-link-row">
          <span className="hp-statement-link-status">{t('hosted.ledger.statement.link.none')}</span>
          <Button type="button" variant="secondary" size="sm" isLoading={actions.create.isPending} onClick={() => actions.create.mutate({ currency, language }, { onError: failed })}>
            {t('hosted.ledger.statement.link.create')}
          </Button>
        </div>
      )}
      {link && !confirming && (
        <div className="hp-statement-link-row">
          <span className="hp-chip hp-statement-link-on">{t('hosted.ledger.statement.link.on')}</span>
          <span className="hp-statement-link-meta">{t('hosted.ledger.statement.link.meta', { count: link.openCount, date: formatDay(link.createdAt.slice(0, 10), uiLanguage) })}</span>
          <span className="hp-statement-link-actions">
            <Button type="button" variant="secondary" size="sm" onClick={() => void copy(link)}>
              {t('hosted.ledger.statement.link.copy')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(true)}>
              {t('hosted.ledger.statement.link.off')}
            </Button>
          </span>
        </div>
      )}
      {link && confirming && (
        <div className="hp-statement-link-row">
          <span className="hp-statement-link-status">{t('hosted.ledger.statement.link.confirm')}</span>
          <span className="hp-statement-link-actions">
            <Button type="button" variant="secondary" size="sm" onClick={() => setConfirming(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" variant="danger" size="sm" isLoading={actions.turnOff.isPending} onClick={() => turnOff(link)}>
              {t('hosted.ledger.statement.link.off')}
            </Button>
          </span>
        </div>
      )}
    </section>
  );
}

/** A restore the server refuses for good: the 10 minutes passed, or a newer link is on. */
function isGoneForGood(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 404) return true;
  const reason = apiErrorReason(error);
  return reason === 'RESTORE_WINDOW_PASSED' || reason === 'STATEMENT_LINK_REPLACED';
}
