import { useEffect, useRef } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { OfflineIcon, PendingIcon, SuccessIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, type IssuedDocType } from '../../api/client';
import type { useSentIssues } from '../../data/sentIssues';

/** MUT-2829: what became of a document sent before this form opened, whose answer never came. */
export function SentBeforeNotice({ id, profileId, before, typeLabel, onLeave }: { id: string; profileId: string; before: ReturnType<typeof useSentIssues>; typeLabel: (docType: IssuedDocType) => string; onLeave: () => void }) {
  const { t } = useLanguage();
  const region = useRef<HTMLDivElement>(null);
  const says = before.error ? 'error' : before.running ? 'running' : before.landed.map((l) => l.document.id).join();
  // The form may be scrolled to its end, beside Issue: unseen, a press that was held would look like one that failed.
  useEffect(() => {
    if (says) region.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [says]);
  // The live region is there before its words, so a screen reader says them without the focus moving.
  return (
    <div ref={region} id={id} role="status" className="hp-issue-sent-before">
      <What {...{ profileId, before, typeLabel, onLeave, t }} />
    </div>
  );
}

function What({ profileId, before, typeLabel, onLeave, t }: Omit<Parameters<typeof SentBeforeNotice>[0], 'id'> & { t: (key: string, values?: Record<string, string>) => string }) {
  if (before.error) {
    const offline = !(before.error instanceof ApiError) || before.error.status === 0;
    return (
      <div className="hp-banner hp-banner-error" data-testid="sent-before-unreachable">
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
      <div className="hp-banner hp-banner-info" data-testid="sent-before-running">
        <PendingIcon className="hp-banner-icon" />
        <p>{t('hosted.issue.refusals.IN_PROGRESS')}</p>
      </div>
    );
  }
  return before.landed.map(({ kind, document }) => {
    const name = `${typeLabel(document.docType)} ${document.displayNumber ?? document.number}`;
    return (
      <div key={document.id} className="hp-banner hp-banner-ok" data-testid="sent-before-landed">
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
