// Fire Island Ferries: parse a community schedule page, and work out which boats run on a date.
//
// Port of handoff/engine/fi_planner/ferry.py, corrected against the live site (26 Dec 2026).
// What the live markup has that the original parser did not know about:
//   - each note carries arrow icons (trip-arrow-left / trip-arrow-right) saying which column it
//     applies to, so notes are no longer assumed to cover both directions
//   - time cells can be marked trip-cancelled, or carry a legend badge ("7:00am A") or a symbol
//   - a town with no service says "no available schedules" (an empty schedule, not an error)
//   - one page can hold several schedules (the current one and the next)
//
// The parsed result is plain JSON: it is produced by scripts/build-data.mjs and read by the app.

import { isoDate, addDays, weekday } from './time.js';

export const OUT = 'out';    // Bay Shore -> Fire Island
export const BACK = 'back';  // Fire Island -> Bay Shore

// ------------------------------------------------------------------ HTML -> text and row events

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', rsquo: '\u2019', lsquo: '\u2018' };
const decode = (s) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? all;
  const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
});

const BLOCK = new Set(('p div br li ul ol h1 h2 h3 h4 h5 h6 section article header footer table thead tbody tfoot main nav').split(' '));

function extract(html) {
  const events = [];   // {text, tag} | {row: [cell]}
  const lines = [];
  let row = null, cell = null, buf = '', heading = '';
  const flush = () => {
    const text = decode(buf).replace(/\s+/g, ' ').trim();
    buf = '';
    if (!text) return;
    lines.push(text);
    if (cell) cell.text = (cell.text + ' ' + text).trim();
    else if (!row) events.push({ text, tag: heading });
  };
  const endCell = () => { flush(); if (cell && row) row.push(cell); cell = null; };
  const endRow = () => {
    endCell();
    if (!row) return;
    if (row.some((c) => parseTimeCell(c.text))) events.push({ row });
    else for (const c of row) if (c.text) events.push({ text: c.text, tag: 'th' });
    row = null;
  };
  const clean = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|head)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  for (const m of clean.matchAll(/<(\/?)([a-z][a-z0-9]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+|<)/gi)) {
    if (m[4] !== undefined) { buf += m[4]; continue; }
    const closing = !!m[1], tag = m[2].toLowerCase(), attrs = m[3];
    if (tag === 'tr') { endRow(); if (!closing) { flush(); row = []; } }
    else if (tag === 'td' || tag === 'th') {
      endCell();
      if (!closing) { row ??= []; cell = { text: '', marks: attrs }; }
    } else {
      if (cell && !closing) cell.marks += ' ' + attrs;   // icon classes inside the cell carry meaning
      if (BLOCK.has(tag)) { flush(); if (/^h\d$/.test(tag)) heading = closing ? '' : tag; }
      else buf += /^(span|i|b|strong|em|a)$/.test(tag) ? '' : ' ';
    }
  }
  endRow();
  flush();
  return { events, lines };
}

// ------------------------------------------------------------------ small parsers

/** '10:00am' -> 600, '1:20 PM' -> 800, 'Noon' -> 720; null if the whole string is not a time. */
export function parseTime(s) {
  if (/^\s*(12(:00)?\s*)?noon\s*$/i.test(s)) return 720;
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?\s*$/i.exec(s);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2] || 0);
  if (h < 1 || h > 12 || mi > 59) return null;
  return ((h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0)) * 60 + mi;
}

/** A schedule cell: a time, optionally with a short legend badge before or after it. */
function parseTimeCell(s) {
  const whole = parseTime(s);
  if (whole !== null) return { time: whole, legend: '' };
  const m = /^(.{0,4}?)\s*(\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)\s*(.{0,4})$/i.exec(s.trim());
  const time = m ? parseTime(m[2]) : null;
  return time === null ? null : { time, legend: (m[1] + ' ' + m[3]).trim() };
}

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_WORD = /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*$/;

/** 'Mon & Fri. Only' -> [0,4]; 'Tues. - Thurs. Only' -> [1,2,3]; null when there are no day names. */
export function parseDays(text) {
  const days = new Set();
  let last = null, range = false;
  for (const tok of text.toLowerCase().match(/[a-z]+|[-\u2013\u2014]/g) || []) {
    if (/^weekdays?$/.test(tok)) [0, 1, 2, 3, 4].forEach((d) => days.add(d));
    else if (/^weekends?$/.test(tok)) [5, 6].forEach((d) => days.add(d));
    else if (DAY_WORD.test(tok) && tok.length <= 10) {
      const d = DAYS.indexOf(tok.slice(0, 3));
      if (range && last !== null) for (let i = last; i !== d; i = (i + 1) % 7) days.add(i);
      days.add(d);
      last = d; range = false;
    } else if (/^([-\u2013\u2014]|thru|through|to)$/.test(tok)) range = last !== null;
  }
  return days.size ? [...days].sort() : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthOf = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;

function nthWeekday(y, month, wd, n) {
  if (n > 0) {
    const first = isoDate(y, month, 1);
    return addDays(first, ((wd - weekday(first) + 7) % 7) + 7 * (n - 1));
  }
  const last = addDays(month === 12 ? isoDate(y + 1, 1, 1) : isoDate(y, month + 1, 1), -1);
  return addDays(last, -((weekday(last) - wd + 7) % 7));
}

/** Dates in [lo, hi] for a named holiday; null when the name is not recognised. */
export function holidayDates(name, lo, hi) {
  const n = name.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  const on = (y) => {
    if (n.includes('christmas')) return isoDate(y, 12, /\beve\b/.test(n) ? 24 : 25);
    if (n.includes('new year')) return /\beve\b/.test(n) ? isoDate(y, 12, 31) : isoDate(y, 1, 1);
    if (n.includes('thanksgiving')) return nthWeekday(y, 11, 3, 4);
    if (/independence|july 4|fourth of july|4th of july/.test(n)) return isoDate(y, 7, 4);
    if (n.includes('labor day')) return nthWeekday(y, 9, 0, 1);
    if (n.includes('memorial day')) return nthWeekday(y, 5, 0, -1);
    if (/columbus|indigenous/.test(n)) return nthWeekday(y, 10, 0, 2);
    if (n.includes('juneteenth')) return isoDate(y, 6, 19);
    if (n.includes('presidents')) return nthWeekday(y, 2, 0, 3);
    if (n.includes('martin luther king') || n.includes('mlk')) return nthWeekday(y, 1, 0, 3);
    if (n.includes('veterans')) return isoDate(y, 11, 11);
    if (n.includes('easter')) return easter(y);
    return null;
  };
  const out = [];
  for (let y = Number(lo.slice(0, 4)); y <= Number(hi.slice(0, 4)); y++) {
    const d = on(y);
    if (d === null) return null;
    if (d >= lo && d <= hi) out.push(d);
  }
  return out;
}

function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const x = h + l - 7 * m + 114;
  return isoDate(y, Math.floor(x / 31), (x % 31) + 1);
}

/** All 'M/D' dates in a string, placed in the year that falls inside [lo, hi]. */
function mdDates(s, lo, hi) {
  return [...s.matchAll(/\b(\d{1,2})\/(\d{1,2})\b/g)].map(([, m, d]) => {
    const years = [...new Set([lo.slice(0, 4), hi.slice(0, 4)])].map(Number);
    const all = years.map((y) => isoDate(y, Number(m), Number(d))).filter(Boolean);
    return all.find((x) => x >= lo && x <= hi) ?? all[0];
  }).filter(Boolean);
}

/** Interpret a note. Anything not understood sets uncertain instead of being guessed. */
export function parseNote(note, lo, hi) {
  const r = { weekdays: null, start: null, end: null, also: [], not: [], uncertain: false };
  let mode = null;
  for (const clause of note.split(/[;,]/).map((c) => c.trim()).filter(Boolean)) {
    const low = clause.toLowerCase();
    const dates = mdDates(low, lo, hi);
    const days = parseDays(clause);
    if (dates.length && /also\s+runs?/.test(low)) { r.also.push(...dates); mode = 'also'; }
    else if (dates.length && /(does\s+not|doesn['\u2019]?t|will\s+not)\s+run|no\s+service|not\s+running|^except/.test(low)) { r.not.push(...dates); mode = 'not'; }
    else if (dates.length && /^(starts?|begins?|starting|beginning)\b/.test(low)) { r.start = dates[0]; mode = null; }
    else if (dates.length && /^(last\s+(trip|day|run)|ends?|ending|until|thru|through)\b/.test(low)) { r.end = dates[0]; mode = null; }
    else if (dates.length && mode && /^(and\s+|&\s*)?[\d/\s&]+$/.test(low)) r[mode].push(...dates);   // "Also Runs 12/24, 12/31"
    else if (dates.length && /\bonly\b/.test(low) && !days) { r.also.push(...dates); r.weekdays ??= []; }   // "12/24 Only"
    else if (days && !dates.length && !/\b(except|not|no)\b/.test(low)) { r.weekdays = [...new Set([...(r.weekdays || []), ...days])].sort(); mode = null; }
    else if (/^(daily|every\s*day)$/.test(low)) mode = null;
    else r.uncertain = true;
  }
  return r;
}

// ------------------------------------------------------------------ page parser

const RANGE = /([a-z]{3,9})\.?\s+(\d{1,2})(?:,?\s*(20\d\d))?\s*(?:thru|through|to|-|\u2013)\s*([a-z]{3,9})\.?\s+(\d{1,2})(?:,?\s*(20\d\d))?/i;
const ONE_DATE = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:,?\s*(20\d\d))?$/i;

/**
 * Where each schedule starts: "Fair Harbor Fall Schedule 2026", or any short line with a year right
 * above a date range ("Fair Harbor Winter 2027"). The "new schedule is available" banner is not one.
 */
function titleIndexes(events) {
  const texts = events.flatMap((e, i) => (e.text ? [i] : []));
  return texts.filter((i, n) => {
    const s = events[i].text, m = RANGE.exec(events[texts[n + 1]]?.text ?? '');
    if (!/\b20\d\d\b/.test(s) || s.length >= 120 || /\bavailable\b/i.test(s) || RANGE.test(s)) return false;
    return /schedule/i.test(s) || !!(m && monthOf(m[1]) && monthOf(m[4]));
  });
}

/** When a page has no table rows, group plain lines as: time, note*, time. */
function flatToEvents(lines) {
  const events = [];
  let first = null, notes = [];
  for (const line of lines) {
    const isTime = parseTime(line) !== null;
    if (first === null) {
      if (isTime) { first = line; notes = []; } else events.push({ text: line, tag: '' });
    } else if (isTime) {
      events.push({ row: [first, notes.join(' '), line].map((text) => ({ text, marks: '' })) });
      first = null;
    } else notes.push(line);
  }
  return events;
}

export class ParseError extends Error {}

/**
 * Returns { status: 'ok' | 'none', schedules, warnings }. 'none' means the site itself says there
 * are no schedules for this town. Throws ParseError when the page is not recognisable, so a site
 * redesign is never mistaken for "no ferries".
 */
export function parseFerryPage(html, fallbackYear = new Date().getFullYear()) {
  let { events, lines } = extract(html);
  const warnings = [];
  if (!events.some((e) => e.row)) {
    if (lines.some((l) => /no\s+available\s+schedules/i.test(l))) return { status: 'none', schedules: [], warnings };
    events = flatToEvents(lines);
    if (!events.some((e) => e.row)) throw new ParseError('No departure rows found on the page.');
    warnings.push('No table rows found; parsed from flattened text (less reliable).');
  }
  // One block of events per schedule title; anything before the first title is page chrome.
  const starts = titleIndexes(events), titled = starts.length > 0;
  if (!titled) { starts.push(0); warnings.push('No schedule title/year found; using fallback year.'); }
  const schedules = starts
    .map((s, i) => parseBlock(events.slice(s, starts[i + 1]), titled, fallbackYear, warnings))
    .filter((s) => s.trips.length);
  if (!schedules.length) throw new ParseError('Rows were found but none could be turned into departures.');
  return { status: 'ok', schedules, warnings };
}

function parseBlock(events, titled, fallbackYear, warnings) {
  const texts = events.filter((e) => e.text);
  const title = titled ? texts[0].text : '';
  const year = title ? Number(/\b(20\d\d)\b/.exec(title)[1]) : fallbackYear;

  let start = null, end = null;
  for (const { text } of texts) {
    const m = RANGE.exec(text);
    if (m && monthOf(m[1]) && monthOf(m[4])) {
      start = isoDate(Number(m[3] || year), monthOf(m[1]), Number(m[2]));
      end = isoDate(Number(m[6] || m[3] || year), monthOf(m[4]), Number(m[5]));
      if (start && end && end < start) end = isoDate(Number(start.slice(0, 4)) + 1, monthOf(m[4]), Number(m[5]));
    } else {
      const one = ONE_DATE.exec(text);
      if (one && monthOf(one[1])) start = end = isoDate(Number(one[3] || year), monthOf(one[1]), Number(one[2]));
    }
    if (start && end) break;
  }
  if (!start || !end) { start = end = null; warnings.push(`No validity dates found for '${title}'.`); }
  const lo = start ?? `${year}-01-01`, hi = end ?? `${year}-12-31`;

  const closures = [];
  for (const { text } of texts) {
    const m = /^no\s+(?:passenger\s+)?(?:ferry\s+)?service\s+(?:on\s+)?(.+)/i.exec(text);
    if (!m) continue;
    for (const part of m[1].split(/\s+or\s+|\s+and\s+|,|&/i).map((s) => s.replace(/^[\s.]+|[\s.]+$/g, '')).filter(Boolean)) {
      const found = mdDates(part, lo, hi);
      const named = found.length ? found : holidayDates(part, lo, hi);
      if (named) closures.push(...named);
      else warnings.push(`Unrecognised closure '${part}' - not applied.`);
    }
  }

  const sections = [], trips = [];
  let cur = null;
  const open = (label, extra) => { cur = { label, days: null, dates: null, excluded: [], start: null, end: null, also: [], ...extra }; sections.push(cur); };
  for (const e of events) {
    if (e.text) {
      if (e.tag === 'th') continue;
      const [head, tail] = e.text.split(/\bexcept(?:ing)?\b/i, 2);
      const dates = mdDates(head, lo, hi);
      const holiday = head.length < 60 && !/^no\b/i.test(head) ? holidayDates(head, lo, hi) : null;
      const isDays = head.length < 80 && /^\s*(mon|tue|wed|thu|fri|sat|sun|weekday|weekend)[a-z]*\b/i.test(head) && parseTime(head) === null;
      if (head.trim() && tail === undefined && holiday) {
        if (!dates.length && !holiday.length) warnings.push(`Section '${head.trim()}' has no resolvable date.`);
        open(head.trim(), { dates: dates.length ? dates : holiday });
      } else if (isDays) {
        if (dates.length) open(head.trim(), { dates });   // "Friday, 7/3": that date only
        else open(head.trim(), { days: parseDays(head) });
      } else if (/^\s*(daily|every\s*day)\b/i.test(head)) open(head.trim());
      else if (cur && tail === undefined && /^h[23]$/.test(e.tag) && /^(starts?|begins?|ends?|last|also|does not|no service)\b/i.test(head) && dates.length) {
        const r = parseNote(e.text, lo, hi);              // a note under the section heading
        cur.start = r.start; cur.end = r.end; cur.also.push(...r.also); cur.excluded.push(...r.not);
      } else if (e.tag === 'h2' && tail === undefined && !(titled && e === events[0]) && !/^no\b/i.test(head)) {
        open(head.trim(), { dates: [], unknown: true });  // never file its rows under the previous heading
      }
      if (tail && cur) {
        const md = mdDates(tail, lo, hi);
        const found = md.length ? md : holidayDates(tail, lo, hi);
        if (found) cur.excluded.push(...found);
        else warnings.push(`Unrecognised exception '${tail.trim()}' in section ${cur.label}.`);
      }
      continue;
    }
    const cells = e.row;
    const names = cells.map((c) => c.text).join(' | ');
    if (!cur || cur.unknown) { warnings.push(`Row [${names}] is under an unrecognised heading '${cur?.label ?? ''}'; skipped.`); continue; }
    if (cells.length < 2) { warnings.push(`Row [${names}] has a single cell; skipped.`); continue; }
    const mid = cells.slice(1, -1);
    const note = mid.map((c) => c.text).filter(Boolean).join(' ');
    const marks = mid.map((c) => c.marks).join(' ');
    const left = /trip-arrow-left/.test(marks), right = /trip-arrow-right/.test(marks);
    const rules = parseNote(note, lo, hi);
    if (rules.uncertain) warnings.push(`Note '${note}' not fully understood; its trips are marked unverified.`);
    for (const [dir, cell, pointed] of [[OUT, cells[0], left], [BACK, cells[cells.length - 1], right]]) {
      const t = parseTimeCell(cell.text);
      if (!t) { if (cell.text) warnings.push(`Unreadable time '${cell.text}'.`); continue; }
      if (/trip-cancelled/.test(cell.marks)) continue;
      const mine = note && (pointed || (!left && !right));   // no arrows at all: applies to both
      const flag = t.legend || (/\basterisk\b/.test(cell.marks) ? 'symbol' : '');
      if (flag) warnings.push(`${cur.label} ${cell.text}: marked '${flag}' on the ferry page.`);
      trips.push({
        dir, depart: t.time, section: sections.indexOf(cur),
        ...(mine ? { note, ...rules } : parseNote('', lo, hi)),
        ...(flag ? { uncertain: true, note: [mine ? note : '', 'Footnote on ferry page'].filter(Boolean).join('; ') } : {}),
      });
    }
  }
  return { title, start, end, closures, sections, trips };
}

// ------------------------------------------------------------------ service alerts

/**
 * The alerts in the site's own banner: [{ title, text, posted, slug }], empty when there are none.
 * Every page carries them as JSON ("siteData":{..."warnings":[...]}). Throws when that is missing,
 * so a site redesign is never mistaken for "no alerts".
 */
export function parseAlerts(html) {
  const at = html.indexOf('"siteData":'), key = '"warnings":', from = at < 0 ? -1 : html.indexOf(key, at);
  if (from < 0 || html[from + key.length] !== '[') throw new ParseError('No service alert data found on the page.');
  const start = from + key.length;
  let depth = 0, quoted = false, end = start;
  for (; end < html.length; end++) {
    const ch = html[end];
    if (quoted) { if (ch === '\\') end++; else if (ch === '"') quoted = false; }
    else if (ch === '"') quoted = true;
    else if (ch === '[' || ch === '{') depth++;
    else if ((ch === ']' || ch === '}') && --depth === 0) break;
  }
  const clean = (s) => String(s ?? '').replace(/[*_#]+/g, '').replace(/\s+/g, ' ').trim();
  return JSON.parse(html.slice(start, end + 1))
    .filter((a) => clean(a.title) && (!a.status || a.status === 'Live'))
    .map((a) => ({
      title: clean(a.title), text: clean(a.excerpt || a.content), posted: a.publishDate || a.createdAt || '',
      slug: /^[a-z0-9-]+$/i.test(a.slug ?? '') ? a.slug : '',
    }));
}

// ------------------------------------------------------------------ which boats run on a date

const covers = (s, d) => s.start === null || (s.start <= d && d <= s.end);

/** The schedule in force on a date. A short special schedule beats the longer seasonal one. */
export function scheduleFor(page, d) {
  const span = (s) => (s.start === null ? Infinity : Date.parse(s.end) - Date.parse(s.start));
  return (page?.schedules ?? []).filter((s) => covers(s, d)).sort((a, b) => span(a) - span(b))[0] ?? null;
}

export function runsOn(sched, trip, d) {
  if (!covers(sched, d) || sched.closures.includes(d) || trip.not.includes(d)) return false;
  const sec = sched.sections[trip.section];
  if (sec.excluded.includes(d)) return false;
  if ((sec.start && d < sec.start) || (sec.end && d > sec.end)) return false;
  if ((trip.start && d < trip.start) || (trip.end && d > trip.end)) return false;
  if (trip.also.includes(d)) return true;
  if (sec.dates) { if (!sec.dates.includes(d)) return false; }
  else {
    if (sched.sections.some((x) => x.dates?.includes(d))) return false;   // that date has its own table
    if (sec.days && !sec.days.includes(weekday(d)) && !sec.also.includes(d)) return false;
  }
  return trip.weekdays === null || trip.weekdays.includes(weekday(d));
}

/** Sorted, de-duplicated departures: [{ depart, note, uncertain }]. */
export function departures(sched, d, dir) {
  const byTime = new Map();
  for (const t of sched.trips) {
    if (t.dir !== dir || !runsOn(sched, t, d)) continue;
    const unsure = t.uncertain || sched.start === null;
    const cur = byTime.get(t.depart);
    if (!cur) byTime.set(t.depart, { depart: t.depart, note: t.note ?? '', uncertain: unsure });
    else if (cur.uncertain && !unsure) byTime.set(t.depart, { depart: t.depart, note: t.note ?? '', uncertain: false });
  }
  return [...byTime.values()].sort((a, b) => a.depart - b.depart);
}
