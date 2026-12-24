import { useId, useState } from 'react';
import { EntityTypeahead, type TypeaheadOption } from '../../../components/ui/EntityTypeahead';
import { useLanguage } from '../../../lib/i18n/core';
import { ApiError, apiErrorReason, type BusinessPaperTypeRequest } from '../../api/client';
import { useAddPaperType, usePaperTypes } from '../../data/paperQueries';
import { useOnline } from '../../data/useOnline';
import './papers.css';

/** The server's own limit on a name. */
const NAME_MAX = 60;
const NEW_OPTION = 'new';

/**
 * MUT-2400 (ADR-766): the accountant adds a document to a client the way the pickers add anything new: pick one of their
 * types, or type a name, which is saved and picked in one step. Renaming and removing are on Makhzan's page. Nothing
 * shows where the types aren't offered (the server's 404).
 */
export function AddPaperType({ profileId }: { profileId: string }) {
  const { t } = useLanguage();
  const id = useId();
  const online = useOnline();
  const types = usePaperTypes(profileId, true);
  const add = useAddPaperType(profileId);
  const [text, setText] = useState('');
  if (!types.data) return null;

  const typed = text.trim();
  const lower = typed.toLowerCase();
  const open = types.data.items.filter((type) => !type.used && type.name.toLowerCase().includes(lower));
  const options: TypeaheadOption[] = open.map((type) => ({ id: type.id, label: type.name, isNew: false }));
  if (typed && !types.data.items.some((type) => type.name.toLowerCase() === lower)) options.push({ id: NEW_OPTION, label: typed, isNew: true });

  const pick = async (option: TypeaheadOption) => {
    const body: BusinessPaperTypeRequest = option.isNew ? { name: option.label } : { typeId: option.id };
    try {
      await add.mutateAsync(body);
      setText('');
      return true;
    } catch {
      return false;
    }
  };

  return (
    <div className="hp-paper-add-type" data-testid="paper-add-type">
      <label className="form-label" htmlFor={id}>
        {t('hosted.papers.addType')}
      </label>
      <EntityTypeahead
        id={id}
        options={options}
        inputValue={text}
        onInputChange={(value) => {
          setText(value);
          if (add.isError) add.reset();
        }}
        onSelect={pick}
        placeholder={t('hosted.papers.typeName')}
        createLabel={t('hosted.papers.add')}
        maxLength={NAME_MAX}
        disabled={!online}
      />
      {add.isError && (
        <p className="form-error" role="alert">
          {t(add.error instanceof ApiError && apiErrorReason(add.error) === 'TYPE_CAP' ? 'hosted.papers.typeCap' : 'hosted.papers.typeErr')}
        </p>
      )}
      {types.data.manageUrl && (
        <a href={types.data.manageUrl} target="_blank" rel="noopener noreferrer">
          {t('hosted.papers.manageTypes')}
        </a>
      )}
    </div>
  );
}
