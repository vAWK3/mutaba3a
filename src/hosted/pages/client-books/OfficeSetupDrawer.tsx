import { useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { Button } from '../../../components/ui/Button';
import { Drawer } from '../../components/Drawer';
import { useSetUpOffice } from '../../data/clientManagerQueries';
import { OFFICE_DEFAULTS } from './managerRules';
import { useShownName, type NamedBusiness } from '../../data/businessName';

/**
 * MUT-1551 (epic MUT-1368, ADR-512 d3, wireframe A): an approved accountant names their office: one of the Business
 * profiles they own, or a new one with a name. The office then appears in the profile chip; its owners manage the team
 * from its settings page. Drawer-first: no page of its own.
 */
const NEW = 'new';

export function OfficeSetupDrawer({ owned, onClose }: { owned: ReadonlyArray<{ id: string } & NamedBusiness>; onClose: () => void }) {
  const bizName = useShownName();
  const { t } = useLanguage();
  const set = useSetUpOffice();
  const [choice, setChoice] = useState<string>(owned.length === 1 ? owned[0]!.id : NEW);
  const [name, setName] = useState('');
  const creating = choice === NEW;
  const ready = creating ? name.trim().length > 0 : true;

  const submit = () =>
    set.mutate(creating ? { name: name.trim(), ...OFFICE_DEFAULTS } : { profileId: choice }, { onSuccess: onClose });

  return (
    <Drawer
      title={t('hosted.office.setup.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" onClick={submit} disabled={!ready || set.isPending} data-testid="office-setup-save">
            {t('hosted.office.setup.save')}
          </Button>
        </div>
      }
    >
      <fieldset className="hp-office-setup" data-testid="office-setup">
        {owned.map((profile) => (
          <label key={profile.id} className="hp-office-choice">
            <input type="radio" name="office" value={profile.id} checked={choice === profile.id} onChange={() => setChoice(profile.id)} />
            <bdi dir="auto">{bizName(profile)}</bdi>
          </label>
        ))}
        <label className="hp-office-choice">
          <input type="radio" name="office" value={NEW} checked={creating} onChange={() => setChoice(NEW)} />
          {t('hosted.office.setup.new')}
        </label>
        {creating && (
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label={t('hosted.office.setup.name')} placeholder={t('hosted.office.setup.name')} maxLength={80} autoFocus />
        )}
      </fieldset>
      {set.isError && (
        <p className="hp-error" role="alert">
          {t('hosted.members.failed')}
        </p>
      )}
    </Drawer>
  );
}
