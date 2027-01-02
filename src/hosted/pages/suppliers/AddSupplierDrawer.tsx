import { useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { ApiError, apiErrorReason } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { useCreateSupplier } from '../../data/supplierQueries';
import { useProfile } from '../../session/me';
import { asksSupplierCountry, SupplierCountry } from './SupplierCountry';

const FORM_ID = 'hosted-add-supplier';
const FIELDS = [
  { name: 'name', label: 'hosted.cheques.columns.supplier', maxLength: 200 },
  { name: 'registrationNo', label: 'hosted.vendorPage.taxId', maxLength: 40, ltr: true },
  { name: 'phone', label: 'hosted.vendorPage.phone', maxLength: 40, ltr: true },
  { name: 'email', label: 'hosted.vendorPage.email', maxLength: 200, ltr: true },
] as const;
type Values = Record<(typeof FIELDS)[number]['name'], string>;

/** MUT-2551: add a supplier by hand: its name, and its tax number, phone and email where known. */
export function AddSupplierDrawer({ profileId, onClose, onAdded }: { profileId: string; onClose: () => void; onAdded: (vendorId: string) => void }) {
  const { t } = useLanguage();
  const create = useCreateSupplier(profileId);
  const countryShown = asksSupplierCountry(useProfile());
  const [country, setCountry] = useState('');
  const [values, setValues] = useState<Values>({ name: '', registrationNo: '', phone: '', email: '' });
  const [error, setError] = useState<{ field: string; key: string } | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (create.isPending) return;
    const given = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v !== '')) as Partial<Values>;
    if (!given.name) return setError({ field: 'name', key: 'hosted.suppliers.errors.name' });
    if (given.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(given.email)) return setError({ field: 'email', key: 'hosted.suppliers.errors.email' });
    setError(null);
    try {
      const vendor = await create.mutateAsync({ ...given, name: given.name, ...(country ? { country } : {}) });
      void trackPortal('supplier_added', { has_tax_number: Boolean(given.registrationNo) });
      onAdded(vendor.id);
    } catch (failure) {
      const reason = failure instanceof ApiError ? apiErrorReason(failure) : null;
      setError(reason === 'VENDOR_NAME_EMPTY' ? { field: 'name', key: 'hosted.suppliers.errors.name' } : { field: '', key: 'hosted.cheques.errors.failed' });
    }
  };

  return (
    <Drawer
      title={t('hosted.suppliers.add')}
      closeLabel={t('common.close')}
      onClose={onClose}
      footer={
        <Button type="submit" form={FORM_ID} disabled={create.isPending}>
          {create.isPending ? t('common.saving') : t('common.save')}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate>
        {FIELDS.map((f) => (
          <div className="form-group" key={f.name}>
            <label className="form-label" htmlFor={`${FORM_ID}-${f.name}`}>
              {t(f.label)}
            </label>
            {'ltr' in f ? (
              <input
                dir="ltr"
                id={`${FORM_ID}-${f.name}`}
                className="input"
                type="text"
                maxLength={f.maxLength}
                autoComplete="off"
                aria-invalid={error?.field === f.name || undefined}
                value={values[f.name]}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
              />
            ) : (
              <input
                dir="auto"
                id={`${FORM_ID}-${f.name}`}
                className="input"
                type="text"
                maxLength={f.maxLength}
                autoComplete="off"
                aria-invalid={error?.field === f.name || undefined}
                value={values[f.name]}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
              />
            )}
            {error?.field === f.name && <p className="form-error">{t(error.key)}</p>}
          </div>
        ))}
        {countryShown && (
          <div className="form-group">
            <SupplierCountry id={`${FORM_ID}-country`} value={country} onChange={setCountry} />
          </div>
        )}
        {error?.field === '' && (
          <p className="form-error" role="alert">
            {t(error.key)}
          </p>
        )}
      </form>
    </Drawer>
  );
}
