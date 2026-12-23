import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { DateInput } from '../../components/ui/DateInput';
import { useLanguage } from '../../lib/i18n/core';
import { ApiError, apiErrorReason, type CreateProjectRequest, type Project, type UpdateProjectRequest } from '../api/client';
import { useAttemptKey } from '../data/attemptKey';
import { checkProject, PROJECT_NAME_MAX } from '../data/projects';
import { useSaveProject } from '../data/projectQueries';
import { useProfile } from '../session/me';
import { ClientPicker } from './ClientPicker';
import { Drawer } from './Drawer';
import { usePendingPicks } from './usePendingPicks';

/**
 * New project / Edit project (MUT-1457, ADR-475, ux.md §1.5.1): Name, Customer (optional; prefilled from a customer page
 * or the drawer that opened it; required on a profile Malafat writes), From and To (optional, informational). Errors sit
 * under their field: empty name, name taken, the 200 cap. No explainer text.
 */
type Field = 'name' | 'customer' | 'endOn' | 'form';
type Errors = Partial<Record<Field, string>>;

export interface ProjectDrawerProps {
  profileId: string;
  /** Present when editing. */
  project?: Project;
  /** The customer a new project starts with (the customer page, or the drawer that opened this one). */
  customerId?: string;
  /** A name typed in the picker's "New project" row. */
  initialName?: string;
  onClose: () => void;
  onSaved: (project: Project, created: boolean) => void;
}

export function ProjectDrawer({ profileId, project, customerId, initialName, onClose, onSaved }: ProjectDrawerProps) {
  const { t } = useLanguage();
  const profile = useProfile();
  const ids = useId();
  const attempt = useAttemptKey();
  const save = useSaveProject(profileId);
  const editing = Boolean(project);
  const customerRequired = profile.writerOfRecord !== null;
  const [name, setName] = useState(project?.name ?? initialName ?? '');
  const [customer, setCustomer] = useState(project?.customerId ?? customerId ?? '');
  const [startOn, setStartOn] = useState(project?.startOn ?? '');
  const [endOn, setEndOn] = useState(project?.endOn ?? '');
  const [errors, setErrors] = useState<Errors>({});
  const picks = usePendingPicks();
  const e = (key: string) => t(`hosted.projects.err.${key}`);

  function apiErrors(error: unknown): Errors {
    if (!(error instanceof ApiError)) return { form: e('generic') };
    const reason = apiErrorReason(error) ?? error.code;
    switch (reason) {
      case 'PROJECT_NAME_TAKEN':
        return { name: e('nameTaken') };
      case 'PROJECT_CAP':
        return { form: e('cap') };
      case 'END_BEFORE_START':
        return { endOn: e('endBeforeStart') };
      case 'CUSTOMER_REQUIRED':
        return { customer: e('customerRequired') };
      case 'NAME_REQUIRED':
        return { name: e('nameRequired') };
      default:
        return { form: e('generic') };
    }
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const found = checkProject({ name, startOn, endOn });
    const next: Errors = {};
    if (found.name) next.name = e(found.name);
    if (found.endOn) next.endOn = e(found.endOn);
    if (customerRequired && !customer && !editing) next.customer = e('customerRequired');
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    try {
      if (project) {
        const body: UpdateProjectRequest = { name: name.trim(), startOn: startOn || null, endOn: endOn || null };
        onSaved(await save.mutateAsync({ projectId: project.id, version: project.version, body }), false);
      } else {
        const body: CreateProjectRequest = { name: name.trim(), ...(customer ? { customerId: customer } : {}), ...(startOn ? { startOn } : {}), ...(endOn ? { endOn } : {}) };
        const created = await save.mutateAsync({ body, key: attempt.keyFor(body) });
        attempt.succeeded();
        onSaved(created, true);
      }
    } catch (error) {
      // A refusal ends the attempt: the same body sent again must not replay the cached 422.
      if (error instanceof ApiError && error.status === 422) attempt.succeeded();
      if (error instanceof ApiError && error.status === 409) attempt.succeeded();
      setErrors(apiErrors(error));
    }
  }

  const fieldError = (field: Field) =>
    errors[field] && (
      <p className="form-error" id={`${ids}-${field}-error`}>
        {errors[field]}
      </p>
    );
  const describedBy = (field: Field) => (errors[field] ? `${ids}-${field}-error` : undefined);

  return (
    <Drawer
      title={t(editing ? 'hosted.projects.editTitle' : 'hosted.projects.new')}
      onClose={onClose}
      closeLabel={t('common.close')}
      help="expenses"
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={`${ids}-form`} disabled={save.isPending || picks.pending}>
            {t(save.isPending ? 'common.saving' : 'common.save')}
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
          <input
            id={`${ids}-name`}
            className="input"
            value={name}
            maxLength={PROJECT_NAME_MAX}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={describedBy('name')}
            onChange={(event) => setName(event.target.value)}
          />
          {fieldError('name')}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor={`${ids}-customer`}>
            {t(customerRequired ? 'hosted.projects.customerRequired' : 'hosted.projects.customer')}
          </label>
          {/* A project's customer is set at creation: the server keeps it for life (its entries follow it) */}
          <ClientPicker profileId={profileId} id={`${ids}-customer`} value={customer} onChange={setCustomer} disabled={editing} canCreate={!customerRequired} onCreatingChange={picks.track} />
          {fieldError('customer')}
        </div>
        <div className="hp-group-dates">
          <div className="form-group">
            <label className="form-label" htmlFor={`${ids}-from`}>
              {t('hosted.projects.from')}
            </label>
            <DateInput id={`${ids}-from`} className="input" value={startOn} onChange={(event) => setStartOn(event.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor={`${ids}-to`}>
              {t('hosted.projects.to')}
            </label>
            <DateInput
              id={`${ids}-to`}
              className="input"
              value={endOn}
              min={startOn || undefined}
              aria-invalid={Boolean(errors.endOn)}
              aria-describedby={describedBy('endOn')}
              onChange={(event) => setEndOn(event.target.value)}
            />
            {fieldError('endOn')}
          </div>
        </div>
      </form>
    </Drawer>
  );
}
