import type { ComponentType } from 'react';
import {
  AccountantIcon, AttachIcon, BooksCheckIcon, CalendarIcon, CardIcon, ChequeIcon, ClientIcon, EditIcon, EmailInIcon, EmployeesIcon, ExpenseIcon, FileIcon, LockIcon, MessagesIcon, NeedsReviewIcon,
  OfficeWroteIcon, ReceiptIcon, ScanIcon, StatementIcon, SuccessIcon, SwapHorizontalIcon, UndoIcon, UploadIcon, VatPeriodIcon,
} from '../../../components/icons/generated';
import type { IconProps } from '../../../components/icons/generated/types';
import { BudgetGlyph, IssueDocumentGlyph, MissingGlyph, QuoteGlyph } from '../../components/DirectionalIcons';
import type { WaitingSource } from '../../data/waitingQueries';

/** MUT-2767: each section's own icon, so the sections differ without colour. */
export const SOURCE_ICON: Record<WaitingSource, ComponentType<IconProps>> = {
  vat_period: VatPeriodIcon,
  period_request: VatPeriodIcon,
  vat_ready: SuccessIcon,
  vat_missing: MissingGlyph,
  bill: CardIcon,
  cheque_in: ChequeIcon,
  cheque_out: ChequeIcon,
  cheque_intake: ScanIcon,
  conversation: MessagesIcon,
  inquiry: OfficeWroteIcon,
  accountant_request: AccountantIcon,
  handover: SwapHorizontalIcon,
  document_request: UploadIcon,
  quote_changes_asked: EditIcon,
  quote_accepted: QuoteGlyph,
  payroll_hours: EmployeesIcon,
  allocation_hold: LockIcon,
  expense_approval: ExpenseIcon,
  budget: BudgetGlyph,
  review: NeedsReviewIcon,
  invoice_copy: EmailInIcon,
  statements: StatementIcon,
  sent_back: UndoIcon,
  form_101: FileIcon,
  to_issue: IssueDocumentGlyph,
  to_attach: AttachIcon,
  needs_receipt: ReceiptIcon,
  month_not_closed: CalendarIcon,
  client_invite: ClientIcon,
  books_check: BooksCheckIcon,
};
