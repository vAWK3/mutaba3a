import { useId } from 'react';
import { useT } from '../../lib/i18n/core';
import type { TransferFieldError, TransferForm } from '../data/transferRules';
import type { TransferAnswer } from '../data/useTransferDraft';
import { RadioCards } from './RadioCards';
import { TransferDetailsFields } from './TransferDetailsFields';
import { Unfold } from './Unfold';

/**
 * MUT-1578 (ux.md F2): "Do customers pay you by transfer?" as Yes / No, the transfer fields unfolding under Yes. Shared
 * by the sign-up step and the New profile drawer. Controlled: `answer` is null until the person chooses (Later).
 * Yes opens the fields on the press frame; No while it opens reverses from where it is.
 */
export interface TransferQuestionProps {
  answer: TransferAnswer;
  onAnswer: (answer: 'yes' | 'no') => void;
  form: TransferForm;
  onForm: (patch: Partial<TransferForm>) => void;
  disabled?: boolean;
  showErrors?: boolean;
  serverField?: TransferFieldError | null;
  /** The heading is the card's own title on sign-up; the drawer shows it as a label. */
  headingTag?: 'h1' | 'span';
}

export function TransferQuestion({ answer, onAnswer, form, onForm, disabled, showErrors, serverField, headingTag: Heading = 'span' }: TransferQuestionProps) {
  const t = useT();
  const name = useId();
  const labelId = `${name}-label`;
  const options = [
    { value: 'yes' as const, label: t('hosted.businessDetails.yes') },
    { value: 'no' as const, label: t('hosted.businessDetails.no') },
  ];
  return (
    <div className="hp-transfer-question">
      <Heading className={Heading === 'h1' ? undefined : 'form-label'} id={labelId}>
        {t('hosted.businessDetails.question')}
      </Heading>
      <fieldset disabled={disabled} className="hp-bare-fieldset">
        <RadioCards name={`${name}-answer`} options={options} value={answer ?? ''} onChange={onAnswer} labelledBy={labelId} />
      </fieldset>
      <Unfold open={answer === 'yes'}>
        <TransferDetailsFields value={form} onChange={onForm} {...(disabled !== undefined ? { disabled } : {})} {...(showErrors !== undefined ? { showErrors } : {})} {...(serverField !== undefined ? { serverField } : {})} />
      </Unfold>
    </div>
  );
}
