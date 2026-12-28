// Read the MTA's LIRR GTFS zip and list Penn Station <-> Bay Shore trips for every date it covers.
//
// Live-feed facts (26 Dec 2026, feed GO203_26): stops are "Penn Station" (237), "Bay Shore" (26),
// "Jamaica" (102) and "Babylon" (27); there is no calendar.txt, only calendar_dates.txt; hardly any
// train runs Penn <-> Bay Shore directly, so one change at Jamaica or Babylon is worked out here.

import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { addDays, weekday } from '../site/lib/time.js';

const DEFAULT_CHANGE = 5;   // minutes, when the feed gives no transfer time for a pair of trains

export function unzip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a zip file');
  const files = new Map();
  let p = buf.readUInt32LE(e + 16);
  for (let n = buf.readUInt16LE(e + 10); n > 0; n--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), at = buf.readUInt32LE(p + 42);
    const nameLen = buf.readUInt16LE(p + 28);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    files.set(name, () => {
      const from = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      const raw = buf.subarray(from, from + size);
      return (method === 8 ? inflateRawSync(raw) : raw).toString('utf8');
    });
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return files;
}

export function* csv(text) {
  let head = null, row = [], cell = '', quoted = false;
  const end = function* () {
    row.push(cell); cell = '';
    if (row.length > 1 || row[0] !== '') {
      if (head) yield Object.fromEntries(head.map((k, i) => [k, row[i] ?? '']));
      else head = row.map((s) => s.trim());
    }
    row = [];
  };
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') yield* end();
    else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) yield* end();
}

const minutes = (s) => {
  const m = /^\s*(\d+):(\d+)/.exec(s ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export class Timetable {
  constructor(zip) {
    const files = unzip(zip);
    const rows = (name) => (files.has(name) ? csv(files.get(name)()) : []);
    this.stops = [...rows('stops.txt')].map((r) => [r.stop_id, r.stop_name.trim()]);
    this.version = [...rows('feed_info.txt')][0]?.feed_version ?? '';
    this.at = { penn: this.stopId('Penn Station'), bayShore: this.stopId('Bay Shore'), J: this.stopId('Jamaica'), B: this.stopId('Babylon') };

    this.calendar = [...rows('calendar.txt')];
    this.exceptions = new Map();
    for (const r of rows('calendar_dates.txt')) {
      if (!this.exceptions.has(r.date)) this.exceptions.set(r.date, []);
      this.exceptions.get(r.date).push(r);
    }
    this.service = new Map([...rows('trips.txt')].map((r) => [r.trip_id, r.service_id]));

    const name = new Map(Object.entries(this.at).map(([k, id]) => [id, k]));
    this.calls = new Map();   // trip -> { penn: {seq, dep, arr, on, off}, ... }
    for (const r of rows('stop_times.txt')) {
      const k = name.get(r.stop_id);
      if (!k) continue;
      const dep = minutes(r.departure_time) ?? minutes(r.arrival_time);
      const arr = minutes(r.arrival_time) ?? dep;
      if (dep === null) continue;
      if (!this.calls.has(r.trip_id)) this.calls.set(r.trip_id, {});
      this.calls.get(r.trip_id)[k] = { seq: Number(r.stop_sequence), dep, arr, on: r.pickup_type !== '1', off: r.drop_off_type !== '1' };
    }

    this.timed = new Set();     // pairs of trains the LIRR holds for each other
    this.minChange = {};
    for (const r of rows('transfers.txt')) {
      const k = r.from_stop_id === r.to_stop_id ? name.get(r.from_stop_id) : null;
      if (!k) continue;
      if (r.from_trip_id && r.to_trip_id) { if (r.transfer_type === '1') this.timed.add(`${k}|${r.from_trip_id}|${r.to_trip_id}`); }
      else if (r.transfer_type === '2') this.minChange[k] = Math.ceil(Number(r.min_transfer_time) / 60);
    }
  }

  stopId(name) {
    const hit = this.stops.filter(([, n]) => n.toLowerCase() === name.toLowerCase());
    if (hit.length === 1) return hit[0][0];
    const word = name.slice(0, 3).toLowerCase();
    const near = this.stops.map(([, n]) => n).filter((n) => n.toLowerCase().includes(word)).slice(0, 8);
    throw new Error(`${hit.length} stops named '${name}'. Similar: ${near.join(', ')}`);
  }

  activeServices(d) {
    const ymd = d.replaceAll('-', '');
    const day = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'][weekday(d)];
    const on = new Set(this.calendar.filter((r) => r.start_date <= ymd && ymd <= r.end_date && r[day] === '1').map((r) => r.service_id));
    for (const r of this.exceptions.get(ymd) ?? []) r.exception_type === '1' ? on.add(r.service_id) : on.delete(r.service_id);
    return on;
  }

  /** Rides between two stations: [{trip, dep, arr}]. */
  legs(trips, from, to) {
    const out = [];
    for (const id of trips) {
      const c = this.calls.get(id), a = c?.[from], b = c?.[to];
      if (a && b && a.seq < b.seq && a.on && b.off) out.push({ trip: id, dep: a.dep, arr: b.arr });
    }
    return out;
  }

  /**
   * Best trips as [depart, arrive, '' | 'J' | 'B'], each one worth taking, sorted by departure.
   * Trips from Bay Shore also carry the minute they leave Babylon, when they stop there.
   */
  trains(from, to, d) {
    const on = this.activeServices(d);
    const trips = [...this.calls.keys()].filter((id) => on.has(this.service.get(id)));
    const trip = (dep, arr, via, atBabylon) => (from === 'bayShore' && atBabylon != null ? [dep, arr, via, atBabylon] : [dep, arr, via]);
    const all = this.legs(trips, from, to).map((x) => trip(x.dep, x.arr, '', this.calls.get(x.trip).B?.dep));
    for (const via of ['J', 'B']) {
      const second = this.legs(trips, via, to);
      for (const a of this.legs(trips, from, via)) {
        for (const b of second) {
          if (a.trip === b.trip) continue;
          const need = this.timed.has(`${via}|${a.trip}|${b.trip}`) ? 0 : this.minChange[via] ?? DEFAULT_CHANGE;
          if (b.dep - a.arr >= need) all.push(trip(a.dep, b.arr, via, via === 'B' ? b.dep : this.calls.get(a.trip).B?.dep));
        }
      }
    }
    // Drop any trip beaten by one that leaves no earlier and arrives no later (direct wins ties).
    all.sort((x, y) => y[0] - x[0] || x[1] - y[1] || x[2].length - y[2].length);
    const best = [];
    let earliest = Infinity;
    for (const t of all) if (t[1] < earliest) { best.push(t); earliest = t[1]; }
    return best.reverse();
  }

  dateRange() {
    const iso = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
    const all = [...this.exceptions.keys(), ...this.calendar.flatMap((r) => [r.start_date, r.end_date])].sort();
    return [iso(all[0]), iso(all[all.length - 1])];
  }

  /** Compact JSON for the app: identical days share one timetable. */
  export(from, maxDays = 120) {
    const [lo, hi] = this.dateRange();
    const days = {}, sets = {}, seen = new Map();
    let d = from > lo ? from : lo;
    for (let n = 0; d <= hi && n < maxDays; d = addDays(d, 1), n++) {
      const services = [...this.activeServices(d)].sort().join();
      if (!services) continue;
      if (!seen.has(services)) {
        const set = { toBayShore: this.trains('penn', 'bayShore', d), toPenn: this.trains('bayShore', 'penn', d), babylonToPenn: this.trains('B', 'penn', d) };
        const key = createHash('sha1').update(JSON.stringify(set)).digest('hex').slice(0, 8);
        sets[key] = set;
        seen.set(services, key);
      }
      days[d] = seen.get(services);
    }
    return { version: this.version, days, sets };
  }
}
