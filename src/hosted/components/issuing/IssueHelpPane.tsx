import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { AccountantIcon, BackIcon, SupportIcon } from '../../../components/icons/generated';
import { APP_VERSION } from '../../../lib/appVersion';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { CONVERSATIONS_KEY, useConversationsOn, useProfileConversations } from '../../conversations/useConversations';
import { conversationsApi } from '../../conversations/conversationsApi';
import { ACCOUNTANT_BODY_MAX, accountantOptions, helpDraftText, helpTargets, supportCategoryOf, type HelpDraftInput, type HelpTarget } from '../../data/issueHelp';
import type { HelpKind } from '../../data/issueRefusals';
import { lastReportedEventId } from '../../observability/errorReporting';
import { SUPPORT_BODY_MAX } from '../../support/categories';
import { buildContextPack } from '../../support/contextPack';
import { recentRequestIds } from '../../support/requestIds';
import { supportApi } from '../../support/supportApi';
import { SUPPORT_KEY, useSupportEnabled } from '../../support/useSupport';

/**
 * MUT-1952 part 2 (ADR-560, Basel 2026-12-14): Ask for help on a refused issue, a pane that swaps the drawer's body (the form
 * stays mounted underneath, so the draft is kept). The message is the person's own editable text: the draft summary, the
 * code and the reference. It goes to the accountant when the profile has one (a conversation message that marks itself as
 * a help request, so the accountant's push is urgent), else to MTB3A support (a ticket with the error code and the request
 * id); a system fault goes to both. Nothing is sent before the person's tap; a half-sent ask retries only the side that failed.
 */
export interface IssueHelpPaneProps {
  profileId: string;
  /** The refusal's code, as the server wrote it (ALLOCATION_HELD). */
  code: string;
  /** The analytics value of the code (lower case, the contract's list). */
  analyticsCode: string;
  requestId: string | null;
  kind: HelpKind;
  /** What the draft says; the lines are already formatted. */
  draft: Omit<HelpDraftInput, 'code' | 'requestId' | 'withDraft'>;
  formId: string;
  title: string;
  onBack: () => void;
  onPendingChange: (pending: boolean) => void;
}

type Failure = 'ended' | 'limited' | 'offline' | 'other';
const failureOf = (error: unknown): Failure => (error instanceof ApiError ? (error.code === 'THREAD_ENDED' ? 'ended' : error.status === 429 ? 'limited' : error.code === 'NETWORK' ? 'offline' : 'other') : 'other');

export function IssueHelpPane(props: IssueHelpPaneProps) {
  const { t, language } = useLanguage();
  const queryClient = useQueryClient();
  const pathname = useLocation({ select: (location) => location.pathname });
  const supportOn = useSupportEnabled();
  const threadsOn = useConversationsOn();
  const list = useProfileConversations(props.profileId);
  const options = threadsOn ? accountantOptions(list.data) : [];
  const [picked, setPicked] = useState(0);
  const [switched, setSwitched] = useState(false);
  const [ended, setEnded] = useState(false);
  const accountantAvailable = options.length > 0 && !ended;
  const targets = helpTargets(props.kind, accountantAvailable, switched || ended, supportOn);
  const both = targets.length === 2;
  const to = both ? 'both' : (targets[0] ?? 'support');

  const [withDraft, setWithDraft] = useState(true);
  const words = {
    head: (v: { docType: string; customer: string; amount: string }) => t('hosted.issue.help.head', v),
    headNoCustomer: (v: { docType: string; amount: string }) => t('hosted.issue.help.headNoCustomer', v),
    code: (v: { code: string }) => t('hosted.issue.help.code', v),
    reference: (v: { requestId: string }) => t('hosted.issue.help.reference', v),
    line: (v: { line: string; amount: string }) => t('hosted.issue.help.line', v),
  };
  const generated = (attach: boolean) => helpDraftText({ ...props.draft, code: props.code, requestId: props.requestId, withDraft: attach }, words);
  const [text, setText] = useState(() => generated(true));
  const edited = text !== generated(withDraft);
  const [done, setDone] = useState<ReadonlySet<HelpTarget>>(new Set());
  const [failure, setFailure] = useState<Failure | null>(null);
  const [sending, setSending] = useState(false);
  const keys = useRef<Record<HelpTarget, string>>({ accountant: crypto.randomUUID(), support: crypto.randomUUID() });

  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || targets.length === 0) return;
    opened.current = true;
    void trackPortal('issue_help_opened', { code: props.analyticsCode, to });
  }, [targets.length, to, props.analyticsCode]);

  const toggleAttach = (on: boolean) => {
    setWithDraft(on);
    setText(generated(on));
  };

  const sendAccountant = async () => {
    const option = options[Math.min(picked, options.length - 1)]!;
    const body = text.trim().slice(0, ACCOUNTANT_BODY_MAX);
    const id = option.kind === 'thread' ? option.id : (await conversationsApi.start(props.profileId, option.grantId, keys.current.accountant)).id;
    await conversationsApi.write(id, body, keys.current.accountant, { code: props.code, ...(props.requestId ? { requestId: props.requestId } : {}) });
    void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
  };

  const sendSupport = async () => {
    const pack = buildContextPack({ appVersion: APP_VERSION, pathname, requestIds: recentRequestIds(), lastErrorId: lastReportedEventId(), errorCode: props.code, ...(props.requestId ? { errorRequestId: props.requestId } : {}) });
    await supportApi.open({ category: supportCategoryOf(props.code), body: text.trim().slice(0, SUPPORT_BODY_MAX), context: pack, profileId: props.profileId }, keys.current.support);
    void queryClient.invalidateQueries({ queryKey: SUPPORT_KEY });
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (sending || text.trim() === '') return;
    setSending(true);
    props.onPendingChange(true);
    setFailure(null);
    const finished = new Set(done);
    let firstFailure: Failure | null = null;
    for (const target of targets.filter((x) => !done.has(x))) {
      try {
        await (target === 'accountant' ? sendAccountant() : sendSupport());
        finished.add(target);
        void trackPortal('issue_help_sent', { code: props.analyticsCode, to: both ? 'both' : target, with_draft: withDraft, edited });
      } catch (error) {
        const reason = failureOf(error);
        firstFailure ??= reason;
        void trackPortal('issue_help_not_sent', { code: props.analyticsCode, to: target, reason });
        // The accountant's access ended: the message falls to support (when it is on), the person taps Send again.
        if (target === 'accountant' && reason === 'ended') setEnded(true);
      }
    }
    setDone(finished);
    setFailure(firstFailure);
    setSending(false);
    props.onPendingChange(false);
  };

  const allSent = targets.length > 0 && targets.every((x) => done.has(x));
  const canSwitch = props.kind !== 'system' && accountantAvailable && supportOn && !ended;

  return (
    <section className="hp-issue-help" data-testid="issue-help">
      <Button type="button" variant="ghost" size="sm" className="hp-issue-back" onClick={props.onBack} data-testid="issue-help-back">
        <BackIcon className="hp-issue-back-icon" />
        {props.title}
      </Button>
      <form id={props.formId} onSubmit={(event) => void send(event)} noValidate className="hp-issue-help-form">
        {targets.map((target) => (
          <p key={target} className="hp-issue-help-to" data-testid={`issue-help-to-${target}`}>
            {target === 'accountant' ? <AccountantIcon className="hp-banner-icon" /> : <SupportIcon className="hp-banner-icon" />}
            <span>
              {target === 'support' ? t('hosted.issue.help.toSupport') : options.length > 1 ? null : t('hosted.issue.help.toAccountant')}
              {target === 'accountant' && options.length === 1 && options[0]!.name ? (
                <>
                  {' '}
                  <bdi dir="auto">{options[0]!.name}</bdi>
                </>
              ) : null}
            </span>
            {done.has(target) && <span role="status">{t('hosted.issue.help.sent')}</span>}
          </p>
        ))}
        {targets.includes('accountant') && options.length > 1 && (
          <div role="radiogroup" className="hp-issue-help-pick">
            {options.map((option, index) => (
              <label key={option.kind === 'thread' ? option.id : option.grantId}>
                <input type="radio" name={`${props.formId}-who`} checked={picked === index} onChange={() => setPicked(index)} />{' '}
                <bdi dir="auto">{t('hosted.issue.help.toNamed', { name: option.name ?? '' })}</bdi>
              </label>
            ))}
          </div>
        )}
        <textarea
          className="input"
          dir="auto"
          rows={8}
          value={text}
          maxLength={SUPPORT_BODY_MAX}
          aria-label={t('hosted.support.banner.ask')}
          disabled={allSent}
          onChange={(event) => setText(event.target.value)}
          data-testid="issue-help-text"
        />
        <label className="hp-issue-help-attach">
          <input type="checkbox" checked={withDraft} disabled={allSent} onChange={(event) => toggleAttach(event.target.checked)} data-testid="issue-help-attach" /> {t('hosted.issue.help.attach')}
        </label>
        {ended && <p role="status">{t('hosted.issue.help.ended')}</p>}
        {canSwitch && !allSent && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setSwitched((on) => !on)} data-testid="issue-help-switch">
            {switched ? t('hosted.issue.help.toAccountant') : t('hosted.issue.help.askSupportInstead')}
          </Button>
        )}
        {failure && (
          <p className="input-error-message" role="alert" data-testid="issue-help-failed">
            {t('hosted.support.err.send')}
          </p>
        )}
        {allSent && (
          <p role="status" data-testid="issue-help-sent" lang={language}>
            {t('hosted.issue.help.sent')}
          </p>
        )}
      </form>
    </section>
  );
}
