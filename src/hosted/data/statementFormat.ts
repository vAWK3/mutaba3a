/**
 * MUT-665 (Basel, 2026-11-29): the Statement drawer opens on the format last used for that profile. Kept in this
 * browser, per person and profile (the FirmOnBanner precedent, `data/firmBanner.ts`); never sent anywhere. A storage
 * that throws reads nothing, and a format it refuses to keep lasts for the drawer only.
 */

export const STATEMENT_FORMATS = ['CLIENT', 'ACCOUNTANT', 'CSV'] as const;
export type StatementFormat = (typeof STATEMENT_FORMATS)[number];

export function statementFormatKey(userId: string, profileId: string): string {
  return `mutaba3a-statement-format:${userId}:${profileId}`;
}

export function readStatementFormat(key: string): StatementFormat | null {
  try {
    const value = localStorage.getItem(key);
    return (STATEMENT_FORMATS as readonly string[]).includes(value ?? '') ? (value as StatementFormat) : null;
  } catch {
    return null;
  }
}

export function rememberStatementFormat(key: string, format: StatementFormat): void {
  try {
    localStorage.setItem(key, format);
  } catch {
    // Private windows can refuse storage; the drawer keeps the pick until it closes
  }
}

export interface InitialStatementFormatInput {
  /** Signed out the server's PDF routes do not exist: the spreadsheet only. */
  signedOut: boolean;
  /** The owner starts on For the client; anyone else on For the accountant. */
  owner: boolean;
  remembered: StatementFormat | null;
  /** The formats this viewer is offered; every one when signed in today. */
  offered?: readonly StatementFormat[];
}

/** The format the drawer opens on: the one last used when this viewer has it, else the role's default. */
export function initialStatementFormat({ signedOut, owner, remembered, offered = STATEMENT_FORMATS }: InitialStatementFormatInput): StatementFormat {
  if (signedOut) return 'CSV';
  if (remembered && offered.includes(remembered)) return remembered;
  return owner ? 'CLIENT' : 'ACCOUNTANT';
}
