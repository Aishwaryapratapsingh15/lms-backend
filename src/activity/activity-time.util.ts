// Time helpers for the activity tracker. "Days" are calendar days in the
// company's time zone (ACTIVITY_TIMEZONE, default Asia/Kolkata), written as
// YYYY-MM-DD strings, so "today" means the same thing to the Super Admin
// reading the report as it does to the salesperson being tracked.

export const DEFAULT_ACTIVITY_TIMEZONE = "Asia/Kolkata";

// The LMS frontend sends a heartbeat every 60 s while its tab is visible and
// the user has interacted with it in the last few minutes.
export const HEARTBEAT_INTERVAL_SECONDS = 60;

// Time between two heartbeats is credited as active only up to this gap. A
// longer gap means the user went idle, closed the tab or the laptop slept,
// and none of it counts.
export const MAX_CREDIT_GAP_SECONDS = 120;

// A user whose last heartbeat is newer than this is shown as online.
export const ONLINE_WINDOW_SECONDS = 150;

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function isValidDay(day: string): boolean {
  if (!DAY_PATTERN.test(day)) return false;
  return new Date(`${day}T00:00:00.000Z`).toISOString().slice(0, 10) === day;
}

/** The calendar day (YYYY-MM-DD) that `instant` falls on in `timeZone`. */
export function dayKey(instant: Date, timeZone: string): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** How far `timeZone` is ahead of UTC at `instant`, in milliseconds. */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  const wallClockAsUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  const wholeSeconds = Math.floor(instant.getTime() / 1000) * 1000;
  return wallClockAsUtc - wholeSeconds;
}

/** The UTC instant at which calendar day `day` starts in `timeZone`. */
export function startOfDay(day: string, timeZone: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  const midnightUtc = Date.UTC(year, month - 1, date);
  const firstGuess =
    midnightUtc - zoneOffsetMs(new Date(midnightUtc), timeZone);
  // Second pass corrects for zones whose offset changes on that day (DST).
  return new Date(midnightUtc - zoneOffsetMs(new Date(firstGuess), timeZone));
}

export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + days))
    .toISOString()
    .slice(0, 10);
}

/** Number of calendar days from `from` to `to`, inclusive. */
export function daysBetweenInclusive(from: string, to: string): number {
  const ms =
    new Date(`${to}T00:00:00.000Z`).getTime() -
    new Date(`${from}T00:00:00.000Z`).getTime();
  return Math.round(ms / 86_400_000) + 1;
}

/** The value Prisma expects for a `@db.Date` column holding `day`. */
export function dayToDbDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

export function dbDateToDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/**
 * Seconds of active time to credit for a heartbeat arriving at `now`, given
 * the user's previous heartbeat. The gap between the two counts in full when
 * it is short enough to mean the user was working throughout; a longer gap
 * (idle, tab closed, laptop asleep) counts as nothing.
 */
export function creditSeconds(previousBeat: Date | null, now: Date): number {
  if (!previousBeat) return 0;
  const gapSeconds = Math.floor(
    (now.getTime() - previousBeat.getTime()) / 1000,
  );
  if (gapSeconds <= 0 || gapSeconds > MAX_CREDIT_GAP_SECONDS) return 0;
  return gapSeconds;
}
