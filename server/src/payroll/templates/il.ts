import type { ChecklistTemplate } from './types.js';

/**
 * MUT-992 (epic MUT-989): Israel's employee document checklist, version 1. Keys, groups, required marks and the ar/en/he names
 * are final: signed off by Basel on 2026-12-03 (MUT-991). A change is a new version added beside this one, never an edit.
 */
export const IL_CHECKLIST_V1: ChecklistTemplate = {
  jurisdiction: 'IL',
  version: 1,
  items: [
    { key: 'il.id_card', group: 'START', required: true, sortOrder: 10, names: { ar: 'بطاقة الهوية مع الملحق', en: 'ID card with appendix', he: 'תעודת זהות עם ספח' } },
    { key: 'il.form101', group: 'START', required: true, sortOrder: 20, names: { ar: 'نموذج 101', en: 'Form 101', he: 'טופס 101' } },
    { key: 'il.bank_letter', group: 'START', required: true, sortOrder: 30, names: { ar: 'تأكيد حساب البنك', en: 'Bank account letter', he: 'אישור ניהול חשבון' } },
    { key: 'il.contract', group: 'START', required: true, sortOrder: 40, names: { ar: 'عقد العمل أو إشعار شروط العمل', en: 'Employment contract or terms notice', he: 'חוזה עבודה או הודעה על תנאי עבודה' } },
    { key: 'il.pension_form', group: 'START', required: false, sortOrder: 50, names: { ar: 'نموذج الانضمام لصندوق التقاعد', en: 'Pension fund joining form', he: 'טופס הצטרפות לקרן פנסיה' } },
    { key: 'il.study_fund', group: 'START', required: false, sortOrder: 60, names: { ar: 'نموذج صندوق الاستكمال', en: 'Study fund form', he: 'טופס קרן השתלמות' } },
    { key: 'il.work_permit', group: 'START', required: false, sortOrder: 70, names: { ar: 'تصريح العمل', en: 'Work permit', he: 'היתר עבודה' } },
    { key: 'il.tax_credit', group: 'START', required: false, sortOrder: 80, names: { ar: 'شهادات نقاط الاستحقاق', en: 'Tax credit certificates', he: 'אישורים לנקודות זיכוי' } },
    { key: 'il.notice', group: 'LEAVING', required: true, sortOrder: 10, names: { ar: 'إشعار ترك العمل أو الفصل', en: 'Notice of leaving or dismissal', he: 'הודעה על סיום העסקה' } },
    { key: 'il.form161', group: 'LEAVING', required: true, sortOrder: 20, names: { ar: 'نموذج 161', en: 'Form 161', he: 'טופס 161' } },
    { key: 'il.final_payslip', group: 'LEAVING', required: true, sortOrder: 30, names: { ar: 'قسيمة الراتب الأخيرة', en: 'Final payslip', he: 'תלוש שכר אחרון' } },
    { key: 'il.pension_release', group: 'LEAVING', required: false, sortOrder: 40, names: { ar: 'كتاب تحرير صندوق التقاعد', en: 'Pension release letter', he: 'מכתב שחרור כספי פנסיה' } },
    { key: 'il.severance', group: 'LEAVING', required: false, sortOrder: 50, names: { ar: 'حساب تعويض نهاية الخدمة', en: 'Severance calculation', he: 'חישוב פיצויי פיטורין' } },
  ],
};
