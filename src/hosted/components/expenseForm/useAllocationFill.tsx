import { useState, type ReactNode } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { AllocationCheck, AllocationMismatchField, HostedProfile } from '../../api/client';
import { trackAllocationChecked, trackAllocationFilled } from '../../analytics/allocationAnalytics';
import { useAllocationCheck, useTaxAuthorityConnected } from '../../data/allocationCheckQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { minorStringToDecimal } from '../../format/minor';
import { applyReported, expectedFromValues, fillFromCheck, reportedOf, type AllocationInvoice } from '../../lib/allocationFill';
import { fieldLabel } from '../../lib/allocationProblem';
import { allocationDigits, type HostedExpenseFormValues } from './useHostedExpenseForm';

/**
 * MUT-574 phase 2 (ADR-629): Fill beside the allocation number in the expense form. On a connected profile with nine
 * digits typed, Fill runs a draft check (nothing is stored), puts the reported invoice into the empty fields and, for
 * each typed field that differs, says "Doesn't match: {field} · Tax Authority: {value}" under that field with "Use it".
 * A mismatch never blocks Save. Not connected: nothing here, and MUT-557's field is as it was.
 */
export interface AllocationFillState {
  /** Fill is offered: connected, nine digits, and the form is writable. */
  canFill: boolean;
  busy: boolean;
  fill: () => void;
  /** The draft check said it could not check: one line under the number. */
  couldnt: boolean;
  /** The "Doesn't match" line for each field that differs, to put under that field. */
  lines: Partial<Record<AllocationMismatchField, ReactNode>>;
}

type FillForm = UseFormReturn<HostedExpenseFormValues>;

export function useAllocationFill(form: FillForm, profile: HostedProfile | null, readOnly: boolean): AllocationFillState {
  const { t, language } = useLanguage();
  const connected = useTaxAuthorityConnected(profile);
  const check = useAllocationCheck(profile?.id ?? '');
  const number = form.watch('allocationNumber');
  const digits = allocationDigits(number ?? '');
  // The answer belongs to the number it was asked for: another number shows none of it.
  const [kept, setKept] = useState<{ digits: string; answer: AllocationCheck | null; failed: boolean } | null>(null);
  const here = kept && kept.digits === digits ? kept : null;
  const answer = here?.answer ?? null;
  const failed = here?.failed ?? false;
  const setAnswer = (next: AllocationCheck | null) => {
    if (digits) setKept({ digits, answer: next, failed: false });
  };

  const canFill = connected && digits !== null && !readOnly;

  const fill = () => {
    if (!digits) return;
    const values = form.getValues();
    const dateTyped = form.getFieldState('occurredAt').isDirty;
    check.mutate(
      { allocationNumber: digits, entry: 'expense', expected: expectedFromValues(values, { dateTyped }) },
      {
        onSuccess: (result) => {
          setAnswer(result);
          trackAllocationChecked(result, { entry: 'expense', trigger: 'typed' });
          if (!result.invoice) return;
          const { values: next, filled } = fillFromCheck(values, result.invoice, { dateTyped });
          for (const name of ['vendor', 'occurredAt', 'amount', 'currency', 'vatTreatment', 'vatRate'] as const) {
            if (next[name] !== values[name]) form.setValue(name, next[name] as never, { shouldDirty: true, shouldValidate: true });
          }
          if (filled.length > 0) trackAllocationFilled({ entry: 'expense', readDiffered: result.mismatches.length > 0 });
        },
        onError: () => setKept({ digits, answer: null, failed: true }),
      },
    );
  };

  const lines: AllocationFillState['lines'] = {};
  const invoice = answer?.invoice ?? null;
  if (answer?.status === 'mismatch' && invoice) {
    for (const mismatch of answer.mismatches) {
      const value = reportedText(invoice, mismatch.field, language);
      const patch = applyReported(invoice, mismatch.field);
      lines[mismatch.field] = (
        <span className="hp-allocation-line" data-testid={`allocation-mismatch-${mismatch.field}`}>
          <span>{t('hosted.allocationCheck.mismatch', { field: fieldLabel(t, mismatch.field) })}</span>
          {value && <span> · {t('hosted.allocationCheck.reported', { value })}</span>}
          {patch && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                for (const [name, next] of Object.entries(patch)) form.setValue(name as keyof HostedExpenseFormValues, next as never, { shouldDirty: true, shouldValidate: true });
                setAnswer({ ...answer, mismatches: answer.mismatches.filter((m) => m.field !== mismatch.field) });
              }}
            >
              {t('hosted.allocationCheck.useIt')}
            </Button>
          )}
        </span>
      );
    }
  }
  const couldnt = failed || answer?.status === 'couldnt_check';
  return { canFill, busy: check.isPending, fill, couldnt, lines };
}

function reportedText(invoice: AllocationInvoice, field: AllocationMismatchField, language: 'en' | 'ar' | 'he'): string {
  const value = reportedOf(invoice, field);
  if (!value) return '';
  if (field === 'amount' || field === 'vat') return formatDecimal(minorStringToDecimal(value, 'ILS'), 'ILS', language);
  if (field === 'date') return formatDay(value, language);
  return value;
}
