import { useId, useState, type FormEvent } from 'react';
import { useT } from '../../lib/i18n/core';
import { useCreateCustomer } from '../data/customerQueries';
import { profileKey } from '../session/me';
import { useQueryClient } from '@tanstack/react-query';
import { Drawer } from './Drawer';

/** MUT-788: "Add a client" from Get started. A name is enough; the client is created on this profile. */
export function AddClientDrawer({ profileId, onClose }: { profileId: string; onClose: () => void }) {
  const t = useT();
  const ids = useId();
  const queryClient = useQueryClient();
  const createCustomer = useCreateCustomer(profileId);
  const [name, setName] = useState('');
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setMissing(true);
      return;
    }
    setFailed(false);
    try {
      await createCustomer.mutateAsync(trimmed);
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'getStarted') });
      onClose();
    } catch {
      setFailed(true);
    }
  }

  return (
    <Drawer help="customer-drawer" title={t('hosted.getStarted.addClientTitle')} onClose={onClose} closeLabel={t('hosted.getStarted.close')}
      footer={
        <button type="submit" form={`${ids}-form`} className="btn btn-primary btn-md" disabled={createCustomer.isPending}>
          {t('hosted.getStarted.add')}
        </button>
      }
    >
      <form id={`${ids}-form`} noValidate onSubmit={onSubmit}>
        {failed && (
          <p className="hp-field-error" role="alert">
            {t('hosted.auth.unreachable')}
          </p>
        )}
        <div className="hp-field">
          <label htmlFor={`${ids}-name`}>{t('hosted.getStarted.clientName')}</label>
          <input
            id={`${ids}-name`}
            className={`input ${missing ? 'input-error' : ''}`}
            type="text"
            name="client-name"
            dir="auto"
            value={name}
            aria-invalid={missing}
            aria-describedby={missing ? `${ids}-error` : undefined}
            onChange={(e) => {
              setName(e.target.value);
              setMissing(false);
            }}
          />
          {missing && (
            <p className="hp-field-error" id={`${ids}-error`}>
              {t('hosted.getStarted.clientNameRequired')}
            </p>
          )}
        </div>
      </form>
    </Drawer>
  );
}
