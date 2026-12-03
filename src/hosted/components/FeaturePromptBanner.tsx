import { useEffect, useRef } from 'react';
import { TipIcon } from '../../components/icons/generated';
import { isGuideId } from '../../content/guides';
import { useT } from '../../lib/i18n/core';
import { trackPrompt } from '../analytics/portalAnalytics';
import { useAnswerFeaturePrompt, useFeaturePrompt } from '../data/featurePromptQueries';
import { useAccountDrawers } from '../shell/AccountDrawers';

/**
 * MUT-611 (ADR-384; layout picked by Basel on 2026-11-27): the one well-timed prompt about a feature the person would
 * use, as the page-notice banner at the top of Home. One line (the copy deck's `tips.<id>.title`), "Show me how" (only
 * when the server named a guide that exists here; it opens the guide's drawer) and "Not now". Each answer ends the prompt
 * for good on every device, so it shows once. The server decides whether and which; this only draws and answers.
 */
export function FeaturePromptBanner() {
  const query = useFeaturePrompt();
  const prompt = query.data?.prompt;
  return prompt ? <Banner id={prompt.id} promptKey={prompt.key} guideId={prompt.guideId} /> : null;
}

function Banner({ id, promptKey, guideId }: { id: string; promptKey: string; guideId: string | null }) {
  const t = useT();
  const { openGuide } = useAccountDrawers();
  const answer = useAnswerFeaturePrompt();
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (shown.current === id) return;
    shown.current = id;
    trackPrompt('prompt_shown', id);
  }, [id]);

  const guide = guideId !== null && isGuideId(guideId) ? guideId : null;
  return (
    <section className="hp-banner hp-banner-info hp-feature-prompt" aria-label={t(`hosted.tips.${id}.title`)}>
      <TipIcon size={20} className="hp-feature-prompt-icon" />
      <p className="hp-feature-prompt-title">{t(`hosted.tips.${id}.title`)}</p>
      <div className="hp-feature-prompt-actions">
        {guide && (
          <button
            type="button"
            className="hp-link-button press"
            onClick={() => {
              trackPrompt('prompt_answered', id, 'show_me');
              answer.mutate({ key: promptKey, answer: 'accept' });
              openGuide(guide);
            }}
          >
            {t('hosted.tips.showMe')}
          </button>
        )}
        <button
          type="button"
          className="hp-link-button press"
          onClick={() => {
            trackPrompt('prompt_answered', id, 'not_now');
            answer.mutate({ key: promptKey, answer: 'stop' });
          }}
        >
          {t('hosted.tips.notNow')}
        </button>
      </div>
    </section>
  );
}
