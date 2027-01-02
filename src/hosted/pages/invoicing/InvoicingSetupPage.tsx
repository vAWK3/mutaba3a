import { useCallback, useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { usePaymentAccounts } from '../../data/paymentAccountQueries';
import { answerOf, bankLabel, isPrinted, showsBankDetails, transferAccountsOf } from '../../data/transferRules';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import { ApiError, type HostedProfile, type IssuerDetails, type IssuingSetup } from '../../api/client';
import { Skeleton } from '../../components/QueryView';
import { useInvoiceInboxAvailability } from '../../data/incomeInvoiceQueries';
import { offers } from '../../data/jurisdiction';
import { issuesElsewhere, useIntroSeen, useIssuer, useIssuerLogoUrl, useIssuingCounters, useIssuingSetup } from '../../data/issuingQueries';
import { useMeOrNull, useWritableFor } from '../../session/me';
import { RowGroup, RowNavLink } from '../../components/YouRows';
import { PriceListGlyph } from '../../components/DirectionalIcons';
import { priceListOn } from '../../data/priceList';
import { businessDetailsOn } from '../../data/transferRules';
import { profileSheetPath } from '../../shell/youRoutes';
import { isolate } from '../sharing/sharingRules';
import { DefaultsStep, DetailsStep, LogoStep, NumberingStep, TaxAuthorityStep } from './InvoicingSteps';
import { IntroArt, ReadyArt } from './InvoicingArt';
import { GuideButton } from '../../components/GuideButton';
import { DocumentTypesSection } from './DocumentTypesSection';
import { IssuesElsewhereSection } from './IssuesElsewhereSection';
import { Letterhead } from './Letterhead';
import { LetterheadPreview } from './LetterheadPreview';
import { documentLookOn, isAccentKey } from './letterheadAccents';
import { UniformFileExport } from './UniformFileExport';
import { MalafatInvoicing } from './MalafatInvoicing';
import { isManagedInMalafat, onMalafatFirm } from '../../data/malafatFirm';
import { afterTaxAuthority, DEFAULT_INK, REQUIRED_STEPS, SETUP_STEPS, stepsFor, stepTitleKey, type PaperModel, type SetupStep } from './setupSteps';
import { useShownName } from '../../data/businessName';

/**
 * MUT-646: You › Profiles › Invoicing (round 3, variant 2). First visit: three cards on what issuing means, then the
 * setup: the letterhead at full size, its numbered regions the five steps, the current step's fields beside it. Each
 * step saves on its own; the progress is the server's (GET /v1/issuing/setup), which also decides whether issuing is
 * open. A profile without issuing (the owner's feature off, signed out) has no such page: back to Profiles.
 * MUT-1296: a Business profile's page opens on «I issue my invoices in another program». While it is on, the intro and
 * the letterhead steps go; the uniform file stays once business details exist. Without issuing but with the invoice
 * inbox, the page is that switch alone; with neither, back to Profiles.
 */
/** MUT-1657: `embedded` is the Invoicing section of the profile's settings page (it names the profile and leads back itself). */
export function InvoicingSetupPage({ profile, initialStep, embedded = false, onFinished }: { profile: HostedProfile; /** MUT-722: the step to open on. */ initialStep?: SetupStep; embedded?: boolean; /** MUT-2541: over a form, the last step closes the setup instead of going Home. */ onFinished?: () => void }) {
  const bizName = useShownName();
  const t = useT();
  const me = useMeOrNull();
  const setup = useIssuingSetup(profile.id);
  const issuer = useIssuer(profile.id);
  const inbox = useInvoiceInboxAvailability(profile).availability;
  const noIssuing = setup.error instanceof ApiError && setup.error.status === 404;
  if (noIssuing && inbox === 'off') return <Navigate to={`/p/${profile.id}`} replace />;
  const elsewhere = issuesElsewhere(profile);
  const ready = setup.data && issuer.data !== undefined;
  // Review fix: a failed read says so and offers a retry, never an endless skeleton.
  const failed = (setup.error && !noIssuing) || issuer.error;
  // Only an owner changes the setup (the server refuses anyone else); a reader sees the letterhead, never the intro.
  const owner = profile.owned === true;

  return (
    <div className="hp-setup">
      {!embedded && (
        <>
          <Link className="hp-link hp-sharing-back" {...profileSheetPath(profile.id)}>
            <span className="hp-sharing-back-arrow" aria-hidden="true">
              ‹
            </span>{' '}
            {t('hosted.sharing.back')}
          </Link>
          <h1 className="hp-sharing-title">{t('hosted.invoicing.title', { profile: isolate(bizName(profile)) })}</h1>
        </>
      )}
      {profile.type === 'BUSINESS' && !onMalafatFirm(profile) && (!noIssuing || inbox === 'on') && <IssuesElsewhereSection profile={profile} />}
      {/* MUT-2171: Document types, right after it: not while the profile issues elsewhere, and only where the server lists a switch. */}
      {profile.type === 'BUSINESS' && !onMalafatFirm(profile) && !elsewhere && !noIssuing && !(setup.data && isManagedInMalafat(setup.data)) && <DocumentTypesSection profile={profile} />}
      {profile.type === 'BUSINESS' && !onMalafatFirm(profile) && !elsewhere && !noIssuing && priceListOn(me?.user.features) && (
        <RowGroup>
          <RowNavLink label={t('hosted.priceList.title')} to={`/p/${profile.id}/price-list`} lead={<PriceListGlyph size={20} />} />
        </RowGroup>
      )}
      {noIssuing ? (
        inbox === 'checking' && <Skeleton />
      ) : failed ? (
        <div className="hp-setup-failed" role="alert">
          <p>{t('hosted.invoicing.loadFailed')}</p>
          <Button
            variant="secondary"
            onClick={() => {
              void setup.refetch();
              void issuer.refetch();
            }}
          >
            {t('hosted.invoicing.retry')}
          </Button>
        </div>
      ) : !ready ? (
        <Skeleton />
      ) : isManagedInMalafat(setup.data) ? (
        // MUT-727: a firm Malafat manages: read-only, with Fix in Malafat for what is missing.
        <>
          <MalafatInvoicing profile={profile} setup={setup.data} issuer={issuer.data ?? null} />
          {issuer.data && offers(profile, 'STATUTORY_FILE') && <UniformFileExport profile={profile} />}
        </>
      ) : elsewhere ? (
        // MUT-1296: nothing is issued here, so no intro or steps; the uniform file still exports what was issued.
        issuer.data && offers(profile, 'STATUTORY_FILE') && <UniformFileExport profile={profile} />
      ) : owner && !setup.data.introSeen ? (
        <Intro profile={profile} />
      ) : (
        <>
          <Workspace profile={profile} setup={setup.data} issuer={issuer.data ?? null} owner={owner} initialStep={initialStep} onFinished={onFinished} />
          {/* MUT-569: the uniform file, once the business details it carries exist. */}
          {issuer.data && offers(profile, 'STATUTORY_FILE') && <UniformFileExport profile={profile} />}
        </>
      )}
    </div>
  );
}

function Intro({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const seen = useIntroSeen(profile.id);
  const cards = [
    ['issue', 'whatTitle', 'whatBody'],
    ['final', 'finalTitle', 'finalBody'],
    ...(offers(profile, 'CLEARANCE') ? ([['allocation', 'allocationTitle', null]] as const) : []),
  ] as const;
  return (
    <section className="hp-setup-intro" aria-labelledby="hp-setup-intro-title">
      <h2 id="hp-setup-intro-title">{t('hosted.invoicing.intro.title')}</h2>
      <ol className="hp-setup-cards">
        {cards.map(([art, title, body]) => (
          <li key={title} className="hp-setup-card">
            <IntroArt name={art} />
            <h3>{t(`hosted.invoicing.intro.${title}`)}</h3>
            {body && <p>{t(`hosted.invoicing.intro.${body}`)}</p>}
          </li>
        ))}
      </ol>
      <Button onClick={() => seen.mutate()} disabled={seen.isPending}>
        {t('hosted.invoicing.intro.begin')}
      </Button>
    </section>
  );
}

const doneSteps = (setup: IssuingSetup): Set<SetupStep> => new Set(SETUP_STEPS.filter((step) => setup.steps[step] === 'done'));

function paperOf(issuer: IssuerDetails | null, logoUrl: string | null, nextNumber: number, bankDetails: string): PaperModel {
  return {
    legalName: issuer?.legalName ?? '',
    vatId: issuer?.vatId ?? '',
    dealerType: issuer?.dealerType ?? 'LICENSED',
    address: issuer?.address ?? '',
    city: issuer?.city ?? '',
    phone: issuer?.phone ?? '',
    email: issuer?.email ?? '',
    style: (issuer?.documentStyle ?? 'PROFESSIONAL') as PaperModel['style'],
    ink: (issuer?.ink ?? DEFAULT_INK) as PaperModel['ink'],
    language: (issuer?.defaultLanguage ?? 'he') as PaperModel['language'],
    // MUT-2809: the printed account while the switch is on; the old free text prints on nothing.
    bankDetails,
    footerNote: issuer?.footerNote ?? '',
    logoUrl,
    nextNumber,
  };
}

function Workspace({ profile, setup, issuer, owner, initialStep, onFinished }: { profile: HostedProfile; setup: IssuingSetup; issuer: IssuerDetails | null; owner: boolean; initialStep?: SetupStep; onFinished?: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const writable = useWritableFor(profile) && owner;
  const counters = useIssuingCounters(profile.id);
  const logoUrl = useIssuerLogoUrl(profile.id, setup.hasLogo);
  const done = doneSteps(setup);
  const steps = stepsFor(profile);
  // Opens on the first step still to do; picking a region (or a step's Next) moves it.
  const [current, setCurrent] = useState<SetupStep>(() => (initialStep && steps.includes(initialStep) ? initialStep : undefined) ?? (new URLSearchParams(window.location.search).has('taxAuthority') ? 'taxAuthority' : (steps.find((step) => setup.steps[step] === 'todo') ?? 'details')));
  // What the open step's form holds, over what is saved: the letterhead follows the typing (AC3).
  const [draft, setDraft] = useState<Partial<PaperModel>>({});
  const nextNumber = counters.data?.counters.find((c) => c.docType === 'TAX_INVOICE')?.next ?? 1;
  const printed = transferAccountsOf(usePaymentAccounts(profile.id).data).find(isPrinted) ?? null;
  const bankShown = businessDetailsOn(useMeOrNull()) && showsBankDetails(answerOf(profile), printed !== null) ? printed : null;
  const { language: uiLanguage } = useLanguage();
  const bankLine = bankShown ? [bankLabel(bankShown, uiLanguage), bankShown.branchCode, bankShown.accountNumber].filter(Boolean).join(' · ') : '';
  const model = { ...paperOf(issuer, logoUrl, nextNumber, bankLine), ...draft, logoUrl, statutory: offers(profile, 'STATUTORY_VAT') };

  const go = (step: SetupStep) => {
    setDraft({});
    setCurrent(step);
  };
  // After the last step: a required one still to do, else out of the setup.
  const finish = () => {
    const next = afterTaxAuthority(setup.steps);
    if (next) go(next);
    else if (onFinished) onFinished();
    else void navigate({ to: `/p/${profile.id}` });
  };
  const advance = () => {
    const next = steps[steps.indexOf(current) + 1];
    if (next) go(next);
    else finish();
  };
  // MUT-1615 (DOCUMENT_LOOK_V2): on the Defaults step the left column is the real PDF, drawn as the choices change. An
  // empty patch (the logo step's upload) or an image change draws it again with the saved images.
  const lookOn = documentLookOn(useMeOrNull());
  const showPdf = lookOn && current === 'defaults' && issuer !== null;
  const [imagesRev, setImagesRev] = useState(0);
  const bumpImages = useCallback(() => setImagesRev((n) => n + 1), []);
  const preview = useCallback(
    (patch: Partial<PaperModel>) => {
      if (Object.keys(patch).length === 0) bumpImages();
      setDraft((d) => ({ ...d, ...patch }));
    },
    [bumpImages],
  );
  const imagesKey = `${setup.hasLogo}-${setup.hasSignature}-${setup.hasStamp}-${imagesRev}`;
  const choice = {
    style: model.style,
    accent: 'accent' in draft ? (draft.accent ?? null) : isAccentKey(issuer?.accent) ? issuer.accent : null,
    language: model.language,
    signLine: draft.signLine ?? issuer?.signLine ?? false,
    signerName: draft.signerName ?? issuer?.signerName ?? '',
  };
  const n = steps.indexOf(current) + 1;
  const stepProps = { profileId: profile.id, onPreview: preview, onDone: advance };

  return (
    <div className={showPdf ? 'hp-setup-columns hp-setup-columns--look' : 'hp-setup-columns'}>
      {showPdf ? <LetterheadPreview profileId={profile.id} choice={choice} imagesKey={`${imagesKey}-${bankShown ? `${bankShown.id}.${bankShown.version}` : ''}`} /> : <Letterhead model={model} current={current} done={done} steps={steps} onPick={go} identityOn={setup.identity !== undefined} />}
      <section className="hp-setup-panel" aria-labelledby="hp-setup-step-title">
        <p className="hp-setup-progress" role="status" data-testid="setup-progress">
          {t('hosted.invoicing.progress', { done: String(done.size) })}
        </p>
        <Status setup={setup} />
        <p className="hp-setup-eyebrow">
          {t('hosted.invoicing.stepOf', { n: String(n) })} · {t(REQUIRED_STEPS.has(current) ? 'hosted.invoicing.required' : 'hosted.invoicing.optional')}
          {done.has(current) && ` · ${t('hosted.invoicing.complete')}`}
        </p>
        <h2 id="hp-setup-step-title">{t(stepTitleKey(current, setup))}</h2>
        {!writable ? (
          <p className="hp-muted">{t('hosted.invoicing.readOnly')}</p>
        ) : current === 'details' ? (
          <DetailsStep {...stepProps} issuer={issuer} setup={setup} jurisdiction={profile.jurisdiction} />
        ) : current === 'logo' ? (
          <LogoStep {...stepProps} hasLogo={setup.hasLogo} />
        ) : current === 'defaults' ? (
          <DefaultsStep {...stepProps} profile={profile} issuer={issuer} jurisdiction={profile.jurisdiction} hasSignature={setup.hasSignature} hasStamp={setup.hasStamp} imagesKey={imagesKey} onImagesChanged={bumpImages} />
        ) : current === 'numbering' ? (
          <NumberingStep {...stepProps} answered={setup.steps.numbering === 'done'} counters={counters.data} jurisdiction={profile.jurisdiction} />
        ) : (
          <TaxAuthorityStep profileId={profile.id} onDone={finish} />
        )}
      </section>
    </div>
  );
}

/** AC1: whether issuing is open, and if not, which required steps hold it. */
function Status({ setup }: { setup: IssuingSetup }) {
  const t = useT();
  if (setup.canIssue) {
    return (
      <div className="hp-setup-ready" role="status" data-testid="setup-ready">
        <ReadyArt />
        <strong>{t('hosted.invoicing.ready.title')}</strong>
        <span>{t('hosted.invoicing.ready.body')}</span>
        {/* MUT-785: the first-invoice guide, once the letterhead is ready and issuing is open */}
        <GuideButton guide="issue-first-invoice" label={t('hosted.issue.guide')} />
      </div>
    );
  }
  const steps = setup.missing.map((m) => t(stepTitleKey(m === 'DETAILS' ? 'details' : 'numbering', setup))).join(' · ');
  return (
    <p className="hp-setup-blocked" data-testid="setup-blocked">
      {t('hosted.invoicing.blocked', { steps })}
    </p>
  );
}
