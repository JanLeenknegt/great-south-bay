// Fetch the ferry pages and the LIRR feed and write site/data/schedules.json.
// (Neither source allows browser calls, so this runs on a schedule instead of on the phone.)
// If one source fails, its last good copy is kept, with its own fetchedAt time.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseAlerts, parseFerryPage } from '../site/lib/ferry.js';
import { TOWNS } from '../site/lib/plan.js';
import { nyNow } from '../site/lib/time.js';
import { Timetable } from './lirr.mjs';

const FILE = fileURLToPath(new URL('../site/data/schedules.json', import.meta.url));
const FERRY = (town) => `https://fireislandferries.com/schedules/${town}/`;
const GTFS = 'https://rrgtfsfeeds.s3.amazonaws.com/gtfslirr.zip';

async function get(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; great-south-bay/1.0)' } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

export async function buildData(log = console.log) {
  const old = await readFile(FILE, 'utf8').then(JSON.parse).catch(() => null);
  const today = nyNow().date, now = Date.now(), problems = [];
  const keep = (what, err, last, fallback) => {
    problems.push(`${what}: ${err.message}`);
    return last ?? fallback;
  };

  let alerts = null, alertError = new Error('no ferry page could be read');
  const ferry = Object.fromEntries(await Promise.all(TOWNS.map(async ({ id }) => {
    try {
      const html = (await get(FERRY(id))).toString('utf8');
      try { alerts ??= { items: parseAlerts(html), fetchedAt: now }; } catch (err) { alertError = err; }   // the same on every page
      const page = parseFerryPage(html, Number(today.slice(0, 4)));
      page.warnings.forEach((w) => log(`  note (${id}): ${w}`));
      return [id, { ...page, fetchedAt: now }];
    } catch (err) {
      const last = old?.ferry?.[id];
      return [id, keep(`ferry ${id}`, err, last?.status !== 'error' ? last : null, { status: 'error', schedules: [] })];
    }
  })));

  alerts ??= keep('ferry alerts', alertError, old?.alerts, null);

  const lirr = await get(GTFS)
    .then((zip) => {
      const out = new Timetable(zip).export(today);
      const n = out.sets[out.days[today]];
      if (!n?.toBayShore.length || !n?.toPenn.length) throw new Error(`feed has no Penn - Bay Shore trains for ${today}`);
      return { ...out, fetchedAt: now };
    })
    .catch((err) => keep('lirr', err, old?.lirr, null));

  await mkdir(new URL('.', new URL('../site/data/schedules.json', import.meta.url)), { recursive: true });
  await writeFile(FILE + '.tmp', JSON.stringify({ ferry, alerts, lirr }));
  await rename(FILE + '.tmp', FILE);
  log(`schedules.json written: ferries ${TOWNS.map((t) => `${t.id}=${ferry[t.id].status}`).join(' ')}; alerts ${alerts?.items.length ?? 'unknown'}; LIRR days ${Object.keys(lirr?.days ?? {}).length}`);
  problems.forEach((p) => log(`PROBLEM ${p}`));
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = await buildData();
  if (problems.length) process.exitCode = 1;   // data is still usable; the exit code flags it
}
