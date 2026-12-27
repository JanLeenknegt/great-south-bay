// Combine LIRR trains and ferries into at most two options per leg. Rules set in handoff/README.md.

import { OUT, BACK, departures, scheduleFor } from './ferry.js';
import { fmtTime } from './time.js';

export const OUT_BUFFER = 15;             // LIRR arrival at Bay Shore -> ferry departure
export const BACK_BUFFER = 60;            // ferry departure from the town -> LIRR departure from Bay Shore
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

/** Trains are [depart, arrive, change] with change '' | 'J' | 'B'. */
const option = (ferry, train, wait) => ({
  ferry: ferry.depart, trainDepart: train[0], trainArrive: train[1], change: train[2] || '', wait,
  col: stripCol(ferry.depart), check: ferry.uncertain ? (ferry.note || 'Dates not confirmed') : '',
});

/** First two ferries with a usable train; for each, the latest train arriving early enough. */
export function planGoing(trains, ferries, limit = MAX_OPTIONS) {
  const out = [];
  for (const f of ferries) {
    const ok = trains.filter((t) => t[1] + OUT_BUFFER <= f.depart);
    if (!ok.length) continue;
    const t = ok.reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] > a[0]) ? b : a));
    out.push(option(f, t, f.depart - t[1]));
    if (out.length === limit) break;
  }
  return out;
}

/** Last two ferries with a usable train; for each, the earliest train at least an hour later. */
export function planReturn(trains, ferries, limit = MAX_OPTIONS) {
  const out = [];
  for (const f of [...ferries].sort((a, b) => b.depart - a.depart)) {
    const ok = trains.filter((t) => t[0] >= f.depart + BACK_BUFFER);
    if (!ok.length) continue;
    const t = ok.reduce((a, b) => (b[0] < a[0] || (b[0] === a[0] && b[1] < a[1]) ? b : a));
    out.push(option(f, t, t[0] - f.depart));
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

  const trains = data.lirr?.sets?.[data.lirr.days?.[d]]?.[going ? 'toBayShore' : 'toPenn'];
  if (!trains) return empty(`Ferries at ${ferries.map((f) => fmtTime(f.depart)).join(', ')}. No LIRR timetable for ${dayWord} yet.`);
  const options = going ? planGoing(trains, ferries) : planReturn(trains, ferries);
  return options.length ? { options, message: '' }
    : empty(`Ferries at ${ferries.map((f) => fmtTime(f.depart)).join(', ')}, but no train connects.`);
}
