import { useId, useMemo, useState, type FormEvent } from 'react';
import { SearchInput } from '../../../components/filters/SearchInput';
import { useLanguage } from '../../../lib/i18n/core';
import { useVendorSuggestions } from '../../data/expenseQueries';
import { useCustomerDirectory } from '../../data/queries';
import type { AssignTo, UnassignedFile } from '../../data/unassignedQueries';
import { Skeleton, Unreachable } from '../../components/QueryView';

/** MUT-2547: who the files belong to: someone already here, or someone new. */

const SHOWN = 30;
type Party = { kind: 'CUSTOMER' | 'SUPPLIER'; id: string; name: string };

export interface PickPartyProps {
  profileId: string;
  can: Pick<UnassignedFile['can'], 'customer' | 'supplier'>;
  /** Best first; shown until something is typed. */
  matches: UnassignedFile['matches'];
  onPick: (party: Party) => void;
}

/** Customers and suppliers in one list, the best matches first, then everyone the search finds. */
export function PickParty({ profileId, can, matches, onPick }: PickPartyProps) {
  const { t } = useLanguage();
  const [q, setQ] = useState('');
  const typed = q.trim();
  const customers = useCustomerDirectory(profileId);
  const vendors = useVendorSuggestions(profileId, typed);

  const rows = useMemo<Party[]>(() => {
    const lower = typed.toLowerCase();
    const best: Party[] = typed ? [] : matches.map(({ kind, id, name }) => ({ kind, id, name }));
    const found: Party[] = [
      ...(can.customer ? [...(customers.data?.values() ?? [])].filter((c) => c.name.toLowerCase().includes(lower)).map((c) => ({ kind: 'CUSTOMER' as const, id: c.id, name: c.name })) : []),
      ...(can.supplier ? (vendors.data?.items ?? []).map((v) => ({ kind: 'SUPPLIER' as const, id: v.id, name: v.name })) : []),
    ].sort((a, b) => a.name.localeCompare(b.name));
    const seen = new Set<string>();
    return [...best, ...found].filter((p) => (p.kind === 'CUSTOMER' ? can.customer : can.supplier) && !seen.has(p.id) && seen.add(p.id)).slice(0, SHOWN);
  }, [typed, matches, can.customer, can.supplier, customers.data, vendors.data]);

  const reading = (can.customer && customers.isPending) || (can.supplier && vendors.isPending);
  const failed = (can.customer && customers.isError) || (can.supplier && vendors.isError);
  return (
    <div className="hp-una-pick">
      <SearchInput value={q} onChange={setQ} placeholder={t('common.search')} inputProps={{ 'aria-label': t('hosted.unassigned.choose') }} />
      {rows.length > 0 ? (
        <ul className="hp-una-parties">
          {rows.map((party) => (
            <li key={party.id}>
              <button type="button" className="hp-una-party press" onClick={() => onPick(party)}>
                <span dir="auto">{party.name}</span>
                <span className="hp-muted">{t(party.kind === 'CUSTOMER' ? 'hosted.budget.customer' : 'hosted.listFilters.supplier')}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : failed ? (
        <Unreachable
          onRetry={() => {
            void customers.refetch();
            void vendors.refetch();
          }}
        />
      ) : reading ? (
        <Skeleton rows={3} />
      ) : (
        <p className="hp-muted">{t('hosted.linkedDocs.noResults')}</p>
      )}
    </div>
  );
}

export interface NewPartyProps {
  kind: 'CUSTOMER' | 'SUPPLIER';
  initial: { name: string; taxNumber: string; phone: string };
  formId: string;
  onSubmit: (to: AssignTo) => void;
}

/** Someone new, filled with what was read. A customer's phone is not asked: the file's approval keeps a name and a number. */
export function NewParty({ kind, initial, formId, onSubmit }: NewPartyProps) {
  const { t } = useLanguage();
  const id = useId();
  const [values, setValues] = useState(initial);
  const [missing, setMissing] = useState(false);
  const fields = [
    { key: 'name' as const, label: 'hosted.client.business.name', max: 200, dir: 'auto' },
    { key: 'taxNumber' as const, label: 'hosted.vendorPage.taxId', max: 32, dir: 'ltr' },
    ...(kind === 'SUPPLIER' ? [{ key: 'phone' as const, label: 'hosted.vendorPage.phone', max: 32, dir: 'ltr' }] : []),
  ];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = values.name.trim();
    if (!name) return setMissing(true);
    const taxNumber = values.taxNumber.trim() || null;
    onSubmit(kind === 'CUSTOMER' ? { kind, name, taxNumber } : { kind, name, taxNumber, phone: values.phone.trim() || null });
  };
  return (
    <form id={formId} onSubmit={submit} noValidate>
      {fields.map((field) => (
        <div className="form-group" key={field.key}>
          <label className="form-label" htmlFor={`${id}-${field.key}`}>
            {t(field.label)}
          </label>
          {field.dir === 'ltr' ? (
            <input
              dir="ltr"
              id={`${id}-${field.key}`}
              className="input"
              type="text"
              maxLength={field.max}
              autoComplete="off"
              aria-invalid={(field.key === 'name' && missing) || undefined}
              aria-describedby={field.key === 'name' && missing ? `${id}-error` : undefined}
              value={values[field.key]}
              onChange={(e) => {
                setValues({ ...values, [field.key]: e.target.value });
                if (field.key === 'name') setMissing(false);
              }}
            />
          ) : (
            <input
              dir="auto"
              id={`${id}-${field.key}`}
              className="input"
              type="text"
              maxLength={field.max}
              autoComplete="off"
              aria-invalid={(field.key === 'name' && missing) || undefined}
              aria-describedby={field.key === 'name' && missing ? `${id}-error` : undefined}
              value={values[field.key]}
              onChange={(e) => {
                setValues({ ...values, [field.key]: e.target.value });
                if (field.key === 'name') setMissing(false);
              }}
            />
          )}
          {field.key === 'name' && missing && (
            <p className="form-error" id={`${id}-error`} role="alert">
              {t('hosted.suppliers.errors.name')}
            </p>
          )}
        </div>
      ))}
    </form>
  );
}
