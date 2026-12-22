/**
 * MUT-2322 (plan T8): what is still owed on an Owed entry, the one definition: gross − paid − credited − written off
 * (MUT-1662: a written-off amount is not owed, also while part of a write-off is undone and the entry is OPEN again).
 * Allocation, the serializers, reminders and Collections all read this.
 */
export function outstandingMinorOf(r: { grossMinor: bigint; paidMinor: bigint; creditedMinor: bigint; writtenOffMinor?: bigint | null }): bigint {
  return r.grossMinor - r.paidMinor - r.creditedMinor - (r.writtenOffMinor ?? 0n);
}
