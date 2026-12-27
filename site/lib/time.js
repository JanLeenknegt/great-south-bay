// Dates are 'YYYY-MM-DD' strings and times are minutes after midnight, always New York local time,
// so nothing here depends on the phone's own time zone.

export const TZ = 'America/New_York';

export function nyNow(at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const utc = (iso) => new Date(iso + 'T00:00:00Z');

export function isoDate(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null; // e.g. 2/30
  return t.toISOString().slice(0, 10);
}

export function addDays(iso, n) {
  const t = utc(iso);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** Monday = 0 ... Sunday = 6 */
export const weekday = (iso) => (utc(iso).getUTCDay() + 6) % 7;

export const longDate = (iso) =>
  utc(iso).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });

/** 600 -> '10:00am'. Times past midnight (GTFS 24:10) wrap to '12:10am'. */
export function fmtTime(minutes) {
  const h = Math.floor(minutes / 60) % 24;
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`;
}

/** Clock time of a timestamp in New York; adds the date when it is not `today`. */
export function fmtStamp(ms, today = nyNow().date) {
  const { date, minutes } = nyNow(new Date(ms));
  if (date === today) return fmtTime(minutes);
  const [, m, d] = date.split('-');
  return `${Number(m)}/${Number(d)}, ${fmtTime(minutes)}`;
}
