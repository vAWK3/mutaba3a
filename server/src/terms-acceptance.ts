import type { SessionKind } from './auth/sessions.js';
import { ApiError } from './errors.js';
import { TERMS_SURFACE_OF, termsLocaleFor, type CurrentTerms } from './legal.js';
import { ownedOrCoOwnedProfilesOf } from './personal-profile.js';
import type { AuditEventInput, LedgerStore, TermsAcceptanceInput, UserLocale, UserRecord } from './repositories/ports.js';

/**
 * MUT-324 (ADR-102): what one acceptance of the current terms records, shared
 * by the setup-link redeem and POST /v1/me/terms-acceptance. MUT-354: plus the
 * client release the request named, kept as sent (null when it named none).
 */
export function termsAcceptanceOf(terms: CurrentTerms, locale: UserLocale, kind: SessionKind, clientRelease: string | undefined): TermsAcceptanceInput {
  const termsLocale = termsLocaleFor(locale);
  return { version: terms.version, locale: termsLocale, textSha256: terms.sha256[termsLocale], surface: TERMS_SURFACE_OF[kind], clientRelease: clientRelease ?? null };
}

/** The shared refusal for a missing or outdated terms version: the setup-link redeem and POST /v1/me/terms-acceptance. */
export function staleTerms(terms: CurrentTerms): ApiError {
  return new ApiError('TERMS_VERSION_STALE', 'The terms changed; read the current version and accept it', { current: terms.version });
}

/**
 * `user.terms_accepted`, as the person, on each profile they own (D2): a person
 * accepts for themselves and, as owner, for their own profiles — the ones they
 * co-own included (MUT-373). A firm they are only a member of never sees it
 * (ownedOrCoOwnedProfilesOf).
 */
export async function termsAcceptedAudit(store: LedgerStore, person: UserRecord, acceptance: TermsAcceptanceInput, requestId: string): Promise<AuditEventInput[]> {
  return (await ownedOrCoOwnedProfilesOf(store, person.id)).map((organization) => termsAcceptedEvent(organization.id, person.id, acceptance, requestId));
}

/** One `user.terms_accepted` row; MUT-366's signup writes it on the personal profile its redeem creates. */
export function termsAcceptedEvent(organizationId: string, userId: string, acceptance: TermsAcceptanceInput, requestId: string): AuditEventInput {
  return {
    organizationId,
    actorType: 'USER',
    actorId: userId,
    action: 'user.terms_accepted',
    entityType: 'user',
    entityId: userId,
    metadata: {
      version: acceptance.version,
      locale: acceptance.locale,
      surface: acceptance.surface,
      textSha256: acceptance.textSha256,
      clientRelease: acceptance.clientRelease,
    },
    requestId,
  };
}
