import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { OUT, BACK, parseAlerts, parseFerryPage, parseDays, parseNote, parseTime, scheduleFor, departures } from '../site/lib/ferry.js';
import { planGoing, planReturn, planLeg } from '../site/lib/plan.js';
import { windDay, tideCols } from '../site/lib/conditions.js';
import { addDays, fmtTime, nyNow, longDate, weekday } from '../site/lib/time.js';
import { Timetable } from '../scripts/lirr.mjs';

const fix = (n) => readFileSync(new URL(`./fixtures/${n}.html`, import.meta.url), 'utf8');
const t = parseTime;
const on = (page, d, dir, from = 480) => {
  const s = scheduleFor(page, d);
  return s ? departures(s, d, dir).filter((x) => x.depart >= from).map((x) => fmtTime(x.depart)) : [];
};
const same = assert.deepEqual;

// ---------------------------------------------------------------- ferry: original fixtures

const table = parseFerryPage(fix('fair_harbor_table'));

test('header, range and closures', () => {
  const [s] = table.schedules;
  same([s.start, s.end, s.closures], ['2026-11-09', '2026-12-31', ['2026-12-25']]);
});

test('weekday, start, last-trip and also/not-runs rules', () => {
  same(on(table, '2026-12-02', OUT), ['10:00am']);
  same(on(table, '2026-12-02', BACK), ['1:20pm']);
  same(on(table, '2026-12-04', OUT), ['10:00am', '12:30pm', '3:30pm']);
  same(on(table, '2026-12-04', BACK), ['10:50am', '1:20pm', '4:05pm']);
  same(on(table, '2026-12-07', OUT), ['10:00am', '12:30pm']);
  same(on(table, '2026-11-28', OUT), ['9:30am', '3:30pm']);
  same(on(table, '2026-11-29', OUT), ['9:30am', '3:30pm']);
  same(on(table, '2026-12-05', OUT), ['9:30am', '2:50pm']);
  same(on(table, '2026-12-06', BACK), ['12:10pm', '3:25pm']);
  same(on(table, '2026-12-24', OUT), ['10:00am', '12:30pm']);
  same(on(table, '2026-12-24', BACK), ['1:20pm']);
});

test('closures, dates outside the range, Thanksgiving table', () => {
  same(on(table, '2026-12-25', OUT), []);
  assert.equal(scheduleFor(table, '2027-01-04'), null);
  assert.equal(scheduleFor(table, '2026-11-02'), null);
  same(on(table, '2026-11-26', OUT), ['10:00am']);
  same(on(table, '2026-11-26', BACK), ['10:50am']);
});

test('unknown note is flagged, not dropped', () => {
  const p = parseFerryPage(fix('fair_harbor_table').replace('<td>Starts 12/5</td>', '<td>Weather permitting</td>'));
  const dep = departures(p.schedules[0], '2026-12-06', OUT).find((x) => x.depart === t('2:50pm'));
  assert.equal(dep.uncertain, true);
  assert.ok(p.warnings.some((w) => w.includes('not fully understood')));
});

test('flattened text gives the same answers as the table', () => {
  const flat = parseFerryPage(fix('fair_harbor_divs'));
  for (let d = '2026-11-02'; d < '2027-01-03'; d = addDays(d, 1))
    for (const dir of [OUT, BACK]) same(on(flat, d, dir), on(table, d, dir), `${d} ${dir}`);
});

test('small parsers', () => {
  same(parseDays('Tues. - Thurs. Only'), [1, 2, 3]);
  same(parseDays('Mon & Fri. Only'), [0, 4]);
  same(parseDays('Fri-Mon'), [0, 4, 5, 6]);
  same(parseDays('Starts 12/5'), null);
  same([t('12:00am'), t('12:30pm'), t('Noon'), t('Mon')], [0, 750, 720, null]);
  same(parseNote('Also Runs 12/24, 12/31', '2026-11-09', '2026-12-31').also, ['2026-12-24', '2026-12-31']);
});

// ---------------------------------------------------------------- ferry: real pages, 26 Dec 2026

const live = Object.fromEntries(['fair-harbor', 'saltaire', 'ocean-beach', 'dunewood'].map((n) => [n, parseFerryPage(fix('live-' + n))]));

test('live pages parse without warnings', () => {
  for (const n of ['fair-harbor', 'saltaire', 'ocean-beach']) {
    same([live[n].status, live[n].warnings, live[n].schedules.length], ['ok', [], 1], n);
    same([live[n].schedules[0].start, live[n].schedules[0].end], ['2026-11-09', '2026-12-31'], n);
  }
});

test('live Fair Harbor matches the hand-made fixture on every date except the 10:00am note', () => {
  for (let d = '2026-11-02'; d < '2027-01-03'; d = addDays(d, 1)) {
    if (d === '2026-12-24') continue;   // the real page adds "Also Runs 12/24" to the Mon & Fri 10:00am
    for (const dir of [OUT, BACK]) same(on(live['fair-harbor'], d, dir), on(table, d, dir), `${d} ${dir}`);
  }
  same(on(live['fair-harbor'], '2026-12-24', BACK), ['10:50am', '1:20pm']);
});

test('live Saltaire and Ocean Beach', () => {
  same(on(live.saltaire, '2026-12-26', OUT), ['9:30am', '2:50pm']);
  same(on(live.saltaire, '2026-12-26', BACK), ['12:20pm', '3:15pm']);
  same(on(live.saltaire, '2026-12-28', OUT, 0), ['7:00am', '10:00am', '12:30pm', '3:30pm']);
  same(on(live['ocean-beach'], '2026-12-27', BACK), ['12:00pm', '3:35pm']);
  same(on(live['ocean-beach'], '2026-12-29', BACK, 0), ['7:40am', '1:10pm', '4:15pm']);
});

test('two schedules on the real page of 28 Dec 2026: "Winter 2027" is its own schedule', () => {
  const p = parseFerryPage(fix('live-fair-harbor-2'));
  same([p.warnings, p.schedules.map((s) => [s.title, s.start, s.end])], [[], [
    ['Fair Harbor Lat Fall Schedule 2026', '2026-11-09', '2026-12-31'], ['Fair Harbor Winter 2027', '2027-01-02', '2027-03-07']]]);
  for (let d = '2026-12-05'; d < '2027-01-02'; d = addDays(d, 1))
    for (const dir of [OUT, BACK]) same(on(p, d, dir), on(live['fair-harbor'], d, dir), `${d} ${dir}`);
  assert.ok(on(p, '2027-01-02', OUT).length && on(p, '2027-01-04', BACK).length);
  same(on(p, '2027-01-01', OUT), []);
});

test('service alerts come from the data behind the site banner', () => {
  const html = (list) => `<script>x = {"path":"schedules","siteData":{"title":"Fire Island Ferries","warnings":${JSON.stringify(list)},"latest":[{"title":"Other"}]}}</script>`;
  const a = { title: 'Service Suspended Monday, December 28', slug: 'service-suspended-monday-december-28', status: 'Live', publishDate: '2026-12-27T14:19:33.971Z', excerpt: 'All "service" [every town] resumes \\ Tuesday.', content: '**x**' };
  same(parseAlerts(html([a])), [{ title: a.title, text: a.excerpt, posted: a.publishDate, slug: a.slug }]);
  same(parseAlerts(html([{ ...a, excerpt: '', content: 'All service **suspended**.\n\nSorry', slug: '"><b>' }])).map((x) => [x.text, x.slug]), [['All service suspended. Sorry', '']]);
  same(parseAlerts(html([{ ...a, status: 'Draft' }])), []);
  same(parseAlerts(html([])), []);
  assert.throws(() => parseAlerts('<html></html>'), /No service alert data/);
});

test('Dunewood: no schedules posted is an empty schedule; an unknown page is an error', () => {
  same(live.dunewood.status, 'none');
  assert.throws(() => parseFerryPage('<html><body><h1>Welcome</h1></body></html>'), /No departure rows/);
});

const page = (body, head = '<h2>Fair Harbor Summer Schedule 2027</h2><h1>June 25 thru September 6</h1>') => head + body;
const row = (a, note, b, arrows = '') => `<tr><td class="trip-time">${a}</td><td><div>${arrows}${note}</div></td><td class="trip-time">${b}</td></tr>`;

test('note arrows decide which direction a note applies to', () => {
  const p = parseFerryPage(page(`<h2>Saturday</h2><table>${row('9:00am', 'Starts 7/10', '5:00pm', '<i class="trip-arrow-left fas"></i>')}</table>`));
  same(on(p, '2027-07-03', OUT), []);
  same(on(p, '2027-07-03', BACK), ['5:00pm']);
  same(on(p, '2027-07-10', OUT), ['9:00am']);
});

test('cancelled trips are dropped; badges and symbols keep the trip but flag it', () => {
  const p = parseFerryPage(page(`<h2>Saturday</h2><table>
    <tr><td class=" trip-time trip-cancelled">8:00am</td><td></td><td>8:30am</td></tr>
    <tr><td>9:00am<span class="ml-1"><span class="badge badge-legend">A</span></span></td><td></td><td>9:30am</td></tr>
    <tr><td>10:00am<span class="ml-1 asterisk"><i class="fas fa-star"></i></span></td><td></td><td></td></tr></table>`));
  const got = departures(p.schedules[0], '2027-07-03', OUT);
  same(got.map((x) => [fmtTime(x.depart), x.uncertain]), [['9:00am', true], ['10:00am', true]]);
  same(on(p, '2027-07-03', BACK), ['8:30am', '9:30am']);
});

test('two schedules on one page; a dated table replaces the usual day; unknown headings are not misfiled', () => {
  const p = parseFerryPage(page(`<h2>Monday-Friday</h2><table>${row('9:00am', '', '5:00pm')}</table>
      <h2>Labor Day, 9/6</h2><table>${row('10:00am', '', '6:00pm')}</table>
      <h2>Fireworks Special</h2><table>${row('11:00am', '', '11:30pm')}</table>`)
    + page(`<h2>Daily</h2><table>${row('8:15am', '', '4:00pm')}</table>`, '<h2>Fair Harbor Fall Schedule 2027</h2><h1>September 7 thru January 3</h1>'));
  same(p.schedules.map((s) => [s.start, s.end]), [['2027-06-25', '2027-09-06'], ['2027-09-07', '2028-01-03']]);
  same(on(p, '2027-09-03', OUT), ['9:00am']);
  same(on(p, '2027-09-06', OUT), ['10:00am']);
  same(on(p, '2027-12-31', OUT), ['8:15am']);
  assert.ok(p.warnings.some((w) => w.includes('Fireworks')));
});

// ---------------------------------------------------------------- planner rules

const tr = (a, b, c = '') => [t(a), t(b), c];
const boats = (...xs) => xs.map((x) => ({ depart: t(x), note: '', uncertain: false }));
const line = (x) => [x.from, fmtTime(x.depart), fmtTime(x.arrive), x.wait].join(' ');
const ferries = (opts) => opts.map((o) => fmtTime(o.ferry));

test('going: 15 minute buffer, latest feasible train, at most two', () => {
  assert.equal(planGoing([tr('8:00am', '9:45am')], boats('10:00am')).length, 1);
  assert.equal(planGoing([tr('8:00am', '9:45am')], boats('9:59am')).length, 0);
  const [o] = planGoing([tr('7:00am', '8:45am'), tr('8:15am', '9:45am'), tr('8:20am', '9:50am')], boats('10:00am'));
  same(o.trains.map(line), ['Penn 8:15am 9:45am 15']);
  same(ferries(planGoing([tr('6:00am', '7:30am'), tr('9:00am', '10:30am')], boats('8:30am', '11:00am', '2:00pm'))), ['8:30am', '11:00am']);
});

test('return: which trains are listed, by the wait for the first one from Bay Shore', () => {
  // Babylon trains every 10 minutes from 1:05pm, an hour to Penn; Bay Shore trips are at Babylon 15 minutes in.
  const babylon = Array.from({ length: 30 }, (_, i) => [t('1:05pm') + i * 10, t('2:05pm') + i * 10, '']);
  const list = (wait, bab = babylon) => {
    const dep = t('1:00pm') + wait, bay = [[dep, dep + 75, 'B', dep + 15]];
    return planReturn(bay, boats('1:00pm'), bab).flatMap((o) => o.trains.map(line));
  };
  same(list(44), ['Babylon 2:05pm 3:05pm 65']);                                    // too tight: Babylon only
  same(list(45), ['Bay Shore 1:45pm 3:00pm 45', 'Babylon 2:05pm 3:05pm 65']);
  same(list(50), ['Bay Shore 1:50pm 3:05pm 50', 'Babylon 2:15pm 3:15pm 75']);      // not the 2:05 it connects with
  same(list(59), ['Bay Shore 1:59pm 3:14pm 59', 'Babylon 2:15pm 3:15pm 75']);
  same(list(60), ['Bay Shore 2:00pm 3:15pm 60']);
  same(list(90), ['Bay Shore 2:30pm 3:45pm 90']);
  same(list(91), ['Babylon 2:05pm 3:05pm 65', 'Bay Shore 2:31pm 3:46pm 91']);
  same(list(91, [tr('1:59pm', '2:59pm'), tr('2:46pm', '3:46pm')]), ['Bay Shore 2:31pm 3:46pm 91']);   // same train to Penn
  same(planReturn([tr('1:50pm', '3:05pm')], boats('1:00pm')).flatMap((o) => o.trains.map(line)), ['Bay Shore 1:50pm 3:05pm 50']);   // older data
});

test('return: last two feasible ferries, evening boats are off the strip', () => {
  same(planReturn([tr('5:00pm', '6:20pm')], boats('4:30pm')), []);
  const got = planReturn([tr('5:00pm', '6:20pm'), tr('8:00pm', '9:20pm'), tr('9:30pm', '10:50pm')], boats('12:30pm', '2:30pm', '7:00pm', '8:30pm', '10:30pm'));
  same([ferries(got), got.map((x) => x.col)], [['7:00pm', '8:30pm'], [-1, -1]]);
  same(planReturn([tr('5:00pm', '6:20pm')], boats('3:45pm')).map((x) => x.col), [7]);
});

// ---------------------------------------------------------------- LIRR reader

function zip(files) {
  const parts = [], dir = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), z = deflateRawSync(Buffer.from(text));
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(z.length, 18); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, z); dir.push(c, n); at += 30 + n.length + z.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, e]);
}

const STOPS = 'stop_id,stop_name\n237,Penn Station\n26,Bay Shore\n27,Babylon\n102,Jamaica\n';
const TIMES = (rows) => 'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type\n'
  + rows.map(([id, time, stop, seq, on = 0, off = 0]) => `${id},${time}:00,${time}:00,${stop},${seq},${on},${off}`).join('\n');

const tt = new Timetable(zip({
  'stops.txt': STOPS,
  'trips.txt': 'service_id,trip_id\n' + ['out', 'back', 'p1', 'p2', 'j1', 'p3', 'p4', 'b1', 'noexit'].map((x) => `WK,${x}`).join('\n') + '\nSAT,sat\nLATE,late',
  'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWK,1,1,1,1,1,0,0,20261101,20261231\nSAT,0,0,0,0,0,1,0,20261101,20261231',
  'calendar_dates.txt': 'service_id,date,exception_type\nWK,20261225,2\nLATE,20261202,1',
  'transfers.txt': 'from_stop_id,to_stop_id,from_trip_id,to_trip_id,transfer_type,min_transfer_time\n102,102,,,2,300\n27,27,p4,b1,1,',
  'stop_times.txt': TIMES([
    ['out', '08:00', 237, 1], ['out', '09:31', 26, 3], ['back', '10:51', 26, 1], ['back', '12:05', 237, 2],
    ['p1', '10:00', 237, 1], ['p1', '10:20', 102, 2], ['p2', '10:06', 237, 1], ['p2', '10:26', 102, 2], ['j1', '10:30', 102, 1], ['j1', '11:10', 26, 2],
    ['p3', '12:00', 237, 1], ['p3', '12:55', 27, 2], ['p4', '12:10', 237, 1], ['p4', '12:59', 27, 2], ['b1', '13:01', 27, 1], ['b1', '13:07', 26, 2],
    ['noexit', '13:00', 237, 1], ['noexit', '13:02', 26, 2, 0, 1],
    ['sat', '09:00', 237, 1], ['sat', '10:20', 26, 2], ['late', '24:10', 237, 1], ['late', '25:30', 26, 2],
  ]),
}));
const go = (d) => tt.trains('penn', 'bayShore', d).map(([a, b, c]) => [fmtTime(a), fmtTime(b), c].join(' '));

test('direct trains, one change at Jamaica (5 min) or Babylon (timed), and no-exit stops', () => {
  same(go('2026-12-03'), ['8:00am 9:31am ', '10:00am 11:10am J', '12:10pm 1:07pm B']);
  same(tt.trains('bayShore', 'penn', '2026-12-03'), [[651, 725, '']]);
});

test('trips from Bay Shore carry their time at Babylon: a direct train, a change there, a change at Jamaica', () => {
  const z = new Timetable(zip({
    'stops.txt': STOPS, 'trips.txt': 'service_id,trip_id\nX,a\nX,b\nX,c\nX,d\nX,e',
    'calendar_dates.txt': 'service_id,date,exception_type\nX,20261203,1',
    'stop_times.txt': TIMES([
      ['a', '09:00', 26, 1], ['a', '09:12', 27, 2], ['a', '10:10', 237, 4],
      ['b', '12:00', 26, 1], ['b', '12:10', 27, 2], ['c', '12:16', 27, 1], ['c', '13:15', 237, 3],
      ['d', '15:00', 26, 1], ['d', '15:11', 27, 2], ['d', '15:50', 102, 3], ['e', '15:56', 102, 1], ['e', '16:18', 237, 2],
    ]),
  }));
  same(z.trains('bayShore', 'penn', '2026-12-03'), [[540, 610, '', 552], [720, 795, 'B', 736], [900, 978, 'J', 911]]);
  same(z.trains('B', 'penn', '2026-12-03'), [[552, 610, ''], [736, 795, ''], [911, 978, 'J']]);
});

test('service calendar: weekend, removed and added days, after-midnight trains', () => {
  same(go('2026-12-05'), ['9:00am 10:20am ']);
  same(go('2026-12-25'), []);
  same(tt.trains('penn', 'bayShore', '2026-12-02').at(-1), [1450, 1530, '']);
  assert.throws(() => tt.stopId('Bayshore'), /Similar/);
});

// ---------------------------------------------------------------- one leg, end to end

test('empty lists say why', () => {
  const data = { ferry: live, lirr: tt.export('2026-12-01') };
  const msg = (town, d, leg = 'going') => planLeg(data, town, d, leg, 'today').message;
  const ok = planLeg(data, 'fair-harbor', '2026-12-03', 'going');
  same([ferries(ok.options), ok.options[0].trains[0].wait, ok.options[0].col], [['10:00am'], 29, 2]);
  assert.equal(msg('dunewood', '2026-12-26'), 'No ferries scheduled for today.');
  assert.equal(msg('fair-harbor', '2026-12-25'), 'No ferries scheduled for today.');
  assert.equal(msg('fair-harbor', '2027-01-02'), 'No ferry schedule posted yet for today.');
  assert.match(msg('fair-harbor', '2026-12-05'), /no train connects/);
  assert.match(planLeg({ ferry: live }, 'fair-harbor', '2026-12-05', 'going').message, /No LIRR timetable/);
  assert.match(planLeg({ ferry: { dunewood: { status: 'error' } } }, 'dunewood', '2026-12-05', 'going').message, /could not be read/);
});

// ---------------------------------------------------------------- wind, rain, tides, time zone

test('wind strip: 41 quarter-hours, gust never under wind, rain read from the end-of-hour stamp', () => {
  const d = '2026-12-26', hh = (i) => String(Math.floor(i)).padStart(2, '0');
  const wx = {
    minutely_15: { time: [], wind_speed_10m: [], wind_gusts_10m: [] },
    hourly: { time: [], temperature_2m: [], precipitation_probability: [], precipitation: [], wind_direction_10m: [] },
  };
  for (let q = 0; q < 96; q++) { wx.minutely_15.time.push(`${d}T${hh(q / 4)}:${hh((q % 4) * 15)}`); wx.minutely_15.wind_speed_10m.push(q / 4); wx.minutely_15.wind_gusts_10m.push(10); }
  for (let h = 0; h < 24; h++) { wx.hourly.time.push(`${d}T${hh(h)}:00`); wx.hourly.temperature_2m.push(h); wx.hourly.precipitation_probability.push(h === 9 ? 50 : 49); wx.hourly.precipitation.push(h === 11 ? 0.5 : 0); wx.hourly.wind_direction_10m.push(h * 10); }
  const s = windDay(wx, d);
  same([s.wind.length, s.wind[0], s.wind[40], s.gust[0], s.gust[40]], [41, 8, 18, 10, 18]);
  same(s.cols.flatMap((c, i) => (c.rain ? [i] : [])), [0, 2]);
  same(s.cols[4], { temp: 12, from: 120, rain: false });
  assert.equal(windDay(wx, '2026-12-27'), null);
});

test('tides land in the hour of the high or low', () => {
  const p = { predictions: [{ t: '2026-12-26 05:30', type: 'L' }, { t: '2026-12-26 11:27', type: 'H' }, { t: '2026-12-26 18:18', type: 'L' }, { t: '2026-12-27 12:23', type: 'H' }] };
  same(tideCols(p, '2026-12-26'), { 3: 'H', 10: 'L' });
});

test('dates follow New York, whatever the phone says', () => {
  same(nyNow(new Date('2026-12-27T04:30:00Z')), { date: '2026-12-26', minutes: 23 * 60 + 30 });
  same(nyNow(new Date('2026-07-04T04:30:00Z')), { date: '2026-07-04', minutes: 30 });
  same([longDate('2026-12-26'), weekday('2026-12-26')], ['Saturday, December 26', 5]);
});
