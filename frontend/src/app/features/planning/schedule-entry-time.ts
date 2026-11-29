/** Formats a Date using local calendar fields rather than UTC fields. */
export function localDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * Builds a local, timezone-free ISO datetime accepted by the scheduling API.
 * An end time equal to or before the start time belongs to the following day.
 */
export function localScheduleDatetimes(date: string, startsAt: string, endsAt: string): {
  startsAt: string;
  endsAt: string;
} {
  const startTime = normalizeTime(startsAt);
  const endTime = normalizeTime(endsAt);
  const endDate = endTime <= startTime ? addDays(date, 1) : date;

  return {
    startsAt: `${date}T${startTime}:00`,
    endsAt: `${endDate}T${endTime}:00`,
  };
}

export function timeFromDateTime(value: string): string {
  const match = /T(\d{2}:\d{2})/.exec(value);
  return match?.[1] ?? value.slice(11, 16);
}

/** Converts an installation-local datetime to an explicit UTC instant. */
export function zonedDateTime(value: string, timeZone: string): string {
  const wall = Date.parse(`${value}Z`);
  if (!Number.isFinite(wall)) throw new Error('Invalid date or time.');
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const wallAt = (instant: number) => Date.parse(`${formatter.format(new Date(instant)).replace(' ', 'T')}Z`);
  let instant = wall;
  for (let i = 0; i < 3; i++) instant += wall - wallAt(instant);
  if (wallAt(instant) !== wall) throw new Error('This local time does not exist in the installation time zone.');
  return new Date(instant).toISOString();
}

export function timeInZone(value: string, timeZone: string): string {
  if (!/(Z|[+-]\d\d:\d\d)$/i.test(value)) return timeFromDateTime(value);
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value));
}

function normalizeTime(value: string): string {
  return value.slice(0, 5);
}

function addDays(date: string, days: number): string {
  const local = new Date(`${date}T12:00:00`);
  local.setDate(local.getDate() + days);
  return localDate(local);
}
