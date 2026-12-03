import { useState } from 'react';
import { useLocation } from '@tanstack/react-router';
import { useLanguage, useT } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import { TurnstileWidget } from '../../components/turnstile/TurnstileWidget';
import { useTurnstile } from '../../components/turnstile/useTurnstile';
import { AuthLayout } from '../auth/AuthLayout';
import { deviceCheckReturnUrl, handOffToApp } from './handOff';

const WIDGET_LANGUAGES: readonly Language[] = ['ar', 'en', 'he'];

/** `?lang=` from the phone, so the check speaks the app's language; otherwise the portal's. Never stored. */
function widgetLanguage(search: unknown, fallback: Language): Language {
  const lang = (search as Record<string, unknown> | undefined)?.lang;
  return WIDGET_LANGUAGES.find((l) => l === lang) ?? fallback;
}

/**
 * `/device-check` (MUT-1045, ADR-378 §9): the Turnstile check for the phone's Create an account. Turnstile has no
 * native SDK, so the phone opens this page in its auth session; the widget runs with action `device-signup`, and the
 * token goes straight back to the app (`mutaba3a://auth/captcha?token=…`), which sends it with the create ask on
 * POST /v1/device-sign-in-codes. Public, no API call, nothing stored. A browser may block a navigation to the app that
 * no tap started (Android Custom Tabs), so the same address stays on the page as a button.
 */
export function DeviceCheckPage() {
  const t = useT();
  const { language } = useLanguage();
  const location = useLocation();
  const [returnUrl, setReturnUrl] = useState<string | null>(null);
  const { containerRef, status, retry } = useTurnstile({
    action: 'device-signup',
    language: widgetLanguage(location.search, language),
    onToken: (token) => {
      const url = deviceCheckReturnUrl(token);
      setReturnUrl(url);
      handOffToApp(url);
    },
  });

  return (
    <AuthLayout>
      <section className="hp-card hp-signin-card" aria-live="polite">
        <TurnstileWidget containerRef={containerRef} status={status} onRetry={retry} id="device-check-error" />
        {returnUrl && (
          <a className="btn btn-primary btn-md hp-block" href={returnUrl}>
            {t('hosted.deviceCheck.back')}
          </a>
        )}
      </section>
    </AuthLayout>
  );
}
