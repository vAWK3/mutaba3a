import type { HostedProfile } from '../../api/client';
import { IssueOfferProvider } from '../../components/IssueOffer';
import { BusinessTermsOverlay } from '../../i18n/BusinessTerms';
import { ProjectsTermsOverlay } from '../../i18n/ProjectsTerms';
import { CoreTermsOverlay } from '../../i18n/CoreTerms';
import { ProfileProvider } from '../../session/me';
import { FoundHost } from '../search/FoundHost';
import { CreateHost } from './CreateHost';

/**
 * The + menu's forms on a page that shows a profile's frame but is not inside the profile (the Reports of every business,
 * MUT-2541). The forms need what a profile's layout gives them: the profile, its words and the issue drawer. Without it
 * Issue document opened nothing there and an invoice crashed at Review.
 */
export function CreateLayer({ profile }: { profile: HostedProfile }) {
  return (
    <ProfileProvider profile={profile}>
      <BusinessTermsOverlay profile={profile}>
        <ProjectsTermsOverlay>
          <CoreTermsOverlay profile={profile}>
          <IssueOfferProvider profile={profile}>
            <CreateHost profile={profile} />
            <FoundHost profile={profile} />
          </IssueOfferProvider>
          </CoreTermsOverlay>
        </ProjectsTermsOverlay>
      </BusinessTermsOverlay>
    </ProfileProvider>
  );
}
