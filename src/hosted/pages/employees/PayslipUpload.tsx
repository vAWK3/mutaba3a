import { useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import type { PayrollDoor } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { useToast } from '../../components/Toast';
import { useUploadPayslip } from '../../data/payrollQueries';
import { PAYSLIP_FILE_MAX_BYTES, fileProblem } from './employeeRules';
import type { AfterHours } from './hoursRules';

/**
 * MUT-996 / MUT-2576: one month's payslip for one employee, chosen and filed at once: the Payroll row's button and the
 * Hours part's. `replace`: the payslip on file is older than the hours.
 */
export function PayslipUploadButton({
  door,
  employee,
  month,
  replace,
  afterHours,
  primary = false,
  onProblem,
}: {
  door: PayrollDoor;
  employee: { id: string; firstName: string; lastName: string };
  month: string;
  replace?: boolean;
  /** MUT-2576: what this upload answers; absent where the hours aren't read. */
  afterHours?: AfterHours;
  primary?: boolean;
  onProblem?: (problem: boolean) => void;
}) {
  const t = useT();
  const showToast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadPayslip(door, employee.id);
  const [problem, setProblem] = useState(false);
  const label = t(replace ? 'hosted.employees.hours.replace' : 'hosted.employees.payslips.upload');

  const report = (bad: boolean) => {
    setProblem(bad);
    onProblem?.(bad);
  };

  async function pick(file: File | undefined) {
    if (!file) return;
    if (fileProblem(file, { types: ['application/pdf'], maxBytes: PAYSLIP_FILE_MAX_BYTES })) {
      report(true);
      showToast(t('hosted.employees.errors.payslipType'), { tone: 'error' });
      return;
    }
    report(false);
    try {
      await upload.mutateAsync({ month, file });
      void trackPortal('payroll_payslip_uploaded', { mode: 'single', ...(afterHours ? { after_hours: afterHours } : {}) });
    } catch {
      report(true);
      showToast(t('hosted.employees.errors.unreachable'), { tone: 'error' });
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept=".pdf,application/pdf"
        aria-label={`${label} ${employee.firstName} ${employee.lastName}`}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Button
        type="button"
        variant={primary ? 'primary' : 'ghost'}
        size="sm"
        aria-invalid={problem || undefined}
        isLoading={upload.isPending}
        onClick={(e) => {
          e.stopPropagation();
          input.current?.click();
        }}
      >
        {label}
      </Button>
    </>
  );
}
