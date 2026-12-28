export const NOT_UPDATED = "Not updated yet";

// Anything at or before this is "not a real timestamp" (null, 0, "1970-01-01..." from an uninitialised column)
const EARLIEST_REAL_DATE = Date.UTC(2000, 0, 1);

/** Returns a valid Date, or null for null / undefined / "" / 0 / garbage / the Unix epoch. */
export function parseTimestamp(value) {
  if (value === null || value === undefined || value === "" || value === 0) return null;
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  if (Number.isNaN(time) || time < EARLIEST_REAL_DATE) return null;
  return date;
}

/** "12 Oct 2026, 3:04 pm" in the viewer's own time zone, or an honest fallback - never 1 January 1970. */
export function formatDateTime(value, fallback = NOT_UPDATED) {
  const date = parseTimestamp(value);
  if (!date) return fallback;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function formatDate(value, fallback = NOT_UPDATED) {
  const date = parseTimestamp(value);
  if (!date) return fallback;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}
