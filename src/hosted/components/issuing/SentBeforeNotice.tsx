import { useEffect, useRef } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { OfflineIcon, PendingIcon, SuccessIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, type IssuedDocType } from '../../api/client';
import type { useSentBefore } from '../../data/sentIssues';

/** MUT-2829: what became of a document sent before this form opened, whose answer never came. */
export function SentBeforeNotice({ profileId, before, typeLabel, onLeave }: { profileId: string; before: ReturnType<typeof useSentBefore>; typeLabel: (docType: IssuedDocType) => string; onLeave: () => void }) {
  const { t } = useLanguage();
  const first = useRef<HTMLDivElement>(null);
  const shown = before.landed.length > 0;
  useEffect(() => {
    if (shown) first.current?.focus();
  }, [shown]);

  if (before.error) {
    const offline = !(before.error instanceof ApiError) || before.error.status === 0;
    return (
      <div className="hp-banner hp-banner-error" role="alert" data-testid="sent-before-unreachable">
        <OfflineIcon className="hp-banner-icon" />
        <div className="hp-lapse-banner-body">
          <p>{t(offline ? 'hosted.issue.refusals.OFFLINE' : 'hosted.states.unreachable.title')}</p>
          <div className="hp-lapse-banner-actions">
            <Button type="button" size="sm" variant="secondary" onClick={before.askAgain} isLoading={before.asking} keepLabelWhileLoading>
              {t('hosted.issue.fx.tryAgain')}
            </Button>
          </div>
        </div>
      </div>
    );
  }
  if (before.running) {
    return (
      <div className="hp-banner hp-banner-info" role="status" data-testid="sent-before-running">
        <PendingIcon className="hp-banner-icon" />
        <p>{t('hosted.issue.refusals.IN_PROGRESS')}</p>
      </div>
    );
  }
  return before.landed.map(({ kind, document }, i) => {
    const name = `${typeLabel(document.docType)} ${document.displayNumber ?? document.number}`;
    return (
      <div key={document.id} ref={i === 0 ? first : undefined} tabIndex={-1} className="hp-banner hp-banner-ok" role="status" data-testid="sent-before-landed">
        <SuccessIcon className="hp-banner-icon" />
        <div className="hp-lapse-banner-body">
          <p>{kind === 'issued' ? t('hosted.issue.issuedTitle', { document: name }) : `${t('hosted.lookalike.saved')} · ${name}`}</p>
          <div className="hp-lapse-banner-actions">
            <Link to={`/p/${profileId}/documents/issued/${document.id}` as never} onClick={onLeave}>
              {t('hosted.papers.open')}
            </Link>
          </div>
        </div>
      </div>
    );
  });
}
