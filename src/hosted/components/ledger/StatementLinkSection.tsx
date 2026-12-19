import { useId, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason, type Currency } from '../../api/client';
import { useStatementLinkActions, useStatementLinks, type StatementLanguage, type StatementLink } from '../../data/statementLinks';
import { trackPayMethodsChanged } from '../../analytics/payMethodsAnalytics';
import { hasBank, showsPayMethods } from '../../data/payMethodRules';
import { useCustomerPayMethods, usePayMethods } from '../../data/payMethodQueries';
import { formatDay } from '../../format/dates';
import { useMe } from '../../session/me';
import { RequestPayMethods } from '../payMethods/RequestPayMethods';
import { InPlaceConfirm } from '../InPlaceConfirm';
import { useToast } from '../Toast';

/**
 * MUT-665 (ADR-355 point 9): the live statement link for this client in the chosen currency. Owner only and on the
 * PDF formats only; the drawer decides when it shows. No link: Create link. On: its open count and date, Copy link,
 * and Turn off behind the in-place confirm (DESIGN.md › Destructive confirm), then an Undo toast with the wireframe's 6 s
 * drain bar (the server allows Undo for 10 minutes while no newer link exists). Printing never makes a link.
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
  // MUT-2277: this send's ways to pay. The ticks start as the customer's (else the business's); a Copy or Create stores them on the link.
  const me = useMe();
  const profile = me.profiles.find((p) => p.id === profileId) ?? null;
  const waysOn = profile !== null && showsPayMethods(profile, me.user.features);
  const business = usePayMethods(profileId, waysOn);
  const customerWays = useCustomerPayMethods(profileId, customerId, waysOn && business.isSuccess);
  const [override, setOverride] = useState<ReadonlySet<string> | null>(null);
  const resolved = customerWays.data?.payMethodIds ?? null;
  const ticked: ReadonlySet<string> | null = override ?? (resolved ? new Set(resolved) : null);
  const toggleWay = (id: string) => {
    if (!ticked) return;
    const next = new Set(ticked);
    if (!next.delete(id)) next.add(id);
    setOverride(next);
  };
  /** The send's ticks, as the call names them: absent while the ways do not exist (a plain make-or-get), `[]` for none. */
  const waysBody = (): { payMethodIds?: string[] } => {
    if (!ticked || !business.data) return {};
    const ids = [...ticked];
    if (override) trackPayMethodsChanged({ scope: 'request', count: ids.length, hasBank: hasBank(business.data, ids) });
    return { payMethodIds: ids };
  };
  const link = links.data?.find((l) => l.currency === currency);
  const failed = () => showToast(t('hosted.ledger.statement.link.failed'), { tone: 'error' });

  const copy = async (current: StatementLink) => {
    try {
      // A Copy is a send: naming the ticks stores them on the live link (the latest send wins).
      const body = waysBody();
      const sent = body.payMethodIds ? await actions.create.mutateAsync({ currency, language, ...body }) : current;
      await navigator.clipboard.writeText(sent.url);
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
        showToast(t('hosted.ledger.statement.link.offDone'), { tone: 'info', motion: 'undo', drain: true, action: { label: t('hosted.ledger.statement.link.undo'), onAction: () => restore(current) } });
      },
      onError: failed,
    });

  return (
    <section className="hp-statement-link" aria-labelledby={titleId}>
      <h3 id={titleId} className="hp-statement-link-title">
        {t('hosted.ledger.statement.link.title')}
      </h3>
      {profile && (link || links.isSuccess) && <RequestPayMethods profile={profile} ticked={ticked} onToggle={toggleWay} disabled={actions.create.isPending} />}
      {links.isSuccess && !link && (
        <div className="hp-statement-link-row">
          <span className="hp-statement-link-status">{t('hosted.ledger.statement.link.none')}</span>
          <Button type="button" variant="secondary" size="sm" isLoading={actions.create.isPending} onClick={() => actions.create.mutate({ currency, language, ...waysBody() }, { onError: failed })}>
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
        <InPlaceConfirm
          appearance="row"
          message={t('hosted.ledger.statement.link.confirm')}
          cancelLabel={t('common.cancel')}
          confirmLabel={t('hosted.ledger.statement.link.off')}
          busy={actions.turnOff.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={() => turnOff(link)}
        />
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
