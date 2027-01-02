import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason, type AccountantClientWithStats, type ClientTaxIdentity, type UpdateTaxIdentityRequest } from '../../api/client';
import { trackClientDetailsOpened, trackClientNumberSet, trackTaxIdentityEditedByAccountant } from '../../analytics/clientIdentityAnalytics';
import { QueryView, Skeleton } from '../../components/QueryView';
import { IdentityFacts } from '../../components/IdentityFacts';
import { factRowsOf } from '../../data/identityFactRows';
import { TaxIdentityForm } from '../../components/TaxIdentityForm';
import { PapersSection } from '../../components/papers/PapersSection';
import { papersOn } from '../../data/paperRules';
import { useMe } from '../../session/me';
import { clientBookProfile } from './clientBookProfile';
import { canWriteClient } from './clientBookWriteRules';
import { useClientBooks } from '../../data/clientBooksQueries';
import { clientIdentityKey, useClientIdentity, useClientNumberProposal, useMarkClientIdentitySeen, useRevealClientId, useSetClientRecord, useUpdateClientIdentity } from '../../data/clientIdentityQueries';
import { saveProblemOf, type SaveProblem } from '../../data/taxIdentityRules';
import { usePortalNav } from '../../session/features';
import { useDeskReturn } from './deskPlace';
import { useOnline } from '../../data/useOnline';
import { PageHeader } from '../views/shared';
import { useShownName, type NamedBusiness } from '../../data/businessName';

/**
 * MUT-1412 (epic MUT-1400, ADR-474 F4): Full details, `/client-books/$profileId/details`: every registration field, the
 * client number and the accountant's own notes. Edit → Save / Cancel is the accountant's PUT (the owner sees what changed,
 * marked, until they open Business details). The full ID is behind Show (an audited read). The number offers the next
 * free one ("Use 204"); a number another client has names that client. Notes save when the field loses focus and are the
 * accountant's alone. There is no approve or confirm anywhere on this page.
 */
const FORM_ID = 'client-details-form';

export function ClientDetailsPage({ profileId }: { profileId: string }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const nav = usePortalNav();
  const back = useDeskReturn();
  const books = useClientBooks();
  const identity = useClientIdentity(profileId);
  const client = books.data?.items.find((c) => c.profileId === profileId) ?? null;
  return (
    <div className="hp-client-details">
      <PageHeader title={client ? bizName(client) : t('hosted.desk.identity.fullDetails')} back={{ to: '/client-books', search: back as Record<string, string>, label: t(nav ? 'hosted.clientBooks.backKept' : 'hosted.clientBooks.title') }} />
      <QueryView queries={[identity]} data={identity.data} loading={<Skeleton rows={5} />}>
        {(data) => <Loaded profileId={profileId} identity={data} client={client} clients={books.data?.items ?? []} />}
      </QueryView>
    </div>
  );
}

function Loaded({ profileId, identity, client, clients }: { profileId: string; identity: ClientTaxIdentity; client: AccountantClientWithStats | null; clients: readonly AccountantClientWithStats[] }) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const online = useOnline();
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const [reloads, setReloads] = useState(0);
  const update = useUpdateClientIdentity(profileId);
  const reveal = useRevealClientId(profileId);
  const seen = useMarkClientIdentitySeen(profileId);
  const [changed] = useState<ReadonlySet<string>>(() => new Set(identity.changedByClient));
  const told = useRef(false);
  useEffect(() => {
    if (told.current) return;
    told.current = true;
    trackClientDetailsOpened();
    seen.mutate();
  }, [seen]);

  const save = (patch: UpdateTaxIdentityRequest) => {
    setProblem(null);
    update.mutate(
      { body: patch, version: identity.version },
      {
        onSuccess: () => {
          trackTaxIdentityEditedByAccountant();
          setEditing(false);
        },
        onError: (error) => setProblem(saveProblemOf(error)),
      },
    );
  };

  return (
    <>
      <section className="hp-card hp-client-registration" aria-label={t('hosted.desk.identity.fullDetails')}>
        {problem?.kind === 'conflict' && (
          <div className="hp-banner hp-banner-error" role="alert">
            <span>{t('hosted.taxIdentity.changedElsewhere')}</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setProblem(null);
                setReloads((n) => n + 1);
                void queryClient.invalidateQueries({ queryKey: clientIdentityKey(profileId) });
              }}
            >
              {t('hosted.taxIdentity.reload')}
            </Button>
          </div>
        )}
        {editing ? (
          <>
            <TaxIdentityForm
              key={`${identity.version}:${reloads}`}
              formId={FORM_ID}
              identity={identity}
              changed={changed}
              changedLabelKey="hosted.desk.identity.changedByClient"
              reveal={() => reveal.mutateAsync()}
              problem={problem}
              busy={update.isPending}
              offline={!online}
              onSubmit={(patch) => save(patch)}
              editAll
            />
            <div className="hp-business-actions">
              <Button type="submit" form={FORM_ID} disabled={!online || update.isPending} data-testid="client-details-save">
                {update.isPending ? t('common.saving') : t('common.save')}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setEditing(false)} disabled={update.isPending}>
                {t('common.cancel')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <ReadView identity={identity} changed={changed} reveal={() => reveal.mutateAsync()} online={online} />
            <div className="hp-business-actions">
              <Button type="button" variant="secondary" onClick={() => setEditing(true)} data-testid="client-details-edit">
                {t('hosted.client.business.edit')}
              </Button>
            </div>
          </>
        )}
      </section>
      {client && <NumberAndNotes client={client} clients={clients} />}
      {client && <ClientPapers client={client} />}
    </>
  );
}

/** MUT-2400 (MUT-2012): the client's business papers, the section their owner has, as their accountant reads it. */
function ClientPapers({ client }: { client: AccountantClientWithStats }) {
  const { t } = useLanguage();
  const me = useMe();
  if (client.profileType !== 'business' || !papersOn(me.user.features)) return null;
  return <PapersSection profile={clientBookProfile(client)} office={{ canWrite: canWriteClient(client) }} heading={t('hosted.profilePage.sections.papers')} />;
}

/** MUT-1948: the same fact rows as the owner's Business details (option B), grouped; the accountant's Edit below opens every group. */
function ReadView({ identity, changed, reveal, online }: { identity: ClientTaxIdentity; changed: ReadonlySet<string>; reveal: () => Promise<string | null>; online: boolean }) {
  const { t } = useLanguage();
  const [shown, setShown] = useState<string | null>(null);
  const context = {
    t,
    identity,
    idShown: shown,
    idExtra: (
      <Button type="button" variant="ghost" size="sm" disabled={!online} onClick={() => void reveal().then((full) => setShown(full ?? ''))} data-testid="client-id-show">
        {t('hosted.taxIdentity.show')}
      </Button>
    ),
    changed,
    changedLabel: t('hosted.desk.identity.changedByClient'),
  };
  return (
    <div className="hp-identity-read">
      {(['name', 'type', 'numbers'] as const).map((group) => (
        <section key={group} className="hp-identity-group" aria-label={t(group === 'type' ? 'hosted.taxIdentity.type' : `hosted.taxIdentity.groups.${group}`)}>
          <h3 className="hp-identity-group-title">{t(group === 'type' ? 'hosted.taxIdentity.type' : `hosted.taxIdentity.groups.${group}`)}</h3>
          <IdentityFacts rows={factRowsOf(group, context)} />
        </section>
      ))}
    </div>
  );
}

/** The accountant's own number for the client and their private notes (PUT …/record, If-Match the record's version). */
function NumberAndNotes({ client, clients }: { client: AccountantClientWithStats; clients: readonly AccountantClientWithStats[] }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const ids = useId();
  const online = useOnline();
  const record = useSetClientRecord(client.profileId);
  const [version, setVersion] = useState(client.recordVersion ?? 0);
  const [number, setNumber] = useState(client.clientNumber != null ? String(client.clientNumber) : '');
  const [notes, setNotes] = useState(client.notes ?? '');
  const [savedNotes, setSavedNotes] = useState(client.notes ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const offerProposal = client.clientNumber == null || client.numberOutOfRange === true;
  const proposal = useClientNumberProposal(client.profileId, offerProposal && online);
  const proposed = proposal.data?.proposed ?? null;

  const saveNumber = (value: number | null, source: 'proposed' | 'typed') => {
    setProblem(null);
    record.mutate(
      { body: { clientNumber: value }, version },
      {
        onSuccess: (saved) => {
          setVersion(saved.version);
          setNumber(saved.clientNumber != null ? String(saved.clientNumber) : '');
          if (value !== null) trackClientNumberSet(source);
        },
        onError: (error) => setProblem(numberProblem(error, clients, t, bizName)),
      },
    );
  };
  const typedNumber = () => {
    const trimmed = number.trim();
    if (trimmed === (client.clientNumber != null ? String(client.clientNumber) : '')) return;
    if (trimmed === '') return saveNumber(null, 'typed');
    if (!/^\d{1,6}$/.test(trimmed) || parseClientNumber(trimmed) < 1) return setProblem(t('hosted.desk.identity.numberInvalid'));
    saveNumber(parseClientNumber(trimmed), 'typed');
  };
  const saveNotes = () => {
    if (notes === savedNotes) return;
    record.mutate(
      { body: { notes: notes.trim() === '' ? null : notes }, version },
      {
        onSuccess: (saved) => {
          setVersion(saved.version);
          setSavedNotes(notes);
        },
        onError: () => setProblem(t('hosted.taxIdentity.notSaved')),
      },
    );
  };

  return (
    <section className="hp-card hp-client-record" aria-label={t('hosted.desk.identity.number')}>
      <div className="form-group">
        <label className="form-label" htmlFor={`${ids}-number`}>
          {t('hosted.desk.identity.number')}
        </label>
        <div className="hp-client-number">
          <Input id={`${ids}-number`} value={number} dir="ltr" inputMode="numeric" maxLength={6} autoComplete="off" disabled={!online} onChange={(e) => setNumber(e.target.value)} onBlur={typedNumber} />
          {offerProposal && proposed !== null && (
            <Button type="button" variant="secondary" size="sm" disabled={!online || record.isPending} onClick={() => saveNumber(proposed, 'proposed')} data-testid="client-number-propose">
              {t('hosted.desk.identity.useProposed', { n: String(proposed) })}
            </Button>
          )}
        </div>
        {client.numberOutOfRange === true && <p className="hp-muted">{t('hosted.desk.identity.outOfRange')}</p>}
        {problem && (
          <p className="form-error" role="alert" data-testid="client-number-problem">
            {problem}
          </p>
        )}
      </div>
      <div className="form-group">
        <label className="form-label" htmlFor={`${ids}-notes`}>
          {t('hosted.desk.identity.notes')} <span className="hp-muted">· {t('hosted.desk.identity.onlyYou')}</span>
        </label>
        <textarea id={`${ids}-notes`} className="input" rows={4} maxLength={2000} dir="auto" value={notes} disabled={!online} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} />
      </div>
    </section>
  );
}

/** A client number is a count, not an amount. */
// eslint-disable-next-line no-restricted-syntax
const parseClientNumber = (digits: string): number => Number.parseInt(digits, 10);

function numberProblem(error: unknown, clients: readonly AccountantClientWithStats[], t: (key: string, vars?: Record<string, string>) => string, bizName: (client: NamedBusiness) => string): string {
  if (error instanceof ApiError && error.status === 409 && apiErrorReason(error) === 'CLIENT_NUMBER_TAKEN') {
    const heldBy = (error.details as { heldBy?: unknown } | null)?.heldBy;
    const holder = typeof heldBy === 'string' ? clients.find((c) => c.profileId === heldBy) : undefined;
    const other = holder ? bizName(holder) : undefined;
    return t('hosted.desk.identity.numberTaken', { client: other ?? '' });
  }
  if (error instanceof ApiError && error.status === 409) return t('hosted.taxIdentity.changedElsewhere');
  return t('hosted.taxIdentity.notSaved');
}
