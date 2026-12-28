// Combine LIRR trains and ferries into at most two options per leg. Going rules are from handoff/README.md;
// the return rules were revised on 28 Dec 2026.

import { OUT, BACK, departures, scheduleFor } from './ferry.js';
import { fmtTime } from './time.js';

export const OUT_BUFFER = 15;             // LIRR arrival at Bay Shore -> ferry departure
// Return waits run from the ferry's departure from the town to the train's departure.
export const BACK_MIN = 45;               // shortest wait for a train from Bay Shore
export const BACK_SAFE = 60;              // under this, also list the next train from Babylon
export const BACK_LONG = 90;              // over this, also list the first train from Babylon after BACK_SAFE
export const EARLIEST_FERRY = 8 * 60;
export const NOON = 12 * 60;
export const MAX_OPTIONS = 2;
export const STRIP_START = 8, STRIP_COLS = 11;   // hourly strip: 8a ... 6p

export const TOWNS = [
  { id: 'saltaire', name: 'Saltaire' },
  { id: 'fair-harbor', name: 'Fair Harbor' },
  { id: 'dunewood', name: 'Dunewood' },
  { id: 'ocean-beach', name: 'Ocean Beach' },
];

/** Hourly strip column of a time, or -1 when it falls outside the strip (7pm and later). */
export const stripCol = (minutes) => {
  const c = Math.floor(minutes / 60) - STRIP_START;
  return c >= 0 && c < STRIP_COLS ? c : -1;
};

/** Trains are [depart, arrive, change, minute at Babylon], change '' | 'J' | 'B'; the last only from Bay Shore. */
const ride = (from, to, t, wait) => ({ from, to, depart: t[0], arrive: t[1], change: t[2] || '', wait });
const option = (ferry, trains) => ({
  ferry: ferry.depart, trains,
  col: stripCol(ferry.depart), check: ferry.uncertain ? (ferry.note || 'Dates not confirmed') : '',
});

/** First two ferries with a usable train; for each, the latest train arriving early enough. */
export function planGoing(trains, ferries, limit = MAX_OPTIONS) {
  const out = [];
  for (const f of ferries) {
    const ok = trains.filter((t) => t[1] + OUT_BUFFER <= f.depart);
    if (!ok.length) continue;
    const t = ok.reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] > a[0]) ? b : a));
    out.push(option(f, [ride('Penn', 'Bay Shore', t, f.depart - t[1])]));
    if (out.length === limit) break;
  }
  return out;
}

/** The first train leaving at or after a time; the faster one if two leave together. */
const firstFrom = (trains, at) => trains.filter((t) => t[0] >= at)
  .reduce((a, b) => (!a || b[0] < a[0] || (b[0] === a[0] && b[1] < a[1]) ? b : a), null);

/**
 * The trains to list for one return ferry, in order of departure. The first train from Bay Shore, and:
 *   45-59 min after the ferry: the next train from Babylon after the one that trip uses, as a fallback;
 *   60-90 min: nothing else;
 *   over 90 min, or none at all: the first train from Babylon 60 min or more after the ferry.
 */
function returnTrains(bayShore, babylon, ferry) {
  const s = firstFrom(bayShore, ferry + BACK_MIN), wait = s ? s[0] - ferry : Infinity;
  let b = null;
  if (wait < BACK_SAFE) b = firstFrom(babylon, (s[3] ?? s[0]) + 1);
  else if (wait > BACK_LONG) {
    b = firstFrom(babylon, ferry + BACK_SAFE);
    if (b && s && b[1] >= s[1]) b = null;   // no sooner to Penn than the trip from Bay Shore
  }
  return [s && ride('Bay Shore', 'Penn', s, wait), b && ride('Babylon', 'Penn', b, b[0] - ferry)]
    .filter(Boolean).sort((x, y) => x.depart - y.depart);
}

/** Last two ferries with a usable train. */
export function planReturn(trains, ferries, babylon = [], limit = MAX_OPTIONS) {
  const out = [];
  for (const f of [...ferries].sort((a, b) => b.depart - a.depart)) {
    const list = returnTrains(trains, babylon, f.depart);
    if (!list.length) continue;
    out.push(option(f, list));
    if (out.length === limit) break;
  }
  return out.reverse();
}

/**
 * One leg for a town and date: { options, message }. `message` explains an empty list, and keeps
 * "no boats run" separate from "we do not know yet".
 */
export function planLeg(data, townId, d, leg, dayWord = 'today') {
  const empty = (message) => ({ options: [], message });
  const page = data?.ferry?.[townId];
  if (!page || page.status === 'error') return empty('Ferry schedule could not be read. Check fireislandferries.com.');
  const none = `No ferries scheduled for ${dayWord}.`;
  if (page.status === 'none') return empty(none);
  const sched = scheduleFor(page, d);
  if (!sched) return empty(`No ferry schedule posted yet for ${dayWord}.`);

  const going = leg === 'going';
  const all = departures(sched, d, going ? OUT : BACK);
  if (!all.length) return empty(none);
  const ferries = all.filter((f) => (going ? f.depart >= EARLIEST_FERRY && f.depart <= NOON : f.depart > NOON));
  if (!ferries.length) return empty(going ? `No ferries from 8am to noon ${dayWord}.` : `No return ferries after noon ${dayWord}.`);

  const set = data.lirr?.sets?.[data.lirr.days?.[d]], trains = set?.[going ? 'toBayShore' : 'toPenn'];
  if (!trains) return empty(`Ferries at ${ferries.map((f) => fmtTime(f.depart)).join(', ')}. No LIRR timetable for ${dayWord} yet.`);
  const options = going ? planGoing(trains, ferries) : planReturn(trains, ferries, set.babylonToPenn);
  return options.length ? { options, message: '' }
    : empty(`Ferries at ${ferries.map((f) => fmtTime(f.depart)).join(', ')}, but no train connects.`);
}
