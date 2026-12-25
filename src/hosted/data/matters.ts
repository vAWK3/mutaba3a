import type { Matter, Project } from '../api/client';
import { isZeroDecimal } from '../format/DecimalAmount';

/** How much of a fixed fee is collected, a whole percent up to 100, from the decimal strings (no floats). */
export function collectedPercent(collected: string, fee: string): string {
  const minorOf = (amount: string) => BigInt(amount.replace('.', ''));
  const total = minorOf(fee);
  if (total <= 0n) return '0';
  const percent = (minorOf(collected) * 100n) / total;
  return (percent > 100n ? 100n : percent).toString();
}

/** MUT-2612 (ADR-791): Malafat's matters on the portal. Pure rules. */
export type MattersFilter = 'all' | 'to-collect' | 'waiting';

export function filterMatters(matters: readonly Matter[], filter: MattersFilter): Matter[] {
  if (filter === 'waiting') return matters.filter((m) => !m.inMalafat);
  if (filter === 'to-collect') return matters.filter((m) => m.byCurrency.some((c) => c.toCollect !== null && !isZeroDecimal(c.toCollect) && !c.toCollect.startsWith('-')));
  return [...matters];
}

/** A person's own projects: never Malafat's matters. */
export function onlyProjects<T extends Pick<Project, 'isMatter'>>(rows: readonly T[]): T[] {
  return rows.filter((p) => !p.isMatter);
}
