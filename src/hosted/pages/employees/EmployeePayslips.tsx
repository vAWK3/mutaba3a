import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type Employee, type PayrollDoor } from '../../api/client';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { openPayrollDownload, usePayslips } from '../../data/payrollQueries';
import { monthLabel } from './employeeRules';

/**
 * MUT-995: the Payslips part, newest month first. The owner reads and downloads; only the accountant files
 * (`canFile`, MUT-996). A file still being scanned (MUT-56) says "Checking file" and has no Download.
 */
export function EmployeePayslips({ door, employee, canFile }: { door: PayrollDoor; employee: Employee; canFile: boolean }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const query = usePayslips(door, employee.id);
  void canFile;
  if (query.isError) return <Unreachable onRetry={() => void query.refetch()} />;
  if (!query.data) return <Skeleton />;
  const rows = [...query.data.items].sort((a, b) => b.month.localeCompare(a.month));
  if (rows.length === 0) return <p className="hp-emp-empty">{t('hosted.employees.payslips.empty')}</p>;

  async function download(payslipId: string) {
    try {
      await openPayrollDownload(() => api.payrollPayslipDownload(door, employee.id, payslipId));
    } catch {
      showToast(t('hosted.employees.errors.unreachable'), { tone: 'error' });
    }
  }

  return (
    <ul className="hp-emp-items" aria-label={t('hosted.employees.parts.payslips')}>
      {rows.map((payslip) => (
        <li key={payslip.id} className="hp-emp-item" data-testid={`payslip-${payslip.month}`}>
          <div className="hp-emp-item-head">
            <span className="hp-emp-item-name">{monthLabel(payslip.month, language)}</span>
            {payslip.scanStatus === 'CLEAN' ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => void download(payslip.id)}>
                {t('hosted.employees.payslips.download')}
              </Button>
            ) : (
              <span className="hp-emp-chip hp-emp-chip--checking">{t(payslip.scanStatus === 'PENDING' ? 'hosted.employees.payslips.checking' : 'hosted.employees.item.refused')}</span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
