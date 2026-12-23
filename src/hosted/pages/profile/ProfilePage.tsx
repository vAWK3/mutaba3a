import { ProfileConversationRow } from '../../conversations/ProfileConversationRow';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { EmployeesIcon } from '../../../components/icons/generated';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import type { HostedProfile, Me } from '../../api/client';
import { trackProfileSettingsOpened, type ProfileSettingsEntry } from '../../analytics/profileSettingsAnalytics';
import { CategoriesDrawer } from '../../components/CategoriesDrawer';
import { BusinessDetailsPane } from '../../components/BusinessDetailsDrawer';
import { FiscalYearRow } from '../../components/FiscalYearRow';
import { HidePersonalRow } from '../../components/HidePersonalRow';
import { ContactImportSection } from '../../components/transfer/ContactImportSection';
import { ListExportSection } from '../../components/transfer/ListExportSection';
import { MalafatMembersSection } from '../../components/MalafatMembersSection';
import { ProfileBanner } from '../../components/ProfileBanner';
import type { ProfileBanner as ProfileBannerValue } from '../../components/profileApiErrors';
import { ProfileEditForm } from '../../components/ProfileEditForm';
import { ProfileLogo } from '../../components/ProfileLogo';
import { ProfileOwnersSection } from '../../components/ProfileOwnersSection';
import { ScheduleBody } from '../../components/ScheduleDrawer';
import { RowGroup, RowNavLink } from '../../components/YouRows';
import { PaymentAccountsSection } from '../../components/paymentAccounts/PaymentAccountsSection';
import { useToast } from '../../components/Toast';
import { CATEGORIES_LIST, CATEGORIES_NEW } from '../../data/filters';
import { useInvoiceInboxAvailability } from '../../data/incomeInvoiceQueries';
import { issuesElsewhere, useIssuingSetup } from '../../data/issuingQueries';
import { taxIdentityMissing } from '../../data/taxDetailsGap';
import { isBusinessProfile } from '../../data/profileKind';
import { MissingMark } from '../../components/MissingMark';
import { mayAskOnMalafatFirm, onMalafatFirm } from '../../data/malafatFirm';
import { opensInManage, profileMarkOf } from '../../data/profileRules';
import { useOnline } from '../../data/useOnline';
import { withProfileLeft } from '../../data/profileQueries';
import { useLostAccess } from '../../session/lostAccess';
import { ME_KEY, profileKey, useMe, useWritableFor } from '../../session/me';
import { useIsLocalMode } from '../../session/mode';
import { backOf, profilePagePath, type ProfileSection } from '../../shell/youRoutes';
import { EmployeesPage } from '../employees/EmployeesPage';
import type { EmployeesSearch } from '../employees/employeeRules';
import { InvoicingSetupPage } from '../invoicing/InvoicingSetupPage';
import { BrandSection } from '../brand/BrandSection';
import { PapersSection } from '../../components/papers/PapersSection';
import { WaysToPayRow } from '../../components/payMethods/PayMethodsDrawer';
import type { BrandTab } from '../brand/brandRules';
import type { SetupStep } from '../invoicing/setupSteps';
import { SharingPage } from '../sharing/SharingPage';
import type { SharingSearch } from '../sharing/sharingRules';
import { markRepeatsName, profilePageRows, sectionIdsOf, type ProfilePageRow } from './profileSections';

const NARROW_QUERY = '(max-width: 759px)';

export interface ProfilePageSearch extends SharingSearch, EmployeesSearch {
  back?: string;
  step?: SetupStep;
  /** MUT-1883: the Branding section's tab. */
  tab?: BrandTab;
  /** How the page was reached (the chip's row, a gear); read once for the event, never kept. */
  entry?: Exclude<ProfileSettingsEntry, 'deeplink'>;
  /** MUT-2252: the card or bank account whose page is open. */
  account?: string;
}

/**
 * MUT-1657 (You area Y1, ux R1/R5/R6): one profile's settings, outside You. `work` is the profile the chrome belongs to
 * (`/p/:id`), `editId` the profile these settings are for; looking at another profile's settings never switches the work
 * profile. The same list-and-pane as Settings (its `hp-settings` grid and 760 px rule): at 760 px and wider the open
 * section sits beside the list (Details by default); below it the list is the page and a section opens with a back link
 * naming the profile. The page carries no chip (HostedShell), so the heading names the profile with its mark.
 */
export function ProfilePage({ work, editId, section, search }: { work: HostedProfile; editId: string; section: ProfileSection | null; search: ProfilePageSearch }) {
  const me = useMe();
  const edited = me.profiles.find((profile) => profile.id === editId) ?? null;
  if (!edited) return <Gone back={search.back ?? `/p/${work.id}`} />;
  return <Loaded work={work} edited={edited} section={section} search={search} />;
}

function Loaded({ work, edited, section, search }: { work: HostedProfile; edited: HostedProfile; section: ProfileSection | null; search: ProfilePageSearch }) {
  const t = useT();
  const tp = useTp();
  const me = useMe();
  const local = useIsLocalMode();
  const online = useOnline();
  const writable = useWritableFor(edited);
  const narrow = useMediaQuery(NARROW_QUERY);
  const invoicing = useInvoicingShown(edited, local);
  const taxMissing = useTaxDetailsMissing(edited, local);
  const rows = profilePageRows(me, edited, { local, writable, invoicing: invoicing.shown, issuing: invoicing.issuing });
  const ids = sectionIdsOf(rows);
  const shown: ProfileSection = section ?? 'details';
  const kept = search.back ? { back: search.back } : {};
  const back = backOf(search.back) ?? `/p/${work.id}`;
  const mark = t(`hosted.shell.chip.mark.${profileMarkOf(edited)}`);

  // One opening per section shown (the bare page is Details); `entry` says how the first one was reached.
  const [entry] = useState<ProfileSettingsEntry>(search.entry ?? 'deeplink');
  useEffect(() => {
    trackProfileSettingsOpened(shown, entry);
  }, [shown, entry]);
  // Focus lands on the page heading when the page was opened from the chip's sheet or a gear (MUT-1658).
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (entry !== 'deeplink') heading.current?.focus();
  }, [entry]);

  // A section this person can't open here is not offered by address either.
  if ((section === 'invoicing' && invoicing.pending) || (section === 'brand' && invoicing.issuingPending)) return <div className="hp-profile-page-wait" aria-busy="true" />;
  if (section !== null && !ids.includes(section)) return <Navigate to={profilePagePath(work.id, edited.id)} search={kept as never} replace />;

  const valueOf = (id: ProfileSection): string | undefined => {
    if (id === 'details') return `${t(isBusinessProfile(edited) ? 'hosted.profiles.kind.business' : 'hosted.profiles.kind.personal')} · ${edited.defaultCurrency}`;
    if (id === 'owners') return tp('hosted.profilePage.ownersCount', Math.max(edited.owners?.length ?? 1, 1));
    if (id === 'invoicing') return invoicing.value ? t(invoicing.value) : undefined;
    return undefined;
  };

  return (
    <div className="hp-settings hp-profile-page" data-view={section === null ? 'list' : 'group'} data-testid="profile-page">
      <nav className="hp-settings-list" aria-label={t('hosted.profilePage.settingsOf', { name: edited.name })}>
        <Link className="hp-link-button hp-profile-page-back" to={back}>
          ‹ {t('hosted.profilePage.back')}
        </Link>
        <header className="hp-you-head hp-profile-page-head">
          {!local && <ProfileLogo profile={edited} />}
          <div className="hp-you-who">
            <h1 ref={heading} tabIndex={-1} className="hp-you-name" dir="auto">
              {edited.name}
            </h1>
            {!markRepeatsName(edited.name, mark) && <small className="hp-profile-mark">{mark}</small>}
            {!online && <small className="hp-profile-page-offline">{t('hosted.profilePage.offline')}</small>}
          </div>
        </header>
        <RowGroup>
          {rows.map((row) => (
            <PageRow key={row.kind === 'section' ? row.id : 'team'} row={row} work={work} edited={edited} kept={kept} current={row.kind === 'section' && row.id === shown && !(narrow && section === null)} value={row.kind === 'section' ? valueOf(row.id) : undefined} taxMissing={taxMissing} />
          ))}
        </RowGroup>
      </nav>
      <section className="hp-settings-pane" aria-labelledby="hp-profile-pane-eyebrow hp-profile-pane-title">
        {narrow && (
          <Link className="hp-link-button hp-settings-back" to={profilePagePath(work.id, edited.id)} search={kept as never}>
            ‹ <span dir="auto">{edited.name}</span>
          </Link>
        )}
        <p id="hp-profile-pane-eyebrow" className="hp-profile-page-eyebrow" dir="auto">
          {edited.name}
        </p>
        <h2 id="hp-profile-pane-title" className="hp-settings-pane-title">
          {t(`hosted.profilePage.sections.${shown}`)}
        </h2>
        <Pane section={shown} work={work} edited={edited} search={search} />
      </section>
    </div>
  );
}

function PageRow({ row, work, edited, kept, current, value, taxMissing }: { row: ProfilePageRow; work: HostedProfile; edited: HostedProfile; kept: Record<string, unknown>; current: boolean; value?: string; taxMissing: boolean }) {
  const t = useT();
  if (row.kind === 'team') return <RowNavLink label={t('hosted.profilePage.sections.firm')} to={`/p/${edited.id}/firm`} />;
  // The Employees row carries Basel's Claude Design icon (MUT-1404); the other sections' rows carry none.
  const lead =
    row.id === 'employees' ? (
      <span className="hp-you-row-icon" aria-hidden="true">
        <EmployeesIcon size={22} />
      </span>
    ) : row.id === 'business' && taxMissing ? (
      // MUT-1853: the mark stays while the tax details needed to issue are missing; complete shows none.
      <span className="hp-you-row-icon" data-testid="business-details-missing">
        <MissingMark size={22} label={t('hosted.taxIdentity.neededToIssue')} />
      </span>
    ) : undefined;
  return <RowNavLink label={t(`hosted.profilePage.sections.${row.id}`)} sub={value} to={profilePagePath(work.id, edited.id, row.id)} search={kept} current={current} lead={lead} />;
}

function Pane({ section, work, edited, search }: { section: ProfileSection; work: HostedProfile; edited: HostedProfile; search: ProfilePageSearch }) {
  switch (section) {
    case 'details':
      return (
        <>
          <DetailsPane edited={edited} />
          <FiscalYearRow profile={edited} />
          {edited.isPersonalDefault && <HidePersonalRow />}
        </>
      );
    case 'business':
      return (
        <>
          <BusinessDetailsPane profileId={edited.id} />
          <WaysToPayRow profile={edited} />
        </>
      );
    case 'papers':
      return <PapersSection profile={edited} />;
    case 'brand':
      return <BrandSection work={work} profile={edited} tab={search.tab ?? 'identity'} back={search.back} step={search.step} />;
    case 'owners':
      return <OwnersPane edited={edited} />;
    case 'accountant':
      return (
        <>
          <ProfileConversationRow profile={edited} />
          <SharingPage profile={edited} search={{ ...(search.invite ? { invite: true } : {}), ...(search.newLink ? { newLink: true } : {}) }} embedded />
          {edited.type === 'BUSINESS' && <ScheduleBody profileId={edited.id} />}
        </>
      );
    case 'invoicing':
      return <InvoicingSetupPage profile={edited} initialStep={search.step} embedded />;
    case 'employees':
      return <EmployeesPage profile={edited} search={{ ...(search.employee ? { employee: search.employee } : {}), ...(search.form101 ? { form101: search.form101 } : {}) }} embedded />;
    case 'categories':
      return <CategoriesPane edited={edited} />;
    case 'accounts':
      return <PaymentAccountsSection profile={edited} work={work} accountId={search.account} />;
    case 'import':
      return <ContactImportSection profile={edited} />;
    case 'export':
      return <ListExportSection profile={edited} />;
    case 'members':
      return <MalafatMembersSection profileId={edited.id} />;
  }
}

/** Details: the edit form for a profile the person may edit (or read-only for a Malafat-synced firm they own); facts otherwise. */
function DetailsPane({ edited }: { edited: HostedProfile }) {
  const t = useT();
  const showToast = useToast();
  const [round, setRound] = useState(0);
  // A refusal (403, 404) restarts the form from what the server has and says why above it.
  const [banner, setBanner] = useState<ProfileBannerValue | null>(null);
  // A type change that left expenses without a category keeps a lasting note with the way to them (design review Issue 6).
  const [typeChanged, setTypeChanged] = useState<{ type: HostedProfile['type']; count: number } | null>(null);
  if (!opensInManage(edited)) {
    return (
      <div className="hp-profile-facts">
        <p className="hp-readonly" role="note">
          {t('hosted.profilePage.managedByFirm')}
        </p>
        <dl className="hp-facts">
          <dt>{t('hosted.profiles.name')}</dt>
          <dd dir="auto">{edited.name}</dd>
          <dt>{t('hosted.profiles.currency')}</dt>
          <dd dir="ltr">{edited.defaultCurrency}</dd>
        </dl>
      </div>
    );
  }
  return (
    <>
      {typeChanged && (
        <ProfileBanner
          banner={{ tone: 'info', key: 'hosted.profiles.typeChanged', count: typeChanged.count, vars: { type: t(typeChanged.type === 'BUSINESS' ? 'hosted.profiles.kind.business' : 'hosted.profiles.kind.personal') } }}
        >
          {' '}
          <Link to={`/p/${edited.id}/expenses`} className="hp-link">
            {t('hosted.profiles.openExpenses')}
          </Link>
        </ProfileBanner>
      )}
      {banner && <ProfileBanner banner={banner} />}
      <ProfileEditForm
        key={`${edited.id}:${round}`}
        profile={edited}
        onSaved={(result) => {
          setBanner(null);
          const count = result.typeChange?.uncategorizedExpenses ?? 0;
          if (result.typeChange && count > 0) setTypeChanged({ type: result.profile.type, count });
          else {
            setTypeChanged(null);
            showToast(t('hosted.profiles.saved'), { tone: 'info' });
          }
          setRound((n) => n + 1);
        }}
        onLeave={(next) => {
          setBanner(next);
          setRound((n) => n + 1);
        }}
      />
    </>
  );
}

function OwnersPane({ edited }: { edited: HostedProfile }) {
  const leftProfile = useLeftProfile();
  return <ProfileOwnersSection profileId={edited.id} onLeft={(left) => void leftProfile(left)} onBusyChange={() => undefined} onLeaveConfirmChange={() => undefined} quietHeading />;
}

/**
 * After leaving a profile (Owners' Leave) there is nothing of it to show: back to the person's Personal profile first,
 * then the profile is forgotten (nothing renders "isn't available" in between), with the toast (MUT-373 DR4).
 */
function useLeftProfile() {
  const t = useT();
  const me = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const forgetOpen = useLostAccess((s) => s.forget);
  return async (left: HostedProfile) => {
    forgetOpen(left.id);
    const personal = me.profiles.find((profile) => profile.isPersonalDefault) ?? me.profiles.find((profile) => profile.id !== left.id);
    await navigate({ to: personal ? `/p/${personal.id}` : '/' });
    queryClient.setQueryData<Me>(ME_KEY, (current) => withProfileLeft(current, left.id));
    queryClient.removeQueries({ queryKey: profileKey(left.id) });
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
    showToast(t('hosted.profiles.owners.left', { profile: left.name }), { tone: 'info' });
  };
}

/** Categories: the expense category editor is a drawer (drawer-first); the section opens it over the page. */
function CategoriesPane({ edited }: { edited: HostedProfile }) {
  const t = useT();
  const [pane, setPane] = useState<string | null>(null);
  return (
    <>
      <div className="hp-page-actions hp-page-actions--start">
        <Button variant="secondary" onClick={() => setPane(CATEGORIES_LIST)}>
          {t('hosted.profilePage.editCategories')}
        </Button>
      </div>
      {pane !== null && <CategoriesDrawer profileId={edited.id} pane={pane} onPane={setPane} onList={() => setPane(CATEGORIES_LIST)} onNew={() => setPane(CATEGORIES_NEW)} onClose={() => setPane(null)} />}
    </>
  );
}

/** MUT-1853: Business details carries the missing mark while the owner's issuing setup still lists the tax details. */
function useTaxDetailsMissing(profile: HostedProfile, local: boolean): boolean {
  const asks = !local && profile.type === 'BUSINESS' && profile.owned === true;
  return taxIdentityMissing(useIssuingSetup(profile.id, asks).data);
}

/** Invoicing shows where issuing answers for the profile or the invoice inbox serves it (InvoicingEntryRow's rule). */
function useInvoicingShown(profile: HostedProfile, local: boolean): { shown: boolean; value: string | null; pending: boolean; issuing: boolean; issuingPending: boolean } {
  // MUT-727: a Malafat firm's Partners and Bookkeepers ask too (the server's 404 hides it while the switch is off).
  const asks = !local && (onMalafatFirm(profile) ? mayAskOnMalafatFirm(profile) : profile.type === 'BUSINESS' && profile.owned === true);
  const setup = useIssuingSetup(profile.id, asks);
  const inbox = useInvoiceInboxAvailability(profile).availability;
  if (!asks) return { shown: false, value: null, pending: false, issuing: false, issuingPending: false };
  const shown = Boolean(setup.data) || inbox === 'on';
  // Until both answers are in, a deep link to Invoicing waits instead of bouncing to Details.
  const pending = !shown && (setup.isPending || inbox === 'checking');
  // Inbox only, switch off: no sub-line about issuing. While «We issue invoices in another system» is on, the row says so.
  const value = issuesElsewhere(profile) ? 'hosted.invoicing.entryElsewhere' : !setup.data ? null : setup.data.managedBy ? 'hosted.malafat.managed' : setup.data.canIssue ? 'hosted.invoicing.entryReady' : 'hosted.invoicing.entrySub';
  // MUT-1883: Branding waits for the setup itself (it saves through the issuer routes).
  return { shown, value, pending, issuing: Boolean(setup.data), issuingPending: setup.isPending };
}

/** The profile is gone (removed from it elsewhere, or never theirs): shape A, with the way back. */
function Gone({ back }: { back: string }) {
  const t = useT();
  return (
    <div className="hp-empty" data-testid="profile-page-gone">
      <p className="hp-empty-title">{t('hosted.profilePage.gone')}</p>
      <Link className="hp-link-button" to={backOf(back) ?? '/'}>
        ‹ {t('hosted.profilePage.back')}
      </Link>
    </div>
  );
}
