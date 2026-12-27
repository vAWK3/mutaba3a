import { useLanguage } from '../../../../lib/i18n/core';
import { ErrorIcon } from '../../../../components/icons/generated';
import { goToIdentityPage } from './identityPage';
import type { ProofRefusal } from './newAccountProof';

const REFUSAL_TEXT = {
  otherAddress: 'hosted.barmajiyat.error.otherAddress',
  expired: 'hosted.barmajiyat.error.state_invalid',
  unverified: 'hosted.barmajiyat.error.unverified',
  alreadyLinked: 'hosted.barmajiyat.error.alreadyLinked',
} as const;

/** "Continue with Barmajiyat", with why the last one was refused. `next` is the page that gets the proof back. */
export function BarmajiyatSignUp({ next, refusal = null, onLeave }: { next?: string; refusal?: ProofRefusal | null; onLeave?: () => void }) {
  const { t, language } = useLanguage();
  return (
    <>
      {refusal && (
        <p className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(REFUSAL_TEXT[refusal.kind], refusal.kind === 'otherAddress' ? { masked: `⁨${refusal.maskedEmail}⁩` } : undefined)}</span>
        </p>
      )}
      <button
        type="button"
        className="btn btn-primary btn-md hp-block"
        onClick={() => {
          onLeave?.();
          goToIdentityPage({ mode: 'signin', locale: language, next });
        }}
      >
        {t('hosted.barmajiyat.button')}
      </button>
    </>
  );
}
