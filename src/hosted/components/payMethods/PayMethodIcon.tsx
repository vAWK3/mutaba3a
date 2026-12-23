import { BankIcon, ChequeIcon, KeypadIcon, LinkIcon, WorkplaceIcon } from '../../../components/icons/generated';

export type PayMethodKind = 'BANK_TRANSFER' | 'PAY_LINK' | 'PHONE' | 'OFFICE' | 'CHEQUE' | 'CASH';

/**
 * MUT-2276: one icon per way to pay, from the custom set only. The set has no phone, cash or map-pin yet (a Claude
 * Design brief is owed), so Phone borrows the keypad, Office the workplace building and Cash has no icon (no slot).
 */
export function PayMethodIcon({ kind, size = 20 }: { kind: PayMethodKind; size?: number }) {
  switch (kind) {
    case 'BANK_TRANSFER':
      return <BankIcon size={size} />;
    case 'PAY_LINK':
      return <LinkIcon size={size} />;
    case 'CHEQUE':
      return <ChequeIcon size={size} />;
    case 'PHONE':
      return <KeypadIcon size={size} />;
    case 'OFFICE':
      return <WorkplaceIcon size={size} />;
    case 'CASH':
      return null;
  }
}
