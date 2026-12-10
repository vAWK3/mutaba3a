import { useCallback, useId, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { BlockingDialog } from '../../../components/ui/BlockingDialog';
import { ApiError, api, type Me } from '../../api/client';
import { LanguageControl, Wordmark } from '../../components/Brand';
import { ErrorIcon } from '../../../components/icons/generated';
import { ME_KEY } from '../../session/me';
import { useSignOut } from '../../session/useSignOut';
import { SUPPORT_EMAIL, TERMS_CLIENT_RELEASE, termsHref, termsLanguageOf } from '../../terms';
import { TermsEnglishNote } from '../../components/TermsEnglishNote';

/**
 * MUT-324 (ADR-102, D1, D6): stands in front of the portal when the person's
 * latest acceptance is older than the current terms. They read the exact
 * version (a new tab), then agree, or leave: signing out, or writing to us to
 * take their records or close the account. Nobody is held away from their data.
 * If the terms change while the step is open, it names the new version and says
 * so before anyone agrees: whether a /v1/me refetch brings it (returning from the
 * Read tab) or the server refuses the old one (409 TERMS_VERSION_STALE names it,
 * so a failed refetch can't leave the step resending the stale version).
 */
export function TermsUpdatePage({ version }: { version: string }) {
  return (
    <div className="hp-signin">
      <header className="hp-signin-top">
        <LanguageControl source="first_run" />
      </header>
      <main className="hp-signin-body">
        <Wordmark />
        <div className="hp-card hp-signin-card">
          <TermsUpdateStep version={version} heading={(title) => <h1>{title}</h1>} />
        </div>
      </main>
    </div>
  );
}

/**
 * MUT-346: the same step when the terms change while the portal is open. It asks in a dialog above
 * the portal, which stays mounted but unreachable behind it, so an open drawer keeps its draft and
 * gets focus back once the person agrees. Signing out or writing to us stay the ways out.
 */
export function TermsUpdateDialog({ version }: { version: string }) {
  const titleId = useId();
  return (
    <BlockingDialog labelledBy={titleId} className="hp-card hp-signin-card hp-terms-dialog">
      <TermsUpdateStep version={version} heading={(title) => <h2 id={titleId}>{title}</h2>} />
    </BlockingDialog>
  );
}

function TermsUpdateStep({ version: current, heading }: { version: string; heading: (title: string) => ReactNode }) {
  const t = useT();
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<'failed' | 'changed' | 'signOutFailed' | null>(null);
  // Said in the step's own banner: in the dialog, a toast would sit behind it in the inert app (MUT-346 review)
  const onSignOutFailed = useCallback(() => setProblem('signOutFailed'), []);
  const { signOut, signingOut } = useSignOut({ onFailed: onSignOutFailed });
  // The version this step shows and accepts. A different one from /v1/me is a change the person
  // must be told about, adjusted during render (not in an effect, react-hooks v7).
  const [version, setVersion] = useState(current);
  const [seen, setSeen] = useState(current);
  if (current !== seen) {
    setSeen(current);
    if (current !== version) {
      setVersion(current);
      setProblem('changed');
    }
  }
  const link = termsHref(language, version);
  // The address is a link inside the sentence, so the sentence is split at its {email}
  const [beforeEmail, afterEmail = ''] = t('hosted.terms.decline').split('{email}');

  async function agree() {
    if (saving) return;
    setSaving(true);
    setProblem(null);
    try {
      const terms = await api.acceptTerms({ version, locale: termsLanguageOf(language), clientRelease: TERMS_CLIENT_RELEASE });
      // A /v1/me already in flight was asked before this acceptance; it must not undo it
      await queryClient.cancelQueries({ queryKey: ME_KEY });
      queryClient.setQueryData<Me>(ME_KEY, (current) => current && { ...current, terms });
    } catch (error) {
      const changed = error instanceof ApiError && error.code === 'TERMS_VERSION_STALE';
      if (changed) {
        const named = (error.details as { current?: unknown } | null)?.current;
        if (typeof named === 'string') setVersion(named);
        await queryClient.invalidateQueries({ queryKey: ME_KEY });
      }
      setProblem(changed ? 'changed' : 'failed');
      setSaving(false);
    }
  }

  return (
    <>
      {heading(t('hosted.terms.title'))}
      <p className="hp-setup-lead">{t('hosted.terms.lead')}</p>
      {problem && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(problem === 'changed' ? 'hosted.terms.changed' : problem === 'signOutFailed' ? 'hosted.auth.signOutFailed' : 'hosted.terms.failed')}</span>
        </div>
      )}
      {link && (
        <p>
          <a href={link} target="_blank" rel="noopener">
            {t('hosted.terms.read')}
          </a>
          <TermsEnglishNote />
        </p>
      )}
      <button type="button" className="btn btn-primary btn-md hp-block" disabled={saving || signingOut} aria-busy={saving} onClick={() => void agree()}>
        {saving && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
        <span>{t(saving ? 'hosted.terms.agreeing' : 'hosted.terms.agree')}</span>
      </button>
      <button type="button" className="btn btn-secondary btn-md hp-block" disabled={saving || signingOut} onClick={() => void signOut()}>
        {t('hosted.auth.signOut')}
      </button>
      <p className="hp-field-hint">
        {beforeEmail}
        <a href={`mailto:${SUPPORT_EMAIL}`}>
          <bdi>{SUPPORT_EMAIL}</bdi>
        </a>
        {afterEmail}
      </p>
    </>
  );
}
