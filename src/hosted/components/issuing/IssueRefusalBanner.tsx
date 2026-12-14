import { useEffect, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import { copyToClipboard } from '../../../lib/utils';

/**
 * MUT-1952 part 2 (wireframe option A, DESIGN.md's banner slot): a refused issue's line, its actions, Ask for help, the
 * Tax Authority's own text behind «Show original error» (collapsed) and the reference with Copy. The form and the footer
 * do not move. A choice that cannot be undone (cancel the invoice, issue without a number) asks once: the action's own
 * label as a question, then the label to confirm. Nothing here sends anything by itself.
 */
export interface BannerAction {
  id: string;
  label: string;
  /** A link instead of a button (opens in a new tab: the draft stays in this one). */
  to?: string;
  onClick?: () => void;
  /** Asks once before it runs. */
  confirm?: boolean;
  primary?: boolean;
  busy?: boolean;
  /** Seconds to wait before the action is enabled (a rate limit's Retry-After). */
  waitSeconds?: number | null;
}

export interface IssueRefusalBannerProps {
  tone: 'error' | 'warning';
  icon: ReactNode;
  message: string;
  actions: readonly BannerAction[];
  /** Ask for help (the shared label), or null when there is nobody to ask. */
  onAsk: (() => void) | null;
  /** The button's own word where it is more exact than Ask for help (a held number: Ask the accountant). */
  askLabel?: string | undefined;
  /** The Tax Authority's own text, untranslated. */
  original: string | null;
  requestId: string | null;
  /** Called with an action's id when it is tapped (for the count), after any confirm. */
  onAction: (id: string) => void;
  onShowOriginal: () => void;
}

/** A countdown in whole seconds, from `seconds` to 0; null stays 0. */
function useCountdown(seconds: number | null | undefined): number {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!seconds) return;
    const timer = window.setInterval(() => setElapsed((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [seconds]);
  return Math.max(0, (seconds ?? 0) - elapsed);
}

export function IssueRefusalBanner(props: IssueRefusalBannerProps) {
  const t = useT();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const confirmAction = props.actions.find((a) => a.id === confirming);
  const run = (action: BannerAction) => {
    if (action.confirm && confirming !== action.id) {
      setConfirming(action.id);
      return;
    }
    setConfirming(null);
    props.onAction(action.id);
    action.onClick?.();
  };
  return (
    <div className={`hp-banner hp-banner-${props.tone} hp-issue-refusal`} data-testid="issue-refusal-banner">
      {props.icon}
      <div>
        <p role="alert" aria-live="assertive" data-refusal="" data-testid="issue-refusal">
          {props.message}
        </p>
        {confirmAction ? (
          <div className="hp-rate-actions" data-testid="issue-refusal-confirm">
            <span>{t('hosted.issue.refusals.actions.confirm', { action: confirmAction.label })}</span>
            <Button type="button" size="sm" isLoading={confirmAction.busy} keepLabelWhileLoading onClick={() => run(confirmAction)} data-testid={`issue-action-${confirmAction.id}-confirm`}>
              {confirmAction.label}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setConfirming(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        ) : (
          <div className="hp-rate-actions">
            {props.actions.map((action) => (
              <ActionButton key={action.id} action={action} onRun={() => run(action)} onLink={() => props.onAction(action.id)} />
            ))}
            {props.onAsk && (
              <Button type="button" size="sm" variant="ghost" className="hp-banner-ask" onClick={props.onAsk} data-testid="issue-ask-help">
                {props.askLabel ?? t('hosted.support.banner.ask')}
              </Button>
            )}
          </div>
        )}
        {props.original && (
          <details className="hp-issue-original" onToggle={(e) => e.currentTarget.open && props.onShowOriginal()} data-testid="issue-original">
            <summary>{t('hosted.issue.refusals.actions.showOriginal')}</summary>
            <p dir="auto" data-testid="issue-original-text">
              {props.original}
            </p>
          </details>
        )}
        {props.requestId && (
          <p className="hp-issue-reference" data-testid="issue-reference">
            {t('hosted.issue.reference')} <bdi dir="ltr">{props.requestId}</bdi>{' '}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void copyToClipboard(props.requestId!).then((ok) => setCopied(ok))}
              data-testid="issue-reference-copy"
            >
              {copied ? t('hosted.copyField.copied') : t('hosted.copyField.copy')}
            </Button>
          </p>
        )}
      </div>
    </div>
  );
}

function ActionButton({ action, onRun, onLink }: { action: BannerAction; onRun: () => void; onLink: () => void }) {
  const left = useCountdown(action.waitSeconds);
  if (action.to) {
    return (
      <Link className="btn btn-secondary btn-sm" to={action.to} target="_blank" rel="noopener noreferrer" onClick={onLink} data-testid={`issue-action-${action.id}`}>
        {action.label}
      </Link>
    );
  }
  return (
    <Button type="button" size="sm" variant={action.primary ? 'primary' : 'secondary'} isLoading={action.busy} keepLabelWhileLoading disabled={left > 0} onClick={onRun} data-testid={`issue-action-${action.id}`}>
      {action.label}
    </Button>
  );
}
