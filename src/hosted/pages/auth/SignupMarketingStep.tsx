import { useEffect, useId, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { MegaphoneIcon, MegaphoneRtlIcon, TagIcon } from '../../../components/icons/generated';
import { useDirection, useT } from '../../../lib/i18n/core';
import type { Me } from '../../api/client';
import { Scene } from '../../components/Scene';
import { useToast } from '../../components/Toast';
import { ME_KEY } from '../../session/me';
import { answerMarketingAsk, markMarketingAskShown } from './marketingAsk';

/**
 * MUT-2378 (epic MUT-2316, wireframe A): the one more ask about marketing emails, between the sign-up and its first
 * setup step, only while `GET /v1/me` says `marketingEmailAsk.due`. Two buttons of equal weight; a tap goes on at once
 * and saves behind. The art is decoration: the tall crop beside the text, the wide one once the halves stack.
 */
export function SignupMarketingStep({ email, onDone }: { email: string; onDone: () => void }) {
  const t = useT();
  const ids = useId();
  const direction = useDirection();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shown = useRef(false);
  const answered = useRef(false);
  const Megaphone = direction === 'rtl' ? MegaphoneRtlIcon : MegaphoneIcon;

  useEffect(() => {
    headingRef.current?.focus();
    // Once per step, also under StrictMode's double effect
    if (shown.current) return;
    shown.current = true;
    markMarketingAskShown();
    queryClient.setQueryData<Me>(ME_KEY, (current) => {
      if (!current) return current;
      const answered = { ...current };
      delete answered.marketingEmailAsk;
      return answered;
    });
  }, [queryClient]);

  function answer(step: 'accept' | 'decline') {
    if (answered.current) return;
    answered.current = true;
    void answerMarketingAsk(step).then((saved) => {
      if (!saved && step === 'accept') showToast(t('hosted.signup.ask.saveFailed'), { tone: 'error' });
    });
    onDone();
  }

  const titleId = `${ids}-title`;
  const [beforeEmail = '', afterEmail = ''] = t('hosted.signup.ask.to', { email: '\u0000' }).split('\u0000');
  return (
    <section className="hp-card hp-signin-card hp-signup-ask" aria-labelledby={titleId}>
      <div className="hp-signup-ask-art">
        <Scene name="marketing-ask-tall" className="hp-signup-ask-tall" />
        <Scene name="marketing-ask" className="hp-signup-ask-wide" />
      </div>
      <div>
        <h1 id={titleId} ref={headingRef} tabIndex={-1}>
          {t('hosted.signup.ask.title')}
        </h1>
        <ul className="hp-signup-ask-list">
          <li>
            <Megaphone size={20} />
            {t('hosted.signup.ask.news')}
          </li>
          <li>
            <TagIcon size={20} />
            {t('hosted.signup.ask.offers')}
          </li>
        </ul>
        <p className="hp-setup-lead hp-signup-ask-to">
          {beforeEmail}
          <bdi dir="ltr">{email}</bdi>
          {afterEmail}
        </p>
        <div className="hp-signup-ask-actions">
          <button type="button" className="btn btn-secondary btn-md" onClick={() => answer('accept')}>
            {t('hosted.signup.ask.yes')}
          </button>
          <button type="button" className="btn btn-secondary btn-md" onClick={() => answer('decline')}>
            {t('hosted.signup.ask.no')}
          </button>
        </div>
      </div>
    </section>
  );
}
