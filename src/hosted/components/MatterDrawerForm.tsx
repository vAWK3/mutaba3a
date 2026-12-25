import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import { ApiError, apiErrorReason, type Project } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { useAttemptKey } from '../data/attemptKey';
import { PROJECT_NAME_MAX } from '../data/projects';
import { useSaveProject } from '../data/projectQueries';
import { ClientPicker } from './ClientPicker';
import { Drawer } from './Drawer';
import { usePendingPicks } from './usePendingPicks';

/**
 * MUT-2612 (ADR-793, ux.md A): New matter asks its name and customer. With `matter`, it renames one Malafat doesn't have
 * yet (the server refuses one it has).
 */
export function MatterFormDrawer({ profileId, matter, onClose, onSaved }: { profileId: string; matter?: Project; onClose: () => void; onSaved: (matter: Project) => void }) {
  const { t } = useLanguage();
  const ids = useId();
  const attempt = useAttemptKey();
  const save = useSaveProject(profileId);
  const picks = usePendingPicks();
  const [name, setName] = useState(matter?.name ?? '');
  const [customer, setCustomer] = useState(matter?.customerId ?? '');
  const [errors, setErrors] = useState<{ name?: string; customer?: string; form?: string }>({});

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const next: typeof errors = {};
    if (!name.trim()) next.name = t('hosted.projects.err.nameRequired');
    if (!matter && !customer) next.customer = t('hosted.projects.err.customerRequired');
    setErrors(next);
    if (next.name || next.customer) return;
    try {
      if (matter) {
        onSaved(await save.mutateAsync({ projectId: matter.id, version: matter.version, body: { name: name.trim() } }));
      } else {
        const body = { name: name.trim(), customerId: customer, isMatter: true };
        const created = await save.mutateAsync({ body, key: attempt.keyFor(body) });
        attempt.succeeded();
        void trackPortal('matter_created', {});
        onSaved(created);
      }
    } catch (error) {
      if (error instanceof ApiError && (error.status === 422 || error.status === 409)) attempt.succeeded();
      const reason = error instanceof ApiError ? apiErrorReason(error) : null;
      setErrors(reason === 'PROJECT_NAME_TAKEN' ? { name: t('hosted.mattersPage.nameTaken') } : { form: t('hosted.projects.err.generic') });
    }
  }

  return (
    <Drawer
      title={t(matter ? 'hosted.mattersPage.rename' : 'hosted.mattersPage.new')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={`${ids}-form`} disabled={save.isPending || picks.pending}>
            {t(save.isPending ? 'common.saving' : matter ? 'common.save' : 'hosted.mattersPage.add')}
          </Button>
        </div>
      }
    >
      <form id={`${ids}-form`} className="hp-group-form" onSubmit={picks.guard(submit)} noValidate>
        {errors.form && (
          <div className="hp-banner hp-banner-error" role="alert">
            {errors.form}
          </div>
        )}
        <div className="form-group">
          <label className="form-label" htmlFor={`${ids}-name`}>
            {t('hosted.projects.name')}
          </label>
          <input id={`${ids}-name`} className="input" value={name} maxLength={PROJECT_NAME_MAX} aria-invalid={Boolean(errors.name)} onChange={(event) => setName(event.target.value)} />
          {errors.name && <p className="form-error">{errors.name}</p>}
        </div>
        {!matter && (
          <div className="form-group">
            <label className="form-label" htmlFor={`${ids}-customer`}>
              {t('hosted.projects.customerRequired')}
            </label>
            <ClientPicker profileId={profileId} id={`${ids}-customer`} value={customer} onChange={setCustomer} canCreate onCreatingChange={picks.track} />
            {errors.customer && <p className="form-error">{errors.customer}</p>}
          </div>
        )}
      </form>
    </Drawer>
  );
}
