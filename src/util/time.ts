/** Calendar helpers that respect the configured time zone for daily/weekly caps. */

function parts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day) };
}

/** "YYYY-MM-DD" in the given time zone. */
export function dayKey(date: Date, timeZone: string): string {
  const { y, m, d } = parts(date, timeZone);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** ISO week key "YYYY-Www" in the given time zone (weeks start Monday). */
export function weekKey(date: Date, timeZone: string): string {
  const { y, m, d } = parts(date, timeZone);
  const local = new Date(Date.UTC(y, m - 1, d));
  const dow = local.getUTCDay() || 7; // Mon=1..Sun=7
  local.setUTCDate(local.getUTCDate() + 4 - dow); // Thursday of this week
  const yearStart = new Date(Date.UTC(local.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((local.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${local.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Milliseconds from `date` until the next 00:00 in the given time zone. */
export function msUntilNextDay(date: Date, timeZone: string): number {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, Number(x.value)]));
  const elapsed = ((p.hour ?? 0) * 3600 + (p.minute ?? 0) * 60 + (p.second ?? 0)) * 1000 + date.getMilliseconds();
  return 86_400_000 - elapsed;
}

/** Discord timestamp markup: shows in each viewer's local time. */
export function discordTime(date: Date, style: 't' | 'T' | 'd' | 'D' | 'f' | 'F' | 'R' = 'f'): string {
  return `<t:${Math.floor(date.getTime() / 1000)}:${style}>`;
}

/** Date + time with seconds, e.g. "27/11/2026 14:03:09" localized for the viewer. */
export function discordDateTimeSeconds(date: Date): string {
  return `${discordTime(date, 'd')} ${discordTime(date, 'T')}`;
}

/** "2026-11-27 14:03:09 UTC" */
export function utcStamp(date: Date): string {
  return `${date.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}
