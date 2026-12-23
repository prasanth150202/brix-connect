/**
 * Dates as text, identical wherever they are produced.
 *
 * The server and a visitor's browser differ in time zone and language, so toLocaleString() gives each a
 * different text; React then discards the server's page and rebuilds it. Always name the time zone here.
 */
type When = Date | string;

function parts(when: When, timeZone: string) {
  const opts = { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true } as const;
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-US", { ...opts, timeZone });
  } catch {
    fmt = new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" });
  }
  // Assembled by hand: the separators Intl puts between parts vary between Node and browser versions.
  const p = Object.fromEntries(fmt.formatToParts(new Date(when)).map((x) => [x.type, x.value]));
  return { short: `${p.day} ${p.month}`, date: `${p.day} ${p.month} ${p.year}`, time: `${p.hour}:${p.minute} ${p.dayPeriod.toLowerCase()}` };
}

/** "23 Dec 2026" */
export const formatDate = (when: When, timeZone: string) => parts(when, timeZone).date;

/** "23 Dec 2026, 4:05 pm" */
export function formatDateTime(when: When, timeZone: string) {
  const p = parts(when, timeZone);
  return `${p.date}, ${p.time}`;
}

/** "23 Dec" for a calendar day such as "2026-12-23". */
export const formatDay = (day: string) => parts(`${day}T00:00:00Z`, "UTC").short;

/** The time if it is today, otherwise the day: "4:05 pm" or "23 Dec". */
export function formatRecent(when: When, timeZone: string, now: Date = new Date()) {
  const p = parts(when, timeZone);
  return p.date === parts(now, timeZone).date ? p.time : p.short;
}
