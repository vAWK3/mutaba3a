/**
 * MUT-1385 (epic MUT-1238): the console's time left on a thread, from its reply-by. Wall-clock time to the reply-by
 * instant (the server already set that instant on the desk's working hours, ADR-470 d5); whether a thread is due soon
 * is the server's `dueState`, never worked out here. Pure: `now` comes in.
 */
const MINUTE_MS = 60_000;
const MINUTES_PER_HOUR = 60;

export interface TimeLeft {
  late: boolean;
  hours: number;
  minutes: number;
}

export function timeLeft(replyBy: string, now: Date): TimeLeft {
  const diff = Date.parse(replyBy) - now.getTime();
  const late = diff < 0;
  // Left rounds down (never promise more than there is); late rounds up (never say less than it is).
  const total = late ? Math.ceil(-diff / MINUTE_MS) : Math.floor(diff / MINUTE_MS);
  return { late, hours: Math.floor(total / MINUTES_PER_HOUR), minutes: total % MINUTES_PER_HOUR };
}
