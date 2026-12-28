import { addDays, fmtStamp, fmtTime, longDate, nyNow } from './lib/time.js';
import { TOWNS, planLeg } from './lib/plan.js';
import { checkTides, checkWeather, tideCols, tideUrl, weatherUrl, windDay } from './lib/conditions.js';
import { panelHtml, panelModel } from './panel.js';
import { openSession } from './session.js';
import { esc, load, store, swap } from './ui.js';

const DAYS = ['Today', 'Tomorrow'];
const REFRESH_MS = 5 * 60_000;          // refetch when reopened after this long
const OLD_SCHEDULE_MS = 3 * 86_400_000; // the daily schedule job has been failing for days

const pager = document.getElementById('pager');
const pages = [...pager.children];
const dots = [...document.querySelectorAll('#dots button')];

// ------------------------------------------------------------------ data: last good copy first, then the network

const SOURCES = {
  wind: { url: weatherUrl, check: checkWeather },
  tides: { url: () => tideUrl(nyNow().date), check: checkTides },
  schedules: {
    url: () => 'data/schedules.json',
    check: (j) => { if (!j?.ferry) throw new Error('Unexpected schedule data'); return j; },
  },
};
const got = Object.fromEntries(Object.keys(SOURCES).map((k) => [k, { ...(load('data.' + k) ?? { at: 0, json: null }), failed: false }]));
let busy = false, lastTry = 0;

async function refresh() {
  if (busy) return;
  busy = true; lastTry = Date.now();
  await Promise.all(Object.entries(SOURCES).map(async ([k, s]) => {
    try {
      const r = await fetch(s.url(), { cache: 'no-cache', signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const copy = { at: Date.now(), json: s.check(await r.json()) };
      got[k] = { ...copy, failed: false };
      store('data.' + k, copy);
    } catch (err) {
      console.warn(`${k}: ${err.message}`);
      got[k].failed = true;
    }
    render();
  }));
  busy = false;
  render();
}

/** One line when something on screen is not fresh; empty when all is well. */
function notice() {
  const stale = Object.entries(got).filter(([, g]) => g.failed);
  const have = stale.filter(([, g]) => g.json), missing = stale.filter(([, g]) => !g.json);
  const parts = [];
  if (have.length) parts.push(`Showing saved ${have.map(([k, g]) => `${k} from ${fmtStamp(g.at)}`).join(', ')}.`);
  if (missing.length) parts.push(`Could not load ${missing.map(([k]) => k).join(' or ')}.`);
  const s = got.schedules.json;
  const checked = s && Math.min(s.lirr?.fetchedAt ?? Infinity, ...Object.values(s.ferry).map((f) => f.fetchedAt ?? Infinity));
  if (Number.isFinite(checked) && Date.now() - checked > OLD_SCHEDULE_MS) parts.push(`Train and ferry times last checked ${fmtStamp(checked)}.`);
  return parts.join(' ');
}

// ------------------------------------------------------------------ screens

const towns = load('towns') ?? DAYS.map(() => ({ going: 'fair-harbor', return: 'fair-harbor' }));
let open = null;   // { day, leg } while a town list is showing
const LEGS = { going: 'Going to', return: 'Return from' };

function dayModel(i, date, W = pager.clientWidth - 52) {
  const word = DAYS[i].toLowerCase();
  const plan = Object.fromEntries(Object.keys(LEGS).map((leg) => [leg,
    got.schedules.json ? planLeg(got.schedules.json, towns[i][leg], date, leg, word)
      : { options: [], message: busy ? 'Loading\u2026' : 'Schedules could not be loaded. Check your connection.' }]));
  const wx = windDay(got.wind.json, date);
  const model = panelModel({
    wx, tides: tideCols(got.tides.json, date), going: plan.going.options, back: plan.return.options, W,
  });
  return { plan, wx, model };
}

/** The ferry company's own banner. The app does not work out which boats it affects, so it goes on both days. */
function alertsHtml() {
  const a = got.schedules.json?.alerts;
  return (a?.items ?? []).map((x) => {
    const posted = Date.parse(x.posted);
    return `<a class="alert" href="https://fireislandferries.com/updates${x.slug ? '/' + x.slug : ''}" target="_blank" rel="noopener">
      <strong>${esc(x.title)}</strong>${x.text ? `<span>${esc(x.text)}</span>` : ''}
      <small>Fire Island Ferries${posted ? `, posted ${fmtStamp(posted)}` : ''}. Checked ${fmtStamp(a.fetchedAt)}. <u>Latest updates</u></small></a>`;
  }).join('');
}

const CHANGE = { J: 'Change at Jamaica', B: 'Change at Babylon' };
const changeHtml = (c) => (c ? `<span class="change" role="img" aria-label="${CHANGE[c]}" title="${CHANGE[c]}">${c}</span> \u2192 ` : '');
function optionHtml(o, leg) {
  const waits = o.trains.map((t) => t.wait).join(' & ');
  const pill = leg === 'going' ? `${waits} min to connect` : `train${o.trains.length > 1 ? 's' : ''} ${esc(waits)} min later`;
  return `<div class="card trip"><div class="trip-top"><span class="ferry">${fmtTime(o.ferry)}</span><span class="pill">${pill}</span></div>
    <div class="trains">${o.trains.map((t) => `<div><strong>LIRR</strong> ${t.from} ${fmtTime(t.depart)} \u2192 ${changeHtml(t.change)}${t.to} ${fmtTime(t.arrive)}</div>`).join('')}</div>
    ${o.check ? `<div class="check">Check ferry note: ${esc(o.check)}</div>` : ''}</div>`;
}

function legHtml(i, leg, plan) {
  const showing = open?.day === i && open.leg === leg, id = towns[i][leg];
  return `<section class="leg"><button class="town" aria-haspopup="true" aria-expanded="${showing}" data-a="towns" data-leg="${leg}" data-k="town-${leg}">
      <span class="caps">${LEGS[leg]}</span><span class="town-name">${TOWNS.find((t) => t.id === id).name}<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#0B5F69" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9L12 15L18 9"/></svg></span></button>
    ${showing ? `<div class="popup" role="group" aria-label="${LEGS[leg]}: choose a town">${TOWNS.map((t) => `<button aria-pressed="${t.id === id}" data-a="pick" data-leg="${leg}" data-town="${t.id}" data-k="pick-${t.id}"><span>${t.name}</span><span aria-hidden="true">${t.id === id ? '\u2713' : ''}</span></button>`).join('')}</div>` : ''}
    ${plan.options.map((o) => optionHtml(o, leg)).join('') || `<div class="card none">${esc(plan.message)}</div>`}</section>`;
}

function render() {
  const today = nyNow().date, note = notice();
  pages.forEach((page, i) => {
    const date = addDays(today, i), { plan, wx, model } = dayModel(i, date);
    const scroll = page.scrollTop;
    swap(page, `<header><h1>Great South Bay ${DAYS[i]}</h1><div class="date">${longDate(date)}</div>
        ${i === 0 ? `<button class="round" data-a="save" aria-label="Save today's wind graph with session notes" ${wx ? '' : 'disabled'}><span><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#0B5F69" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5V19M19 12L12 19L5 12"/></svg></span></button>` : ''}</header>
      ${alertsHtml()}
      ${note ? `<div class="notice" role="status">${esc(note)}</div>` : ''}
      ${panelHtml(model, { asOf: got.wind.at ? `as of ${fmtStamp(got.wind.at)}` : '', empty: busy ? 'Loading\u2026' : got.wind.json ? 'No forecast for this day yet.' : 'Wind could not be loaded.' })}
      ${Object.keys(LEGS).map((leg) => legHtml(i, leg, plan[leg])).join('')}
      ${open?.day === i ? '<button class="veil" data-a="close" aria-label="Close the town list" tabindex="-1"></button>' : ''}`);
    fit(page);
    page.scrollTop = scroll;
  });
}

/** Tightens the spacing on a page that would otherwise end less than 14px above the dots, or need scrolling. */
function fit(page) {
  page.classList.remove('tight');
  const last = [...page.querySelectorAll('.leg')].at(-1);
  const room = page.clientHeight - parseFloat(getComputedStyle(page).paddingBottom) - (last.offsetTop + last.offsetHeight);
  page.classList.toggle('tight', room < 14);
}

pager.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-a]');
  if (!b) return;
  const day = pages.indexOf(b.closest('.page')), { a, leg } = b.dataset;
  if (a === 'save') {
    const date = nyNow().date;
    return openSession({ date, model: dayModel(0, date, 338).model });   // 338: the panel inside a 390-wide picture
  }
  const back = open;
  if (a === 'towns') open = back?.day === day && back.leg === leg ? null : { day, leg };
  if (a === 'close') open = null;
  if (a === 'pick') { towns[day][leg] = b.dataset.town; store('towns', towns); open = null; }
  render();
  if (a === 'pick') pages[day].querySelector(`[data-k="town-${leg}"]`).focus({ preventScroll: true });
});
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape' || !open) return;
  const { day, leg } = open;
  open = null; render();
  pages[day].querySelector(`[data-k="town-${leg}"]`).focus({ preventScroll: true });
});

// ------------------------------------------------------------------ swiping between the two days

const pageNow = () => Math.round(pager.scrollLeft / pager.clientWidth);
const markDots = () => dots.forEach((d, i) => d.setAttribute('aria-pressed', i === pageNow()));
pager.addEventListener('scroll', markDots, { passive: true });
dots.forEach((d, i) => d.addEventListener('click', () => pager.scrollTo({
  left: i * pager.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
})));

let width = pager.clientWidth;
addEventListener('resize', () => {
  if (pager.clientWidth === width) return pages.forEach(fit);   // a phone keyboard only changes the height
  width = pager.clientWidth;
  render();
});

// ------------------------------------------------------------------ start, and refetch on every open

const reopened = () => {
  if (document.visibilityState !== 'visible') return;
  render();   // the date may have rolled over
  if (Date.now() - lastTry > REFRESH_MS) refresh();
};
document.addEventListener('visibilitychange', reopened);
addEventListener('pageshow', (e) => { if (e.persisted) reopened(); });
addEventListener('online', refresh);
setInterval(reopened, 60_000);

refresh();
render();
markDots();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline mode unavailable:', e.message));
