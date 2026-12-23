import { useId, type ReactNode, type Ref } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import { privacyHref, termsHref } from '../terms';
import { TermsEnglishNote } from './TermsEnglishNote';

/**
 * MUT-2319 (epic MUT-2316, ADR-724): the sign-up screen's two boxes. The first is required (the Terms of service and the
 * Privacy policy, each linked to the exact version in a new tab); the second is marketing email, optional and never
 * pre-ticked. A controlled pair: the form owns the answers, its Next button, and the line shown when the first is missing.
 * Copy: `.claude/designs/mut-2316/mut-2317-copy.md` (approved 2026-12-20).
 */
export interface ConsentBoxesProps {
  /** The version the terms link opens (the current one); empty opens the latest. */
  termsVersion: string | null;
  terms: boolean;
  marketing: boolean;
  onTerms: (ticked: boolean) => void;
  onMarketing: (ticked: boolean) => void;
  /** The required box is missing: its message shows and the box is marked invalid. */
  termsMissing?: boolean;
  disabled?: boolean;
  termsRef?: Ref<HTMLInputElement>;
}

/** Wraps each `label` found in `sentence` in its link; a label that is not found (or has no address) stays plain text. */
function linked(sentence: string, links: { label: string; href: string }[]): ReactNode[] {
  const found = links
    .map((link) => ({ ...link, at: sentence.indexOf(link.label) }))
    .filter((link) => link.at >= 0 && link.href)
    .sort((a, b) => a.at - b.at);
  const parts: ReactNode[] = [];
  let from = 0;
  for (const link of found) {
    if (link.at < from) continue;
    parts.push(sentence.slice(from, link.at));
    parts.push(
      <a key={link.label} href={link.href} target="_blank" rel="noopener">
        {link.label}
      </a>,
    );
    from = link.at + link.label.length;
  }
  parts.push(sentence.slice(from));
  return parts;
}

export function ConsentBoxes({ termsVersion, terms, marketing, onTerms, onMarketing, termsMissing = false, disabled = false, termsRef }: ConsentBoxesProps) {
  const { language, t } = useLanguage();
  const ids = useId();
  const errorId = `${ids}-terms-error`;
  return (
    <div className="hp-signup-consents">
      <div className="hp-field">
        <label className="hp-check-row">
          <input
            ref={termsRef}
            type="checkbox"
            checked={terms}
            disabled={disabled}
            aria-invalid={termsMissing}
            aria-describedby={termsMissing ? errorId : undefined}
            onChange={(e) => onTerms(e.target.checked)}
          />
          <span>
            {linked(t('hosted.signup.agree.terms'), [
              { label: t('hosted.terms.link'), href: termsHref(language, termsVersion ?? undefined) },
              { label: t('hosted.signup.agree.privacyName'), href: privacyHref(language) },
            ])}
            <TermsEnglishNote />
          </span>
        </label>
        {termsMissing && (
          <p className="hp-field-error" id={errorId}>
            {t('hosted.signup.termsRequired')}
          </p>
        )}
      </div>
      <div className="hp-field">
        <label className="hp-check-row">
          <input type="checkbox" checked={marketing} disabled={disabled} onChange={(e) => onMarketing(e.target.checked)} />
          <span>
            {t('hosted.signup.agree.marketing')} <span className="hp-field-hint">({t('hosted.signup.optional')})</span>
          </span>
        </label>
      </div>
    </div>
  );
}
