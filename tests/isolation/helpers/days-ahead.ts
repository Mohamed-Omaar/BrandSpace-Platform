/**
 * A wall-clock `days` from now, for a slot that is neither too soon nor beyond
 * the one-year planning horizon.
 *
 * NEVER "July of next year": from January to July that is more than a year off,
 * so the calendar rightly refuses it, and a suite green in December fails on
 * 1 January.
 */
export function localDaysAhead(days: number, time: string, now: Date = new Date()): string {
  return `${new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10)}T${time}`;
}

/** 09:00 in `zone` on the first day, a month or more ahead, when that is `utcHour` in UTC. */
export function nineWhenUtcIs(utcHour: number, zone: string, now: Date = new Date()): string {
  const hour = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hour12: false });
  for (let days = 30; days < 365; days += 1) {
    const local = localDaysAhead(days, '09:00', now);
    const at = new Date(`${local.slice(0, 10)}T${String(utcHour).padStart(2, '0')}:00:00.000Z`);
    if (hour.format(at) === '09') return local;
  }
  throw new Error(`09:00 in ${zone} is never ${utcHour}:00 UTC within a year`);
}
